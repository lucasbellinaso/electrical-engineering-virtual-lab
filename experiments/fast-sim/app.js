// EEVL Fast Sim (experimental page): block/circuit diagram editor + model tables + scripts + simulation settings + results, for the fast
// switched-systems simulator (docs/FAST-SIM.md). The diagram is the generic editor (assets/js/editor/) with the `fastsim` domain; the model
// is the `eevl-fastsim-model` JSON of section 3. The simulation runs in a module Worker (assets/js/fastsim/sim-worker.js). No eval, no innerHTML.
import {createRegistry, createDocument, fromJSON, emptyState} from '../../assets/js/editor/document.js?v=1.1.136';
import {createCommandStack} from '../../assets/js/editor/commands.js?v=1.1.136';
import {fastsimDomain, FASTSIM_CATEGORIES, FASTSIM_DOMAIN_ID, normalizeDiagram} from '../../assets/js/editor/domains/fastsim.js?v=1.1.136';
import {fastsimSymbolRenderer} from '../../assets/js/editor/domains/fastsim-view.js?v=1.1.136';
import {createEditorView} from '../../assets/js/editor/view/editor-view.js?v=1.1.136';
import {createFigurePanel} from '../script-studio/figures.js?v=1.1.90';
import {tranWaveformSpec} from '../../assets/js/circuits/analysis-figures.js';
import {strokeIcon} from '../../assets/js/ui/icons.js?v=1.1.136';
import {initShell, SPEC} from '../circuit-editor/shell.js?v=1.1.136';
import {MODEL_FORMAT, MODEL_VERSION, MAX_FILE_BYTES, SIM_FIELDS, newModel, checkModel, runMessage, fileStem} from './model-core.js?v=1.1.136';
import {createModelPanel} from './model-panel.js?v=1.1.136';
import {createCodeEditor} from './code-editor.js?v=1.1.136';
import {EXAMPLES, fetchExample} from './examples.js?v=1.1.136';

const LANGS = ['pt-BR', 'en', 'es'];
const WORKER_URL = new URL('../../assets/js/fastsim/sim-worker.js', import.meta.url);
const $ = (sel) => document.querySelector(sel);
const el = (tag, props = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const store = {get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* blocked */ } }};

