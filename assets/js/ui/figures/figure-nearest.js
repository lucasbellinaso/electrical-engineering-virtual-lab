// Script Studio · ponto de uma curva mais próximo de um clique, em coordenadas de tela (sem DOM; testado em Node).
// Usado pelo menu da figura ("Inserir datatip aqui"): cada série vira uma lista de vértices em pixels e o clique vale como "sobre a curva"
// quando está a no máximo `tol` px de um vértice ou, nas séries com linha, de um segmento. O datatip vai ao vértice mais próximo do clique.

export const HIT_TOLERANCE = 14;

const fin = (v) => Number.isFinite(v);
/** Distância do ponto (px, py) ao segmento (ax, ay)-(bx, by). */
export function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax; const dy = by - ay; const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * `curves`: [{ xs: [px...], ys: [py...], lines: boolean }] (NaN/null quebram a linha). Devolve { curve, index, dist } do vértice mais próximo
 * da série mais próxima do clique, ou null se nenhuma está a `tol` px. Empate: a primeira série.
 */
export function nearestPoint(curves, px, py, tol = HIT_TOLERANCE) {
  let best = null;
  curves.forEach((c, ci) => {
    let reach = Infinity; let vi = -1; let vd = Infinity;
    for (let i = 0; i < c.xs.length; i++) {
      if (!fin(c.xs[i]) || !fin(c.ys[i])) continue;
      const d = Math.hypot(px - c.xs[i], py - c.ys[i]);
      if (d < vd) { vd = d; vi = i; }
      if (d < reach) reach = d;
      if (c.lines && i > 0 && fin(c.xs[i - 1]) && fin(c.ys[i - 1])) reach = Math.min(reach, segmentDistance(px, py, c.xs[i - 1], c.ys[i - 1], c.xs[i], c.ys[i]));
    }
    if (vi >= 0 && reach <= tol && (!best || reach < best.reach)) best = { curve: ci, index: vi, dist: vd, reach };
  });
  return best ? { curve: best.curve, index: best.index, dist: best.dist } : null;
}
