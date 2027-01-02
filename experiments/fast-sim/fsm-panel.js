import {fsmGraph, fsmDiagramSvg} from '../../assets/js/fastsim/fsm-diagram.js';

const NS = 'http://www.w3.org/2000/svg';

/**
 * State diagram of the `fsm` block (C7): the same tables drawn as boxes and arrows, read only (the tables stay the place to edit). A table that cannot be read
 * says why instead of drawing. Redrawn at every change of the parameters.
 */
export function buildFsmPanel(comp, {h, t, get, subscribe}) {
  if (comp.type !== 'fsm') return null;
  const box = h('div', {class: 'eev-field eev-fsm-diagram'});
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('fsm.diagramLabel')); svg.style.width = '100%'; svg.style.maxHeight = '420px'; svg.style.color = 'currentColor';
  const note = h('p', {class: 'eev-field-hint', 'aria-live': 'polite', text: ''});
  box.append(h('strong', {text: t('fsm.diagramTitle')}), svg, note);
  const refresh = () => {
    const p = {};
    for (const k of ['nin', 'nout', 'stateNames', 'stateInit', 'stateTrans', 'stateOut']) p[k] = get(k);
    try {
      const g = fsmGraph(p, comp.id || 'fsm');
      svg.setAttribute('viewBox', `${g.x0} ${g.y0} ${g.width} ${g.height}`); svg.hidden = false;
      svg.innerHTML = fsmDiagramSvg(g, `fsm-${String(comp.id || 'x').replace(/[^A-Za-z0-9_-]/g, '')}`);
      note.textContent = t('fsm.diagramNote', {n: g.nodes.length, m: g.edges.length});
      note.removeAttribute('role');
    } catch (e) {
      svg.replaceChildren(); svg.hidden = true;
      note.textContent = t('fsm.diagramInvalid', {reason: String(e.message).replace(/^fastsim: [^:]*: /, '')});
      note.setAttribute('role', 'alert');
    }
  };
  subscribe(refresh); refresh();
  return box;
}
