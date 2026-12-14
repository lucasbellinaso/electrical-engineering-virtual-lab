import {renderLatexSvg} from '../../assets/js/graphics/latex-svg.js';

/** Linear transfer function of the selected integrator, with zero initial state and no limiting. */
export function integratorTransferLatex(domain, method) {
  if (domain === 'continuous' || !domain) return 'G(s)=\\frac{K_i}{s}';
  const c = domain === 'discretized' ? 'K_iT_s' : 'K_i';
  if (method === 'impulse' || method === 'backward') return `G(z)=\\frac{${c}z}{z-1}`;
  if (method === 'tustin' || method === 'trapezoidal') return `G(z)=\\frac{${c}(z+1)}{2(z-1)}`;
  return `G(z)=\\frac{${c}}{z-1}`;
}

export function buildIntegratorPanel(comp, {h, t, get, subscribe}) {
  if (comp.type !== 'integrator') return null;
  const box = h('div', {class: 'eev-field eev-integrator-transfer'});
  const title = h('strong', {text: t('integrator.transfer')});
  const equation = h('div', {'aria-live': 'polite'});
  const note = h('p', {class: 'eev-field-hint', text: t('integrator.linearNote')});
  box.append(title, equation, note);
  let version = 0;
  const update = () => {
    const domain = get('domain') || 'continuous';
    const method = domain === 'discretized' ? (get('dmethod') || 'tustin') : (get('imethod') || 'forward');
    const tex = integratorTransferLatex(domain, method), n = ++version;
    equation.textContent = tex;
    renderLatexSvg(tex, {document: box.ownerDocument, fontSize: 18, color: '#000000'}).then(({svg}) => {
      if (n !== version || !box.isConnected) return;
      const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
      const node = box.ownerDocument.importNode(parsed.documentElement, true);
      node.style.maxWidth = '100%'; node.style.height = 'auto';
      for (const el of node.querySelectorAll('[fill]')) if (el.getAttribute('fill') === 'rgb(0, 0, 0)' || el.getAttribute('fill') === '#000000') el.setAttribute('fill', 'currentColor');
      equation.replaceChildren(node);
    }).catch(() => {});
  };
  subscribe(update); update();
  return box;
}
