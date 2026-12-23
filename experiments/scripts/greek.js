// Letras gregas do EEVL Scripts (sem DOM): dados da paleta e da sugestão `\nome`, usados por app.js (paleta, linha de
// comando, textarea de reserva) e por editor.js (autocompletar do CodeMirror).
import { tokenize } from '../../assets/js/script/lexer.js';
import { GREEK_ENTRIES } from '../../assets/js/math-notation/greek.js';

export { cap, GREEK, GREEK_ENTRIES } from '../../assets/js/math-notation/greek.js';
export const isConstant = (ch) => ch === 'π';

// Está o ponto `col` da linha dentro de texto (aspas) ou comentário? Usa o lexer do EEVL Scripts.
export function inStringOrComment(lineText, col) {
  const prefix = lineText.slice(0, col);
  let result;
  try { result = tokenize(prefix); } catch { return false; }
  const strs = result.tokens.filter((t) => t.type === 'str');
  const open = result.errors.some((er) => er.code === 'unterminatedString');
  if (open && strs.some((t) => t.end >= prefix.length)) return true;
  for (let i = prefix.indexOf('%'); i >= 0; i = prefix.indexOf('%', i + 1)) {
    if (!strs.some((t) => t.start < i && i < t.end)) return true;
  }
  return false;
}

// Sugestões para o que foi digitado depois da `\`: [{ch, cmd, key}] (até 8). Maiúscula inicial dá a maiúscula.
export function matchGreek(q) {
  const upperQuery = q[0] >= 'A' && q[0] <= 'Z';
  const low = q.toLowerCase();
  const items = [];
  for (const g of GREEK_ENTRIES) {
    if (upperQuery && !g.upper) continue;
    const name = g.names.find((n) => n.toLowerCase().startsWith(low));
    if (name) items.push({ ch: g.ch, cmd: `\\${name}`, key: g.key });
  }
  return items.slice(0, 8);
}

/**
 * Sugestão de letra grega para o texto da linha até o cursor (`lineBefore`). Devolve null se o final não é `\letras`,
 * se está dentro de texto/comentário ou se nada combina; senão {start, items} com `start` = coluna (0-based) da `\`.
 */
export function greekQuery(lineBefore) {
  const m = /\\([A-Za-z]+)$/.exec(lineBefore);
  if (!m) return null;
  if (inStringOrComment(lineBefore.slice(0, m.index), m.index)) return null;
  const items = matchGreek(m[1]);
  return items.length ? { start: m.index, items } : null;
}
