import { isLectureSimulation, LECTURE_FILE_EXTENSIONS, lectureCodeOfText, lectureFileBytes, lectureFileKind, lectureTableOfText, refreshLectureContent } from '../../assets/js/lecture/files.js';
import { nextLectureId } from '../../assets/js/lecture/editor-state.js';
import { isLecturePlaceholder } from '../../assets/js/lecture/layouts.js';
import { LECTURE_IMAGE_FRAME } from '../../assets/js/lecture/placement.js';
import { imageMime } from '../../assets/js/project-directory.js?v=1.1.183';
import { createFolderStore } from '../../assets/js/project-directory-store.js?v=1.1.183';
import { createFolderPanel } from '../../assets/js/ui/folder-panel.js?v=1.1.183';
import { folderActionText } from '../../assets/js/ui/folder-actions.js?v=1.1.183';
import { openContextMenu } from '../../assets/js/ui/context-menu.js?v=1.1.183';
import { sha256Bytes } from '../../assets/js/virtual-files.js';
import { readLectureImage } from './image-file.js';
import { makeElement } from './canvas.js';

const get = id => document.getElementById(id);
const TYPE = 'application/x-eevl-file';
/** Files that a Spice circuit reads by name. */
const LIBRARY = /\.(?:lib|inc|mod|sub|subckt|lb|asy)$/i;
const LARGEST = { width: 480, height: 300 };
const PREFIX = { img: 'imagem', table: 'tabela', pre: 'codigo' };
const stem = name => name.replace(/\.[^.]*$/, '');

/**
 * The Files tab of the left column: the folder panel that FastSim has, whose files go to the slide as a copy or linked.
 * `state()`: { lesson, slideId, version }. `edit` is the operation of the editor, and each insertion or update is one step of it.
 */
