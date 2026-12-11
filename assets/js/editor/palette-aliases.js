/** Extra search words of the palette (folded, accent-insensitive by the caller): type id -> words that also find it (docs/SHARED-COMPONENTS.md). */
export const PALETTE_ALIASES = Object.freeze({
  switch: ['contatora', 'contator', 'contactor', 'chave', 'interruptor'],
});
/** True when `q` (already folded) is part of an alias of `type`. */
export const aliasMatches = (type, q, fold) => (PALETTE_ALIASES[type] ?? []).some((w) => fold(w).includes(q));
