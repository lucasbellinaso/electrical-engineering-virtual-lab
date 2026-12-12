//! Laço de Newton do transiente SPICE (assets/js/circuits/nonlinear-transient.js, `newtonStep`) em WebAssembly para
//! circuitos com elementos lineares e diodos (docs/WASM-KERNELS.md, fase 5a). Reproduz, na mesma ordem de operações, a
//! montagem de vals/rhs, o modelo de diodo (`diode-model.js`), a limitação de junção e o critério de convergência;
//! a LU é a refatoração com pivôs de `sparse.rs`. Quando os pivôs deixam de valer devolve NEED_SYNC: o JavaScript faz a
//! fatoração completa do vendor, recarrega o espelho e chama de novo com `resume = 1`. Qualquer situação em que o
//! JavaScript lançaria um erro (tensão não finita, valor não finito, estouro na substituição) devolve BAILOUT, e o
//! chamador refaz o passo inteiro em JavaScript, que reproduz o erro exatamente.
use crate::sparse::Mirror;
use std::slice::{from_raw_parts, from_raw_parts_mut};

/// Cabeçalho do contexto na memória linear: todos os campos são u32 (inteiros e ponteiros em bytes), na ordem em que o
/// JavaScript os escreve (`NEWTON_FIELDS` em core/wasm-kernels.js; `nt_hdr_words` confere a contagem).
#[repr(C)]
pub struct Hdr {
    n: u32, nodes: u32, nnz: u32, ndio: u32, max_newton: u32,
    base: u32, cv: u32, vals: u32, rhs: u32, const_base: u32, x: u32, vs: u32, vsn: u32, dio_i: u32, dio_f: u32, scal: u32,
    m_loaded: u32, m_col_perm: u32, m_perm: u32, m_a_col_ptr: u32, m_scatter: u32, m_l_col_ptr: u32, m_l_rows: u32,
    m_l_values: u32, m_u_col_ptr: u32, m_u_rows: u32, m_u_values: u32, m_nat_pos: u32, m_prefix: u32, m_zero_ptr: u32,
    m_zero_rows: u32, m_x: u32, m_y: u32, m_b: u32,
    nsw: u32, sw_i: u32, sw_f: u32, cap_f: u32, dq: u32,
    nfet: u32, fet_i: u32, fet_f: u32, fs: u32, fsn: u32, nfc: u32, fc_i: u32, fc_f: u32,
    nbjt: u32, bjt_i: u32, bjt_f: u32, bs: u32, bsn: u32, nq: u32,
    iter: u32, resume: u32, n_iters: u32, n_fact: u32,
}

const CONVERGED: u32 = 0;
const NEWTON_FAILED: u32 = 1;
const NEED_SYNC: u32 = 2;
const BAILOUT: u32 = 3;

/// Número de palavras (u32) do cabeçalho, para o carregador conferir.
#[no_mangle]
pub extern "C" fn nt_hdr_words() -> u32 { (std::mem::size_of::<Hdr>() / 4) as u32 }

// Parâmetros por diodo (f64): ordem de `DIODE_FIELDS` no JavaScript.
const F_IS: usize = 0; const F_N: usize = 1; const F_ISR: usize = 2; const F_NR: usize = 3; const F_VT: usize = 4;
const F_GMIN: usize = 5; const F_BV: usize = 6; const F_IBV: usize = 7; const F_NBV: usize = 8; const F_VF: usize = 9;
const F_RON: usize = 10; const F_VZ: usize = 11; const F_VCRIT: usize = 12; const F_VCRIT_REV: usize = 13;
const F_NVT_LIM: usize = 14; const F_NBVT_LIM: usize = 15;
const DIODE_F64: usize = 16;
const DIODE_I32: usize = 7;   // p, n, pp, nn, pn, np, simple

// Chaves (switch-model.js). i32 por chave: p, n, cp, cn, pp, pn, np, nn, pcp, pcn, ncp, ncn.
// f64 por chave (o JavaScript pré-calcula o que depende só dos parâmetros, com as mesmas expressões):
// modo (0 = tanh, 1 = vSwitch), vt, w, lnr, 1/roff, voff, d, 1/ron, c0 = 0.5*(log ron + log roff), 0.75*lr, 0.25*lr, lr.
const SW_I32: usize = 12;
const SW_F64: usize = 12;

// Capacitância dos diodos (device-charge.js, `diodeCharge`), f64 por diodo (CAP_F64): ativo (0/1), cjo, vj, m, 1-m, joelho
// (fc*vj), F1, F2, F3, tt. O JavaScript calcula F1..F3 e o joelho com as mesmas expressões de `depletion`.
const CAP_F64: usize = 10;

#[link(wasm_import_module = "env")]
extern "C" { #[link_name = "pow"] fn host_pow(x: f64, y: f64) -> f64; }
/// `Math.pow` do motor JavaScript (importado: o V8 usa a `pow` da libc da plataforma, que nenhuma porta reproduz).
#[inline] fn js_pow(x: f64, y: f64) -> f64 { unsafe { host_pow(x, y) } }

/// Carga e capacitância do diodo: depleção + difusão (`diodeCharge`). `p` são os parâmetros do diodo (gmin entra como 0).
/// `depletion` (device-charge.js): (q, c) da carga de depleção; `c` = [ativo, cj0, vj, m, 1-m, joelho, F1, F2, F3, tempo de trânsito].
fn depletion(v: f64, c: &[f64]) -> (f64, f64) {
    let (cj0, vj, m, om, knee, f1, f2, f3) = (c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8]);
    if cj0 == 0.0 { return (0.0, 0.0); }
    if v < knee {
        let r = 1.0 - v / vj;
        return (cj0 * vj / om * (1.0 - js_pow(r, om)), cj0 / js_pow(r, m));
    }
    (cj0 * f1 + cj0 / f2 * (f3 * (v - knee) + m / (2.0 * vj) * (v * v - knee * knee)), cj0 / f2 * (f3 + m * v / vj))
}

/// Carga e capacitância do diodo: depleção + difusão (`diodeCharge`). `p` são os parâmetros do diodo (gmin entra como 0).
fn diode_charge(v: f64, c: &[f64], p: &[f64]) -> (f64, f64) {
    let (dq, dc) = depletion(v, c);
    let tt = c[9];
    let mut q = [0.0f64; DIODE_F64];
    q.copy_from_slice(&p[..DIODE_F64]);
    q[F_GMIN] = 0.0;
    let (i, g) = diode_eval(v, &q, false);
    (dq + tt * i, dc + tt * g)
}

