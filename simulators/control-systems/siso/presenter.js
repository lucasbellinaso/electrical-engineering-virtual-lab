// The original app and its numerical state remain in the source iframe.
import { createPresenterController } from '../../../assets/js/presenter/controller.js?v=1.1.107';
import { createMirrorCapture } from '../../../assets/js/presenter/mirror.js?v=1.1.90';
import { hoverPlotlyAt } from '../../../assets/js/presenter/plotly-hover.js?v=1.1.90';

const frame = document.querySelector('.legacy-frame'), button = document.getElementById('siso-presenter-btn');
let capture = null, generation = 0, key = '', revision = 0;
const controller = createPresenterController({ button,
  getContent() {
    const snapshot = capture?.capture();
    if (snapshot) {
      const next = `${generation}:${snapshot.revision}`;
      if (next !== key) { key = next; revision++; }
    }
    return { mirror: snapshot ? { ...snapshot, revision } : null,
      lang: ['pt-BR','en','es'].includes(document.documentElement.lang) ? document.documentElement.lang : 'en',
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      options: { layout: 'mirror', showConsole: false, fontSize: 22 } };
  },
  onHover(point) {
    const Plotly = frame.contentWindow?.Plotly;
    if (Plotly) hoverPlotlyAt(Plotly, [...frame.contentDocument.querySelectorAll('.js-plotly-plot')], point);
  },
  announce: text => { document.getElementById('siso-presenter-status').textContent = text; },
  onDestroy: () => { capture?.destroy(); frame.removeEventListener('load', attach); },
});
function attach() {
  if (!frame.contentDocument?.body || !frame.contentWindow?.Plotly) return;
  capture?.destroy(); generation++;
  capture = createMirrorCapture({ source: frame.contentWindow });
  button.disabled = false;
  controller.refresh(true);
}
frame.addEventListener('load', attach);
if (frame.contentDocument?.readyState === 'complete') attach();
window.__sisoPresenter = controller;
