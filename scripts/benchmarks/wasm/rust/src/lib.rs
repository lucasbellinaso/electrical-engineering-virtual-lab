//! Protótipo de estudo: kernels numéricos do EEVL em Rust -> WebAssembly, sem dependências
//! nem wasm-bindgen (exports "C" com ponteiros na memória linear). Mesmos algoritmos das
//! versões JS em ../js/kernels.mjs, linha a linha, para isolar o efeito da linguagem.
use std::slice::{from_raw_parts, from_raw_parts_mut};

/// Reserva `n` f64 na memória linear (o JS cria um Float64Array sobre o ponteiro).
#[no_mangle]
pub extern "C" fn alloc_f64(n: usize) -> *mut f64 { let mut v: Vec<f64> = Vec::with_capacity(n); v.resize(n, 0.0); let p = v.as_mut_ptr(); core::mem::forget(v); p }
#[no_mangle]
pub extern "C" fn alloc_u32(n: usize) -> *mut u32 { let mut v: Vec<u32> = Vec::with_capacity(n); v.resize(n, 0); let p = v.as_mut_ptr(); core::mem::forget(v); p }

// ---------------------------------------------------------------------------------------------
// 1) Espaço de estados chaveado (núcleo de fastsim/network.js `step`): x <- Ad[k] x + Bd[k] [u;1]
//    Ad: ntopo*nx*nx, Bd: ntopo*nx*(nu+1) (última coluna = termo afim), topo: sequência por passo,
//    u: nu*nsteps, rec: nsteps (grava x[0]).
// ---------------------------------------------------------------------------------------------
#[inline(always)]
fn ss_one(nx: usize, nu: usize, ad: &[f64], bd: &[f64], x: &mut [f64], xn: &mut [f64], u: &[f64]) {
    let nb = nu + 1;
    for i in 0..nx {
        let mut s = bd[i * nb + nu];
        let ar = &ad[i * nx..i * nx + nx];
        for j in 0..nx { s += ar[j] * x[j]; }
        let br = &bd[i * nb..i * nb + nu];
        for j in 0..nu { s += br[j] * u[j]; }
        xn[i] = s;
    }
    x.copy_from_slice(xn);
}

#[no_mangle]
pub unsafe extern "C" fn ss_run(nx: usize, nu: usize, ntopo: usize, ad: *const f64, bd: *const f64, x: *mut f64,
                                u: *const f64, topo: *const u32, nsteps: usize, rec: *mut f64) {
    let ad = from_raw_parts(ad, ntopo * nx * nx);
    let bd = from_raw_parts(bd, ntopo * nx * (nu + 1));
    let x = from_raw_parts_mut(x, nx);
    let u = from_raw_parts(u, nu * nsteps);
    let topo = from_raw_parts(topo, nsteps);
    let rec = from_raw_parts_mut(rec, nsteps);
    let mut xn: Vec<f64> = Vec::with_capacity(nx); xn.resize(nx, 0.0);
    for k in 0..nsteps {
        let t = topo[k] as usize;
        ss_one(nx, nu, &ad[t * nx * nx..(t + 1) * nx * nx], &bd[t * nx * (nu + 1)..(t + 1) * nx * (nu + 1)], x, &mut xn, &u[k * nu..k * nu + nu]);
        rec[k] = x[0];
    }
}

/// Um único passo (para medir o custo de atravessar a fronteira JS<->WASM a cada passo).
#[no_mangle]
pub unsafe extern "C" fn ss_step(nx: usize, nu: usize, ad: *const f64, bd: *const f64, x: *mut f64, xn: *mut f64, u: *const f64) {
    ss_one(nx, nu, from_raw_parts(ad, nx * nx), from_raw_parts(bd, nx * (nu + 1)), from_raw_parts_mut(x, nx), from_raw_parts_mut(xn, nx), from_raw_parts(u, nu));
}

// ---------------------------------------------------------------------------------------------
// 2) LU densa com pivoteamento parcial, in place (A linha-a-linha n*n), resolve A x = b em b.
// ---------------------------------------------------------------------------------------------
#[no_mangle]
pub unsafe extern "C" fn dense_lu_solve(n: usize, a: *mut f64, b: *mut f64, piv: *mut u32) -> i32 {
    let a = from_raw_parts_mut(a, n * n);
    let b = from_raw_parts_mut(b, n);
    let piv = from_raw_parts_mut(piv, n);
    for k in 0..n {
        let mut p = k; let mut m = a[k * n + k].abs();
        for i in k + 1..n { let v = a[i * n + k].abs(); if v > m { m = v; p = i; } }
        if m == 0.0 { return -1; }
        piv[k] = p as u32;
        if p != k { for j in 0..n { a.swap(k * n + j, p * n + j); } b.swap(k, p); }
        let d = 1.0 / a[k * n + k];
        for i in k + 1..n {
            let f = a[i * n + k] * d;
            if f != 0.0 {
                a[i * n + k] = f;
                let (top, bot) = a.split_at_mut(i * n);
                let rk = &top[k * n + k + 1..k * n + n];
                let ri = &mut bot[k + 1..n];
                for j in 0..rk.len() { ri[j] -= f * rk[j]; }
                b[i] -= f * b[k];
            }
        }
    }
    for k in (0..n).rev() {
        let mut s = b[k];
        for j in k + 1..n { s -= a[k * n + j] * b[j]; }
        b[k] = s / a[k * n + k];
    }
    0
}

