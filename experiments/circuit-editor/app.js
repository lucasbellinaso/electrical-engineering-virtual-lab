import {createExampleLinks, requestedExample} from '../../assets/js/ui/example-links.js?v=1.1.183';
import {setupCiteButton} from '../../assets/js/cite-button.js';
// EEVL Spice (experimental page; folder experiments/circuit-editor/): palette + canvas + inspector + editable netlist (two-way sync) + operating point.
// Wires the generic editor (assets/js/editor/) to the analog domain package. No eval, no innerHTML.
import {createRegistry, createDocument, fromJSON} from '../../assets/js/editor/document.js?v=1.1.183';
import {createCommandStack} from '../../assets/js/editor/commands.js?v=1.1.183';
import {analogDomain, buildNetlist, NetlistError, ANALOG_DOMAIN_ID, FOLDER_MODEL, formatSpiceNumber} from '../../assets/js/editor/domains/analog.js?v=1.1.183';
import {METER_PALETTE_PREVIEW} from '../../assets/js/editor/meter-symbols.js?v=1.1.183';
import {aliasMatches} from '../../assets/js/editor/palette-aliases.js?v=1.1.183';
import {EXAMPLES, DIVIDER_ID} from './examples.js?v=1.1.183';
import {applyNetlistText} from '../../assets/js/editor/domains/analog-sync.js?v=1.1.183';
import {convertLtspiceAscToNetlist, decodeAscBytes, LtspiceAscError} from '../../assets/js/editor/domains/ltspice-asc.js?v=1.1.183';
import {analogViewAdapter, setMeterReadings, meterReadings} from '../../assets/js/editor/domains/analog-view.js?v=1.1.183';
import {mountCanvasToolbar, mountDrawingToolbar} from '../../assets/js/editor/view/toolbar.js?v=1.1.183';
import {createEditorView} from '../../assets/js/editor/view/editor-view.js?v=1.1.183';
import {createFigurePanel} from '../../assets/js/ui/figures/figures.js?v=1.1.183';
import {strokeIcon} from '../../assets/js/ui/icons.js?v=1.1.183';
import {safeStore, resolveLanguage as resolveSavedLanguage, createThemeApplier} from '../../assets/js/ui/editor-prefs.js?v=1.1.183';
import {createPaletteCategories} from '../../assets/js/ui/palette-categories.js?v=1.1.183';
import {metersOf, meterValues, readingText} from '../../assets/js/circuits/meter-signals.js';
import {opampBode} from '../../assets/js/circuits/opamp-gbw.js';
import {acBodeSpec} from '../../assets/js/circuits/analysis-figures.js';
import {visibleNodes} from '../../assets/js/circuits/internal-nodes.js';
import {createCircuitAnalysisExecution} from '../../assets/js/circuits/analysis-execution.js';
import {initDockShell, stackChromePx, SPEC, STORAGE_KEY} from '../../assets/js/ui/editor-shell.js?v=1.1.183';
import {createWorkspaceView, variableRow} from './workspace-view.js?v=1.1.183';
import {resolveExpressions} from './expressions.js?v=1.1.183';
import {runInitScript, runFinalScript} from '../../assets/js/circuits/workspace-client.js?v=1.1.183';
import {signalIdentifier, signalIdentifierCollisions, diodeStepRows} from '../../assets/js/circuits/circuit-workspace.js?v=1.1.183';
import {initMobile} from '../../assets/js/ui/editor-mobile.js?v=1.1.183';
import {mountConsolePanel} from '../../assets/js/ui/console-panel.js?v=1.1.183';
import {estimateBytes} from '../../assets/js/ui/state-size.js?v=1.1.183';
import {createDocTabs} from '../../assets/js/ui/doc-tabs.js?v=1.1.183';
import {mountCanvasWorkspace, confirmCanvasClose, pickCanvasImage, saveCanvasProject} from '../../assets/js/ui/canvas-workspace.js?v=1.1.183';
import {canvasSvg, exportCanvas} from '../../assets/js/editor/view/canvas-export.js?v=1.1.183';
import {initSimulation} from './simulation.js?v=1.1.183';
import {appendScriptLines} from '../../assets/js/ui/context-menu.js?v=1.1.183';
import {viewBoxToShow, sceneBox} from '../../assets/js/ui/workspace-origin.js?v=1.1.183';
import {spiceOrigin} from '../../assets/js/circuits/signal-origin.js?v=1.1.183';
import {mountScriptsPanel} from './scripts-panel.js?v=1.1.183';
import {initNetlistPanel} from './netlist-panel.js?v=1.1.183';
import {netlistNodeNames, displayNodeName} from './op-names.js?v=1.1.183';
import {initFolderPanel} from './folder-panel.js?v=1.1.183';
import {subcktPinsPanel} from './subckt-pins-panel.js?v=1.1.183';
import {scanSubcircuits, insertSubcircuitText, insertSubcircuitBlockText, insertModelText, validateModelSelection, folderCatalog} from './folder-core.js?v=1.1.183';
import {initFolderSearch} from '../../assets/js/ui/folder-search.js?v=1.1.183';
import {createLibraryStore} from '../../assets/js/component-library/store.js';
import {createLibraryCatalog} from '../../assets/js/component-library/catalog.js';
import {fetchLibrary} from '../../assets/js/component-library/link.js';
import {localText, withTexts} from '../../assets/js/component-library/format.js';
import {readSpiceComponent, placeSpiceComponent, updateSpiceComponent, componentFromSubckt, componentFromCircuit, originOf} from '../../assets/js/circuits/component-library.js';
import {createLibraryPanel, updateNote} from '../../assets/js/ui/component-library-panel.js?v=1.1.183';
import {findDefinition, describeOrigin} from '../../assets/js/editor/param-origin.js?v=1.1.183';

