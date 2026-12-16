// Rough memory estimate (bytes) of a structured-clonable value, for per-tab state budgets (doc-tabs registerState `size`).
// Typed arrays count their byteLength; plain numeric arrays 8 bytes per element; strings 2 bytes per character. DOM nodes are skipped
// (their weight is small and they are not walked). The walk is bounded: very large structures stop at `limit` nodes (counted as is).

export function estimateBytes(value, limit = 200000) {
  const seen = new Set();
  let nodes = 0, bytes = 0;
  const stack = [value];
  while (stack.length && nodes < limit) {
    const v = stack.pop(); nodes++;
    if (v === null || v === undefined) continue;
    const t = typeof v;
    if (t === 'number') { bytes += 8; continue; }
    if (t === 'boolean') { bytes += 4; continue; }
    if (t === 'string') { bytes += 2 * v.length; continue; }
    if (t !== 'object') continue;
    if (seen.has(v)) continue; seen.add(v);
    if (ArrayBuffer.isView(v)) { bytes += v.byteLength; continue; }
    if (v instanceof ArrayBuffer) { bytes += v.byteLength; continue; }
    if (typeof Node === 'function' && v instanceof Node) continue;
    if (Array.isArray(v)) {
      if (v.length > 64 && typeof v[0] === 'number' && typeof v[v.length - 1] === 'number') { bytes += 8 * v.length; continue; }   // long numeric array: do not walk it
      bytes += 8 * v.length; for (const x of v) stack.push(x); continue;
    }
    if (v instanceof Map) { for (const [k, x] of v) stack.push(k, x); continue; }
    for (const k of Object.keys(v)) { bytes += 2 * k.length; stack.push(v[k]); }
  }
  return bytes;
}
