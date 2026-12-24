// Editor do EEVL Scripts com CodeMirror 6 (vendorizado em assets/vendor/codemirror/), montado num ShadowRoot.
// Por quê um ShadowRoot: a CSP da página (`style-src 'self'`) bloqueia o <style> que o style-mod injeta no `document`;
// num ShadowRoot ele usa adoptedStyleSheets, aceito pela CSP, sem violações (README do vendor). Consequência: o CSS da
// página não entra no editor; o tema vem de EditorView.theme, com as variáveis de cor do site e do studio.css
// (custom properties atravessam o shadow, então a troca claro/escuro do site vale sem recriar o editor).
// Este módulo é carregado por import() dinâmico; se falhar (ou o navegador não tiver adoptedStyleSheets), app.js volta
// ao <textarea> e avisa no console.
import {
  EditorView, EditorState, Compartment, StateField, StateEffect, Transaction, Prec, RangeSet, Decoration, GutterMarker,
  keymap, ViewPlugin, lineNumbers, lineNumberMarkers, gutter, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor,
  rectangularSelection, crosshairCursor, highlightActiveLine, showTooltip, indentUnit,
  history, historyKeymap, undoDepth, defaultKeymap, indentMore, indentLess,
  StreamLanguage, syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching,
  searchKeymap, highlightSelectionMatches,
  autocompletion, completionKeymap, completionStatus, selectedCompletion, acceptCompletion, closeCompletion, closeBrackets, closeBracketsKeymap,
  linter, lintGutter, lintKeymap, forceLinting,
  tags as t, octave,
} from '../../assets/vendor/codemirror/index.js';
import { lookup } from '../../assets/js/script/runtime/registry.js';
import { createStudioParser } from './editor-language.js';
import { staticCompletions, wordAt, lintDiagnostics, helpEntry, helpUrl, loadHelpLang, isHelpLangLoaded, sectionRanges, sectionAtLine, mapBreakpointPositions, formatChanges, allDiagnostics } from './editor-core.js';
import { greekQuery, inStringOrComment } from './greek.js';
import { CM_PHRASES } from './editor-phrases.js';

const V = (name, fallback) => `var(${name}, ${fallback})`;
const isDark = () => document.documentElement.dataset.theme === 'dark';

