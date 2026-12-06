// Validation shared by the presenter transport. All received content is data.
import { validMirror } from '../../assets/js/presenter/mirror-schema.js?v=1.1.90';
import { validPlainData as data } from '../../assets/js/presenter/schema.js?v=1.1.90';
import { validItems, validPoint as point, validAnnotationAction, validToolPreferences } from '../../assets/js/annotations/schema.js?v=1.1.87';
export { validItems } from '../../assets/js/annotations/schema.js?v=1.1.87';
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const integer = x => Number.isSafeInteger(x) && x >= 0;
const exact = (o, keys) => object(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
const text = (x, max) => typeof x === 'string' && x.length <= max;
export function validOptions(o) {
  return exact(o, ['layout', 'showConsole', 'fontSize']) && ['mirror', 'split', 'editor', 'figure'].includes(o.layout) && typeof o.showConsole === 'boolean' && [18, 22, 26].includes(o.fontSize);
}
export function validAction(a) {
  if (!object(a)) return false;
  if (validAnnotationAction(a)) return true;
  return a.type === 'options' && exact(a, ['type', 'options']) && validOptions(a.options);
}
// Cloneable plain data only, with a bound on nesting. NaN and infinities can occur in figure data.
export function validState(s) {
  if (!object(s) || !data(s)) return false;
  if (s.options?.layout === 'mirror' && !validMirror(s.mirror)) return false;
  if (s.pointer !== undefined && s.pointer !== null && !point(s.pointer)) return false;
  if (s.toolPrefs !== undefined && !validToolPreferences(s.toolPrefs)) return false;
  const d = s.document, c = s.console, f = s.figure;
  if (!object(d) || !text(d.id, 512) || !text(d.name, 1024) || !text(d.text, 1000000) || !integer(d.revision) || !Array.isArray(d.selections) || d.selections.length > 1000 || !d.selections.every(p => object(p) && integer(p.anchor) && integer(p.head) && p.anchor <= d.text.length && p.head <= d.text.length) || !object(d.scroll) || !integer(d.scroll.anchor) || d.scroll.anchor > d.text.length || !Number.isFinite(d.scroll.offset) || !Number.isFinite(d.scroll.left)) return false;
  if (!object(c) || !text(c.text, 2 * 1024 * 1024) || !integer(c.revision)) return false;
  if (f !== null && (!object(f) || !integer(f.id) || !integer(f.revision) || !object(f.spec) || !Array.isArray(f.spec.axes) || !f.spec.axes.every(a => object(a) && Array.isArray(a.traces)) || ![null, 'on', 'off'].includes(f.gridOverride) || ![null, 'on', 'off'].includes(f.legendOverride))) return false;
  return ['pt-BR', 'en', 'es'].includes(s.lang) && ['light', 'dark'].includes(s.theme) && validOptions(s.options) && object(s.annotations) && Object.keys(s.annotations).length <= 32 && Object.entries(s.annotations).every(([k, v]) => text(k, 512) && validItems(v)) && text(s.annotationContext, 512);
}
