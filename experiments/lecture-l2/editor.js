import { LECTURE_SPACINGS, LECTURE_VERTICAL_PLACES } from '../../assets/js/lecture/font.js';
import { createContextBar } from './context-bar.js';
import { readLectureLink, settleLectureConnections } from '../../assets/js/lecture/connect.js';
import { createFindPanel } from './find-panel.js';
import { LECTURE_CODE_LANGUAGES } from '../../assets/js/lecture/code.js';
import { resolveLanguage, storage, SUPPORTED_LANGUAGES } from '../../assets/js/i18n.js';
import { downloadBlob } from '../../assets/js/util.js?v=1.1.183';
import { guardReload, reloadConfirmed } from '../../assets/js/ui/reload-guard.js?v=1.1.183';
import { createLectureMath, lectureEquations } from '../../assets/js/lecture/math.js';
import { buildLecturePage } from '../../assets/js/lecture/page.js';
import { lectureScormZip } from '../../assets/js/lecture/scorm.js';
import {
  flattenLectureCrop, LECTURE_CROP_ATTRIBUTES, lectureRecropLayout, readLectureCrop,
} from '../../assets/js/lecture/crop.js';
import { isLectureLine, isLectureShape, LECTURE_SHAPE_DEFAULTS } from '../../assets/js/lecture/shape.js';
import { lectureBounds, turnLectureLayout } from '../../assets/js/lecture/placement.js';
import { lectureBackgroundImage, pruneLectureImages, setLectureBackground } from '../../assets/js/lecture/background.js';
import { addLectureCopies, adoptLectureContent, arrangeLectureObjects, addLectureSlides, centerLectureLayout, duplicateLectureSlides, moveLectureSlides } from '../../assets/js/lecture/objects.js';
import {
  editLectureTable, lectureArea, lectureCellPaths, lectureCellsIn, mergeLectureCells, newLectureTable, nextLectureCell, setLectureColumns, setLectureHeading, setLectureRows, splitLectureCells,
} from '../../assets/js/lecture/table.js';
import { declaresLecture, parseLectureHtml } from '../../assets/js/lecture/html.js';
import { openContextMenu } from '../../assets/js/ui/figures/context-menu.js?v=1.1.57';
import { lectureNumbers, resolveLectureNode, resolveLectureSlide } from '../../assets/js/lecture/numbering.js';
import { isReferencesSlide, removeLectureSlide, repairLectureEquations, setLectureNumbering, syncLectureReferences } from '../../assets/js/lecture/numbering-edit.js';
import { alignLectureBoxes, canGroupLecture, groupLectureObjects, LECTURE_DISTRIBUTIONS, lectureGroupOf, lectureUnion, tidyLectureGroups, ungroupLectureObjects } from '../../assets/js/lecture/group.js';
import { lectureWords } from '../../assets/js/lecture/sources.js';
import { lectureGuidesOf } from '../../assets/js/lecture/guides.js';
import { joinLectureNotes, lectureNote, settleLectureReading } from '../../assets/js/lecture/notes.js';
import { isLectureOnSlide, isLectureReadingText } from '../../assets/js/lecture/reading.js';
import { copyLecture, createLectureEditor, lectureNodeAt, nextLectureId } from '../../assets/js/lecture/editor-state.js';
import { validateLecture } from '../../assets/js/lecture/document.js';
import { isLecturePlaceholder, LECTURE_LAYOUTS, lectureLayoutBox } from '../../assets/js/lecture/layouts.js';
import {
  addLectureSlide, applyLectureLayout, emptyLectureArea, lectureAreaLayout, newLecture, placeLectureTitle, removeLectureTitle, setLectureTitle,
} from '../../assets/js/lecture/slide-layout.js';
import { lectureAnswers } from '../../assets/js/lecture/question-answers.js';
import { withLectureScript } from '../../assets/js/lecture/lesson-lock.js';
import { identifyLecture, isLectureQuestion, isLectureSealed, lectureNeedsEngine, pruneLectureLock } from '../../assets/js/lecture/question.js';
import { isLectureTextBox, lectureTextBox } from '../../assets/js/lecture/text.js';
import { lectureBoxType, lectureLineBounds, lectureLoneEquation, linesToMarkdown, markdownToLines, toggleBoxList } from '../../assets/js/lecture/text-box.js';
import { appendLectureReference, appendLectureText, richLinesOf, richReference, setLectureAlign, setRichLines, setLectureFont } from '../../assets/js/lecture/rich-text.js';
import { createLectureCanvas, makeElement, paintTheme, TITLE, setQuestionLanguage } from './canvas.js';
import { createThemePanel } from './theme-panel.js';
import { createTextPanel } from './text-panel.js';
import { createShapePanel } from './shape-panel.js';
import { createCropDialog } from './crop-dialog.js';
import { createInlineEdit } from './inline-edit.js';
import { alignOfKey } from './font-choice.js';
import { listOfKey } from './rich-edit.js';
import { createSymbols, typeInField } from './symbols.js';
import { createToolbar } from './toolbar.js';
import { createNumberingDialog } from './numbering-dialog.js';
import { createReferencePicker } from './reference-picker.js';
import { createAppDialog, loadApps } from './app-dialog.js';
import { createAppSetup } from './app-setup.js';
import { createSimPanel } from './sim-panel.js';
import { createSimSetup } from './sim-setup.js';
import { isLectureSimDrawing, isLectureSimPart, lectureSimulationIdOf, lectureSimulationOf, pruneLectureSimulations } from '../../assets/js/lecture/sim.js';
import { createQuestionDialog } from './question-dialog.js';
import { createScriptVault } from './script-vault.js';
import { createEmbeddedApps } from './embedded-apps.js';
import { lectureScripts, loadLectureEngine } from './script-engine.js';
import { findLectureApp, isLectureApp, isLectureAppInside, LECTURE_APP_SETUP, lectureAppLink } from '../../assets/js/lecture/app.js';
import { lectureAppSize } from '../../assets/js/lecture/embedded-app.js';
import { createFilesPanel } from './files-panel.js';
import { copyAiGuide, lectureAiGuide } from './ai-guide.js';
import { checkLesson, createCheckDialog, needsCorrection } from './lesson-check.js';
import { createImportDialog } from './import-dialog.js';
import { createScormDialog } from './scorm-dialog.js';
import { openContentRuler } from './content-ruler.js';
import { createBackgroundDialog } from './background-dialog.js';
import { createObjectClipboard } from './clipboard.js';
import { paintLectureFormat, pickLectureFormat } from '../../assets/js/lecture/format-paint.js';
import { closeFloating, isFloatingOf } from './floating.js';
import { openShapeGallery, openTableGrid } from './insert-gallery.js';
import { createLayoutGallery, layoutPreview } from './layout-gallery.js';
import { createTablePanel } from './table-panel.js';
import { createMenus } from './menus.js';
import { createNotesPanel } from './notes-panel.js';
import { createRulers } from './rulers.js';
import { readCircuitDrawing, readLectureImage } from './image-file.js';
import { drawLectureDiagrams } from '../../assets/js/lecture/diagram.js';
import { importLectureHtml } from '../../assets/js/lecture/import.js';
import { createPresentation, printLecture } from './presentation.js';
import { createLecturePresenter } from './presenter.js';
import { lectureNoteParts } from './presenter-notes.js';
import { createThumbnails } from './thumbnail.js';
import { bindSlideSort } from './slide-sort.js';
import { createSlideSelection } from './slide-selection.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { bindSplitter } from '../../assets/js/ui/panel-layout.js?v=1.1.138';
import { prepareOfflineMath } from './offline-math.js';
import { messages } from './messages.js';
import { registerPWA } from '../../assets/js/common.js';
import { setupOfflineButton } from '../../assets/js/offline.js';

document.documentElement.dataset.loadingPhase = 'interface';
guardReload();

const get = id => document.getElementById(id);
let language = resolveLanguage(storage.get('eevl-language'), navigator.language);
const label = key => messages[key][SUPPORTED_LANGUAGES.indexOf(language)];
const labelWith = (key, params = {}) => Object.entries(params).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), label(key));
const blank = () => newLecture(language, label('untitled'));
const FIRST_LAYOUT = 'title-content';
const editor = createLectureEditor(blank());
const themes = createThemePanel({
  label, say, edit: (...change) => edit(...change), endGroup: () => editor.endGroup(), refresh: () => render(),
  lesson: () => lesson, slideId: () => slideId,
});
let lesson = editor.model;
let numbers = lectureNumbers(lesson);
let slideId = lesson.slides[0].id;
// Ids of the selection, in the order of the slide, with the title last. `objectId` is the only one, or null when there are none or several.
let objectIds = [];
let objectId = null;
let cellPath = null;
// The other end of several chosen cells. The first one is where they started.
let cellEnd = null;
let lastLayout = FIRST_LAYOUT;
let filename = 'aula.html';
let fileHandle = null;
let busy = false;
let loadVersion = 0;
let watching = false;
// Says where a copied text or object comes from. randomUUID does not exist in a page served without HTTPS.
const newOrigin = () => crypto.getRandomValues(new Uint32Array(4)).join('-');
let origin = newOrigin();
const currentSlide = () => lesson.slides.find(slide => slide.id === slideId);
const changeSlide = (draft, id = slideId) => draft.slides.find(slide => slide.id === id);
/** The title answers as an object of the slide, so the same operations move, resize and turn it. */
const titleOf = slide => slide.title || slide.titleLayout ? {
  id: TITLE, content: { tag: 'h2', attrs: { ...slide.titleAttrs }, children: [slide.title] },
  get layout() { return slide.titleLayout; },
  set layout(layout) { placeLectureTitle(slide, layout, canvas.originY()); },
} : null;
const objectOf = (slide, id) => id === TITLE ? titleOf(slide) : slide.objects.find(object => object.id === id);
/** In a slide without a layout, to place the title moves the origin of the objects: they are placed first, all with the same origin. */
const titleLast = items => items.toSorted((a, b) => (a.id === TITLE) - (b.id === TITLE));
const changeObject = (draft, id = objectId) => objectOf(changeSlide(draft), id);

let rulers = null;
const toolbar = createToolbar({ onLayout: () => { if (!rulers) return; canvas.fit(); showView(); } });
prepareOfflineMath(document);
const math = createLectureMath(document);
const embeddedApps = createEmbeddedApps(math);
const tablePanel = createTablePanel({
  label, say, labeledInput, edit: (...change) => edit(...change), endGroup: () => editor.endGroup(), refresh: () => inspector(), widthsOf: id => canvas.widthsOf(id), heightsOf: id => canvas.heightsOf(id),
  end: () => cellEnd, join: joinCells, split: splitCells,
  change: action => changeTable(action),
  setHeading: on => changeCells((content, [path]) => setLectureHeading(content, path, on)),
});
const textPanel = createTextPanel({ label, cells: tablePanel.cells, math, editSources: () => openSources(), edit: (...change) => edit(...change), endGroup: () => editor.endGroup(), labeledInput, bindLive });
const shapePanel = createShapePanel({ label, edit: (...change) => edit(...change), endGroup: () => editor.endGroup(), labeledInput, bindLive, say });
const cropDialog = createCropDialog({ label });
const appDialog = createAppDialog({ label, say, language: () => language, lessonLanguage: () => lesson.lang });
const appSetup = createAppSetup({ label, lessonLanguage: () => lesson.lang });
const simSetup = createSimSetup({ label, lessonLanguage: () => lesson.lang });
const vault = createScriptVault({
  label, lesson: () => lesson, name: () => filename.replace(/\.[^.]*$/, ''),
  change(operation, done) { editor.endGroup(); if (edit(operation)) say(done); },
  warn(names) { say('lock-copies', true, { names }); },
});
const questionDialog = createQuestionDialog({
  vault, label, math, scripts: lectureScripts, language: () => language, lessonLanguage: () => lesson.lang, readImage: readLectureImage,
  paint: host => paintTheme(host, themes.resolve(currentSlide())),
  // The question alone, in the place of all the objects of this slide: the links to the rest of the lesson are still found.
  check(content) {
    const draft = copyLecture(lesson);
    const { objects } = changeSlide(draft);
    const changing = objects.find(({ id }) => id === objectId && isLectureQuestion(objects.find(object => object.id === id).content));
    if (changing) changing.content = content;
    else objects.push({ id: nextLectureId(draft, 'questao'), content });
    pruneLectureLock(draft);
    // The last thing that is checked is whether its script is hidden as the others, and it will be: see vault.protect.
    try { validateLecture(draft); return null; } catch (error) { return error.code === 'invalid-lock' ? null : error; }
  },
});
const importDialog = createImportDialog({ label });
const scormDialog = createScormDialog({ label });
const backgroundDialog = createBackgroundDialog({ label });
const thumbnails = createThumbnails({ label, math });
const gallery = createLayoutGallery({ label });
// What is shown around the slide is of this browser. A narrow screen starts without the rulers.
const view = {
  guides: storage.get('eevl-lecture-guides') !== 'off',
  rulerChoice: storage.get('eevl-lecture-rulers'),
  get rulers() { return this.rulerChoice ? this.rulerChoice === 'on' : !toolbar.compact; },
};
const canvas = createLectureCanvas({
  workspace: get('workspace'), frame: get('sheet-frame'), sheet: get('sheet'),
  blocks: get('blocks'), title: get('current-title'), label, math,
  guides: () => view.guides ? lectureGuidesOf(lesson) : { x: [], y: [] },
  onView: () => rulers?.update(),
  onScale(scale, fitting) {
    const button = get('zoom-fit');
    button.textContent = `${Math.round(scale * 100)}%`;
    button.setAttribute('aria-pressed', String(fitting));
    // What follows the slide on the screen is placed again; at the start there is nothing yet.
    queueMicrotask(() => { rulers?.update(); inlineEdit?.place(); });
  },
  onSelect(ids, cell, end = null) {
    // A click beside the objects keeps the theme open.
    if (ids.length) themes.show(false);
    editor.endGroup();
    selectObject(ids, cell, end);
    // On a narrow screen the properties would cover the objects that are still to be chosen.
    if (ids.length && !inlineEdit.open && !canvas.picking) revealProperties();
  },
  onEdit: editText,
  onOffer(id, kind) {
    selectObject(id);
    insertions[kind]();
  },
  onAdjust(id, name, value) {
    editor.endGroup();
    edit(draft => { changeObject(draft, id).content.attrs[`data-${name}`] = value; });
    canvas.focus(id, name);
  },
  onColumns(id, sizes) {
    editor.endGroup();
    edit(draft => setLectureColumns(changeObject(draft, id).content, sizes));
  },
  onRows(id, heights) {
    editor.endGroup();
    edit(draft => setLectureRows(changeObject(draft, id).content, heights));
  },
  onLayout(items, id, focus) {
    edit(draft => {
      for (const { id: at, layout, direction, rows, links = {} } of titleLast(items)) {
        const object = changeObject(draft, at);
        for (const [name, value] of Object.entries(links)) {
          if (value === null) { delete object.content.attrs[name]; continue; }
          object.content.attrs[name] = value;
          // What an arrow holds on to needs a place of its own: it keeps the one that it has on the screen.
          const target = changeObject(draft, readLectureLink(value).id);
          target.layout ??= canvas.layoutOf(target.id);
        }
        if (rows) setLectureRows(object.content, rows);
        object.layout = layout;
        if (direction === 'right') delete object.content.attrs['data-direction'];
        else if (direction) object.content.attrs['data-direction'] = direction;
      }
    });
    if (focus) canvas.focus(id, focus);
  },
});

