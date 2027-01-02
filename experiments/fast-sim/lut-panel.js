import {parseLutCsv, lutCsvText, literalLutTable, lutSurfaceAxes, previewTable, MAX_LUT_CSV_CHARS, PREVIEW_MAX_POINTS} from '../../assets/js/fastsim/lut-table.js';
import {buildScene, rotateCamera, DEFAULT_VIEW} from '../../assets/js/ui/figures/figure-3d-core.js';
import {DEFAULT_THEME} from '../../assets/js/ui/figures/figures-plot.js';

const NS = 'http://www.w3.org/2000/svg';
const DRAG_DEG_PER_PX = 0.4;

/**
 * Properties of the 2-D `lut` block: explicit CSV import (validated before anything changes), CSV export and a local 3-D surface preview (SVG, no simulation
 * dependency). The preview only shows literal tables; a table given by expressions says so. Plan C4b.
 */
export function buildLutPanel(comp, {h, t, get, set, subscribe}) {
  if (comp.type !== 'lut') return null;
  const box = h('div', {class: 'eev-field eev-lut-table'});
  const input = h('input', {type: 'file', accept: '.csv,.txt,.tsv,text/csv,text/plain', hidden: true});
  const importBtn = h('button', {type: 'button', class: 'eev-btn', 'data-act': 'lut-import', text: t('lut.import')});
  const exportBtn = h('button', {type: 'button', class: 'eev-btn', 'data-act': 'lut-export', text: t('lut.export')});
  const status = h('p', {class: 'eev-field-hint', 'aria-live': 'polite', text: t('lut.format')});
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('lut.previewLabel')); svg.setAttribute('viewBox', '0 0 320 220'); svg.style.width = '100%'; svg.style.maxHeight = '260px'; svg.style.touchAction = 'none';
  const note = h('p', {class: 'eev-field-hint', text: ''});
  const actions = h('div', {class: 'eev-actions fs-files'}, importBtn, exportBtn, input);
  box.append(h('strong', {text: t('lut.title')}), actions, status, svg, note);
  let cam = {az: DEFAULT_VIEW.az, el: DEFAULT_VIEW.el, zoom: 1}, table = null, view = null;
  const reasonOf = ({code, params}) => t('lut.err.' + code, params);

  const show = (message, alert = false) => { status.textContent = message; if (alert) status.setAttribute('role', 'alert'); else status.removeAttribute('role'); };
  const paint = () => {
    if (!view) { svg.replaceChildren(); svg.hidden = true; return; }
    svg.hidden = false;
    svg.innerHTML = buildScene(lutSurfaceAxes(view.x, view.y, view.z, {xlabel: 'X (u)', ylabel: 'Y (v)', zlabel: 'Z (y)'}), {width: 320, height: 220, theme: DEFAULT_THEME, cam, uid: 'lut'}).markup;
  };
  const refresh = () => {
    const is2d = String(get('dimension') ?? '1') === '2';
    box.hidden = !is2d;
    if (!is2d) return;
    const lit = literalLutTable({xtab: get('xtab'), ytab: get('ytab'), ztab: get('ztab')});
    table = lit && !lit.error ? lit : null;
    view = table ? previewTable(table, PREVIEW_MAX_POINTS) : null;   // the preview has its own budget; the export keeps the whole table
    note.textContent = lit?.error ? t('lut.invalid', {reason: reasonOf(lit.error)}) : !table ? t('lut.previewNone')
      : view.decimated ? t('lut.previewDecimated', {nx: table.x.length, ny: table.y.length, px: view.x.length, py: view.y.length}) : t('lut.previewNote', {nx: table.x.length, ny: table.y.length});
    exportBtn.disabled = !table;
    paint();
  };
  importBtn.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const f = input.files?.[0]; input.value = ''; if (!f) return;
    if (f.size > MAX_LUT_CSV_CHARS) { show(t('lut.error', {name: f.name, message: reasonOf({code: 'tooLarge', params: {}})}), true); return; }   // before reading the file
    try {
      const parsed = parseLutCsv(await f.text());
      set('xtab', parsed.xtab); set('ytab', parsed.ytab); set('ztab', parsed.ztab);
      show(t('lut.imported', {name: f.name, nx: parsed.nx, ny: parsed.ny}));
    } catch (e) { show(t('lut.error', {name: f.name, message: e.code ? reasonOf(e) : String(e.message)}), true); }   // nothing was changed
  });
  exportBtn.addEventListener('click', () => {
    if (!table) return;
    let text;
    try { text = lutCsvText(table.x, table.y, table.z); } catch (e) { show(t('lut.exportError', {message: e.code ? reasonOf(e) : String(e.message)}), true); return; }
    const url = URL.createObjectURL(new Blob([text], {type: 'text/csv'}));
    const a = h('a', {href: url, download: `${comp.id || 'lut'}.csv`}); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  let drag = null;
  svg.addEventListener('pointerdown', (e) => { drag = {x: e.clientX, y: e.clientY}; try { svg.setPointerCapture?.(e.pointerId); } catch { /* synthetic or already released pointer */ } });
  svg.addEventListener('pointermove', (e) => {
    if (!drag || !view) return;
    cam = rotateCamera(cam, (e.clientX - drag.x) * DRAG_DEG_PER_PX, (e.clientY - drag.y) * DRAG_DEG_PER_PX);
    drag = {x: e.clientX, y: e.clientY}; paint();
  });
  const end = () => { drag = null; };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  svg.addEventListener('dblclick', () => { cam = {az: DEFAULT_VIEW.az, el: DEFAULT_VIEW.el, zoom: 1}; paint(); });
  subscribe(refresh); refresh();
  return box;
}
