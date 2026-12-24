// Shared "Pasta" panel: model/project files of one application in two places, the session kept in the browser (IndexedDB, assets/js/project-sessions.js)
// and an optional folder of the computer (File System Access, Chromium only; the handle is remembered in IndexedDB, assets/js/project-directory-store.js,
// and reopened with one click because requestPermission needs a gesture). The panel knows nothing about the file format: the application passes the
// accepted extensions, receives the text of an opened file (`onOpen`) and supplies the text to save (`getSave`). Nothing leaves the browser.
// DOM is built here (no innerHTML); classes ce-f* come from assets/css/editor-shell.css. Texts come from `tr(key, params)`; keys used:
//   folder.open folder.reopen folder.other folder.refresh folder.save folder.saveAs folder.saveSession folder.hint folder.unsupported folder.pickErr folder.denied folder.gone
//   folder.readErr folder.opened folder.openFailed folder.saved folder.savedSession folder.saveFailed folder.saveNothing folder.invalidName folder.overwrite folder.saveAsPrompt
//   With `onChoose` instead of `onOpen` and `getSave`, the panel only offers the files to another place (a slide, for example): no save buttons, no "open".
//   folder.sessionTitle folder.sessionEmpty folder.diskTitle folder.summary folder.treeLabel folder.deleteSession folder.openTitle
import {listVisibleDirectory, listDirectory, writeDirectoryFile, createImageViewer, validLeaf, isDirHandle, restoreAction, shouldRefresh} from '../project-directory.js?v=1.1.183';
import {createFolderStore} from '../project-directory-store.js?v=1.1.183';
import {createSessionStore} from '../project-sessions.js?v=1.1.136';
import {strokeIcon} from './icons.js?v=1.1.183';
import {folderEntryActionIcons, folderEntryMenu, folderActionText} from './folder-actions.js?v=1.1.183';
import {bindRowMenu} from './context-menu.js?v=1.1.183';

const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const SESSION_PREFIX = 'file:';

/**
 * @param {{host:HTMLElement, tr:Function, extensions:string[], onOpen:(text:string,name:string,source:string)=>{ok:boolean,message?:string}|void,
 *   getSave:(currentName:string|null)=>({text:string,name:string}|null), getLang?:()=>string, dbName:string, picker?:Function, indexedDB?:IDBFactory}} o
 *   onChoose(source, button): what a click on a file does, in place of onOpen; source = {name, path, from: 'disk'|'session', root, dir (the handle of the folder), read: () => Promise<File>}. dragType: the rows can also be
 *   dragged, with this type and onDrag(source | null) telling what is in the hand. entryItems(source): items before the ones of the context menu. onRefresh(): the list was read again.
 *   sessionDb: session files of another application of the site. extensions: lower-case with the dot (['.json', '.evlm']); dbName: unique per application (folder handle and session files live under it).
 */
