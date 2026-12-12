//! Kernels numéricos do EEVL compilados para WebAssembly (docs/WASM-KERNELS.md).
//!
//! Cada kernel reproduz, na mesma ordem de operações de ponto flutuante, uma rotina JavaScript que continua sendo a
//! referência e o fallback; os resultados são idênticos bit a bit (WebAssembly não contrai a·b + c em FMA).
//! Interface: funções "C" sobre ponteiros da memória linear, sem wasm-bindgen. O JavaScript reserva e libera blocos
//! de f64 com `kernels_alloc`/`kernels_free` (assets/js/core/wasm-kernels.js).
use std::slice::{from_raw_parts, from_raw_parts_mut};

/// Versão da interface; o carregador recusa um módulo com outra versão e usa o JavaScript.
#[no_mangle]
pub extern "C" fn kernels_abi() -> u32 { 1 }

/// Reserva `n` f64 zerados; devolve o ponteiro (bytes). `n = 0` devolve um ponteiro não nulo que não deve ser lido.
#[no_mangle]
pub extern "C" fn kernels_alloc(n: usize) -> *mut f64 {
    Box::into_raw(vec![0.0f64; n].into_boxed_slice()) as *mut f64
}

/// Libera um bloco reservado por `kernels_alloc` com o mesmo `n`.
#[no_mangle]
pub unsafe extern "C" fn kernels_free(p: *mut f64, n: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, n)));
}

/// Passo do espaço de estados discreto (fastsim/network.js, `step` e `subCore`):
/// `xn[i] = Bd[i, nu] + Σj Ad[i, j]·x[j] + Σj Bd[i, j]·u[j]`, com `Ad` nx×nx e `Bd` nx×(nu+1) por linhas (a última
/// coluna de `Bd` é o termo constante). Mesma ordem das somas do JavaScript.
#[no_mangle]
pub unsafe extern "C" fn ss_matvec(nx: usize, nu: usize, ad: *const f64, bd: *const f64, x: *const f64, u: *const f64, xn: *mut f64) {
    let nb = nu + 1;
    let ad = from_raw_parts(ad, nx * nx);
    let bd = from_raw_parts(bd, nx * nb);
    let x = from_raw_parts(x, nx);
    let u = from_raw_parts(u, nu);
    let xn = from_raw_parts_mut(xn, nx);
    for i in 0..nx {
        let mut s = bd[i * nb + nu];
        let a = &ad[i * nx..i * nx + nx];
        for j in 0..nx { s += a[j] * x[j]; }
        let b = &bd[i * nb..i * nb + nu];
        for j in 0..nu { s += b[j] * u[j]; }
        xn[i] = s;
    }
}

/// Gauss–Jordan com pivotamento parcial de `core/matrix.js` (`kmsolve`), na mesma ordem de operações: resultado idêntico
/// bit a bit. `m` (n×(n+mb), por linhas: [A | B]) é destruída; `off` (n inteiros) é trabalho. Escreve X (n×mb, por
/// linhas) em `x`. Retorna 0, ou 1 se algum pivô tem módulo ≤ `tol` (matriz singular).
#[no_mangle]
pub unsafe extern "C" fn gj_solve(n: usize, mb: usize, m: *mut f64, off: *mut u32, x: *mut f64, tol: f64) -> u32 {
    let w = n + mb;
    let m = from_raw_parts_mut(m, n * w);
    let off = from_raw_parts_mut(off, n);
    let x = from_raw_parts_mut(x, n * mb);
    for i in 0..n { off[i] = (i * w) as u32; }
    for col in 0..n {
        let mut piv = col;
        let mut mx = m[off[col] as usize + col].abs();
        for r in col + 1..n {
            let v = m[off[r] as usize + col].abs();
            if v > mx { mx = v; piv = r; }
        }
        if mx <= tol { return 1; }
        off.swap(col, piv);
        let pc = off[col] as usize;
        let d = m[pc + col];
        for r in 0..n {
            if r == col { continue; }
            let pr = off[r] as usize;
            let f = m[pr + col] / d;
            if f == 0.0 { continue; }
            for j in col..w { m[pr + j] -= f * m[pc + j]; }
        }
    }
    for i in 0..n {
        let o = off[i] as usize;
        let d = m[o + i];
        for j in 0..mb { x[i * mb + j] = m[o + n + j] / d; }
    }
    0
}

mod sparse;
mod newton;

/// Produto real `out = A·B` (A m×p, B p×n, column-major; `out` é zerada aqui): mesma ordem de laços e de somas de
/// `mtimes` (runtime/ops.js): out[i, j] += A[i, l]·B[l, j] com l crescente.
#[no_mangle]
pub unsafe extern "C" fn mm_real(m: usize, p: usize, n: usize, a: *const f64, b: *const f64, out: *mut f64) {
    let a = from_raw_parts(a, m * p);
    let b = from_raw_parts(b, p * n);
    let out = from_raw_parts_mut(out, m * n);
    out.fill(0.0);
    for j in 0..n {
        let dst = &mut out[j * m..j * m + m];
        for l in 0..p {
            let br = b[j * p + l];
            let col = &a[l * m..l * m + m];
            for i in 0..m { dst[i] += col[i] * br; }
        }
    }
}
