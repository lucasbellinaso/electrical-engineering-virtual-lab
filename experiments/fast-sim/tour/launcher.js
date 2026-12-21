// Carregado sob demanda (import dinâmico) quando o tutorial abre: junta motor, passos, adaptador, textos e KaTeX local.
import {createTour} from '../../../assets/js/ui/guided-tour.js?v=1.1.138';
import {DEFAULT_EVENTS} from '../../../assets/js/ui/guided-tour-core.js?v=1.1.138';
import {buildSteps, TOUR_EVENTS} from './steps.js';
import {createFastSimTourAdapter} from './adapter.js';

export const TOUR_VERSION = 1;
export const TOUR_KEY = 'eevl-fastsim-tour-v1';
const KATEX_MODULE = '../../../assets/vendor/katex/katex.mjs';
const KATEX_CSS = new URL('../../../assets/vendor/katex/katex.min.css', import.meta.url).href;
const FALLBACK = {
  en: 'The tutorial is in Portuguese (pt-BR) for now.',
  es: 'El tutorial está por ahora en portugués (pt-BR).',
};

let dict = null, katex = null, current = null, warned = false;

async function load() {
  if (!dict) dict = await (await fetch(new URL('./tour-locales.json', import.meta.url), {cache: 'no-cache'})).json();
  if (!katex) {
    try {
      katex = (await import(KATEX_MODULE)).default;
      if (!document.querySelector('link[data-gt-katex]')) {
        const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = KATEX_CSS; link.dataset.gtKatex = '';
        document.head.append(link);
      }
    } catch { katex = null; }   // sem KaTeX o LaTeX aparece como código
  }
}
const renderMath = (tex, doc) => {
  const node = doc.createElement('span');
  if (!katex) return null;
  katex.render(tex, node, {displayMode: false, throwOnError: true, trust: false, output: 'htmlAndMathml', strict: 'ignore'});
  return node;
};

/** Texto do tutorial no idioma do aplicativo; falta de tradução cai em pt-BR. Chaves de controles do app (`{ui:…}`) vão ao `tr` do app. */
export const tourTextFor = (host, key, params) => {
  if (!/^(?:tour|gt)\./.test(key)) return host.tr(key, params);
  const raw = dict?.[host.lang()]?.[key] ?? dict?.['pt-BR']?.[key];
  return raw === undefined ? key : raw.replace(/\{(\w+)\}/g, (m, k) => (params && k in params ? String(params[k]) : m));
};

export function isTourOpen() { return !!current?.isOpen; }

/** Abre (ou retoma) o tutorial. `host` vem de app.js. Devolve o controlador do motor. */
export async function openFastSimTour(host, {stepId, path = 'build'} = {}) {
  await load();
  if (current?.isOpen) { current.goTo(stepId); return current; }
  const lang = host.lang();
  if (lang !== 'pt-BR' && !dict[lang] && !warned) { warned = true; host.say(FALLBACK[lang] ?? FALLBACK.en); }
  host.tourText = (key, params) => tourTextFor(host, key, params);
  const adapter = createFastSimTourAdapter(host);
  const tr = (key, params) => tourTextFor(host, key, params);
  const tour = createTour({
    steps: buildSteps(), adapter, tr, renderMath, store: host.store, storageKey: TOUR_KEY, version: TOUR_VERSION,
    validate: {events: [...new Set([...DEFAULT_EVENTS, ...TOUR_EVENTS])]},
    onClose: (status) => { adapter.dispose(); document.removeEventListener('languagechange', onLang); document.removeEventListener('fastsim:tour-event', onTab); current = null; host.onTourClosed?.(status); },
  });
  const onLang = () => tour.refresh();
  document.addEventListener('languagechange', onLang);
  // Mudar de aba de projeto ou fechar a aba do tutorial pausa o tutorial (o registro guarda o passo).
  const onTab = (e) => { if (e.detail === 'tab:changed' && tour.isOpen && !host.isTourTab()) tour.pause(); };
  document.addEventListener('fastsim:tour-event', onTab);
  current = tour;
  const ok = await adapter.openTutorial(path);
  if (!ok) { tour.destroy(); adapter.dispose(); current = null; return null; }
  await tour.start({stepId, path});
  return tour;
}
