// Lógica pura das abas de script (sem DOM; testada em Node, tests/script-studio-tabs.test.mjs).
// Usada por app.js: ocultar extensões quando as abas não cabem, arrasto para reordenar e rolagem automática.
import { extensionOf } from './files-core.js';

export const DRAG_THRESHOLD = 5; // px de movimento antes de começar a arrastar (abaixo disso é clique)

/** Nome sem a extensão conhecida (.evls, .evlm, .m, .txt). */
export const baseName = (name) => { const e = extensionOf(name); return e ? String(name).slice(0, -e.length) : String(name); };

/**
 * Regra de colisão: com a extensão oculta, abas cujo nome sem extensão é igual ao de outra aba aberta (sem diferenciar
 * maiúsculas) continuam mostrando a extensão. Devolve, para cada nome, true se a extensão deve ficar visível.
 */
export function keepExtension(names) {
  const count = new Map();
  for (const n of names) { const k = baseName(n).toLowerCase(); count.set(k, (count.get(k) || 0) + 1); }
  return names.map((n) => count.get(baseName(n).toLowerCase()) > 1);
}

/** Passou do limiar de arrasto? */
export const pastThreshold = (dx, dy, limit = DRAG_THRESHOLD) => Math.hypot(dx, dy) >= limit;

/**
 * Posição de inserção (0..n) para um ponteiro em `x`, dadas as caixas {left, right} das abas em ordem:
 * antes da primeira cujo ponto médio está à direita de x.
 */
export function insertionSlot(rects, x) {
  let slot = 0;
  for (const r of rects) { if (x > (r.left + r.right) / 2) slot++; else break; }
  return slot;
}

/** Índice final para `move()` ao soltar a aba `from` na posição de inserção `slot` (a própria aba sai antes de reinserir). */
export const targetIndex = (from, slot) => (slot > from ? slot - 1 : slot);

/** Rolagem automática (px por quadro) quando o ponteiro está a menos de `edge` px das bordas da faixa; negativo = esquerda. */
export function autoScrollStep(x, left, right, edge = 40, max = 18) {
  if (x < left + edge) return -Math.ceil(max * Math.min(1, (left + edge - x) / edge));
  if (x > right - edge) return Math.ceil(max * Math.min(1, (x - (right - edge)) / edge));
  return 0;
}

/** Quanto rolar (scrollLeft novo) para deixar a caixa [left, right] visível numa faixa [viewLeft, viewRight] com folga `pad`. */
export function scrollToReveal(scrollLeft, viewLeft, viewRight, left, right, pad = 12) {
  if (left < viewLeft + pad) return scrollLeft - (viewLeft + pad - left);
  if (right > viewRight - pad) return scrollLeft + (right - (viewRight - pad));
  return scrollLeft;
}
