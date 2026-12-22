// Small code editor shared by the Scripts tabs of FastSim and EEVL Spice: CodeMirror 6 (vendored, same copy as the EEVL Scripts) with the Octave/MATLAB highlighting mode,
// mounted in a ShadowRoot (the page CSP `style-src 'self'` blocks <style> injected into the document; a ShadowRoot uses adoptedStyleSheets).
// Falls back to a monospace <textarea> with the same API when CodeMirror cannot load.
// API: {kind, getText, setText(text), focus, hasFocus, insertLines(lines), reveal(from, to), setLabel(text), destroy}  (reveal: select the range and scroll it into view). Colours follow the theme tokens (--ink, --paper, --blue...).
const CM_URL = '../../vendor/codemirror/index.js';

// language: 'octave' (default, the Scripts tabs), 'c' (Simple C Function) or 'evlm' (model text, docs/evlm/README.md: C and scripts inside fences).
export async function createCodeEditor({host, label, text = '', onChange = () => {}, language = 'octave'}) {
  try {
    const cm = await import(CM_URL);
    const evlm = language === 'evlm' ? (await import('./evlm-mode.js')).createEvlmMode({octave: cm.octave, c: cm.cLanguage}) : null;
    return createCodeMirror({host, label, text, onChange, language, evlm}, cm);
  }
  catch (e) { console.warn('CodeMirror unavailable, using a textarea.', e); return createTextarea({host, label, text, onChange}); }
}

