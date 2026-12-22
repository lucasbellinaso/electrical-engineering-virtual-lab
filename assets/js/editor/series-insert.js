// Lugar de um componente de dois terminais posto em série num fio (commands.js, insertSeries). Geometria pura, sem DOM nem domínio.
import {samePoint} from './wire-geometry.js?v=1.1.183';

const STEP = 10;
const span = (a, b) => ({x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y)});
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const grow = (r, m) => ({x0: r.x0 - m, y0: r.y0 - m, x1: r.x1 + m, y1: r.y1 + m});

/**
 * @param {{x,y}[]} path polilinha ortogonal do fio, já simplificada
 * @param {{rotation:number, p:{x,y}, q:{x,y}}[]} turned os dois pinos com o componente na origem, em cada rotação possível
 * @param {{boxes?:object[], paths?:object[][], margin?:number}} [around] caixas `{x0,y0,x1,y1}` dos outros componentes e polilinhas dos outros fios, que o corpo evita quando há outro lugar
 * @returns {{rotation, position, reversed:boolean, before:{x,y}[], after:{x,y}[]}|null} `reversed`: o pino q é o primeiro no sentido do fio. `before` e `after`: os dois pedaços do fio (um ponto só = o
 *   pino cai na própria extremidade). null: nenhum trecho reto comporta o componente. Escolhe o meio do trecho mais longo, ou o lugar livre mais próximo disso.
 */
export function seriesPlacement(path, turned, {boxes = [], paths = [], margin = 8} = {}) {
  let best = null;
  const walls = [...boxes, ...paths.flatMap((pts) => pts.slice(1).map((b, i) => span(pts[i], b)))].map((r) => grow(r, 0.5));
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i], b = path[i + 1], len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y), u = {x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y)};
    for (const t of turned) {
      const d = {x: t.q.x - t.p.x, y: t.q.y - t.p.y}, along = d.x * u.x + d.y * u.y, size = Math.abs(d.x) + Math.abs(d.y);
      if (Math.abs(along) !== size || size > len || !(size > 0)) continue;
      const reversed = along < 0, lead = reversed ? t.q : t.p;
      for (let s = 0; s <= len - size; s += STEP) {
        const A = {x: a.x + u.x * s, y: a.y + u.y * s}, B = {x: A.x + u.x * size, y: A.y + u.y * size}, body = grow(span(A, B), margin);
        const blocked = walls.some((r) => overlaps(body, r)) ? 1 : 0, off = Math.abs(s + size / 2 - len / 2);
        const score = [blocked, -len, off];
        if (best && !(score.some((v, k) => v < best.score[k] && score.slice(0, k).every((x, m) => x === best.score[m])))) continue;
        best = {score, rotation: t.rotation, position: {x: A.x - lead.x, y: A.y - lead.y}, reversed,
          before: [...path.slice(0, i + 1), A].filter((q, k, all) => k === 0 || !samePoint(q, all[k - 1])), after: [B, ...path.slice(i + 1)].filter((q, k, all) => k === 0 || !samePoint(q, all[k - 1]))};
      }
    }
  }
  if (!best) return null;
  const {score, ...place} = best;
  void score;
  return place;
}