rulers = createRulers({
  stage: get('stage-area'), workspace: get('workspace'), sheet: get('sheet'), rulers: { x: get('ruler-x'), y: get('ruler-y') }, label,
  guides: () => lectureGuidesOf(lesson), edit: operation => { editor.endGroup(); return edit(operation); }, bounds: canvas.selectedBounds,
  onReveal: () => toggleView('guides', true),
});
var finder = createFindPanel({
  host: get('stage-area'), model: () => editor.model, label, edit: operation => edit(operation), changed: () => canvas.focus(objectIds[0]),
  show({ slide, object, field }) {
    if (slide !== slideId) goToSlide(slide);
    const found = object && currentSlide().objects.find(({ id }) => id === object);
    if (found && found.content.tag !== 'aside') selectObject(object);
    else if (field === 'title') selectObject([]);
  },
});
const symbols = createSymbols({ label, language: () => SUPPORTED_LANGUAGES.indexOf(language), insert: insertSymbol });
symbols.bind(get('add-symbols'));
const references = {
  read(id) { const target = numbers.targets.get(id); return { text: target?.text ?? '??', missing: !target }; },
  number: id => numbers.targets.get(id)?.text ?? '',
  open: current => openReferences(current),
  newId: () => nextLectureId(lesson, 'eq'),
  pack(lines) {
    const text = linesToMarkdown(lines);
    return text === null ? null : JSON.stringify({ origin, text });
  },
  /** Lines pasted from here or from another tab. The equations take ids that are free in this lesson. */
  unpack(source) {
    let data;
    try { data = JSON.parse(source); } catch { return null; }
    if (typeof data?.text !== 'string') return null;
    const box = lectureTextBox([]);
    setRichLines(box, markdownToLines(data.text.replaceAll('\0', '')));
    const known = new Set(lesson.slides.flatMap(slide => [slide.id, ...slide.objects.map(({ id }) => id)]));
    return richLinesOf(adoptLectureContent(lesson, box, id => known.has(id) ? id : null, { foreign: data.origin !== origin }));
  },
};
const notes = createNotesPanel({
  math, references, bindSymbols: symbols.bind,
  travel(name) { editor[name](); render(); numbering.refresh(); },
  stage: get('stage-area'), edit: (...change) => edit(...change), endGroup: () => editor.endGroup(), bindMarks: textPanel.bindMarks, slide: currentSlide, lesson: () => lesson, revision: () => editor.revision, label, language: () => language, say, onShow: () => showView(),
});

const SIDE_TEXTS = ['notes', 'reading', 'narration'];
/** Shows or hides the rulers, the guides or a text below the slide. */
function toggleView(name, visible = SIDE_TEXTS.includes(name) ? notes.visible !== name : !view[name]) {
  if (SIDE_TEXTS.includes(name)) { notes.show(visible); if (visible) notes.focus(name); }
  else {
    storage.set(`eevl-lecture-${name}`, visible ? 'on' : 'off');
    if (name === 'guides') view.guides = visible;
    else view.rulerChoice = visible ? 'on' : 'off';
  }
  showView();
}
function showView() {
  rulers.show({ rulers: view.rulers, guides: view.guides });
  for (const [name, on] of [['rulers', view.rulers], ['guides', view.guides], ...SIDE_TEXTS.map(name => [name, notes.visible === name])]) get(`show-${name}`).setAttribute('aria-pressed', String(on));
  get('clear-guides').disabled = !rulers.any;
}
for (const name of ['rulers', 'guides', ...SIDE_TEXTS]) get(`show-${name}`).addEventListener('click', () => toggleView(name));
for (const axis of ['x', 'y']) get(`add-guide-${axis}`).addEventListener('click', () => rulers.add(axis));
get('clear-guides').addEventListener('click', () => rulers.clear());
showView();

const inlineEdit = createInlineEdit({
  references,
  bindSymbols: symbols.bind,
  sheet: get('sheet'), label, math, edit: (...change) => edit(...change), endGroup: () => editor.endGroup(),
  find: (draft, id) => id === undefined ? changeSlide(draft) : changeObject(draft, id),
  onClose(id, refocus, next) {
    queueMicrotask(() => showTextTools());
    // What was pressed in the properties stays there to receive the click. The fields are already up to date.
    if (!next?.closest?.('#object-properties')) inspector();
    if (refocus) canvas.focus(id ?? TITLE);
  },
  onState: showLists,
  // Tab goes through the cells, and after the last one there is a new row.
  onTab(id, cell, step) {
    const { content } = currentSlide().objects.find(object => object.id === id);
    let next = nextLectureCell(content, cell, step);
    if (!next && step > 0) {
      selectObject(id, [cell[0], cell[1], 0]);
      changeTable('row-below');
      next = cellPath;
    }
    selectObject(id, next ?? cell);
    editText(id, next ?? cell);
  },
  onAlign: align => changeStyle(content => setLectureAlign(content, align), TITLE),
});

function setSelection(ids) {
  const slide = currentSlide();
  objectIds = [...slide.objects.map(({ id }) => id), TITLE].filter(id => ids.includes(id) && objectOf(slide, id));
  objectId = objectIds.length === 1 ? objectIds[0] : null;
}

/** Selects an object, or a list of them. */
function selectObject(ids, cell = null, end = null) {
  setSelection([ids].flat());
  cellPath = objectId ? cell : null;
  cellEnd = objectId ? end : null;
  canvas.select(objectIds, cellPath, cellEnd);
  inspector();
  showLists();
}

/** Changes the font or the alignment of the selected object, cell or title. */
function changeStyle(change, id = objectId) {
  const [path, end] = [cellPath, cellEnd];
  editor.endGroup();
  return edit(draft => {
    if (id !== TITLE) {
      const { content } = changeObject(draft, id);
      for (const target of path && end ? lectureCellsIn(content, path, 'cell', end) : [lectureNodeAt(content, path ?? [])]) change(target);
      return;
    }
    const slide = changeSlide(draft);
    const { content } = titleOf(slide);
    change(content);
    if (Object.keys(content.attrs).length) slide.titleAttrs = content.attrs;
    else delete slide.titleAttrs;
  });
}
// Format painter: the looks of one object, given to others by a click or by the keys.
let copied = null;
let painting = false;
/** The looks of the selected object, or cell; null when it has none to give. */
function selectedFormat() {
  if (objectIds.length !== 1) return null;
  const content = objectId === TITLE ? currentObject().content : lectureNodeAt(currentObject().content, cellPath ?? []);
  return pickLectureFormat(content);
}
function setPainting(value) {
  painting = value;
  get('sheet').toggleAttribute('data-painting', value);
  showContextBar();
}
function copyFormat() {
  const format = selectedFormat();
  if (!format) return false;
  copied = format;
  say('format-copied');
  return true;
}
function pasteFormat() {
  if (!copied || !objectIds.length) return;
  const paint = content => paintLectureFormat(content, copied);
  if (objectIds.length === 1) { changeStyle(paint); return; }
  const ids = objectIds;
  editor.endGroup();
  edit(draft => {
    for (const id of ids) {
      if (id !== TITLE) { paint(changeObject(draft, id).content); continue; }
      const slide = changeSlide(draft);
      const { content } = titleOf(slide);
      paint(content);
      if (Object.keys(content.attrs).length) slide.titleAttrs = content.attrs;
      else delete slide.titleAttrs;
    }
  });
}
// With the painter in hand, a press on an object paints it, and does not drag or open it.
document.addEventListener('pointerdown', event => {
  if (!painting || event.button !== 0 || !event.target.closest?.('#sheet')) return;
  event.preventDefault();
  event.stopPropagation();
  const id = event.target.closest('[data-object]')?.dataset.object;
  setPainting(false);
  if (!id) return;
  selectObject(canvas.unitOf(id));
  pasteFormat();
}, true);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && painting) { event.preventDefault(); event.stopPropagation(); setPainting(false); return; }
  // As in Google Slides. Not while a text is written, where these keys can type a sign.
  if (!event.altKey || (!event.ctrlKey && !event.metaKey) || event.shiftKey || !['KeyC', 'KeyV'].includes(event.code)) return;
  if (event.target.closest('input, textarea, select, [contenteditable="true"], dialog') || !objectIds.length) return;
  event.preventDefault();
  if (event.code === 'KeyC') copyFormat();
  else pasteFormat();
}, true);

/** How the selected object comes in the presentation, or null when it has no choice: a title, an empty area, several objects. */
function appearState() {
  if (objectIds.length !== 1 || objectId === TITLE) return null;
  const object = currentObject();
  if (!object || isLecturePlaceholder(object) || !isLectureOnSlide(object)) return null;
  const { content } = object;
  const lines = content.tag === 'div' && content.attrs['data-role'] === 'text'
    ? content.children.reduce((sum, child) => sum + (['ul', 'ol'].includes(child.tag) ? child.children.length : 1), 0) : 0;
  // One item at a time is offered when there is more than one.
  return { value: object.appear ?? 'none', items: lines > 1 || object.appear === 'items' };
}
function setAppear(value) {
  const id = objectId;
  editor.endGroup();
  edit(draft => {
    const object = changeObject(draft, id);
    if (value === 'none') delete object.appear;
    else object.appear = value;
  });
}

/** Side of a text without an alignment of its own. */
let contextBarView;
const naturalSide = ({ id, area, content }) => isLectureShape(content) || area === 'subtitle' || (id === TITLE && currentSlide().layout === 'cover') ? 'center' : 'left';

/** Type of the lines that a list button would change: null for a mixture, undefined when there is no text box. */
function listType() {
  if (inlineEdit.open) return inlineEdit.listType;
  const object = currentObject();
  return object && isLectureTextBox(object.content) && !isLecturePlaceholder(object) ? lectureBoxType(object.content) : undefined;
}
function showLists() {
  const type = listType();
  for (const [id, name] of [['add-list', 'ul'], ['add-numbered', 'ol']]) get(id).setAttribute('aria-pressed', String(type === name));
  showTextTools();
}

// Fields beside the slide that take what the bar writes. The names, numbers and addresses of the properties do not.
const SYMBOL_FIELDS = '.inspector textarea, #notes-rich, #notes-field:not([readonly]), #slide-title, #lesson-title, .inspector input[data-field="alt"]';
/**
 * The toolbar offers only what acts where the cursor is: everything in a text box, without the lists in another text of the slide,
 * and symbols (with references, where they can be read) in a field.
 */
function showTextTools(focused = document.activeElement) {
  const field = focused?.matches?.(SYMBOL_FIELDS) ? focused : null;
  const writing = inlineEdit.listType !== undefined ? 'box' : inlineEdit.rich ? 'text' : inlineEdit.open || field ? 'field' : null;
  const bar = get('toolbar');
  if (writing) bar.dataset.writing = writing;
  else delete bar.dataset.writing;
  bar.toggleAttribute('data-citing', inlineEdit.rich || ['box', 'inline'].includes(field?.dataset.kind));
}
// The toolbar and what opens from it use the field that had the cursor.
document.addEventListener('focusin', event => {
  if (!event.target.closest?.('#toolbar, [role="menu"], [role="dialog"], .floating, dialog')) showTextTools(event.target);
});
// A press on the slide can leave the field without the focus going anywhere.
document.addEventListener('pointerdown', event => {
  if (!event.target.closest?.('#toolbar, [role="menu"], [role="dialog"], .floating, dialog')) setTimeout(() => showTextTools());
});

/** The keys of an object apply with the focus on the slide, and not in a field, a panel or a window. */
function onStage() {
  const { activeElement } = document;
  return !inlineEdit.open && !document.querySelector('dialog[open]')
    && (!activeElement || activeElement === document.body || get('workspace').contains(activeElement));
}

const currentObject = () => objectOf(currentSlide(), objectId) ?? null;

function showProperties() {
  themes.show(false);
  toolbar.showPanel('inspector', true);
  get('object-properties').querySelector('textarea, input')?.focus();
}

function editText(id, cell) {
  if (id !== TITLE && currentSlide().objects.find(item => item.id === id)?.generated) { openSources(); return; }
  if (id === TITLE) { inlineEdit.title(currentSlide().title, !!currentSlide().layout); return; }
  const object = currentSlide().objects.find(item => item.id === id);
  if (object && isLectureApp(object.content)) { setupApp(object); return; }
  if (object && isLectureQuestion(object.content)) { changeQuestion(object); return; }
  // A part of a simulation has its choices in the properties.
  if (object && isLectureSimPart(object.content)) { showProperties(); return; }
  // Several texts, or an image: continue in the properties.
  if (object?.content.tag === 'table' && !cell) {
    [cell] = lectureCellPaths(object.content);
    if (cell) selectObject(id, cell);
  }
  if (object && !inlineEdit.object(object, cell)) showProperties();
}

