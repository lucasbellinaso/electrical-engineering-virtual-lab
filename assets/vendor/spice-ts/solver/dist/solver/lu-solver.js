import { toCsc } from './csc-matrix.js';
import { createSparseSolver } from './sparse-solver.js';
/**
 * Solve Ax = b using sparse LU decomposition (Gilbert-Peierls).
 * Drop-in replacement for the previous dense O(n³) solver.
 */
export function solveLU(A, b, variables = []) {
    const n = A.size;
    if (b.length !== n) {
        throw new Error(`Dimension mismatch: matrix is ${n}x${n}, b has length ${b.length}`);
    }
    const { csc } = toCsc(A);
    const solver = createSparseSolver();
    solver.analyzePattern(csc, variables);
    solver.factorize(csc);
    return solver.solve(b);
}
