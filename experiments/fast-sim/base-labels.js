// Camada de rótulos de tensão-base (Vb) sobre as barras das Regiões SEP com bases declaradas (Etapa B, plano unifilar). Só desenha: o cálculo é de
// `editor/region-bases-model.js` (`baseLabelPlan`). Fica no mesmo SVG do editor, em coordenadas do desenho, sem capturar o mouse.
const NS = 'http://www.w3.org/2000/svg';

export function createBaseLabelLayer({svg}) {
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'fs-base-labels'); g.setAttribute('pointer-events', 'none'); g.setAttribute('aria-hidden', 'true');
  svg.append(g);
  /** `labels`: `[{pin, zone, x, y, text}]`. Um rótulo que invadiria a caixa de outro já posto (largura estimada pelo texto, mesma faixa de 11 px) sobe em degraus de 11 px; vale para pontos próximos, não só idênticos. */
  const STEP = 11, CHAR = 6.5;
  function redraw(labels) {
    g.replaceChildren();
    const placed = [];
    for (const l of labels) {
      const text = `Vb ${l.text}`, w = text.length * CHAR, x = l.x + 6;
      let y = l.y - 6;
      while (placed.some((q) => Math.abs(q.y - y) < STEP && x < q.x + q.w && q.x < x + w)) y -= STEP;
      placed.push({x, y, w});
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('class', 'fs-base-label'); t.setAttribute('x', String(x)); t.setAttribute('y', String(y));
      t.setAttribute('data-pin', l.pin); t.setAttribute('data-zone', l.zone);
      t.textContent = text;
      g.append(t);
    }
  }
  return {redraw, group: g};
}
