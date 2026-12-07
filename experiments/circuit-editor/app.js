// EEVL circuit editor (experimental page): palette + canvas + inspector + editable netlist (two-way sync) + operating point.
// Wires the generic editor (assets/js/editor/) to the analog domain package. No eval, no innerHTML.
import {createRegistry, createDocument, fromJSON} from '../../assets/js/editor/document.js?v=1.1.139';
import {createCommandStack} from '../../assets/js/editor/commands.js?v=1.1.139';
import {analogDomain, buildNetlist, NetlistError, ANALOG_DOMAIN_ID, formatSpiceNumber} from '../../assets/js/editor/domains/analog.js?v=1.1.139';
import {EXAMPLES} from './examples.js?v=1.1.139';
import {applyNetlistText} from '../../assets/js/editor/domains/analog-sync.js?v=1.1.139';
import {convertLtspiceAscToNetlist, LtspiceAscError} from '../../assets/js/editor/domains/ltspice-asc.js?v=1.1.139';
import {analogViewAdapter, setMeterReadings, meterReadings} from '../../assets/js/editor/domains/analog-view.js?v=1.1.139';
import {createEditorView} from '../../assets/js/editor/view/editor-view.js?v=1.1.139';
import {createFigurePanel} from '../../assets/js/ui/figures/figures.js?v=1.1.139';
import {strokeIcon} from '../../assets/js/ui/icons.js?v=1.1.139';
import {metersOf, meterValues, readingText} from '../../assets/js/circuits/meter-signals.js';
import {opampBode} from '../../assets/js/circuits/opamp-gbw.js';
import {acBodeSpec} from '../../assets/js/circuits/analysis-figures.js';
import {createCircuitAnalysisExecution} from '../../assets/js/circuits/analysis-execution.js';
import {initShell} from '../../assets/js/ui/editor-shell.js?v=1.1.139';
import {initMobile} from '../../assets/js/ui/editor-mobile.js?v=1.1.139';
import {createDocTabs} from '../../assets/js/ui/doc-tabs.js?v=1.1.139';
import {initSimulation} from './simulation.js?v=1.1.139';
import {initNetlistPanel} from './netlist-panel.js?v=1.1.139';
import {netlistNodeNames, displayNodeName} from './op-names.js?v=1.1.139';
import {initFolderPanel} from './folder-panel.js?v=1.1.139';
import {insertSubcircuitText, validateDiodeModelSelection} from './folder-core.js?v=1.1.139';

const LANGS = ['pt-BR', 'en', 'es'];
const $ = (sel) => document.querySelector(sel);
const el = (tag, props = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const store = {get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* blocked */ } }};

// ---------- i18n (repo format: {lang:{key:text}}, "{name}" placeholders, fallback en -> key) ----------
let locales = {en: {}}, lang = 'en';
// named `tr` (not `t`): scripts/check.mjs matches the helper call pattern against the global locales/ dictionaries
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
function addButtonIcons() {
  for (const n of document.querySelectorAll('[data-icon]')) n.prepend(strokeIcon(n.dataset.icon, {className: 'ce-icon'}));
}
function translateStatic() {
  document.documentElement.lang = lang;
  document.title = tr('pageTitle');
  for (const n of document.querySelectorAll('[data-m]')) if (!n.dataset.icon) n.textContent = tr(n.dataset.m);
  // Icon buttons: icon is static (added once); accessible name = label, tooltip = label + shortcut.
  for (const n of document.querySelectorAll('[data-icon]')) {
    const label = tr((n.dataset.m ?? n.querySelector('[data-m]')?.dataset.m)), tip = n.dataset.mTip ? tr(n.dataset.mTip) : label;
    n.title = tip;
    if (n.dataset.m) n.setAttribute('aria-label', label); else n.querySelector('[data-m]').textContent = label;
  }
  for (const n of document.querySelectorAll('[data-m-tip]:not([data-icon])')) { n.title = tr(n.dataset.mTip); n.setAttribute('aria-label', tr(n.dataset.m) + ' — ' + tr(n.dataset.mTip)); }
  for (const n of document.querySelectorAll('[data-m-title]')) n.title = tr(n.dataset.mTitle);
  for (const n of document.querySelectorAll('[data-m-ph]')) n.placeholder = tr(n.dataset.mPh);
  for (const n of document.querySelectorAll('[data-m-aria]')) n.setAttribute('aria-label', tr(n.dataset.mAria));
  const list = $('#help-list'); list.replaceChildren();
  for (let i = 1; i <= 6; i++) list.append(el('li', {}, tr('help.' + i)));
}
// ---------- theme ----------
const system = matchMedia('(prefers-color-scheme: dark)');
function applyTheme(v) { document.documentElement.dataset.theme = v === 'auto' ? (system.matches ? 'dark' : 'light') : v; }