export function createFilesPanel({ label, language, state, say, edit, endGroup, canvas, freeArea, onAdded, busy }) {
  const [workspace, blocks] = [get('workspace'), get('blocks')];
  const fill = (key, params = {}) => Object.entries(params).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), label(key));
  const canLink = !!globalThis.crypto?.subtle;
  let held = null;
  let checking = false;
  let again = false;
  // What was already read of each file: { version, stamp, hash }. The same content is not brought back after an undo.
  let known = new Map();
  let version = null;

  function fail(name, error) {
    const reason = error?.code?.startsWith?.('file-') ? label(error.code) : error?.message ?? '';
    say('file-error', { message: reason }, { name });
  }

  /** The files that a Spice circuit of the folder may read by name, { path: text }: a change in one of them changes its drawing. */
  async function libraries(source) {
    if (source.from !== 'disk' || lectureFileKind(source.name) !== 'spice') return {};
    return Object.fromEntries((await folder.readFiles(name => LIBRARY.test(name))).map(({ path, text }) => [path, text]));
  }
  const hashOf = async (file, files) => sha256Bytes(lectureFileBytes(await file.arrayBuffer(), files));

  /*
   * The name of a folder does not tell which folder it is. The one of the links is kept in this browser, one for each name, and
   * another one of the same name only changes the slides after the person says so.
   */
  const stores = new Map();
  const storeOf = name => {
    if (!stores.has(name)) stores.set(name, createFolderStore(globalThis.indexedDB, `${database}-linked-${name}`));
    return stores.get(name);
  };
  async function isLinkedFolder(dir) {
    try { return await (await storeOf(dir.name).load())?.isSameEntry(dir) === true; } catch { return false; }
  }
  async function keepFolder(dir) {
    // Without a place to keep it, the next update asks again.
    try { await storeOf(dir.name).save(dir); } catch { /* not kept */ }
  }

  /** Content of a file for the slide: { content, size, removed }. */
  async function read(source, file, files) {
    const kind = lectureFileKind(source.name);
    if (!kind) throw Object.assign(new Error(), { code: 'file-unknown' });
    if (kind === 'table') return { content: lectureTableOfText(await file.text()) };
    if (kind === 'code') return { content: lectureCodeOfText(await file.text()) };
    let picture = file;
    if (kind !== 'image') {
      const { circuitImage } = await import('../../assets/js/editor/view/circuit-image.js');
      let text;
      if (/\.asc$/i.test(source.name)) {
        const { decodeAscBytes } = await import('../../assets/js/editor/domains/ltspice-asc.js?v=1.1.183');
        text = decodeAscBytes(await file.arrayBuffer());
      } else text = await file.text();
      let svg;
      try { svg = await circuitImage(text, { name: source.name, kind, lang: language(), files }); }
      catch (error) { throw error.code === 'empty' ? Object.assign(new Error(), { code: 'file-empty' }) : error; }
      picture = new File([svg], `${stem(source.name)}.svg`, { type: 'image/svg+xml' });
    }
    const { src, removed } = await readLectureImage(new File([picture], picture.name, { type: imageMime(picture.name) }));
    const image = new Image();
    image.src = src;
    await image.decode();
    return { content: { tag: 'img', attrs: { src, alt: kind === 'image' ? '' : stem(source.name) }, children: [] }, removed: kind === 'image' ? removed : 0,
      size: { width: image.naturalWidth || LARGEST.width, height: image.naturalHeight || LARGEST.height } };
  }

  const linkOf = async (source, file, files) => ({
    from: source.from === 'session' ? 'fast-sim' : 'folder', path: source.from === 'session' ? source.path : `${source.root}/${source.path}`, hash: await hashOf(file, files),
  });

  /**
   * Puts files on the current slide in one step. `at`: { x, y } on the screen, where they were dropped, or null for the free area of the
   * layout or the middle of the slide.
   */
  async function insert(sources, { linked = false, at = null } = {}) {
    const { slideId, version: opened } = state();
    const place = at ? spot(at) : middle(slideId);
    const items = [];
    for (const source of sources) {
      try {
        if (linked && !canLink) throw Object.assign(new Error(), { code: 'file-insecure' });
        const file = await source.read();
        const files = await libraries(source);
        items.push({ ...await read(source, file, files), ...(linked ? { file: await linkOf(source, file, files) } : {}) });
      } catch (error) { fail(source.name, error); }
    }
    const { lesson, version: now } = state();
    const slide = lesson.slides.find(({ id }) => id === slideId);
    if (!items.length || now !== opened || !slide) return;
    endGroup();
    const problem = items.length < sources.length ? get('status').textContent : '';
    const group = `file:${Date.now()}`;
    const added = [];
    const placed = [];
    let { area } = place;
    if (!edit(draft => {
      const { objects } = draft.slides.find(({ id }) => id === slideId);
      items.forEach(({ content, file, size }, index) => {
        const target = area && objects.find(object => object.id === area && isLecturePlaceholder(object));
        area = null;
        if (target) {
          target.content = content;
          if (file) target.file = file;
          added.push(target.id);
          return;
        }
        const id = nextLectureId(draft, PREFIX[content.tag]);
        const object = { id, content, ...(file ? { file } : {}) };
        const scale = size ? Math.min(1, LARGEST.width / size.width, LARGEST.height / size.height) : 1;
        const box = size ? { width: Math.round(size.width * scale) + LECTURE_IMAGE_FRAME.width, height: Math.round(size.height * scale) + LECTURE_IMAGE_FRAME.height } : { width: LARGEST.width, height: 120 };
        object.layout = { x: Math.round(place.x - box.width / 2) + index * 24, y: Math.round(place.y - box.height / 2) + index * 24, ...box, layer: Math.max(0, ...objects.map(({ layout }) => layout?.layer ?? 0)) };
        if (!size) placed.push(id);
        objects.push(object);
        added.push(id);
      });
    }, { group })) return;
    // A text has the height of its lines, known only after it is drawn. It is still the same step.
    if (placed.length && state().slideId === slideId) edit(draft => {
      for (const object of draft.slides.find(({ id }) => id === slideId).objects) if (placed.includes(object.id)) {
        const height = Math.ceil(canvas.naturalHeight(object.id, object.layout.width));
        object.layout.y = Math.round(place.y - height / 2);
        object.layout.height = height;
      }
    }, { group });
    endGroup();
    if (state().slideId === slideId) onAdded(added.at(-1));
    if (problem) { get('status').textContent = problem; get('status').dataset.error = 'true'; } else if (items.some(({ removed }) => removed)) say('svg-cleaned');
    for (const source of linked ? sources : []) if (source.dir) await keepFolder(source.dir);
  }

  /** Place of a point of the screen in the coordinates of the objects, and the empty area that is there. */
  function spot({ x, y }) {
    const box = blocks.getBoundingClientRect();
    const scale = box.width / blocks.offsetWidth;
    return { x: (x - box.x) / scale, y: (y - box.y) / scale, area: document.elementFromPoint(x, y)?.closest('[data-object][data-placeholder]')?.dataset.object ?? null };
  }

  /** Without a point: the free area of the layout, or the middle, a step away from what is already there. */
  function middle(slideId) {
    const { x, y } = canvas.slideArea();
    const step = state().lesson.slides.find(({ id }) => id === slideId).objects.filter(({ layout, content }) => layout && content.tag !== 'aside').length % 8 * 24;
    return { x: x + 480 + step, y: y + 270 + step, area: freeArea(slideId) };
  }

  const choices = (source, at = null) => [
    { id: 'file-copy', label: label('file-copy'), run: () => void insert([source], { at }) },
    { id: 'file-link', label: label('file-link'), disabled: !canLink, run: () => void insert([source], { linked: true, at }) },
  ];

  const database = `eevl-lecture:${new URL('../../', import.meta.url).pathname}`;
  const folder = createFolderPanel({
    host: get('rail-files').appendChild(makeElement('div')), tr: fill, extensions: LECTURE_FILE_EXTENSIONS, getLang: language,
    dbName: database, sessionDb: 'eevl-fast-sim-files',
    onChoose(source, button) {
      const box = button.getBoundingClientRect();
      // An image can be seen first; in the context menu of a file the panel already offers that.
      const look = lectureFileKind(source.name) === 'image' ? [{ id: 'file-preview', label: folderActionText(language(), 'preview'), run: () => void folder.preview(source) }] : [];
      openContextMenu({ x: box.x + 12, y: box.bottom, items: [...choices(source), ...look], label: source.name });
    },
    dragType: TYPE, onDrag(source) { held = source; }, entryItems: source => choices(source), onRefresh: () => void follow(),
  });

  // ---------- drop on the slide ----------
  const carries = event => held && event.dataTransfer.types.includes(TYPE) ? 'file' : event.dataTransfer.types.includes('Files') ? 'computer' : null;
  const mark = on => { if (on) workspace.dataset.fileOver = ''; else delete workspace.dataset.fileOver; };
  document.addEventListener('dragover', event => {
    const kind = carries(event);
    if (!kind) return;
    // Outside the slide a file of the computer would replace the page.
    event.preventDefault();
    const inside = workspace.contains(event.target) && !busy();
    event.dataTransfer.dropEffect = inside ? 'copy' : 'none';
    mark(inside);
  });
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) mark(false); });
  document.addEventListener('dragend', () => mark(false));
  document.addEventListener('drop', event => {
    const kind = carries(event);
    if (!kind) return;
    event.preventDefault();
    mark(false);
    if (!workspace.contains(event.target) || busy()) return;
    const at = { x: event.clientX, y: event.clientY };
    if (kind === 'computer') {
      void insert([...event.dataTransfer.files].map(file => ({ name: file.name, path: file.name, from: 'computer', root: '', read: async () => file })), { at });
      return;
    }
    const source = held;
    // A simulation changes with the lesson being prepared: the person says whether the slide follows it.
    if (isLectureSimulation(source.name)) openContextMenu({ ...at, items: choices(source, at), label: source.name });
    else void insert([source], { at });
  });

  // ---------- linked objects ----------
  const linkedObjects = () => state().lesson.slides.flatMap(slide => slide.objects.filter(({ file }) => file).map(object => ({ slideId: slide.id, object })));
  const keyOf = ({ from, path }) => `${from}:${path}`;
  function locate({ from, path }) {
    if (from === 'fast-sim') return folder.find({ from: 'session', path });
    const [root, ...rest] = path.split('/');
    return folder.find({ from: 'disk', path: rest.join('/'), root });
  }

  /** Brings what changed in the linked files, all in one step. With `only`, one object, even when its file was already seen. */
  async function follow(only = null) {
    if (version !== state().version) { version = state().version; known = new Map(); }
    const wanted = linkedObjects().filter(({ object }) => !only || object.id === only);
    if (!wanted.length) return;
    if (checking) { again = true; return; }
    checking = true;
    try {
      const opened = version;
      const fresh = new Map();
      let missing = null;
      let failed = null;
      for (const [key, { object: { file: link } }] of new Map(wanted.map(item => [keyOf(item.object.file), item]))) {
        const source = await locate(link);
        if (!source) { missing = link; continue; }
        try {
          const file = await source.read();
          const stamp = `${file.lastModified}:${file.size}`;
          const seen = known.get(key);
          // The stamp of a circuit says nothing about the files that it reads.
          if (!only && link.from === 'folder' && lectureFileKind(source.name) !== 'spice' && seen?.stamp === stamp) continue;
          const files = await libraries(source);
          const hash = await hashOf(file, files);
          known.set(key, { stamp, hash });
          if (!only && seen?.hash === hash) continue;
          if (wanted.some(({ object }) => keyOf(object.file) === key && object.file.hash !== hash)) fresh.set(key, { hash, dir: source.dir, content: (await read(source, file, files)).content });
        } catch (error) { failed = () => fail(source.name, error); failed(); if (only) return; }
      }
      if (only && missing) { say(missing.from === 'fast-sim' ? 'file-missing-fast-sim' : 'file-missing', { message: '' }, { name: missing.path.split('/')[0] }); return; }
      if (opened !== state().version) return;
      if (!fresh.size) { if (only) say('file-current'); return; }
      // A text that is open or a window keeps its place: the change comes when it closes.
      if (!only && busy()) { for (const key of fresh.keys()) known.delete(key); setTimeout(() => void follow(), 1500); return; }
      const dirs = new Map([...fresh.values()].filter(({ dir }) => dir).map(({ dir }) => [dir.name, dir]));
      let kept = false;
      for (const [name, dir] of dirs) {
        if (await isLinkedFolder(dir)) continue;
        if (window.confirm(fill('file-other-folder', { name }))) await keepFolder(dir);
        else {
          for (const [key, update] of fresh) if (update.dir === dir) fresh.delete(key);
          kept = true;
        }
      }
      if (opened !== state().version) return;
      if (!fresh.size) { if (kept) say('file-kept'); return; }
      endGroup();
      let count = 0;
      const ids = new Set(wanted.map(({ object }) => object.id));
      if (edit(draft => {
        for (const slide of draft.slides) for (const object of slide.objects) {
          const update = object.file && ids.has(object.id) && fresh.get(keyOf(object.file));
          if (!update || update.hash === object.file.hash) continue;
          object.content = refreshLectureContent(object.content, update.content);
          object.file.hash = update.hash;
          count++;
        }
      })) say('file-updated', null, { n: count });
      failed?.();
    } finally {
      checking = false;
      if (again) { again = false; void follow(); }
    }
  }

  /** Part of the properties of an object that is linked to a file. */
  function properties(panel, { id, file }) {
    if (!file) return;
    panel.append(makeElement('h3', '', label('file-linked')), makeElement('p', 'hint', `${file.from === 'fast-sim' ? `${label('file-fast-sim')}: ` : ''}${file.path}`));
    const actions = makeElement('div', 'theme-actions');
    for (const [key, run] of [
      ['file-update', () => void follow(id)],
      ['file-unlink', () => { endGroup(); edit(draft => { for (const { objects } of draft.slides) delete objects.find(object => object.id === id)?.file; }); }],
    ]) {
      const button = makeElement('button', '', label(key));
      button.type = 'button';
      button.dataset.file = key;
      button.addEventListener('click', run);
      actions.append(button);
    }
    panel.append(actions, makeElement('p', 'hint', label('file-linked-hint')));
  }

  // ---------- tabs ----------
  const TABS = ['slides', 'files'];
  function show(name) {
    for (const tab of TABS) {
      const on = tab === name;
      get(`tab-${tab}`).setAttribute('aria-selected', String(on));
      get(`tab-${tab}`).tabIndex = on ? 0 : -1;
      get(`rail-${tab}`).hidden = !on;
    }
  }
  for (const tab of TABS) {
    get(`tab-${tab}`).addEventListener('click', () => show(tab));
    get(`tab-${tab}`).addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const other = TABS.find(name => name !== tab);
      show(other);
      get(`tab-${other}`).focus();
    });
  }
  show('slides');

  return { properties, translate: folder.refreshLabels, follow: () => void follow(), folder };
}