const presentation = createPresentation({
  label,
  onClose(index, reading) {
    slideId = lesson.slides[index]?.id ?? slideId;
    clearSelection();
    render();
    get(!reading ? 'present' : toolbar.compact ? 'more-menu' : 'read').focus();
  },
  onOpen: page => presenter?.decorate(page),
});
// On a narrow screen the properties open when there is something to change.
const revealProperties = () => { if (toolbar.compact) toolbar.showPanel('inspector', true); };

function say(key, error, params = {}) {
  const status = get('status');
  const text = Object.entries(params).reduce((result, [name, value]) => result.replaceAll(`{${name}}`, value), label(key));
  status.dataset.error = String(!!error);
  status.textContent = error?.message ? `${text} ${error.message}` : text;
}

function beforeUnload(event) {
  if (reloadConfirmed()) return;
  event.preventDefault();
  event.returnValue = '';
}

function status() {
  get('file-name').textContent = filename;
  get('dirty-state').textContent = label(editor.dirty ? 'modified' : 'unchanged');
  get('undo').disabled = !editor.canUndo;
  get('redo').disabled = !editor.canRedo;
  get('save-lesson').disabled = busy;
  const index = lesson.slides.indexOf(currentSlide());
  get('position').textContent = `${label('slide')} ${index + 1} / ${lesson.slides.length}`;
  get('earlier').disabled = !selection.canMove(-1);
  get('later').disabled = !selection.canMove(1);
  get('delete-slide').disabled = !selection.canRemove();
  const { broken } = numbers;
  get('broken-references').hidden = !broken.length;
  if (broken.length) get('broken-references').textContent = label(broken.length === 1 ? 'broken-one' : 'broken-many').replace('{n}', String(broken.length));
  if (watching !== editor.dirty) {
    watching = editor.dirty;
    if (watching) window.addEventListener('beforeunload', beforeUnload);
    else window.removeEventListener('beforeunload', beforeUnload);
  }
}

/** A lesson needs a slide of its own: the one with the references is made from the others. */
const isOnlySlide = () => !isReferencesSlide(currentSlide()) && lesson.slides.filter(slide => !isReferencesSlide(slide)).length === 1;

function clearSelection() {
  objectIds = [];
  objectId = null;
  cellPath = cellEnd = null;
}

const pictureOf = content => content.tag === 'img' ? content
  : content.tag === 'figure' ? content.children.find(({ tag }) => tag === 'img') : undefined;

function setCrop(object, attrs, size) {
  const before = readLectureCrop(pictureOf(object.content).attrs);
  edit(draft => {
    const target = changeObject(draft, object.id);
    const picture = pictureOf(target.content);
    for (const name of LECTURE_CROP_ATTRIBUTES) delete picture.attrs[name];
    Object.assign(picture.attrs, attrs);
    if (target.layout && picture === target.content && size) {
      target.layout = lectureRecropLayout(target.layout, before, readLectureCrop(picture.attrs), size);
    }
  });
}

function openCrop(object) {
  cropDialog.open(pictureOf(object.content).attrs, (attrs, size) => {
    setCrop(object, attrs, size);
    get('object-properties').querySelector('[data-crop="crop-open"]')?.focus();
  });
}

function changeApp(object) {
  const slide = slideId;
  void appDialog.open(content => {
    if (slide !== slideId) return;
    edit(draft => { changeObject(draft, object.id).content = content; });
    canvas.focus(object.id);
  });
}

function setupApp(object) {
  const slide = slideId;
  appSetup.open(object.content, prepared => {
    if (slide !== slideId) return;
    edit(draft => {
      const { attrs } = changeObject(draft, object.id).content;
      for (const [name, value] of Object.entries(prepared)) if (value === undefined) delete attrs[name]; else attrs[name] = value;
    });
    get('object-properties').querySelector('[data-setup]')?.focus();
  });
}

function changeQuestion(object) {
  const slide = slideId;
  questionDialog.open(object.content, content => {
    if (slide !== slideId) return;
    edit(draft => { changeObject(draft, object.id).content = content; });
    canvas.focus(object.id);
  });
}

/** What the question has, also what the student only sees later. */
function questionPanel(panel, object) {
  const { type, hints, solution, attempts } = lectureAnswers.read(object.content);
  const list = makeElement('ul', 'hint');
  list.append(...[label(`question-${type}`), Number.isFinite(attempts) && label('question-attempts').replace('{n}', attempts), hints.length && label('question-hints').replace('{n}', hints.length),
    label(solution ? 'question-solution' : 'question-no-solution')].filter(Boolean).map(text => makeElement('li', '', text)));
  const button = makeElement('button', '', label('question-edit'));
  button.type = 'button';
  button.dataset.question = '';
  button.addEventListener('click', () => changeQuestion(object));
  const actions = makeElement('div', 'theme-actions');
  actions.append(button);
  panel.append(list, actions);
}

function appPanel(panel, object) {
  const { field, element } = labeledInput(label('app-name'), lectureAppLink(object.content).children.join(''), { key: 'app-name' });
  bindLive(element, `${object.id}:app`, (draft, value) => { lectureAppLink(changeObject(draft, object.id).content).children = [value]; });
  const problem = makeElement('p', 'math-error', label('app-unknown'));
  problem.hidden = true;
  const button = makeElement('button', '', label('app-change'));
  button.type = 'button';
  button.dataset.change = '';
  button.addEventListener('click', () => changeApp(object));
  const setup = makeElement('button', '', label('app-preview'));
  setup.type = 'button';
  setup.dataset.setup = '';
  setup.addEventListener('click', () => setupApp(object));
  if (object.content.attrs['data-app-view'] === 'compact') setup.textContent = label('app-setup');
  const actions = makeElement('div', 'theme-actions');
  actions.append(setup, button);
  const { 'data-app-values': values, 'data-app-part': part, 'data-app-controls': controls, 'data-app-limits': limits } = object.content.attrs;
  const prepared = makeElement('p', 'hint', [values && 'app-setup-values', part && 'app-setup-part', controls !== undefined && (controls ? 'app-setup-some' : 'app-setup-none'), limits && 'app-setup-limited']
    .filter(Boolean).map(label).join(' '));
  prepared.hidden = !prepared.textContent;
  const compact = makeElement('label', 'check');
  const box = makeElement('input');
  box.type = 'checkbox';
  box.dataset.appCompact = '';
  box.checked = object.content.attrs['data-app-view'] === 'compact';
  box.addEventListener('change', () => edit(draft => {
    const { attrs } = changeObject(draft, object.id).content;
    if (box.checked) attrs['data-app-view'] = 'compact';
    // Only compact mode supports an embedded file, part selection and control restrictions. Parameters are independent.
    else for (const name of ['data-app-view', 'data-app-from', ...LECTURE_APP_SETUP.filter(name => name !== 'data-app-values')]) delete attrs[name];
  }));
  compact.append(box, label('app-compact'));
  compact.hidden = true;
  const inside = makeElement('label', 'check');
  const keep = makeElement('input');
  keep.type = 'checkbox';
  keep.dataset.appInside = '';
  keep.checked = isLectureAppInside(object.content);
  keep.addEventListener('change', () => edit(draft => {
    const { attrs } = changeObject(draft, object.id).content;
    if (keep.checked) attrs['data-app-from'] = 'lesson';
    else delete attrs['data-app-from'];
  }));
  inside.append(keep, label('app-inside'));
  inside.hidden = true;
  const size = makeElement('p', 'hint');
  size.hidden = true;
  panel.append(field, problem, compact, inside, size, actions, prepared, makeElement('p', 'hint', label(keep.checked ? 'app-inside-hint' : 'app-hint')));
  // An assistant can write the identifier and the address: both must be of the same application.
  void loadApps().then(apps => {
    const app = findLectureApp(lectureAppLink(object.content).attrs.href, apps);
    problem.hidden = app?.id === object.content.attrs['data-app'];
    compact.hidden = !app?.lessonView && !box.checked;
    // Written outside of the editor: the lesson opens the whole page, and the mark can be taken away.
    if (app && !app.lessonView && box.checked) compact.append(makeElement('span', 'math-error', label('app-compact-none')));
    setup.textContent = label(app?.lessonView && box.checked ? 'app-setup' : 'app-preview');
    inside.hidden = !keep.checked && !(app?.lessonFile && box.checked);
    if (inside.hidden) return;
    if (!app?.lessonFile) { inside.append(makeElement('span', 'math-error', label('app-inside-none'))); return; }
    embeddedApps.get(app.id, lesson.lang).then(ready => { size.textContent = label('app-inside-size').replace('{size}', Math.round(lectureAppSize(ready) / 1000)); },
      () => { size.textContent = label('app-inside-error'); }).then(() => { size.hidden = false; });
  }, () => {});
}

async function discardCropped(object) {
  if (!window.confirm(label('crop-discard-question'))) return;
  const version = loadVersion;
  const revision = editor.revision;
  const slide = slideId;
  const { attrs } = pictureOf(object.content);
  try {
    const { src, vector } = await flattenLectureCrop({ src: attrs.src, attrs }, window);
    if (version !== loadVersion || revision !== editor.revision || slide !== slideId) return;
    // A vector becomes a larger bitmap: keep the size it has on the slide.
    const layout = vector && !object.layout && object.content.tag === 'img' ? canvas.layoutOf(object.id) : null;
    edit(draft => {
      const target = changeObject(draft, object.id);
      const picture = pictureOf(target.content);
      for (const name of LECTURE_CROP_ATTRIBUTES) delete picture.attrs[name];
      picture.attrs.src = src;
      if (layout) target.layout = layout;
    });
    say(vector ? 'crop-discarded-vector' : 'crop-discarded');
  } catch (error) { if (version === loadVersion) say('error-crop', error); }
}

function cropPanel(panel, object) {
  const picture = pictureOf(object.content);
  if (!picture) return;
  panel.append(makeElement('h3', '', label('crop')));
  if (!picture.attrs.src.startsWith('data:')) {
    panel.append(makeElement('p', 'hint', label('crop-linked')));
    return;
  }
  const actions = makeElement('div', 'theme-actions');
  const action = (key, run) => {
    const button = makeElement('button', '', label(key));
    button.type = 'button';
    button.dataset.crop = key;
    button.addEventListener('click', run);
    actions.append(button);
  };
  action('crop-open', () => openCrop(object));
  if (picture.attrs['data-crop']) {
    action('crop-remove', async () => {
      const image = new Image();
      image.src = picture.attrs.src;
      await image.decode().catch(() => {});
      if (currentSlide().objects.some(({ id }) => id === object.id)) {
        setCrop(object, {}, image.naturalWidth ? { width: image.naturalWidth, height: image.naturalHeight } : null);
      }
    });
    action('crop-discard', () => void discardCropped(object));
  }
  panel.append(actions);
  if (picture.attrs['data-crop']) panel.append(makeElement('p', 'hint', label('crop-hint')));
}

/** The selected objects that can be left out of the reading mode. The title, the references and an empty area cannot. */
const readingObjects = () => currentSlide().objects.filter(object => objectIds.includes(object.id) && !object.generated && !isLecturePlaceholder(object));
/** True when all of them are in the reading, or undefined when there is none. */
function inReading() {
  const objects = readingObjects();
  return objects.length ? objects.every(({ show }) => !show) : undefined;
}
function toggleReading() {
  const [ids, shown] = [readingObjects().map(({ id }) => id), inReading()];
  editor.endGroup();
  edit(draft => {
    for (const id of ids) {
      const object = changeObject(draft, id);
      if (shown) object.show = 'slides';
      else delete object.show;
    }
  });
}
/** What is only for the talk stays out of the reading mode. */
function readingPanel(panel) {
  const shown = inReading();
  if (shown === undefined) return;
  const field = makeElement('label', 'check');
  const box = makeElement('input');
  box.type = 'checkbox';
  box.dataset.field = 'show';
  box.checked = shown;
  box.indeterminate = !shown && readingObjects().some(({ show }) => !show);
  box.addEventListener('change', () => {
    toggleReading();
    get('object-properties').querySelector('[data-field="show"]')?.focus();
  });
  field.title = label('show-in-reading-hint');
  field.append(box, label('show-in-reading'));
  panel.append(makeElement('h3', '', label('read')), field);
}

function goToSlide(id) {
  editor.endGroup();
  selection.clear();
  slideId = id;
  clearSelection();
  get('workspace').scrollTo(0, 0);
  render();
}

function slideItem(slide, index, grid = false) {
  const name = slide.title || `${label('slide')} ${index + 1}`;
  const item = makeElement('li');
  const button = makeElement('button', 'slide-choice');
  button.type = 'button';
  button.dataset.slide = slide.id;
  if (slide.id === slideId) button.setAttribute('aria-current', 'true');
  if (slide.skip) button.dataset.skip = '';
  if (!grid && selection.several(slide.id)) { button.dataset.selected = ''; button.setAttribute('aria-pressed', 'true'); }
  const theme = themes.resolve(slide);
  const thumb = thumbnails(resolveLectureSlide(lesson, index, numbers), theme, lectureBackgroundImage(lesson, theme), grid ? 'grid' : 'list');
  paintTheme(thumb, theme);
  thumb.setAttribute('aria-hidden', 'true');
  button.append(thumb, makeElement('span', 'slide-caption', slide.title ? `${index + 1} · ${slide.title}` : `${index + 1}`));
  button.title = slide.skip ? `${name} · ${label('slide-hidden')}` : name;
  if (slide.skip) button.setAttribute('aria-label', button.title);
  button.addEventListener('click', event => {
    if (grid) get('slide-grid').close();
    if (grid || !selection.click(slide.id, event)) goToSlide(slide.id);
    get('slide-list').querySelector(`[data-slide="${slide.id}"]`)?.focus();
  });
  if (slide.section) {
    const { number } = numbers.sections.find(({ id }) => id === slide.section.id);
    item.append(makeElement('div', 'section-name', `${number} · ${slide.section.title}`));
  }
  item.append(button);
  if (grid) {
    const arrows = makeElement('div', 'grid-arrows');
    for (const [direction, symbol, key] of [[-1, '↑', 'earlier'], [1, '↓', 'later']]) {
      const arrow = makeElement('button', '', symbol);
      arrow.type = 'button';
      arrow.dataset.direction = String(direction);
      arrow.setAttribute('aria-label', `${label(key)} · ${name}`);
      arrow.disabled = index + direction < 0 || index + direction >= lesson.slides.length;
      arrow.addEventListener('click', () => {
        reorder(direction, slide.id);
        const current = get('grid-list').querySelector(`[data-slide="${slide.id}"]`);
        (current.parentElement.querySelector(`[data-direction="${direction}"]:not(:disabled)`) ?? current).focus();
      });
      arrows.append(arrow);
    }
    item.append(arrows);
  }
  return item;
}