const LANGS = ['pt-BR', 'en', 'es'];
const $ = (sel) => document.querySelector(sel);
const el = (tag, props = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const store = safeStore;

// ---------- i18n (repo format: {lang:{key:text}}, "{name}" placeholders, fallback en -> key) ----------
let locales = {en: {}}, lang = 'en';
// named `tr` (not `t`): scripts/check.mjs matches the helper call pattern against the global locales/ dictionaries
const tr = (key, params = {}) => {
  const raw = locales[lang]?.[key] ?? locales.en?.[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
};
const i18n = {t: tr};
const resolveLanguage = () => resolveSavedLanguage(store, LANGS);
function addButtonIcons() {
  for (const n of document.querySelectorAll('[data-icon]')) n.prepend(strokeIcon(n.dataset.icon, {className: 'ce-icon'}));
}
let drawingToolbar, workspaceToolbar;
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
  drawingToolbar?.refreshLabels(lang);
  workspaceToolbar?.refreshLabels();
  projectTabs?.refreshLabels();
  consolePanel?.refreshLabels();
  document.dispatchEvent(new CustomEvent('languagechange'));
}
// ---------- theme ----------
const system = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = createThemeApplier(system);

// ---------- editor ----------
const registry = createRegistry([analogDomain]);
const doc = createDocument({domain: ANALOG_DOMAIN_ID, registry});
const stack = createCommandStack(doc);
let scriptsPanel, view, shell, mobile, results, figures, wsView, folder = null, showVisual = false, activeType = null;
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
// Palette groups after the plain list of circuit components (docs/SHARED-COMPONENTS.md, sections 3.2 and 3.3).
const PALETTE_GROUPS = ['math', 'logic', 'power'];
const CAT_KEY = 'eevl-circuit-editor-categories';
/** Collapsed categories {id: true}; remembered per viewer. Without a saved state only the first category (basic) is open. */
let catState = (() => { try { const o = JSON.parse(store.get(CAT_KEY)); if (o && typeof o === 'object') return o; } catch { /* default */ } return null; })();
const saveCats = () => store.set(CAT_KEY, JSON.stringify(catState));
const {applyCats, filterPalette, toggleAllCats, groups: paletteGroups} = createPaletteCategories({$, tr, getCatState: () => catState, saveCats, aliasMatches, groups: {store, key: 'eevl-circuit-editor-hidden-groups'}});
function addCategory(box, id, title = tr('cat.' + id)) {
  const sec = el('section', {class: 'fs-cat', 'data-cat': id}), grid = el('div', {class: 'ce-palette-list', id: 'ce-grid-' + id});
  const h = el('h3'), b = el('button', {type: 'button', class: 'fs-cat-btn', 'aria-controls': grid.id, 'aria-expanded': 'true', id: 'ce-cat-' + id});
  const count = el('span', {class: 'fs-cat-count'}, '0');
  b.append(el('span', {class: 'fs-cat-ico'}), el('span', {class: 'fs-cat-name'}, title), count);
  b.addEventListener('click', () => { catState[id] = !catState[id]; saveCats(); applyCats(); });
  h.append(b); sec.append(h, grid); box.append(sec);
  return {grid, count, sec};
}
function buildPalette() {
  const box = $('#palette'); box.replaceChildren();
  const names = registry.typeNames({includeHidden: showVisual}), cat = (n) => registry.getType(n).category ?? '';
  const CATS = ['basic', ...PALETTE_GROUPS];
  if (!catState) catState = Object.fromEntries(CATS.slice(1).map((c) => [c, true]));
  const cats = Object.fromEntries(CATS.map((id) => [id, addCategory(box, id)]));
  const ordered = [...names.filter((n) => !PALETTE_GROUPS.includes(cat(n))), ...PALETTE_GROUPS.flatMap((g) => names.filter((n) => cat(n) === g))];
  for (const name of ordered) {
    const d = registry.getType(name);
    if (d.annotation) continue;   // text notes come from the Text tool, not from the palette
    if (name === 'cinductor') continue;   // coupled inductors are chosen in the properties of the transformer
    if (name === 'math_max') continue;   // Min / Max: one item, the function is chosen in its properties
    const id = PALETTE_GROUPS.includes(d.category) ? d.category : 'basic', {grid, count} = cats[id];
    const pv = METER_PALETTE_PREVIEW[name] ?? null, params = {...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...pv?.params};
    const b = el('button', {type: 'button', class: 'ce-pal', 'data-type': name, 'aria-pressed': String(activeType === name), 'data-group': id});
    try {
      b.append(previewSvg(name, params, pv?.rotation ?? 0));
    } catch { /* no preview */ }
    b.append(el('span', {}, name === 'math_min' ? tr('palette.minmax') : typeLabel(name)));
    b.addEventListener('click', (e) => { pendingLibrary = null; activeType = name; view.setTool('insert', {type: name, keep: !mobile?.isPhone(), confirm: !!mobile?.isPhone()}); markPalette(); mobile?.toCanvas(); view.svg.focus({preventScroll: true}); });
    grid.append(b); count.textContent = String(+count.textContent + 1);
  }
  for (const e of libraries.entries) if (e.enabled && e.library) addLibraryCategory(box, e);
  filterPalette();
}

// ---------- component libraries (docs/EVLIB.md): one palette category per library; placing a component copies its `.subckt` into the circuit ----------
const SUBCKT = 'spice_subckt';
const libraries = createLibraryCatalog({store: createLibraryStore()});
let libraryPanel = null, pendingLibrary = null;   // pendingLibrary: the parameters of the component being placed
const readComponents = new Map();   // text -> readSpiceComponent
function libraryComponent(text) {
  let r = readComponents.get(text);
  if (!r) { r = readSpiceComponent(text); if (readComponents.size > 500) readComponents.clear(); readComponents.set(text, r); }
  return r;
}
const forSpice = (c) => c.simulators.includes('spice');
/** Components are read and drawn when their button is about to be seen: a large library costs nothing at start. */
const libraryPreviews = new IntersectionObserver((seen) => {
  for (const {target: b, isIntersecting} of seen) {
    if (!isIntersecting) continue;
    libraryPreviews.unobserve(b);
    const c = libraries.entries.find((e) => e.id === b.dataset.library)?.library?.components.find((x) => x.name === b.dataset.component);
    if (!c) continue;
    const r = libraryComponent(c.text);
    if (!r.ok) { b.disabled = true; b.classList.add('is-disabled'); b.title = libraryPanel?.problemText(r.problems[0]) ?? ''; continue; }
    try { b.prepend(previewSvg(SUBCKT, {subckt: r.name, pins: r.pins})); } catch { /* no preview */ }
  }
}, {rootMargin: '200px'});
function previewSvg(type, params, rotation = 0) {
  const d = registry.getType(type), out = analogViewAdapter.symbolRenderer({id: 'P', type, domainId: d.domainId, position: {x: 0, y: 0}, rotation, mirror: false, params});
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), m = 6;
  svg.setAttribute('viewBox', `${out.bbox.x - m} ${out.bbox.y - m} ${out.bbox.w + 2 * m} ${out.bbox.h + 2 * m}`);
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false'); svg.append(out.node);
  return svg;
}
function addLibraryCategory(box, entry) {
  const list = entry.library.components.filter(forSpice);
  if (!list.length) return;
  const id = 'lib:' + entry.id, title = localText(entry.library.title, lang, entry.library.name), {grid, count, sec} = addCategory(box, id, title);
  sec.classList.add('fs-lib'); count.textContent = String(list.length); sec.querySelector('.fs-cat-btn').title = tr('lib.categoryTip', {name: title});
  for (const c of list) {
    const label = localText(c.title, lang, c.name), b = el('button', {type: 'button', class: 'ce-pal', 'data-type': `${id}/${c.name}`, 'data-library': entry.id, 'data-component': c.name, 'aria-pressed': 'false'});
    b.append(el('span', {}, label)); b.title = [localText(c.description, lang), tr('lib.placeTip', {name: label})].filter(Boolean).join('\n');
    b.addEventListener('click', () => placeFromLibrary(entry, c, label, b.dataset.type));
    grid.append(b); libraryPreviews.observe(b);
  }
}
/** Subcircuit names in use besides the ones the library blocks carry: generated by other blocks, or defined in the folder files the circuit includes. */
function subcircuitNames() {
  let text = ''; try { text = buildNetlist(doc).text; } catch (e) { if (!(e instanceof NetlistError)) throw e; }
  const included = new Set([...text.matchAll(/^\s*\.(?:include|inc|lib)\s+"?([^"\n]+?)"?\s*$/gim)].map((m) => m[1].split(/[\\/]/).pop().toLowerCase()));
  const files = Object.entries(libraryFiles() ?? {}).filter(([path]) => included.has(path.split('/').pop().toLowerCase())).map(([, t]) => t);
  return [text, ...files].flatMap((t) => scanSubcircuits(t).filter((s) => !s.nested).map((s) => s.name));
}
const originFor = ({id, library: lib}, c, r) => ({library: id, title: localText(lib.title, lang, lib.name), version: lib.version, component: c.name, sha256: r.sha256, ...(Object.values(c.description).some(Boolean) ? {description: c.description} : {}), ...(c.references.length ? {references: c.references} : {}), ...(lib.authors.length ? {authors: lib.authors.join('; ')} : {}), ...(lib.license ? {license: lib.license} : {})});
/** Changes the copies with this name for the one the library has now, as ONE undoable change; wires, sides and parameter values stay. */
function updateCopy(comp, {entry, component: c}) {
  const r = libraryComponent(c.text), name = localText(c.title, lang, c.name);
  if (!r.ok) { saying(libraryPanel.problemText(r.problems[0]), 'warn'); return false; }
  const same = doc.state.components.filter((x) => x.type === SUBCKT && x.params.subckt === comp.params.subckt), next = same.map((x) => [x.id, updateSpiceComponent(x.params, r, originFor(entry, c, r))]);
  const missing = next.find(([, u]) => u.missing)?.[1].missing;
  if (missing) { saying(tr('lib.updatePorts', {name, ports: missing.join(', ')}), 'warn'); return false; }
  stack.transaction(tr('lib.updateUndo', {name}), (s) => { for (const [id, u] of next) for (const [k, v] of Object.entries(u.params)) s.setParam(id, k, v); });
  saying(tr('lib.updated', {name, version: entry.library.version}));
  return true;
}
/** Arms the insertion of a library component: the block carries the copy, so placing it is one ordinary, undoable insertion. */
function placeFromLibrary(entry, c, label, item) {
  const r = libraryComponent(c.text);
  if (!r.ok) { saying(libraryPanel.problemText(r.problems[0]), 'warn'); return; }
  const origin = originFor(entry, c, r);
  const params = placeSpiceComponent(r, {blocks: doc.state.components.filter((x) => x.type === SUBCKT).map((x) => x.params), taken: subcircuitNames(), origin});
  pendingLibrary = null; view.setTool('select');
  pendingLibrary = params; activeType = item;
  view.setTool('insert', {type: SUBCKT, keep: !mobile?.isPhone(), confirm: !!mobile?.isPhone()});
  markPalette(); mobile?.toCanvas(); view.svg.focus({preventScroll: true});
  saying(tr('lib.placing', {name: label}));
}
const worksOfBlock = (p) => { const r = originOf(p)?.references; return Array.isArray(r) ? r.filter((t) => typeof t === 'string') : []; };
/** The works to cite of the library components of the circuit, for the Cite button. */
const worksToCite = () => doc.state.components.filter((c) => c.type === SUBCKT).map((c) => ({component: c.params.subckt, references: worksOfBlock(c.params)}));
/** «Adicionar à biblioteca» for a subcircuit block (its own definition, or the one of its folder file). */
function blockToLibrary(comp) {
  const p = comp.params, files = libraryFiles() ?? {}, path = Object.keys(files).find((f) => f.split('/').pop().toLowerCase() === String(p.libraryFile ?? '').toLowerCase());
  const source = p.definition || (path ? files[path] : ''), from = originOf(p);
  libraryPanel.openAdd({name: p.subckt, title: libraries.entries.find((e) => e.id === from?.library)?.library?.components.find((c) => c.name === from.component)?.title ?? {},
    make: (name, title) => withTexts(componentFromSubckt({name, title, source, subckt: p.subckt, files, pins: p.pins}), {description: from?.description ?? {}, references: worksOfBlock(p)})});
}
/** The whole circuit as a component: its net labels are the pins, on the side of the box where they are in the drawing. */
function circuitToLibrary() {
  const isLabel = (c) => registry.getType(c.type).netLabel, all = doc.state.components, xs = all.map((c) => c.position.x), middle = (Math.min(...xs) + Math.max(...xs)) / 2, seen = new Set(), pins = [];
  for (const c of all.filter(isLabel)) {
    const node = String(c.params[registry.getType(c.type).netLabel.param] ?? ''), k = node.toLowerCase();
    if (!node || k === '0' || seen.has(k)) continue;
    seen.add(k); pins.push({node, side: c.position.x > middle ? 'r' : 'l'});
  }
  libraryPanel.openAdd({name: projectTabs.activeName || 'circuito', make: (name, title) => componentFromCircuit({name, title, netlist: buildNetlist(doc).text, pins, files: libraryFiles()})});
}
function openModelForLibrary() {
  const one = selectedKeys.length === 1 && selectedKeys[0][0] === 'c' ? doc.state.components.find((c) => c.id === selectedKeys[0].slice(2)) : null;
  if (one?.type === SUBCKT) return {label: `${one.id} (${one.params.subckt})`, add: () => blockToLibrary(one)};
  return doc.state.components.length ? {label: tr('lib.thisCircuit'), add: circuitToLibrary} : null;
}
/** Under the pins of a subcircuit block: where it came from, and the way to put it in a library. */
function subcktPanel(comp, api) {
  const pins = subcktPinsPanel(comp, api);
  if (!pins) return pins;
  const box = el('div'); box.append(pins);
  const o = originOf(comp.params), about = localText(o?.description, lang);
  if (about) box.append(el('p', {class: 'eev-field-hint', 'data-about': ''}, about));
  for (const work of worksOfBlock(comp.params)) box.append(el('p', {class: 'eev-field-hint', 'data-work': ''}, tr('lib.citeWork', {work})));
  if (o) box.append(el('p', {class: 'eev-field-hint', 'data-origin': ''}, [tr('lib.from', {component: o.component, title: o.title || o.library, version: o.version}), o.authors, o.license].filter(Boolean).join(' · ')));
  const newer = libraries.newerThan(o, (t) => libraryComponent(t).sha256);
  if (newer) box.append(updateNote({tr, version: newer.entry.library.version, run: () => { if (updateCopy(comp, newer)) view.inspector.show(comp.id); }}));
  const b = el('button', {type: 'button', class: 'ce-btn', 'data-act': 'to-library'}, tr('lib.addTo'));
  b.addEventListener('click', () => blockToLibrary(doc.state.components.find((c) => c.id === comp.id) ?? comp));
  box.append(b);
  return box;
}
function mountLibraries() {
  libraryPanel = createLibraryPanel({tr, getLang: () => lang, catalog: libraries, groups: paletteGroups, fetchLink: fetchLibrary, guideUrl: '../fast-sim/help.html#u-libraries', simulator: 'spice', say: saying, check: libraryComponent, getOpenModel: openModelForLibrary,
    download: (name, text) => { const a = el('a', {download: name, href: URL.createObjectURL(new Blob([text], {type: 'text/plain'}))}); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }});
  $('#palette-libraries').addEventListener('click', () => libraryPanel.open());
  let shown = false;   // without libraries, before and now, the palette is already right
  libraries.subscribe((entries) => { if (shown || entries.length) buildPalette(); shown = entries.length > 0; });
  libraries.load().catch((e) => { console.warn('libraries', e); });
}
function markPalette() { for (const b of document.querySelectorAll('.ce-pal')) b.setAttribute('aria-pressed', String(b.dataset.type === activeType)); }
let selectedKeys = [];
// The touch nudge pad only shows in the Select tool with a component selected (it would cover the canvas while wiring/erasing/placing).
function syncNudge() {
  // The nudge pad moves the selected components, or the waiting ghost while a (phone) insertion is being positioned.
  $('#nudge').hidden = !((view?.getTool() === 'select' && selectedKeys.some((k) => k[0] === 'c')) || view?.isConfirming());
  $('#placebar').hidden = !view?.isConfirming();
  $('#place-rot45').hidden = !view?.canEdit('rotate-45');   // 45° only for R, L, C and the diode
  // phone: one selected component (or net label) offers its properties right below, without a long press and the menu
  const comps = selectedKeys.filter((k) => k[0] === 'c');
  $('#propbar').hidden = !(view?.getTool() === 'select' && comps.length === 1 && selectedKeys.length === 1 && !view.getDrawingProperties?.().selected);   // drawing items show their basic settings in the selection bar instead
}
function syncToolButtons() {
  const tool = view.getTool();
  $('#tool-select').setAttribute('aria-pressed', String(tool === 'select'));
  $('#tool-wire').setAttribute('aria-pressed', String(tool === 'wire'));
  $('#tool-erase').setAttribute('aria-pressed', String(tool === 'erase'));
  syncNudge();
  if (tool !== 'insert') activeType = pendingLibrary = null;
  markPalette();
}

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
    if (/\bEEVL_IR\s*\(/i.test(text)) diag.append(el('li', {'data-code': 'behavioral-b-resistor-approximation'}, tr('irApproxWarning')));
    for (const d of diagnostics) {
      if (d.code === 'floating-port') diag.append(el('li', {}, tr('diagFloating', {component: d.component, port: d.port})));
      else if (d.code === 'label-conflict') diag.append(el('li', {'data-code': d.code}, tr('diagLabelConflict', {labels: d.labels.join(', '), used: d.used})));
      else if (d.code === 'label-looks-like-ground') diag.append(el('li', {'data-code': d.code}, tr('diagLabelGround')));
      else if (d.code === 'floating-label') diag.append(el('li', {'data-code': d.code}, tr('diagLabelFloating', {component: d.component})));
      else if (d.code === 'no-dc-path') {   // click (or Enter) selects the wires of those nodes, so the broken connection is found in the drawing
        const li = el('li', {'data-code': d.code, class: 'ce-err', tabindex: 0, role: 'button', title: tr('diagNoDcPathShow')}, tr('diagNoDcPath', {nodes: d.nodes.join(', ')}));
        const pick = () => showLooseNodes(d);
        li.addEventListener('click', pick);
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
        diag.append(li);
      }
    }
  } catch (e) {
    if (!(e instanceof NetlistError)) throw e;
  }
}
/** Selects the wires of the nodes without a DC path to ground (diagnostic `no-dc-path`), so they stand out in the drawing. */
function showLooseNodes(d) { if (d?.wires?.length) view.setSelection(d.wires.map((w) => 'w:' + w)); }
/** The `no-dc-path` diagnostic of the current drawing, or null. A simulation of such a node gives arbitrary numbers (only GMIN fixes it). */
function looseNodes() { try { return buildNetlist(doc).diagnostics.find((d) => d.code === 'no-dc-path') ?? null; } catch (e) { if (e instanceof NetlistError) return null; throw e; } }
// Results belong to the netlist they were computed from: any edit invalidates them.
// The operating point as variables of the final script: one scalar per node voltage (a vector over the `.step` values when there is one).
let opSignals = null;
function clearOperatingPoint() {
  opAbort?.abort(); opSignals = null;
  if (meterReadings().size) { setMeterReadings(null); view?.refresh(); }
  const out = $('#op-result'); out.replaceChildren(); delete out.dataset.result;
  wsView?.clearResults();
}
// ---------- simulation state of a project tab (doc-tabs registerState): results, Workspace rows, figures, operating point, meter readings ----------
// {data: structured-clonable values, dom: nodes of the status lines}. A run in progress is not captured (switching tabs cancels it).
function captureSim() {
  if (!figures || !results || results.running) return null;
  const r = results.exportState(), fig = figures.exportState(), op = $('#op-result');
  const hasWs = wsView.rows().some((x) => x.group !== 'script') || wsView.exportState().script.length > 0;
  if (!r && !fig.figures.length && !opSignals && !op.childNodes.length && !meterReadings().size && !hasWs) return null;
  return {data: {results: r?.data ?? null, figures: fig, ws: wsView.exportState(), opSignals, opResult: op.dataset.result ?? null, meters: [...meterReadings()]},
    dom: {results: r?.dom.status ?? [], op: [...op.childNodes].map((n) => n.cloneNode(true))}};
}
function restoreSim(s) {
  clearOperatingPoint();
  results.importState(s?.data.results ? {data: s.data.results, dom: {status: s.dom.results}} : null);
  figures.importState(s?.data.figures ?? null);
  wsView.importState(s?.data.ws ?? null);
  if (s) {
    opSignals = s.data.opSignals ?? null;
    const op = $('#op-result'); op.replaceChildren(...s.dom.op.map((n) => n.cloneNode(true)));
    if (s.data.opResult) op.dataset.result = s.data.opResult;
    if (s.data.meters.length) setMeterReadings(s.data.meters);
  }
  view.refresh(); scriptsPanel?.sync();
}
/** duplicate(): the copy gets its own data and nodes. */
function cloneSim(s) { return {data: structuredClone(s.data), dom: {results: s.dom.results.map((n) => n.cloneNode(true)), op: s.dom.op.map((n) => n.cloneNode(true))}}; }
// Variables the initial script gave in its last run ({name: text}), valid while the script text is the one that ran: they give "Rl → 1k" under a field written as `Rl`.
let initRun = {text: null, vars: new Map()};
const rememberInitVars = (vars) => { initRun = {text: view?.scriptText('init') ?? '', vars: new Map(vars.map((v) => [v.name, v.text]))}; };
/** Where a name written in a field is defined: a variable of the initial script (inspector line "Rl → 1k" with a button to its line). */
function resolveParamName(name) {
  const init = view.scriptText('init') ?? '', def = findDefinition(init, name);
  if (!def) return null;
  return {value: initRun.text === init ? initRun.vars.get(name) : undefined, source: tr('origin.script'),
    go: () => { if (mobile?.isPhone()) view.inspector.hide(); $('#ltab-scripts')?.click(); scriptsPanel?.reveal('init', def.from, def.to); }};
}
const paramOrigin = (comp, name, raw) => describeOrigin(raw, resolveParamName);
/** Runs the initial script and the field expressions (see expressions.js); the Workspace shows the variables and what each expression gave.
 *  Returns {'R1.value': number} for the netlist (or undefined when nothing is defined); throws ExpressionError with a message ready to show. */
