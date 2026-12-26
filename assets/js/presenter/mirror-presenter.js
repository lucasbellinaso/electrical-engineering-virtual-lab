// Adaptador de apresentação "espelho" para aplicativos de página única: captura o DOM visível da própria página
// (assets/js/presenter/mirror.js) e o entrega ao controlador comum. Não conhece nenhum aplicativo; cada consumidor
// fornece apenas idioma, tema e, se precisar, exclusões e contexto de identidade do conteúdo (docs/PRESENTER-INTEGRATION.md).
import { createPresenterController } from './controller.js?v=1.1.107';
import { createMirrorCapture } from './mirror.js?v=1.1.90';

const LANGS = ['pt-BR', 'en', 'es'];

/** `button` abre a prévia; `getContext(root)` acrescenta identidade ao espelho quando o DOM sozinho não a revela. */
export function createMirrorPresenter({ button, source = button.ownerDocument.defaultView, previewId = 'presenter-preview',
  exclude = () => false, getContext = () => null, onHover = () => {}, announce = () => {} }) {
  const doc = source.document;
  const capture = createMirrorCapture({ source,
    exclude: node => !!node?.closest?.(`#${previewId}`) || !!exclude(node),
    cursorHidden: () => !!doc.getElementById(previewId)?.open,
    getContext });
  return createPresenterController({ button, source, onHover, announce,
    getContent: () => ({ mirror: capture.capture(),
      lang: LANGS.includes(doc.documentElement.lang) ? doc.documentElement.lang : 'en',
      theme: doc.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      options: { layout: 'mirror', showConsole: false, fontSize: 22 } }),
    onIdle: () => capture.pause(), onDestroy: () => capture.destroy() });
}
