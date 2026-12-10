// Upright text of symbols (docs/UI-CONVENTIONS.md, "Texto em pé"): shared by every symbol renderer of the editor (EEVL Spice,
// Fast Sim). Texts never rotate or mirror with the component: the anchor POINT turns with it, the letters stay readable.
// Pure (no DOM): returns SVG attribute values.
import {transformVector} from './document.js?v=1.1.183';

const clean = (n) => (Object.is(n, -0) ? 0 : Math.round(n * 1e6) / 1e6);
/**
 * Linear part [a b c d] of the matrix that, placed inside the component's group at local point (cx, cy), cancels the component's
 * rotation / mirror: the inverse of the placement's linear part (mirror x, then clockwise rotation).
 */
export function uprightMatrix(component) {
  const u = transformVector({x: 1, y: 0}, component.rotation ?? 0, !!component.mirror), v = transformVector({x: 0, y: 1}, component.rotation ?? 0, !!component.mirror);
  const det = u.x * v.y - v.x * u.y;
  return [v.y / det, -u.y / det, -v.x / det, u.x / det].map(clean);
}
/** SVG `transform` that keeps text upright (never rotated or mirrored) at local point (cx, cy), whatever the placement of the component. */
export function uprightTransform(component, cx, cy) {
  return `translate(${cx} ${cy}) matrix(${uprightMatrix(component).join(' ')} 0 0)`;
}

/** Local direction vectors of the named preferences ('center' = no offset: the text is centred on its point). */
const PREFER = Object.freeze({center: [0, 0], up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], 'up-right': [1, -1], 'up-left': [-1, -1], 'down-right': [1, 1], 'down-left': [-1, 1]});
/**
 * Text alignment for a text whose anchor point sits on the side `prefer` of what it labels (a wire, a pin, a body), given in the
 * component's LOCAL frame ('up' | 'down' | 'left' | 'right' | 'up-right' | ... | 'center', or a vector {x, y}). The direction is turned
 * with the component (transformVector) and the text grows away from the anchor on that side of the SCREEN, so a name beside a wire never
 * runs over the wire and every label stays upright and aligned in the 8 orientations:
 *   screen x > 0 -> text-anchor 'start', x < 0 -> 'end', 0 -> 'middle';
 *   screen y < 0 -> dominant-baseline 'text-after-edge' (the text sits above the point), y > 0 -> 'text-before-edge' (below), 0 -> 'central'.
 * Returns {anchor, baseline, dir:{x, y}} (dir = the screen direction, signs only).
 */
export function labelAnchor(component, prefer = 'center') {
  const v = typeof prefer === 'string' ? PREFER[prefer] ?? [0, 0] : [Number(prefer?.x) || 0, Number(prefer?.y) || 0];
  const w = transformVector({x: v[0], y: v[1]}, component?.rotation ?? 0, !!component?.mirror);
  const sx = Math.sign(clean(w.x)), sy = Math.sign(clean(w.y));
  return {anchor: sx > 0 ? 'start' : sx < 0 ? 'end' : 'middle', baseline: sy < 0 ? 'text-after-edge' : sy > 0 ? 'text-before-edge' : 'central', dir: {x: sx + 0, y: sy + 0}};
}
