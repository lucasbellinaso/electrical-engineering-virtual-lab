/** Publication guide geometry; canvas units use CSS's 96 units per inch. */
export const UNITS_PER_MM = 96 / 25.4;
export const FIGURE_PRESETS = Object.freeze({
  ieeeSingle: Object.freeze({width: 88.9, height: 216}),
  ieeeDouble: Object.freeze({width: 182, height: 216}),
});
export function figureBox({x = 0, y = 0, width, height}) {
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0 || width > 2000 || height > 2000) throw new RangeError('Invalid figure dimensions');
  return {x, y, w: width * UNITS_PER_MM, h: height * UNITS_PER_MM};
}
export function rulerStep(pixelsPerMm) {
  if (!Number.isFinite(pixelsPerMm) || pixelsPerMm <= 0) return 10;
  return [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((n) => n * pixelsPerMm >= 48) ?? 10000;
}