function renderSlides() {
  const list = get('slide-list');
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.slide : null;
  list.replaceChildren(...lesson.slides.map((slide, index) => slideItem(slide, index)));
  if (focused) list.querySelector(`[data-slide="${focused}"]`)?.focus();
  if (get('slide-grid').open) get('grid-list').replaceChildren(...lesson.slides.map((slide, index) => slideItem(slide, index, true)));
}

/** The space between the lines and the place of the text in the height of a text box or a shape. */
function setBox(name, value) {
  const id = objectId;
  editor.endGroup();
  edit(draft => {
    const { attrs } = changeObject(draft, id).content;
    // As the other looks: what the box has by itself is not written to the file.
    const own = name === 'spacing' ? 'theme' : attrs['data-shape'] ? 'middle' : 'top';
    if (value === own) delete attrs[`data-${name}`];
    else attrs[`data-${name}`] = value;
  });
}
/** The same two choices of the bar above the slide, which a narrow window does not have. */
function boxFields({ content }) {
  const number = new Intl.NumberFormat(document.documentElement.lang);
  return [
    ['spacing', 'line-spacing', ['theme', ...LECTURE_SPACINGS].map(value => [value, value === 'theme' ? label('text-theme') : number.format(Number(value))]), 'theme'],
    ['valign', 'text-valign', LECTURE_VERTICAL_PLACES.map(value => [value, label(`valign-${value}`)]), isLectureShape(content) ? 'middle' : 'top'],
  ].map(([name, title, options, own]) => {
    const field = makeElement('label');
    const select = makeElement('select');
    select.dataset.field = name;
    for (const [value, text] of options) select.add(new Option(text, value, false, value === (content.attrs[`data-${name}`] ?? own)));
    select.addEventListener('change', () => {
      setBox(name, select.value);
      get('inspector').querySelector(`[data-field="${name}"]`)?.focus();
    });
    field.append(makeElement('span', '', label(title)), select);
    return field;
  });
}

/** The language of a code, by which it is colored. */
function languageField(object) {
  const field = makeElement('label');
  const select = makeElement('select');
  select.dataset.field = 'language';
  for (const [value, name] of [['', label('code-plain')], ...Object.entries(LECTURE_CODE_LANGUAGES)]) select.add(new Option(name, value, false, value === (object.content.attrs['data-language'] ?? '')));
  select.addEventListener('change', () => {
    setLanguage(object.id, select.value);
    get('inspector').querySelector('[data-field="language"]')?.focus();
  });
  field.append(makeElement('span', '', label('code-language')), select);
  return field;
}

function labeledInput(title, value, configuration = {}) {
  const field = makeElement('label');
  const element = makeElement(configuration.rows ? 'textarea' : 'input');
  if (configuration.rows) element.rows = configuration.rows;
  else element.type = configuration.type || 'text';
  if (configuration.type === 'number') element.step = 'any';
  element.value = value;
  if (configuration.key) element.dataset.field = configuration.key;
  field.append(makeElement('span', '', title), element);
  return { field, element };
}

function bindLive(element, group, operation) {
  element.addEventListener('input', () => {
    edit(draft => operation(draft, element.value), { group, preserveFields: true });
  });
  element.addEventListener('blur', () => editor.endGroup());
}

function inspector() {
  showContextBar();
  get('lesson-title').value = lesson.title;
  get('slide-title').value = currentSlide().title;
  const panel = get('object-properties');
  panel.replaceChildren();
  const { layout: slideLayout } = currentSlide();
  get('change-layout').textContent = `${label('change-layout')}: ${label(`layout-${slideLayout ?? 'none'}`)}`;
  get('add-slide').title = `${label('menu-new-slide')}: ${label(`layout-${lastLayout}`)}`;
  if (objectIds.length > 1) { severalPanel(panel); return; }
  const object = currentObject();
  if (!object) {
    panel.append(makeElement('p', 'hint', label('selection-hint')));
    return;
  }
  panel.append(makeElement('h3', '', `${label('object')} · ${object.id === TITLE ? label('area-title') : object.id}`));
  if (object.id === TITLE) {
    panel.append(textPanel.styleTools(object.content, naturalSide(object), {
      font: (key, value) => changeStyle(content => setLectureFont(content, key, value), TITLE),
      align: value => changeStyle(content => setLectureAlign(content, value), TITLE),
    }), makeElement('p', 'hint', label('title-hint')));
  } else if (object.content.tag === 'img') {
    const { field, element } = labeledInput(label('alt'), object.content.attrs.alt, { key: 'alt' });
    bindLive(element, `${object.id}:alt`, (draft, value) => { changeObject(draft).content.attrs.alt = value; });
    panel.append(field);
    if (isLectureSimDrawing(object.content)) simPanel().drawingPanel(panel, object);
  } else if (isLectureApp(object.content)) appPanel(panel, object);
  else if (isLectureSimPart(object.content)) simPanel().panel(panel, object);
  else if (isLectureQuestion(object.content)) questionPanel(panel, object);
  else {
    const find = (draft, id) => changeObject(draft, id);
    if (isLectureShape(object.content)) shapePanel(panel, object, find);
    if (object.content.tag === 'table') tablePanel.panel(panel, object, cellPath, find);
    if (object.content.tag === 'pre') panel.append(languageField(object));
    textPanel.panel(panel, object, cellPath, find, naturalSide(object), !!cellEnd);
    if (object.content.tag === 'div' && (isLectureShape(object.content) ? object.content.children.length : object.content.attrs['data-role'] === 'text')) panel.append(...boxFields(object));
  }

  cropPanel(panel, object);
  files.properties(panel, object);
  readingPanel(panel);
  panel.append(makeElement('h3', '', label('position')));
  const grid = makeElement('div', 'dimensions');
  const layout = canvas.layoutOf(object.id);
  const turns = !isLectureLine(object.content.attrs['data-shape']);
  for (const key of ['x', 'y', 'width', 'height', 'layer', ...(turns ? ['rotation'] : [])]) {
    const { field, element } = labeledInput(key.length === 1 ? key.toUpperCase() : label(key),
      layout[key] ?? 0, { type: 'number', key });
    element.addEventListener('change', () => {
      const value = element.valueAsNumber;
      if (!Number.isFinite(value) || ((key === 'width' || key === 'height') && value <= 0) ||
        (key === 'layer' && (!Number.isSafeInteger(value) || value < 0))) {
        say('error-layout', true);
        element.value = canvas.layoutOf(object.id)[key] ?? 0;
        return;
      }
      edit(draft => {
        const now = canvas.layoutOf(object.id);
        const target = changeObject(draft);
        // The height of a table is the one of its rows.
        if (key === 'height' && target.content.tag === 'table') setLectureRows(target.content, canvas.rowsFor(object.id, value));
        target.layout = key === 'rotation' ? turnLectureLayout(now, value) : { ...now, [key]: value };
      }, { preserveFields: true });
      if (key === 'rotation' || key === 'height') element.value = canvas.layoutOf(object.id)[key] ?? 0;
    });
    grid.append(field);
  }
  panel.append(grid);
  if (object.id !== TITLE) panel.append(orderTools());
  if (object.group) panel.append(groupTools(), makeElement('p', 'hint', label('group-member-hint')));
  panel.append(removeButton());
}

const contextBar = () => (contextBarView ??= createContextBar({
  bar: get('context-bar'), label,
  colorOf: name => getComputedStyle(get('sheet')).getPropertyValue(`--lecture-${name}`),
  actions: {
    shape(name, value) {
      const id = objectId;
      editor.endGroup();
      edit(draft => {
        const { attrs } = changeObject(draft, id).content;
        // As in the properties: a default is not written to the file.
        if (value === LECTURE_SHAPE_DEFAULTS[name]) delete attrs[`data-${name}`];
        else attrs[`data-${name}`] = value;
      });
    },
    font: (key, value) => changeStyle(content => setLectureFont(content, key, value)),
    align: value => changeStyle(content => setLectureAlign(content, value)),
    language(value) { setLanguage(objectId, value); },
    box: setBox,
    order: arrange,
    appear: setAppear,
    painter() {
      if (painting) setPainting(false);
      else if (copyFormat()) setPainting(true);
    },
    arrange: alignObjects,
    crop: () => openCrop(currentObject()),
  },
}));

/** What is offered above the slide for the selection. */
function showContextBar() {
  const object = objectIds.length === 1 ? currentObject() : null;
  const content = object?.content;
  const shape = !!content && isLectureShape(content);
  const node = content && (object.id === TITLE ? content : lectureNodeAt(content, cellPath ?? []));
  const takesFont = !!content && !['img', 'pre'].includes(content.tag) && !isLectureApp(content) && !isLectureSimPart(content) && !isLectureQuestion(content) && (!shape || content.children.length > 0);
  const orderable = objectIds.length > 1 || (!!object && object.id !== TITLE);
  contextBar().show({
    attrs: shape ? content.attrs : null,
    text: takesFont ? node : null,
    alignment: takesFont ? naturalSide(object) : null,
    box: takesFont && content.tag === 'div' && (shape || content.attrs['data-role'] === 'text') ? {
      spacing: content.attrs['data-spacing'] ?? 'theme', valign: content.attrs['data-valign'] ?? (shape ? 'middle' : 'top'),
    } : null,
    language: content?.tag === 'pre' ? content.attrs['data-language'] ?? '' : undefined,
    crop: content?.tag === 'img' && content.attrs.src.startsWith('data:'),
    // Only when there is something to copy, or with the brush in hand, to put it down.
    appear: appearState(),
    painter: painting || selectedFormat() ? { armed: painting } : null,
    align: objectIds.length > 1 && alignUnits() > 1 ? { distribute: alignUnits() > 2 } : null,
    order: orderable ? Object.fromEntries(['front', 'forward', 'backward', 'back'].map(where => [where, !!newLayers(where)])) : null,
  });
}

/** Sets, or takes away, the language by which a code is colored. */
function setLanguage(id, value) {
  editor.endGroup();
  edit(draft => {
    const { attrs } = changeObject(draft, id).content;
    if (value) attrs['data-language'] = value;
    else delete attrs['data-language'];
  });
}

function removeButton() {
  const remove = makeElement('button', '', label(objectIds.length > 1 ? 'delete-several' : 'delete'));
  remove.type = 'button';
  remove.addEventListener('click', () => {
    const ids = objectIds;
    if (edit(draft => removeFrom(draft, ids))) get('add-text').focus();
  });
  return remove;
}

function groupTools() {
  const actions = makeElement('div', 'theme-actions group-actions');
  for (const [name, run, enabled] of [['group', groupSelection, canGroup()], ['ungroup', ungroupSelection, canUngroup()]]) {
    const button = makeElement('button');
    button.type = 'button';
    button.dataset.group = name;
    // Grouping stays in sight, to say that these cannot be grouped; what has no use at all does not appear.
    button.disabled = !enabled;
    button.hidden = !enabled && !(name === 'group' && groupProblem() === 'group-kinds');
    button.append(strokeIcon(name, { className: 'tool-icon' }), label(`menu-${name}`));
    button.title = `${label(`menu-${name}`)} · Ctrl+${name === 'group' ? '' : 'Shift+'}G`;
    button.addEventListener('click', run);
    actions.append(button);
  }
  return actions;
}

/** The order in depth, as in the menu of the right button. */
function orderTools() {
  const actions = makeElement('div', 'text-tools order-tools');
  actions.setAttribute('role', 'group');
  actions.setAttribute('aria-label', label('layer'));
  // Nothing over or under the selection: there is no order to change.
  actions.hidden = !['front', 'forward', 'backward', 'back'].some(where => newLayers(where));
  for (const where of ['front', 'forward', 'backward', 'back']) {
    const button = makeElement('button');
    button.type = 'button';
    button.dataset.order = where;
    button.disabled = !newLayers(where);
    button.title = label(`menu-${where}`);
    button.setAttribute('aria-label', button.title);
    button.append(strokeIcon(`layer-${where}`, { className: 'tool-icon' }));
    button.addEventListener('click', () => arrange(where));
    actions.append(button);
  }
  return actions;
}

/** Properties of several objects: what applies to them together. */
function severalPanel(panel) {
  const whole = lectureGroupOf(currentSlide().objects, objectIds);
  panel.append(makeElement('h3', '', whole ? `${label('group')} · ${objectIds.length}` : label('several').replace('{n}', String(objectIds.length))), groupTools());
  const problem = groupProblem();
  panel.append(makeElement('p', 'hint', label(whole ? 'group-hint' : problem ?? 'several-hint')), makeElement('h3', '', label('position')));
  const grid = makeElement('div', 'dimensions');
  const box = lectureUnion(objectIds.map(canvas.layoutOf));
  for (const key of ['x', 'y']) {
    const { field, element } = labeledInput(key.toUpperCase(), Math.round(box[key] * 100) / 100, { type: 'number', key });
    element.addEventListener('change', () => {
      const value = element.valueAsNumber;
      if (!Number.isFinite(value)) { say('error-layout', true); element.value = box[key]; return; }
      placeObjects(layout => ({ ...layout, [key]: layout[key] + value - lectureUnion(objectIds.map(canvas.layoutOf))[key] }), { preserveFields: true });
    });
    grid.append(field);
  }
  panel.append(grid, orderTools());
  readingPanel(panel);
  panel.append(removeButton());
}

