// Folder column of the circuit editor (left dock, "Pasta" tab): the same File System Access flow as the EEVL Scripts' Current Folder
// (pick a folder, remember the handle in IndexedDB, "Reabrir <nome>" after a reload because requestPermission needs a click).
// The folder feeds `.include` / `.lib`: every netlist/library text under it is read (within folder-core.js limits) into a {path: text}
// map that the netlist parser receives as `files`. A circuit file opens in the editor; a library file lists the subcircuits it defines,
// and a click on one places an instance (`.include` + `X` card) as ONE undoable change. Nothing leaves the browser.
import {listVisibleDirectory, listDirectory, writeDirectoryFile, validLeaf} from '../../assets/js/project-directory.js?v=1.1.183';
import {createFolderStore} from '../../assets/js/project-directory-store.js?v=1.1.183';
import {isDirHandle, restoreAction, shouldRefresh} from '../scripts/folder-core.js?v=1.1.183';
import {strokeIcon} from '../../assets/js/ui/icons.js?v=1.1.183';
import {folderEntryActionIcons, folderEntryMenu} from '../../assets/js/ui/folder-actions.js?v=1.1.183';
import {bindRowMenu} from '../../assets/js/ui/context-menu.js?v=1.1.183';
import {decodeAscBytes} from '../../assets/js/editor/domains/ltspice-asc.js?v=1.1.183';
import {FOLDER_LIMITS, isLtspiceFile, isCircuitFile, isLibraryFile, isNetlistFile, planLibraryReads, scanSubcircuits, scanModels, scanModelDefinitions, eligibleFolderModels, buildFilesMap} from './folder-core.js?v=1.1.183';

export const TAB_KEY = 'eevl-circuit-editor-left-tab';
/** Text of a folder file; LTspice .asc/.asy are decoded from their bytes (UTF-16LE or Windows-1252). */
const readFileText = async (handle, name) => { const f = await handle.getFile(); return isLtspiceFile(name) ? decodeAscBytes(await f.arrayBuffer()) : f.text(); };

