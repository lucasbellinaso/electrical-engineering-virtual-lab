import { GilbertPeierlsSolver } from './gilbert-peierls.js';
/** Create a new sparse LU solver instance (Gilbert-Peierls algorithm). */
export function createSparseSolver() {
    return new GilbertPeierlsSolver();
}