// ---------- editor ----------
const registry = createRegistry([analogDomain]);
const doc = createDocument({domain: ANALOG_DOMAIN_ID, registry});
const stack = createCommandStack(doc);
let view, shell, mobile, results, figures, folder = null, showVisual = false, activeType = null;
// `.step` / `.meas` / `.ic` / `.nodeset` cards of the document (kept as written in meta.analysis.directives), added to every analysis netlist.
const directives = () => doc.state.meta?.analysis?.directives ?? [];
// Library files of the open folder ({path: text}) for `.include` / `.lib`; null while no folder is open.
const libraryFiles = () => folder?.getFiles() ?? null;

function typeLabel(name) { const k = 'type.' + name, s = tr(k); return s === k ? registry.getType(name).label : s; }
// The figure chosen for a Grounded DC source is kept for the next ones placed (set when a source's style changes).
let lastVgndStyle = null;
let knownVgndStyles = new Map();
function trackVgndStyle() {
  const now = new Map(doc.state.components.filter((c) => c.type === 'vgnd').map((c) => [c.id, c.params.style]));
  for (const [id, style] of now) if (knownVgndStyles.has(id) && knownVgndStyles.get(id) !== style) lastVgndStyle = style;
  knownVgndStyles = now;
}
function buildPalette() {
  const box = $('#palette'); box.replaceChildren();
  for (const name of registry.typeNames({includeHidden: showVisual})) {
    const d = registry.getType(name);
    if (d.annotation) continue;   // text notes come from the Text tool, not from the palette
    const params = Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default]));
    const b = el('button', {type: 'button', class: 'ce-pal', 'data-type': name, 'aria-pressed': String(activeType === name)});
    try {
      const out = analogViewAdapter.symbolRenderer({id: 'P', type: name, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params});
      const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
      const m = 6; svg.setAttribute('viewBox', `${out.bbox.x - m} ${out.bbox.y - m} ${out.bbox.w + 2 * m} ${out.bbox.h + 2 * m}`);
      svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
      svg.append(out.node);
      b.append(svg);
    } catch { /* no preview */ }
    b.append(el('span', {}, typeLabel(name)));
    b.addEventListener('click', (e) => { activeType = name; view.setTool('insert', {type: name, keep: !mobile?.isPhone(), confirm: !!mobile?.isPhone()}); markPalette(); mobile?.toCanvas(); view.svg.focus({preventScroll: true}); });
    box.append(b);
  }
  filterPalette();
}
// Optional filter of the palette (accent- and case-insensitive, matches the shown name or the type id).
const fold = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function filterPalette() {
  const q = fold($('#palette-search').value.trim());
  let shown = 0;
  for (const b of document.querySelectorAll('.ce-pal')) {
    const hit = !q || fold(b.textContent).includes(q) || fold(b.dataset.type).includes(q);
    b.hidden = !hit; if (hit) shown++;
  }
  $('#palette-none').hidden = shown > 0;
}
function markPalette() { for (const b of document.querySelectorAll('.ce-pal')) b.setAttribute('aria-pressed', String(b.dataset.type === activeType)); }
let selectedKeys = [];
// The touch nudge pad only shows in the Select tool with a component selected (it would cover the canvas while wiring/erasing/placing).
function syncNudge() {
  // The nudge pad moves the selected components, or the waiting ghost while a (phone) insertion is being positioned.
  $('#nudge').hidden = !((view?.getTool() === 'select' && selectedKeys.some((k) => k[0] === 'c')) || view?.isConfirming());
  $('#placebar').hidden = !view?.isConfirming();
  // phone: one selected component (or net label) offers its properties right below, without a long press and the menu
  const comps = selectedKeys.filter((k) => k[0] === 'c');
  $('#propbar').hidden = !(view?.getTool() === 'select' && comps.length === 1 && selectedKeys.length === 1);
}
function syncToolButtons() {
  const tool = view.getTool();
  $('#tool-select').setAttribute('aria-pressed', String(tool === 'select'));
  $('#tool-wire').setAttribute('aria-pressed', String(tool === 'wire'));
  $('#tool-erase').setAttribute('aria-pressed', String(tool === 'erase'));
  $('#tool-text').setAttribute('aria-pressed', String(tool === 'text'));
  syncNudge();
  if (tool !== 'insert') activeType = null;
  markPalette();
}
function syncHistoryButtons() { $('#act-undo').disabled = !stack.canUndo; $('#act-redo').disabled = !stack.canRedo; }

