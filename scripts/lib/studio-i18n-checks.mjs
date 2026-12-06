// Verificação do idioma do conteúdo do Script Studio em Chrome real (Chrome DevTools Protocol), usada por
// scripts/check-script-studio-browser.mjs (--only-i18n): em en e es, a mensagem de um erro de execução (Run e Fast Run) e o
// texto de `help sin` na Command Window saem no idioma da página, com o aviso de tradução automática; em pt-BR, sem aviso.
// Ferramenta de desenvolvimento; não faz parte de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EXPECT = {
  'pt-BR': { err: /fora dos limites|Índice|índice/i, help: /seno/i, note: false },
  en: { err: /out of bound|exceeds|Index/i, help: /sine/i, note: /Machine translation/i },
  es: { err: /fuera de|límites|Índice|índice/i, help: /seno/i, note: /Traducción automática/i },
};

export async function runI18nChecks({ cdp, events, base, theme = 'light' }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 10000) => {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await ev(expr); } catch { v = false; }
      if (v) return v;
      if (Date.now() - t0 > ms) return false;
      await sleep(100);
    }
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const consoleText = () => ev("document.getElementById('console').textContent");
  const setDoc = (text) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js');
    const view = EditorView.findFromDOM(${SH}.querySelector('.cm-editor'));
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} } }); return true; })()`);
  const runBtn = async (id) => {
    await ev("document.getElementById('console').textContent = '', true");
    await ev(`document.getElementById('${id}').click(), true`);
    await waitFor("!document.getElementById('run').disabled && /\\S/.test(document.getElementById('console').textContent)", 20000);
    return consoleText();
  };

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','${theme}');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI+' '+(e.sample||''));});` });
  events.length = 0;
  await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
  const mounted = await waitFor(`document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content'))`, 20000);
  if (!mounted) { record('o editor monta', false, 'não montou'); return results; }
  await setDoc('x = [1 2 3];\ny = x(7);\n');

  const texts = {};
  for (const lang of ['en', 'es', 'pt-BR']) {
    await ev(`(() => { const s = document.getElementById('language'); s.value = '${lang}'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await sleep(500);
    const e = EXPECT[lang];
    const run = await runBtn('run');
    const fast = await runBtn('fast-run');
    const same = (t) => t.replace(/\s+/g, ' ').trim();
    record(`${lang}: erro de execução no idioma da página (Run)`, e.err.test(run), run);
    if (process.env.I18N_VERBOSE) console.log("  >", lang, JSON.stringify(run.slice(0, 120)));
    record(`${lang}: Fast Run dá a mesma mensagem que Run`, same(run) === same(fast), `${run} | ${fast}`);
    texts[lang] = same(run);
    await ev("document.getElementById('console').textContent = '', true");
    await ev("(() => { const i = document.getElementById('cmd'); i.value = 'help sin'; i.form.requestSubmit(); return true; })()");
    await waitFor("/\\S/.test(document.getElementById('console').textContent)", 8000);
    const h = await consoleText();
    record(`${lang}: help sin no idioma da página${e.note ? ' com o aviso de tradução automática' : ' sem aviso'}`,
      e.help.test(h) && (e.note ? e.note.test(h) : !/Machine translation|Traducción automática|Tradução automática/i.test(h)), h.slice(0, 160));
  }
  record('as mensagens de erro diferem entre pt-BR, en e es', new Set(Object.values(texts)).size === 3, JSON.stringify(texts));
  const csp = await ev('window.__csp');
  record('sem violações da CSP', csp.length === 0, JSON.stringify(csp));
  return results;
}