async function simulationValues() {
  const r = await resolveExpressions({components: doc.state.components, run: runInitScript});
  if (!r) return undefined;
  rememberInitVars(r.variables);
  wsView.setScript([...r.variables.map(variableRow), ...r.expressions.map((e) => variableRow({name: e.key, text: formatSpiceNumber(e.value)}))]);
  return r.values;
}
// The solve runs in the shared analysis Worker (op today; ac/tran use the same lane); a newer run or any edit cancels the old one.
// The status line (#op-result) says how the solve went; the node voltages and diode points become rows of the Workspace table.
const analysis = createCircuitAnalysisExecution();
let opAbort = null;
async function runOperatingPoint() {
  consolePanel?.clearWarnings();   // the messages of an earlier run are not this run's
  const out = $('#op-result'); out.replaceChildren(); wsView.clearResults();
  if (!lastNetlist) { out.append(el('p', {class: 'ce-err'}, tr('opNoNetlist'))); log(tr('opNoNetlist'), 'error'); return; }
  const loose = looseNodes();
  if (loose) { const m = tr('anNoDcPath', {nodes: loose.nodes.join(', ')}); out.append(el('p', {class: 'ce-err'}, m)); log(m, 'error'); showLooseNodes(loose); return; }
  out.textContent = tr('opRunning');
  opAbort?.abort(); const abort = opAbort = new AbortController();
  try {
    // DC netlist: waveform sources contribute their t=0 value, as in SPICE.
    const values = await simulationValues();
    if (abort.signal.aborted) return;
    const dirs = directives(), base = buildNetlist(doc, {analysis: 'op', values}).text;
    const netlist = dirs.length ? base.replace(/\n\.end\s*$/i, `\n${dirs.join('\n')}\n.end\n`) : base;   // .nodeset seeds the solve, .step repeats it
    const {result: r, steps, diagnostics = []} = await analysis.submit({kind: 'op', netlist}, {signal: abort.signal});
    if (abort.signal.aborted) return;
    const names = netlistNodeNames(lastNetlist), signalNames = [...visibleNodes(Object.keys(r.nodeVoltages)).map((node) => `V(${displayNodeName(names, node)})`), ...r.diodes.flatMap((d) => [`Vd(${d.name})`, `Id(${d.name})`])];
    const collisions = signalIdentifierCollisions(signalNames, steps ? [steps.name] : []);
    if (collisions.length) throw Object.assign(new Error(tr('anSignalNameCollision', {names: collisions.map((c) => c.names.join(' / ')).join(', ')})), {code: 'SIGNAL_NAME_COLLISION'});
    out.replaceChildren();
    const verdict = r.converged ? tr('opConverged', {iterations: r.iterations}) : tr('opNotConverged', {reason: r.reason});
    out.append(el('p', {}, verdict)); log(verdict, r.converged ? 'info' : 'warn');
    if (diagnostics.some((d) => d.code === 'behavioral-b-resistor-approximation')) out.append(el('p', {class: 'ce-warn', 'data-code': 'behavioral-b-resistor-approximation'}, tr('irApproxWarning')));
    if (diagnostics.some((d) => d.code === 'behavioral-table-approximation')) out.append(el('p', {class: 'ce-warn', 'data-code': 'behavioral-table-approximation'}, tr('tableApproxWarning')));
    const runs = steps ? steps.runs : [{result: r}];
    const rows = [];
    for (const node of visibleNodes(Object.keys(r.nodeVoltages))) {   // internal LAPLACE nodes are solver detail (internal-nodes.js)
      rows.push({name: `V(${displayNodeName(names, node)})`, values: runs.map((run) => formatSpiceNumber(run.result.nodeVoltages[node])), size: '1×1', cls: 'double'});
    }
    rows.push(...diodeStepRows(runs, r.diodes, formatSpiceNumber));
    if (r.converged) {
      const sig = {}, put = (name, pick) => { const v = runs.map(pick); sig[signalIdentifier(name)] = steps ? Float64Array.from(v) : v[0]; };
      for (const node of visibleNodes(Object.keys(r.nodeVoltages))) put(`V(${displayNodeName(names, node)})`, (run) => run.result.nodeVoltages[node]);
      for (const d of r.diodes) { const of = (run) => run.result.diodes.find((x) => x.name === d.name); put(`Vd(${d.name})`, (run) => of(run)?.v ?? NaN); put(`Id(${d.name})`, (run) => of(run)?.i ?? NaN); }
      if (steps) sig[signalIdentifier(steps.name)] = Float64Array.from(steps.values);
      opSignals = sig; scriptsPanel?.sync();   // the final script's ▶ is enabled now
    }
    wsView.setResults(rows, {valueHeads: steps ? steps.values.map((v) => `${steps.name}=${formatSpiceNumber(v)}`) : null});
    out.dataset.result = JSON.stringify(r.nodeVoltages);
    // The meters show what they read, beside their symbol.
    const ms = metersOf(doc.state.components, netlist);
    if (ms.length && r.converged) { setMeterReadings([...meterValues(r, ms)].map(([id, v]) => [id, readingText(v, ms.find((m) => m.id === id).kind, formatSpiceNumber)])); view.refresh(); }
  } catch (e) {
    if (e?.name === 'AbortError') return;
    const m = e?.code === 'SIGNAL_NAME_COLLISION' ? e.message : tr('opError', {message: String(e?.message ?? e)});
    out.replaceChildren(el('p', {class: 'ce-err'}, m)); log(m, 'error');
  }
}