export function createFolderPanel({host, tr, extensions, onOpen, getSave, getLang = () => 'en', dbName, sessionDb: sessionName = `${dbName}-files`, onChoose = null, dragType = '', onDrag = () => {}, entryItems = () => [], onRefresh = () => {}, picker = globalThis.showDirectoryPicker?.bind(globalThis), indexedDB = globalThis.indexedDB}) {
  const canPick = typeof picker === 'function';
  const accepted = (name) => extensions.some((x) => name.toLowerCase().endsWith(x));
  let dirHandle = null, savedDir = null, entries = [], errKey = '', errName = '', listing = false, last = 0, revision = 0, notice = null, current = null;   // current: {kind:'disk'|'session', path}
  let sessionFiles = [];
  const expanded = new Set();
  let folderDb = null, sessionDb = null;
  const fdb = () => { if (folderDb === null) { try { folderDb = createFolderStore(indexedDB, `${dbName}-folder`); } catch { folderDb = false; } } return folderDb || null; };
  const sdb = () => { if (sessionDb === null) { try { sessionDb = createSessionStore(indexedDB, sessionName); } catch { sessionDb = false; } } return sessionDb || null; };

  /* ---- DOM ---- */
  const bar = mk('div', 'ce-folder-bar fs-folder-bar');
  const btn = (id, icon) => { const b = mk('button', 'ce-btn ce-icon-btn fs-folder-btn'); b.type = 'button'; b.id = id; b.append(strokeIcon(icon, {className: 'ce-icon'})); return b; };
  const bPick = btn('folder-pick', 'folder-plus'), bRefresh = btn('folder-refresh', 'rotate'), bSave = btn('folder-save', 'save'), bSaveAs = btn('folder-saveas', 'duplicate'), bSession = btn('folder-save-session', 'box');
  if (onChoose) bar.append(bPick, bRefresh); else bar.append(bPick, bSave, bSaveAs, bSession, bRefresh);
  const status = mk('p', 'ce-hint ce-folder-status'); status.setAttribute('role', 'status'); status.id = 'folder-status';
  const other = mk('button', 'ce-flink', ''); other.type = 'button'; other.id = 'folder-other';
  const sessHead = mk('h3', 'fs-folder-h'), sessList = mk('ul', 'fs-flist'); sessList.setAttribute('role', 'list'); sessList.id = 'folder-session';
  const diskHead = mk('h3', 'fs-folder-h'), tree = mk('div', 'ce-ftree'); tree.setAttribute('role', 'tree'); tree.id = 'folder-tree';
  host.classList.add('fs-folder');
  host.append(bar, status, other, sessHead, sessList, diskHead, tree);

  const tip = (b, key) => { const t = tr(key); b.title = t; b.setAttribute('aria-label', t); };
  const row = (depth, ...kids) => { const r = mk('div', 'ce-frow'); r.style.paddingLeft = `${6 + depth * 14}px`; r.setAttribute('role', 'treeitem'); r.append(...kids); return r; };
  /** Same rename / duplicate / delete as EEVL Scripts (assets/js/ui/folder-actions.js): icons on hover and the context menu (right click, menu key, long press). */
  const opsCtx = () => ({lang: getLang(), accepted, extension: extensions[0], ...(onChoose ? {preview} : {open: (e) => { if (accepted(e.name)) openDisk(e); }}), say: (text, isError) => { if (isError) { errKey = ''; } notice = text; render(); },
    refresh: () => refreshList(), onRenamed: (e, to) => { const next = e.path.slice(0, e.path.length - e.name.length) + to; for (const x of [...expanded]) if (x === e.path || x.startsWith(e.path + '/')) { expanded.delete(x); expanded.add(next + x.slice(e.path.length)); } if (current?.kind === 'disk' && (current.path === e.path || current.path.startsWith(e.path + '/'))) current = {kind: 'disk', path: next + current.path.slice(e.path.length)}; },
    onDeleted: (e) => { for (const x of [...expanded]) if (x === e.path || x.startsWith(e.path + '/')) expanded.delete(x); if (current?.kind === 'disk' && (current.path === e.path || current.path.startsWith(e.path + '/'))) current = null; }});
  let viewer = null, viewerLang = '';
  async function preview(e) {
    const lang = getLang();
    if (!viewer || viewerLang !== lang) { viewer?.dispose(); viewerLang = lang; viewer = createImageViewer({closeLabel: folderActionText(lang, 'close'), downloadLabel: folderActionText(lang, 'download')}); }
    try { await viewer.open(e); } catch { errKey = 'folder.readErr'; errName = e.name; render(); }
  }
  const withActions = (r, e) => { r.dataset.path = e.path; r.append(folderEntryActionIcons(e, opsCtx())); r.classList.add('eevl-directory-row'); return r; };
  function render() {
    const has = !!dirHandle, reopen = !!savedDir && !has;
    bPick.hidden = !canPick;   // stays available with a folder open: it picks ANOTHER folder (open documents stay in their tabs, detached from the old folder)
    bRefresh.hidden = !has; other.hidden = !reopen;
    tip(bPick, reopen ? 'folder.reopen' : has ? 'folder.other' : 'folder.open'); if (reopen) { bPick.title = tr('folder.reopen', {name: savedDir.name}); bPick.setAttribute('aria-label', bPick.title); }
    if (!onChoose) { tip(bSave, 'folder.save'); tip(bSaveAs, 'folder.saveAs'); tip(bSession, 'folder.saveSession'); }
    tip(bRefresh, 'folder.refresh');
    bSaveAs.hidden = !has && !current;
    other.textContent = tr('folder.other');
    const msg = errKey ? tr(errKey, {name: errName}) : notice ?? (has ? tr('folder.summary', {name: dirHandle.name, n: entries.filter((e) => e.kind === 'file' && accepted(e.name)).length}) : canPick ? tr('folder.hint') : tr('folder.unsupported'));
    status.textContent = msg; status.dataset.state = errKey || (!canPick && !has) ? 'error' : 'ok';
    sessHead.textContent = tr('folder.sessionTitle'); diskHead.textContent = has ? tr('folder.diskTitle', {name: dirHandle.name}) : '';
    diskHead.hidden = tree.hidden = !has;
    sessList.replaceChildren();
    sessHead.hidden = sessList.hidden = !!onChoose && !sessionFiles.length;
    if (!sessionFiles.length && !onChoose) sessList.append(mk('li', 'ce-hint', tr('folder.sessionEmpty')));
    for (const name of sessionFiles) {
      const li = mk('li', 'fs-fitem-row'), b = mk('button', 'ce-fitem'); b.type = 'button'; b.dataset.session = name;
      if (current?.kind === 'session' && current.path === name) b.setAttribute('aria-current', 'true');
      b.title = tr('folder.openTitle', {name}); b.append(mk('span', 'ce-fname', name));
      b.addEventListener('click', () => (onChoose ? onChoose(sessionSource(name), b) : openSession(name)));
      if (onChoose) { offer(b, () => sessionSource(name)); li.append(b); sessList.append(li); continue; }
      const x = mk('button', 'ce-ftoggle fs-fdel'); x.type = 'button'; x.textContent = '×'; x.title = x.ariaLabel = tr('folder.deleteSession', {name});
      x.addEventListener('click', () => removeSession(name));
      li.append(b, x); sessList.append(li);
    }
    tree.replaceChildren();
    if (!has) return;
    tree.setAttribute('aria-label', tr('folder.treeLabel', {name: dirHandle.name}));
    for (const e of entries) {
      if (e.kind === 'directory') {
        const open = expanded.has(e.path), b = mk('button', 'ce-fitem ce-fdir'); b.type = 'button'; b.dataset.path = e.path; b.setAttribute('aria-expanded', String(open));
        b.append(strokeIcon(open ? 'chevron-down' : 'chevron-right', {className: 'ce-ficon'}), mk('span', 'ce-fname', e.name));
        b.addEventListener('click', () => { open ? expanded.delete(e.path) : expanded.add(e.path); refreshList(); });
        tree.append(withActions(row(e.depth, b), e)); continue;
      }
      if (!accepted(e.name)) continue;
      const b = mk('button', 'ce-fitem ce-ffile'); b.type = 'button'; b.dataset.path = e.path; b.title = tr('folder.openTitle', {name: e.name});
      if (current?.kind === 'disk' && current.path === e.path) b.setAttribute('aria-current', 'true');
      b.append(mk('span', 'ce-fname', e.name)); b.addEventListener('click', () => (onChoose ? onChoose(diskSource(e), b) : openDisk(e)));
      if (onChoose) offer(b, () => diskSource(e));
      tree.append(withActions(row(e.depth, b), e));
    }
  }
  /* ---- files offered to another place (onChoose) ---- */
  const diskSource = (e) => ({name: e.name, path: e.path, from: 'disk', root: dirHandle?.name ?? '', dir: dirHandle, read: () => e.handle.getFile()});
  const sessionSource = (path) => ({name: path.split('/').pop(), path, from: 'session', root: '', async read() {
    const text = await sdb().read(SESSION_PREFIX + path);
    if (typeof text !== 'string') throw new Error('File not found');
    return new File([text], path.split('/').pop(), {type: 'text/plain'});
  }});
  function offer(button, source) {
    if (!dragType) return;
    button.draggable = true;
    button.addEventListener('dragstart', (event) => {
      const s = source();
      event.dataTransfer.setData(dragType, s.path); event.dataTransfer.effectAllowed = 'copyLink';
      onDrag(s);
    });
    button.addEventListener('dragend', () => onDrag(null));
  }
  /** The file at a path, or null when it is not there. `root`: only in a folder with this name. */
  async function find({from, path, root = null}) {
    if (from === 'session') return sessionFiles.includes(path) ? sessionSource(path) : null;
    if (!dirHandle || (root !== null && dirHandle.name !== root)) return null;
    const names = path.split('/'), leaf = names.pop();
    try {
      let dir = dirHandle;
      for (const name of names) dir = await dir.getDirectoryHandle(name);
      return diskSource({name: leaf, path, handle: await dir.getFileHandle(leaf)});
    } catch { return null; }
  }
  const setNotice = (t) => { notice = t; render(); };

  /* ---- session files (browser) ---- */
  async function loadSession() {
    const db = sdb(); if (!db) return;
    try { sessionFiles = (await db.list(SESSION_PREFIX)).map((e) => e.key.slice(SESSION_PREFIX.length)).sort((a, b) => a.localeCompare(b, getLang(), {numeric: true, sensitivity: 'base'})); } catch { sessionFiles = []; }
    render(); onRefresh();
  }
  async function openSession(name) {
    let text; try { text = await sdb().read(SESSION_PREFIX + name); } catch { text = undefined; }
    if (typeof text !== 'string') { setNotice(tr('folder.readErr', {name})); return; }
    finishOpen(onOpen(text, name, 'session'), name, {kind: 'session', path: name});
  }
  async function removeSession(name) { try { await sdb().remove(SESSION_PREFIX + name); } catch { /* ignored */ } if (current?.kind === 'session' && current.path === name) current = null; await loadSession(); }
  async function saveSession(name) {
    const s = getSave(name ?? current?.path ?? null); if (!s) { setNotice(tr('folder.saveNothing')); return; }
    const leaf = name ?? s.name;
    try { await sdb().write(SESSION_PREFIX + leaf, s.text); } catch { setNotice(tr('folder.saveFailed', {name: leaf})); return; }
    current = {kind: 'session', path: leaf}; await loadSession(); setNotice(tr('folder.savedSession', {name: leaf}));
  }
  function finishOpen(r, name, cur) {
    if (r?.ok !== false) { current = cur; notice = tr('folder.opened', {name}); } else notice = tr('folder.openFailed', {name, message: r.message ?? ''});
    render();
  }

  /* ---- disk folder ---- */
  async function refreshList() {
    const root = dirHandle, rev = ++revision; if (!root) return;
    errKey = ''; listing = true; last = Date.now();
    try { const list = await listVisibleDirectory(root, new Set(expanded), getLang()); if (rev !== revision || root !== dirHandle) return; entries = list; }
    catch { if (rev !== revision || root !== dirHandle) return; entries = []; errKey = 'folder.readErr'; errName = root.name; }
    listing = false; render(); onRefresh();
  }
  async function openDisk(e) {
    let text; try { text = await (await e.handle.getFile()).text(); } catch { setNotice(tr('folder.readErr', {name: e.name})); return; }
    const r = await onOpen(text, e.name, 'disk', e.path);
    finishOpen(r, e.name, r?.detached ? null : {kind: 'disk', path: e.path});   // detached: what is open is not that file any more, and Save must not write over it
  }
  async function adopt(h, key) {
    if (dirHandle !== h) { expanded.clear(); current = current?.kind === 'disk' ? null : current; }
    dirHandle = h; errName = h.name; notice = null;
    await refreshList();
    if (errKey) { if (key === 'reopened') forget('folder.gone', h.name); return false; }
    savedDir = h; const db = fdb(); if (db) db.save(h).catch(() => { db.clear().catch(() => {}); });
    render(); return true;
  }
  function forget(key, name) { dirHandle = null; revision++; listing = false; expanded.clear(); entries = []; savedDir = null; if (current?.kind === 'disk') current = null; errKey = key; errName = name; fdb()?.clear().catch(() => {}); render(); }
  async function pickFolder() {
    if (!canPick) return;
    try { await adopt(await picker({mode: 'readwrite'}), 'opened'); } catch (e) { if (e?.name === 'AbortError') return; errKey = 'folder.pickErr'; render(); }
  }
  async function reopenFolder() {
    const h = savedDir; if (!h) { pickFolder(); return; }
    let state = 'denied'; try { state = await h.requestPermission({mode: 'readwrite'}); } catch { /* no permission */ }
    if (state === 'denied') { forget('folder.denied', h.name); return; }
    if (state === 'granted') await adopt(h, 'reopened');
  }
  async function restore() {
    const db = canPick ? fdb() : null; if (!db) return;
    let h; try { h = await db.load(); } catch { return; }
    if (!h) return;
    if (!isDirHandle(h)) { db.clear().catch(() => {}); return; }
    savedDir = h;
    let state = 'prompt'; try { state = await h.queryPermission({mode: 'readwrite'}); } catch { /* treated as no permission */ }
    if (restoreAction(state) === 'open') await adopt(h, 'reopened'); else render();
  }
  async function saveDisk(path) {
    const s = getSave(path); if (!s) { setNotice(tr('folder.saveNothing')); return; }
    try { await writeDirectoryFile(dirHandle, path, s.text); } catch { setNotice(tr('folder.saveFailed', {name: path})); return; }
    current = {kind: 'disk', path}; await refreshList(); setNotice(tr('folder.saved', {name: path}));
  }
  /** Save: over the file opened (or saved) last; else a new file in the open folder, else in the session. Save as: asks for the name (a path may name a subfolder). */
  function save(asNew) {
    const s = getSave(current?.path ?? null); if (!s) { setNotice(tr('folder.saveNothing')); return; }
    if (!asNew && current) { current.kind === 'disk' ? saveDisk(current.path) : saveSession(current.path); return; }
    if (!asNew && !dirHandle) { saveSession(); return; }
    const raw = globalThis.prompt?.(tr('folder.saveAsPrompt'), current?.path ?? s.name); if (raw === null || raw === undefined) return;
    let path = raw.trim().replace(/\\/g, '/'); if (path && !/\.[A-Za-z0-9]+$/.test(path.split('/').pop())) path += extensions[0];
    const segs = path.split('/');
    if (!path || !segs.every(validLeaf) || !accepted(path)) { setNotice(tr('folder.invalidName', {name: raw.trim()})); return; }
    if (dirHandle) {
      if (entries.some((e) => e.path === path) && !globalThis.confirm?.(tr('folder.overwrite', {name: path}))) return;
      saveDisk(path);
    } else saveSession(path);
  }
  bSave.addEventListener('click', () => save(false)); bSaveAs.addEventListener('click', () => save(true)); bSession.addEventListener('click', () => saveSession(current?.kind === 'session' ? current.path : undefined));
  bPick.addEventListener('click', () => (savedDir && !dirHandle ? reopenFolder() : pickFolder()));
  other.addEventListener('click', pickFolder); bRefresh.addEventListener('click', () => { if (dirHandle) refreshList(); });
  window.addEventListener('focus', () => { if (onChoose) loadSession(); if (dirHandle && shouldRefresh({hasDir: true, busy: listing, now: Date.now(), last})) refreshList(); });
  bindRowMenu(tree, {rowSelector: '.ce-frow[data-path]', getItems: (r) => { const e = entries.find((x) => x.path === r.dataset.path); return e ? [...(onChoose && e.kind === 'file' ? entryItems(diskSource(e)) : []), ...folderEntryMenu(e, opsCtx())] : []; }});
  if (onChoose) bindRowMenu(sessList, {rowSelector: 'button[data-session]', getItems: (b) => entryItems(sessionSource(b.dataset.session))});
  render();
  const ready = Promise.all([loadSession(), restore()]);
  return {
    ready, refreshLabels: render, refresh: refreshList, reloadSession: loadSession,
    /** Test and tooling hook: adopt a directory handle without the picker. */
    adopt: (h) => adopt(h, 'opened'),
    /** Text of the files of the open folder (all subfolders, depth <= 6, at most 400 files of 256 KB) whose name passes `match(name)`: [{path, text}]; [] without a folder. */
    async readFiles(match = accepted) {
      const root = dirHandle, out = [];
      if (!root) return out;
      async function go(dir, prefix, depth) {
        for (const e of await listDirectory(dir, prefix, getLang())) {
          if (out.length >= 400) return;
          if (e.kind === 'directory') { if (depth < 6) { try { await go(e.handle, e.path, depth + 1); } catch { /* unreadable subfolder */ } } continue; }
          if (!match(e.name)) continue;
          try { const f = await e.handle.getFile(); if (f.size <= 256 * 1024) out.push({path: e.path, text: await f.text()}); } catch { /* unreadable file */ }
        }
      }
      await go(root, '', 0);
      return out;
    },
    /** The text of one file of the open folder by its path, or null; larger than `max` bytes: {error: 'fileTooLarge'}. */
    async readPath(path, max = 2_000_000) {
      const parts = String(path).split('/'); let d = dirHandle; if (!d) return null;
      try { for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p); const f = await (await d.getFileHandle(parts.at(-1))).getFile(); return f.size > max ? {error: 'fileTooLarge'} : await f.text(); } catch { return null; }
    },
    preview: (source) => preview({name: source.name, path: source.path, handle: {getFile: source.read}}), hasFolder: () => !!dirHandle, folderName: () => dirHandle?.name ?? savedDir?.name ?? null, find,
    /** Same as the Pasta button: reopens the remembered folder (one click grants permission) or opens the picker; used by the dock's collapsed rail. */
    pick: () => (savedDir && !dirHandle ? reopenFolder() : pickFolder()),
    current: () => current, sessionNames: () => [...sessionFiles], saveSession, save,
  };
}