// ---- Tema --------------------------------------------------------------------------
// Tokens do site (assets/css/main.css: --paper, --ink, --soft, --line, --blue, --muted) e do studio.css (--s-*).
const themeSpec = {
  '&': { height: '100%', fontSize: V('--s-fs', '13px'), color: V('--ink', '#172f43'), backgroundColor: V('--paper', '#fff') },
  '&.cm-focused': { outline: `3px solid ${V('--blue', '#1264a2')}`, outlineOffset: '-3px' },
  '.cm-scroller': { fontFamily: V('--s-mono', 'monospace'), lineHeight: V('--s-lh', '20px'), overflow: 'auto' },
  '.cm-content': { padding: '8px 0', caretColor: V('--ink', '#172f43') },
  '.cm-line': { padding: '0 10px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: V('--ink', '#172f43'), borderLeftWidth: '2px' },
  '.cm-gutters': { backgroundColor: V('--soft', '#f0f4f5'), color: V('--muted', '#5b6d79'), borderRight: `1px solid ${V('--line', '#dce4e7')}` },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 6px', minWidth: '3em', boxSizing: 'border-box' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 8%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 14%, transparent)', color: V('--ink', '#172f43') },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: V('--s-sel', '#b9d8f2') },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 22%, transparent)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 25%, transparent)', outline: `1px solid ${V('--blue', '#1264a2')}` },
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: V('--s-err-bg', '#fdeceb'), outline: `1px solid ${V('--s-err', '#b3261e')}` },
  // linha em execução e linha do erro de execução (o que a margem do textarea marcava)
  '.cm-cur-line': { backgroundColor: V('--s-cur', '#fff3c4') },
  '.cm-err-line': { backgroundColor: V('--s-err-bg', '#fdeceb') },
  '.cm-gutterElement.cm-cur-ln': { backgroundColor: V('--s-cur', '#fff3c4'), color: V('--ink', '#172f43'), fontWeight: '700', borderLeft: `3px solid ${V('--blue', '#1264a2')}` },
  '.cm-gutterElement.cm-err-ln': { backgroundColor: V('--s-err-bg', '#fdeceb'), color: V('--s-err', '#b3261e'), fontWeight: '700', borderLeft: `3px solid ${V('--s-err', '#b3261e')}` },
  '.cm-gutterElement.cm-cur-ln.cm-call-ln': { borderLeftStyle: 'dashed' },
  '.cm-call-line': { backgroundColor: 'color-mix(in srgb, var(--s-cur, #fff3c4) 45%, transparent)', outline: `1px dashed ${V('--blue', '#1264a2')}`, outlineOffset: '-1px' },
  // margem dos breakpoints (clique alterna) e seta da linha atual
  '.cm-bp-gutter': { width: '26px', cursor: 'pointer' },
  '.cm-bp-gutter .cm-gutterElement': { padding: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1px' },
  '.cm-bp': { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '12px', height: '12px', flex: 'none' },
  '.cm-bp-dot': { display: 'inline-block', boxSizing: 'border-box', width: '11px', height: '11px', borderRadius: '50%', background: V('--s-hot', '#b3261e'), border: `1px solid ${V('--s-hot', '#b3261e')}` },
  '.cm-bp-moved': { background: 'transparent', borderStyle: 'dashed' },
  '.cm-bp-none': { background: 'transparent', opacity: '.55', borderStyle: 'dotted', position: 'relative' },
  '.cm-bp-none::after': { content: '""', position: 'absolute', left: '-1px', right: '-1px', top: '50%', borderTop: `1px solid ${V('--s-hot', '#b3261e')}`, transform: 'rotate(-45deg)' },
  '.cm-bp-target': { boxShadow: `0 0 0 2px color-mix(in srgb, ${V('--s-hot', '#b3261e')} 35%, transparent)` },
  '.cm-bp-arrow': { color: V('--blue', '#1264a2'), fontSize: '12px', lineHeight: '1', width: '12px', textAlign: 'center' },
  '.cm-bp-arrow-call': { opacity: '.7' },
  // seções (%%): linha divisória, título e fundo sutil da seção do cursor
  '.cm-sec-head': { borderTop: `1px solid ${V('--blue', '#1264a2')}`, fontWeight: '700' },
  '.cm-sec-cur': { backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 5%, transparent)' },
  '.cm-sec-cur.cm-sec-head': { backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 12%, transparent)' },
  // dicas, sugestões, busca, diagnósticos
  '.cm-tooltip': { border: `1px solid ${V('--line', '#dce4e7')}`, backgroundColor: V('--paper', '#fff'), color: V('--ink', '#172f43'), borderRadius: '6px', boxShadow: '0 6px 20px #0004' },
  '.cm-tooltip-autocomplete > ul': { fontFamily: V('--s-mono', 'monospace'), maxHeight: '16em' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '3px 8px', minHeight: '1.6em' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: V('--blue', '#1264a2'), color: V('--paper', '#fff') },
  '.cm-completionDetail': { opacity: '.8', fontStyle: 'normal', marginLeft: '1em' },
  '.cm-completionInfo': { padding: '6px 10px', maxWidth: '26em', whiteSpace: 'normal', fontFamily: 'Segoe UI,Liberation Sans,DejaVu Sans,Arial,Helvetica,sans-serif' },
  '.cm-completionIcon': { opacity: '.75' },
  '.cm-completionIcon-function:after': { content: '"ƒ"' },
  '.cm-completionIcon-variable:after': { content: '"x"' },
  '.cm-completionIcon-keyword:after': { content: '"k"' },
  '.cm-completionIcon-type:after': { content: '"T"' },
  '.cm-completionIcon-constant:after': { content: '"π"' },
  '.cm-completionIcon-greek:after': { content: '"α"' },
  '.cm-panels': { backgroundColor: V('--soft', '#f0f4f5'), color: V('--ink', '#172f43'), borderColor: V('--line', '#dce4e7') },
  '.cm-panels input, .cm-panels button, .cm-panels select': { fontSize: '13px' },
  '.cm-textfield': { border: `1px solid ${V('--line', '#dce4e7')}`, backgroundColor: V('--paper', '#fff'), color: V('--ink', '#172f43'), minHeight: '34px', borderRadius: '5px' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: V('--soft', '#f0f4f5'), color: V('--ink', '#172f43'), border: `1px solid ${V('--line', '#dce4e7')}`, borderRadius: '5px', minHeight: '34px', padding: '2px 10px' },
  '.cm-button:active': { backgroundImage: 'none', backgroundColor: V('--blue-soft', '#e8f2fa') },
  '.cm-panel input:focus-visible, .cm-panel button:focus-visible, .cm-panel [name=close]:focus-visible': { outline: `3px solid ${V('--blue', '#1264a2')}`, outlineOffset: '2px' },
  '.cm-panel.cm-search [name=close]': { minWidth: '34px', minHeight: '34px', color: V('--ink', '#172f43'), fontSize: '18px' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 25%, transparent)' },
  '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, #e8710a 45%, transparent)' },
  '.cm-diagnostic-error': { borderLeftColor: V('--s-err', '#b3261e') },
  // Avisos: sublinhado ondulado amarelo; dicas (info): pontilhado discreto
  '.cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy #c98a00', textUnderlineOffset: '3px' },
  '.cm-lintRange-info': { backgroundImage: 'none', textDecoration: 'underline dotted', textDecorationColor: V('--muted', '#6b7f8d'), textUnderlineOffset: '3px' },
  '.cm-diagnostic-warning': { borderLeftColor: '#c98a00' },
  '.cm-diagnostic-info': { borderLeftColor: V('--muted', '#6b7f8d') },
  '.cm-tooltip-lint': { maxWidth: '30em' },
  '.cm-diagnosticSource': { opacity: '.75' },
  // dica de ajuda (F1) e informação das sugestões
  '.s-help': { padding: '8px 12px', maxWidth: '34em', fontFamily: 'Segoe UI,Liberation Sans,DejaVu Sans,Arial,Helvetica,sans-serif', fontSize: '13px', lineHeight: '1.45', whiteSpace: 'normal' },
  '.s-help-name': { fontFamily: V('--s-mono', 'monospace'), fontWeight: '700', fontSize: '14px' },
  '.s-help-doc': { margin: '4px 0' },
  '.s-help-forms': { margin: '4px 0', padding: '0', listStyle: 'none' },
  '.s-help-forms li': { margin: '2px 0' },
  '.s-help-forms code': { fontFamily: V('--s-mono', 'monospace'), fontWeight: '600' },
  '.s-help-note, .s-help-hint': { color: V('--muted', '#5b6d79'), fontSize: '11.5px', margin: '4px 0 0' },
  '.s-help a': { color: V('--blue', '#1264a2'), textDecoration: 'underline', fontWeight: '600' },
  '.s-help a:focus-visible': { outline: `3px solid ${V('--blue', '#1264a2')}`, outlineOffset: '2px' },
};
const tokenStyle = HighlightStyle.define([
  { tag: t.keyword, color: V('--s-tok-kw', '#7b3f9e'), fontWeight: '700' },
  { tag: t.typeName, color: V('--s-tok-type', '#0b6e4f'), fontWeight: '700' },
  { tag: t.modifier, color: V('--s-tok-type', '#0b6e4f'), fontStyle: 'italic', fontWeight: '700' },
  { tag: t.atom, color: V('--s-tok-atom', '#a1530a'), fontWeight: '700' },
  { tag: t.number, color: V('--s-tok-num', '#1a6b86') },
  { tag: t.string, color: V('--s-tok-str', '#a31515') },
  { tag: t.comment, color: V('--s-tok-com', '#008000'), fontStyle: 'italic' },
  { tag: t.standard(t.variableName), color: V('--s-tok-fn', '#1264a2') },
  { tag: t.operator, color: V('--s-tok-op', '#172f43') },
  { tag: t.invalid, color: V('--s-err', '#b3261e'), textDecoration: 'underline wavy' },
]);

