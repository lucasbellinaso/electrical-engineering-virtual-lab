// Integer fields with − and + on the sides (the same control as the integer fields of the editors' Inspector), for pages that build their own forms.
// Mark an <input> with `data-int-stepper` (the module wraps every marked input on load) or call enhanceIntegerField(input) for inputs created later.
// Typing stays free; the buttons and the ↑ / ↓ keys step by the input's `step` (a whole number, default 1) inside [min, max]; a text input steps
// only from a written whole number. The input gets an `input` and a `change` event after each step, so the page's own listeners keep working.
const CSS = `.eevl-stepper{display:inline-flex;align-items:stretch;gap:2px;max-width:100%}
.eevl-stepper>input{flex:1 1 auto;min-width:0;text-align:center;-moz-appearance:textfield;appearance:textfield}
.eevl-stepper>input::-webkit-outer-spin-button,.eevl-stepper>input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.eevl-stepper>button{flex:0 0 auto;min-width:2em;padding:0 .5em;font:inherit;line-height:1;border:1px solid currentColor;border-radius:4px;background:transparent;color:inherit;cursor:pointer;opacity:.75}
.eevl-stepper>button:hover:not(:disabled){opacity:1}.eevl-stepper>button:focus-visible{outline:2px solid currentColor;outline-offset:1px}`;

// Constructed stylesheet (adoptedStyleSheets): allowed by a CSP without 'unsafe-inline' styles, unlike a <style> element.
const sheets = new WeakSet();
function ensureStyle(doc) {
  if (sheets.has(doc)) return;
  sheets.add(doc);
  try {
    const win = doc.defaultView, sheet = new win.CSSStyleSheet(); sheet.replaceSync(CSS);
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  } catch { /* old browser: the buttons stay unstyled but work */ }
}
const bound = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? undefined : Number(v));

/** Next value of a step from `text` (the field's content): whole numbers only, kept inside [min, max]. Returns null when the text is not a whole number. */
export function stepInteger(text, dir, {step = 1, min, max} = {}) {
  if (!/^\s*[+-]?\d+\s*$/.test(String(text))) return null;
  const by = Number.isInteger(step) && step > 0 ? step : 1;
  let next = Number(text) + dir * by;
  if (min !== undefined) next = Math.max(min, next);
  if (max !== undefined) next = Math.min(max, next);
  return next;
}

/** Wraps `input` with the − and + buttons (once). Returns the wrapper. */
export function enhanceIntegerField(input, {minusLabel = 'Decrease', plusLabel = 'Increase'} = {}) {
  if (!input || input.dataset.intStepperDone) return input?.parentElement;
  const doc = input.ownerDocument; ensureStyle(doc);
  input.dataset.intStepperDone = '1';
  const mk = (text, label, dir) => {
    const b = doc.createElement('button'); b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', label); b.title = label;
    b.addEventListener('click', () => stepBy(dir)); return b;
  };
  const stepBy = (dir) => {
    if (input.disabled || input.readOnly) return;
    const next = stepInteger(input.value === '' ? (input.defaultValue || '0') : input.value, dir, {step: bound(input.step), min: bound(input.min), max: bound(input.max)});
    if (next === null) { input.focus(); return; }
    input.value = String(next);
    input.dispatchEvent(new Event('input', {bubbles: true})); input.dispatchEvent(new Event('change', {bubbles: true}));
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); stepBy(e.key === 'ArrowUp' ? 1 : -1); } });
  const wrap = doc.createElement('span'); wrap.className = 'eevl-stepper';
  input.replaceWith(wrap);
  wrap.append(mk('−', minusLabel, -1), input, mk('+', plusLabel, 1));
  return wrap;
}

/** Enhances every `input[data-int-stepper]` under `root`. */
export function enhanceIntegerFields(root = document) {
  for (const el of root.querySelectorAll('input[data-int-stepper]')) enhanceIntegerField(el, {minusLabel: el.dataset.stepDown || 'Decrease', plusLabel: el.dataset.stepUp || 'Increase'});
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => enhanceIntegerFields());
  else enhanceIntegerFields();
}
