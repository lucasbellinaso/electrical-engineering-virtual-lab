// Harness compartilhado das verificações do EEVL Scripts em Chrome real (CDP). Cada studio-*-checks.mjs
// recebe `cdp` e cria o seu conjunto com createStudioHarness({ cdp }). Ferramenta de desenvolvimento.
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const SH = "document.getElementById('cm-host').shadowRoot";

export function createStudioHarness({ cdp }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, (e && e.message) || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  // Controle direto do EditorView (mesma instância de módulo do app: o import dinâmico usa a mesma URL).
  const withView = (body) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js');
    const view = EditorView.findFromDOM(${SH}.querySelector('.cm-editor')); ${body} })()`);
  const getDoc = () => withView('return view.state.doc.toString();');
  const consoleText = () => ev("document.getElementById('console').textContent");
  return { results, record, test, ev, withView, getDoc, consoleText, SH, sleep };
}