// BJT (bjt-model.js, device-charge.js). i32 por transistor (BJT_I32): c, b, e, bx, pos[3][3] (linhas c,b,e × colunas c,b,e),
// rbPos[2][4] (linhas bx,b × colunas bx,b,c,e), gp (hasGummelPoon), gpOn (efeitos GP ativos), temRb, rbIgual (rb == rbm), qidx
// (índice em `dq` do encargo da junção B-E; B-C é qidx+1; -1 sem capacitância).
// f64 por transistor (BJT_F64): sinal, is, bf, br, vt, gmin, nf, nr, ne, nc, ise, isc, vaf, var, ikf, ikr, rb, rbm, vcrit,
// seguido das linhas de capacitância B-E e B-C (CAP_F64 cada; o último valor é tf / tr) e de is-nf (vt*nf) e vt*nr.
const BJT_I32: usize = 26;
const BJT_LIMIT_VT: f64 = 0.025852;   // BJT_DEFAULTS.vt (diode-model.js DIODE_DEFAULTS.Vt)
const BJT_F64: usize = 19 + 20;

fn expc(x: f64) -> (f64, f64) {
    if x <= MAX_EXPONENT { let e = js_exp(x); return (e, e - 1.0); }
    let e0 = js_exp(MAX_EXPONENT);
    (e0, e0 * (1.0 + x - MAX_EXPONENT) - 1.0)
}

struct GpBase { qb: f64, i_f: f64, i_r: f64, gf: f64, gr: f64, dq_be: f64, dq_bc: f64 }

/// `gpBaseCharge`; None quando o JavaScript lançaria (domínio, valores não finitos).
fn gp_base(vbe: f64, vbc: f64, f: &[f64]) -> Option<GpBase> {
    if !(vbe.is_finite() && vbc.is_finite()) { return None; }
    let (sign, is, vt, gmin, nf, nr) = (f[0], f[1], f[4], f[5], f[6], f[7]);
    let (vaf, var, ikf, ikr) = (f[12], f[13], f[14], f[15]);
    let (ve, vc) = (sign * vbe, sign * vbc);
    let (vtf, vtr) = (vt * nf, vt * nr);
    let (fe, fem1) = expc(ve / vtf);
    let (re, rem1) = expc(vc / vtr);
    let i_f = is * fem1 + gmin * ve;
    let i_r = is * rem1 + gmin * vc;
    let gf = is * fe / vtf + gmin;
    let gr = is * re / vtr + gmin;
    let af = if vaf > 0.0 { 1.0 / vaf } else { 0.0 };
    let ar = if var > 0.0 { 1.0 / var } else { 0.0 };
    let kf = if ikf > 0.0 { 1.0 / ikf } else { 0.0 };
    let kr = if ikr > 0.0 { 1.0 / ikr } else { 0.0 };
    let den = 1.0 - vc * af - ve * ar;
    let arg = 1.0 + 4.0 * (i_f * kf + i_r * kr);
    if !(den > 0.0) || !den.is_finite() || !arg.is_finite() { return None; }
    let root = if arg >= 1.0 { arg.sqrt() } else { 1.0 };
    let h = if arg >= 1.0 { 0.5 * (1.0 + root) } else { 1.0 };
    let qb = h / den;
    let dh_be = if arg >= 1.0 { gf * kf / root } else { 0.0 };
    let dh_bc = if arg >= 1.0 { gr * kr / root } else { 0.0 };
    let dq_be = (dh_be * den + h * ar) / (den * den);
    let dq_bc = (dh_bc * den + h * af) / (den * den);
    Some(GpBase { qb, i_f, i_r, gf, gr, dq_be, dq_bc })
}

/// `bjtBiasInDomain` (tensões de junção reais): o ponto está no domínio da carga de base?
fn bjt_in_domain(vbe: f64, vbc: f64, f: &[f64], gp_on: bool) -> bool {
    if !(vbe.is_finite() && vbc.is_finite()) { return false; }
    if !gp_on { return true; }
    let (p, is, vt, gmin, nf, nr) = (f[0], f[1], f[4], f[5], f[6], f[7]);
    let (vaf, var, ikf, ikr) = (f[12], f[13], f[14], f[15]);
    let (ve, vc) = (p * vbe, p * vbc);
    let forward = is * expc(ve / (vt * nf)).1 + gmin * ve;
    let reverse = is * expc(vc / (vt * nr)).1 + gmin * vc;
    let af = if vaf > 0.0 { 1.0 / vaf } else { 0.0 };
    let ar = if var > 0.0 { 1.0 / var } else { 0.0 };
    let kf = if ikf > 0.0 { 1.0 / ikf } else { 0.0 };
    let kr = if ikr > 0.0 { 1.0 / ikr } else { 0.0 };
    let den = 1.0 - vc * af - ve * ar;
    let arg = 1.0 + 4.0 * (forward * kf + reverse * kr);
    den > 0.0 && den.is_finite() && arg.is_finite()
}

struct BjtOut { ic: f64, ib: f64, ie: f64, dic_be: f64, dic_bc: f64, dib_be: f64, dib_bc: f64 }

/// `bjtEval` (modelos Ebers-Moll e Gummel-Poon); None quando o JavaScript lançaria.
fn bjt_eval(vbe: f64, vbc: f64, f: &[f64], gp_on: bool) -> Option<BjtOut> {
    if !(vbe.is_finite() && vbc.is_finite()) { return None; }
    let (p, is, bf, br, vt, gmin, nf, nr, ne, nc, ise, isc) = (f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7], f[8], f[9], f[10], f[11]);
    let (ve, vc) = (p * vbe, p * vbc);
    let (vtf, vtr) = (vt * nf, vt * nr);
    let (fe, fem1) = expc(ve / vtf);
    let (re, rem1) = expc(vc / vtr);
    let i_f = is * fem1;
    let i_r = is * rem1;
    let gf = is * fe / vtf;
    let gr = is * re / vtr;
    let (efe, efem1) = expc(ve / (vt * ne));
    let (ere, erem1) = expc(vc / (vt * nc));
    let i_se = ise * efem1;
    let i_sc = isc * erem1;
    let gse = ise * efe / (vt * ne);
    let gsc = isc * ere / (vt * nc);
    if gp_on {
        let b = gp_base(vbe, vbc, f)?;
        let inverse_q = 1.0 / b.qb;
        let d_inv_be = -b.dq_be / (b.qb * b.qb);
        let d_inv_bc = -b.dq_bc / (b.qb * b.qb);
        let transport = b.i_f - b.i_r;
        let collector = transport * inverse_q - b.i_r / br;
        let base_current = b.i_f / bf + b.i_r / br + i_se + i_sc;
        let dc_be = b.gf * inverse_q + transport * d_inv_be;
        let dc_bc = -b.gr * inverse_q + transport * d_inv_bc - b.gr / br;
        let db_be = b.gf / bf + gse;
        let db_bc = b.gr / br + gsc;
        for v in [collector, dc_be, dc_bc, base_current, db_be, db_bc] { if !v.is_finite() { return None; } }
        return Some(BjtOut { ic: p * collector, ib: p * base_current, ie: -p * (collector + base_current) + 0.0, dic_be: dc_be, dic_bc: dc_bc, dib_be: db_be, dib_bc: db_bc });
    }
    let ic = i_f - i_r * (1.0 + 1.0 / br) - gmin * vc;
    let ib = i_f / bf + i_r / br + i_se + i_sc + gmin * ve + gmin * vc;
    Some(BjtOut { ic: p * ic, ib: p * ib, ie: -p * (ic + ib) + 0.0, dic_be: gf, dic_bc: -gr * (1.0 + 1.0 / br) - gmin, dib_be: gf / bf + gse + gmin, dib_bc: gr / br + gsc + gmin })
}