// ---- Linha em execução e linha do erro ----------------------------------------------
// Guarda a posição de início de cada linha marcada; acompanha as edições (mapPos) enquanto o script é editado.
const setMarks = StateEffect.define();
class LineMark extends GutterMarker {
  constructor(cls) { super(); this.elementClass = cls; }
  eq(other) { return other.elementClass === this.elementClass; }
}
const curGutter = new LineMark('cm-cur-ln');
const callGutter = new LineMark('cm-cur-ln cm-call-ln');
const errGutter = new LineMark('cm-err-ln');
const curDeco = Decoration.line({ class: 'cm-cur-line' });
const callDeco = Decoration.line({ class: 'cm-call-line' });
const errDeco = Decoration.line({ class: 'cm-err-line' });
// `caller`: a linha atual é a de uma chamada (quadro escolhido que não é o mais interno), com outro estilo.
const marksField = StateField.define({
  create: () => ({ cur: null, err: null, caller: false }),
  update(value, tr) {
    let { cur, err, caller } = value;
    if (tr.docChanged) {
      if (cur !== null) cur = tr.changes.mapPos(cur, -1);
      if (err !== null) err = tr.changes.mapPos(err, -1);
    }
    for (const e of tr.effects) {
      if (e.is(setMarks)) {
        const doc = tr.state.doc;
        const at = (n) => (n >= 1 && n <= doc.lines ? doc.line(n).from : null);
        cur = at(e.value.cur);
        err = at(e.value.err);
        caller = !!e.value.caller;
      }
    }
    return cur === value.cur && err === value.err && caller === value.caller ? value : { cur, err, caller };
  },
  provide: (f) => [
    EditorView.decorations.compute([f], (state) => {
      const { cur, err, caller } = state.field(f);
      const ranges = [];
      if (cur !== null) ranges.push([cur, caller ? callDeco : curDeco]);
      if (err !== null) ranges.push([err, errDeco]);
      ranges.sort((a, b) => a[0] - b[0]);
      return Decoration.set(ranges.map(([pos, d]) => d.range(pos)));
    }),
    lineNumberMarkers.compute([f], (state) => {
      const { cur, err, caller } = state.field(f);
      const ranges = [];
      if (cur !== null) ranges.push([cur, caller ? callGutter : curGutter]);
      if (err !== null) ranges.push([err, errGutter]);
      ranges.sort((a, b) => a[0] - b[0]);
      return RangeSet.of(ranges.map(([pos, m]) => m.range(pos)), true);
    }),
  ],
});

// ---- Breakpoints (margem própria, antes dos números de linha) ---------------------------
// O estado guarda o início de cada linha com breakpoint (mapeado pelas edições, ver mapBreakpointPositions) e, quando o
// Worker responde `breakpoints {resolved}`, a linha efetiva: `resolved` indefinido = ainda sem resposta, igual à linha =
// vale ali, outra linha = "movido" (vale na próxima linha executável, que ganha o marcador "resolvido") e null = sem
// efeito (depois da última instrução).
const setBps = StateEffect.define(); // lista de linhas (substitui o conjunto)
const setBpInfo = StateEffect.define(); // [{line, resolved}]
const bpField = StateField.define({
  create: () => [],
  update(items, tr) {
    let cur = items;
    if (tr.docChanged && cur.length) {
      const oldText = tr.startState.doc.toString();
      const newText = tr.state.doc.toString();
      const ranges = [];
      tr.changes.iterChangedRanges((fa, ta) => ranges.push([fa, ta]));
      const mapped = new Map();
      for (const it of cur) {
        const np = mapBreakpointPositions([it.pos], oldText, newText, ranges, (p) => tr.changes.mapPos(p, 1))[0];
        if (np !== undefined && !mapped.has(np)) mapped.set(np, it.resolved);
      }
      cur = [...mapped.entries()].sort((x, y) => x[0] - y[0]).map(([pos, resolved]) => ({ pos, resolved }));
    }
    for (const e of tr.effects) {
      if (e.is(setBps)) {
        const doc = tr.state.doc;
        const seen = new Set();
        cur = [];
        for (const n of e.value) {
          const line = Math.trunc(Number(typeof n === 'object' && n ? n.line : n));
          if (!(line >= 1 && line <= doc.lines) || seen.has(line)) continue;
          seen.add(line);
          cur.push({ pos: doc.line(line).from, resolved: typeof n === 'object' && n ? n.resolved : undefined });
        }
        cur.sort((a, b) => a.pos - b.pos);
      } else if (e.is(setBpInfo)) {
        const doc = tr.state.doc;
        const byLine = new Map(e.value.map((r) => [r.line, r.resolved]));
        cur = cur.map((it) => {
          const line = doc.lineAt(it.pos).number;
          return byLine.has(line) ? { pos: it.pos, resolved: byLine.get(line) } : it;
        });
      }
    }
    return cur;
  },
});
const bpLinesOf = (state) => [...new Set(state.field(bpField).map((it) => state.doc.lineAt(it.pos).number))];
const bpListOf = (state) => state.field(bpField).map((it) => ({ line: state.doc.lineAt(it.pos).number, resolved: it.resolved }));