/** Why the selection cannot become a group, or null: a key of the messages. */
function groupProblem() {
  const { objects } = currentSlide();
  return objectIds.length < 2 ? 'group-few' : lectureGroupOf(objects, objectIds) ? 'group-already'
    : objectIds.every(id => canGroupLecture(objects.find(object => object.id === id))) ? null : 'group-kinds';
}
const canGroup = () => !groupProblem();
const canUngroup = () => currentSlide().objects.some(({ id, group }) => group && objectIds.includes(id));
function groupSelection() {
  const problem = groupProblem();
  if (problem) { say(problem, problem === 'group-kinds'); return; }
  const ids = objectIds;
  const layouts = new Map(ids.map(id => [id, canvas.layoutOf(id)]));
  editor.endGroup();
  if (edit(draft => groupLectureObjects(changeSlide(draft), ids, id => layouts.get(id)))) canvas.focus(ids[0]);
}
/** The objects that were in the group stay selected. */
function ungroupSelection() {
  if (!canUngroup()) return;
  const ids = [...new Set(objectIds.flatMap(id => {
    const { objects } = currentSlide();
    const group = objects.find(object => object.id === id)?.group;
    return group ? objects.filter(object => object.group === group).map(object => object.id) : [id];
  }))];
  editor.endGroup();
  if (!edit(draft => ungroupLectureObjects(changeSlide(draft), ids))) return;
  selectObject(ids);
  canvas.focus(objectIds[0]);
}
/** Everything with content: the title too, but not the empty areas nor the notes. */
function selectAll() {
  const { title, objects } = currentSlide();
  themes.show(false);
  editor.endGroup();
  selectObject([...objects.filter(object => !isLecturePlaceholder(object) && isLectureOnSlide(object)).map(({ id }) => id), ...(title ? [TITLE] : [])]);
  if (objectIds.length) canvas.focus(objectIds[0]);
}

function render({ preserveFields = false } = {}) {
  lesson = editor.model;
  setQuestionLanguage(lesson.lang);
  numbers = lectureNumbers(lesson);
  if (!currentSlide()) slideId = lesson.slides[0].id;
  setSelection(objectIds);
  if (!objectId) cellPath = null;
  // Undo can take away the row or the column of the selected cell.
  if (cellPath?.reduce((node, index) => node?.children?.[index], currentObject().content) === undefined) cellPath = null;
  if (!cellPath || (cellEnd && !lectureArea(currentObject().content, cellPath, cellEnd))) cellEnd = null;
  renderSlides();
  const theme = themes.resolve(currentSlide());
  canvas.render(resolveLectureSlide(lesson, lesson.slides.indexOf(currentSlide()), numbers), objectIds, cellPath, theme, lectureBackgroundImage(lesson, theme), cellEnd);
  inlineEdit.place();
  rulers.render();
  notes.render(preserveFields);
  get('clear-guides').disabled = !rulers.any;
  themes.render();
  status();
  if (!preserveFields) inspector();
  showLists();
  finder?.refresh();
}

function edit(operation, options = {}) {
  const missing = numbers.broken.length;
  try {
    if (!editor.change(draft => { operation(draft); settleLectureConnections(draft, lesson); settleLectureReading(draft, lesson); joinLectureNotes(draft); identifyLecture(draft); tidyLectureGroups(draft); repairLectureEquations(draft); syncLectureReferences(draft); pruneLectureImages(draft); pruneLectureSimulations(draft); pruneLectureLock(draft); }, options.group)) return false;
  } catch (error) {
    // A question that would have a script that the password of the lesson does not open.
    if (error.kind === 'lock') say(error.code, true);
    else say('error-change', error);
    return false;
  }
  get('status').textContent = '';
  render(options);
  if (numbers.broken.length > missing) say('ref-lost', true);
  return true;
}

function install(model, name, handle = null, options = {}) {
  joinLectureNotes(model);
  identifyLecture(model);
  tidyLectureGroups(model);
  // The list of references of a file written by hand can be missing or out of date.
  repairLectureEquations(model);
  syncLectureReferences(model);
  editor.open(model, options);
  origin = newOrigin();
  vault.forget();
  slideId = model.slides[0].id;
  filename = name;
  fileHandle = handle;
  // The next slide follows the ones of the lesson. After a cover comes content.
  lastLayout = model.slides.findLast(({ layout }) => layout && layout !== 'cover')?.layout ?? FIRST_LAYOUT;
  clearSelection();
  get('workspace').scrollTo(0, 0);
  render();
  say('loaded');
  files.follow();
}

const mayDiscard = () => !editor.dirty || window.confirm(label('discard'));

async function openFile(file, handle, version) {
  if (!file) return;
  const revision = editor.revision;
  try {
    const source = await file.text();
    let model;
    try { model = parseLectureHtml(source); } catch (error) {
      // Whatever says it is a lesson has its own mistake explained: converting it would lose layout and theme.
      if (declaresLecture(source)) throw error;
      const page = importLectureHtml(source, window, { apps: await loadApps().catch(() => []) });
      // Without the drawings the lesson is complete, with each diagram in a line of text.
      const result = await drawLectureDiagrams(page, slide => openContentRuler(slide, themes.resolveFor(page.lesson, slide), { label, math })).catch(() => page);
      if (loadVersion !== version || editor.revision !== revision || !await importDialog.confirm(file.name, result)) return;
      // The original file is never overwritten: saving creates another one.
      const name = `${file.name.replace(/\.[^.]*$/, '')}-lecture.html`;
      if (loadVersion === version && editor.revision === revision) {
        install(result.lesson, name, null, { unsaved: true });
        say('imported');
      }
      return;
    }
    if (loadVersion === version && editor.revision === revision) {
      install(model, file.name, handle);
      void warnAfterOpening();
    }
  } catch (error) {
    if (loadVersion === version) say('error-open', error);
  }
}

async function findIssues() {
  const model = lesson;
  const found = numbers;
  const hasApps = model.slides.some(({ objects }) => objects.some(({ content }) => isLectureApp(content)));
  const apps = hasApps ? await loadApps().catch(() => null) : null;
  return checkLesson(model, { label, math, apps, scripts: lectureScripts, language, broken: found.broken,
    // With the password, the check says where a hidden script fails.
    async reveal(content) { const read = isLectureSealed(content) ? await vault.read(content) : null; return { content: read?.same ? await withLectureScript(content, read.source) : content, same: read?.same ?? true }; }, view(index) {
    const theme = themes.resolveFor(model, model.slides[index]);
    return { slide: resolveLectureSlide(model, index, found), theme, image: lectureBackgroundImage(model, theme), paint: host => paintTheme(host, theme) };
  } });
}

/** A file written by hand or by an AI can open and still have something that does not fit. */
async function warnAfterOpening() {
  const model = lesson;
  const before = get('status').textContent;
  // The lesson is open. A failure here is not a failure to open it.
  const issues = await findIssues().catch(() => []);
  if (issues.some(needsCorrection) && model === lesson && get('status').textContent === before) say('check-warn');
}

async function openReference() {
  if (!mayDiscard()) return;
  const version = ++loadVersion;
  const revision = editor.revision;
  try {
    const embedded = get('lecture-reference');
    const response = embedded ? null : await fetch('../lecture-l1/sistemas-arquivos.html');
    if (response && !response.ok) throw new Error(response.statusText);
    const text = embedded ? embedded.innerHTML : await response.text();
    if (loadVersion === version && editor.revision === revision) install(parseLectureHtml(text), 'sistemas-arquivos.html');
  } catch (error) {
    if (loadVersion === version) say('error-open', error);
  }
}

async function loadAiGuide() {
  const embedded = get('lecture-ai-guide');
  const response = embedded ? null : await fetch('../../docs/EEVL-LECTURE-AI.md');
  if (response && !response.ok) throw new Error(response.statusText);
  return lectureAiGuide(embedded ? JSON.parse(embedded.textContent) : await response.text(), await loadApps());
}

/** The page for the student, and the message of what could not go in it: { key, params } or null. */
async function studentPage(model, options = {}) {
  const scripted = lectureNeedsEngine(model);
  const [equations, { packages, failed }, engine] = await Promise.all([math.all(model), embeddedApps.all(model), scripted ? loadLectureEngine().catch(() => '') : '']);
  const complete = equations.every(({ svg }) => svg) && packages.every(app => app.complete);
  return { html: buildLecturePage(model, { equations, packages, engine, ...options }),
    missing: scripted && !engine ? { key: 'engine-missing' } : failed.length ? { key: 'app-inside-missing', params: { apps: failed.join(', ') } } : complete ? null : { key: 'math-missing' } };
}

async function save() {
  if (busy) return;
  document.activeElement?.blur();
  const revision = editor.revision;
  const version = loadVersion;
  busy = true;
  status();
  try {
    const { html, missing } = await studentPage(editor.model);
    if (fileHandle) {
      const stream = await fileHandle.createWritable();
      try { await stream.write(html); await stream.close(); }
      catch (error) { await stream.abort().catch(() => {}); throw error; }
    } else {
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), filename);
    }
    if (version === loadVersion) {
      editor.markSaved(revision);
      if (missing) say(missing.key, true, missing.params);
      else say(fileHandle ? 'saved' : 'download');
    }
  } catch (error) {
    if (version === loadVersion) say('error-save', error);
  } finally {
    busy = false;
    status();
  }
}

async function present({ fromStart = false, reading = false } = {}) {
  if (busy) return;
  document.activeElement?.blur();
  const { model } = editor;
  const index = fromStart ? Math.max(0, model.slides.findIndex(slide => !slide.skip)) : model.slides.findIndex(slide => slide.id === slideId);
  const version = loadVersion;
  try {
    const equations = await math.all(model);
    if (version === loadVersion) presentation.open(model, equations, index, reading);
  } catch (error) { say('error-present', error); }
}

/** The .zip of a SCORM activity. It is a copy: the lesson is still to be saved, and to be edited from its own file. */
async function exportScorm() {
  if (busy) return;
  document.activeElement?.blur();
  const { model } = editor;
  const version = loadVersion;
  busy = true;
  status();
  say('scorm-preparing');
  try {
    const { html, missing } = await studentPage(model, { scorm: true });
    const zip = new Blob([lectureScormZip(model, html)], { type: 'application/zip' });
    if (version !== loadVersion) return;
    const name = `${filename.replace(/\.[^.]*$/, '')}-moodle.zip`;
    if (await scormDialog.confirm({ name, size: zip.size, model, missing })) {
      downloadBlob(zip, name);
      say('scorm-done', false, { name });
    } else say('scorm-cancelled');
  } catch (error) {
    if (version === loadVersion) say('error-scorm', error);
  } finally {
    busy = false;
    status();
    get('more-menu').focus();
  }
}

/** `kind`: slides or reading, whatever is being shown. The lesson stays as it is. */
async function exportPdf(kind) {
  if (busy) return;
  document.activeElement?.blur();
  const { model } = editor;
  const version = loadVersion;
  busy = true;
  status();
  say('pdf-preparing');
  try {
    const equations = await math.all(model);
    const { printed, plain } = await printLecture(model, equations, kind);
    if (version === loadVersion) say(printed === null ? 'pdf-cancelled' : !printed ? 'pdf-blocked' : plain.length ? 'pdf-plain' : 'pdf-done', !printed && printed !== null, { names: plain.join(', ') });
  } catch (error) {
    if (version === loadVersion) say('error-pdf', error);
  } finally {
    busy = false;
    status();
    get('more-menu').focus();
  }
}

/**
 * A new object goes to the end of the flow. When all the others have a place, as in an imported slide with a diagram, the flow does not know
 * where there is room: a new one that would cover another goes below all of them, in the same step of the history.
 */
function keepApart(id, group) {
  const { objects } = currentSlide();
  const added = objects.find(object => object.id === id);
  const others = objects.filter(object => object !== added && isLectureOnSlide(object) && !isLecturePlaceholder(object));
  if (!added || added.layout || !others.length || others.some(({ layout }) => !layout)) return;
  const own = canvas.layoutOf(id);
  const layouts = others.map(object => canvas.layoutOf(object.id));
  if (!layouts.map(lectureBounds).some(box => box.x < own.x + own.width && own.x < box.x + box.width && box.y < own.y + own.height && own.y < box.y + box.height)) return;
  const below = lectureUnion(layouts);
  const [area, y] = [canvas.slideArea(), Math.ceil(below.y + below.height) + 10];
  // A text has the rest of the slide to grow.
  const height = isLectureTextBox(added.content) ? Math.max(own.height, Math.floor(area.y + area.height - 40 - y)) : own.height;
  edit(draft => { changeObject(draft, id).layout = { ...own, y, height, layer: Math.max(...layouts.map(({ layer }) => layer)) }; }, { group, preserveFields: true });
}
/** An equation and an image only have their size after they are drawn. */
function settleNew(id, content, group) {
  const waits = [...lectureEquations({ slides: [{ objects: [{ content }] }] }).filter(({ latex, mode }) => !math.get(latex, mode)).map(math.request),
    ...Array.from(get('blocks').querySelectorAll(`[data-object="${id}"] img`), image => image.decode().catch(() => {}))];
  if (!waits.length) { keepApart(id, group); return; }
  const [version, slide] = [loadVersion, slideId];
  void Promise.all(waits).then(() => { if (version === loadVersion && slide === slideId) keepApart(id, group); });
}

function addObject(prefix, content, slide = slideId, layout = null) {
  if (!lesson.slides.some(item => item.id === slide)) return;
  if (!layout && fillArea(content, slide)) return;
  const id = nextLectureId(lesson, prefix);
  const group = `add:${id}`;
  if (edit(draft => { changeSlide(draft, slide).objects.push({ id, content, ...(layout ? { layout } : {}) }); }, { group }) && slide === slideId) {
    if (!layout) settleNew(id, content, group);
    // A new shape is usually placed first: the arrow keys move it.
    showNew(id, !layout);
  }
}

function showNew(id, write) {
  themes.show(false);
  selectObject(id);
  revealProperties();
  // A question was already written in its own window.
  if (!write || isLectureQuestion(currentObject().content)) { canvas.focus(id); return; }
  const field = get('object-properties').querySelector('textarea, input');
  field?.focus();
  // The sample text is there to be replaced, but not the marker of its line.
  field?.setSelectionRange?.(field.dataset.kind === 'box' ? lectureLineBounds(field.value)[0] : 0, field.value.length);
}