/// `bjtBaseResistance` com IRB = 0: (r, dR/dvbe, dR/dvbc); None quando o JavaScript lançaria.
fn bjt_base_resistance(vbe: f64, vbc: f64, f: &[f64], rb_equal: bool) -> Option<(f64, f64, f64)> {
    let (rb, rbm) = (f[16], f[17]);
    if rb_equal { return Some((rb, 0.0, 0.0)); }
    let b = gp_base(vbe, vbc, f)?;
    let delta = rb - rbm;
    let sign = f[0];
    let r = rbm + delta / b.qb;
    let d_be = -sign * delta * b.dq_be / (b.qb * b.qb);
    let d_bc = -sign * delta * b.dq_bc / (b.qb * b.qb);
    if !(r > 0.0) || !r.is_finite() || !d_be.is_finite() || !d_bc.is_finite() { return None; }
    Some((r, d_be, d_bc))
}

/// Carga e capacitância de uma junção do BJT sem Gummel-Poon (`bjtCharges`): v é a tensão real da junção; `is_be` escolhe
/// B-E (tf, corrente direta) ou B-C (tr, corrente reversa).
fn bjt_junction_charge(v: f64, f: &[f64], is_be: bool) -> (f64, f64) {
    let (sign, is, vt, nf, nr) = (f[0], f[1], f[4], f[6], f[7]);
    let c = if is_be { &f[19..29] } else { &f[29..39] };
    let sv = sign * v;
    let (dq, dc) = depletion(sv, c);
    let tt = c[9];
    if is_be {
        let (e, em1) = expc(sv / (vt * nf));
        (sign * (dq + tt * (is * em1)), dc + tt * (is * e / (vt * nf)))
    } else {
        let (e, em1) = expc(sv / (vt * nr));
        (sign * (dq + tt * (is * em1)), dc + tt * (is * e / (vt * nr)))
    }
}

// MOSFET nível 1 (mosfet-model.js). i32 por transistor: d, g, s, dd, dg, ds, sd, sg, ss. f64: sinal p (+1 n, -1 p), vth = p*vto,
// beta = kp*w/l, lambda, gmin. Capacitâncias de porta (cgs, cgd) são constantes: i32 a, b, aa, bb, ab, ba e f64 c; o encargo
// anterior de cada uma está em `dq` depois dos diodos (a ordem é a de `caps` em nonlinear-transient.js).
const FET_I32: usize = 9;
const FET_F64: usize = 5;
const FC_I32: usize = 6;

fn fet_forward(vgs: f64, vds: f64, vth: f64, beta: f64, lambda: f64) -> (f64, f64, f64) {
    let vov = vgs - vth;
    if !(vov > 0.0) { return (0.0, 0.0, 0.0); }
    let clm = 1.0 + lambda * vds;
    if vds < vov {
        let core = vov * vds - vds * vds / 2.0;
        return (beta * core * clm, beta * vds * clm, beta * (vov - vds) * clm + beta * core * lambda);
    }
    (beta / 2.0 * vov * vov * clm, beta * vov * clm, beta / 2.0 * vov * vov * lambda)
}

/// `mosfetEval`: (id, gm, gds) em (vgs, vds).
fn fet_eval(vgs: f64, vds: f64, f: &[f64]) -> (f64, f64, f64) {
    let (p, vth, beta, lambda, gmin) = (f[0], f[1], f[2], f[3], f[4]);
    let (vgs_e, vds_e) = (p * vgs, p * vds);
    let (id, gm, gds);
    if vds_e >= 0.0 { let r = fet_forward(vgs_e, vds_e, vth, beta, lambda); id = r.0; gm = r.1; gds = r.2; }
    else {
        let r = fet_forward(vgs_e - vds_e, -vds_e, vth, beta, lambda);
        id = -r.0; gm = -r.1; gds = r.1 + r.2;
    }
    (p * id + gmin * vds, gm, gds + gmin)
}

/// `limitFetVoltage`: (v, limitado).
fn limit_fet(v_new: f64, v_old: f64) -> (f64, bool) {
    let bound = js_max(2.0, v_old.abs() / 2.0);
    let d = v_new - v_old;
    if d.abs() <= bound { return (v_new, false); }
    let sign = if d > 0.0 { 1.0 } else if d < 0.0 { -1.0 } else { d };   // Math.sign
    (v_old + sign * bound, true)
}

const MAX_EXPONENT: f64 = 80.0;

/// `Math.exp` do V8 (fdlibm `__ieee754_exp`, com `exp(1) = Math.E` como caso especial) e a `exp` desta toolchain coincidem
/// bit a bit fora desse caso (conferido em milhões de pontos pelos testes); `ln` não: usa-se a porta do
/// `__ieee754_log` do fdlibm, o algoritmo do `Math.log` do V8.
#[no_mangle]
pub extern "C" fn nt_exp(x: f64) -> f64 { js_exp(x) }
#[no_mangle]
pub extern "C" fn nt_log(x: f64) -> f64 { js_log(x) }

