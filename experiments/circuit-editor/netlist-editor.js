// Text editor of the netlist panel. CodeMirror 6 (vendored in assets/vendor/codemirror/, same copy as the EEVL Scripts but its own
// small setup: line numbers, history, diagnostics gutter, no EEVL Scripts code) mounted in a ShadowRoot (the page CSP `style-src 'self'`
// blocks the <style> that style-mod injects into the document; in a ShadowRoot it uses adoptedStyleSheets). If CodeMirror cannot
// be loaded, a <textarea> with the same API is used (no gutter markers, diagnostics only in the list).
// API: {kind, getText, setText(text,{preserve}), setReadOnly, setDiagnostics([{line,message}]), focus, hasFocus, goToLine, select, setLabel, destroy}
import {matchLine, minimalChange} from './netlist-text-core.js?v=1.1.183';

const CM_URL = '../../assets/vendor/codemirror/index.js';

export async function createNetlistEditor(o) {
  try { return await createCodeMirror(o, await import(CM_URL)); }
  catch (e) { console.warn('Netlist editor: CodeMirror unavailable, using a textarea.', e); return createTextarea(o); }
}

function createCodeMirror({host, label, text = '', onChange = () => {}, onApply = () => {}, onFocus = () => {}, onBlur = () => {}}, cm) {
  if (!('adoptedStyleSheets' in Document.prototype) || !('replaceSync' in CSSStyleSheet.prototype)) throw new Error('adoptedStyleSheets unavailable');
  const {EditorView, EditorState, Compartment, Annotation, Transaction, Prec, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
    highlightSpecialChars, drawSelection, history, historyKeymap, defaultKeymap, lintGutter, setDiagnostics, Decoration, ViewPlugin} = cm;
  const programmatic = Annotation.define();
  const shadow = host.attachShadow({mode: 'open'});
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(':host{display:flex;min-width:0;min-height:0}.nl-mount{flex:1;min-width:0;min-height:0;display:flex}.nl-mount>.cm-editor{flex:1;min-width:0}');
  shadow.adoptedStyleSheets = [sheet];
  const mount = document.createElement('div'); mount.className = 'nl-mount'; shadow.append(mount);

  const V = (n, f) => `var(${n}, ${f})`;
  const theme = EditorView.theme({
    '&': {height: '100%', fontSize: V('--ce-nl-fs', '12px'), color: V('--ink', '#172f43'), backgroundColor: V('--paper', '#fff')},
    '&.cm-focused': {outline: `3px solid ${V('--blue', '#1264a2')}`, outlineOffset: '-3px'},
    '.cm-scroller': {fontFamily: '"DejaVu Sans Mono","Liberation Mono",Consolas,monospace', lineHeight: '1.5', overflow: 'auto'},
    '.cm-content': {padding: '4px 0', caretColor: V('--ink', '#172f43')},
    '.cm-line': {padding: '0 8px'},
    '.cm-cursor, .cm-dropCursor': {borderLeftColor: V('--ink', '#172f43'), borderLeftWidth: '2px'},
    '.cm-gutters': {backgroundColor: V('--soft', '#f0f4f5'), color: V('--muted', '#5b6d79'), borderRight: `1px solid ${V('--line', '#dce4e7')}`},
    '.cm-lineNumbers .cm-gutterElement': {padding: '0 6px 0 4px', minWidth: '2.2em', boxSizing: 'border-box'},
    '.cm-activeLine': {backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 8%, transparent)'},
    '.cm-activeLineGutter': {backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 14%, transparent)', color: V('--ink', '#172f43')},
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 30%, transparent)'},
    '.cm-nl-title': {fontWeight: '700'},
    '.cm-nl-comment': {color: V('--muted', '#5b6d79'), fontStyle: 'italic'},
    '.cm-nl-layout': {color: V('--muted', '#5b6d79')},
    '.cm-nl-dir': {color: V('--blue', '#1264a2')},
    '.cm-lintRange-error': {backgroundImage: 'none', textDecoration: 'underline wavy #ba3535', textUnderlineOffset: '3px'},
    '.cm-line.cm-nl-err': {backgroundColor: 'color-mix(in srgb, #ba3535 14%, transparent)'},
  });
  // line classes: title (line 1), `*` comments, `* @layout` comments, `.directives`
  const cls = (line, n) => {
    const t = line.trim();
    if (n === 1) return 'cm-nl-title';
    if (/^\*\s*@/.test(t)) return 'cm-nl-layout';
    if (t[0] === '*' || t[0] === ';') return 'cm-nl-comment';
    return t[0] === '.' ? 'cm-nl-dir' : '';
  };
  const lineClasses = ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = this.build(view); }
    update(u) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view); }
    build(view) {
      const ranges = [], seen = new Set();
      for (const {from, to} of view.visibleRanges) for (let pos = from; pos <= to;) {
        const line = view.state.doc.lineAt(pos);
        if (!seen.has(line.from)) { seen.add(line.from); const c = cls(line.text, line.number); if (c) ranges.push(Decoration.line({class: c}).range(line.from)); }
        pos = line.to + 1;
      }
      return Decoration.set(ranges);
    }
  }, {decorations: (v) => v.decorations});

  const labelComp = new Compartment(), roComp = new Compartment();
  const attrs = (l) => EditorView.contentAttributes.of({'aria-label': l, 'aria-multiline': 'true', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off'});
  const view = new EditorView({
    parent: mount,
    state: EditorState.create({doc: text, extensions: [
      Prec.highest(keymap.of([{key: 'Mod-Enter', run: () => { onApply(); return true; }}])),
      history(), keymap.of([...defaultKeymap, ...historyKeymap]),
      lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), highlightSpecialChars(), drawSelection(), lintGutter(),
      theme, lineClasses,
      labelComp.of(attrs(label)), roComp.of([]),
      EditorView.domEventHandlers({focus: () => { onFocus(); }, blur: () => { onBlur(); }}),
      EditorView.updateListener.of((u) => { if (u.docChanged && !u.transactions.some((t) => t.annotation(programmatic))) onChange(u.state.doc.toString()); }),
    ]}),
  });
  return {
    kind: 'codemirror', view,
    getText: () => view.state.doc.toString(),
    /** Replace the whole text by the minimal change (not an undo step of the editor); keeps scroll, and the caret follows its line when it was inside the changed part. */
    setText(next, {preserve = true} = {}) {
      const old = view.state.doc.toString(), ch = minimalChange(old, next);
      if (!ch) return false;
      const sc = view.scrollDOM, top = sc.scrollTop, left = sc.scrollLeft, sel = view.state.selection.main;
      const spec = {changes: ch, annotations: [programmatic.of(true), Transaction.addToHistory.of(false)]};
      if (preserve && sel.head >= ch.from && sel.head <= ch.to) {
        const line = view.state.doc.lineAt(sel.head), col = sel.head - line.from;
        const n = matchLine(old, next, line.number);
        const lines = next.split('\n'); let start = 0; for (let i = 0; i < n - 1; i++) start += lines[i].length + 1;
        spec.selection = {anchor: Math.min(start + Math.min(col, (lines[n - 1] ?? '').length), next.length)};
      }
      view.dispatch(spec);
      if (preserve) { sc.scrollTop = top; sc.scrollLeft = left; requestAnimationFrame(() => { sc.scrollTop = top; sc.scrollLeft = left; }); }
      return true;
    },
    setReadOnly(v) { view.dispatch({effects: roComp.reconfigure(v ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [])}); },
    setDiagnostics(list) {
      const doc = view.state.doc;
      view.dispatch(setDiagnostics(view.state, list.filter((d) => d.line >= 1 && d.line <= doc.lines).map((d) => {
        const l = doc.line(d.line); return {from: l.from, to: Math.max(l.to, Math.min(l.from + 1, doc.length)), severity: d.severity ?? 'error', message: d.message};
      })));
    },
    focus() { view.focus(); },
    hasFocus: () => view.hasFocus,
    goToLine(n, col = 1) {
      const doc = view.state.doc, l = doc.line(Math.min(Math.max(n, 1), doc.lines));
      view.dispatch({selection: {anchor: Math.min(l.from + Math.max(col - 1, 0), l.to)}, effects: EditorView.scrollIntoView(l.from, {y: 'center'})});
      view.focus();
    },
    /** Select [col1, col2) of a 1-based line (used by tests and callers that replace a token). */
    select(n, col1, col2 = col1) {
      const l = view.state.doc.line(n); view.dispatch({selection: {anchor: l.from + col1 - 1, head: l.from + col2 - 1}}); view.focus();
    },
    setLabel(l) { view.dispatch({effects: labelComp.reconfigure(attrs(l))}); },
    destroy() { view.destroy(); },
  };
}