/** The selected empty area, or the first one for content, receives what is inserted. */
function freeArea(text, slide = slideId) {
  const { objects } = lesson.slides.find(({ id }) => id === slide);
  const chosen = slide === slideId && objects.find(({ id }) => id === objectId);
  if (chosen && isLecturePlaceholder(chosen) && (chosen.area === 'content' || text)) return chosen.id;
  return objects.find(object => object.area === 'content' && isLecturePlaceholder(object))?.id;
}

function fillArea(content, slide = slideId) {
  const id = freeArea(isLectureTextBox(content) && !lectureLoneEquation(content), slide);
  if (!id) return false;
  if (edit(draft => { changeSlide(draft, slide).objects.find(object => object.id === id).content = content; }) && slide === slideId) showNew(id, true);
  return true;
}

/** Text and lists start empty in an area: no sample text to delete, and nothing is left if nothing is written. */
function writeInArea(list = null) {
  const id = freeArea(true);
  if (!id) return false;
  themes.show(false);
  edit(draft => {
    const object = changeObject(draft, id);
    object.content = list ? lectureTextBox([{ tag: list, attrs: {}, children: [{ tag: 'li', attrs: {}, children: [] }] }]) : emptyLectureArea(object.area);
  });
  selectObject(id);
  editText(id, null);
  return true;
}

/** A special character goes to the caret of the text or of the field in use, to the end of the selected text or to a new box. */
function insertSymbol(text, place) {
  if (inlineEdit.open) { inlineEdit.insert(text); return; }
  if (notes.insert(text, place)) return;
  if (place?.matches?.('.inspector textarea, #notes-field:not([readonly]), #slide-title, #lesson-title, .inspector input[data-field="alt"]')) { typeInField(place, text); return; }
  const object = currentObject();
  if (object?.id === TITLE) { edit(draft => setLectureTitle(changeSlide(draft), currentSlide().title + text)); return; }
  if (object && !['pre', 'img'].includes(object.content.tag) && (object.content.tag !== 'table' || cellPath)) {
    editor.endGroup();
    let written = false;
    edit(draft => { written = appendLectureText(lectureNodeAt(changeObject(draft).content, cellPath ?? []), text); });
    if (written) return;
  }
  const id = freeArea(true) ?? nextLectureId(lesson, 'texto');
  if (edit(draft => {
    const slide = changeSlide(draft);
    const area = slide.objects.find(item => item.id === id);
    if (area) appendLectureText(area.content, text);
    else slide.objects.push({ id, content: lectureTextBox([paragraph(text)]) });
  })) selectObject(id);
}

const numbering = createNumberingDialog({ label, state: () => ({ lesson, numbers, slideId }), edit: operation => { editor.endGroup(); edit(operation); } });
const picker = createReferencePicker({ label, math, state: () => ({ lesson, numbers }), onNewSource: done => numbering.open('sources', { onClose: done }) });
const openSources = () => numbering.open('sources');
get('numbering').addEventListener('click', () => numbering.open());

/** The equation of an object that has nothing else, when it is centered. */
function loneDisplay({ content }) {
  const equation = lectureLoneEquation(content);
  return equation?.attrs['data-math'] === 'display' ? equation : null;
}
function numberEquation() {
  const id = objectId;
  editor.endGroup();
  if (edit(draft => {
    const { attrs } = loneDisplay(changeObject(draft, id));
    if (Object.hasOwn(attrs, 'data-number')) delete attrs['data-number'];
    else { attrs.id ??= nextLectureId(draft, 'eq'); attrs['data-number'] = ''; }
  })) canvas.focus(id);
}

const takesReference = (object, path) => !!object && object.id !== TITLE && !object.generated && !isLecturePlaceholder(object)
  && !['pre', 'img'].includes(object.content.tag) && (object.content.tag !== 'table' || !!path) && !loneDisplay(object)
  && !!richLinesOf(lectureNodeAt(object.content, path ?? []));
/** Chooses a target and puts the reference where a special character would go: at the caret, at the end of the selected text or in a new box. */
function openReferences(current = null) {
  const field = document.activeElement?.closest?.('.inspector textarea, #notes-field:not([readonly])');
  const inField = field && ['box', 'inline'].includes(field.dataset.kind) ? field : null;
  inlineEdit.hold();
  const noted = notes.hold();
  picker.open(current, (id, kind) => {
    const word = kind === 'section' || kind === 'slide' ? lectureWords(lesson.lang)[kind] : '';
    if (inlineEdit.reference(id, current ? '' : word)) return;
    if (noted) { notes.reference(id, current ? '' : word); return; }
    if (inField?.isConnected) {
      const before = inField.value.slice(0, inField.selectionStart).split('\n').at(-1);
      inField.focus();
      typeInField(inField, richReference(before, id, word).map(({ text }) => text ?? `[@${id}]`).join(''));
      return;
    }
    const object = currentObject();
    const [own, path] = [objectId, cellPath ?? []];
    editor.endGroup();
    if (takesReference(object, cellPath)) {
      edit(draft => { appendLectureReference(lectureNodeAt(changeObject(draft, own).content, path), id, word); });
      canvas.focus(own);
      return;
    }
    const target = freeArea(true) ?? nextLectureId(lesson, 'texto');
    if (edit(draft => {
      const slide = changeSlide(draft);
      let box = slide.objects.find(item => item.id === target);
      if (!box) slide.objects.push(box = { id: target, content: lectureTextBox([paragraph()]) });
      appendLectureReference(box.content, id, word);
    })) { selectObject(target); canvas.focus(target); }
  }, () => { inlineEdit.resume(); if (noted) notes.resume(); });
}
// The open text keeps the focus and the selection.
get('add-reference').addEventListener('mousedown', event => event.preventDefault());

/** The object of a slide, selected, or the slide alone. The notes and the reading text have a field of their own. */
function goToObject(slide, object) {
  goToSlide(slide);
  if (!object) return;
  const found = currentSlide().objects.find(item => item.id === object);
  if (found && !isLectureOnSlide(found)) { notes.focus(isLectureReadingText(found) ? 'reading' : 'notes'); return; }
  selectObject(object);
  canvas.focus(object);
}
const checkDialog = createCheckDialog({ label, say, onGo: goToObject });

let seen = -1;
/** Goes to the next reference without a target. */
get('broken-references').addEventListener('click', () => {
  seen = (seen + 1) % numbers.broken.length;
  const { slideId: slide, objectId: object } = numbers.broken[seen];
  goToObject(slide, object);
});

function bindTitle(id, property) {
  const element = get(id);
  // In a layout the title can stay empty: its area is not presented.
  const optional = () => property === 'slide' && !!currentSlide().layout;
  element.addEventListener('input', () => {
    if (!element.value.trim() && !optional()) return;
    edit(draft => {
      if (property === 'lesson') draft.title = element.value;
      else setLectureTitle(changeSlide(draft), element.value);
    },
      { group: `title:${property}`, preserveFields: true });
  });
  element.addEventListener('blur', () => {
    editor.endGroup();
    if (element.value.trim() || optional()) return;
    element.value = property === 'lesson' ? lesson.title : currentSlide().title;
    say('error-empty', true);
  });
}

function reorder(offset, id = slideId) {
  if (selection.several(id)) { selection.move(offset); return; }
  const index = lesson.slides.findIndex(slide => slide.id === id);
  if (index === -1) return;
  if (index + offset < 0 || index + offset >= lesson.slides.length) return;
  edit(draft => { [draft.slides[index], draft.slides[index + offset]] = [draft.slides[index + offset], draft.slides[index]]; });
}

function moveSlide(id, index) {
  edit(draft => moveLectureSlides(draft, selection.chosen(id), index));
}
const selection = createSlideSelection({
  list: get('slide-list'), lesson: () => lesson, current: () => slideId, origin: () => origin, label,
  busy: () => inlineEdit.open || !!document.querySelector('dialog[open]'),
  /** Makes a slide the current one, without forgetting the others that are chosen. */
  show(id) {
    editor.endGroup();
    slideId = id;
    clearSelection();
    render();
    get('slide-list').querySelector(`[data-slide="${id}"]`)?.focus();
  },
  redraw() { renderSlides(); status(); },
  move(ids, index) { edit(draft => moveLectureSlides(draft, ids, index)); },
  duplicate(ids) {
    let added;
    if (edit(draft => { added = duplicateLectureSlides(draft, ids); })) chooseSlides(added);
  },
  paste(slides, options) {
    const after = lesson.slides.findLastIndex(slide => selection.ids().includes(slide.id));
    let added;
    if (edit(draft => { added = addLectureSlides(draft, slides, after + 1, options); })) chooseSlides(added);
  },
  remove: removeSlides,
});
/** The slides that arrive are the chosen ones, and the first is shown. */
function chooseSlides(ids) {
  goToSlide(ids[0]);
  selection.choose(ids);
  get('slide-list').querySelector(`[data-slide="${slideId}"]`)?.focus();
}
function removeSlides(ids) {
  const gone = lesson.slides.filter(slide => ids.includes(slide.id));
  const listed = gone.some(isReferencesSlide);
  if (!edit(draft => { for (const { id } of gone) removeLectureSlide(draft, id); })) return false;
  selection.clear();
  if (listed) say('references-off');
  themes.show(false);
  return true;
}
bindSlideSort(get('slide-list'), { onMove: moveSlide, chosen: id => selection.chosen(id), onHold: (id, at) => menus.slideAt(id, at) });
// The column of the slides is resized by its edge, and the miniatures follow.
const RAIL = { min: 130, def: 200, max: 440 };
const editorBox = document.querySelector('.editor');
const railBounds = () => ({ min: RAIL.min, max: Math.max(RAIL.min, Math.min(RAIL.max, editorBox.clientWidth - 420)) });
let railWidth = Number(storage.get('eevl-lecture-rail')) || null;
function setRail(width) {
  railWidth = width;
  if (width) editorBox.style.setProperty('--rail-width', `${Math.round(width)}px`);
  else editorBox.style.removeProperty('--rail-width');
}
setRail(railWidth);
bindSplitter({
  el: get('split-rail'), axis: 'x', sign: 1, container: editorBox, getBounds: railBounds,
  getSize: () => get('rail').offsetWidth || railWidth || RAIL.def,
  setSize(width, final) { setRail(width); if (final) storage.set('eevl-lecture-rail', String(Math.round(width))); },
  reset() { setRail(null); storage.set('eevl-lecture-rail', ''); },
});

function translate() {
  finder.translate();
  symbols.close();
  document.documentElement.lang = language;
  get('language').value = language;
  for (const element of document.querySelectorAll('[data-label]')) element.textContent = label(element.dataset.label);
  for (const element of document.querySelectorAll('[data-aria]')) {
    element.setAttribute('aria-label', label(element.dataset.aria));
    if (element.tagName === 'BUTTON') element.title = label(element.dataset.aria);
  }
  for (const element of document.querySelectorAll('textarea[data-placeholder]')) element.placeholder = label(element.dataset.placeholder);
  files.translate();
  render();
  // The shared offline button reads its texts again.
  document.dispatchEvent(new CustomEvent('languagechange'));
}

get('language').addEventListener('change', event => {
  language = event.target.value;
  storage.set('eevl-language', language);
  get('status').textContent = '';
  translate();
});
get('new-lesson').addEventListener('click', () => {
  if (!mayDiscard()) return;
  loadVersion++;
  install(themes.start(blank()), 'aula.html');
  themes.show(false);
  revealProperties();
  get('lesson-title').select();
});
get('open-lesson').addEventListener('click', async () => {
  if (!mayDiscard()) return;
  if (!window.showOpenFilePicker || location.protocol === 'file:') {
    get('lesson-file').click();
    return;
  }
  try {
    const [handle] = await window.showOpenFilePicker({ types: [{ description: 'HTML', accept: { 'text/html': ['.html', '.htm'] } }] });
    const version = ++loadVersion;
    await openFile(await handle.getFile(), handle, version);
  } catch (error) {
    if (error.name === 'SecurityError') get('lesson-file').click();
    else if (error.name !== 'AbortError') say('error-open', error);
  }
});
get('lesson-file').addEventListener('change', event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file) void openFile(file, null, ++loadVersion);
});
get('reference').addEventListener('click', openReference);
get('find').addEventListener('click', () => finder.open());
get('scorm-export').addEventListener('click', () => void exportScorm());
get('ai-guide').addEventListener('click', () => void copyAiGuide(loadAiGuide, say));
get('script-password').addEventListener('click', () => vault.open());
get('check-lesson').addEventListener('click', async () => {
  const model = lesson;
  const issues = await findIssues();
  if (model === lesson) checkDialog.open(model, issues);
});
get('organize').addEventListener('click', () => {
  get('grid-list').replaceChildren(...lesson.slides.map((slide, index) => slideItem(slide, index, true)));
  get('slide-grid').showModal();
});
get('close-grid').addEventListener('click', () => get('slide-grid').close());
get('save-lesson').addEventListener('click', save);
get('present').addEventListener('click', () => void present());
get('read').addEventListener('click', () => void present({ reading: true }));
// One item with the two PDFs in a panel beside it (the menu of the page, with the item at its left edge).
get('pdf-export').addEventListener('click', () => {
  const button = get('pdf-export'), box = button.getBoundingClientRect();
  button.setAttribute('aria-expanded', 'true');
  openContextMenu({ x: box.right, y: box.top, label: label('pdf-export'), returnFocus: button, onClose: () => button.setAttribute('aria-expanded', 'false'),
    items: [['slides', 'slides'], ['reading', 'reading']].map(([id, kind]) => ({ id: `pdf-${id}`, label: label(`pdf-${id}`), onSelect: () => { toolbar.closeMenus(); void exportPdf(kind); } })) });
});
get('theme').addEventListener('click', () => { if (get('theme').getAttribute('aria-pressed') === 'true') toolbar.showPanel('inspector', true); });
get('undo').addEventListener('click', () => { editor.undo(); render(); });
get('redo').addEventListener('click', () => { editor.redo(); render(); });
function addSlide(layout = lastLayout) {
  const index = lesson.slides.indexOf(currentSlide());
  editor.endGroup();
  lastLayout = layout;
  clearSelection();
  // After the current one, as in the other presentation editors.
  edit(draft => { slideId = addLectureSlide(draft, layout, index + 1); });
  themes.show(false);
  get('workspace').scrollTo(0, 0);
  if (!LECTURE_LAYOUTS[layout].title) { get('workspace').focus({ preventScroll: true }); return; }
  revealProperties();
  get('slide-title').select();
}