/// `Math.expm1` do V8: porta do `expm1` do fdlibm.
pub fn js_expm1(mut x: f64) -> f64 {
    const O_THRESHOLD: f64 = 7.09782712893383973096e+02;
    const LN2_HI: f64 = 6.93147180369123816490e-01;
    const LN2_LO: f64 = 1.90821492927058770002e-10;
    const INVLN2: f64 = 1.44269504088896338700e+00;
    const Q1: f64 = -3.33333333333331316428e-02;
    const Q2: f64 = 1.58730158725481460165e-03;
    const Q3: f64 = -7.93650757867487942473e-05;
    const Q4: f64 = 4.00821782732936239552e-06;
    const Q5: f64 = -2.01099218183624371326e-07;
    let bits = x.to_bits();
    let hx_full = (bits >> 32) as u32;
    let xsb = hx_full & 0x8000_0000;
    let hx = hx_full & 0x7fff_ffff;
    if hx >= 0x4043687A {   // |x| >= 56*ln2
        if hx >= 0x40862E42 {   // |x| >= 709.78
            if hx >= 0x7ff0_0000 {
                if (hx & 0xfffff) | (bits as u32) != 0 { return x + x; }
                return if xsb == 0 { x } else { -1.0 };
            }
            if x > O_THRESHOLD { return f64::INFINITY; }
        }
        if xsb != 0 { return 1.0e-300 - 1.0; }   // x < -56 ln2: -1 (com inexato)
    }
    let k: i32;
    let c: f64;
    if hx > 0x3fd62e42 {   // |x| > 0.5 ln2
        let (hi, lo);
        if hx < 0x3FF0A2B2 {   // |x| < 1.5 ln2
            if xsb == 0 { hi = x - LN2_HI; lo = LN2_LO; k = 1; } else { hi = x + LN2_HI; lo = -LN2_LO; k = -1; }
        } else {
            k = (INVLN2 * x + if xsb == 0 { 0.5 } else { -0.5 }) as i32;
            let t = k as f64;
            hi = x - t * LN2_HI;
            lo = t * LN2_LO;
        }
        x = hi - lo;
        c = (hi - x) - lo;
    } else if hx < 0x3c900000 {   // |x| < 2^-54
        return x;
    } else { k = 0; c = 0.0; }
    let hfx = 0.5 * x;
    let hxs = x * hfx;
    let r1 = 1.0 + hxs * (Q1 + hxs * (Q2 + hxs * (Q3 + hxs * (Q4 + hxs * Q5))));
    let t = 3.0 - r1 * hfx;
    let mut e = hxs * ((r1 - t) / (6.0 - x * t));
    if k == 0 { return x - (x * e - hxs); }
    let twopk = f64::from_bits(((0x3ff + k as i64) as u64 & 0x7ff) << 52);   // 2^k (k em [-1022, 1023])
    e = x * (e - c) - c;
    e -= hxs;
    if k == -1 { return 0.5 * (x - e) - 0.5; }
    if k == 1 {
        if x < -0.25 { return -2.0 * (e - (x + 0.5)); }
        return 1.0 + 2.0 * (x - e);
    }
    if k <= -2 || k > 56 {   // e^x + 1 - 1 perde bits: soma 1 depois
        let mut y = 1.0 - (e - x);
        if k == 1024 { y = y * 2.0 * f64::from_bits(0x7fe0_0000_0000_0000); } else { y *= twopk; }
        return y - 1.0;
    }
    if k < 20 {
        let t = f64::from_bits(((0x3ff00000u32 - (0x200000u32 >> k)) as u64) << 32);   // 1 - 2^-k
        let y = t - (e - x);
        y * twopk
    } else {
        let t = f64::from_bits(((0x3ffi32 - k) as u64) << 52);   // 2^-k
        let mut y = x - (e + t);
        y += 1.0;
        y * twopk
    }
}

/// `Math.tanh` do V8 (fdlibm `tanh` sobre `expm1`).
pub fn js_tanh(x: f64) -> f64 {
    let bits = x.to_bits();
    let jx = (bits >> 32) as u32;
    let ix = jx & 0x7fff_ffff;
    if ix >= 0x7ff0_0000 { return if jx & 0x8000_0000 == 0 { 1.0 / x + 1.0 } else { 1.0 / x - 1.0 }; }
    let z;
    if ix < 0x40360000 {   // |x| < 22
        if ix < 0x3e300000 { return x; }   // |x| < 2^-28
        if ix >= 0x3ff00000 {
            let t = js_expm1(2.0 * x.abs());
            z = 1.0 - 2.0 / (t + 2.0);
        } else {
            let t = js_expm1(-2.0 * x.abs());
            z = -t / (t + 2.0);
        }
    } else { z = 1.0 - 1.0e-300; }
    if jx & 0x8000_0000 == 0 { z } else { -z }
}

/// Chave: (g, dg) em `switchEval`.
fn switch_eval(vc: f64, f: &[f64]) -> (f64, f64) {
    if f[0] != 0.0 {
        let (voff, d, inv_ron, c0, a75, a25, lr) = (f[5], f[6], f[7], f[8], f[9], f[10], f[11]);
        let s = (vc - voff) / d;
        if s > 1.0 { return (inv_ron, 0.0); }
        if s <= 0.0 { return (f[4], 0.0); }
        let u = 2.0 * s - 1.0;
        let r = js_exp(c0 + a75 * u - a25 * u * u * u);
        let g = 1.0 / r;
        return (g, -g * 1.5 * lr * (1.0 - u * u) / d);
    }
    let (vt, w, lnr, inv_roff) = (f[1], f[2], f[3], f[4]);
    let th = js_tanh((vc - vt) / w);
    let sv = 0.5 * (1.0 + th);
    let g = inv_roff * js_exp(lnr * sv);
    (g, g * lnr * 0.5 * (1.0 - th * th) / w)
}

/// Sondas de teste: tanh e expm1 do núcleo contra `Math.tanh`/`Math.expm1`.
#[no_mangle]
pub extern "C" fn nt_pow(x: f64, y: f64) -> f64 { js_pow(x, y) }
#[no_mangle]
pub extern "C" fn nt_tanh(x: f64) -> f64 { js_tanh(x) }
#[no_mangle]
pub extern "C" fn nt_expm1(x: f64) -> f64 { js_expm1(x) }

pub fn js_exp(x: f64) -> f64 { if x == 1.0 { std::f64::consts::E } else { x.exp() } }