// ---------- netlist + operating point ----------
let lastNetlist = null, netlistPanel = null;
// Graph diagnostics (unconnected ports, label problems) and the plain netlist the operating point uses; the text itself is the
// editable panel (netlist-panel.js).
function updateNetlist() {
  const diag = $('#netlist-diag');
  diag.replaceChildren(); lastNetlist = null;
  if (!doc.state.components.length) return;
  try {
    const {text, diagnostics} = buildNetlist(doc);
    lastNetlist = text;
    for (const d of diagnostics) {
      if (d.code === 'floating-port') diag.append(el('li', {}, tr('diagFloating', {component: d.component, port: d.port})));
      else if (d.code === 'label-conflict') diag.append(el('li', {'data-code': d.code}, tr('diagLabelConflict', {labels: d.labels.join(', '), used: d.used})));
      else if (d.code === 'label-looks-like-ground') diag.append(el('li', {'data-code': d.code}, tr('diagLabelGround')));
      else if (d.code === 'floating-label') diag.append(el('li', {'data-code': d.code}, tr('diagLabelFloating', {component: d.component})));
    }
  } catch (e) {
    if (!(e instanceof NetlistError)) throw e;
  }
}
// Results belong to the netlist they were computed from: any edit invalidates them.
function clearOperatingPoint() {
  opAbort?.abort();
  if (meterReadings().size) { setMeterReadings(null); view?.refresh(); }
  const out = $('#op-result'); out.replaceChildren(); delete out.dataset.result;
}
// The solve runs in the shared analysis Worker (op today; ac/tran use the same lane); a newer run or any edit cancels the old one.
const analysis = createCircuitAnalysisExecution();
let opAbort = null;
async function runOperatingPoint() {
  const out = $('#op-result'); out.replaceChildren();
  if (!lastNetlist) { out.append(el('p', {class: 'ce-err'}, tr('opNoNetlist'))); return; }
  out.textContent = tr('opRunning');
  opAbort?.abort(); const abort = opAbort = new AbortController();
  try {
    // DC netlist: waveform sources contribute their t=0 value, as in SPICE.
    const dirs = directives(), base = buildNetlist(doc, {analysis: 'op'}).text;
    const netlist = dirs.length ? base.replace(/\n\.end\s*$/i, `\n${dirs.join('\n')}\n.end\n`) : base;   // .nodeset seeds the solve, .step repeats it
    const {result: r, steps} = await analysis.submit({kind: 'op', netlist}, {signal: abort.signal});
    if (abort.signal.aborted) return;
    out.replaceChildren();
    out.append(el('p', {}, r.converged ? tr('opConverged', {iterations: r.iterations}) : tr('opNotConverged', {reason: r.reason})));
    const table = el('table'), head = el('tr');
    head.append(el('th', {}, tr('opNode')));
    if (steps) for (const v of steps.values) head.append(el('th', {}, `${steps.name}=${formatSpiceNumber(v)}`));   // one column per .step value
    else head.append(el('th', {}, tr('opVoltage')));
    table.append(head);
    const names = netlistNodeNames(lastNetlist);
    for (const node of Object.keys(r.nodeVoltages)) {
      const row = el('tr'); row.append(el('td', {}, displayNodeName(names, node)));
      for (const run of steps ? steps.runs : [{result: r}]) row.append(el('td', {}, formatSpiceNumber(run.result.nodeVoltages[node])));
      table.append(row);
    }
    out.append(table);
    for (const d of r.diodes) out.append(el('p', {}, tr('opDiode', {name: d.name, v: formatSpiceNumber(d.v), i: formatSpiceNumber(d.i)})));
    out.dataset.result = JSON.stringify(r.nodeVoltages);
    // The meters show what they read, beside their symbol.
    const ms = metersOf(doc.state.components, netlist);
    if (ms.length && r.converged) { setMeterReadings([...meterValues(r, ms)].map(([id, v]) => [id, readingText(v, ms.find((m) => m.id === id).kind, formatSpiceNumber)])); view.refresh(); }
  } catch (e) {
    if (e?.name === 'AbortError') return;
    out.replaceChildren(el('p', {class: 'ce-err'}, tr('opError', {message: String(e?.message ?? e)})));
  }
}