class BpMarker extends GutterMarker {
  constructor(kind, cur, label) { super(); this.kind = kind; this.cur = cur; this.label = label; }
  eq(o) { return o.kind === this.kind && o.cur === this.cur && o.label === this.label; }
  toDOM() {
    const wrap = document.createElement('span');
    wrap.className = 'cm-bp-wrap';
    if (this.label) {
      wrap.setAttribute('role', 'img');
      wrap.setAttribute('aria-label', this.label);
      wrap.title = this.label;
    }
    if (this.kind) {
      const dot = document.createElement('span');
      dot.className = `cm-bp cm-bp-dot${this.kind === 'moved' ? ' cm-bp-moved' : this.kind === 'none' ? ' cm-bp-none' : this.kind === 'target' ? ' cm-bp-target' : ''}`;
      dot.dataset.bp = this.kind;
      wrap.append(dot);
    }
    if (this.cur) {
      const arrow = document.createElement('span');
      arrow.className = `cm-bp-arrow${this.cur === 'caller' ? ' cm-bp-arrow-call' : ''}`;
      arrow.dataset.cur = this.cur;
      arrow.textContent = '▶';
      wrap.append(arrow);
    }
    return wrap;
  }
}

// ---- Seções (%%) ---------------------------------------------------------------------------
const setSections = StateEffect.define();
const sectionsOf = (text) => { try { return sectionRanges(text); } catch { return []; } };
const sectionField = StateField.define({
  create: (state) => sectionsOf(state.doc.toString()),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setSections)) return e.value;
    return value;
  },
});
const secHead = Decoration.line({ class: 'cm-sec-head' });
const secCur = Decoration.line({ class: 'cm-sec-cur' });
const secBoth = Decoration.line({ class: 'cm-sec-cur cm-sec-head' });
const sectionDecos = EditorView.decorations.compute([sectionField, 'selection', 'doc'], (state) => {
  const secs = state.field(sectionField);
  if (!secs.some((r) => r.marker)) return Decoration.none;
  const total = state.doc.lines;
  const curLine = state.doc.lineAt(state.selection.main.head).number;
  const cur = sectionAtLine(secs, curLine);
  const lineDecos = new Map();
  for (const r of secs) if (r.marker && r.startLine <= total) lineDecos.set(r.startLine, secHead);
  if (secs.length > 1 && cur) {
    for (let n = cur.startLine; n <= Math.min(cur.endLine, total); n++) lineDecos.set(n, lineDecos.get(n) ? secBoth : secCur);
  }
  return Decoration.set([...lineDecos.entries()].sort((a, b) => a[0] - b[0]).map(([n, d]) => d.range(state.doc.line(n).from)));
});
const sectionPlugin = ViewPlugin.fromClass(class {
  constructor(view) { this.view = view; this.timer = 0; }
  update(u) {
    if (!u.docChanged) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const next = sectionsOf(this.view.state.doc.toString());
      const prev = this.view.state.field(sectionField);
      if (JSON.stringify(next) !== JSON.stringify(prev)) this.view.dispatch({ effects: setSections.of(next) });
    }, 150);
  }
  destroy() { clearTimeout(this.timer); }
});

// ---- Ajuda sob o cursor ---------------------------------------------------------------
const setHelp = StateEffect.define(); // {pos, word} | null
const helpField = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setHelp)) return e.value;
    if (value && (tr.docChanged || tr.selection)) return null;
    return value;
  },
});

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** Conteúdo da ajuda de uma função (doc + formas); `compact` é o da informação ao lado da sugestão. */
function helpNode(entry, ctx, compact) {
  const { tr, lang } = ctx;
  const root = el('div', 's-help');
  const head = el('div');
  head.append(el('span', 's-help-name', entry.name));
  if (entry.alias) head.append(el('span', 's-help-note', ` ${tr('helpConsoleAlias', { alias: entry.queried, name: entry.name })}`));
  root.append(head, el('p', 's-help-doc', entry.doc));
  const forms = el('ul', 's-help-forms');
  for (const f of compact ? entry.forms.slice(0, 3) : entry.forms) {
    const li = el('li');
    li.append(el('code', '', f.call), el('span', '', ` — ${f.text}`));
    forms.append(li);
  }
  root.append(forms);
  if (!compact) {
    if (entry.related.length) root.append(el('p', 's-help-note', `${tr('helpConsoleSee')} ${entry.related.join(', ')}`));
    if (lang !== 'pt-BR') root.append(el('p', 's-help-note', tr('helpMachineNote')));
    const p = el('p', 's-help-hint');
    const a = el('a', '', `help.html#${entry.name}`);
    a.href = helpUrl(entry.name);
    a.target = '_blank';
    a.rel = 'noopener';
    p.append(a, el('span', '', ` · ${tr('helpPanelHint')}`));
    root.append(p);
  }
  return root;
}

