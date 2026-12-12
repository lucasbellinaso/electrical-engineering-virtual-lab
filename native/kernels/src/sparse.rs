//! LU esparsa Gilbert–Peierls (spice-ts, MIT): refatoração com os pivôs da última fatoração completa e substituições.
//! Portas de `GilbertPeierlsSolver.refactorWithPivots` e `.solve` (assets/vendor/spice-ts/solver/dist/solver/
//! gilbert-peierls.js), na mesma ordem de operações: fatores e soluções idênticos bit a bit. As estruturas (permutações,
//! padrões de L e U, posições de espalhamento, linhas zero) vêm da última fatoração completa feita pelo JavaScript.
use std::slice::{from_raw_parts, from_raw_parts_mut};

/// Ponteiros para o espelho dos fatores na memória linear (ver `sparseLU` em core/wasm-kernels.js).
pub struct Mirror {
    pub n: usize,
    pub col_perm: *const i32, pub perm: *const i32, pub a_col_ptr: *const i32, pub scatter_pos: *const i32,
    pub l_col_ptr: *const i32, pub l_rows: *const i32, pub l_values: *mut f64,
    pub u_col_ptr: *const i32, pub u_rows: *const i32, pub u_values: *mut f64,
    pub nat_pos: *const i32, pub pivot_prefix: *const i32, pub zero_ptr: *const i32, pub zero_rows: *const i32,
    pub x: *mut f64,
}

impl Mirror {
    /// Refatora com os mesmos pivôs a partir de `a_values` (valores de A, na ordem do CSC). Devolve false quando a
    /// sequência de pivôs não vale mais para estes valores (o chamador refaz a fatoração completa em JavaScript).
    pub unsafe fn refactor(&self, a_values: *const f64, threshold: f64) -> bool {
        let n = self.n;
        let col_perm = from_raw_parts(self.col_perm, n);
        let a_col_ptr = from_raw_parts(self.a_col_ptr, n + 1);
        let nnz_a = a_col_ptr[n] as usize;
        let a_values = from_raw_parts(a_values, nnz_a);
        let scatter_pos = from_raw_parts(self.scatter_pos, nnz_a);
        let l_col_ptr = from_raw_parts(self.l_col_ptr, n + 1);
        let nnz_l = l_col_ptr[n] as usize;
        let l_rows = from_raw_parts(self.l_rows, nnz_l);
        let l_values = from_raw_parts_mut(self.l_values, nnz_l);
        let u_col_ptr = from_raw_parts(self.u_col_ptr, n + 1);
        let nnz_u = u_col_ptr[n] as usize;
        let u_rows = from_raw_parts(self.u_rows, nnz_u);
        let u_values = from_raw_parts_mut(self.u_values, nnz_u);
        let nat_pos = from_raw_parts(self.nat_pos, n);
        let pivot_prefix = from_raw_parts(self.pivot_prefix, n);
        let zero_ptr = from_raw_parts(self.zero_ptr, n + 1);
        let zero_rows = from_raw_parts(self.zero_rows, zero_ptr[n] as usize);
        let x = from_raw_parts_mut(self.x, n);
        for v in x.iter_mut() { *v = 0.0; }
        for j in 0..n {
            let col = col_perm[j] as usize;
            for p in a_col_ptr[col] as usize..a_col_ptr[col + 1] as usize { x[scatter_pos[p] as usize] = a_values[p]; }
            let u_start = u_col_ptr[j] as usize;
            let u_diag = u_col_ptr[j + 1] as usize - 1;
            for q in u_start..u_diag {
                let k = u_rows[q] as usize;
                let ukj = x[k];
                if ukj == 0.0 { return false; }
                x[k] = 0.0;
                u_values[q] = ukj;
                for p in l_col_ptr[k] as usize..l_col_ptr[k + 1] as usize { x[l_rows[p] as usize] -= l_values[p] * ukj; }
            }
            for z in zero_ptr[j] as usize..zero_ptr[j + 1] as usize { if x[zero_rows[z] as usize] != 0.0 { return false; } }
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
                if v == 0.0 { return false; }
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
                if !(max_val >= 1e-18) || !(abs_pivot >= threshold * max_val) { return false; }
            } else if !(abs_pivot >= max_l) || !(abs_pivot > max_before_pivot) || nat_abs >= threshold * abs_pivot {
                return false;
            }
            if !(abs_pivot >= 1e-18) { return false; }
            u_values[u_diag] = pivot_val;
            for z in zero_ptr[j] as usize..zero_ptr[j + 1] as usize { x[zero_rows[z] as usize] = 0.0; }
        }
        true
    }

    /// Substituições com L e U (`GilbertPeierlsSolver.solve` sem `acceptOverflow`). `b` (n) é lido e recebe a solução;
    /// `y` (n) é trabalho. Devolve -1, ou a coluna original do pivô em que a solução estourou com lado direito finito.
    pub unsafe fn solve(&self, y: *mut f64, b: *mut f64) -> i32 {
        let n = self.n;
        let perm = from_raw_parts(self.perm, n);
        let col_perm = from_raw_parts(self.col_perm, n);
        let l_col_ptr = from_raw_parts(self.l_col_ptr, n + 1);
        let nnz_l = l_col_ptr[n] as usize;
        let l_rows = from_raw_parts(self.l_rows, nnz_l);
        let l_values = from_raw_parts(self.l_values as *const f64, nnz_l);
        let u_col_ptr = from_raw_parts(self.u_col_ptr, n + 1);
        let nnz_u = u_col_ptr[n] as usize;
        let u_rows = from_raw_parts(self.u_rows, nnz_u);
        let u_values = from_raw_parts(self.u_values as *const f64, nnz_u);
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
}