// ---------------------------------------------------------------------------------------------
// 3) Mini motor SPICE: transiente Backward Euler + Newton numa grade KxK de nós (R entre vizinhos,
//    C e diodo para a terra em cada nó, fonte senoidal no canto por R). Matriz em banda (ordem
//    natural, semibanda K), LU em banda sem pivoteamento (matriz diagonal-dominante).
// ---------------------------------------------------------------------------------------------
const VT: f64 = 0.025852;
const IS: f64 = 1e-14;

#[inline(always)]
fn diode(v: f64) -> (f64, f64) {
    let x = v / VT;
    let (e, em1) = if x <= 40.0 { let e = x.exp(); (e, e - 1.0) } else { let e0 = (40.0f64).exp(); (e0, e0 * (1.0 + x - 40.0) - 1.0) };
    (IS * em1 + 1e-12 * v, IS * e / VT + 1e-12)
}
#[inline(always)]
fn limit(vnew: f64, vold: f64) -> f64 {
    let vcrit = VT * (VT / (std::f64::consts::SQRT_2 * IS)).ln();
    if vnew > vcrit && (vnew - vold).abs() > 2.0 * VT {
        if vold > 0.0 { let arg = 1.0 + (vnew - vold) / VT; if arg > 0.0 { vold + VT * arg.ln() } else { vcrit } } else { VT * (vnew / VT).ln() }
    } else { vnew }
}

/// Retorna o total de iterações de Newton; grava v(nó final) por passo em rec.
#[no_mangle]
pub unsafe extern "C" fn grid_transient(k: usize, h: f64, nsteps: usize, r: f64, c: f64, amp: f64, freq: f64, x: *mut f64, rec: *mut f64) -> u32 {
    let n = k * k; let bw = k; let w = 2 * bw + 1;
    let x = from_raw_parts_mut(x, n);
    let rec = from_raw_parts_mut(rec, nsteps);
    let mut band: Vec<f64> = Vec::with_capacity(n * w); band.resize(n * w, 0.0);
    let mut gbase: Vec<f64> = Vec::with_capacity(n * w); gbase.resize(n * w, 0.0);
    let mut rhs: Vec<f64> = Vec::with_capacity(n); rhs.resize(n, 0.0);
    let mut xo: Vec<f64> = Vec::with_capacity(n); xo.resize(n, 0.0);
    let mut vl: Vec<f64> = Vec::with_capacity(n); vl.resize(n, 0.0);
    let g = 1.0 / r;
    let idx = |i: usize, j: usize| i * w + (j + bw - i);
    // estampa linear: resistores da grade + C/h + fonte (Norton) no nó 0
    for i in 0..n {
        let (row, col) = (i / k, i % k);
        if col + 1 < k { let j = i + 1; gbase[idx(i, i)] += g; gbase[idx(j, j)] += g; gbase[idx(i, j)] -= g; gbase[idx(j, i)] -= g; }
        if row + 1 < k { let j = i + k; gbase[idx(i, i)] += g; gbase[idx(j, j)] += g; gbase[idx(i, j)] -= g; gbase[idx(j, i)] -= g; }
        gbase[idx(i, i)] += c / h;
    }
    gbase[idx(0, 0)] += g;
    let mut iters: u32 = 0;
    for s in 0..nsteps {
        let t = (s + 1) as f64 * h;
        let vs = amp * f64::sin(2.0 * std::f64::consts::PI * freq * t);
        xo.copy_from_slice(x);
        for i in 0..n { vl[i] = x[i]; }
        for _it in 0..100 {
            iters += 1;
            band.copy_from_slice(&gbase);
            for i in 0..n { rhs[i] = c / h * xo[i]; }
            rhs[0] += vs * g;
            for i in 0..n {
                let v = vl[i];
                let (id, gd) = diode(v);
                band[idx(i, i)] += gd;
                rhs[i] -= id - gd * v;
            }
            // LU em banda sem pivoteamento, in place
            for p in 0..n {
                let inv = 1.0 / band[idx(p, p)];
                let iend = if p + bw + 1 < n { p + bw + 1 } else { n };
                for i in p + 1..iend {
                    let f = band[idx(i, p)] * inv;
                    if f == 0.0 { continue; }
                    band[idx(i, p)] = f;
                    let jend = iend;
                    for j in p + 1..jend { band[idx(i, j)] -= f * band[idx(p, j)]; }
                    rhs[i] -= f * rhs[p];
                }
            }
            for p in (0..n).rev() {
                let mut sum = rhs[p];
                let jend = if p + bw + 1 < n { p + bw + 1 } else { n };
                for j in p + 1..jend { sum -= band[idx(p, j)] * rhs[j]; }
                rhs[p] = sum / band[idx(p, p)];
            }
            let mut dmax = 0.0f64;
            for i in 0..n {
                let vn = limit(rhs[i], vl[i]);
                let d = (vn - vl[i]).abs(); if d > dmax { dmax = d; }
                vl[i] = vn;
            }
            if dmax < 1e-9 { break; }
        }
        x.copy_from_slice(&vl);
        rec[s] = x[n - 1];
    }
    iters
}