// ---- Criação -------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {HTMLElement} o.host elemento que recebe o ShadowRoot
 * @param {string} o.doc texto inicial
 * @param {(key: string, params?: object) => string} o.tr tradução
 * @param {string} o.lang idioma atual
 * @param {() => Array<{name: string, detail: string}>} o.getWorkspace variáveis do workspace atual
 * @param {{onChange?: Function, onCursor?: Function, onRun?: Function, onEscape?: () => boolean, onExit?: Function, onDiagnostics?: Function, onAnnounce?: Function, onOpenHelp?: Function}} o.on
 */
export function createEditor(o) {
  if (!('adoptedStyleSheets' in Document.prototype) || !('replaceSync' in CSSStyleSheet.prototype)) {
    throw new Error('adoptedStyleSheets indisponível: o CodeMirror precisa dele sob a CSP do EEVL Scripts');
  }
  const ctx = { tr: o.tr, lang: o.lang };
  const on = o.on || {};
  const shadow = o.host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(':host{display:flex;flex:1;min-width:0;min-height:0}.s-mount{flex:1;min-width:0;min-height:0;display:flex}.s-mount>.cm-editor{flex:1;min-width:0}');
  shadow.adoptedStyleSheets = [sheet];
  const mount = document.createElement('div');
  mount.className = 's-mount';
  shadow.append(mount);

  const darkComp = new Compartment();
  const phraseComp = new Compartment();
  const attrComp = new Compartment();
  const bpGutterComp = new Compartment(); // margem de breakpoints: ausente na interface de celular (sem depuração)
  let bpGutterOn = o.breakpointGutter !== false;
  const parser = createStudioParser(octave, { isFunction: (n) => !!lookup(n) });
  const language = StreamLanguage.define(parser);

  // -- autocompletar
  const kindType = { function: 'function', keyword: 'keyword', type: 'type', constant: 'constant' };
  function completionSource(cx) {
    const line = cx.state.doc.lineAt(cx.pos);
    const before = line.text.slice(0, cx.pos - line.from);
    const g = greekQuery(before);
    if (g) {
      return {
        from: line.from + g.start,
        filter: false,
        options: g.items.map((it) => ({ label: it.cmd, type: 'greek', apply: it.ch, detail: `${it.ch} ${ctx.tr(`greek_${it.key}`)}`, boost: 0 })),
      };
    }
    const w = cx.matchBefore(/[\p{L}_][\p{L}\p{N}_]*/u);
    if (!w || (w.to - w.from < 2 && !cx.explicit)) return null;
    if (inStringOrComment(before, before.length)) return null;
    const { tr } = ctx;
    const options = [];
    for (const v of o.getWorkspace()) options.push({ label: v.name, type: 'variable', detail: v.detail, boost: 5 });
    for (const e of staticCompletions()) {
      const opt = { label: e.label, type: kindType[e.kind] };
      if (e.kind === 'function') {
        opt.detail = e.detail;
        const info = () => { const h = helpEntry(e.name, ctx.lang); return h ? helpNode(h, ctx, true) : null; };
        opt.info = () => (isHelpLangLoaded(ctx.lang) ? info() : loadHelpLang(ctx.lang).then(info)); // en/es: baixa o texto na primeira vez
      } else opt.detail = tr(e.kind === 'keyword' ? 'cmpKeyword' : e.kind === 'type' ? 'cmpType' : 'cmpConstant');
      options.push(opt);
    }
    return { from: w.from, options, validFor: /^[\p{L}\p{N}_]*$/u };
  }
  const acceptKey = (view) => (completionStatus(view.state) === 'active' ? acceptCompletion(view) : false);
  const enterKey = (view) => {
    if (completionStatus(view.state) !== 'active') return false;
    const sel = selectedCompletion(view.state);
    if (sel && sel.type === 'greek') { closeCompletion(view); return false; } // `A\b` + Enter continua `A\b`; só Tab aceita
    return acceptCompletion(view);
  };

  // -- Tab, Esc
  const tabKey = (view) => {
    if (acceptKey(view)) return true;
    const { state } = view;
    if (state.selection.ranges.some((r) => state.doc.lineAt(r.from).number !== state.doc.lineAt(r.to).number)) return indentMore(view);
    view.dispatch(state.update(state.replaceSelection('    '), { scrollIntoView: true, userEvent: 'input' }));
    return true;
  };
  const closeHelp = (view) => {
    if (!view.state.field(helpField)) return false;
    view.dispatch({ effects: setHelp.of(null) });
    return true;
  };
  const exitKey = (view) => {
    if (on.onEscape && on.onEscape()) return true; // a página fechou algo que está aberto (paleta de letras): o foco fica
    view.contentDOM.blur();
    if (on.onExit) on.onExit();
    return true;
  };

  // -- ajuda sob o cursor
  function showHelpAt(view, pos, again = true, moveTo = false) {
    const found = wordAt(view.state.doc.toString(), pos);
    const cur = view.state.field(helpField);
    if (!found) { if (on.onAnnounce) on.onAnnounce(ctx.tr('helpNoWord')); return true; }
    if (again && cur && cur.word === found.word) { // segunda vez no mesmo nome: abre a página de ajuda
      view.dispatch({ effects: setHelp.of(null) });
      if (on.onOpenHelp) on.onOpenHelp(found.word);
      return true;
    }
    const show = () => view.dispatch({ effects: setHelp.of({ pos: found.from, end: found.to, word: found.word }), selection: moveTo ? { anchor: pos } : undefined });
    if (isHelpLangLoaded(ctx.lang)) show();
    else loadHelpLang(ctx.lang).then(() => { try { show(); } catch { /* editor destruído */ } }); // en/es: o texto sai no idioma certo já na primeira vez
    return true;
  }
  const f1Key = (view) => showHelpAt(view, view.state.selection.main.head);
  const helpTooltip = showTooltip.compute([helpField], (state) => {
    const h = state.field(helpField);
    if (!h) return null;
    return {
      pos: h.pos,
      end: h.end,
      above: false,
      create: () => {
        const dom = document.createElement('div');
        dom.setAttribute('role', 'dialog');
        dom.setAttribute('aria-label', ctx.tr('helpPanelLabel', { name: h.word }));
        const { tr } = ctx;
        const entry = helpEntry(h.word, ctx.lang);
        let announce = '';
        if (entry) {
          dom.append(helpNode(entry, ctx, false));
          announce = `${entry.name}. ${entry.doc} ${entry.forms[0] ? entry.forms[0].call : ''}`;
        } else {
          const box = el('div', 's-help');
          const ws = o.getWorkspace().find((v) => v.name === h.word);
          const isWord = staticCompletions().find((e) => e.label === h.word);
          let msg;
          if (ws) msg = tr('helpWordVar', { name: h.word, detail: ws.detail });
          else if (isWord) msg = tr('helpWordKeyword', { name: h.word });
          else msg = tr('helpNotFound', { name: h.word });
          box.append(el('p', 's-help-doc', msg));
          if (!ws && !isWord) {
            const a = el('a', '', 'help.html');
            a.href = helpUrl(null);
            a.target = '_blank';
            a.rel = 'noopener';
            const p = el('p', 's-help-hint');
            p.append(a, el('span', '', ` · ${tr('helpPanelHint')}`));
            box.append(p);
          }
          dom.append(box);
          announce = msg;
        }
        if (on.onAnnounce) on.onAnnounce(announce);
        return { dom };
      },
    };
  });

  // -- lint
  const lintRefresh = StateEffect.define(); // pede um novo lint sem mudar o texto (workspace ou filtro de dicas mudou)
  let lastCount = -1;
  const lintExt = linter((view) => {
    const diags = allDiagnostics(view.state.doc.toString(), {
      lang: ctx.lang,
      knownVariables: o.getWorkspace().map((v) => v.name),
      ...(o.getProjectSymbols?.() || {}),
      showInfo: o.getShowInfo ? o.getShowInfo() : true,
    });
    const errors = diags.filter((d) => d.severity === 'error').length;
    if (errors !== lastCount) { lastCount = errors; if (on.onDiagnostics) on.onDiagnostics(errors); }
    return diags.map((d) => ({ from: d.from, to: d.to, severity: d.severity, message: d.message, source: `${ctx.tr(d.severity === 'error' ? 'lintSource' : 'lintSourceAnalysis')} · ${ctx.tr('statusCursor', { line: d.line, col: d.col })}` }));
  }, { delay: 500, needsRefresh: (u) => u.transactions.some((t) => t.effects.some((e) => e.is(lintRefresh))) });

  const contentAttrs = () => EditorView.contentAttributes.of({
    'aria-label': ctx.tr('editorLabel'),
    'aria-description': ctx.tr('tabHintCm'),
    'aria-multiline': 'true',
    spellcheck: 'false',
    autocapitalize: 'off',
    autocorrect: 'off',
    autocomplete: 'off',
  });

  const cursorOf = (state) => {
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    return { line: line.number, col: head - line.from + 1 };
  };

  // -- breakpoints: marcadores da margem e alternância
  function bpGutterExt() {
    return gutter({
      class: 'cm-bp-gutter',
      markers: (v) => bpGutterMarkers(v.state),
      initialSpacer: () => new BpMarker(null, 'top', ''),
      domEventHandlers: {
        mousedown(v, block, event) {
          if (event.button !== 0) return false;
          event.preventDefault();
          toggleLine(v.state.doc.lineAt(block.from).number);
          return true;
        },
      },
    });
  }
  const bpText = (key, params) => ctx.tr(key, params);
  function bpGutterMarkers(st) {
    const doc = st.doc;
    const lines = new Map(); // linha -> {kind, text, cur}
    const put = (line, kind, text) => { if (line >= 1 && line <= doc.lines && !(lines.get(line) && lines.get(line).own)) lines.set(line, { kind, text, cur: lines.get(line)?.cur || null, own: kind !== 'target' }); };
    for (const it of bpListOf(st)) {
      const r = it.resolved;
      if (r === undefined || r === it.line) put(it.line, 'ok', bpText('bpOk', { line: it.line }));
      else if (r === null) put(it.line, 'none', bpText('bpNone', { line: it.line }));
      else { put(it.line, 'moved', bpText('bpMoved', { line: it.line, to: r })); put(r, 'target', bpText('bpTarget', { line: r, from: it.line })); }
    }
    const m = st.field(marksField);
    if (m.cur !== null) {
      const n = doc.lineAt(m.cur).number;
      const prev = lines.get(n) || { kind: null, text: '', own: false };
      lines.set(n, { ...prev, cur: m.caller ? 'caller' : 'top' });
    }
    const out = [];
    for (const [n, v] of [...lines.entries()].sort((a, b) => a[0] - b[0])) {
      const curText = v.cur ? bpText(v.cur === 'caller' ? 'curCaller' : 'curTop', { line: n }) : '';
      out.push(new BpMarker(v.kind, v.cur, [v.text, curText].filter(Boolean).join('. ')).range(doc.line(n).from));
    }
    return RangeSet.of(out, true);
  }
  function toggleLine(line) {
    const items = bpListOf(view.state);
    let next;
    if (items.some((i) => i.line === line)) next = items.filter((i) => i.line !== line);
    else {
      const viaTarget = items.filter((i) => i.resolved === line && i.line !== line);
      next = viaTarget.length ? items.filter((i) => !viaTarget.includes(i)) : [...items, { line, resolved: undefined }];
    }
    view.dispatch({ effects: setBps.of(next) });
  }

  // -- formatador de indentação (Ctrl+I): a seleção (linhas tocadas) ou o arquivo; uma única transação = um passo de desfazer
  function formatDoc(v) {
    const st = v.state;
    const r = st.selection.main;
    let fromLine = 1;
    let toLine = Infinity;
    let scope = 'file';
    if (!r.empty) {
      scope = 'selection';
      fromLine = st.doc.lineAt(r.from).number;
      const end = st.doc.lineAt(r.to);
      toLine = r.to > end.from || end.number === fromLine ? end.number : end.number - 1; // seleção que termina no início de uma linha não a inclui
    }
    const res = formatChanges(st.doc.toString(), { fromLine, toLine }, { indentUnit: 4, tabSize: 4 });
    if (res.ok && res.changes.length) v.dispatch({ changes: res.changes, userEvent: 'format', scrollIntoView: true });
    if (on.onFormat) on.onFormat({ ok: res.ok, changedLines: res.changedLines, scope, errors: res.errors || [] });
    return true;
  }

  const extensions = [
      language,
      indentUnit.of('    '),
      EditorState.tabSize.of(4),
      EditorState.allowMultipleSelections.of(true),
      phraseComp.of(EditorState.phrases.of(CM_PHRASES[o.lang] || {})),
      attrComp.of(contentAttrs()),
      darkComp.of(EditorView.darkTheme.of(isDark())),
      EditorView.theme(themeSpec),
      syntaxHighlighting(tokenStyle),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      autocompletion({ override: [completionSource], defaultKeymap: false, maxRenderedOptions: 80, icons: true }),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      bpGutterComp.of(bpGutterOn ? bpGutterExt() : []),
      lineNumbers(),
      marksField,
      bpField,
      sectionField,
      sectionDecos,
      sectionPlugin,
      helpField,
      helpTooltip,
      lintExt,
      lintGutter(),
      Prec.highest(keymap.of([
        { key: 'Mod-Enter', run: () => { if (on.onRun) on.onRun(); return true; }, preventDefault: true },
        { key: 'F1', run: f1Key, preventDefault: true },
        { key: 'Mod-i', run: formatDoc, preventDefault: true }, // MATLAB; substitui "selecionar bloco pai" do CodeMirror
        { key: 'Shift-Alt-f', run: formatDoc, preventDefault: true }, // como no VS Code
        { key: 'Escape', run: closeHelp },
        { key: 'Tab', run: tabKey, shift: indentLess, preventDefault: true },
        { key: 'Enter', run: enterKey },
      ])),
      keymap.of([
        ...completionKeymap.filter((k) => k.key !== 'Enter'),
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...lintKeymap,
      ]),
      Prec.lowest(keymap.of([{ key: 'Escape', run: exitKey }])),
      EditorView.domEventHandlers({
        // Ctrl+clique (Cmd+clique) já adiciona um cursor (seleção múltipla); a ajuda fica em Ctrl+Shift+clique.
        mousedown(event, view) {
          if (event.button !== 0 || !(event.ctrlKey || event.metaKey) || !event.shiftKey) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos === null) return false;
          event.preventDefault();
          return showHelpAt(view, pos, false, true);
        },
      }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && on.onChange) on.onChange();
        if (u.state.field(bpField) !== u.startState.field(bpField) && on.onBreakpoints) on.onBreakpoints(bpListOf(u.state));
        if ((u.selectionSet || u.docChanged) && on.onCursor) on.onCursor(cursorOf(u.state));
      }),
  ];
  // Um EditorState por arquivo (abas): cada um guarda o seu desfazer, a seleção e os breakpoints (bpField).
  function makeState(doc, opts = {}) {
    const cursor = Math.min(Math.max(Number(opts.cursor) || 0, 0), doc.length);
    const all = opts.readOnly ? [extensions, EditorState.readOnly.of(true), EditorState.changeFilter.of(() => false)] : extensions;   // o filtro recusa também as mudanças feitas por código (formatar, paleta, renomear)
    let st = EditorState.create({ doc, extensions: all, ...(cursor ? { selection: { anchor: cursor } } : {}) });
    if (opts.breakpoints && opts.breakpoints.length) st = st.update({ effects: setBps.of(opts.breakpoints) }).state;
    return st;
  }
  const view = new EditorView({ state: makeState(o.doc || '', { cursor: o.cursor, breakpoints: o.breakpoints, readOnly: o.readOnly }), parent: mount, root: shadow });

  // Troca de tema do site (data-theme em <html>): as cores já seguem as variáveis; o flag escuro ajusta os padrões do CM.
  const observer = new MutationObserver(() => view.dispatch({ effects: darkComp.reconfigure(EditorView.darkTheme.of(isDark())) }));
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function getPresentation() {
    const top = view.scrollDOM.scrollTop;
    const block = view.lineBlockAtHeight(top);
    return {
      text: view.state.doc.toString(),
      selections: view.state.selection.ranges.map(({ anchor, head }) => ({ anchor, head })),
      scroll: {
        anchor: block.from,
        offset: (top - block.top) / view.defaultLineHeight,
        left: view.scrollDOM.scrollLeft / view.defaultCharacterWidth,
      },
    };
  }

  return {
    kind: 'codemirror',
    view,
    shadow,
    getPresentation,
    getValue: () => view.state.doc.toString(),
    setValue(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, annotations: Transaction.addToHistory.of(false), selection: { anchor: 0 } });
    },
    /** O texto passa a ser `text`, como uma edição da pessoa: só o trecho que mudou, e Ctrl+Z desfaz. */
    editText(text) {
      const old = view.state.doc.toString(); let a = 0, b = 0;
      while (a < old.length && a < text.length && old[a] === text[a]) a++;
      while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
      if (old !== text) view.dispatch({ changes: { from: a, to: old.length - b, insert: text.slice(a, text.length - b) }, userEvent: 'input' });
    },
    insertText(text) {
      view.dispatch(view.state.update(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input' }));
      view.focus();
    },
    /** Troca de aba: `getState`/`setState` guardam e restauram o EditorState inteiro (texto, desfazer, seleção, breakpoints, marcas). */
    createState: makeState,
    getState: () => view.state,
    setState(st) {
      view.setState(st);
      view.dispatch({ effects: [phraseComp.reconfigure(EditorState.phrases.of(CM_PHRASES[ctx.lang] || {})), attrComp.reconfigure(contentAttrs()), darkComp.reconfigure(EditorView.darkTheme.of(isDark())), bpGutterComp.reconfigure(bpGutterOn ? bpGutterExt() : [])] });
      if (on.onBreakpoints) on.onBreakpoints(bpListOf(view.state));
      if (on.onCursor) on.onCursor(cursorOf(view.state));
    },
    getCursorOffset: () => view.state.selection.main.head,
    format: () => formatDoc(view),
    undoDepthInfo: () => undoDepth(view.state),
    focus: () => view.focus(),
    hasFocus: () => view.hasFocus,
    getCursor: () => cursorOf(view.state),
    setMarks(cur, err, caller = false) { view.dispatch({ effects: setMarks.of({ cur, err, caller }) }); },
    /** Breakpoints: linhas pedidas, lista {line, resolved}, alternância (padrão: linha do cursor), limpeza e resposta do Worker. */
    getBreakpoints: () => bpLinesOf(view.state).sort((a, b) => a - b),
    getBreakpointList: () => bpListOf(view.state).sort((a, b) => a.line - b.line),
    setBreakpoints(lines) { view.dispatch({ effects: setBps.of(lines) }); },
    toggleBreakpoint(line) { toggleLine(line || cursorOf(view.state).line); },
    clearBreakpoints() { view.dispatch({ effects: setBps.of([]) }); },
    /** Liga/desliga a margem de breakpoints (interface de celular: desligada, sem clique para criar; os breakpoints do estado ficam guardados). */
    setBreakpointGutter(on) { bpGutterOn = !!on; view.dispatch({ effects: bpGutterComp.reconfigure(bpGutterOn ? bpGutterExt() : []) }); },
    setBreakpointInfo(list) { view.dispatch({ effects: setBpInfo.of(list) }); },
    /** Seleção principal em deslocamentos UTF-16 (`to` exclusivo), como o Run Selection pede ao Worker. */
    getSelection() { const r = view.state.selection.main; return { from: r.from, to: r.to }; },
    gotoLine(n) {
      const doc = view.state.doc;
      const line = doc.line(Math.min(Math.max(1, Math.trunc(n) || 1), doc.lines));
      view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
      view.focus();
    },
    revealLine(n) {
      if (n < 1 || n > view.state.doc.lines) return;
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(n).from, { y: 'nearest', yMargin: 24 }) });
    },
    /** Refaz o lint (a lista do workspace ou o filtro de dicas mudou). */
    relint() { view.dispatch({ effects: lintRefresh.of(null) }); },
    setLanguage(lang, tr) {
      ctx.lang = lang;
      ctx.tr = tr;
      view.dispatch({ effects: [phraseComp.reconfigure(EditorState.phrases.of(CM_PHRASES[lang] || {})), attrComp.reconfigure(contentAttrs())] }); // as legendas dos marcadores são refeitas a cada atualização
      forceLinting(view);
    },
    /** Nome da função do registro sob o cursor (para help.html#nome); null se não há palavra ou não é do registro. */
    helpWord() {
      const found = wordAt(view.state.doc.toString(), view.state.selection.main.head);
      const e = found && helpEntry(found.word);
      return e ? e.name : null;
    },
    /** F1 (via showHelpAt): dica da função conhecida sob o cursor; sem palavra, ou palavra que não é do registro, abre a página de ajuda (F1 só anuncia). */
    showHelp() {
      const found = wordAt(view.state.doc.toString(), view.state.selection.main.head);
      if (found && helpEntry(found.word)) return showHelpAt(view, view.state.selection.main.head);
      if (on.onOpenHelp) on.onOpenHelp(null);
      return true;
    },
    refresh: () => view.requestMeasure(),
    destroy() { observer.disconnect(); view.destroy(); },
  };
}