function createCodeMirror({host, label, text, onChange, language, evlm = null}, cm) {
  if (!('adoptedStyleSheets' in Document.prototype) || !('replaceSync' in CSSStyleSheet.prototype)) throw new Error('adoptedStyleSheets unavailable');
  const {EditorView, EditorState, Compartment, Annotation, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, history, historyKeymap,
    defaultKeymap, indentWithTab, StreamLanguage, octave, HighlightStyle, syntaxHighlighting, tags, bracketMatching, indentOnInput} = cm;
  const programmatic = Annotation.define();
  const shadow = host.attachShadow({mode: 'open'});
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(':host{display:flex;min-width:0;min-height:0}.fs-mount{flex:1;min-width:0;min-height:0;display:flex}.fs-mount>.cm-editor{flex:1;min-width:0}');
  shadow.adoptedStyleSheets = [sheet];
  const mount = document.createElement('div'); mount.className = 'fs-mount'; shadow.append(mount);
  const V = (n, f) => `var(${n}, ${f})`;
  const theme = EditorView.theme({
    '&': {height: '100%', fontSize: V('--eevl-code-font-size', '12.5px'), color: V('--ink', '#172f43'), backgroundColor: V('--paper', '#fff')},
    '&.cm-focused': {outline: `3px solid ${V('--blue', '#1264a2')}`, outlineOffset: '-3px'},
    '.cm-scroller': {fontFamily: '"DejaVu Sans Mono","Liberation Mono",Consolas,monospace', lineHeight: '1.5', overflow: 'auto'},
    '.cm-content': {padding: '4px 0', caretColor: V('--ink', '#172f43')},
    '.cm-line': {padding: '0 8px'},
    '.cm-cursor, .cm-dropCursor': {borderLeftColor: V('--ink', '#172f43'), borderLeftWidth: '2px'},
    '.cm-gutters': {backgroundColor: V('--soft', '#f0f4f5'), color: V('--muted', '#5b6d79'), borderRight: `1px solid ${V('--line', '#dce4e7')}`},
    '.cm-activeLine': {backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 8%, transparent)'},
    '.cm-activeLineGutter': {backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 14%, transparent)', color: V('--ink', '#172f43')},
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {backgroundColor: 'color-mix(in srgb, var(--blue, #1264a2) 30%, transparent)'},
  });
  const highlight = HighlightStyle.define([
    {tag: [tags.keyword, tags.controlKeyword, tags.definitionKeyword], color: V('--blue', '#1264a2'), fontWeight: '600'},
    {tag: [tags.comment, tags.lineComment, tags.blockComment], color: V('--muted', '#5b6d79'), fontStyle: 'italic'},
    {tag: [tags.string, tags.special(tags.string)], color: V('--fs-code-string', '#1b7a3a')},
    {tag: [tags.number, tags.bool, tags.atom], color: V('--fs-code-number', '#a8531a')},
    {tag: [tags.standard(tags.variableName), tags.function(tags.variableName)], color: V('--fs-code-fn', '#6a3fa0')},
  ]);
  const labelComp = new Compartment(), readOnlyComp = new Compartment();
  const attrs = (l) => EditorView.contentAttributes.of({'aria-label': l ?? '', 'aria-multiline': 'true'});
  const view = new EditorView({
    parent: mount,
    state: EditorState.create({doc: text, extensions: [
      lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(), history(), bracketMatching(), indentOnInput(),
      StreamLanguage.define(evlm ?? (language === 'c' ? cm.cLanguage : octave)), syntaxHighlighting(highlight), theme, labelComp.of(attrs(label)), readOnlyComp.of(EditorState.readOnly.of(false)),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.updateListener.of((u) => { if (u.docChanged && !u.transactions.some((t) => t.annotation(programmatic))) onChange(); }),
    ]}),
  });
  return {
    kind: 'codemirror',
    getText: () => view.state.doc.toString(),
    setText(t) { view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: t}, annotations: programmatic.of(true)}); },
    focus: () => view.focus(),
    hasFocus: () => view.hasFocus,
    /** Inserts the lines as a block after the line of the cursor (a blank line before it), user edit: onChange fires. */
    insertLines(lines) {
      const line = view.state.doc.lineAt(view.state.selection.main.head), text = '\n\n' + lines.join('\n');
      view.dispatch({changes: {from: line.to, insert: text}, selection: {anchor: line.to + text.length}, scrollIntoView: true}); view.focus();
    },
    reveal(from, to) { view.dispatch({selection: {anchor: from, head: to}, effects: EditorView.scrollIntoView(from, {y: 'center'})}); view.focus(); },
    refresh: () => view.requestMeasure(),
    setLabel(l) { view.dispatch({effects: labelComp.reconfigure(attrs(l))}); },
    /** Read only for the person: the text can still be read, selected and copied, and setText still works. */
    setReadOnly(on) { view.dispatch({effects: readOnlyComp.reconfigure(EditorState.readOnly.of(!!on))}); },
    destroy() { view.destroy(); },
  };
}

function createTextarea({host, label, text, onChange}) {
  const ta = document.createElement('textarea');
  ta.className = 'fs-textarea'; ta.value = text; ta.spellcheck = false; ta.setAttribute('autocomplete', 'off');
  if (label) ta.setAttribute('aria-label', label);
  ta.addEventListener('input', onChange);
  host.append(ta);
  return {kind: 'textarea', getText: () => ta.value, setText(t) { ta.value = t; }, focus: () => ta.focus(),
    hasFocus: () => document.activeElement === ta,
    insertLines(lines) {
      const at = ta.value.indexOf('\n', ta.selectionStart), pos = at < 0 ? ta.value.length : at, text = '\n\n' + lines.join('\n');
      ta.value = ta.value.slice(0, pos) + text + ta.value.slice(pos); ta.setSelectionRange(pos + text.length, pos + text.length); ta.dispatchEvent(new Event('input')); ta.focus();
    },
    reveal(from, to) { ta.focus(); ta.setSelectionRange(from, to); const line = ta.value.slice(0, from).split('\n').length - 1; ta.scrollTop = Math.max(0, line * 19 - ta.clientHeight / 2); },
    refresh() {}, setLabel(l) { ta.setAttribute('aria-label', l); }, setReadOnly(on) { ta.readOnly = !!on; }, destroy() { ta.remove(); }};
}
