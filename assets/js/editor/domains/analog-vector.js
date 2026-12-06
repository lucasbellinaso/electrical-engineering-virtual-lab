// Vector geometry of the tscircuit symbols used by the simulatable op-amp, MOSFETs and BJTs of the analog domain.
// Source: assets/vendor/tscircuit/schematic-symbols/generated/<name>.json (MIT, see that folder's LICENSE and UPSTREAM.md); numbers are
// copied unchanged (tscircuit units, y UP) and a test compares them with the vendored files. They are drawn here as numeric <path>
// and <circle> elements (never inline markup) so that the leads end exactly where the editor pins are. Local pixels:
//   X = scale x + tx,  Y = -scale y + ty   (origin = tscircuit origin, y down)
// scale/tx/ty are chosen so that the exact lead ends lie within a few pixels of grid pins (a straight extension line is drawn
// from the exact lead end to the grid pin; see analog.js descriptors for the pin offsets).
export const VECTOR_SYMBOLS = Object.freeze({
  opamp_no_power: Object.freeze({scale: 74, tx: 5.2, ty: 3.32,
    lines: [[[0.14,0.04],[-0.32,-0.21]],[[-0.32,0.31],[0.14,0.04]],[[-0.32,-0.21],[-0.32,0.31]],[[-0.32,0.18],[-0.57,0.18]],[[-0.32,-0.09],[-0.57,-0.09]],[[0.43,0.04],[0.15,0.04]]],
    filled: [[[-0.19,-0.09],[-0.27,-0.09]],[[-0.19,0.18],[-0.27,0.18]],[[-0.23,0.14],[-0.23,0.22]]],
    circles: []}),
  n_channel_e_mosfet_transistor: Object.freeze({scale: 36.36, tx: -10.91, ty: -3.64,
    lines: [[[-0.42,-0.1],[0.05,-0.11]],[[0.3,0.55],[0.3,0.11]],[[0.31,-0.55],[0.31,-0.01]],[[0.09,0.11],[0.31,0.11]],[[0.09,0.15],[0.09,0.07]],[[0.09,-0.1],[0.31,-0.1]],[[0.09,-0.08],[0.09,-0.15]],[[0.09,0.03],[0.09,-0.04]],[[0.09,0],[0.31,-0.01]],[[0.05,0.11],[0.05,-0.11]]],
    filled: [[[0.27,-0.04],[0.27,0.03],[0.2,0],[0.27,-0.04]]],
    circles: [[0.16,0,0.29]]}),
  p_channel_e_mosfet_transistor: Object.freeze({scale: 36.36, tx: -10.91, ty: -3.64,
    lines: [[[-0.42,-0.1],[0.05,-0.11]],[[0.3,0.55],[0.3,0.11]],[[0.31,-0.55],[0.31,-0.01]],[[0.09,0.11],[0.31,0.11]],[[0.09,0.15],[0.09,0.07]],[[0.09,-0.1],[0.31,-0.1]],[[0.09,-0.08],[0.09,-0.15]],[[0.09,0.03],[0.09,-0.04]],[[0.09,0],[0.31,-0.01]],[[0.05,0.11],[0.05,-0.11]]],
    filled: [[[0.2,0.03],[0.2,-0.04],[0.27,-0.01],[0.2,0.03]]],
    circles: [[0.16,0,0.29]]}),
  npn_bipolar_transistor: Object.freeze({scale: 36.36, tx: -10.54, ty: 0,
    lines: [[[-0.4,0],[0.06,-0.01]],[[0.07,0.27],[0.07,-0.28]],[[0.28,0.24],[0.08,0.11]],[[0.29,-0.24],[0.09,-0.11]],[[0.29,0.25],[0.29,0.55]],[[0.29,-0.55],[0.29,-0.25]]],
    filled: [[[0.19,-0.1],[0.12,-0.2],[0.22,-0.2],[0.19,-0.1]]],
    circles: [[0.14,0,0.29]]}),
  pnp_bipolar_transistor: Object.freeze({scale: 36.36, tx: -10.54, ty: 0,
    lines: [[[-0.4,0],[0.06,-0.01]],[[0.07,0.27],[0.07,-0.28]],[[0.28,0.24],[0.08,0.11]],[[0.29,-0.24],[0.09,-0.11]],[[0.29,0.25],[0.29,0.55]],[[0.29,-0.55],[0.29,-0.25]]],
    filled: [[[0.15,-0.23],[0.22,-0.12],[0.12,-0.12],[0.15,-0.23]]],
    circles: [[0.14,0,0.29]]}),
});

const r2 = (v) => Math.round(v * 100) / 100;
/**
 * Whitelisted SVG element descriptions ({tag, attrs}) of symbol `key`, in local pixels. `pins` maps tscircuit pin ids to the
 * exact lead-end positions in tscircuit units ([x, y], y up); `grid` maps the same ids to the grid pins {x, y} (px): a line from the
 * drawn lead end to the grid pin is added where they differ.
 */
export function vectorElements(key, pins, grid) {
  const v = VECTOR_SYMBOLS[key];
  if (!v) throw new RangeError('Unknown vector symbol: ' + key);
  const P = ([x, y]) => [r2(v.scale * x + v.tx), r2(-v.scale * y + v.ty)];
  const path = (pts, close) => 'M' + pts.map((p) => P(p).join(' ')).join('L') + (close ? 'Z' : '');
  const out = [];
  for (const pts of v.lines) out.push({tag: 'path', attrs: {d: path(pts, false), fill: 'none'}});
  for (const pts of v.filled) out.push({tag: 'path', attrs: {d: path(pts, true), fill: 'currentColor'}});
  for (const [x, y, r] of v.circles) { const [cx, cy] = P([x, y]); out.push({tag: 'circle', attrs: {cx, cy, r: r2(v.scale * r), fill: 'none'}}); }
  for (const [id, xy] of Object.entries(pins)) {
    const [px, py] = P(xy), g = grid[id];
    if (g && (Math.abs(g.x - px) > 0.01 || Math.abs(g.y - py) > 0.01)) out.push({tag: 'path', attrs: {d: `M${px} ${py}L${g.x} ${g.y}`, fill: 'none'}});
  }
  return out;
}
/** Exact lead-end position (local px) of a tscircuit pin. */
export function vectorPin(key, xy) {
  const v = VECTOR_SYMBOLS[key];
  return {x: r2(v.scale * xy[0] + v.tx), y: r2(-v.scale * xy[1] + v.ty)};
}
