// Signal-direction arrows shared by the block diagrams of EEVL Spice (block-symbols.js) and Fast Sim (domains/fastsim-view.js).
// Pure geometry (no DOM, no domain): one arrowhead and one rule, so both simulators draw the same figure.
//
// Rules (docs/SHARED-COMPONENTS.md, block diagrams):
//  - the head is OPEN (two strokes in a V, no fill), 6 px long and 7 px wide;
//  - only INPUTS get a head (tip on the body); outputs get none;
//  - logic gates (IEEE) and NOT get no heads at all: their shape already points.

/** Length and width (px) of the arrowhead. */
export const ARROW_LEN = 6, ARROW_WIDTH = 7;
const round = (v) => Math.round(v * 100) / 100;
/**
 * Path data of an open arrowhead whose tip is (x, y) and that points along the unit vector (dx, dy); default: to the right (+x).
 * Example: openArrow(10, 0) -> "M4 -3.5L10 0L4 3.5".
 */
export function openArrow(x, y, dx = 1, dy = 0) {
  const nx = dy, ny = -dx, h = ARROW_WIDTH / 2;   // normal of the direction (first vertex on the upper side for an arrow to the right, as the meters' arrows)
  const bx = x - dx * ARROW_LEN, by = y - dy * ARROW_LEN;
  return `M${round(bx + nx * h)} ${round(by + ny * h)}L${round(x)} ${round(y)}L${round(bx - nx * h)} ${round(by - ny * h)}`;
}
/** Shapes without any arrow (the body already points): NOT and the IEEE logic gates. */
export const NO_ARROW_SHAPES = Object.freeze(['not', 'and', 'nand', 'or', 'nor', 'xor', 'xnor', 'logic']);
/** True when a block of this shape draws arrowheads on its inputs (never on its outputs). */
export const hasInputArrows = (shape) => !NO_ARROW_SHAPES.includes(shape);
