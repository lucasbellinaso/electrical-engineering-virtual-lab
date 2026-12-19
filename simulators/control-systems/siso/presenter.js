// Apresentador do SISO. Desde 19/12/2026 o app roda na própria página (sem iframe), então usa o adaptador comum de
// páginas únicas (assets/js/presenter/mirror-presenter.js): a visão compartilhada é um espelho passivo do DOM.
import { createMirrorPresenter } from '../../../assets/js/presenter/mirror-presenter.js?v=1.1.107';
import { hoverPlotlyAt } from '../../../assets/js/presenter/plotly-hover.js?v=1.1.90';

const button = document.getElementById('siso-presenter-btn');
const controller = createMirrorPresenter({ button,
  exclude: (node) => !!node?.closest?.('.siso-presenter-launch, #update'),
  onHover(point) {
    if (window.Plotly) hoverPlotlyAt(window.Plotly, [...document.querySelectorAll('.js-plotly-plot')], point);
  },
  announce: (text) => { document.getElementById('siso-presenter-status').textContent = text; },
});
button.disabled = false;
window.__sisoPresenter = controller;