// ---------- i18n (per-app locales.json: {lang:{key:text}}, "{name}" placeholders, fallback en -> key) ----------
let locales = {en: {}}, lang = 'en';
const tr = (key, params = {}) => {
  const raw = locales[lang]?.[key] ?? locales.en?.[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
};
const i18n = {t: tr};
function resolveLanguage() {
  const saved = store.get('eevl-language');
  if (LANGS.includes(saved)) return saved;
  const b = (navigator.language || 'en').toLowerCase();
  return b.startsWith('pt') ? 'pt-BR' : b.startsWith('es') ? 'es' : 'en';
}
function translateStatic() {
  document.documentElement.lang = lang;
  document.title = tr('pageTitle');
  for (const n of document.querySelectorAll('[data-m]')) if (!n.dataset.icon) n.textContent = tr(n.dataset.m);
  for (const n of document.querySelectorAll('[data-icon]')) {
    const label = tr(n.dataset.m), tip = n.dataset.mTip ? tr(n.dataset.mTip) : label;
    n.title = tip; n.setAttribute('aria-label', label);
  }
  for (const n of document.querySelectorAll('[data-m-title]')) n.title = tr(n.dataset.mTitle);
  for (const n of document.querySelectorAll('[data-m-ph]')) n.placeholder = tr(n.dataset.mPh);
  for (const n of document.querySelectorAll('[data-m-aria]')) n.setAttribute('aria-label', tr(n.dataset.mAria));
  const list = $('#help-list'); list.replaceChildren();
  for (let i = 1; i <= 6; i++) list.append(el('li', {}, tr('help.' + i)));
}
const system = matchMedia('(prefers-color-scheme: dark)');
function applyTheme(v) { document.documentElement.dataset.theme = v === 'auto' ? (system.matches ? 'dark' : 'light') : v; }

// ---------- diagram editor ----------
const registry = createRegistry([fastsimDomain]);
const doc = createDocument({domain: FASTSIM_DOMAIN_ID, registry});
const stack = createCommandStack(doc);
let view, shell, figures, modelPanel, codeEditor, activeType = null, model = newModel(), script = 'init', selectedKeys = [];

const typeLabel = (name) => { const s = tr('type.' + name); return s === 'type.' + name ? registry.getType(name).label : s; };
const defaultParams = (d) => Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default]));
function previewSvg(name) {
  const d = registry.getType(name), out = fastsimSymbolRenderer({id: 'P', type: name, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params: defaultParams(d)});
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), m = 6;
  svg.setAttribute('viewBox', `${out.bbox.x - m} ${out.bbox.y - m} ${out.bbox.w + 2 * m} ${out.bbox.h + 2 * m}`);
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false'); svg.append(out.node);
  return svg;
}
function buildPalette() {
  const box = $('#palette'); box.replaceChildren();
  for (const cat of FASTSIM_CATEGORIES) {
    const sec = el('section', {class: 'fs-cat', 'data-cat': cat.id, 'aria-labelledby': 'fs-cat-' + cat.id}), grid = el('div', {class: 'ce-palette-list'});
    sec.append(el('h3', {id: 'fs-cat-' + cat.id}, tr('cat.' + cat.id)), grid);
    for (const name of cat.types) {
      const b = el('button', {type: 'button', class: 'ce-pal', 'data-type': name, 'aria-pressed': String(activeType === name)});
      try { b.append(previewSvg(name)); } catch (e) { console.warn('preview', name, e); }
      b.append(el('span', {}, typeLabel(name)));
      b.addEventListener('click', () => { activeType = name; view.setTool('insert', {type: name, keep: true}); markPalette(); view.svg.focus({preventScroll: true}); });
      grid.append(b);
    }
    box.append(sec);
  }
  filterPalette();
}
const fold = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function filterPalette() {
  const q = fold($('#palette-search').value.trim());
  let shown = 0;
  for (const sec of document.querySelectorAll('.fs-cat')) {
    let any = 0;
    for (const b of sec.querySelectorAll('.ce-pal')) { const hit = !q || fold(b.textContent).includes(q) || fold(b.dataset.type).includes(q) || fold(tr('cat.' + sec.dataset.cat)).includes(q); b.hidden = !hit; if (hit) any++; }
    sec.hidden = !any; shown += any;
  }
  $('#palette-none').hidden = shown > 0;
}
function markPalette() { for (const b of document.querySelectorAll('.ce-pal')) b.setAttribute('aria-pressed', String(b.dataset.type === activeType)); }
function syncToolButtons() {
  const tool = view.getTool();
  for (const [id, t] of [['select', 'select'], ['wire', 'wire'], ['erase', 'erase']]) $('#tool-' + id).setAttribute('aria-pressed', String(tool === t));
  if (tool !== 'insert') activeType = null;
  markPalette();
}
const syncHistory = () => { $('#act-undo').disabled = !stack.canUndo; $('#act-redo').disabled = !stack.canRedo; };

// ---------- status, console ----------
const say = (text) => { $('#run-status').textContent = text; };
const CONSOLE_MAX = 2000;
function log(text, kind = 'info') {
  const out = $('#console-out'), line = el('span', {class: 'fs-line', 'data-kind': kind}, `[${new Date().toLocaleTimeString(lang)}] ${text}\n`);
  out.append(line);
  while (out.childElementCount > CONSOLE_MAX) out.firstElementChild.remove();
  out.scrollTop = out.scrollHeight;
}