pub fn js_log(mut x: f64) -> f64 {
    const LN2_HI: f64 = 6.93147180369123816490e-01;
    const LN2_LO: f64 = 1.90821492927058770002e-10;
    const TWO54: f64 = 1.80143985094819840000e+16;
    const LG1: f64 = 6.666666666666735130e-01;
    const LG2: f64 = 3.999999999940941908e-01;
    const LG3: f64 = 2.857142874366239149e-01;
    const LG4: f64 = 2.222219843214978396e-01;
    const LG5: f64 = 1.818357216161805012e-01;
    const LG6: f64 = 1.531383769920937332e-01;
    const LG7: f64 = 1.479819860511658591e-01;
    let mut hx = (x.to_bits() >> 32) as i32;
    let lx = x.to_bits() as u32;
    let mut k: i32 = 0;
    if hx < 0x00100000 {
        if (((hx & 0x7fffffff) as u32) | lx) == 0 { return f64::NEG_INFINITY; }
        if hx < 0 { return f64::NAN; }
        k -= 54;
        x *= TWO54;
        hx = (x.to_bits() >> 32) as i32;
    }
    if hx >= 0x7ff00000 { return x + x; }
    k += (hx >> 20) - 1023;
    hx &= 0x000fffff;
    let i = (hx + 0x95f64) & 0x100000;
    x = f64::from_bits((((hx | (i ^ 0x3ff00000)) as u32 as u64) << 32) | (x.to_bits() & 0xffff_ffff));
    k += i >> 20;
    let f = x - 1.0;
    if (0x000fffff & (2 + hx)) < 3 {
        if f == 0.0 {
            if k == 0 { return 0.0; }
            let dk = k as f64;
            return dk * LN2_HI + dk * LN2_LO;
        }
        let r = f * f * (0.5 - 0.33333333333333333 * f);
        if k == 0 { return f - r; }
        let dk = k as f64;
        return dk * LN2_HI - ((r - dk * LN2_LO) - f);
    }
    let s = f / (2.0 + f);
    let dk = k as f64;
    let z = s * s;
    let mut i = hx - 0x6147a;
    let w = z * z;
    let j = 0x6b851 - hx;
    let t1 = w * (LG2 + w * (LG4 + w * LG6));
    let t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
    i |= j;
    let r = t2 + t1;
    if i > 0 {
        let hfsq = 0.5 * f * f;
        if k == 0 { f - (hfsq - s * (hfsq + r)) } else { dk * LN2_HI - ((hfsq - (s * (hfsq + r) + dk * LN2_LO)) - f) }
    } else if k == 0 { f - s * (f - r) } else { dk * LN2_HI - ((s * (f - r) - dk * LN2_LO) - f) }
}

/// `Math.max` / `Math.min` do JavaScript (NaN contagia; -0 < +0).
fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { return f64::NAN; }
    if a == 0.0 && b == 0.0 { return if a.is_sign_negative() { b } else { a }; }
    if a > b { a } else { b }
}
fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { return f64::NAN; }
    if a == 0.0 && b == 0.0 { return if a.is_sign_negative() { a } else { b }; }
    if a < b { a } else { b }
}

/// `diodeEval` de diode-model.js (corrente i e condutância g), com os parâmetros já resolvidos e validados.
fn diode_eval(v: f64, p: &[f64], simple: bool) -> (f64, f64) {
    if simple {
        let (vf, ron, gmin, vz) = (p[F_VF], p[F_RON], p[F_GMIN], p[F_VZ]);
        let on = v > vf;
        let zen = vz > 0.0 && v < -vz;
        let i = (if on { (v - vf) / ron } else if zen { (v + vz) / ron } else { 0.0 }) + gmin * v;
        let g = (if on || zen { 1.0 / ron } else { 0.0 }) + gmin;
        return (i, g);
    }
    let (is, n, isr, nr, vt, gmin, bv, ibv, nbv) = (p[F_IS], p[F_N], p[F_ISR], p[F_NR], p[F_VT], p[F_GMIN], p[F_BV], p[F_IBV], p[F_NBV]);
    let nvt = n * vt;
    let x = v / nvt;
    let (e, expm1) = if x <= MAX_EXPONENT { let e = js_exp(x); (e, e - 1.0) } else { let e0 = js_exp(MAX_EXPONENT); (e0, e0 * (1.0 + x - MAX_EXPONENT) - 1.0) };
    let mut i = is * expm1 + gmin * v;
    let mut g = is * e / nvt + gmin;
    if isr > 0.0 {
        let nrvt = nr * vt;
        let z = v / nrvt;
        let (er, em1) = if z <= MAX_EXPONENT { let er = js_exp(z); (er, er - 1.0) } else { let e0 = js_exp(MAX_EXPONENT); (e0, e0 * (1.0 + z - MAX_EXPONENT) - 1.0) };
        i += isr * em1;
        g += isr * er / nrvt;
    }
    if bv > 0.0 {
        let nbvt = nbv * vt;
        let y = -(v + bv) / nbvt;
        let (er, dr) = if y <= MAX_EXPONENT { let er = js_exp(y); (er, er) } else { let e0 = js_exp(MAX_EXPONENT); (e0 * (1.0 + y - MAX_EXPONENT), e0) };
        i -= ibv * er;
        g += ibv * dr / nbvt;
    }
    (i, g)
}

/// `limitJunction` de diode-model.js. None quando o JavaScript lançaria (argumento não finito ou nVt <= 0).
fn limit_junction(v_new: f64, v_old: f64, nvt: f64, vcrit: f64) -> Option<(f64, bool)> {
    if !(v_new.is_finite() && v_old.is_finite() && nvt.is_finite() && vcrit.is_finite()) || nvt <= 0.0 { return None; }
    let d = v_new - v_old;
    let a = d.abs() / nvt;
    if !(v_new > vcrit) || !(a > 2.0) { return Some((v_new, false)); }
    let mag = nvt * (2.0 + js_log(a - 1.0));
    let mut v = if d > 0.0 { v_old + mag } else { v_old - mag };
    if d > 0.0 { v = js_max(v, vcrit); }
    v = js_min(v, if v_new > v_old { v_new } else { v });
    Some((v, v != v_new))
}

/// `limitDiodeVoltage`: limitação da tensão direta e, com BV > 0, da de ruptura reversa.
fn limit_diode(v_new: f64, v_old: f64, p: &[f64]) -> Option<(f64, bool)> {
    let f = limit_junction(v_new, v_old, p[F_NVT_LIM], p[F_VCRIT])?;
    let bv = p[F_BV];
    if f.1 || !(bv > 0.0) { return Some(f); }
    let r = limit_junction(-v_new - bv, -v_old - bv, p[F_NBVT_LIM], p[F_VCRIT_REV])?;
    Some(if r.1 { (-r.0 - bv, true) } else { f })
}