/** Changes the layout of the current slide in one step of the history. */
function changeLayout(layout) {
  editor.endGroup();
  lastLayout = layout;
  edit(draft => applyLectureLayout(draft, slideId, layout, { originY: canvas.originY(), heightOf: canvas.naturalHeight }));
  inspector();
}

/** From a menu the gallery opens over the slide. From a button, below it. */
function openGallery(change, anchor = null) {
  const box = get('sheet').getBoundingClientRect();
  gallery.open({
    anchor, x: box.x + 24, y: box.y + 24, title: label(change ? 'change-layout' : 'choose-layout'), current: change ? currentSlide().layout ?? '' : null,
    returnFocus: anchor ?? get('workspace'), onChoose: change ? changeLayout : addSlide,
  });
}
get('add-blank').append(layoutPreview('blank'));
get('add-slide').addEventListener('click', () => addSlide());
get('add-after').addEventListener('click', () => addSlide());
get('add-blank').addEventListener('click', () => addSlide('blank'));
for (const [id, change] of [['choose-layout', false], ['change-layout', true]]) get(id).addEventListener('click', event => {
  if (isFloatingOf(event.currentTarget)) closeFloating();
  else openGallery(change, event.currentTarget);
});
get('earlier').addEventListener('click', () => reorder(-1));
get('later').addEventListener('click', () => reorder(1));
function deleteSlide() {
  if (!selection.remove()) return false;
  get('slide-title').focus();
  return true;
}
get('delete-slide').addEventListener('click', deleteSlide);
/**
 * The buttons of the lists change the lines of the text that is open or of the selected box. Without a box, they start one:
 * a list is not an object of its own.
 */
function setList(type) {
  if (inlineEdit.listType !== undefined) { inlineEdit.list(type); return; }
  if (listType() !== undefined) {
    const id = objectId;
    editor.endGroup();
    if (edit(draft => { toggleBoxList(changeObject(draft, id).content, type); })) canvas.focus(id);
    return;
  }
  if (writeInArea(type)) return;
  addObject('texto', lectureTextBox([{ tag: type, attrs: {}, children: [{ tag: 'li', attrs: {}, children: [label('added-item')] }] }]));
}
// The open text keeps the focus and the selection.
for (const id of ['add-list', 'add-numbered']) get(id).addEventListener('mousedown', event => { if (inlineEdit.listType !== undefined) event.preventDefault(); });
get('add-equation').addEventListener('mousedown', event => { if (inlineEdit.rich) event.preventDefault(); });
const paragraph = (...children) => ({ tag: 'p', attrs: {}, children });
function addShape({ attrs, width, height }) {
  const { objects } = currentSlide();
  const step = objects.filter(({ content }) => isLectureShape(content)).length % 8 * 24;
  const layer = Math.max(0, ...objects.map(({ layout }) => layout?.layer ?? 0));
  addObject(isLectureLine(attrs['data-shape']) ? 'seta' : 'forma', { tag: 'div', attrs: { ...attrs }, children: [] }, slideId, { x: 280 + step, y: 120 + step, width, height, layer });
}
/** A table goes to the empty area of the slide or to the end of its objects, ready to be written from the first cell. */
function addTable(rows, columns) {
  const content = newLectureTable(rows, columns);
  const area = freeArea(false);
  const id = area ?? nextLectureId(lesson, 'tabela');
  editor.endGroup();
  if (!edit(draft => {
    const { objects } = changeSlide(draft);
    if (area) objects.find(object => object.id === area).content = content;
    else objects.push({ id, content });
  }, { group: `add:${id}` })) return;
  if (!area) keepApart(id, `add:${id}`);
  themes.show(false);
  editText(id, null);
}
/** Opens a gallery below its button or, from the menu of the slide, where the menu was. On a narrow screen the button is in a menu that closes. */
function openInsert(open, id, onChoose, at) {
  const button = get(id);
  const anchor = at === undefined ? toolbar.compact ? get('insert-menu') : button : null;
  if (anchor && isFloatingOf(anchor)) { closeFloating(); return; }
  const box = get('sheet').getBoundingClientRect();
  open({ label, onChoose, anchor, expands: anchor === button ? button : null, returnFocus: anchor ?? get('workspace'), ...(anchor ? {} : at ?? { x: box.x + 24, y: box.y + 24 }) });
}
/** The same insertions in the toolbar and in the menu of the slide, which gives the point where it was opened, or null. */
const insertions = {
  text: () => { if (!writeInArea()) addObject('texto', lectureTextBox([paragraph(label('added-text'))])); },
  list: () => setList('ul'),
  numbered: () => setList('ol'),
  equation: () => { if (!inlineEdit.math()) addObject('equacao', lectureTextBox([paragraph(
    { tag: 'code', attrs: { 'data-math': 'display' }, children: ['v(t) = V_0\\, e^{-t/\\tau}'] },
  )])); },
  code: () => addObject('codigo', { tag: 'pre', attrs: {}, children: [
    { tag: 'code', attrs: {}, children: [label('added-code')] },
  ] }),
  shape: at => openInsert(openShapeGallery, 'add-shape', addShape, at),
  arrow: at => openInsert(place => openShapeGallery({ ...place, groups: ['lines'] }), 'add-arrow', addShape, at),
  table: at => openInsert(openTableGrid, 'add-table', addTable, at),
  reference: () => openReferences(),
  image: () => get('image-file').click(),
  app: () => void appDialog.open(content => addObject(isLectureApp(content) ? 'aplicativo' : 'link', content)),
  question() { selectObject([]); questionDialog.open(null, content => addObject('questao', content)); },
};
for (const [kind, insert] of Object.entries(insertions)) get(`add-${kind}`).addEventListener('click', () => insert());
get('image-file').addEventListener('change', event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file) void addImage(file);
});
async function addImage(file) {
  const version = loadVersion;
  const slide = slideId;
  try {
    const { src, removed } = await readLectureImage(file);
    if (version !== loadVersion) return;
    addObject('imagem', { tag: 'img', attrs: { src, alt: '' }, children: [] }, slide);
    if (removed) say('svg-cleaned');
  } catch (error) { if (version === loadVersion) say('error-image', error); }
}

let simPanelView = null;
const simPanel = () => (simPanelView ??= createSimPanel({
  label, lesson: () => lesson, edit: (...change) => edit(...change), changeObject, endGroup: () => editor.endGroup(),
  setup: (simulation, parts, onSave) => simSetup.open(simulation, parts, onSave),
  // The circuit of a model of FastSim, as the Files tab draws a file.
  draw: async ({ id, app, state }) => {
    if (app !== 'fast-sim') throw new Error();
    return (await readCircuitDrawing(state.model, { name: `${id}.evlm`, kind: 'fastsim', lang: language })).src;
  },
  status: (key, error) => say(key, error),
  /** A new part beside another one of the same simulation, on the slide that has it. */
  add(content, near) {
    const { rotation: _turned, ...layout } = canvas.layoutOf(near);
    addObject('parte', content, slideId, { ...layout, x: layout.x + 24, y: layout.y + 24 });
  },
}));

const files = createFilesPanel({
  label, language: () => language, state: () => ({ lesson, slideId, version: origin }), say, edit: (...change) => edit(...change), endGroup: () => editor.endGroup(), canvas,
  freeArea: slide => freeArea(false, slide), onAdded: id => showNew(id, false), busy: () => inlineEdit.open || !!document.querySelector('dialog[open]'),
});

function removeFrom(draft, ids) {
  const slide = changeSlide(draft);
  if (slide.objects.some(({ id, generated }) => generated && ids.includes(id))) setLectureNumbering(draft, 'references', 'hidden');
  if (ids.includes(TITLE)) removeLectureTitle(slide, canvas.originY());
  slide.objects = slide.objects.filter(({ id }) => !ids.includes(id));
}

function removeObjects() {
  const ids = objectIds;
  if (edit(draft => removeFrom(draft, ids))) get('workspace').focus({ preventScroll: true });
}

/** The selected objects, to be copied. The copy of a title is a subheading: a slide has only one title. */
function copyOf() {
  const slide = currentSlide();
  // A part of a simulation, or its drawing, takes its simulation along: it may be pasted after it was cut, or in another lesson.
  const objects = slide.objects.filter(({ id }) => objectIds.includes(id)).map(object => lectureSimulationIdOf(object.content) !== null
    ? { ...object, simulation: structuredClone(lectureSimulationOf(lesson, lectureSimulationIdOf(object.content))) }
    // And a question with a hidden script, the lock of the password that opens it.
    : isLectureSealed(object.content) ? { ...object, scriptLock: { ...lesson.scriptLock } } : object);
  if (!objectIds.includes(TITLE) || !slide.title) return objects;
  const { x, y, ...rest } = canvas.layoutOf(TITLE);
  // Beside the title, and not exactly over it. With others, all of them are put beside.
  const step = objects.some(({ layout }) => layout) ? 0 : 16;
  // Its id is one of no object of the lesson, so that the copies of the two never share one.
  return [...objects, { id: nextLectureId(lesson, 'titulo'), content: lectureTextBox([{ tag: 'h3', attrs: {}, children: [slide.title] }]), layout: { ...rest, x: x + step, y: y + step } }];
}

function addCopies(sources, after = null, foreign = false) {
  if (!sources.length) return;
  let ids;
  if (!edit(draft => { ids = addLectureCopies(draft, slideId, sources, after, { foreign }); })) return;
  themes.show(false);
  selectObject(ids);
  canvas.focus(objectIds[0]);
}
const duplicate = () => addCopies(copyOf(), objectIds.findLast(id => id !== TITLE));

/** Changes the layout of the selected objects. In the flow, they start from the place where they are. */
function placeObjects(change, options) {
  const items = titleLast(objectIds.map(id => ({ id, layout: change(canvas.layoutOf(id)) })));
  if (edit(draft => { for (const { id, layout } of items) changeObject(draft, id).layout = layout; }, options) && !options?.preserveFields) canvas.focus(objectIds[0]);
}
/** One object by its own box, and several by the box around them. */
function centerObjects(axis) {
  const box = lectureUnion(objectIds.map(canvas.layoutOf));
  const shift = centerLectureLayout(box, { ...canvas.slideArea(), height: 540 }, axis)[axis] - box[axis];
  placeObjects(layout => ({ ...layout, [axis]: Math.round((layout[axis] + shift) * 100) / 100 }));
}

/** The selected objects as they take part in an alignment: the objects of a group move together. */
function alignItems() {
  const { objects } = currentSlide();
  // A group and an object may have the same name: each kind of unit has a prefix of its own.
  return objectIds.map(id => {
    const group = objects.find(object => object.id === id)?.group;
    return { id, unit: group ? `group:${group}` : `object:${id}`, box: lectureBounds(canvas.layoutOf(id)) };
  });
}
/** How many units there are to align: none or one gives nothing to do. */
const alignUnits = () => new Set(alignItems().map(({ unit }) => unit)).size;
function alignObjects(where) {
  const shifts = alignLectureBoxes(alignItems(), where);
  if (!shifts.size) return;
  const round = value => Math.round(value * 100) / 100;
  // All of them get a layout, so that the ones that stay do not move with the flow.
  const layouts = new Map(objectIds.map(id => {
    const layout = canvas.layoutOf(id);
    return [id, { ...layout, x: round(layout.x + shifts.get(id).x), y: round(layout.y + shifts.get(id).y) }];
  }));
  editor.endGroup();
  if (edit(draft => { for (const { id } of titleLast(objectIds.map(id => ({ id })))) changeObject(draft, id).layout = layouts.get(id); })) canvas.focus(objectIds[0]);
}

function newLayers(where) {
  const own = objectIds.map(id => lectureBounds(canvas.layoutOf(id)));
  const slide = currentSlide();
  // The title takes part when it is one of those that move. In the flow it has no layer.
  const titled = objectIds.includes(TITLE) && !!slide.layout;
  const ids = objectIds.filter(id => id !== TITLE || titled);
  const objects = slide.objects.filter(object => ids.includes(object.id) || (!isLecturePlaceholder(object) && isLectureOnSlide(object)));
  return arrangeLectureObjects(titled ? [titleOf(slide), ...objects] : objects, ids, where, id => {
    const box = lectureBounds(canvas.layoutOf(id));
    return own.some(item => box.x < item.x + item.width && item.x < box.x + box.width && box.y < item.y + item.height && item.y < box.y + box.height);
  });
}

function arrange(where) {
  const layers = newLayers(where);
  if (!layers) return;
  // An object in the flow has no layer. It stays where it is, now with a layout.
  const layouts = new Map(Array.from(layers, ([at, layer]) => [at, { ...canvas.layoutOf(at), layer }]));
  if (edit(draft => { for (const [at, layout] of layouts) changeObject(draft, at).layout = layout; })) canvas.focus(objectIds[0]);
}

/** Changes the cells of the selected table. `change(content, [from, to])` returns the new place of the selected cell. */
function changeCells(change) {
  inlineEdit.close();
  const [id, from, to] = [objectId, cellPath, cellEnd ?? cellPath];
  let cell = from;
  editor.endGroup();
  cellPath = cellEnd = null;
  edit(draft => { cell = change(changeObject(draft, id).content, [from, to]); });
  selectObject(id, cell);
  canvas.focus(id);
}
const changeTable = action => changeCells((content, [from, to]) => editLectureTable(content, from, action, to));
function joinCells() {
  const heights = canvas.heightsOf(objectId);
  changeCells((content, [from, to]) => mergeLectureCells(content, from, to, heights));
}
function splitCells() { changeCells((content, [from, to]) => splitLectureCells(content, from, to)); }
/** Takes the text of the chosen cells. The table is deleted when it is chosen as a whole. */
function clearCells() {
  const [id, from, to] = [objectId, cellPath, cellEnd ?? cellPath];
  editor.endGroup();
  edit(draft => { for (const cell of lectureCellsIn(changeObject(draft, id).content, from, 'cell', to)) cell.children = []; });
  canvas.focus(id);
}