/** Workspace > "Show origin" (as the Highlight of Simulink): the meter / probe of a signal in the diagram, or the line of the script that defines a variable. */
function showOrigin(row) {
  let meters = [];
  try { const n = buildNetlist(doc, {probes: true}); meters = metersOf(doc.state.components, n.text); } catch (e) { if (!(e instanceof NetlistError)) throw e; }
  const o = spiceOrigin(row.name, row, {components: doc.state.components, meters, scripts: {init: view.scriptText('init'), post: view.scriptText('post')}});
  if (!o) { saying(tr('ws.originNone', {name: row.name})); return; }
  if (o.kind === 'component') {
    mobile.showPanel('canvas'); view.setSelection([`c:${o.id}`]);
    const next = viewBoxToShow(view.getViewBox(), sceneBox(view.getScene(), [o.id]));
    if (next) view.setViewBox(next);
    saying(tr('ws.originComponent', {name: row.name, id: o.id})); return;
  }
  $('#ltab-scripts')?.click();
  scriptsPanel?.reveal(o.role, o.from, o.to);
  saying(tr('ws.originScript', {name: row.name, script: tr(o.role === 'init' ? 'script.init' : 'script.post')}));
}

// ---------- Warnings / Output panel (assets/js/ui/console-panel.js, shared with FastSim) ----------
// Warnings: errors and warnings of the operating point, the analyses, the scripts and the files (and "Shortcuts and gestures"). Output: the run log (solves, analyses, `.meas` values, script output, files opened / saved).
// The status lines of the Workspace (#op-result) and of the analysis (#an-status) keep showing the latest result; the panel keeps the history.
let consolePanel = null;
const log = (text, kind = 'info') => consolePanel?.log(text, kind);
const CONSOLE_HELP = [
  {titleKey: 'helpTitle', itemKeys: [1, 2, 3, 4, 5, 6].map((i) => 'help.' + i)},
  {titleKey: 'helpPowerTitle', itemKeys: [1, 2, 3, 4, 5].map((i) => 'helpPower.' + i), list: false},
];
function mountConsole() { consolePanel = mountConsolePanel({host: $('#panel-console'), tr, getLang: () => lang, getShell: () => shell, say: (text) => saying(text), help: CONSOLE_HELP}); }

