// Transformer symbol shared by the editor domains (EEVL Spice and Fast Sim): the pin layout of an N-winding transformer and its drawing (coils, core,
// polarity dots) as plain geometry. Pure: no DOM; the callers turn the result into SVG nodes. Neither domain is imported here.
// Windings 1..P stand on the left, the rest on the right; each winding takes a row of 60 px with its two pins 40 px apart (y and y + 40).
import {transformVector} from './document.js?v=1.1.183';

/** Primary windings (left side) for each winding count; the rest are secondaries (right side). */
export const TRANSFORMER_PRIMARIES = Object.freeze({2: 1, 3: 1, 4: 2, 5: 2, 6: 3});
/** Port ids of winding j (1-based): the dotted terminal first. Two windings keep p1 p2 / s1 s2. */
export const transformerPortIds = (N, j) => (N === 2 ? (j === 1 ? ['p1', 'p2'] : ['s1', 's2']) : [`w${j}a`, `w${j}b`]);
/** Geometry shared by the descriptors and the symbol: pitch of 60 px per winding row, pins 40 px apart. */
export function transformerLayout(N) {
  const P = TRANSFORMER_PRIMARIES[N], S = N - P, rows = Math.max(P, S), wind = [];
  for (let j = 1; j <= N; j++) {
    const left = j <= P, i = left ? j - 1 : j - P - 1, count = left ? P : S, y = 10 + 60 * i + (rows - count) * 30;
    wind.push({j, left, y, ids: transformerPortIds(N, j)});
  }
  return {N, P, S, rows, height: 60 * rows, windings: wind};
}
/** One winding: lead from `a`, four half-turns, lead to `b` (the coil bulges towards the core); `width` is the symbol width. */
export function transformerWindingPath(a, b, width = 60) {
  const left = a.x === 0, x = left ? 20 : width - 20;
  const lead = (b.y - a.y) * 0.15, r = (b.y - a.y - 2 * lead) / 8;
  return `M${a.x} ${a.y}H${x}V${a.y + lead}` + `a${r} ${r} 0 0 ${left ? 1 : 0} 0 ${2 * r}`.repeat(4) + `V${b.y}H${b.x}`;
}
/**
 * Drawing of the symbol in the local box 60 x height: `paths` (path data: the four-half-turn coils with their leads, then the core) and `dots`
 * ({cx, cy, r}: polarity dot at the first terminal of every winding; `invert` moves the secondary's to its other end). Options: `core` 'bars'
 * (two vertical bars) or 'z' (common-mode choke, two windings only: the Z is drawn in the inverse of the placement `rotation` / `mirror`, so it
 * reads upright on the sheet), `showDots`, `invert`.
 */
export function transformerSymbolGeometry(N, {core = 'bars', showDots = true, invert = false, rotation = 0, mirror = false} = {}) {
  const lay = transformerLayout(N);
  let coils = '';
  for (const w of lay.windings) { const x = w.left ? 0 : 60; coils += transformerWindingPath({x, y: w.y}, {x, y: w.y + 40}); }
  const paths = [coils];
  if (N === 2 && core === 'z') {
    const u = transformVector({x: 1, y: 0}, rotation, !!mirror), v = transformVector({x: 0, y: 1}, rotation, !!mirror);
    const pt = ([zx, zy]) => `${+(30 + u.x * zx + u.y * zy).toFixed(3)} ${+(lay.height / 2 + v.x * zx + v.y * zy).toFixed(3)}`;
    paths.push(`M${pt([-16, -5])}L${pt([16, -5])}L${pt([-16, 5])}L${pt([16, 5])}`);
  } else paths.push(`M28 14V${lay.height - 14}M32 14V${lay.height - 14}`);
  const dots = [];
  if (showDots) for (const w of lay.windings) {
    const flipped = N === 2 && w.j === 2 && invert === true;
    dots.push({cx: w.left ? 14 : 46, cy: w.y + (flipped ? 35 : 5), r: 1.8});
  }
  return {layout: lay, width: 60, height: lay.height, paths, dots};
}