const clipboard = createObjectClipboard({
  selected: copyOf,
  textOf: () => objectIds.map(id => get('sheet').querySelector(`[data-object="${id}"]`)?.innerText ?? '').filter(Boolean).join('\n'),
  busy: () => inlineEdit.open || !!document.querySelector('dialog[open]'),
  onStage, remove: removeObjects, paste: (objects, foreign) => addCopies(objects, null, foreign), origin: () => origin,
  pasteText(text) {
    const content = lectureTextBox(text.split(/\r\n?|\n/).map(line => paragraph(...(line ? [line] : []))));
    const target = currentObject();
    if (!target || target.id === TITLE || !isLecturePlaceholder(target) || !fillArea(content)) addCopies([{ id: 'texto', content }]);
  },
  pasteImage: file => void addImage(file),
});

function openBackground() {
  const [slide, version] = [slideId, loadVersion];
  const theme = themes.resolve(currentSlide());
  backgroundDialog.open(theme, lectureBackgroundImage(lesson, theme), (choice, all) => {
    if (version !== loadVersion) return;
    edit(draft => setLectureBackground(draft, choice, { slideId: all ? null : slide, defaults: themes.defaults() }));
    get('workspace').focus({ preventScroll: true });
  });
}
get('open-background').addEventListener('click', openBackground);

/** Place that the layout of the slide gives to the title or to an object in an area. */
function placeInLayout(object) {
  const slide = currentSlide();
  if (object.id !== TITLE) return lectureAreaLayout(slide, object.id);
  const box = slide.layout && LECTURE_LAYOUTS[slide.layout].title;
  return box ? lectureLayoutBox(box, slide.titleLayout?.layer) : null;
}

function canBeAutomatic(object) {
  if (!object.layout || object.group || isLectureShape(object.content)) return false;
  const place = placeInLayout(object);
  return place ? JSON.stringify(place) !== JSON.stringify(object.layout) : object.id !== TITLE && !isLecturePlaceholder(object);
}

/** What the menus of one object and of several have in common. */
const shared = () => ({
  full: clipboard.full, paintable: !!selectedFormat(), painted: !!copied, appear: appearState(), groupProblem: groupProblem(), grouped: canUngroup(), reading: inReading(),
  orders: objectIds.length ? Object.fromEntries(['front', 'forward', 'backward', 'back'].map(where => [where, !!newLayers(where)])) : {},
});
const menus = createMenus({
  workspace: get('workspace'), slideList: get('slide-list'), sheet: get('sheet'), rulers: [get('ruler-x'), get('ruler-y')], label,
  actions: {
    view: () => ({ rulers: view.rulers, guides: view.guides, any: rulers.any }),
    toggle: name => toggleView(name),
    guideAt: element => rulers.guideAt(element),
    addGuide: axis => rulers.add(axis),
    removeGuide: ({ axis, at }) => rulers.remove(axis, at),
    clearGuides: () => rulers.clear(),
    /** Selects what is under the menu, and says what can be done with it. */
    point(target, cell) {
      canvas.release();
      editor.endGroup();
      const over = target.dataset.object ?? null;
      // The menu over one of several selected objects, or over a group, is for all of them.
      const several = objectIds.length > 1 && (target.matches('.selection') || objectIds.includes(over));
      const unit = over && !several ? canvas.unitOf(over) : [];
      if (several || unit.length > 1) {
        themes.show(false);
        if (!several) selectObject(unit);
        return { several: true, align: alignUnits() > 1, ...shared(), element: get('sheet').querySelector(`[data-object="${objectIds[0]}"]`) };
      }
      const id = over ?? (target.matches('.selection') ? objectId : null);
      const path = cell ? JSON.parse(cell.dataset.cell) : target.matches('.selection') ? cellPath : null;
      if (id) themes.show(false);
      // The menu over one of several chosen cells is for all of them.
      const inside = cellEnd && path && id === objectId && lectureArea(currentObject().content, cellPath, cellEnd).cells.some(item => item.path.join() === path.join());
      const end = inside ? cellEnd : null;
      selectObject(id, inside ? cellPath : path, end);
      const object = currentObject();
      const state = { object, cell: cellPath, end, ...shared(), single: isOnlySlide(), generated: isReferencesSlide(currentSlide()), slide: slideId, skip: Boolean(currentSlide().skip) };
      if (!object) return state;
      const picture = pictureOf(object.content);
      return {
        ...state,
        element: get('sheet').querySelector(`[data-object="${id}"]`),
        app: isLectureApp(object.content),
        question: isLectureQuestion(object.content),
        text: object.content.tag !== 'img' && !isLectureApp(object.content) && !isLectureSimPart(object.content) && !isLectureQuestion(object.content) && (object.content.tag !== 'table' || (!!path && !end)),
        reference: !end && takesReference(object, path),
        numbered: loneDisplay(object) ? Object.hasOwn(loneDisplay(object).attrs, 'data-number') : undefined,
        croppable: picture?.attrs.src.startsWith('data:'),
        automatic: canBeAutomatic(object),
        empty: isLecturePlaceholder(object),
        list: listType(),
      };
    },
    editText: () => editText(objectId, cellPath),
    reference: () => openReferences(),
    numberEquation,
    toggleReading: () => { const id = objectId; toggleReading(); canvas.focus(id); },
    numbering: () => numbering.open(),
    section: () => numbering.open('numbers', { section: true }),
    list: setList,
    cut() { clipboard.copy(); removeObjects(); },
    copy: clipboard.copy,
    copyFormat,
    pasteFormat,
    appear: value => { const id = objectId; setAppear(value); canvas.focus(id); },
    paste: clipboard.paste,
    duplicate,
    remove: removeObjects,
    group: groupSelection,
    ungroup: ungroupSelection,
    pickMore() { canvas.pickMore(); if (toolbar.compact) toolbar.showPanel('inspector', false); say('pick-more'); },
    arrange,
    openAlign() {
      const button = get('context-bar').querySelector('[data-context="align"]');
      if (button.getClientRects().length) { button.click(); return; }
      // A narrow window has no bar above the slide: the options open at the selection.
      const element = get('sheet').querySelector(`[data-object="${objectIds[0]}"]`);
      const { x, bottom } = element.getBoundingClientRect();
      contextBar().openAlign({ x, y: bottom, returnFocus: element, distribute: alignUnits() > 2 });
    },
    center: centerObjects,
    automatic() {
      const id = objectId;
      const place = placeInLayout(currentObject());
      if (edit(draft => {
        if (place) changeObject(draft, id).layout = place;
        else delete changeObject(draft, id).layout;
      })) canvas.focus(id);
    },
    crop: () => openCrop(currentObject()),
    changeApp: () => changeApp(currentObject()),
    table: changeTable,
    joinCells,
    splitCells,
    properties: showProperties,
    insert: (kind, at) => insertions[kind](at),
    go(id) {
      if (id !== slideId) selection.several(id) ? selection.show(id) : goToSlide(id);
      const several = selection.ids().length > 1;
      return {
        several, up: selection.canMove(-1), down: selection.canMove(1), single: !selection.canRemove(),
        generated: !several && isReferencesSlide(currentSlide()), full: selection.full,
        hidden: lesson.slides.filter(slide => selection.ids().includes(slide.id)).every(slide => slide.skip),
      };
    },
    newSlide: addSlide,
    chooseSlide: () => openGallery(false),
    layout: () => openGallery(true),
    duplicateSlide: () => selection.duplicate(),
    copySlides: () => selection.copy(),
    cutSlides: () => selection.cut(),
    pasteSlides: () => selection.paste(),
    pickSlides() { selection.pickMore(); say('pick-slides'); },
    deleteSlide,
    moveSlide: offset => reorder(offset),
    /** Hides the chosen slides from the presentation, or shows them again. */
    skipSlides(skip, ids = selection.ids()) {
      edit(draft => { for (const slide of draft.slides.filter(({ id }) => ids.includes(id))) if (skip) slide.skip = true; else delete slide.skip; });
    },
    background: openBackground,
    theme() { themes.show(true); toolbar.showPanel('inspector', true); get('theme-base').focus(); },
  },
});

bindTitle('lesson-title', 'lesson');
bindTitle('slide-title', 'slide');
document.addEventListener('keydown', event => {
  // As in PowerPoint: F5 starts at the first slide, Shift+F5 at the current one.
  if (event.key === 'F5' && !event.ctrlKey && !event.metaKey && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    void present({ fromStart: !event.shiftKey });
    return;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && objectIds.length && onStage()
    && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    if (cellPath) clearCells();
    else removeObjects();
    return;
  }
  if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 'm' && !event.shiftKey && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    document.activeElement?.blur();
    addSlide();
    return;
  }
  const list = listOfKey(event);
  if (list && listType() !== undefined && onStage()) {
    event.preventDefault();
    setList(list);
    return;
  }
  const side = alignOfKey(event);
  if (side && objectId && onStage() && !['img', 'pre'].includes(currentObject().content.tag)) {
    event.preventDefault();
    const id = objectId;
    if (changeStyle(content => setLectureAlign(content, side))) canvas.focus(id);
    return;
  }
  if (key === 'd' && !event.shiftKey && objectIds.length && onStage()) {
    event.preventDefault();
    duplicate();
    return;
  }
  if (key === 'g' && onStage()) {
    event.preventDefault();
    if (event.shiftKey) ungroupSelection();
    else groupSelection();
    return;
  }
  if (key === 'a' && !event.shiftKey && onStage()) {
    event.preventDefault();
    selectAll();
    return;
  }
  if (key === 's') { event.preventDefault(); void save(); return; }
  // Ctrl+F and Ctrl+H, as in the presentation programs: the text is in the slides, not only in the one that the browser shows.
  if ((key === 'f' || key === 'h') && !event.shiftKey && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    finder.open();
    return;
  }
  if (document.activeElement?.closest('input, textarea, select')) return;
  if (key === 'z' || key === 'y') {
    event.preventDefault();
    if (key === 'y' || event.shiftKey) editor.redo();
    else editor.undo();
    render();
    numbering.refresh();
    if (objectIds.length) canvas.focus(objectIds[0]);
  }
});
translate();
install(themes.start(blank()), 'aula.html');
// As in the other applications: the site worker and, beside the language, the button that keeps the editor offline
// (assets/js/offline.js, package "lecture" of data/offline-manifest.json). The single-file editor opens from file:// and has neither.
if (location.protocol.startsWith('http')) {
  void registerPWA();
  setupOfflineButton({ before: get('language'), translate: labelWith });
}

// Presenter mode (presenter.js): projection and annotation screen. The projection shows only the lesson, as the students see it, and
// follows the changes made here; the annotation screen adds the next slide and the notes. It needs the windows of a served page; the
// single-file editor (file://) hides the button.
const miniature = { lesson: null, index: -1, thumb: null };
/** The notes with their numbers and drawings. Asked on every update too: kept while the lesson is the same and has all its equations. */
const noted = { model: null, index: -1, parts: [] };
function noteParts(index, model = lesson) {
  if (!model.slides[index]) return [];
  if (noted.model !== model || noted.index !== index) {
    const note = lectureNote(model.slides[index]);
    const parts = note ? lectureNoteParts(resolveLectureNode(note.content, model === lesson ? numbers : lectureNumbers(model)), math.get) : [];
    Object.assign(noted, { model: JSON.stringify(parts).includes('"svg":null') ? null : model, index, parts });
  }
  return noted.parts;
}
const presenter = location.protocol.startsWith('http') ? createLecturePresenter({
  button: get('presenter-btn'), presentation, announce: text => { get('status').textContent = text; },
  deck: {
    // `lesson` is the model as last drawn: the same object until the next change (editor.model is a new copy at each read).
    model: () => lesson,
    equations: model => math.all(model),
    current: () => lesson.slides.findIndex(slide => slide.id === slideId),
    slides: () => lesson.slides,
    // Of the lesson on the projection, which can be behind the editor for a moment after a change.
    title: (index, model = lesson) => model.slides[index]?.title || `${label('slide')} ${index + 1}`,
    notes: noteParts,
    // Asked on every update of the projection: the same miniature while the lesson does not change.
    miniature(index) {
      if (miniature.lesson !== lesson || miniature.index !== index) {
        const slide = lesson.slides[index], theme = themes.resolve(slide);
        const thumb = thumbnails(resolveLectureSlide(lesson, index, numbers), theme, lectureBackgroundImage(lesson, theme), 'presenter');
        paintTheme(thumb, theme);
        Object.assign(miniature, { lesson, index, thumb });
      }
      return miniature.thumb;
    },
  },
}) : null;
if (!presenter) get('presenter-btn').hidden = true;
// Same name as in FastSim, for the browser checks.
window.__presenterHost = presenter;
get('status').textContent = '';
// Tells the shared loading bar (assets/js/ui/page-loading.js) that the editor is ready.
document.documentElement.dataset.ready = '1';
// Examples open by address too, as in the other EEVL applications.
if (new URLSearchParams(location.search).get('example') === 'sistemas-arquivos') void openReference();

// Zoom of the slide: by the buttons at the bottom, by Ctrl+Alt with +, - or 0, and by Ctrl and the wheel over the slide.
get('zoom-out').addEventListener('click', () => canvas.stepZoom(-1));
get('zoom-in').addEventListener('click', () => canvas.stepZoom(1));
get('zoom-fit').addEventListener('click', () => canvas.setZoom(null));
document.addEventListener('keydown', event => {
  if (!event.altKey || (!event.ctrlKey && !event.metaKey) || document.querySelector('dialog[open]')) return;
  const action = { Equal: 1, NumpadAdd: 1, Minus: -1, NumpadSubtract: -1, Digit0: 0, Numpad0: 0 }[event.code];
  if (action === undefined) return;
  event.preventDefault();
  if (action) canvas.stepZoom(action);
  else canvas.setZoom(null);
});
// A pinch on a touch pad arrives as Ctrl and the wheel too. Outside the slide the browser zooms the page as always.
get('workspace').addEventListener('wheel', event => {
  if ((!event.ctrlKey && !event.metaKey) || !event.deltaY) return;
  event.preventDefault();
  canvas.stepZoom(-Math.sign(event.deltaY));
}, { passive: false });