// ---------- layout: inputs on the left (components / folder / netlist), schematic in the middle, results on the right (workspace over figures) ----------
// The same arrangement as FastSim and the EEVL Scripts; both side columns fold to a rail so the schematic can take almost the whole window.
function initCircuitShell() {
  const MIN_CENTER = 320, RAIL = 44, SPLIT = 8, FIG_MIN = 140, layout = $('#ce-layout');
  const side = (name) => (st) => (st.collapsed[name] ? RAIL : st.sizes[name]);
  return initDockShell({layout, store, tr, storageKey: STORAGE_KEY, spec: SPEC,
    splits: {
      left: {axis: 'x', sign: 1, cssVar: '--ce-w-left', el: $('#split-left'), total: () => layout.clientWidth, reserved: (st) => side('right')(st) + MIN_CENTER + 2 * SPLIT, disabled: (st) => st.collapsed.left},
      right: {axis: 'x', sign: -1, cssVar: '--ce-w-right', el: $('#split-right'), total: () => layout.clientWidth, reserved: (st) => side('left')(st) + MIN_CENTER + 2 * SPLIT, disabled: (st) => st.collapsed.right},
      console: {axis: 'y', sign: -1, cssVar: '--ce-h-console', el: $('#split-console'), total: () => $('#col-center').clientHeight, reserved: () => 300 + SPLIT, disabled: (st) => st.collapsed.console},
      ws: {axis: 'y', sign: 1, cssVar: '--ce-h-ws', el: $('#split-ws'), total: () => $('#dock-right-body').clientHeight, reserved: () => stackChromePx($('#dock-right-body'), [$('#panel-workspace'), $('#fig-host')]) + FIG_MIN, disabled: (st) => st.collapsed.right},
    },
    panels: {
      left: {button: $('#collapse-left'), el: $('#panel-components'), titleKey: 'palette', icons: ['chevron-left', 'chevron-right'], layoutClass: 'left-collapsed'},
      right: {button: $('#collapse-right'), el: $('#dock-right'), titleKey: 'rightDock', icons: ['chevron-right', 'chevron-left'], layoutClass: 'right-collapsed'},
      console: {button: $('#collapse-console'), el: $('#panel-console'), titleKey: 'console.title', icons: ['down', 'chevron-up'], layoutClass: 'console-collapsed'},
    },
  });
}