// ---------- files: open / save the netlist, export the schematic as SVG ----------
// Plain browser downloads and a file picker: nothing is sent anywhere. The saved netlist is the text of the Netlist panel (with the layout
// comments), so opening it again restores the drawing; any SPICE netlist of the supported cards opens too (the layout is then automatic).
const FILE_MAX_BYTES = 512 * 1024;
const saying = (text) => { const st = document.querySelector('#canvas .eev-status'); if (st) st.textContent = text; };
function download(name, mime, text) {
  const url = URL.createObjectURL(new Blob([text], {type: mime + ';charset=utf-8'}));
  const a = el('a', {href: url, download: name}); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const fileStem = () => (doc.state.meta?.title && doc.state.meta.title !== 'EEVL analog netlist' ? doc.state.meta.title : 'circuit').replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'circuit';
function saveNetlistFile() {
  if (!doc.state.components.length) { saying(tr('fileNothing')); return; }
  let text; try { text = buildNetlist(doc, {layout: true}).text; } catch (e) { if (e instanceof NetlistError) { saying(String(e.message)); return; } throw e; }
  const name = fileStem() + '.cir'; download(name, 'text/plain', text); saying(tr('fileSaved', {name}));
}
/** Opens netlist text as ONE undoable change; with errors the circuit stays as it was. Returns {ok, message?}. */
function openNetlistText(text, name = 'netlist.cir') {
  return projectTabs.open({name: name.replace(/\.(cir|net|asc|sp|txt)$/i, ''), load: () => openNetlistTextHere(text, name)});
}
function openNetlistTextHere(text, name) {
  if (new Blob([text]).size > FILE_MAX_BYTES) { const message = tr('fileOpenTooBig', {kb: FILE_MAX_BYTES / 1024}); saying(tr('fileOpenError', {name, message})); return {ok: false, message}; }
  let conversionWarnings = [];
  if (/\.asc$/i.test(name)) {
    try { const converted = convertLtspiceAscToNetlist(text, {title: name.replace(/\.asc$/i, '')}); text = converted.netlist; conversionWarnings = converted.warnings; }
    catch (e) { const message = e instanceof LtspiceAscError ? e.message : tr('ascImportFailed'); saying(tr('fileOpenError', {name, message})); return {ok: false, message}; }
  }
  const r = applyNetlistText(stack, text, {keepNodeNames: true, files: libraryFiles(), label: tr('fileOpenUndo')});
  if (!r.ok) {
    const first = r.diagnostics.find((d) => d.severity === 'error') ?? r.diagnostics[0], message = first ? `${first.line ? tr('netlistLine', {line: first.line}) + ': ' : ''}${first.message}` : '';
    saying(tr('fileOpenError', {name, message})); return {ok: false, message};
  }
  view.fit(); saying(tr('fileOpened', {name}) + (conversionWarnings.length ? ` ${tr('ascImportWarnings', {warnings: conversionWarnings.join(' ')})}` : '')); return {ok: true, warnings: conversionWarnings};
}
/** Places an instance of a subcircuit of the folder (`.include` + X card, pins named <instance>_<port>) as ONE undoable change. */
function insertSubcircuit(sub, file) {
  const {text, instance} = insertSubcircuitText(netlistPanel.getFullText(), sub, file);
  const r = applyNetlistText(stack, text, {keepNodeNames: true, files: libraryFiles(), label: tr('folder.insertUndo')});
  if (!r.ok) { const first = r.diagnostics.find((d) => d.severity === 'error') ?? r.diagnostics[0]; return {ok: false, message: first ? first.message : ''}; }
  netlistPanel.refreshFromDoc(); view.fit(); return {ok: true, instance};
}
/** The schematic as a standalone SVG (light colours, no grid, pins or selection), fitted to its content with a margin. */
function schematicSvg() {
  const live = view.svg, parts = ['.eev-wires', '.eev-comps', '.eev-labels', '.eev-junctions'].map((c) => live.querySelector(c)).filter(Boolean);
  const boxes = parts.map((g) => { try { return g.getBBox(); } catch { return null; } }).filter((b) => b && (b.width || b.height));
  if (!boxes.length) return null;
  const x1 = Math.min(...boxes.map((b) => b.x)) - 20, y1 = Math.min(...boxes.map((b) => b.y)) - 20, x2 = Math.max(...boxes.map((b) => b.x + b.width)) + 20, y2 = Math.max(...boxes.map((b) => b.y + b.height)) + 20;
  const clone = live.cloneNode(true);
  for (const sel of ['.eev-grid', '.eev-ports', '.eev-overlay', '.eev-sel-box', 'defs', 'title']) clone.querySelectorAll(sel).forEach((n) => n.remove());
  clone.querySelectorAll('.eev-selected').forEach((n) => n.classList.remove('eev-selected'));
  for (const a of ['tabindex', 'role', 'aria-label', 'aria-describedby', 'data-tool', 'class', 'style']) clone.removeAttribute(a);
  const w = x2 - x1, h = y2 - y1;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); clone.setAttribute('viewBox', `${x1} ${y1} ${w} ${h}`);
  clone.setAttribute('width', String(Math.round(w * 1.5))); clone.setAttribute('height', String(Math.round(h * 1.5)));
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = '.eev-comp,.eev-wire{color:#1b2a3a}.eev-comp g{fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}'
    + '.eev-wire{fill:none;stroke:currentColor;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}.eev-junction{fill:#1b2a3a}'
    + '.eev-label{font:11px "Segoe UI",Arial,sans-serif;fill:#1b2a3a}.eev-note-text{font-family:"Segoe UI",Arial,sans-serif}.eev-comp .eev-meter-plus{stroke:#c62828}.eev-comp .eev-meter-sign{fill:#c62828}';
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  for (const [k, v] of Object.entries({x: x1, y: y1, width: w, height: h, fill: '#ffffff'})) bg.setAttribute(k, String(v));
  clone.prepend(style, bg);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
}
function exportSvgFile() {
  const svg = schematicSvg();
  if (!svg) { saying(tr('fileNothing')); return; }
  const name = fileStem() + '.svg'; download(name, 'image/svg+xml', svg); saying(tr('fileExported', {name}));
}