export function initFolderPanel({tr, store, getLang = () => 'en', onOpenCircuit, onInsert, getSaveText = () => null, onFilesChange = () => {}, picker = globalThis.showDirectoryPicker?.bind(globalThis), indexedDB = globalThis.indexedDB}) {
  const $ = (id) => document.getElementById(id);
  const els = {tabParts: $('ltab-parts'), tabFolder: $('ltab-folder'), tabNetlist: $('ltab-netlist'), tabScripts: $('ltab-scripts'), scriptsBody: $('scripts-body'), cats: $('cats-toggle'), netlistBody: $('netlist-body'), parts: $('palette-body'), folder: $('folder-body'), title: $('palette-title'),
    save: $('folder-save'), saveAs: $('folder-saveas'), pick: $('folder-pick'), other: $('folder-other'), refresh: $('folder-refresh'), status: $('folder-status'), tree: $('folder-tree'), empty: $('folder-empty')};
  const canPick = typeof picker === 'function';
  let dirHandle = null, savedDir = null, errKey = '', errName = '', listing = false, last = 0, revision = 0, current = '';
  let entries = [], libs = new Map(), subs = new Map(), files = {}, duplicates = [], skipped = [], notice = null;
  const expanded = new Set(), openFiles = new Set();
  let db = null;
  const folderDb = () => { if (db === null) { try { db = createFolderStore(indexedDB, `eevl-circuit-folder:${new URL('../../', import.meta.url).pathname}`); } catch { db = false; } } return db || null; };

  /* ---- tabs (icons): Folder | Components | Netlist | Scripts (the left column holds everything the person writes or picks; results are on the right) ---- */
  const TABS = ['folder', 'parts', 'netlist', 'scripts'];
  const tabEl = {parts: els.tabParts, folder: els.tabFolder, netlist: els.tabNetlist, scripts: els.tabScripts}, bodyEl = {parts: els.parts, folder: els.folder, netlist: els.netlistBody, scripts: els.scriptsBody};
  const TITLE = {parts: 'palette', folder: 'folder.title', netlist: 'netlist', scripts: 'script.tab'};
  let tab = store.get(TAB_KEY) === 'folder' ? 'folder' : 'parts';   // Netlist and Scripts are views of the moment, not remembered start tabs
  const listeners = [];
  function setTab(next, user = true) {
    if (!TABS.includes(next)) return;
    tab = next;
    for (const n of TABS) {
      const on = n === tab;
      bodyEl[n].hidden = !on;
      tabEl[n].setAttribute('aria-selected', String(on)); tabEl[n].tabIndex = on ? 0 : -1;
    }
    els.title.dataset.m = TITLE[tab]; els.title.textContent = tr(els.title.dataset.m);
    els.parts.closest('.ce-panel')?.classList.toggle('is-folder', tab === 'folder');
    els.parts.closest('.ce-panel')?.classList.toggle('is-netlist', tab === 'netlist');
    els.parts.closest('.ce-panel')?.classList.toggle('is-scripts', tab === 'scripts');
    if (els.cats) els.cats.hidden = tab !== 'parts';
    if (user && (tab === 'parts' || tab === 'folder')) store.set(TAB_KEY, tab);
    if (tab === 'folder' && dirHandle && shouldRefresh({hasDir: true, busy: listing, now: Date.now(), last})) refreshList();
    for (const fn of listeners) fn(tab);
  }
  for (const n of TABS) {
    tabEl[n].addEventListener('click', () => setTab(n));
    tabEl[n].addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); const to = tabEl[TABS[(TABS.indexOf(n) + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]]; to.click(); to.focus();
    });
  }

  /* ---- rendering ---- */
  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const icon = (name) => strokeIcon(name, {className: 'ce-ficon'});
  function subTitle(s) {
    return [tr('folder.subPins', {pins: s.ports.join(' ') || '–'}), s.params.length ? tr('folder.subParams', {params: s.params.map(([k, v]) => `${k}=${v}`).join(' ')}) : ''].filter(Boolean).join(' · ');
  }
  function row(depth, ...kids) { const r = mk('div', 'ce-frow'); r.style.paddingLeft = `${6 + depth * 14}px`; r.setAttribute('role', 'treeitem'); r.append(...kids); return r; }
  function render() {
    const hasDir = !!dirHandle;
    els.refresh.hidden = els.save.hidden = els.saveAs.hidden = !hasDir;
    els.other.hidden = !(savedDir && !dirHandle);
    els.empty.hidden = hasDir || !canPick;
    els.pick.hidden = !canPick;   // always available: with a folder open it picks another one
    const label = savedDir && !dirHandle ? tr('folder.reopen', {name: savedDir.name}) : hasDir ? tr('folder.other') : tr('folder.open');
    els.pick.querySelector('.ce-fpick-text').textContent = label;
    const msg = !canPick ? tr('folder.unsupported') : errKey ? tr(errKey, {name: errName}) : hasDir ? summary() : tr('folder.hint');
    els.status.textContent = msg; els.status.dataset.state = errKey || !canPick ? 'error' : 'ok';
    els.tree.replaceChildren(); els.tree.hidden = !hasDir;
    if (!hasDir) return;
    els.tree.setAttribute('aria-label', tr('folder.treeLabel', {name: dirHandle.name}));
    for (const e of entries) {
      if (e.kind === 'directory') {
        const open = expanded.has(e.path), b = mk('button', 'ce-fitem ce-fdir');
        b.type = 'button'; b.dataset.path = e.path; b.setAttribute('aria-expanded', String(open));
        b.append(icon(open ? 'chevron-down' : 'chevron-right'), mk('span', 'ce-fname', e.name));
        b.addEventListener('click', () => toggleDir(e));
        els.tree.append(withActions(row(e.depth, b), e));
        continue;
      }
      if (!isNetlistFile(e.name)) continue;
      const list = subs.get(e.path)?.filter((s) => !s.nested) ?? [], lib = isLibraryFile(e.name), open = openFiles.has(e.path) || (lib && openFiles.has(e.path));
      const kids = [];
      if (list.length) {
        const t = mk('button', 'ce-ftoggle'); t.type = 'button'; t.dataset.path = e.path; t.setAttribute('aria-expanded', String(open));
        t.title = tr(open ? 'folder.collapseSubs' : 'folder.expandSubs', {n: list.length});
        t.setAttribute('aria-label', t.title); t.append(icon(open ? 'chevron-down' : 'chevron-right'));
        t.addEventListener('click', () => { open ? openFiles.delete(e.path) : openFiles.add(e.path); render(); });
        kids.push(t);
      } else kids.push(mk('span', 'ce-ftoggle ce-ftoggle-none'));
      const b = mk('button', 'ce-fitem ce-ffile'); b.type = 'button'; b.dataset.path = e.path; b.dataset.kind = lib ? 'library' : 'circuit';
      if (e.path === current) b.setAttribute('aria-current', 'true');
      b.title = lib ? tr('folder.libTitle', {name: e.name, n: list.length}) : tr('folder.openTitle', {name: e.name});
      b.append(mk('span', 'ce-fname', e.name));
      if (list.length) b.append(mk('span', 'ce-fcount', String(list.length)));
      b.addEventListener('click', () => {
        if (lib) { if (list.length) { open ? openFiles.delete(e.path) : openFiles.add(e.path); render(); } else setNotice(tr('folder.noSubs', {name: e.name})); } else openCircuit(e);
      });
      kids.push(b);
      els.tree.append(withActions(row(e.depth, ...kids), e));
      if (open) for (const s of list) {
        const sb = mk('button', 'ce-fitem ce-fsub'); sb.type = 'button'; sb.dataset.sub = s.name; sb.dataset.path = e.path;
        sb.title = tr('folder.insertTitle', {name: s.name}) + ' — ' + subTitle(s);
        sb.append(mk('span', 'ce-fname', s.name), mk('span', 'ce-fcount', String(s.ports.length)));
        sb.addEventListener('click', () => insert(e, s));
        els.tree.append(row(e.depth + 2, sb));
      }
    }
  }
  /** Same rename / duplicate / delete as EEVL Scripts and Fast Sim (assets/js/ui/folder-actions.js): icons on hover and the context menu. */
  const under = (path, e) => path === e.path || path.startsWith(e.path + '/'), moved = (path, e, to) => e.path.slice(0, e.path.length - e.name.length) + to + path.slice(e.path.length);
  const opsCtx = () => ({lang: getLang(), accepted: isNetlistFile, extension: '.cir', open: (e) => { if (isNetlistFile(e.name) && !isLibraryFile(e.name)) openCircuit(e); }, say: (text) => { notice = text; render(); }, refresh: () => refreshList(),
    onRenamed: (e, to) => { for (const set of [expanded, openFiles]) for (const x of [...set]) if (under(x, e)) { set.delete(x); set.add(moved(x, e, to)); } if (current && under(current, e)) current = moved(current, e, to); },
    onDeleted: (e) => { for (const set of [expanded, openFiles]) for (const x of [...set]) if (under(x, e)) set.delete(x); if (current && under(current, e)) current = ''; }});
  const withActions = (r, e) => { r.dataset.entry = e.path; r.classList.add('eevl-directory-row'); r.append(folderEntryActionIcons(e, opsCtx())); return r; };
  function summary() {
    const n = Object.keys(files).length, m = [...subs.values()].reduce((a, l) => a + l.filter((s) => !s.nested).length, 0);
    const base = tr('folder.summary', {name: dirHandle.name, files: n, subs: m});
    const extra = [];
    if (duplicates.length) extra.push(tr('folder.duplicates', {names: duplicates.join(', ')}));
    if (skipped.length) extra.push(tr('folder.skipped', {n: skipped.length}));
    return [notice ?? base, ...extra].join(' ');
  }
  function setNotice(text) { notice = text; render(); }

  /* ---- reading the folder ---- */
  async function walk(root) {
    const out = [];
    async function go(dir, prefix, depth) {
      for (const e of await listDirectory(dir, prefix, getLang())) {
        if (out.length >= 2000) return;
        if (e.kind === 'directory') { if (depth < FOLDER_LIMITS.depth) { try { await go(e.handle, e.path, depth + 1); } catch { /* unreadable subfolder */ } } continue; }
        if (!isNetlistFile(e.name)) continue;
        try { out.push({path: e.path, kind: 'file', handle: e.handle, size: (await e.handle.getFile()).size}); } catch { /* unreadable file */ }
      }
    }
    await go(root, '', 0);
    return out;
  }
  async function refreshList() {
    const root = dirHandle, rev = ++revision;
    if (!root) return;
    errKey = ''; listing = true; last = Date.now();
    try {
      const [visible, all] = await Promise.all([listVisibleDirectory(root, new Set(expanded), getLang()), walk(root)]);
      if (rev !== revision || root !== dirHandle) return;
      const plan = planLibraryReads(all), texts = [];
      for (const path of plan.read) {
        try { texts.push([path, readFileText(all.find((x) => x.path === path).handle, path)]); } catch { /* skipped: unreadable */ }
      }
      const resolved = await Promise.all(texts.map(async ([p, t]) => [p, await t]));
      if (rev !== revision || root !== dirHandle) return;
      entries = visible; skipped = plan.skipped; libs = new Map(resolved);
      subs = new Map(resolved.map(([p, t]) => [p, scanSubcircuits(t)]));
      ({files, duplicates} = buildFilesMap(resolved)); notice = null;
    } catch { if (rev !== revision || root !== dirHandle) return; entries = []; libs = new Map(); subs = new Map(); files = {}; duplicates = []; skipped = []; errKey = 'folder.readErr'; errName = root.name; }
    listing = false; render(); onFilesChange(getFiles());
  }
  function toggleDir(e) { expanded.has(e.path) ? expanded.delete(e.path) : expanded.add(e.path); refreshList(); }

  /* ---- actions ---- */
  async function openCircuit(e) {
    let text = libs.get(e.path);
    try { if (text === undefined) text = await readFileText(e.handle, e.name); } catch { setNotice(tr('folder.readErr', {name: e.name})); return; }
    const r = onOpenCircuit(text, e.name, e.path);
    if (r?.ok) { current = e.path; notice = tr('folder.opened', {name: e.name}); } else notice = tr('folder.openFailed', {name: e.name, message: r?.message ?? ''});
    render();
  }
  function insert(e, s) {
    const r = onInsert(s, e.path);
    notice = r?.ok ? tr('folder.inserted', {name: s.name, instance: r.instance}) : tr('folder.insertFailed', {name: s.name, message: r?.message ?? ''});
    render();
  }
  async function adopt(h, key) {
    if (dirHandle !== h) { expanded.clear(); openFiles.clear(); current = ''; }
    dirHandle = h; errName = h.name;
    await refreshList();
    if (errKey) { if (key === 'reopened') forget('folder.gone', h.name); return false; }
    savedDir = h;
    const fs = folderDb();
    if (fs) fs.save(h).catch(() => { fs.clear().catch(() => {}); });
    render();
    return true;
  }
  function forget(key, name) {
    dirHandle = null; revision++; listing = false; expanded.clear(); openFiles.clear(); entries = []; libs = new Map(); subs = new Map(); files = {}; duplicates = []; skipped = []; savedDir = null; current = '';
    errKey = key; errName = name;
    folderDb()?.clear().catch(() => {});
    render(); onFilesChange(getFiles());
  }
  async function pickFolder() {
    if (!canPick) return;
    try { await adopt(await picker({mode: 'readwrite'}), 'opened'); setTab('folder'); onFilesChange(getFiles()); }
    catch (e) { if (e?.name === 'AbortError') return; errKey = 'folder.pickErr'; render(); }
  }
  async function reopenFolder() {
    const h = savedDir;
    if (!h) { pickFolder(); return; }
    let state = 'denied';
    try { state = await h.requestPermission({mode: 'readwrite'}); } catch { /* no permission */ }
    if (state === 'denied') { forget('folder.denied', h.name); return; }
    if (state !== 'granted') return;
    await adopt(h, 'reopened'); onFilesChange(getFiles());
  }
  async function restore() {
    const fs = canPick ? folderDb() : null;
    if (!fs) return;
    let h;
    try { h = await fs.load(); } catch { return; }
    if (!h) return;
    if (!isDirHandle(h)) { fs.clear().catch(() => {}); return; }
    savedDir = h;
    let state = 'prompt';
    try { state = await h.queryPermission({mode: 'readwrite'}); } catch { /* treated as no permission */ }
    if (restoreAction(state) === 'open') { await adopt(h, 'reopened'); onFilesChange(getFiles()); } else render();
  }
  /* ---- save: the netlist text (with the layout comments, as the Save button of the toolbar) into the open folder ---- */
  async function saveTo(path) {
    const saved = getSaveText();
    if (!saved) { notice = tr('folder.saveNothing'); render(); return; }
    try { await writeDirectoryFile(dirHandle, path, saved.text); } catch { notice = tr('folder.saveFailed', {name: path}); render(); return; }
    current = path;
    await refreshList();   // the new file joins the list and the library map
    notice = tr('folder.saved', {name: path}); render();
  }
  /** Save: over the circuit file opened from the folder, else as a new file; Save as: always asks for the name (a path may name a subfolder). */
  function save(asNew) {
    if (!dirHandle) return;
    if (!asNew && current) { saveTo(current); return; }
    const suggest = (getSaveText()?.stem ?? 'circuit') + '.cir', raw = globalThis.prompt?.(tr('folder.saveAsPrompt'), current || suggest);
    if (raw === null || raw === undefined) return;
    let path = raw.trim().replace(/\\/g, '/');
    if (path && !/\.[A-Za-z0-9]+$/.test(path.split('/').pop())) path += '.cir';
    const segs = path.split('/');
    if (!path || !segs.every(validLeaf) || !isNetlistFile(path)) { notice = tr('folder.invalidName', {name: raw.trim()}); render(); return; }
    if (path in files && !globalThis.confirm?.(tr('folder.overwrite', {name: path}))) return;
    saveTo(path);
  }
  bindRowMenu(els.tree, {rowSelector: '.ce-frow[data-entry]', getItems: (r) => { const e = entries.find((x) => x.path === r.dataset.entry); return e ? folderEntryMenu(e, opsCtx()) : []; }});
  els.save.addEventListener('click', () => save(false));
  els.saveAs.addEventListener('click', () => save(true));
  els.pick.addEventListener('click', () => (savedDir && !dirHandle ? reopenFolder() : pickFolder()));
  els.other.addEventListener('click', pickFolder);
  els.refresh.addEventListener('click', () => { if (dirHandle) refreshList(); });
  window.addEventListener('focus', () => { if (dirHandle && tab === 'folder' && shouldRefresh({hasDir: true, busy: listing, now: Date.now(), last})) refreshList(); });

  const getFiles = () => (dirHandle ? files : null);
  setTab(tab, false);
  render();
  const ready = restore();
  return {
    ready, getFiles, setTab, pick: () => (savedDir && !dirHandle ? reopenFolder() : pickFolder()), tab: () => tab, onTab: (fn) => { listeners.push(fn); }, refreshLabels() { els.title.textContent = tr(els.title.dataset.m); render(); },
    /** Test and tooling hook: adopt a directory handle without the picker. */
    adopt: (h) => adopt(h, 'opened').then((ok) => { onFilesChange(getFiles()); return ok; }), refresh: refreshList,
    subcircuits: () => [...subs].flatMap(([path, list]) => list.map((s) => ({...s, path}))), models: () => [...libs].flatMap(([path, t]) => scanModels(t).map((name) => ({name, path}))),
    modelDefinitions: () => [...libs].flatMap(([path, t]) => scanModelDefinitions(t).map((model) => ({...model, path}))),
    eligibleModels: (kind) => eligibleFolderModels(getFiles(), kind),
  };
}