/// Executa (ou continua) as iterações de Newton de um passo. Entradas: `x` (estado no início do passo), `const_base`,
/// escalares (alpha, vntol, abstol, reltol, limiar de pivô). Saída em CONVERGED: `x` com a solução. Ver o cabeçalho do
/// módulo para os códigos de retorno.
#[no_mangle]
pub unsafe extern "C" fn nt_run(hp: *mut Hdr) -> u32 {
    let h = &mut *hp;
    let n = h.n as usize;
    let nnz = h.nnz as usize;
    let nd = h.ndio as usize;
    let sc = from_raw_parts(h.scal as *const f64, 5);
    let (alpha, vntol, abstol, reltol, threshold) = (sc[0], sc[1], sc[2], sc[3], sc[4]);
    let base = from_raw_parts(h.base as *const f64, nnz);
    let cv = from_raw_parts(h.cv as *const f64, nnz);
    let vals = from_raw_parts_mut(h.vals as *mut f64, nnz);
    let rhs = from_raw_parts_mut(h.rhs as *mut f64, n);
    let const_base = from_raw_parts(h.const_base as *const f64, n);
    let x = from_raw_parts_mut(h.x as *mut f64, n);
    let vs = from_raw_parts_mut(h.vs as *mut f64, nd);
    let vsn = from_raw_parts_mut(h.vsn as *mut f64, nd);
    let di = from_raw_parts(h.dio_i as *const i32, DIODE_I32 * nd);
    let df = from_raw_parts(h.dio_f as *const f64, DIODE_F64 * nd);
    let cf = if nd > 0 { from_raw_parts(h.cap_f as *const f64, CAP_F64 * nd) } else { &[][..] };
    let nfet = h.nfet as usize;
    let nfc = h.nfc as usize;
    let fi = if nfet > 0 { from_raw_parts(h.fet_i as *const i32, FET_I32 * nfet) } else { &[][..] };
    let ff = if nfet > 0 { from_raw_parts(h.fet_f as *const f64, FET_F64 * nfet) } else { &[][..] };
    let fs = if nfet > 0 { from_raw_parts_mut(h.fs as *mut f64, 2 * nfet) } else { &mut [][..] };
    let fsn = if nfet > 0 { from_raw_parts_mut(h.fsn as *mut f64, 2 * nfet) } else { &mut [][..] };
    let fci = if nfc > 0 { from_raw_parts(h.fc_i as *const i32, FC_I32 * nfc) } else { &[][..] };
    let fcf = if nfc > 0 { from_raw_parts(h.fc_f as *const f64, nfc) } else { &[][..] };
    let nbjt = h.nbjt as usize;
    let nq = h.nq as usize;
    let bi = if nbjt > 0 { from_raw_parts(h.bjt_i as *const i32, BJT_I32 * nbjt) } else { &[][..] };
    let bf = if nbjt > 0 { from_raw_parts(h.bjt_f as *const f64, BJT_F64 * nbjt) } else { &[][..] };
    let bs = if nbjt > 0 { from_raw_parts_mut(h.bs as *mut f64, 2 * nbjt) } else { &mut [][..] };
    let bsn = if nbjt > 0 { from_raw_parts_mut(h.bsn as *mut f64, 2 * nbjt) } else { &mut [][..] };
    let dqall = if nq > 0 { from_raw_parts(h.dq as *const f64, nq) } else { &[][..] };
    let nsw = h.nsw as usize;
    let si = if nsw > 0 { from_raw_parts(h.sw_i as *const i32, SW_I32 * nsw) } else { &[][..] };
    let sf = if nsw > 0 { from_raw_parts(h.sw_f as *const f64, SW_F64 * nsw) } else { &[][..] };
    let mirror = Mirror {
        n, col_perm: h.m_col_perm as *const i32, perm: h.m_perm as *const i32, a_col_ptr: h.m_a_col_ptr as *const i32,
        scatter_pos: h.m_scatter as *const i32, l_col_ptr: h.m_l_col_ptr as *const i32, l_rows: h.m_l_rows as *const i32,
        l_values: h.m_l_values as *mut f64, u_col_ptr: h.m_u_col_ptr as *const i32, u_rows: h.m_u_rows as *const i32,
        u_values: h.m_u_values as *mut f64, nat_pos: h.m_nat_pos as *const i32, pivot_prefix: h.m_prefix as *const i32,
        zero_ptr: h.m_zero_ptr as *const i32, zero_rows: h.m_zero_rows as *const i32, x: h.m_x as *mut f64,
    };
    let mut resuming = h.resume != 0;
    h.resume = 0;
    if h.iter == 0 && !resuming {   // junções do iterado inicial: v = V(anodo) - V(catodo)
        for k in 0..nd {
            let (p, nn) = (di[DIODE_I32 * k], di[DIODE_I32 * k + 1]);
            vs[k] = (if p >= 0 { x[p as usize] } else { 0.0 }) - (if nn >= 0 { x[nn as usize] } else { 0.0 });
        }
    }
    if h.iter == 0 && !resuming {   // tensões de porta e dreno dos MOSFETs no iterado inicial
        let volt = |i: i32| if i >= 0 { x[i as usize] } else { 0.0 };
        for k in 0..nfet {
            let q = &fi[FET_I32 * k..FET_I32 * (k + 1)];
            fs[2 * k] = volt(q[1]) - volt(q[2]);
            fs[2 * k + 1] = volt(q[0]) - volt(q[2]);
        }
    }
    if h.iter == 0 && !resuming {   // tensões B-E e B-C dos BJTs no iterado inicial
        let volt = |i: i32| if i >= 0 { x[i as usize] } else { 0.0 };
        for k in 0..nbjt {
            let q = &bi[BJT_I32 * k..BJT_I32 * (k + 1)];
            bs[2 * k] = volt(q[1]) - volt(q[2]);
            bs[2 * k + 1] = volt(q[1]) - volt(q[0]);
        }
    }
    loop {
        if !resuming {
            if h.iter >= h.max_newton { return NEWTON_FAILED; }
            h.iter += 1;
            h.n_iters += 1;
            vals.copy_from_slice(base);
            for k in 0..nnz { vals[k] += alpha * cv[k]; }
            rhs.copy_from_slice(const_base);
            for k in 0..nd {
                let v = vs[k];
                if !v.is_finite() { return BAILOUT; }
                let (ei, eg) = diode_eval(v, &df[DIODE_F64 * k..DIODE_F64 * (k + 1)], di[DIODE_I32 * k + 6] != 0);
                let ieq = ei - eg * v;
                let (p, nn, ipp, inn, ipn, inp) = (di[DIODE_I32 * k], di[DIODE_I32 * k + 1], di[DIODE_I32 * k + 2], di[DIODE_I32 * k + 3], di[DIODE_I32 * k + 4], di[DIODE_I32 * k + 5]);
                if ipp >= 0 { vals[ipp as usize] += eg; }
                if inn >= 0 { vals[inn as usize] += eg; }
                if ipn >= 0 { vals[ipn as usize] -= eg; }
                if inp >= 0 { vals[inp as usize] -= eg; }
                if p >= 0 { rhs[p as usize] -= ieq; }
                if nn >= 0 { rhs[nn as usize] += ieq; }
            }
            for k in 0..nfet {
                let q = &fi[FET_I32 * k..FET_I32 * (k + 1)];
                let (vgs, vds) = (fs[2 * k], fs[2 * k + 1]);
                if !(vgs.is_finite() && vds.is_finite()) { return BAILOUT; }
                let (id, gm, gds) = fet_eval(vgs, vds, &ff[FET_F64 * k..FET_F64 * (k + 1)]);
                let ieq = id - gm * vgs - gds * vds;
                let gs = gm + gds;
                if q[3] >= 0 { vals[q[3] as usize] += gds; }
                if q[4] >= 0 { vals[q[4] as usize] += gm; }
                if q[5] >= 0 { vals[q[5] as usize] -= gs; }
                if q[6] >= 0 { vals[q[6] as usize] -= gds; }
                if q[7] >= 0 { vals[q[7] as usize] -= gm; }
                if q[8] >= 0 { vals[q[8] as usize] += gs; }
                if q[0] >= 0 { rhs[q[0] as usize] -= ieq; }
                if q[2] >= 0 { rhs[q[2] as usize] += ieq; }
            }
            for k in 0..nsw {   // chaves: i = g(vc) v linearizada no iterado anterior
                let q = &si[SW_I32 * k..SW_I32 * (k + 1)];
                let volt = |i: i32| if i >= 0 { x[i as usize] } else { 0.0 };
                let v0 = volt(q[0]) - volt(q[1]);
                let vc0 = volt(q[2]) - volt(q[3]);
                let (g, dg) = switch_eval(vc0, &sf[SW_F64 * k..SW_F64 * (k + 1)]);
                let gc = dg * v0;
                let ieq = -gc * vc0;
                if q[4] >= 0 { vals[q[4] as usize] += g; }
                if q[5] >= 0 { vals[q[5] as usize] -= g; }
                if q[6] >= 0 { vals[q[6] as usize] -= g; }
                if q[7] >= 0 { vals[q[7] as usize] += g; }
                if q[8] >= 0 { vals[q[8] as usize] += gc; }
                if q[9] >= 0 { vals[q[9] as usize] -= gc; }
                if q[10] >= 0 { vals[q[10] as usize] -= gc; }
                if q[11] >= 0 { vals[q[11] as usize] += gc; }
                if q[0] >= 0 { rhs[q[0] as usize] -= ieq; }
                if q[1] >= 0 { rhs[q[1] as usize] += ieq; }
            }
            for k in 0..nbjt {
                let q = &bi[BJT_I32 * k..BJT_I32 * (k + 1)];
                let f = &bf[BJT_F64 * k..BJT_F64 * (k + 1)];
                let (vbe, vbc) = (bs[2 * k], bs[2 * k + 1]);
                let e = match bjt_eval(vbe, vbc, f, q[22] != 0) { Some(e) => e, None => return BAILOUT };
                let cur = [e.ic, e.ib, e.ie];
                let d_be = [e.dic_be, e.dib_be, -(e.dic_be + e.dib_be)];
                let d_bc = [e.dic_bc, e.dib_bc, -(e.dic_bc + e.dib_bc)];
                let nodes = [q[0], q[1], q[2]];
                for r in 0..3 {
                    let ieq = cur[r] - d_be[r] * vbe - d_bc[r] * vbc;
                    let row = &q[4 + 3 * r..7 + 3 * r];
                    if row[0] >= 0 { vals[row[0] as usize] += -d_bc[r]; }
                    if row[1] >= 0 { vals[row[1] as usize] += d_be[r] + d_bc[r]; }
                    if row[2] >= 0 { vals[row[2] as usize] += -d_be[r]; }
                    if nodes[r] >= 0 { rhs[nodes[r] as usize] -= ieq; }
                }
                if q[23] != 0 {   // resistência de base
                    let volt = |i: i32| if i >= 0 { x[i as usize] } else { 0.0 };
                    let u = volt(q[3]) - volt(q[1]);
                    let (r, dr_be, dr_bc) = match bjt_base_resistance(vbe, vbc, f, q[24] != 0) { Some(v) => v, None => return BAILOUT };
                    let i = u / r;
                    let g = 1.0 / r;
                    let a = -u * dr_be / (r * r);
                    let b2 = -u * dr_bc / (r * r);
                    let deriv = [g, -g + a + b2, -b2, -a];
                    let ieq = i - g * u - a * vbe - b2 * vbc;
                    for row in 0..2 {
                        let sgn = if row == 0 { 1.0 } else { -1.0 };
                        for col in 0..4 {
                            let pos = q[13 + 4 * row + col];
                            if pos >= 0 { vals[pos as usize] += sgn * deriv[col]; }
                        }
                        let node = if row == 0 { q[3] } else { q[1] };
                        if node >= 0 { rhs[node as usize] -= sgn * ieq; }
                    }
                }
            }
            for k in 0..nd {   // capacitâncias dos diodos, linearizadas na tensão limitada da iteração
                let c = &cf[CAP_F64 * k..CAP_F64 * (k + 1)];
                if c[0] == 0.0 { continue; }
                let v0 = vs[k];
                let (cq, cc) = diode_charge(v0, c, &df[DIODE_F64 * k..DIODE_F64 * (k + 1)]);
                let g = alpha * cc;
                let k0 = alpha * (cq - cc * v0 - dqall[k]);
                let (p, nn, ipp, inn, ipn, inp) = (di[DIODE_I32 * k], di[DIODE_I32 * k + 1], di[DIODE_I32 * k + 2], di[DIODE_I32 * k + 3], di[DIODE_I32 * k + 4], di[DIODE_I32 * k + 5]);
                if ipp >= 0 { vals[ipp as usize] += g; }
                if inn >= 0 { vals[inn as usize] += g; }
                if ipn >= 0 { vals[ipn as usize] -= g; }
                if inp >= 0 { vals[inp as usize] -= g; }
                if p >= 0 { rhs[p as usize] -= k0; }
                if nn >= 0 { rhs[nn as usize] += k0; }
            }
            for j in 0..nfc {   // capacitâncias de porta: q = c v, linearizadas no iterado
                let q = &fci[FC_I32 * j..FC_I32 * (j + 1)];
                let c = fcf[j];
                let v0 = (if q[0] >= 0 { x[q[0] as usize] } else { 0.0 }) - (if q[1] >= 0 { x[q[1] as usize] } else { 0.0 });
                let cq = c * v0;
                let g = alpha * c;
                let k0 = alpha * (cq - c * v0 - dqall[nd + j]);
                if q[2] >= 0 { vals[q[2] as usize] += g; }
                if q[3] >= 0 { vals[q[3] as usize] += g; }
                if q[4] >= 0 { vals[q[4] as usize] -= g; }
                if q[5] >= 0 { vals[q[5] as usize] -= g; }
                if q[0] >= 0 { rhs[q[0] as usize] -= k0; }
                if q[1] >= 0 { rhs[q[1] as usize] += k0; }
            }
            for k in 0..nbjt {   // capacitâncias de junção e difusão (modelo sem Gummel-Poon)
                let q = &bi[BJT_I32 * k..BJT_I32 * (k + 1)];
                if q[25] < 0 { continue; }
                let f = &bf[BJT_F64 * k..BJT_F64 * (k + 1)];
                for (jn, is_be) in [(0usize, true), (1usize, false)] {
                    let act = if is_be { f[19] } else { f[29] };
                    if act == 0.0 { continue; }
                    let v0 = if is_be { bs[2 * k] } else { bs[2 * k + 1] };
                    let (cq, cc) = bjt_junction_charge(v0, f, is_be);
                    let g = alpha * cc;
                    let k0 = alpha * (cq - cc * v0 - dqall[q[25] as usize + jn]);
                    let (na, nb) = if is_be { (q[1], q[2]) } else { (q[1], q[0]) };
                    let (aa, bb, ab, ba) = if is_be { (q[4 + 3 * 1 + 1], q[4 + 3 * 2 + 2], q[4 + 3 * 1 + 2], q[4 + 3 * 2 + 1]) } else { (q[4 + 3 * 1 + 1], q[4 + 3 * 0 + 0], q[4 + 3 * 1 + 0], q[4 + 3 * 0 + 1]) };
                    if aa >= 0 { vals[aa as usize] += g; }
                    if bb >= 0 { vals[bb as usize] += g; }
                    if ab >= 0 { vals[ab as usize] -= g; }
                    if ba >= 0 { vals[ba as usize] -= g; }
                    if na >= 0 { rhs[na as usize] -= k0; }
                    if nb >= 0 { rhs[nb as usize] += k0; }
                }
            }
            if vals.iter().any(|v| !v.is_finite()) { return BAILOUT; }
            if h.m_loaded == 0 || !mirror.refactor(vals.as_ptr(), threshold) { return NEED_SYNC; }
        }
        resuming = false;
        h.n_fact += 1;
        std::ptr::copy_nonoverlapping(rhs.as_ptr(), h.m_b as *mut f64, n);   // carregado: o espelho existe depois de uma sincronização
        if mirror.solve(h.m_y as *mut f64, h.m_b as *mut f64) >= 0 { return BAILOUT; }
        let xn = from_raw_parts(h.m_b as *const f64, n);
        if xn.iter().any(|v| !v.is_finite()) { return BAILOUT; }
        let mut limited = false;
        for k in 0..nd {
            let (p, nn) = (di[DIODE_I32 * k], di[DIODE_I32 * k + 1]);
            let v = (if p >= 0 { xn[p as usize] } else { 0.0 }) - (if nn >= 0 { xn[nn as usize] } else { 0.0 });
            if di[DIODE_I32 * k + 6] != 0 { vsn[k] = v; continue; }
            match limit_diode(v, vs[k], &df[DIODE_F64 * k..DIODE_F64 * (k + 1)]) {
                None => return BAILOUT,
                Some((lv, lim)) => { vsn[k] = lv; if lim { limited = true; } }
            }
        }
        for k in 0..nfet {
            let q = &fi[FET_I32 * k..FET_I32 * (k + 1)];
            let volt = |i: i32| if i >= 0 { xn[i as usize] } else { 0.0 };
            let (vg, vd) = (volt(q[1]) - volt(q[2]), volt(q[0]) - volt(q[2]));
            if !(vg.is_finite() && vd.is_finite() && fs[2 * k].is_finite() && fs[2 * k + 1].is_finite()) { return BAILOUT; }
            let (a, la) = limit_fet(vg, fs[2 * k]);
            let (b, lb) = limit_fet(vd, fs[2 * k + 1]);
            fsn[2 * k] = a; fsn[2 * k + 1] = b;
            if la || lb { limited = true; }
        }
        for k in 0..nbjt {
            let q = &bi[BJT_I32 * k..BJT_I32 * (k + 1)];
            let f = &bf[BJT_F64 * k..BJT_F64 * (k + 1)];
            let volt = |i: i32| if i >= 0 { xn[i as usize] } else { 0.0 };
            let p = f[0];
            let (vlim, vcrit) = (BJT_LIMIT_VT, f[18]);
            let ra = match limit_junction(p * (volt(q[1]) - volt(q[2])), p * bs[2 * k], vlim, vcrit) { Some(r) => r, None => return BAILOUT };
            let rb = match limit_junction(p * (volt(q[1]) - volt(q[0])), p * bs[2 * k + 1], vlim, vcrit) { Some(r) => r, None => return BAILOUT };
            let (mut be, mut bc) = (ra.0, rb.0);
            if q[21] != 0 && !bjt_in_domain(p * be, p * bc, f, q[22] != 0) {
                let mut factor = 1.0;
                let mut j = 0;
                while j < 60 && !bjt_in_domain(p * be, p * bc, f, q[22] != 0) {
                    factor *= 0.5;
                    be = bs[2 * k] + factor * (ra.0 - bs[2 * k]);
                    bc = bs[2 * k + 1] + factor * (rb.0 - bs[2 * k + 1]);
                    j += 1;
                }
                if !bjt_in_domain(p * be, p * bc, f, q[22] != 0) { return BAILOUT; }
                limited = true;
            }
            bsn[2 * k] = p * be;
            bsn[2 * k + 1] = p * bc;
            if ra.1 || rb.1 { limited = true; }
        }
        let mut ok = h.iter > 1;
        let mut finite = true;
        for i in 0..n {
            let dx = (xn[i] - x[i]).abs();
            if !dx.is_finite() { finite = false; }
            let tol = if i < h.nodes as usize { vntol } else { abstol };
            if !(dx <= tol + reltol * xn[i].abs()) { ok = false; }
        }
        x.copy_from_slice(xn);
        vs.copy_from_slice(vsn);
        fs.copy_from_slice(fsn);
        bs.copy_from_slice(bsn);
        if !finite { return BAILOUT; }
        if ok && !limited { return CONVERGED; }
    }
}