// ---------- project tabs (assets/js/ui/doc-tabs.js): one snapshot of the schematic per open project ----------
let projectTabs;
function makeProjectTabs() {
  return createDocTabs({host: $('#doc-tabs'), tr,
    capture: () => ({doc: doc.toJSON(), type: $('#sim-type')?.value}),
    restore: (snap) => {
      stack.applyState(fromJSON(snap.doc, registry).state, tr('exampleOpenUndo')); stack.clearHistory();
      netlistPanel?.refreshFromDoc(); view.fit();
      const t = $('#sim-type'); if (t && snap.type) { t.value = snap.type; t.dispatchEvent(new Event('change')); }
    },
    isPristine: () => !doc.state.components.length});
}

// ---------- example library ----------
function fillExamples() {
  const sel = $('#example-select'); sel.replaceChildren(el('option', {value: ''}, tr('examples')), ...EXAMPLES.map((e) => el('option', {value: e.id}, tr('ex.' + e.id))));
  sel.value = ''; sel.setAttribute('aria-label', tr('examplesTip'));
}
function openExample(id) {
  const ex = EXAMPLES.find((e) => e.id === id); if (!ex) return {ok: false};
  return projectTabs.open({name: tr('ex.' + id), load: () => openExampleHere(ex)});
}
function openExampleHere(ex) {
  const r = applyNetlistText(stack, ex.text, {keepNodeNames: true, label: tr('exampleOpenUndo')});
  if (r.ok) { view.fit(); view.svg.focus({preventScroll: true}); const t = $('#sim-type'); if (t) { t.value = ex.analysis; t.dispatchEvent(new Event('change')); } }
  return {ok: r.ok};
}

