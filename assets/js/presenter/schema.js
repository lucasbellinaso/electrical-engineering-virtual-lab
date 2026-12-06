import { validMirror } from './mirror-schema.js?v=1.1.90';
import { validItems, validPoint, validToolPreferences, validAnnotationAction } from '../annotations/schema.js?v=1.1.87';
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const exact = (o, keys) => object(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o,k));
export function validPlainData(value, seen = new Set(), depth = 0) {
  if (value === null || ['string', 'boolean', 'number'].includes(typeof value)) return true;
  if (depth > 160 || !object(value) && !Array.isArray(value) || seen.has(value)) return false;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return false;
  seen.add(value);
  const ok = Object.values(value).every(v => validPlainData(v, seen, depth + 1));
  seen.delete(value);
  return ok;
}
export const validPresentationAction = validAnnotationAction;
export function validPresentationState(s) {
  if (!exact(s, ['mirror','lang','theme','options','annotations','annotationContext','pointer','toolPrefs']) || !validPlainData(s)) return false;
  if (!validMirror(s.mirror) || !['pt-BR','en','es'].includes(s.lang) || !['light','dark'].includes(s.theme)) return false;
  const o = s.options;
  if (!exact(o,['layout','showConsole','fontSize']) || o.layout !== 'mirror' || typeof o.showConsole !== 'boolean' || ![18,22,26].includes(o.fontSize)) return false;
  return (s.pointer === null || validPoint(s.pointer)) && validToolPreferences(s.toolPrefs) &&
    typeof s.annotationContext === 'string' && s.annotationContext.length <= 512 && object(s.annotations) &&
    Object.keys(s.annotations).length <= 32 && Object.entries(s.annotations).every(([k,v]) => k.length <= 512 && validItems(v));
}
