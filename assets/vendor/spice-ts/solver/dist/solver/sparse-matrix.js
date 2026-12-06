/**
 * Sparse matrix using a Map-of-Maps (dictionary of keys) format.
 * Optimized for incremental assembly (stamping) and moderate sizes.
 * For very large circuits, replace with CSC format.
 */
export class SparseMatrix {
    size;
    rows = new Map();
    constructor(size) {
        this.size = size;
    }
    add(row, col, value) {
        if (value === 0)
            return;
        let rowMap = this.rows.get(row);
        if (!rowMap) {
            rowMap = new Map();
            this.rows.set(row, rowMap);
        }
        rowMap.set(col, (rowMap.get(col) ?? 0) + value);
    }
    /** Register a structural non-zero position without adding a value. */
    touch(row, col) {
        let rowMap = this.rows.get(row);
        if (!rowMap) {
            rowMap = new Map();
            this.rows.set(row, rowMap);
        }
        if (!rowMap.has(col)) {
            rowMap.set(col, 0);
        }
    }
    get(row, col) {
        return this.rows.get(row)?.get(col) ?? 0;
    }
    set(row, col, value) {
        if (value === 0) {
            this.rows.get(row)?.delete(col);
            return;
        }
        let rowMap = this.rows.get(row);
        if (!rowMap) {
            rowMap = new Map();
            this.rows.set(row, rowMap);
        }
        rowMap.set(col, value);
    }
    addMatrix(other, scale) {
        for (const [row, cols] of other.rows) {
            for (const [col, val] of cols) {
                this.add(row, col, scale * val);
            }
        }
    }
    clear() {
        this.rows.clear();
    }
    toDense() {
        const dense = [];
        for (let i = 0; i < this.size; i++) {
            dense[i] = [];
            for (let j = 0; j < this.size; j++) {
                dense[i][j] = this.get(i, j);
            }
        }
        return dense;
    }
    getRow(row) {
        return this.rows.get(row) ?? new Map();
    }
}
