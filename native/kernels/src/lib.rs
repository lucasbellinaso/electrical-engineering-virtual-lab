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

/// Refatoração com os pivôs anteriores da LU esparsa Gilbert–Peierls (spice-ts, MIT;
/// `GilbertPeierlsSolver.refactorWithPivots` em assets/vendor/spice-ts/solver/dist/solver/gilbert-peierls.js), na mesma
/// ordem de operações: fatores idênticos bit a bit. As estruturas (permutações, padrões de L e U, posições de
/// espalhamento, linhas zero) vêm da última fatoração completa em JavaScript. Retorna 1, ou 0 quando a sequência de pivôs
/// não vale mais para estes valores (o chamador refaz a fatoração completa em JavaScript). `x` (n) é trabalho.
#[no_mangle]
pub unsafe extern "C" fn sp_refactor(
    n: usize, col_perm: *const i32, a_col_ptr: *const i32, a_values: *const f64, scatter_pos: *const i32,
    l_col_ptr: *const i32, l_rows: *const i32, l_values: *mut f64, u_col_ptr: *const i32, u_rows: *const i32,
    u_values: *mut f64, nat_pos: *const i32, pivot_prefix: *const i32, zero_ptr: *const i32, zero_rows: *const i32,
    x: *mut f64, threshold: f64,
) -> u32 {
    let col_perm = from_raw_parts(col_perm, n);
    let a_col_ptr = from_raw_parts(a_col_ptr, n + 1);
    let nnz_a = a_col_ptr[n] as usize;
    let a_values = from_raw_parts(a_values, nnz_a);
    let scatter_pos = from_raw_parts(scatter_pos, nnz_a);
    let l_col_ptr = from_raw_parts(l_col_ptr, n + 1);
    let nnz_l = l_col_ptr[n] as usize;
    let l_rows = from_raw_parts(l_rows, nnz_l);
    let l_values = from_raw_parts_mut(l_values, nnz_l);
    let u_col_ptr = from_raw_parts(u_col_ptr, n + 1);
    let nnz_u = u_col_ptr[n] as usize;
    let u_rows = from_raw_parts(u_rows, nnz_u);
    let u_values = from_raw_parts_mut(u_values, nnz_u);
    let nat_pos = from_raw_parts(nat_pos, n);
    let pivot_prefix = from_raw_parts(pivot_prefix, n);
    let zero_ptr = from_raw_parts(zero_ptr, n + 1);
    let zero_rows = from_raw_parts(zero_rows, zero_ptr[n] as usize);
    let x = from_raw_parts_mut(x, n);
    for v in x.iter_mut() { *v = 0.0; }
    for j in 0..n {
        let col = col_perm[j] as usize;
        for p in a_col_ptr[col] as usize..a_col_ptr[col + 1] as usize { x[scatter_pos[p] as usize] = a_values[p]; }
        let u_start = u_col_ptr[j] as usize;
        let u_diag = u_col_ptr[j + 1] as usize - 1;
        for q in u_start..u_diag {
            let k = u_rows[q] as usize;
            let ukj = x[k];
            if ukj == 0.0 { return 0; }
            x[k] = 0.0;
            u_values[q] = ukj;
            for p in l_col_ptr[k] as usize..l_col_ptr[k + 1] as usize { x[l_rows[p] as usize] -= l_values[p] * ukj; }
        }
        for z in zero_ptr[j] as usize..zero_ptr[j + 1] as usize { if x[zero_rows[z] as usize] != 0.0 { return 0; } }
        let pivot_val = x[j];
        x[j] = 0.0;
        let l_start = l_col_ptr[j] as usize;
        let l_end = l_col_ptr[j + 1] as usize;
        let nat = nat_pos[j] as usize;
        let mut nat_abs = 0.0f64;
        let mut max_l = 0.0f64;
        let mut max_before_pivot = 0.0f64;
        let prefix_end = l_start + pivot_prefix[j] as usize;
        for p in l_start..l_end {
            let row = l_rows[p] as usize;
            let v = x[row];
            if v == 0.0 { return 0; }
            x[row] = 0.0;
            l_values[p] = v / pivot_val;
            let a = v.abs();
            if a > max_l { max_l = a; }
            if p < prefix_end && a > max_before_pivot { max_before_pivot = a; }
            if row == nat { nat_abs = a; }
        }
        let abs_pivot = pivot_val.abs();
        if nat == j {
            let max_val = if abs_pivot > max_l { abs_pivot } else { max_l };
            if !(max_val >= 1e-18) || !(abs_pivot >= threshold * max_val) { return 0; }
        } else if !(abs_pivot >= max_l) || !(abs_pivot > max_before_pivot) || nat_abs >= threshold * abs_pivot {
            return 0;
        }
        if !(abs_pivot >= 1e-18) { return 0; }
        u_values[u_diag] = pivot_val;
        for z in zero_ptr[j] as usize..zero_ptr[j + 1] as usize { x[zero_rows[z] as usize] = 0.0; }
    }
    1
}

/// Solução com os fatores L e U da LU esparsa (`GilbertPeierlsSolver.solve`, sem `acceptOverflow`), na mesma ordem de
/// operações. `b` (n) é lido e recebe a solução; `y` (n) é trabalho. Retorna -1, ou a coluna original do pivô em que
/// a solução estourou com lado direito finito (o JavaScript lança SingularMatrixError nessa coluna).
#[no_mangle]
pub unsafe extern "C" fn sp_solve(
    n: usize, perm: *const i32, col_perm: *const i32, l_col_ptr: *const i32, l_rows: *const i32, l_values: *const f64,
    u_col_ptr: *const i32, u_rows: *const i32, u_values: *const f64, y: *mut f64, b: *mut f64,
) -> i32 {
    let perm = from_raw_parts(perm, n);
    let col_perm = from_raw_parts(col_perm, n);
    let l_col_ptr = from_raw_parts(l_col_ptr, n + 1);
    let nnz_l = l_col_ptr[n] as usize;
    let l_rows = from_raw_parts(l_rows, nnz_l);
    let l_values = from_raw_parts(l_values, nnz_l);
    let u_col_ptr = from_raw_parts(u_col_ptr, n + 1);
    let nnz_u = u_col_ptr[n] as usize;
    let u_rows = from_raw_parts(u_rows, nnz_u);
    let u_values = from_raw_parts(u_values, nnz_u);
    let y = from_raw_parts_mut(y, n);
    let b = from_raw_parts_mut(b, n);
    let mut finite_rhs = true;
    for k in 0..n {
        let value = b[perm[k] as usize];
        y[k] = value;
        if value - value != 0.0 { finite_rhs = false; }
    }
    for j in 0..n {
        let yj = y[j];
        for p in l_col_ptr[j] as usize..l_col_ptr[j + 1] as usize { y[l_rows[p] as usize] -= l_values[p] * yj; }
    }
    for j in (0..n).rev() {
        let zj = y[j] / u_values[u_col_ptr[j + 1] as usize - 1];
        if finite_rhs && zj - zj != 0.0 { return col_perm[j]; }
        b[col_perm[j] as usize] = zj;
        for p in u_col_ptr[j] as usize..u_col_ptr[j + 1] as usize {
            let i = u_rows[p] as usize;
            if i < j { y[i] -= u_values[p] * zj; }
        }
    }
    -1
}