/// Refatoração com os pivôs anteriores (ver `Mirror::refactor`). Retorna 1, ou 0 quando os pivôs não valem mais.
/// `x` (n) é trabalho.
#[no_mangle]
pub unsafe extern "C" fn sp_refactor(
    n: usize, col_perm: *const i32, a_col_ptr: *const i32, a_values: *const f64, scatter_pos: *const i32,
    l_col_ptr: *const i32, l_rows: *const i32, l_values: *mut f64, u_col_ptr: *const i32, u_rows: *const i32,
    u_values: *mut f64, nat_pos: *const i32, pivot_prefix: *const i32, zero_ptr: *const i32, zero_rows: *const i32,
    x: *mut f64, threshold: f64,
) -> u32 {
    let m = Mirror { n, col_perm, perm: std::ptr::null(), a_col_ptr, scatter_pos, l_col_ptr, l_rows, l_values, u_col_ptr, u_rows, u_values,
        nat_pos, pivot_prefix, zero_ptr, zero_rows, x };
    m.refactor(a_values, threshold) as u32
}

/// Solução com os fatores L e U (ver `Mirror::solve`). Retorna -1, ou a coluna original do pivô que estourou.
#[no_mangle]
pub unsafe extern "C" fn sp_solve(
    n: usize, perm: *const i32, col_perm: *const i32, l_col_ptr: *const i32, l_rows: *const i32, l_values: *const f64,
    u_col_ptr: *const i32, u_rows: *const i32, u_values: *const f64, y: *mut f64, b: *mut f64,
) -> i32 {
    let m = Mirror { n, col_perm, perm, a_col_ptr: std::ptr::null(), scatter_pos: std::ptr::null(), l_col_ptr, l_rows,
        l_values: l_values as *mut f64, u_col_ptr, u_rows, u_values: u_values as *mut f64, nat_pos: std::ptr::null(),
        pivot_prefix: std::ptr::null(), zero_ptr: std::ptr::null(), zero_rows: std::ptr::null(), x: std::ptr::null_mut() };
    m.solve(y, b)
}