// ---------- model <-> UI ----------
/** The whole model as it is now: tables + scripts + settings + the diagram (the editor's own JSON). */
function buildModel() {
  const tables = modelPanel.getTables(model);
  model = {...model, ...tables, format: MODEL_FORMAT, version: MODEL_VERSION, diagram: doc.toJSON()};
  return model;
}
function showSimFields() {
  const host = $('#sim-fields'); host.replaceChildren();
  for (const f of SIM_FIELDS) {
    const id = 'sim-' + f.key, err = el('p', {class: 'ce-sim-err', id: id + '-err', hidden: true});
    const input = el('input', {id, type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': err.id, 'data-key': f.key});
    input.value = String(model.simulation[f.key]);
    input.addEventListener('input', () => {
      const v = Number(input.value.trim().replace(',', '.'));
      const ok = input.value.trim() !== '' && Number.isFinite(v) && v >= f.min && (f.min > 0 || v > 0) && (!f.int || Number.isInteger(v));
      input.toggleAttribute('aria-invalid', !ok); if (!ok) input.setAttribute('aria-invalid', 'true');
      err.hidden = ok; err.textContent = ok ? '' : tr('sim.invalid', {name: tr('sim.' + f.key)});
      if (ok) model.simulation = {...model.simulation, [f.key]: v};
    });
    host.append(el('div', {class: 'ce-sim-field'}, ''));
    host.lastChild.append(el('label', {for: id}, tr('sim.' + f.key)), input, err);
  }
}
const simValid = () => !document.querySelector('#sim-fields [aria-invalid="true"]');
function showScript() {
  codeEditor?.setLabel(tr('script.' + script));
  $('#script-hint').textContent = tr(`script.${script}Hint`);
}
function selectScript(key) {
  if (codeEditor) model.scripts[script] = codeEditor.getText();
  script = key;
  codeEditor?.setText(model.scripts[key] ?? ''); showScript();
}
/** Put a validated model in every part of the page (tables, scripts, settings, diagram) as one undoable diagram change. */
function loadModel(m, undoLabel) {
  let loaded = null;
  if (m.diagram) loaded = fromJSON(m.diagram, registry);   // throws EditorError with a readable message: nothing changes then
  model = {...m, scripts: {...m.scripts}, simulation: {...m.simulation}};
  stack.applyState(loaded ? loaded.state : emptyState(FASTSIM_DOMAIN_ID), undoLabel);
  stack.clearHistory(); syncHistory();
  modelPanel.setModel(model); showSimFields();
  codeEditor?.setText(model.scripts[script] ?? '');
  view.fit(); view.svg.focus({preventScroll: true});
}

// ---------- files ----------
function download(name, mime, text) {
  const url = URL.createObjectURL(new Blob([text], {type: mime + ';charset=utf-8'}));
  const a = el('a', {href: url, download: name}); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function saveModelFile() {
  const m = buildModel(), name = fileStem(m) + '.json';
  download(name, 'application/json', JSON.stringify(m, null, 1) + '\n'); say(tr('file.saved', {name}));
}
/** Opens model text (JSON). Returns {ok, message?}. */
function openModelText(text, name) {
  try {
    if (text.length > MAX_FILE_BYTES) throw new Error(tr('file.tooBig', {mb: MAX_FILE_BYTES / 1048576}));
    const r = checkModel(JSON.parse(text));
    if (!r.ok) throw new Error(r.message);
    loadModel(r.model, tr('file.openUndo'));
  } catch (e) {
    const message = String(e?.message ?? e); say(tr('file.error', {name, message})); log(tr('file.error', {name, message}), 'error');
    return {ok: false, message};
  }
  say(tr('file.opened', {name})); log(tr('file.opened', {name}));
  return {ok: true};
}
function newModelAction() { loadModel(newModel(), tr('file.newUndo')); say(tr('file.newDone')); }
function fillExamples() {
  const sel = $('#example-select');
  sel.replaceChildren(el('option', {value: ''}, tr('tb.examples')), ...EXAMPLES.map((e) => el('option', {value: e.id}, tr('example.name.' + e.id))));
  sel.value = ''; sel.setAttribute('aria-label', tr('tb.examplesTip'));
}
async function openExample(id) {
  const ex = EXAMPLES.find((e) => e.id === id); if (!ex) return {ok: false};
  const name = tr('example.name.' + id);
  say(tr('example.loading'));
  try { return openModelText(JSON.stringify(await fetchExample(ex)), name); }
  catch (e) { const message = String(e?.message ?? e); say(tr('example.error', {name, message})); log(tr('example.error', {name, message}), 'error'); return {ok: false, message}; }
}

// ---------- simulation (module Worker) ----------
let worker = null, runId = 0, shownFigs = [], nextFig = 1;
const running = () => worker !== null;
function setRunning(on) {
  $('#run-sim').disabled = on; $('#stop-sim').hidden = !on; $('#run-progress').hidden = !on;
  if (on) $('#run-progress').value = 0;
}
function endRun() { if (worker) { worker.terminate(); worker = null; } setRunning(false); }
/** Figures from the worker (messages {type:'fig',ops,current}, bare ops, or specs) or, without any, one figure of the recorded scalar signals. */
function showResults(result) {
  const ops = [], close = shownFigs.map((id) => ({op: 'close', id}));
  const direct = [];
  for (const f of Array.isArray(result.figures) ? result.figures : []) {
    if (f?.type === 'fig') direct.push(f);
    else if (f?.op) ops.push(f);
    else if (f?.axes) { const id = f.id ?? nextFig++; ops.push({op: 'set', id, spec: {...f, id}}); }
  }
  let any = direct.length > 0 || ops.length > 0;
  if (close.length) figures.apply({type: 'fig', ops: close, current: 0});
  shownFigs = [];
  for (const m of direct) { figures.apply(m); for (const o of m.ops ?? []) if (o.op === 'set') shownFigs.push(o.id); }
  if (ops.length) { figures.apply({type: 'fig', ops, current: ops.findLast((o) => o.op === 'set')?.id ?? 0}); for (const o of ops) if (o.op === 'set') shownFigs.push(o.id); }
  if (!any && result.t && result.signals) {
    const nodes = Object.keys(result.signals).filter((k) => result.signals[k] && typeof result.signals[k][0] === 'number');
    if (nodes.length) {
      const id = nextFig++;
      const {spec} = tranWaveformSpec({nodes, time: result.t, nodeVoltages: result.signals}, {id, labels: {time: tr('run.timeAxis'), volt: '', title: tr('run.signalsFig')}});
      figures.apply({type: 'fig', ops: [{op: 'set', id, spec: {...spec, id}}], current: id}); shownFigs.push(id); any = true;
      log(tr('run.noFigures'));
    }
  }
  return any;
}
async function runSimulation() {
  if (running()) return;
  if (modelPanel.hasErrors() || !simValid()) { const m = tr('run.invalid', {message: modelPanel.hasErrors() ? tr('tab.model') : tr('tab.sim')}); say(m); log(m, 'error'); return; }
  if (!doc.state.components.length) { say(tr('run.empty')); log(tr('run.empty'), 'warn'); return; }
  if (codeEditor) model.scripts[script] = codeEditor.getText();
  const m = buildModel(), check = checkModel(m);
  if (!check.ok) { const text = tr('run.invalid', {message: check.message}); say(text); log(text, 'error'); return; }
  const id = ++runId, t0 = performance.now();
  setRunning(true); say(tr('run.starting')); log(tr('run.starting'));
  try { const head = await fetch(WORKER_URL, {method: 'HEAD', cache: 'no-cache'}); if (!head.ok) throw new Error(`HTTP ${head.status}`); }
  catch (e) { const text = tr('run.noWorker', {message: String(e?.message ?? e)}); say(text); log(text, 'error'); setRunning(false); return; }
  if (id !== runId) return;
  let w;
  try { w = new Worker(WORKER_URL, {type: 'module'}); }
  catch (e) { const text = tr('run.noWorker', {message: String(e?.message ?? e)}); say(text); log(text, 'error'); setRunning(false); return; }
  worker = w;
  const fail = (text) => { if (worker !== w) return; endRun(); say(text); log(text, 'error'); };
  w.onerror = (e) => { e.preventDefault?.(); fail(tr('run.noWorker', {message: e.message || e.filename || '?'})); };
  w.onmessageerror = () => fail(tr('run.error', {message: 'message error'}));
  w.onmessage = (ev) => {
    if (worker !== w) return;
    const msg = ev.data ?? {};
    if (msg.type === 'progress') { const pct = Math.max(0, Math.min(100, Math.round((msg.fraction ?? 0) * 100))); $('#run-progress').value = pct; say(tr('run.progress', {pct})); }
    else if (msg.type === 'log') log(String(msg.text ?? ''));
    else if (msg.type === 'error') fail(tr('run.error', {message: msg.message ?? '?'}));
    else if (msg.type === 'result') {
      endRun();
      const points = msg.t?.length ?? 0, ms = Math.round(performance.now() - t0);
      try { showResults(msg); } catch (e) { log(tr('run.error', {message: String(e?.message ?? e)}), 'error'); }
      say(tr('run.done', {ms, points})); log(tr('run.done', {ms, points}));
      if (msg.stats) log(tr('run.stats', {stats: JSON.stringify(msg.stats)}));
      selectTab('out', 'results');
      window.__fastSimLastResult = msg;
    }
  };
  w.postMessage(runMessage(m, m.diagram, normalizeDiagram));
}
function stopSimulation() { if (!running()) return; runId++; endRun(); say(tr('run.cancelled')); log(tr('run.cancelled'), 'warn'); }

// ---------- tabs (WAI-ARIA tablist, arrow keys) ----------
const tabLists = {};
function initTabs(name, list, onSelect) {
  const tabs = [...list.querySelectorAll('[role=tab]')];
  const select = (tab, focus = false) => {
    for (const t of tabs) {
      const on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
      const pane = document.getElementById(t.getAttribute('aria-controls')); if (pane && pane.getAttribute('role') === 'tabpanel' && !tabs.every((x) => x.getAttribute('aria-controls') === t.getAttribute('aria-controls'))) pane.hidden = !on;
    }
    if (focus) tab.focus();
    onSelect?.(tab);
  };
  list.addEventListener('click', (e) => { const t = e.target.closest('[role=tab]'); if (t) select(t); });
  list.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    const to = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
    if (to >= 0) { e.preventDefault(); select(tabs[to], true); }
  });
  tabLists[name] = {tabs, select};
}
function selectTab(group, key) {
  const t = tabLists[group]?.tabs.find((x) => x.id === `tab-${key}`);
  if (t) tabLists[group].select(t);
}

// ---------- inspector window (floating non-modal dialog on the selected component) ----------
function mountInspector() {
  const insp = view.inspector, root = insp.element, win = el('dialog', {class: 'ce-win ce-insp-win', 'aria-label': tr('inspector.title')});
  win.append(root); document.body.append(win);
  const place = () => {
    const r = win.getBoundingClientRect(), cv = $('#canvas').getBoundingClientRect();
    win.style.left = `${Math.max(4, Math.min(innerWidth - r.width - 4, cv.right - r.width - 14))}px`; win.style.top = `${Math.max(4, cv.top + 14)}px`;
  };
  const show = insp.show;
  insp.show = (id) => { if (!win.open) { const was = document.activeElement; win.show(); was?.focus?.({preventScroll: true}); } show(id); if (root.hidden) win.close(); else place(); };
  new MutationObserver(() => { const open = !root.hidden; if (open && !win.open) win.show(); else if (!open && win.open) win.close(); if (open) place(); }).observe(root, {attributes: true, attributeFilter: ['hidden']});
  win.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); win.querySelector('.eev-inspector-x')?.click(); } });
}

