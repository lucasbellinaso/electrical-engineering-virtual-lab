// Barra de carregamento compartilhada: mostra que a página está carregando (e não falhou) enquanto os módulos chegam.
// Contrato com a página:
//   <div class="eevl-loading" id="eevl-loading" role="status" data-app="Nome do app">…</div>   (marcação em cada HTML, ver docs/ARCHITECTURE.md)
//   <script type="module" src="…/page-loading.js">  antes do módulo do aplicativo;
//   o aplicativo sinaliza o fim com dataset.ready = '1' em <html> ou <body> (ou dataset.error = 'mensagem' em <html>, em caso de falha).
// O progresso conta os <link rel="modulepreload"> da página (ver scripts/build-module-preload.mjs) que já terminaram de chegar.
// Textos próprios (pt-BR, en, es): o locales.json do aplicativo é um dos arquivos que ainda estão sendo baixados.

export const TEXTS = {
  'pt-BR': {loading: 'Carregando {app}…', progress: 'Carregando {app}… {done} de {total} arquivos', slow: 'Isto não é uma falha: a primeira abertura baixa muitos arquivos e pode demorar em conexões lentas. As próximas aberturas serão mais rápidas.', error: 'Não foi possível carregar {app}.', errorHint: 'Verifique a conexão (ou bloqueios de rede da instituição) e recarregue a página.', reload: 'Recarregar'},
  en: {loading: 'Loading {app}…', progress: 'Loading {app}… {done} of {total} files', slow: 'This is not a failure: the first visit downloads many files and can take a while on slow connections. Later visits will be faster.', error: 'Could not load {app}.', errorHint: 'Check the connection (or network blocks at your institution) and reload the page.', reload: 'Reload'},
  es: {loading: 'Cargando {app}…', progress: 'Cargando {app}… {done} de {total} archivos', slow: 'No es un fallo: la primera apertura descarga muchos archivos y puede tardar con conexiones lentas. Las siguientes aperturas serán más rápidas.', error: 'No se pudo cargar {app}.', errorHint: 'Compruebe la conexión (o bloqueos de red de la institución) y recargue la página.', reload: 'Recargar'},
};
export const SLOW_AFTER_MS = 8000;

/** Idioma salvo (`eevl-language`) se for um dos suportados; senão o do navegador; senão pt-BR. */
export function pickLanguage(saved, browser) {
  for (const raw of [saved, browser]) {
    const l = String(raw ?? '').toLowerCase();
    if (l.startsWith('pt')) return 'pt-BR';
    if (l.startsWith('es')) return 'es';
    if (l.startsWith('en')) return 'en';
  }
  return 'pt-BR';
}

const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

/** Texto exibido para o estado dado: {state: 'loading'|'error', app, done, total, slow}. */
export function loadingMessage(lang, {state = 'loading', app = '', done = 0, total = 0, slow = false} = {}) {
  const t = TEXTS[lang] ?? TEXTS['pt-BR'], vars = {app, done, total};
  if (state === 'error') return {text: fill(t.error, vars), hint: t.errorHint, reload: t.reload};
  return {text: fill(total > 0 && done > 0 ? t.progress : t.loading, vars), hint: slow ? t.slow : '', reload: ''};
}

export function initPageLoading({doc = globalThis.document, win = globalThis.window, storage, now = () => Date.now()} = {}) {
  const box = doc?.getElementById?.('eevl-loading');
  if (!box) return null;
  const root = doc.documentElement, app = box.dataset.app || doc.title || 'EEVL';
  let saved = null;
  try { saved = (storage ?? win.localStorage)?.getItem('eevl-language'); } catch { /* armazenamento bloqueado */ }
  const lang = pickLanguage(saved, win.navigator?.language);
  const text = box.querySelector('.eevl-loading-text'), hint = box.querySelector('.eevl-loading-hint'), fillBar = box.querySelector('.eevl-loading-fill'), reload = box.querySelector('.eevl-loading-reload');
  const expected = new Set([...doc.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.href));
  for (const s of doc.querySelectorAll('script[type="module"][src]')) if (!s.hasAttribute('data-loader')) expected.add(s.src);
  const total = expected.size, seen = new Set(), started = now();
  let finished = false, timer = null, observer = null, mutations = null;

  const paint = (state) => {
    const slow = now() - started >= SLOW_AFTER_MS;
    const m = loadingMessage(lang, {state, app, done: seen.size, total, slow});
    text.textContent = m.text; hint.textContent = m.hint;
    reload.hidden = !m.reload; reload.textContent = m.reload;
    if (total) { box.dataset.determinate = ''; fillBar.style.width = `${Math.min(100, Math.round(100 * seen.size / total))}%`; }
    box.dataset.state = state;
  };
  const stop = () => { finished = true; clearInterval(timer); observer?.disconnect(); mutations?.disconnect(); };
  const fail = () => { if (finished && box.dataset.state === 'error') return; stop(); box.hidden = false; paint('error'); box.setAttribute('role', 'alert'); };
  const check = () => {
    if (root.dataset.error) return fail(), true;
    if (root.dataset.ready || doc.body?.dataset?.ready) { stop(); box.hidden = true; box.remove(); return true; }
    return false;
  };

  reload.addEventListener('click', () => win.location.reload());
  if (typeof win.PerformanceObserver === 'function') {
    const count = (entries) => { for (const e of entries) if (expected.has(e.name)) seen.add(e.name); if (!finished) paint('loading'); };
    try { observer = new win.PerformanceObserver((list) => count(list.getEntries())); observer.observe({type: 'resource', buffered: true}); } catch { observer = null; }
  }
  if (typeof win.MutationObserver === 'function') {
    mutations = new win.MutationObserver(check);
    mutations.observe(root, {attributes: true, attributeFilter: ['data-ready', 'data-error']});
    if (doc.body) mutations.observe(doc.body, {attributes: true, attributeFilter: ['data-ready']});
  }
  for (const s of doc.querySelectorAll('script[type="module"][src]')) if (!s.hasAttribute('data-loader')) s.addEventListener('error', fail);
  paint('loading');
  if (!check()) timer = setInterval(() => { if (!finished) paint('loading'); }, 1000);
  return {box, lang, total, get done() { return seen.size; }, stop};
}

if (typeof document !== 'undefined') initPageLoading();
