import {
  closeRawUnits, closeTypedDollar, closeTypedLiteral, deleteRichEdge, deleteRichRange, fontMarks, indentRichLines, insertRichBreak, insertRichLines, insertRichMath, insertRichReference, insertRichText, insertRichUnits, isLectureBreak,
  lectureUnits, openRichNode, richFontAt, richMarksAt, richPlainText, richPointOrder, richSelection, richTypeAt, richWordAt, setRichAlign, setRichFont, setRichMath, splitRichLine, startTypedList, toggleRichList, toggleRichMark,
} from '../../assets/js/lecture/rich-text.js';
import { isLectureReference } from '../../assets/js/lecture/numbering.js';
import { placeLectureMath } from '../../assets/js/lecture/math.js';
import { LECTURE_FONT_KEYS } from '../../assets/js/lecture/font.js';
import { isLectureList } from '../../assets/js/lecture/text.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';
import { alignOfKey, createAlignChoice, createColorChoice, createFontChoice } from './font-choice.js';

export const RICH_MARKS = ['strong', 'em', 'u', 's'];
const TAGS = { STRONG: 'strong', B: 'strong', EM: 'em', I: 'em', U: 'u', S: 's', STRIKE: 's', DEL: 's', SUB: 'sub', SUP: 'sup' };
const FORMATS = { formatBold: 'strong', formatItalic: 'em', formatUnderline: 'u', formatStrikeThrough: 's', formatSubscript: 'sub', formatSuperscript: 'sup' };
export const LIST_ACTIONS = [['ul', 'list-ul'], ['ol', 'list-ol'], ['outdent', 'outdent'], ['indent', 'indent']];
const TYPING_PAUSE = 1200;
/** The copied lines, with their equations and references. Another program only receives the text. */
const TYPE = 'application/x-eevl-lecture-text';

/** Shortcut of a mark, in the standard of the text editors. */
export function markOfKey(event) {
  if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey) return event.code === 'Digit5' ? 's' : null;
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (event.shiftKey) return key === 'x' ? 's' : null;
  return { b: 'strong', i: 'em', u: 'u' }[key] ?? null;
}

