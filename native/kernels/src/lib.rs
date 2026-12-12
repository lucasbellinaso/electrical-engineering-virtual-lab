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
