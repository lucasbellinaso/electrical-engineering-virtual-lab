// EEVL Scripts · pesquisa aberta por link (docs/SCRIPT-STUDIO.md, "Script protegido e análise própria"): as regras, sem DOM. O script do autor roda numa sessão nova;
// quando termina, o Workspace dele fica guardado (`base`), e tudo o que o leitor roda depois acontece em outra sessão, que começa desse Workspace. As figuras das
// duas sessões têm a mesma numeração por dentro; no painel, as do leitor são A1, A2...

/** Past any number a script gives to a figure: `figure(1001)` of the author is still the author's. */
export const READER_FIG = 2 ** 50;

/** Se dois valores do snapshot (números, textos, matrizes com arrays tipados, estruturas, células, tabelas) são iguais; NaN é igual a NaN. */
export function sameValue(a, b) {
  if (Object.is(a, b) || a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (ArrayBuffer.isView(a) || Array.isArray(a)) {
    if (a.constructor !== b.constructor || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!(typeof a[i] === 'object' ? sameValue(a[i], b[i]) : a[i] === b[i] || Object.is(a[i], b[i]))) return false;
    return true;
  }
  if (a instanceof Map) return b instanceof Map && sameValue([...a], [...b]);
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && sameValue(a[k], b[k]));
}
/** De quem é cada variável: 'author', 'changed' (do autor, com outro valor) ou 'reader'. `base` e `env`: os Workspaces do autor e o atual. */
export const ownership = (base, env) => new Map(Object.keys(env).map((k) => [k, !Object.hasOwn(base, k) ? 'reader' : sameValue(base[k], env[k]) ? 'author' : 'changed']));

/** As operações de figura da sessão do leitor, com os números do painel. `open`: os números do leitor que estão no painel (fechar tudo só alcança esses). */
export function readerFigures(msg, open = []) {
  const ops = (msg.ops ?? []).flatMap((o) => (o.op === 'reset' ? open.map((id) => ({op: 'close', id})) : o.op === 'set' ? [{...o, id: o.id + READER_FIG, spec: {...o.spec, id: o.id + READER_FIG, tab: `A${o.id}`}}] : [{...o, id: o.id + READER_FIG}]));
  return {...msg, ops, ...(msg.current ? {current: msg.current + READER_FIG} : {})};
}
/** O pedido de fechar abas de figura, separado: o que a sessão do leitor conhece, e o que é só do painel (as do autor). */
export const splitFigures = (ids) => ({reader: ids.filter((id) => id > READER_FIG).map((id) => id - READER_FIG), author: ids.filter((id) => id <= READER_FIG)});
/** A figura do painel como a sessão do leitor a conhece. */
export function toReaderSpec(spec) { const {tab, ...rest} = spec; void tab; return {...rest, id: spec.id - READER_FIG}; }

const LINK = /^https:\/\/(raw\.githubusercontent\.com|gist\.githubusercontent\.com|cdn\.jsdelivr\.net)\//;
/** O que a aba guarda da origem dela na sessão do navegador: {url, sha256} de um script de link, ou null para qualquer outra coisa. */
export const validLink = (l) => (l && typeof l.url === 'string' && l.url.length <= 2048 && LINK.test(l.url) ? {url: l.url, sha256: /^[0-9a-f]{64}$/.test(l.sha256 ?? '') ? l.sha256 : ''} : null);
