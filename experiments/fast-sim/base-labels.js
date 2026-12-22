// Camada de rótulos de tensão-base (Vb) sobre as barras das Regiões SEP com bases declaradas (Etapa B, plano unifilar). Só desenha: o cálculo é de
// `editor/region-bases-model.js` (`baseLabelPlan`). Fica no mesmo SVG do editor, em coordenadas do desenho, sem capturar o mouse.
const NS = 'http://www.w3.org/2000/svg';

export function createBaseLabelLayer({svg}) {
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'fs-base-labels'); g.setAttribute('pointer-events', 'none'); g.setAttribute('aria-hidden', 'true');
  svg.append(g);
  /** `labels`: `[{pin, zone, x, y, text}]`. Rótulos no mesmo ponto sobem em degraus de 11 px para não se sobreporem. */
  function redraw(labels) {
    g.replaceChildren();
    const used = new Map();
    for (const l of labels) {
      const key = `${Math.round(l.x)},${Math.round(l.y)}`, n = used.get(key) ?? 0;
      used.set(key, n + 1);
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('class', 'fs-base-label'); t.setAttribute('x', String(l.x + 6)); t.setAttribute('y', String(l.y - 6 - n * 11));
      t.setAttribute('data-pin', l.pin); t.setAttribute('data-zone', l.zone);
      t.textContent = `Vb ${l.text}`;
      g.append(t);
    }
  }
  return {redraw, group: g};
}