// ---------- boot ----------
async function boot() {
  try { locales = await (await fetch('locales.json', {cache: 'no-cache'})).json(); } catch { locales = {en: {}}; }
  lang = resolveLanguage(); $('#language').value = lang;
  let theme = store.get('eevl-theme'); if (!['auto', 'light', 'dark'].includes(theme)) theme = 'auto';
  $('#theme').value = theme; applyTheme(theme);
  system.addEventListener('change', () => { if (theme === 'auto') applyTheme(theme); });
  $('#theme').addEventListener('change', (e) => { theme = e.target.value; store.set('eevl-theme', theme); applyTheme(theme); });
  for (const n of document.querySelectorAll('[data-icon]')) n.prepend(strokeIcon(n.dataset.icon, {className: 'ce-icon'}));
  translateStatic(); fillExamples();

  view = createEditorView($('#canvas'), {doc, stack, registry, symbolRenderer: fastsimSymbolRenderer, i18n, grid: 10, onSelection: (keys) => { selectedKeys = keys; }});
  view.svg.addEventListener('eev-tool', syncToolButtons);
  mountInspector();
  SPEC.sizes.right.def = 460;   // the right dock holds tables and code: wider than the circuit editor's by default
  shell = initShell({layout: $('#ce-layout'), store: {get: (k) => store.get(k.replace('circuit-editor', 'fast-sim')), set: (k, v) => store.set(k.replace('circuit-editor', 'fast-sim'), v)}, tr});
  buildPalette(); syncHistory();

  modelPanel = createModelPanel({host: $('#pane-model'), tr, onChange: () => {}});
  showSimFields();
  initTabs('edit', $('[data-tabs=edit]'), (t) => { if (t.id === 'tab-scripts') codeEditor?.refresh(); });
  initTabs('out', $('[data-tabs=out]'));
  initTabs('scripts', $('[data-tabs=scripts]'), (t) => selectScript(t.dataset.script));
  codeEditor = await createCodeEditor({host: $('#script-host'), label: tr('script.init'), text: model.scripts.init, onChange: () => { model.scripts[script] = codeEditor.getText(); }});
  showScript();
  figures = createFigurePanel({layout: $('#fig-host'), nav: null});

  $('#palette-search').addEventListener('input', filterPalette);
  stack.subscribe(syncHistory);
  $('#language').addEventListener('change', (e) => {
    lang = e.target.value; store.set('eevl-language', lang); translateStatic(); fillExamples(); shell.refreshLabels(); buildPalette(); view.refresh(); modelPanel.refreshLabels(); showSimFields(); showScript();
  });
  const on = (id, fn) => $(id).addEventListener('click', fn);
  on('#tool-select', () => view.setTool('select')); on('#tool-wire', () => view.setTool('wire')); on('#tool-erase', () => view.setTool('erase'));
  on('#act-undo', () => view.undo()); on('#act-redo', () => view.redo()); on('#act-rotate', () => view.rotate()); on('#act-mirror', () => view.mirror());
  on('#act-delete', () => view.remove()); on('#act-zoom-in', () => view.zoomBy(1.25)); on('#act-zoom-out', () => view.zoomBy(1 / 1.25)); on('#act-fit', () => view.fit());
  on('#act-new', newModelAction); on('#act-save-file', saveModelFile); on('#act-open-file', () => $('#file-input').click());
  on('#run-sim', runSimulation); on('#stop-sim', stopSimulation); on('#console-clear', () => $('#console-out').replaceChildren());
  $('#example-select').addEventListener('change', (e) => { const id = e.target.value; e.target.value = ''; if (id) openExample(id); });
  $('#file-input').addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) { say(tr('file.error', {name: f.name, message: tr('file.tooBig', {mb: MAX_FILE_BYTES / 1048576})})); return; }
    openModelText(await f.text(), f.name);
  });
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's' && !e.shiftKey) { e.preventDefault(); saveModelFile(); }
    else if (k === 'o' && !e.shiftKey) { e.preventDefault(); $('#file-input').click(); }
    else if (k === 'enter') { e.preventDefault(); runSimulation(); }
  });
  if (new URLSearchParams(location.search).get('test') === '1') {
    window.__fastSimTest = {doc, stack, view, registry, shell, figures, buildModel, openModelText, openExample, runSimulation, loadModel, tr, get model() { return model; }, modelPanel, codeEditor};
  }
  document.documentElement.dataset.ready = '1';
}
boot().catch((e) => { document.documentElement.dataset.error = String(e?.message ?? e); console.error(e); });
