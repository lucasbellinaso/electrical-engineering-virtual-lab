/**
 * Detecção de borda de sinais lógicos (planos C2 e C3). Mesma política de `logic`/`timer`:
 * NaN e zero são falsos, qualquer outro valor é verdadeiro. O nível anterior
 * `-1` significa "ainda não observado": a primeira amostra só registra o nível
 * inicial e nunca gera borda (não inventa borda em t = 0).
 * @module fastsim/edge-detect
 */
export const NO_LEVEL = -1;
/** Nível lógico (0 | 1) de um valor numérico. */
export const levelOf = (v) => (Number(v) !== 0 && v === v ? 1 : 0);
/** Valida o parâmetro `edge`. */
export function edgeKind(v, id) {
  const e = String(v ?? 'rising').trim().toLowerCase();
  if (e !== 'rising' && e !== 'falling') throw new Error(`fastsim: ${id}: edge deve ser rising ou falling (recebido '${v}')`);
  return e;
}
/** Há borda do tipo `edge` entre o nível anterior `prev` (0, 1 ou NO_LEVEL) e o atual `cur` (0 | 1)? */
export const isEdge = (prev, cur, edge) => prev !== NO_LEVEL && (edge === 'rising' ? prev === 0 && cur === 1 : prev === 1 && cur === 0);
