// Marcas do fio agrupado (Etapa U2b, docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md 6.1): um traço oblíquo por condutor sobre o fio e a etiqueta do conjunto (ABC, ABCN, AB, A).
// Geometria pura, sem DOM: o editor só desenha o que esta função devolve. Nunca une dois condutores: é só a anotação do fio, que já é um fio comum do documento.
import {canonicalSet} from '../conductors.js?v=1.1.183';

/** Comprimento mínimo (px) do trecho mais longo para caber os traços; fios menores ficam sem marcas (a cor e a espessura já indicam o feixe). */
export const MIN_MARK_SEGMENT = 24;
const TICK_GAP = 5, TICK_HALF = 5, TICK_SLANT = 3, LABEL_OFFSET = 17, VERTICAL_LABEL_GAP = TICK_HALF + TICK_SLANT + 4;

/**
 * Marcas de um fio agrupado: `points` é a polilinha do fio (vértices em coordenadas do mundo), `set` o conjunto de condutores ('ABC').
 * Devolve `{ticks: [{x1,y1,x2,y2}], label: {x, y, text, anchor}}` no meio do trecho mais longo (o primeiro, em empate), ou null se o conjunto é inválido,
 * a polilinha é degenerada ou o trecho é curto demais. Os traços são paralelos e oblíquos (inclinados 3 px ao longo do fio) para ler como "feixe de N condutores".
 */
export function conductorMarks(points, set) {
  const c = canonicalSet(String(set ?? ''));
  if (!c.ok || !Array.isArray(points) || points.length < 2) return null;
  let best = null;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1], len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(len > 0)) continue;
    if (!best || len > best.len) best = {a, b, len};
  }
  const n = c.list.length;
  if (!best || best.len < Math.max(MIN_MARK_SEGMENT, n * TICK_GAP + 14)) return null;
  const ux = (best.b.x - best.a.x) / best.len, uy = (best.b.y - best.a.y) / best.len, nx = -uy, ny = ux;
  const mx = (best.a.x + best.b.x) / 2, my = (best.a.y + best.b.y) / 2;
  const ticks = c.list.map((_, k) => {
    const o = (k - (n - 1) / 2) * TICK_GAP, cx = mx + ux * o, cy = my + uy * o;
    return {x1: cx - nx * TICK_HALF - ux * TICK_SLANT, y1: cy - ny * TICK_HALF - uy * TICK_SLANT, x2: cx + nx * TICK_HALF + ux * TICK_SLANT, y2: cy + ny * TICK_HALF + uy * TICK_SLANT};
  });
  // fio horizontal: etiqueta centrada acima do fio. Fio vertical: etiqueta À DIREITA, começando depois das marcas (anchor 'start', sem centralizar), para que nomes longos
  // como ABCN cresçam para longe do fio em vez de cobrir as marcas.
  if (Math.abs(nx) > Math.abs(ny)) return {ticks, label: {x: mx + VERTICAL_LABEL_GAP, y: my + 4, text: c.set, anchor: 'start'}};
  const sign = ny < 0 ? 1 : -1;
  return {ticks, label: {x: mx + sign * nx * LABEL_OFFSET, y: my + sign * ny * LABEL_OFFSET + 4, text: c.set, anchor: 'middle'}};
}