function createTextarea({host, label, text = '', onChange = () => {}, onApply = () => {}, onFocus = () => {}, onBlur = () => {}}) {
  const ta = document.createElement('textarea');
  ta.className = 'ce-nl-textarea'; ta.value = text; ta.spellcheck = false; ta.wrap = 'off'; ta.setAttribute('aria-label', label);
  host.append(ta);
  ta.addEventListener('input', () => onChange(ta.value));
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onApply(); } });
  ta.addEventListener('focus', () => onFocus()); ta.addEventListener('blur', () => onBlur());
  const offsetOf = (n, col = 1) => { const lines = ta.value.split('\n'); let p = 0; for (let i = 0; i < Math.min(n, lines.length) - 1; i++) p += lines[i].length + 1; return Math.min(p + col - 1, ta.value.length); };
  return {
    kind: 'textarea',
    getText: () => ta.value,
    setText(next, {preserve = true} = {}) {
      if (ta.value === next) return false;
      const top = ta.scrollTop, left = ta.scrollLeft, caret = ta.selectionStart, old = ta.value;
      const line = old.slice(0, caret).split('\n').length, col = caret - old.lastIndexOf('\n', caret - 1) - 1;
      ta.value = next;
      if (preserve) { const p = offsetOf(matchLine(old, next, line), col + 1); ta.setSelectionRange(p, p); ta.scrollTop = top; ta.scrollLeft = left; }
      return true;
    },
    setReadOnly(v) { ta.readOnly = v; },
    setDiagnostics() {},
    focus() { ta.focus(); },
    hasFocus: () => document.activeElement === ta,
    goToLine(n, col = 1) { ta.focus(); const p = offsetOf(n, col); ta.setSelectionRange(p, p); },
    select(n, c1, c2 = c1) { ta.focus(); ta.setSelectionRange(offsetOf(n, c1), offsetOf(n, c2)); },
    setLabel(l) { ta.setAttribute('aria-label', l); },
    destroy() { ta.remove(); },
  };
}