// ---------- files: open / save the netlist, export the schematic as SVG ----------
// Plain browser downloads and a file picker: nothing is sent anywhere. The saved netlist is the text of the Netlist panel (with the layout
// comments), so opening it again restores the drawing; any SPICE netlist of the supported cards opens too (the layout is then automatic).
const FILE_MAX_BYTES = 24 * 1024 * 1024;
/** The canvas status line says it; the Warnings / Output panel keeps it ('warn' | 'error' go to Warnings, the rest to Output). */
const saying = (text, kind = 'info') => { const st = document.querySelector('#canvas .eev-status'); if (st) st.textContent = text; log(text, kind); };
const fileStem = () => (doc.state.meta?.title && doc.state.meta.title !== 'EEVL analog netlist' ? doc.state.meta.title : 'circuit').replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'circuit';
async function saveNetlistFile(asNew = false) {
  let text; try { text = buildNetlist(doc, {layout: true}).text; } catch (e) { if (e instanceof NetlistError) { saying(String(e.message), 'error'); return false; } throw e; }
  const ok=await saveCanvasProject({text,extension:'cir',mime:'text/plain',projectTabs,getLang:()=>lang,asNew:asNew===true,onError:(e)=>saying(e.message, 'error')});
  if(ok)saying(tr('fileSaved', {name:projectTabs.activeName+'.cir'}));
  return ok;
}
/** Opens netlist text as ONE undoable change; with errors the circuit stays as it was. Returns {ok, message?}. */
function openNetlistText(text, name = 'netlist.cir') {
  if (/\.evlib$/i.test(name) || /^(\s|%[^\n]*\n)*evlib[ \t]+\d/.test(text)) { libraryPanel.offer(text, name); return {ok: true}; }   // a library is installed, not opened
  return projectTabs.open({name: name.replace(/\.(cir|net|asc|sp|txt)$/i, ''), load: () => openNetlistTextHere(text, name)});
}
function openNetlistTextHere(text, name) {
  if (new Blob([text]).size > FILE_MAX_BYTES) { const message = tr('fileOpenTooBig', {kb: FILE_MAX_BYTES / 1024}); saying(tr('fileOpenError', {name, message}), 'error'); return {ok: false, message}; }
  let conversionWarnings = [];
  if (/\.asc$/i.test(name)) {
    // LTspice symbol files (.asy) of the folder give the pins of library ICs that EEVL replaces by its own models.
    const symbols = Object.fromEntries(Object.entries(libraryFiles() ?? {}).filter(([path]) => /\.asy$/i.test(path)));
    try { const converted = convertLtspiceAscToNetlist(text, {title: name.replace(/\.asc$/i, ''), symbols}); text = converted.netlist; conversionWarnings = converted.warnings; }
    catch (e) { const message = e instanceof LtspiceAscError ? e.message : tr('ascImportFailed'); saying(tr('fileOpenError', {name, message}), 'error'); return {ok: false, message}; }
  }
  const r = applyNetlistAsNewProject(text, {keepNodeNames: true, files: libraryFiles(), label: tr('fileOpenUndo')});
  if (!r.ok) {
    const first = r.diagnostics.find((d) => d.severity === 'error') ?? r.diagnostics[0], message = first ? `${first.line ? tr('netlistLine', {line: first.line}) + ': ' : ''}${first.message}` : '';
    saying(tr('fileOpenError', {name, message}), 'error'); return {ok: false, message};
  }
  const irWarning = r.diagnostics.some((d) => d.code === 'behavioral-b-resistor-approximation') ? [tr('irApproxWarning')] : [];
  const tableWarning = r.diagnostics.some((d) => d.code === 'behavioral-table-approximation') ? [tr('tableApproxWarning')] : [];
  const warnings = [...conversionWarnings, ...irWarning, ...tableWarning];
  view.fitInitial(); saying(tr('fileOpened', {name}) + (warnings.length ? ` ${tr('ascImportWarnings', {warnings: warnings.join(' ')})}` : ''));
  for (const w of warnings) log(`${name}: ${w}`, 'warn');
  return {ok: true, warnings};
}
let folderSearch = null;
/** Places what the "Buscar na pasta" dialog picked: a subcircuit instance or one device with a folder model (D / Q / M card + .include), as ONE undoable change. */
function insertFromCatalog(item) {
  if (item.type === 'subckt') return insertSubcircuit(item, item.path, true);   // the dialog places the black-box block; the folder column's list keeps the flat instance
  try {
    const {text, instance} = insertModelText(netlistPanel.getFullText(), item, item.path);
    const r = applyNetlistText(stack, text, {keepNodeNames: true, files: libraryFiles(), label: tr('folder.insertUndo')});
    if (!r.ok) { const first = r.diagnostics.find((d) => d.severity === 'error') ?? r.diagnostics[0]; return {ok: false, message: first ? first.message : ''}; }
    netlistPanel.refreshFromDoc(); view.fit(); return {ok: true, instance};
  } catch (e) { return {ok: false, message: e.message}; }
}
/** Places an instance of a subcircuit of the folder (`.include` + X card, pins named <instance>_<port>) as ONE undoable change. */
function insertSubcircuit(sub, file, asBlock = false) {
  const {text, instance} = (asBlock ? insertSubcircuitBlockText : insertSubcircuitText)(netlistPanel.getFullText(), sub, file);
  const r = applyNetlistText(stack, text, {keepNodeNames: true, files: libraryFiles(), label: tr('folder.insertUndo')});
  if (!r.ok) { const first = r.diagnostics.find((d) => d.severity === 'error') ?? r.diagnostics[0]; return {ok: false, message: first ? first.message : ''}; }
  netlistPanel.refreshFromDoc(); view.fit(); return {ok: true, instance};
}
/** The schematic as a standalone SVG (light colours, no grid, pins or selection), fitted to its content with a margin. */
function schematicSvg() {
  return canvasSvg(view);
}
async function exportSvgFile() {
  return exportCanvas(view, {name: fileStem()});
}

// ---------- project tabs (assets/js/ui/doc-tabs.js): one snapshot of the schematic per open project ----------
const SIM_STATE_BUDGET = 100 * 1024 * 1024;   // bytes of results kept for the tabs that are not open (the least recently used lose theirs first)
let projectTabs, exampleLinks;
function makeProjectTabs() {
  return createDocTabs({onChange: id => exampleLinks?.select(id), host: $('#doc-tabs'), tr, alwaysShow: true, onNew: newCanvas,
    requestClose: (name) => confirmCanvasClose(name, lang), save: saveNetlistFile,
    capture: () => ({doc: doc.toJSON(), history:stack.captureSession(), viewport:view.getViewBox(), selection:view.getSelection(), type: $('#sim-type')?.value}),
    restore: (snap) => {
      stack.restoreSession(snap.history);
      netlistPanel?.refreshFromDoc();
      view.setViewBox(snap.viewport); view.setSelection(snap.selection);
      const t = $('#sim-type'); if (t && snap.type) { t.value = snap.type; t.dispatchEvent(new Event('change')); }
    },
    isPristine: () => !doc.state.components.length});
}
/** Empties the live document (a blank schematic, no undo history): the start of a new tab, so nothing of the tab that was open before carries over. */
function startBlank(label = tr('tabs.new')) {
  view.setTool('select');
  stack.applyState(createDocument({domain:ANALOG_DOMAIN_ID, registry}).state, label);
  stack.clearHistory(); view.setSelection([]);
}
/**
 * Netlist text opened as a new project (example, file, folder circuit): parsed against a blank document, never against the
 * schematic of the tab that was open, so its drawings, notes, loose wires, title and directives are not carried into it.
 * The live document changes only when the text is valid: then it becomes blank and the circuit is ONE undo entry on top.
 */
function applyNetlistAsNewProject(text, opts) {
  const scratch = createCommandStack(createDocument({domain:ANALOG_DOMAIN_ID, registry}));
  const r = applyNetlistText(scratch, text, opts);
  if (!r.ok) return r;
  startBlank(opts.label);
  stack.applyState(scratch.doc.state, opts.label);
  return r;
}
function newCanvas() {
  return projectTabs.open({name: tr('tabs.untitled'), reusePristine:false, load: () => {
    startBlank(); view.fit();
    netlistPanel?.refreshFromDoc();
    return {ok:true};
  }});
}