/** Shortcut of a list, as in Google Docs: Ctrl+Shift+8 for bullets and Ctrl+Shift+7 for numbers. */
export function listOfKey(event) {
  return (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey ? { Digit7: 'ol', Digit8: 'ul' }[event.code] ?? null : null;
}

/**
 * Editable text that already looks formatted. The page only types and moves the caret: marks, lines, deletion and paste
 * change the units of rich-text.js, which are shown again here. Nothing is read as HTML.
 * `references` is the numbering of the lesson: read(id), the text and state of a reference; number(id), of an equation; open(id), to choose
 * a target; newId(), for an equation; pack(lines) and unpack(text), for the clipboard.
 */
export function createRichEdit({ label, math, references, onChange: write, onMove, onState, onMath, bindSymbols }) {
  const host = makeElement('div', 'rich-edit');
  host.contentEditable = 'true';
  host.setAttribute('role', 'textbox');
  host.setAttribute('aria-multiline', 'true');
  const bar = makeElement('div', 'rich-bar');
  bar.setAttribute('role', 'toolbar');
  let state = null;
  // Marks chosen with the caret in the text, for what is typed next.
  let pending = null;
  let nodes = [];
  let links = [];
  let undo = [];
  let redo = [];
  let typed = 0;
  let lastKind = null;
  let composing = null;
  // The text and its selection while a window over the page has the focus.
  let held = null;

  function onChange(lines, box) {
    write(lines, box);
    renumber();
  }
  /** The numbers follow what was written here, also in the equations and references that were already in the text. */
  function renumber() {
    for (const element of host.querySelectorAll('[data-atom]')) paintNumber(element, nodes[element.dataset.atom]);
  }
  function paintNumber(element, node) {
    if (isLectureReference(node)) {
      const { text, missing } = references.read(node.attrs['data-ref']);
      if (element.textContent !== text) element.textContent = text;
      element.toggleAttribute('data-missing', missing);
      element.title = label(missing ? 'ref-missing' : 'ref-open');
      return;
    }
    const number = Object.hasOwn(node.attrs, 'data-number') ? references.number(node.attrs.id) : '';
    if (number) element.dataset.number = number;
    else delete element.dataset.number;
  }

  // Units on the page.
  function atomOf(unit) {
    const reference = isLectureReference(unit.node);
    const element = makeElement(reference ? 'span' : unit.node.tag, '', unit.node.children.join(''));
    element.contentEditable = 'false';
    element.dataset.atom = String(nodes.push(unit.node) - 1);
    paintNumber(element, unit.node);
    if (reference) { element.dataset.ref = unit.node.attrs['data-ref']; return element; }
    element.title = label('rich-open');
    const mode = unit.node.attrs['data-math'];
    if (!mode) return element;
    element.dataset.math = mode;
    const latex = unit.node.children.join('');
    const show = result => {
      if (result.svg) placeLectureMath(element, result);
      else element.dataset.mathError = '';
    };
    const ready = latex.trim() ? math.get(latex, mode) : null;
    if (ready) show(ready);
    else if (latex.trim()) void math.request({ latex, mode }).then(result => { if (element.isConnected) { show(result); onMove(); } });
    return element;
  }

  function writeUnits(parent, units) {
    for (let at = 0; at < units.length;) {
      const first = units[at];
      let end = at + 1;
      const key = JSON.stringify([first.marks, first.raw, first.literal]);
      if (!first.node) while (units[end] && !units[end].node && JSON.stringify([units[end].marks, units[end].raw, units[end].literal]) === key) end++;
      let element = isLectureBreak(first) ? makeElement('br') : first.node ? atomOf(first)
        : document.createTextNode(units.slice(at, end).map(({ text }) => text).join(''));
      const wrap = outer => { outer.append(element); element = outer; };
      if (first.raw) {
        wrap(makeElement('span'));
        element.dataset.raw = String(first.raw);
      }
      if (first.literal) {
        wrap(makeElement('span'));
        element.dataset.literal = '';
      }
      for (const mark of first.marks.toReversed()) {
        const key = LECTURE_FONT_KEYS.find(name => mark.startsWith(`${name}:`));
        if (!key && !mark.startsWith('a:')) { wrap(makeElement(mark)); continue; }
        wrap(makeElement('span'));
        if (key) { element.dataset[key] = mark.slice(key.length + 1); continue; }
        element.dataset.link = String(links.push(mark) - 1);
      }
      parent.append(element);
      at = end;
    }
    // The last line break of a block is not shown, so one more keeps the caret visible after a break or an equation.
    const last = units.at(-1);
    if (!last || isLectureBreak(last) || (last.node && last.node.attrs['data-math'] !== 'display')) parent.append(makeElement('br'));
  }

  function render() {
    nodes = [];
    links = [];
    if (!state.lines[0].type) {
      host.replaceChildren();
      writeUnits(host, state.lines[0].units);
      return;
    }
    const blocks = [];
    const lists = [];
    let items = [];
    for (const { depth, type, units, align } of state.lines) {
      if (!isLectureList(type)) {
        lists.length = items.length = 0;
        blocks.push(makeElement(type));
        if (align) blocks.at(-1).dataset.align = align;
        writeUnits(blocks.at(-1), units);
        continue;
      }
      items = items.slice(0, depth);
      lists.length = Math.min(lists.length, depth + 1);
      if (!lists[depth] || lists[depth].localName !== type) {
        lists[depth] = makeElement(type);
        if (depth) items[depth - 1].append(lists[depth]);
        else blocks.push(lists[depth]);
      }
      items[depth] = makeElement('li');
      // Without one of its own, an item would take the alignment of the item above it.
      if (align || items.slice(0, depth).some(item => item.dataset.align)) items[depth].dataset.align = align ?? 'left';
      writeUnits(items[depth], units);
      lists[depth].append(items[depth]);
    }
    host.replaceChildren(...blocks);
  }

  // From the page to units and points.
  const lineElements = () => {
    const lines = [...host.querySelectorAll('p, h3, li')];
    return lines.length ? lines : [host];
  };
  function leavesOf(line) {
    const leaves = [];
    const visit = parent => {
      for (const child of parent.childNodes) {
        if (child.nodeType === 3) { if (child.data) leaves.push(child); }
        else if (child.nodeName === 'BR' || child.dataset?.atom) leaves.push(child);
        else if (child.nodeName !== 'UL' && child.nodeName !== 'OL') visit(child);
      }
    };
    visit(line);
    if (leaves.at(-1)?.nodeName === 'BR') leaves.pop();
    return leaves;
  }
  const lengthOf = leaf => leaf.nodeType === 3 ? leaf.data.length : 1;

  function readLine(line) {
    return leavesOf(line).flatMap(leaf => {
      const marks = [];
      let raw;
      const literal = leaf.parentNode.dataset?.literal !== undefined;
      for (let parent = leaf.parentNode; parent !== line; parent = parent.parentNode) {
        const mark = TAGS[parent.nodeName] ?? links[parent.dataset?.link];
        if (mark && !marks.includes(mark)) marks.unshift(mark);
        for (const key of LECTURE_FONT_KEYS) if (parent.dataset?.[key]) marks.unshift(`${key}:${parent.dataset[key]}`);
        if (parent.dataset?.raw) raw = Number(parent.dataset.raw);
      }
      if (leaf.nodeName === 'BR') return [{ node: { tag: 'br', attrs: {}, children: [] }, marks }];
      if (leaf.nodeType !== 3) return [{ node: nodes[leaf.dataset.atom], marks }];
      return lectureUnits(leaf.data.replace(/[\r\n]/g, ' '), marks, { ...(raw ? { raw } : {}), ...(literal ? { literal } : {}) });
    });
  }
  function read() {
    return lineElements().map((line, index) => {
      const { align } = line.dataset;
      const own = align && state.lines[index]?.align !== undefined ? { align } : {};
      let depth = -1;
      if (line === host) return { depth: 0, type: null, units: readLine(line) };
      if (line.localName !== 'li') return { depth: 0, type: line.localName, units: readLine(line), ...own };
      for (let parent = line.parentNode; parent !== host; parent = parent.parentNode) if (/^[UO]L$/.test(parent.nodeName)) depth++;
      return { depth: Math.max(0, depth), type: line.parentNode.localName === 'ol' ? 'ol' : 'ul', units: readLine(line), ...own };
    });
  }

  function pointAt(container, offset) {
    const atom = (container.nodeType === 1 ? container : container.parentElement)?.closest('[data-atom]');
    if (atom) [container, offset] = [atom.parentNode, [...atom.parentNode.childNodes].indexOf(atom) + (offset ? 1 : 0)];
    const lines = lineElements();
    let line = lines.findLastIndex(element => element === container || element.contains(container));
    // Between items: the start of the next one.
    if (line === -1) {
      const next = container.childNodes[offset];
      line = lines.findIndex(element => next && (element === next || next.contains(element)));
      return line === -1 ? { line: lines.length - 1, offset: state.lines.at(-1)?.units.length ?? 0 } : { line, offset: 0 };
    }
    let total = 0;
    const target = container.nodeType === 3 ? null : container.childNodes[offset] ?? null;
    for (const leaf of leavesOf(lines[line])) {
      if (leaf === container) return { line, offset: total + offset };
      const passed = target ? leaf === target || target.contains(leaf) || target.compareDocumentPosition(leaf) & 4
        : container.nodeType === 3 ? container.compareDocumentPosition(leaf) & 4 : !container.contains(leaf) && container.compareDocumentPosition(leaf) & 4;
      if (passed) break;
      total += lengthOf(leaf);
    }
    return { line, offset: total };
  }
  function placeOf({ line, offset }) {
    const element = lineElements()[line];
    const leaves = leavesOf(element);
    const beside = (leaf, after) => [leaf.parentNode, [...leaf.parentNode.childNodes].indexOf(leaf) + after];
    let left = offset;
    for (const [index, leaf] of leaves.entries()) {
      const length = lengthOf(leaf);
      if (left < length || (left === length && leaf.nodeType === 3)) return leaf.nodeType === 3 ? [leaf, left] : beside(leaf, 0);
      left -= length;
      const next = leaves[index + 1];
      if (left === 0 && next?.nodeType !== 3) return beside(leaf, 1);
    }
    return [element, 0];
  }
  const ordered = (a, b) => richPointOrder(a, b) <= 0 ? { start: a, end: b } : { start: b, end: a };
  function sync() {
    const selection = getSelection();
    if (!selection.rangeCount || !host.contains(selection.anchorNode) || !host.contains(selection.focusNode)) return;
    state = { ...state, ...ordered(pointAt(selection.anchorNode, selection.anchorOffset), pointAt(selection.focusNode, selection.focusOffset)) };
  }
  function restore() {
    getSelection().setBaseAndExtent(...placeOf(state.start), ...placeOf(state.end));
    refresh();
  }

  function refresh() {
    const marks = pending ?? richMarksAt(state);
    for (const button of bar.querySelectorAll('[data-mark]')) button.setAttribute('aria-pressed', String(marks.includes(button.dataset.mark)));
    for (const button of bar.querySelectorAll('[data-list="ul"], [data-list="ol"]')) {
      button.setAttribute('aria-pressed', String(richTypeAt(state) === button.dataset.list));
    }
    const styles = Object.fromEntries(LECTURE_FONT_KEYS.map(key => [key, richFontAt(state, key, pending)]));
    fonts.show(styles);
    inks.show(styles);
    aligns.show(alignNow());
    onState();
    const elements = lineElements();
    for (const atom of host.querySelectorAll('[data-atom]')) {
      const line = elements.findLastIndex(element => element.contains(atom));
      const at = { line, offset: pointAt(atom, 0).offset };
      atom.toggleAttribute('data-chosen', richPointOrder(state.start, at) <= 0 && richPointOrder(at, state.end) < 0);
    }
  }

  // Changes, with their own history: the one of the browser does not know what is shown again here.
  function remember(kind) {
    const now = performance.now();
    if (kind === 'edit' || kind !== lastKind || now - typed > TYPING_PAUSE || !undo.length) undo.push(state);
    typed = now;
    lastKind = kind;
    redo = [];
  }
  function apply(next, kind = 'edit') {
    if (!next || next === state) return;
    remember(kind);
    state = { ...next, box: next.box ?? state.box };
    pending = null;
    show();
  }
  function show() {
    render();
    restore();
    onChange(state.lines, state.box);
    // What the page shows can have changed, as the alignment of a shape.
    refresh();
  }
  function travel(from, to) {
    if (!from.length) return;
    to.push(state);
    state = from.pop();
    lastKind = null;
    pending = null;
    show();
  }
  const isCaret = () => richPointOrder(state.start, state.end) === 0;

  function mark(name) {
    sync();
    if (!isCaret()) { apply(toggleRichMark(state, name)); return; }
    const marks = pending ?? richMarksAt(state);
    pending = marks.includes(name) ? marks.filter(item => item !== name) : [...marks, name];
    refresh();
  }
  function font(key, value) {
    sync();
    const text = state.lines.some(({ units }) => units.length);
    // A highlighter marks only letters: without any yet, it waits for the ones to be written.
    if (isCaret() && (text || key === 'highlight')) pending = fontMarks(pending ?? richMarksAt(state), key, value === 'theme' ? null : value);
    else apply(setRichFont(state, key, value));
    host.focus({ preventScroll: true });
    restore();
  }
  let fonts = null;
  let aligns = null;
  let inks = null;
  function align(value) {
    sync();
    apply(setRichAlign(state, value));
  }
  /** The alignment that the chosen lines have on the page, also when it comes from the area or from the shape. */
  function alignNow() {
    const values = new Set(lineElements().slice(state.start.line, state.end.line + 1).map(line => getComputedStyle(line).textAlign.replace('start', 'left')));
    return values.size === 1 ? [...values][0] : null;
  }
  function list(action) {
    sync();
    if (!state.lines[0].type) return;
    apply(action === 'indent' || action === 'outdent' ? indentRichLines(state, action === 'indent' ? 1 : -1) : toggleRichList(state, action));
  }
  const inList = () => state.lines.slice(state.start.line, state.end.line + 1).some(({ type }) => isLectureList(type));

  // Equation or code opened as text.
  const rawAt = ({ line, offset }) => {
    const { units } = state.lines[line];
    return units[offset]?.raw ?? units[offset - 1]?.raw;
  };
  function closeRaw(after = false) {
    if (!state.lines.some(({ units }) => units.some(({ raw }) => raw))) return;
    const [start, end] = [{ ...state.start }, { ...state.end }];
    if (after) while (state.lines[end.line].units[end.offset]?.raw) end.offset++;
    const lines = state.lines.map((line, index) => {
      const points = [start, end].filter(point => point.line === index);
      const { units, offsets } = closeRawUnits(line.units, points.map(({ offset }) => offset));
      points.forEach((point, at) => { point.offset = offsets[at]; });
      return { ...line, units };
    });
    state = { ...state, lines, start: after ? end : start, end };
    pending = null;
    lastKind = null;
    show();
  }
  // Equations have a field of LaTeX of their own, with the drawing in the text beside it. It is one step of the history.
  let open = null;
  const atomAt = ({ line, offset }) => {
    const before = state.lines.slice(0, line + 1).flatMap(({ units }, index) => index === line ? units.slice(0, offset) : units);
    return host.querySelectorAll('[data-atom]')[before.filter(unit => unit.node && !isLectureBreak(unit)).length];
  };
  function openMath(at, before = state) {
    const { node } = state.lines[at.line].units[at.offset];
    open = { at, before, latex: node.children.join(''), mode: node.attrs['data-math'], number: { id: node.attrs.id ?? null, shown: Object.hasOwn(node.attrs, 'data-number') } };
    drawMath();
    onMath({ latex: open.latex, mode: open.mode, numbered: open.number.shown, element: () => atomAt(at), change(latex, mode, shown) {
      // The id stays when the number goes away: the references to it come back with the number.
      const id = open.number.id ?? (shown ? references.newId() : null);
      Object.assign(open, { latex, mode, number: { id, shown } });
      drawMath();
    }, close: closeMath });
  }
  function drawMath() {
    state = { ...setRichMath(state, open.at, open.latex, open.mode, false, open.number), box: state.box };
    render();
    atomAt(open.at).setAttribute('data-chosen', '');
    onChange(state.lines, state.box);
  }
  /** Back to the text, with the caret after the equation. `focus` is false when the text closes too. */
  function closeMath(focus) {
    if (!open) return;
    const { at, before, latex, mode, number } = open;
    open = null;
    const next = { ...setRichMath(state, at, latex, mode, true, number), box: state.box };
    if (JSON.stringify(next.lines) !== JSON.stringify(before.lines)) { undo.push(before); redo = []; }
    lastKind = pending = null;
    state = next;
    render();
    onChange(state.lines, state.box);
    if (!focus) return;
    host.focus({ preventScroll: true });
    restore();
  }
  function addMath() {
    sync();
    if (rawAt(state.start)) closeRaw(true);
    const before = state;
    const next = insertRichMath(state);
    state = { ...next, box: state.box };
    openMath(next.start, before);
  }
  function openAtom() {
    const { start, end } = state;
    if (start.line !== end.line || end.offset !== start.offset + 1) return false;
    const { node } = state.lines[start.line].units[start.offset];
    if (node?.attrs['data-math']) { openMath(start); return true; }
    if (isLectureReference(node)) { references.open(node.attrs['data-ref']); return true; }
    const next = openRichNode(state, start);
    if (!next) return false;
    remember('edit');
    state = { ...next, box: state.box };
    render();
    restore();
    return true;
  }

  // What replaces a part of an open equation is still part of it.
  function extraAt() {
    const { units } = state.lines[state.start.line];
    const raw = units[state.start.offset - (isCaret() ? 1 : 0)]?.raw;
    return raw ? { raw } : {};
  }
  function type(text) {
    const marks = pending ?? richMarksAt(state);
    apply(insertRichUnits(state, lectureUnits(text, marks, extraAt())), 'typing');
    literal(text);
  }
  /** What was just typed can close an equation or start a list. Undo gives the characters back. */
  function literal(text) {
    const last = text?.at(-1);
    if (last === '$' && !rawAt(state.start)) apply(closeTypedDollar(state));
    if (last === ' ' || last === '\u00a0') apply(startTypedList(state));
    if ((last === '$' || last === '`') && !rawAt(state.start)) apply(closeTypedLiteral(state));
  }

  host.addEventListener('beforeinput', event => {
    const kind = event.inputType;
    if (event.isComposing || !event.cancelable) return;
    sync();
    const range = event.getTargetRanges?.()[0];
    const target = range && host.contains(range.startContainer) && host.contains(range.endContainer)
      ? ordered(pointAt(range.startContainer, range.startOffset), pointAt(range.endContainer, range.endOffset)) : null;
    if (kind === 'insertText') {
      const { units } = state.lines[state.start.line];
      const edge = units[state.start.offset - 1]?.literal || units[state.start.offset - 1]?.marks.some(item => item.startsWith('a:') && !richMarksAt(state).includes(item));
      // Ordinary typing stays with the browser, which knows the keyboard and the spelling.
      if (isCaret() && !pending && !edge && units[state.start.offset - 1]?.text && event.data !== '\n') return;
      event.preventDefault();
      if (event.data) type(event.data);
      return;
    }
    if (kind === 'insertCompositionText' || kind === 'insertFromComposition') return;
    event.preventDefault();
    if (kind === 'insertReplacementText') {
      const text = event.dataTransfer?.getData('text/plain') || event.data;
      if (text && target) {
        const at = { ...state, ...target };
        apply(insertRichText(at, text.replace(/[\r\n]+/g, ' '), richMarksAt(at)));
      }
    } else if (kind === 'insertParagraph' || kind === 'insertLineBreak') {
      if (rawAt(state.start)) closeRaw(true);
      else if (!openAtom()) apply(kind === 'insertLineBreak' ? insertRichBreak(isCaret() ? state : deleteRichRange(state)) : splitRichLine(state));
    } else if (kind === 'historyUndo') travel(undo, redo);
    else if (kind === 'historyRedo') travel(redo, undo);
    else if (Object.hasOwn(FORMATS, kind)) mark(FORMATS[kind]);
    else if (kind.startsWith('delete') && kind !== 'deleteByDrag' && kind !== 'deleteByCut') {
      const forward = /Forward/.test(kind);
      const next = deleteRichEdge(state, forward ? 1 : -1);
      const edge = state.start.offset === (forward ? state.lines[state.start.line].units.length : 0);
      if (next && (!isCaret() || edge || !/Word|Line/.test(kind))) { apply(next); return; }
      // The browser says how much a key deletes: a letter with its accents, a word or a line.
      let { start, end } = target ?? state;
      const { line } = state.start;
      if (start.line < line) start = { line, offset: 0 };
      if (end.line > line) end = { line, offset: state.lines[line].units.length };
      if (richPointOrder(start, end) < 0) apply(deleteRichRange({ ...state, start, end }), 'deleting');
      else {
        const at = state.start.offset - (forward ? 0 : 1);
        apply(deleteRichRange({ ...state, start: { line, offset: at }, end: { line, offset: at + 1 } }), 'deleting');
      }
    }
  });

  const shape = lines => lines.map(({ depth, type: name }) => `${name}${depth}`).join();
  function accept(marks) {
    const before = shape(state.lines);
    remember('typing');
    state = { ...state, lines: read() };
    sync();
    if (marks && richPointOrder(composing.start, state.start) < 0 && composing.start.line === state.start.line) {
      const units = state.lines[state.start.line].units.map((unit, at) =>
        at >= composing.start.offset && at < state.start.offset ? { ...unit, marks } : unit);
      state = { ...state, lines: state.lines.with(state.start.line, { ...state.lines[state.start.line], units }) };
    }
    if (marks || (!composing && shape(state.lines) !== before)) { pending = null; render(); restore(); }
    onChange(state.lines, state.box);
    refresh();
  }
  host.addEventListener('input', event => {
    accept(null);
    if (!event.isComposing && event.inputType === 'insertText') literal(event.data);
  });
  host.addEventListener('compositionstart', () => {
    sync();
    composing = { start: state.start, marks: pending };
  });
  host.addEventListener('compositionend', () => setTimeout(() => {
    if (!composing || !host.isConnected || !state) return;
    accept(composing.marks);
    composing = null;
    const { line, offset } = state.start;
    if (offset < 4) literal(state.lines[line].units[offset - 1]?.text);
  }));

  host.addEventListener('paste', event => {
    event.preventDefault();
    sync();
    const own = event.clipboardData.getData(TYPE);
    const lines = own && !rawAt(state.start) ? references.unpack(own) : null;
    if (lines) { apply(insertRichLines(state, lines)); return; }
    const text = event.clipboardData.getData('text/plain');
    if (text) apply(insertRichText(state, text, richMarksAt(state), extraAt()));
  });
  for (const name of ['copy', 'cut']) host.addEventListener(name, event => {
    event.preventDefault();
    sync();
    if (isCaret()) return;
    event.clipboardData.setData('text/plain', richPlainText(state, id => references.read(id).text));
    const own = references.pack(richSelection(state));
    if (own) event.clipboardData.setData(TYPE, own);
    if (name === 'cut') apply(deleteRichRange(state));
  });
  for (const name of ['dragstart', 'drop']) host.addEventListener(name, event => event.preventDefault());

  /** Returns true when the key was used here. */
  function key(event) {
    if (event.isComposing) return false;
    const name = markOfKey(event);
    if (name) { mark(name); return true; }
    // The shortcut of an equation in Word and in PowerPoint.
    if (event.altKey && !event.ctrlKey && !event.metaKey && (event.key === '=' || event.code === 'Equal')) { addMath(); return true; }
    const side = alignOfKey(event);
    if (side) { align(side); return true; }
    const wanted = listOfKey(event);
    if (wanted && state.lines[0].type) { list(wanted); return true; }
    const command = (event.ctrlKey || event.metaKey) && !event.altKey;
    const letter = event.key.toLowerCase();
    if (command && (letter === 'z' || letter === 'y')) {
      if (letter === 'y' || event.shiftKey) travel(redo, undo);
      else travel(undo, redo);
      return true;
    }
    if (event.key === 'Tab' && !command && !event.altKey && inList()) {
      list(event.shiftKey ? 'outdent' : 'indent');
      return true;
    }
    sync();
    // An arrow leaves the text of an equation even at the end of the line.
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step && isCaret() && !command && !event.shiftKey) {
      const { line, offset } = state.start;
      const { units } = state.lines[line];
      const [inside, outside] = step > 0 ? [units[offset - 1], units[offset]] : [units[offset], units[offset - 1]];
      if (inside?.raw && outside?.raw !== inside.raw) { closeRaw(); return true; }
    }
    return false;
  }

  document.addEventListener('selectionchange', () => {
    if (!state || open || held || composing || !host.isConnected || !host.contains(getSelection().anchorNode)) return;
    const { start, end } = state;
    sync();
    if (richPointOrder(start, state.start) || richPointOrder(end, state.end)) pending = null;
    const raw = state.lines.flatMap(({ units }) => units).find(unit => unit.raw)?.raw;
    if (raw && rawAt(state.start) !== raw && rawAt(state.end) !== raw) closeRaw();
    else refresh();
  });
  // The first click chooses the equation and the next one opens it. The browser moves the selection between the press and the click,
  // so what counts is what was chosen when the button went down.
  let armed = null;
  const isChosen = atom => {
    const { start, end } = chosen(atom);
    return richPointOrder(state.start, start) === 0 && richPointOrder(state.end, end) === 0;
  };
  host.addEventListener('mousedown', event => {
    const atom = event.target.closest('[data-atom]');
    armed = atom && isChosen(atom) ? atom.dataset.atom : null;
  });
  host.addEventListener('click', event => {
    const atom = event.target.closest('[data-atom]');
    if (!atom) return;
    const again = armed === atom.dataset.atom;
    armed = null;
    state = { ...state, ...chosen(atom) };
    // The page has the same selection before anything opens: a late event of the browser would change what is chosen.
    restore();
    if (again) openAtom();
  });
  const chosen = atom => {
    const start = pointAt(atom, 0);
    return { start, end: { ...start, offset: start.offset + 1 } };
  };

  function buildBar(boxed) {
    const buttons = [];
    const add = (run, data, name) => {
      const button = makeElement('button');
      button.type = 'button';
      Object.assign(button.dataset, data);
      button.title = label(name);
      button.setAttribute('aria-label', button.title);
      // The text keeps the selection and, on a phone, the keyboard.
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', run);
      buttons.push(button);
      return button;
    };
    for (const name of RICH_MARKS) {
      const button = add(() => mark(name), { mark: name }, `format-${name}`);
      button.append(makeElement(name, '', label(`sign-${name}`)));
      button.setAttribute('aria-pressed', 'false');
    }
    if (boxed) for (const [action, icon] of LIST_ACTIONS) {
      add(() => list(action), { list: action }, `list-${action}`).append(strokeIcon(icon, { className: 'tool-icon' }));
    }
    const symbols = add(() => {}, {}, 'symbols');
    symbols.append(makeElement('span', 'tool-glyph', 'π'));
    bindSymbols(symbols);
    add(addMath, { mathInsert: '' }, 'insert-math').append(strokeIcon('sigma', { className: 'tool-icon' }));
    add(() => references.open(null), { referenceInsert: '' }, 'insert-reference').append(makeElement('span', 'tool-glyph is-small', '[1]'));
    bar.setAttribute('aria-label', label('format'));
    fonts = createFontChoice({ label, onChoose: font });
    aligns = createAlignChoice({ label, onChoose: align });
    inks = createColorChoice({ label, onChoose: font, onToggle: () => onMove() });
    bar.replaceChildren(...fonts.elements, ...buttons.slice(0, RICH_MARKS.length), ...inks.buttons, ...aligns.elements, ...buttons.slice(RICH_MARKS.length), inks.panel);
  }

  return {
    host, bar, key, list, math: addMath,
    /** Writes at the caret, over the selection. */
    insert(text) { sync(); type(text); },
    /** Puts a reference at the caret, over the selection. */
    insertReference(id, word) {
      if (held) state = held;
      else sync();
      held = null;
      if (rawAt(state.start)) closeRaw(true);
      host.focus({ preventScroll: true });
      apply(insertRichReference(state, id, word, richMarksAt(state)));
    },
    /** Keeps the selection while a window is open. resume() gives it back when nothing was chosen there. */
    hold() {
      if (open) return;
      sync();
      held = state;
    },
    resume() {
      if (!held) return;
      state = held;
      held = null;
      host.focus({ preventScroll: true });
      restore();
    },
    /** The numbers changed somewhere else in the lesson. */
    renumber,
    /** Opens the equation that is selected, if there is one. */
    openEquation: () => { if (state.lines[state.start.line].units[state.start.offset]?.node?.attrs['data-math']) openAtom(); },
    /** Type of the chosen lines: null for lines of different types, undefined for a text that is not in a box. */
    get type() { return state?.lines[0].type ? richTypeAt(state) : undefined; },
    /** Draws the lines. Then select() needs the text in its place. `box` is the font of the whole object, or null. */
    open(lines, box) {
      state = { box, lines, start: { line: 0, offset: 0 }, end: { line: 0, offset: 0 } };
      [undo, redo, pending, composing, lastKind, held] = [[], [], null, null, null, null];
      buildBar(!!lines[0].type);
      render();
    },
    /** Selects the word at a point of the window, or everything. */
    select(point) {
      host.focus({ preventScroll: true });
      const last = state.lines.length - 1;
      let next = { start: { line: 0, offset: 0 }, end: { line: last, offset: state.lines[last].units.length } };
      const atom = point && document.elementFromPoint(point.x, point.y)?.closest('.rich-edit [data-atom]');
      if (atom) next = chosen(atom);
      else if (point) {
        const place = document.caretPositionFromPoint?.(point.x, point.y);
        const range = place ? null : document.caretRangeFromPoint?.(point.x, point.y);
        const [container, offset] = place ? [place.offsetNode, place.offset] : [range?.startContainer, range?.startOffset];
        if (container && host.contains(container)) next = richWordAt(state, pointAt(container, offset));
      }
      state = { ...state, start: next.start, end: next.end };
      restore();
    },
    close() { closeMath(false); state = null; host.replaceChildren(); },
  };
}