// ---------- example ----------
function loadExample() {
  const P = (componentId, portId) => ({componentId, portId});
  stack.transaction('exemplo', (s) => {
    const old = s.state.components.map((c) => c.id);
    if (old.length) s.removeComponent(old);
    s.addComponent({type: 'vsource', position: {x: 100, y: 100}, params: {dc: 5}});
    s.addComponent({type: 'resistor', position: {x: 180, y: 100}, params: {value: 1000}});
    s.addComponent({type: 'resistor', position: {x: 260, y: 100}, rotation: 90, params: {value: 2000}});
    s.addComponent({type: 'ground', position: {x: 110, y: 180}});
    s.addComponent({type: 'ground', position: {x: 240, y: 180}});
    const ids = s.state.components.map((c) => c.id);
    const [v, r1, r2, g1, g2] = ids.slice(-5);
    for (const [a, b] of [[P(v, 'plus'), P(r1, 'a')], [P(r1, 'b'), P(r2, 'a')], [P(v, 'minus'), P(g1, 'gnd')], [P(r2, 'b'), P(g2, 'gnd')]]) view.connect(a, b);
  });
  view.fit(); view.svg.focus({preventScroll: true});
}

// ---------- boot ----------
async function boot() {
  try { locales = await (await fetch('locales.json', {cache: 'no-cache'})).json(); } catch { locales = {en: {}}; }
  lang = resolveLanguage();
  $('#language').value = lang;
  let theme = store.get('eevl-theme'); if (!['auto', 'light', 'dark'].includes(theme)) theme = 'auto';
  $('#theme').value = theme; applyTheme(theme);
  system.addEventListener('change', () => { if (theme === 'auto') applyTheme(theme); });
  $('#theme').addEventListener('change', (e) => { theme = e.target.value; store.set('eevl-theme', theme); applyTheme(theme); results?.redraw(); });
  addButtonIcons(); translateStatic(); fillExamples(); projectTabs = makeProjectTabs();

  view = createEditorView($('#canvas'), {doc, stack, registry, symbolRenderer: analogViewAdapter.symbolRenderer, i18n,
    numbers: analogViewAdapter.numbers, paramActive: analogViewAdapter.paramActive, grid: 10,
    getFolderDiodeModels: () => folder?.eligibleModels('D') ?? [],
    showOpampBode: ({gain,gbw,name}) => {
      const ac=opampBode(gain,gbw);
      const {spec}=acBodeSpec(ac,{signals:['gain'],labels:{freq:tr('opampBodeFreq'),mag:tr('opampBodeMag'),phase:tr('opampBodePhase'),title:tr('opampBodeTitle',{name})}});
      const id=results.showFigure(spec); figures.openOverlay(id);
    },
    validateFolderDiode: (id, model) => {
      try { return validateDiodeModelSelection(buildNetlist(doc,{layout:true}).text, id, model, libraryFiles()); }
      catch (error) { return {ok:false, diagnostics:[{message:error.message}]}; }
    },
    insertParams: (type) => (type === 'vgnd' && lastVgndStyle ? {style: lastVgndStyle} : undefined),
    onSelection: (keys) => { selectedKeys = keys; syncNudge(); }});
  $('#prop-open').addEventListener('click', () => { const k = selectedKeys.find((x) => x[0] === 'c'); if (k) { view.inspector.show(k.slice(2)); view.inspector.focus(); } });
  for (const [d, v] of [['up', [0, -1]], ['down', [0, 1]], ['left', [-1, 0]], ['right', [1, 0]]]) $('#nudge-' + d).addEventListener('click', () => view.nudge(...v));
  view.svg.addEventListener('eev-tool', syncToolButtons);
  // Shell: collapsible/resizable panels.
  shell = initShell({layout: $('#ce-layout'), store, tr});
  mobile = initMobile({layout: $('#ce-layout'), view});
  // The parameter inspector is a floating window (a non-modal <dialog>) that opens on the selected component; its title bar drags it.
  const insp = view.inspector, inspRoot = insp.element, win = document.createElement('dialog');
  win.className = 'ce-win ce-insp-win'; win.setAttribute('aria-label', tr('inspector.title')); win.append(inspRoot); document.body.append(win);
  let winPos = null;   // {x, y} once the person moved it (kept for the next components)
  const placeWin = () => {
    if (mobile.isPhone()) {   // phones: a sheet that sits on the tab bar (CSS decides the rest)
      win.style.left = win.style.top = ''; win.style.bottom = `${Math.max(0, innerHeight - $('.ce-nav').getBoundingClientRect().top)}px`; return;
    }
    win.style.bottom = '';
    const r = win.getBoundingClientRect(), cv = $('#canvas').getBoundingClientRect();
    const x = winPos?.x ?? cv.right - r.width - 14, y = winPos?.y ?? cv.top + 14;
    win.style.left = `${Math.max(4, Math.min(innerWidth - r.width - 4, x))}px`; win.style.top = `${Math.max(4, Math.min(innerHeight - 60, y))}px`;
  };
  // Opened synchronously so the caller can focus a field right after show() (a closed dialog cannot take focus).
  const showInspector = insp.show;
  insp.show = (id) => { if (!win.open) { const was = document.activeElement; win.show(); was?.focus?.({preventScroll: true}); } showInspector(id); if (inspRoot.hidden) win.close(); else placeWin(); };
  new MutationObserver(() => {
    const open = !inspRoot.hidden;
    if (open && !win.open) win.show(); else if (!open && win.open) win.close();
    if (open) placeWin();
    mobile.onInspectorChange(open);
  }).observe(inspRoot, {attributes: true, attributeFilter: ['hidden']});
  win.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); win.querySelector('.eev-inspector-x')?.click(); } });
  win.addEventListener('pointerdown', (e) => {
    const bar = e.target.closest?.('.eev-inspector-head');
    if (!bar || e.target.closest('button') || mobile.isPhone() || e.button > 0) return;
    const r = win.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    bar.setPointerCapture(e.pointerId); win.dataset.dragging = '1';
    const move = (ev) => { winPos = {x: ev.clientX - dx, y: ev.clientY - dy}; placeWin(); };
    const end = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointercancel', end); delete win.dataset.dragging; };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  });
  addEventListener('resize', () => { if (win.open) placeWin(); });
  buildPalette(); syncHistoryButtons(); updateNetlist();
  netlistPanel = await initNetlistPanel({doc, stack, tr, store, getFiles: libraryFiles});
  folder = initFolderPanel({tr, store, getLang: () => lang, onFilesChange: () => view.inspector.refresh(true), onOpenCircuit: (text, name) => openNetlistText(text, name), onInsert: insertSubcircuit, getSaveText: () => { try { return doc.state.components.length ? {text: buildNetlist(doc, {layout: true}).text, stem: fileStem()} : null; } catch (e) { if (e instanceof NetlistError) return null; throw e; } }});
  // Figures: the Script Studio's own panel (tabs, grid, datatips, PNG/SVG, expand, separate window, context menu).
  figures = createFigurePanel({layout: $('#fig-host'), nav: null, channelName: 'eevl-circuit-editor-figures'});
  results = initSimulation({doc, stack, tr, analysis, directives, root: document, runOperatingPoint, clearOperatingPoint, figures,
    onResults: () => { if (mobile.isPhone()) mobile.showPanel('op'); },
    meters: () => { try { const n = buildNetlist(doc, {probes: true}); return [...metersOf(doc.state.components, n.text), ...n.probes]; } catch (e) { if (e instanceof NetlistError) return []; throw e; } },
    sources: () => doc.state.components.filter((c) => ['vsource', 'isource', 'vgnd'].includes(c.type)).map((c) => c.id),
    buildCircuit: (kind) => { try { return buildNetlist(doc, kind === 'dc' ? {analysis: 'op', probes: true} : {probes: true}).text; } catch (e) { if (e instanceof NetlistError) return null; throw e; } },
    nodeLabel: (node) => displayNodeName(netlistNodeNames(lastNetlist ?? ''), node)});
  $('#palette-search').addEventListener('input', filterPalette);
  stack.subscribe(() => { projectTabs.markDirty(); trackVgndStyle(); updateNetlist(); syncHistoryButtons(); clearOperatingPoint(); results.clear(); results.refresh(); });

  $('#language').addEventListener('change', (e) => {
    lang = e.target.value; store.set('eevl-language', lang); translateStatic(); fillExamples(); shell.refreshLabels(); buildPalette(); view.refresh(); updateNetlist(); netlistPanel.refreshLabels(); folder.refreshLabels(); results.redraw();
  });
  $('#show-visual').addEventListener('change', (e) => { showVisual = e.target.checked; buildPalette(); });
  $('#tool-select').addEventListener('click', () => view.setTool('select'));
  $('#tool-wire').addEventListener('click', () => view.setTool('wire'));
  $('#tool-erase').addEventListener('click', () => view.setTool('erase'));
  $('#tool-text').addEventListener('click', () => view.setTool('text'));
  $('#place-rotate').addEventListener('click', () => view.rotate());
  $('#place-mirror').addEventListener('click', () => view.mirror());
  $('#place-ok').addEventListener('click', () => view.confirmInsert());
  $('#place-cancel').addEventListener('click', () => view.cancelInsert());
  $('#act-undo').addEventListener('click', () => view.undo());
  $('#act-redo').addEventListener('click', () => view.redo());
  $('#act-rotate').addEventListener('click', () => view.rotate());
  $('#act-mirror').addEventListener('click', () => view.mirror());
  $('#act-flip-v').addEventListener('click', () => view.flipVertical());
  $('#act-delete').addEventListener('click', () => view.remove());
  $('#act-zoom-in').addEventListener('click', () => view.zoomBy(1.25));
  $('#act-zoom-out').addEventListener('click', () => view.zoomBy(1 / 1.25));
  $('#act-fit').addEventListener('click', () => view.fit());
  $('#act-example').addEventListener('click', loadExample);
  $('#example-select').addEventListener('change', (e) => { const id = e.target.value; e.target.value = ''; if (id) openExample(id); });
  // Ctrl+S saves the netlist, Ctrl+O opens a file, Ctrl+Shift+E exports the SVG (the browser's own save/open dialogs are not wanted here)
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's' && !e.shiftKey) { e.preventDefault(); saveNetlistFile(); }
    else if (k === 'o' && !e.shiftKey) { e.preventDefault(); $('#file-input').click(); }
    else if (k === 'e' && e.shiftKey) { e.preventDefault(); exportSvgFile(); }
  });
  $('#act-save-file').addEventListener('click', saveNetlistFile);
  $('#act-export-svg').addEventListener('click', exportSvgFile);
  $('#act-open-file').addEventListener('click', () => $('#file-input').click());
  $('#file-input').addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.size > FILE_MAX_BYTES) { saying(tr('fileOpenError', {name: f.name, message: tr('fileOpenTooBig', {kb: FILE_MAX_BYTES / 1024})})); return; }
    openNetlistText(await f.text(), f.name);
  });

  if (new URLSearchParams(location.search).get('test') === '1') {
    window.__editorTestHook = {folder, openExample, openNetlistText, schematicSvg, view, shell, figures, mobile, doc, stack, registry, netlist: netlistPanel, getNetlist: () => netlistPanel.getText(), loadExample, runOperatingPoint, results};
  }
  document.documentElement.dataset.ready = '1';
}
boot().catch((e) => { document.documentElement.dataset.error = String(e?.message ?? e); console.error(e); });