// ---------- example library ----------
function fillExamples() {
  const sel = $('#example-select'); sel.replaceChildren(el('option', {value: ''}, tr('examples')), ...EXAMPLES.map((e) => el('option', {value: e.id}, tr('ex.' + e.id))));
  sel.value = ''; sel.setAttribute('aria-label', tr('examplesTip'));
}
function openExample(id) {
  if (id === DIVIDER_ID) return openDividerExample();
  const ex = EXAMPLES.find((e) => e.id === id); if (!ex) return {ok: false};
  return projectTabs.open({origin: id, name: tr('ex.' + id), load: () => openExampleHere(ex)});
}
function openExampleHere(ex) {
  const r = applyNetlistAsNewProject(ex.text, {keepNodeNames: true, label: tr('exampleOpenUndo')});
  if (r.ok) { view.fitInitial(); view.svg.focus({preventScroll: true}); const t = $('#sim-type'); if (t) { t.value = ex.analysis; t.dispatchEvent(new Event('change')); } }
  return {ok: r.ok};
}

// ---------- example ----------
/** The toolbar's Example button: the divider opens in a new tab (an untouched empty tab is reused), never over the current drawing. */
function openDividerExample() {
  return projectTabs.open({origin: DIVIDER_ID, name: tr('example'), load: () => { startBlank(); loadExample(); return {ok: true}; }});
}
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
  view.fitInitial(); view.svg.focus({preventScroll: true});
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
  addButtonIcons(); mountConsole(); translateStatic(); fillExamples(); projectTabs = makeProjectTabs();

  view = createEditorView($('#canvas'), {doc, stack, registry, symbolRenderer: analogViewAdapter.symbolRenderer, i18n,
    numbers: analogViewAdapter.numbers, paramActive: analogViewAdapter.paramActive, paramOrigin, grid: 10,
    getFolderDiodeModels: (kind = 'D') => folder?.eligibleModels(kind) ?? [],
    folderModelOf: (type) => FOLDER_MODEL[type] ?? null,
    searchFolder: (opts) => folderSearch?.open(opts),
    extraPanel: subcktPanel,
    showOpampBode: ({gain,gbw,name}) => {
      const ac=opampBode(gain,gbw);
      const {spec}=acBodeSpec(ac,{signals:['gain'],labels:{freq:tr('opampBodeFreq'),mag:tr('opampBodeMag'),phase:tr('opampBodePhase'),title:tr('opampBodeTitle',{name})}});
      const id=results.showFigure(spec); figures.openOverlay(id);
    },
    validateFolderDiode: (id, model) => {
      try { return validateModelSelection(buildNetlist(doc,{layout:true}).text, id, model, libraryFiles(), FOLDER_MODEL[doc.getComponent(id)?.type]?.kind ?? 'D'); }
      catch (error) { return {ok:false, diagnostics:[{message:error.message}]}; }
    },
    insertParams: (type) => (type === SUBCKT && pendingLibrary ? pendingLibrary : type === 'vgnd' && lastVgndStyle ? {style: lastVgndStyle} : undefined),
    onSelection: (keys) => { selectedKeys = keys; syncNudge(); }});
  mountCanvasToolbar($('#canvas-actions'), {view});
  drawingToolbar = mountDrawingToolbar($('#tool-drawing'), $('#tool-text'), view, {onImage: () => pickCanvasImage(view, lang)});
  workspaceToolbar = mountCanvasWorkspace({view, getLang: () => lang, getName: () => projectTabs.activeName || fileStem(), onNew: newCanvas, onClose: () => projectTabs.close(projectTabs.activeId), onSaveAs: () => saveNetlistFile(true), projectTabs, onError: (error) => saying(error.message)});
  projectTabs.setActiveName(tr('tabs.untitled'));
  translateStatic();
  $('#prop-open').addEventListener('click', () => { const k = selectedKeys.find((x) => x[0] === 'c'); if (k) { view.inspector.show(k.slice(2)); view.inspector.focus(); } });
  for (const [d, v] of [['up', [0, -1]], ['down', [0, 1]], ['left', [-1, 0]], ['right', [1, 0]]]) $('#nudge-' + d).addEventListener('click', () => view.nudge(...v));
  view.svg.addEventListener('eev-tool', syncToolButtons);
  // Shell: collapsible/resizable panels.
  /** Plot lines for a Workspace variable: results use the axis of the last analysis (t, x or f with _mag); script variables plot against their index. */
  const plotLines = (row) => {
    const id = row.group === 'result' ? signalIdentifier(row.name) : row.name, kind = results?.last?.kind;
    if (row.group !== 'result') return ['figure;', `plot(${id});`, `title('${row.name}'); grid on;`];
    const ax = {tran: ['t', id], dc: ['x', id], ac: ['f', id + '_mag']}[kind];
    return ax ? ['figure;', `plot(${ax[0]}, ${ax[1]});`, `title('${row.name}'); grid on;`] : null;
  };
  wsView = createWorkspaceView({head: $('#ws-head'), body: $('#ws-body'), table: $('#ws-table'), empty: $('#ws-empty'), filterHost: $('#ws-filter'), tr, menu: (row) => {
    const origin = {id: 'origin', label: tr('ws.menuOrigin'), run: () => showOrigin(row)};
    if (row.meas) return [];   // a .meas value is not a signal to plot (its directive is not shown by any component)
    const lines = plotLines(row), ready = row.group !== 'result' ? true : !!(results?.last?.signals ?? opSignals);
    return [
      origin,
      {id: 'plot', label: tr('ws.menuPlot'), disabled: !lines || !ready, run: async () => {
        const r = await runFinalScript(doc.getComponent(view.scriptOf('init'))?.params.text ?? '', lines.join(' '), results?.last?.signals ?? opSignals ?? {});
        if (r.ok && r.figureOps?.length) { results.showScriptFigures(r.figureOps); if (mobile.isPhone()) mobile.showPanel('op'); }
      }},
      {id: 'write', label: tr('ws.menuWrite'), disabled: !lines, run: () => { view.setScriptText('post', appendScriptLines(view.scriptText('post'), lines)); scriptsPanel?.sync(); saying(tr('ws.menuWritten')); $('#ltab-scripts')?.click(); }},
    ];
  }});
  shell = initCircuitShell();
  mobile = initMobile({layout: $('#ce-layout'), view, views: ['canvas', 'parts', 'netlist', 'op', 'console']});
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
  buildPalette(); updateNetlist();
  netlistPanel = await initNetlistPanel({doc, stack, tr, store, getFiles: libraryFiles});
  folderSearch = initFolderSearch({tr, getItems: () => { const f = folder?.getFiles(); return f ? folderCatalog(f) : null; }, kinds: ['', 'SUBCKT', 'D', 'NPN', 'PNP', 'NMOS', 'PMOS'], onInsert: insertFromCatalog});
  $('#palette-folder-search').addEventListener('click', () => folderSearch.open());
  mountLibraries();
  // Collapsed rail: the small folder button picks (or reopens) a folder, then unfolds the dock on the Folder tab, as the rail of EEVL Scripts does.
  $('#dock-folder-pick').addEventListener('click', async () => { await folder.pick(); if (folder.getFiles()) { shell.expand('left'); folder.setTab('folder'); } });
  $('#cats-toggle').addEventListener('click', toggleAllCats);
  // Initial / final script: one of each per circuit, edited in the Scripts tab (formatted editor, ▶ of each); stored in a hidden note
  scriptsPanel = await mountScriptsPanel({view, stack, host: $('#scripts-body'), t: (k, p) => tr(k, p), onLog: log, onVariables: (vars) => { rememberInitVars(vars); wsView.setScript(vars.map(variableRow)); },
    hasResults: () => !!(results?.last?.signals ?? opSignals), finalInput: () => results?.last?.signals ?? opSignals,
    analysis: {   // "Análises ▾" of the final script: only after a transient run (time vector `t`), over its node signals
      getTime: () => (results?.last?.kind === 'tran' && results.last.signals?.t ? 't' : null),
      getSignals: () => Object.entries(results?.last?.signals ?? {}).filter(([k, v]) => k !== 't' && ArrayBuffer.isView(v) && v.length === results.last.signals.t?.length).map(([k]) => ({id: k, label: k})),
    },
    onFinal: (r) => { wsView.setFinal(r.variables.map(variableRow)); if (r.figureOps?.length) { results.showScriptFigures(r.figureOps); if (mobile.isPhone()) mobile.showPanel('op'); } }});
  folder = initFolderPanel({tr, store, getLang: () => lang, onFilesChange: () => view.inspector.refresh(true), onOpenCircuit: (text, name) => openNetlistText(text, name), onInsert: insertSubcircuit, getSaveText: () => { try { return doc.state.components.length ? {text: buildNetlist(doc, {layout: true}).text, stem: fileStem()} : null; } catch (e) { if (e instanceof NetlistError) return null; throw e; } }});
  // The left column holds Components | Folder | Netlist; on phones the bottom tabs "Componentes" and "Netlist" both show it, on the matching tab.
  let leftBefore = folder.tab() === 'folder' ? 'folder' : 'parts';
  folder.onTab((t) => { if (t !== 'netlist') leftBefore = t; });
  for (const t of document.querySelectorAll('.ce-tab')) t.addEventListener('click', () => {
    if (t.dataset.target === 'netlist') folder.setTab('netlist', false);
    else if (t.dataset.target === 'parts' && folder.tab() === 'netlist') folder.setTab(leftBefore, false);
  });
  // Figures: the EEVL Scripts' own panel (tabs, grid, datatips, PNG/SVG, expand, separate window, context menu).
  figures = createFigurePanel({layout: $('#fig-host'), nav: null, channelName: 'eevl-circuit-editor-figures'});
  results = initSimulation({doc, stack, tr, analysis, directives, root: document, runOperatingPoint, clearOperatingPoint, figures,
    onWorkspace: (rows) => wsView.setResults(rows), onMessage: log, onRunStart: () => consolePanel?.clearWarnings(),
    onResults: () => { scriptsPanel?.sync(); if (mobile.isPhone()) mobile.showPanel('op'); },
    meters: () => { try { const n = buildNetlist(doc, {probes: true}); return [...metersOf(doc.state.components, n.text), ...n.probes]; } catch (e) { if (e instanceof NetlistError) return []; throw e; } },
    looseNodes, showLooseNodes,
    sources: () => doc.state.components.filter((c) => ['vsource', 'isource', 'vgnd'].includes(c.type)).map((c) => c.id),
    buildCircuit: async (kind) => { const values = await simulationValues(); try { return buildNetlist(doc, kind === 'dc' ? {analysis: 'op', probes: true, values} : {probes: true, values}).text; } catch (e) { if (e instanceof NetlistError) return null; throw e; } },
    nodeLabel: (node) => displayNodeName(netlistNodeNames(lastNetlist ?? ''), node)});
  $('#palette-search').addEventListener('input', filterPalette);
  projectTabs.registerState('sim', {capture: captureSim, restore: restoreSim, clone: cloneSim, size: (s) => estimateBytes(s.data), budget: SIM_STATE_BUDGET, onEvict: (name) => saying(tr('simEvicted', {name}))});
  // Results belong to what was simulated: any edit of the drawing, the netlist or the initial script invalidates them. The FINAL script only reads the results, so
  // typing it in the Scripts tab keeps them (and the Workspace variables the script is about to use).
  const simulatedKey = () => { const st = doc.state; return JSON.stringify({...st, counters: null, components: st.components.filter((c) => c.params?.role !== 'post')}); };
  let lastSimulatedKey = simulatedKey();
  stack.subscribe(() => {
    projectTabs.markDirty(); trackVgndStyle(); updateNetlist();
    const key = simulatedKey();
    if (key !== lastSimulatedKey) { lastSimulatedKey = key; clearOperatingPoint(); results.clear(); }
    results.refresh(); scriptsPanel?.sync();
  });

  $('#language').addEventListener('change', (e) => {
    lang = e.target.value; store.set('eevl-language', lang); translateStatic(); fillExamples(); shell.refreshLabels(); wsView.refreshLabels(); folderSearch?.refreshLabels(); libraryPanel?.refreshLabels(); buildPalette(); view.refresh(); updateNetlist(); netlistPanel.refreshLabels(); folder.refreshLabels(); results.redraw();
  });
  $('#show-visual').addEventListener('change', (e) => { showVisual = e.target.checked; buildPalette(); });
  $('#tool-select').addEventListener('click', () => view.setTool('select'));
  $('#tool-wire').addEventListener('click', () => view.setTool('wire'));
  $('#tool-erase').addEventListener('click', () => view.setTool('erase'));
  $('#place-rotate').addEventListener('click', () => view.rotate());
  $('#place-rot45').addEventListener('click', () => view.rotate45());
  $('#place-mirror').addEventListener('click', () => view.mirror());
  $('#place-ok').addEventListener('click', () => view.confirmInsert());
  $('#place-cancel').addEventListener('click', () => view.cancelInsert());
  $('#act-example').addEventListener('click', openDividerExample);
  $('#example-select').addEventListener('change', (e) => { const id = e.target.value; e.target.value = ''; if (id) openExample(id); });
  // Ctrl+S saves the netlist, Ctrl+O opens a file, Ctrl+Shift+E exports the SVG (the browser's own save/open dialogs are not wanted here)
  // F5 always simulates (as in EEVL Scripts) and Ctrl+R never reloads: nobody loses the drawing by pressing the usual "run" key.
  // The page reloads only with the browser's own button or Shift+F5.
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F5' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); const b = $('#run-op'); if (b && !b.disabled) b.click(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'r') { e.preventDefault(); return; }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); saveNetlistFile(e.shiftKey); }
    else if (k === 'o' && !e.shiftKey) { e.preventDefault(); $('#file-input').click(); }
    else if (k === 'e' && e.shiftKey) { e.preventDefault(); exportSvgFile(); }
  });
  $('#act-save-file').addEventListener('click', saveNetlistFile);
  $('#act-open-file').addEventListener('click', () => $('#file-input').click());
  $('#file-input').addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.size > FILE_MAX_BYTES) { saying(tr('fileOpenError', {name: f.name, message: tr('fileOpenTooBig', {kb: FILE_MAX_BYTES / 1024})}), 'error'); return; }
    // LTspice saves .asc as UTF-16LE or Windows-1252, not UTF-8: decode the bytes before reading them as text.
    openNetlistText(/\.asc$/i.test(f.name) ? decodeAscBytes(await f.arrayBuffer()) : await f.text(), f.name);
  });

  if (new URLSearchParams(location.search).get('test') === '1') {
    window.__editorTestHook = {libraries, get libraryPanel() { return libraryPanel; }, folder, openExample, openNetlistText, schematicSvg, view, shell, figures, mobile, doc, stack, registry, netlist: netlistPanel, getNetlist: () => netlistPanel.getText(), loadExample, openDividerExample, projectTabs, runOperatingPoint, get results() { return results; }};
  }
  exampleLinks = createExampleLinks({anchor: $('#example-select'), className: 'ce-btn ce-icon-btn', tr, notify: key => saying(tr(key))});
  const linkedExample = requestedExample(location.href, [...EXAMPLES, {id: DIVIDER_ID}]);
  if (linkedExample) await openExample(linkedExample);
  document.documentElement.dataset.ready = '1';
}
boot().catch((e) => { document.documentElement.dataset.error = String(e?.message ?? e); console.error(e); });
// Botão "Citar" na barra (assets/js/cite-button.js).
setupCiteButton({parent: document.querySelector('.ce-brand'), works: worksToCite}).catch(() => {});
