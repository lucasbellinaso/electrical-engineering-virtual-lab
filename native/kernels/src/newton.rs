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

const MAX_EXPONENT: f64 = 80.0;

/// `Math.exp` do V8 (fdlibm `__ieee754_exp`, com `exp(1) = Math.E` como caso especial) e a `exp` desta toolchain coincidem
/// bit a bit fora desse caso (conferido em milhões de pontos pelos testes); `ln` não: usa-se a porta do
/// `__ieee754_log` do fdlibm, o algoritmo do `Math.log` do V8.
#[no_mangle]
pub extern "C" fn nt_exp(x: f64) -> f64 { js_exp(x) }
#[no_mangle]
pub extern "C" fn nt_log(x: f64) -> f64 { js_log(x) }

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
        if !finite { return BAILOUT; }
        if ok && !limited { return CONVERGED; }
    }
}
