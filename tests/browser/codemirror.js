// Teste de navegador do CodeMirror 6 vendorizado sob a CSP do Script Studio (ver codemirror.html).
// Executado por scripts/check-codemirror-browser.mjs; resultados em window.__cm.
const mode = new URLSearchParams(location.search).get('mode') === 'shadow' ? 'shadow' : 'document';
const state = { mode, done: false, results: [], violations: [], errors: [] };
window.__cm = state;
document.addEventListener('securitypolicyviolation', (e) => state.violations.push({ directive: e.effectiveDirective, blocked: e.blockedURI, sample: e.sample, line: e.lineNumber }));
window.addEventListener('error', (e) => state.errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => state.errors.push(String(e.reason)));
const record = (name, ok, detail = '') => state.results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: String(detail) });
const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r === undefined || r === true ? '' : r); } catch (e) { record(name, false, e && e.stack || e); } };

try {
  const cm = await import('../../assets/vendor/codemirror/index.js');
  const { EditorView, EditorState, basicSetup, StreamLanguage, octave, syntaxHighlighting, HighlightStyle, tags,
    undo, redo, undoDepth, redoDepth, openSearchPanel, closeSearchPanel, SearchQuery, setSearchQuery, findNext, getSearchQuery,
    searchPanelOpen, linter, lintGutter, forceLinting, diagnosticCount, autocompletion, startCompletion, completionStatus, keymap, lineNumbers, runScopeHandlers } = cm;

  await test('exportações principais presentes', () => {
    const need = ['EditorView', 'EditorState', 'basicSetup', 'StreamLanguage', 'octave', 'syntaxHighlighting', 'HighlightStyle', 'tags', 'undo', 'redo', 'openSearchPanel', 'SearchQuery', 'linter', 'lintGutter', 'autocompletion', 'keymap', 'lineNumbers', 'foldGutter', 'defaultKeymap', 'historyKeymap', 'searchKeymap'];
    const miss = need.filter((n) => !(n in cm));
    return miss.length ? `faltam: ${miss.join(', ')}` : true;
  });

  const style = HighlightStyle.define([
    { tag: tags.keyword, class: 'tok-keyword' }, { tag: tags.number, class: 'tok-number' },
    { tag: tags.comment, class: 'tok-comment' }, { tag: tags.string, class: 'tok-string' }, { tag: tags.variableName, class: 'tok-var' },
  ]);
  const diagSource = (view) => {
    const text = view.state.doc.toString(), i = text.indexOf('ERRO');
    return i < 0 ? [] : [{ from: i, to: i + 4, severity: 'error', message: 'marcador de teste' }];
  };
  const completer = (ctx) => {
    const w = ctx.matchBefore(/\w+/);
    if (!w) return null;
    return { from: w.from, options: [{ label: 'linspace', type: 'function' }, { label: 'logspace', type: 'function' }] };
  };
  // mode=shadow: o editor vive num ShadowRoot; style-mod então usa adoptedStyleSheets (não sujeito a style-src).
  const hostEl = document.getElementById('host');
  const scope = mode === 'shadow' ? hostEl.attachShadow({ mode: 'open' }) : document;
  const mount = mode === 'shadow' ? scope.appendChild(document.createElement('div')) : hostEl;
  const view = new EditorView({
    parent: mount,
    root: mode === 'shadow' ? scope : undefined,
    state: EditorState.create({
      doc: '',
      extensions: [basicSetup, StreamLanguage.define(octave), syntaxHighlighting(style), linter(diagSource, { delay: 0 }), lintGutter(),
        autocompletion({ override: [completer] })],
    }),
  });
  const code = '% comentario\nfor k = 1:10\n  x = k * 2.5;\nend\ns = "texto";\n';

  await test('EditorView montado com DOM esperado', () => !!scope.querySelector('.cm-editor .cm-content') && !!scope.querySelector('.cm-gutters'));
  await test('digitação via dispatch', () => {
    view.dispatch({ changes: { from: 0, insert: code } });
    return view.state.doc.toString() === code || view.state.doc.toString();
  });
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100)));
  await test('destaque de sintaxe Octave (classes geradas)', () => {
    const cls = (c) => scope.querySelectorAll('.cm-content .' + c).length;
    const got = { keyword: cls('tok-keyword'), number: cls('tok-number'), comment: cls('tok-comment'), string: cls('tok-string') };
    return got.keyword >= 2 && got.number >= 2 && got.comment >= 1 && got.string >= 1 ? true : JSON.stringify(got);
  });
  await test('desfazer/refazer', () => {
    // History exige transações separadas em tempo; força nova entrada com adição posterior.
    const before = view.state.doc.toString();
    view.dispatch({ changes: { from: view.state.doc.length, insert: 'y = 1;\n' }, userEvent: 'input.type' });
    const after = view.state.doc.toString();
    if (after === before) return 'edição não aplicada';
    const u = undo(view);
    const undone = view.state.doc.toString();
    const r = redo(view);
    const redone = view.state.doc.toString();
    return u && r && undone !== after && redone === after ? true : JSON.stringify({ u, r, undoneIsBefore: undone === before, redoneIsAfter: redone === after });
  });
  await test('atalho Mod-z via keymap (history)', () => {
    const before = view.state.doc.toString();
    view.dispatch({ changes: { from: view.state.doc.length, insert: 'z = 2;\n' }, userEvent: 'input.type' });
    const ev = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(ev);
    return view.state.doc.toString() === before ? true : 'Ctrl-Z não desfez';
  });
  await test('busca: painel, consulta e findNext', () => {
    openSearchPanel(view);
    if (!searchPanelOpen(view.state)) return 'painel não abriu';
    view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: 'end' })) });
    const q = getSearchQuery(view.state);
    view.dispatch({ selection: { anchor: 0 } });
    const found = findNext(view);
    const sel = view.state.selection.main;
    const ok = q.search === 'end' && found && view.state.sliceDoc(sel.from, sel.to) === 'end' && !!scope.querySelector('.cm-search');
    closeSearchPanel(view);
    return ok ? true : JSON.stringify({ found, sel, panel: !!scope.querySelector('.cm-search') });
  });
  await test('lint: diagnóstico e marcador na margem', async () => {
    view.dispatch({ changes: { from: 0, insert: 'ERRO\n' } });
    forceLinting(view);
    await new Promise((r) => setTimeout(r, 300));
    const n = diagnosticCount(view.state);
    return n === 1 && !!scope.querySelector('.cm-lintRange-error') ? true : `diagnósticos=${n}`;
  });
  await test('autocompletar: abre com a fonte fornecida', async () => {
    view.dispatch({ changes: { from: view.state.doc.length, insert: 'lin' }, selection: { anchor: view.state.doc.length + 3 }, userEvent: 'input.type' });
    startCompletion(view);
    await new Promise((r) => setTimeout(r, 400));
    return completionStatus(view.state) === 'active' && !!scope.querySelector('.cm-tooltip-autocomplete') ? true : `status=${completionStatus(view.state)}`;
  });
  await test('estilos do tema injetados (style-mod)', () => {
    const gutter = scope.querySelector('.cm-gutters');
    const bg = getComputedStyle(scope.querySelector('.cm-editor')).display;
    const sheets = (scope.adoptedStyleSheets || []).length + document.adoptedStyleSheets.length + scope.querySelectorAll('style').length + document.querySelectorAll('style').length;
    return gutter && bg === 'flex' && sheets > 0 ? true : JSON.stringify({ bg, sheets });
  });
  await test('sem eval/new Function (CSP bloquearia)', async () => {
    const n = state.violations.length;
    try { (0, eval)('1'); return 'eval foi permitido: CSP incorreta'; } catch { /* esperado */ }
    await new Promise((r) => setTimeout(r, 50));
    state.violations.length = n; // a violação do próprio sonda é esperada; não conta
    return true;
  });
  await new Promise((r) => setTimeout(r, 300));
  view.destroy();
} catch (e) {
  record('carregamento do módulo', false, e && e.stack || e);
}
state.done = true;
