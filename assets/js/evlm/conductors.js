// Núcleo puro dos condutores identificados (Etapa U1 de docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 5).
// Sem DOM, sem editor, sem motor numérico: só a álgebra de conjuntos de condutores (A, B, C, N), o domínio canônico de uma
// porta agrupada ("b.e#ABC"), a compatibilidade por NOME (nunca por posição), o plano de achatamento em redes escalares
// e a seleção/permutação explícita de fases. Os consumidores (o módulo do documento, model.js, EVLM) são entregues nas PRs U2 e seguintes.
// O domínio é neutro quanto ao método (EMT, fasorial, fluxo): descreve condutores físicos, não a análise.
// Códigos de diagnóstico estáveis e independentes do idioma; a interface os traduz.

/** Condutores válidos, na ordem canônica. `G` (terra) está reservado: é aceito no conjunto, mas nenhuma PR atual o usa. */
export const CONDUCTOR_IDS = Object.freeze(['A', 'B', 'C', 'N', 'G']);
const ORDER = new Map(CONDUCTOR_IDS.map((c, i) => [c, i]));
/**
 * Sistema CC (plano 12.1, decisão de 22/12/2026; implementação futura da HVDC, fatia 1: só a identidade dos condutores). O SISTEMA faz parte da identidade
 * do conjunto: `b.e#...` é CA e `b.d#...` é CC, então `N` do CA (neutro) e `N` do CC (polo negativo) nunca se confundem e uma porta CA nunca liga numa CC.
 * Perfis CC: `PR` monopolar (polo e retorno), `PN` bipolar, `PMN` bipolar com retorno metálico. `M` e `R` nunca se unem a neutro CA ou a terra implicitamente.
 */
export const DC_CONDUCTOR_IDS = Object.freeze(['P', 'M', 'N', 'R']);
export const DC_SETS = Object.freeze(['PR', 'PN', 'PMN']);
const DC_ORDER = new Map(DC_CONDUCTOR_IDS.map((c, i) => [c, i]));
/** Código de tipo de cada sistema no domínio do feixe: `e` (CA, elétrico trifásico/monofásico) e `d` (CC). */
export const BUNDLE_SYSTEMS = Object.freeze({e: 'ac', d: 'dc'});
/** Prefixo do domínio de porta agrupada e separador do conjunto identificado. Sem `#`, o feixe é anônimo (legado, `b.eee`). */
export const BUNDLE_PREFIX = 'b.';
export const SET_SEPARATOR = '#';
/** Conjuntos usuais (seção 5.2). */
export const COMMON_SETS = Object.freeze(['ABC', 'ABCN', 'AB', 'BC', 'AC', 'A', 'B', 'C', 'AN', 'BN', 'CN', 'N']);

const diag = (code, details = {}) => ({ok: false, code, ...details});

/**
 * Normaliza um conjunto de condutores (texto 'ABC' ou lista ['A','B','C']) para a forma canônica ordenada.
 * Recusa vazio, id desconhecido e repetição. A ordem de entrada NÃO importa (D3): 'CBA' == 'ABC'.
 * @returns {{ok:true, set:string, list:string[]} | {ok:false, code:string, conductor?:string}}
 */
export function canonicalSet(input) {
  const list = typeof input === 'string' ? [...input] : Array.isArray(input) ? input.map(String) : null;
  if (!list || list.length === 0) return diag('conductors-empty');
  const seen = new Set();
  for (const c of list) {
    if (!ORDER.has(c)) return diag('conductor-invalid', {conductor: c});
    if (seen.has(c)) return diag('conductor-duplicate', {conductor: c});
    seen.add(c);
  }
  const sorted = [...seen].sort((x, y) => ORDER.get(x) - ORDER.get(y));
  return {ok: true, set: sorted.join(''), list: sorted};
}

/**
 * Como `canonicalSet`, para um conjunto CC. Só os perfis `PR`, `PN` e `PMN` são válidos (`dc-set-unsupported` para outra combinação de ids válidos).
 * @returns {{ok:true, set:string, list:string[]} | {ok:false, code:string, conductor?:string}}
 */
export function canonicalDcSet(input) {
  const list = typeof input === 'string' ? [...input] : Array.isArray(input) ? input.map(String) : null;
  if (!list || list.length === 0) return diag('conductors-empty');
  const seen = new Set();
  for (const c of list) {
    if (!DC_ORDER.has(c)) return diag('conductor-invalid', {conductor: c});
    if (seen.has(c)) return diag('conductor-duplicate', {conductor: c});
    seen.add(c);
  }
  const sorted = [...seen].sort((x, y) => DC_ORDER.get(x) - DC_ORDER.get(y)), set = sorted.join('');
  if (!DC_SETS.includes(set)) return diag('dc-set-unsupported', {set});
  return {ok: true, set, list: sorted};
}

/** Conjunto padrão de uma porta `electrical(size=N)` sem `conductors` (seção 5.5): 3 -> ABC, 4 -> ABCN; outros tamanhos exigem conjunto explícito. */
export function defaultConductors(size) {
  if (size === 3) return 'ABC';
  if (size === 4) return 'ABCN';
  return null;
}

/** Domínio canônico de porta agrupada identificada: `bundleDomain('e', 'CBA')` -> 'b.e#ABC'. `codes` é o código de tipo (hoje só 'e', elétrico). */
export function bundleDomain(conductors, codes = 'e') {
  if (!Object.hasOwn(BUNDLE_SYSTEMS, codes)) return diag('bundle-kind-unsupported', {codes});
  const c = codes === 'd' ? canonicalDcSet(conductors) : canonicalSet(conductors);
  if (!c.ok) return c;
  return {ok: true, domain: `${BUNDLE_PREFIX}${codes}${SET_SEPARATOR}${c.set}`, set: c.set, list: c.list};
}

/**
 * Interpreta o domínio de um feixe.
 *  - identificado: 'b.e#ABC' -> {identified: true, codes: 'e', set: 'ABC', list: [...]}
 *  - anônimo (legado, Agrupar/Separar atual): 'b.eee' -> {identified: false, codes: 'eee', size: 3}
 * @returns {object|null} null se o texto não é domínio de feixe válido.
 */
export function parseBundleDomain(domain) {
  if (typeof domain !== 'string' || !domain.startsWith(BUNDLE_PREFIX)) return null;
  const body = domain.slice(BUNDLE_PREFIX.length);
  const hash = body.indexOf(SET_SEPARATOR);
  if (hash < 0) return /^[A-Za-z]+$/.test(body) ? {identified: false, codes: body, size: body.length} : null;
  const codes = body.slice(0, hash);
  if (!Object.hasOwn(BUNDLE_SYSTEMS, codes)) return null;
  const c = codes === 'd' ? canonicalDcSet(body.slice(hash + 1)) : canonicalSet(body.slice(hash + 1));
  // Só a forma canônica é um domínio válido: 'b.e#CBA' não é (evita dois textos para o mesmo conjunto).
  if (!c.ok || c.set !== body.slice(hash + 1)) return null;
  return {identified: true, codes, system: BUNDLE_SYSTEMS[codes], set: c.set, list: c.list, size: c.list.length};
}

/** `true` se o domínio é um feixe identificado (conjunto de condutores nomeados). */
export const isIdentifiedBundle = (domain) => parseBundleDomain(domain)?.identified === true;

/**
 * Regra de ligação entre duas portas agrupadas (seção 5.2 e 6.2). Compatível só por IGUALDADE DE CONJUNTO (ABC ≠ ABCN, ABC ≠ AB).
 * Feixe identificado não liga em anônimo, e vice-versa. Anônimo liga só a si mesmo (igual ao `checkPortCompatibility` atual).
 * A recusa traz `expected` (o conjunto do primeiro lado) e `found`, para a mensagem e a sugestão de adaptador.
 */
export function checkBundleDomains(a, b) {
  const pa = parseBundleDomain(a), pb = parseBundleDomain(b);
  if (!pa || !pb) return diag('bundle-domain-invalid', {a, b});
  if (pa.identified !== pb.identified) return diag('bundle-identity-mismatch', {a, b});
  if (!pa.identified) return a === b ? {ok: true} : diag('bundle-mismatch', {a, b});
  // CA e CC nunca se ligam: a passagem entre sistemas é uma estação conversora (conversão física de potência), não um adaptador de condutores.
  if (pa.codes !== pb.codes) return diag('bundle-system-mismatch', {a, b, expected: pa.system, found: pb.system});
  if (pa.set === pb.set) return {ok: true};
  const adapter = pa.system === 'ac' ? suggestAdapter(pa.set, pb.set) : null;   // CC: sem adaptação de conjunto presumida (retorno metálico não se infere)
  return diag('bundle-mismatch', {a, b, expected: pa.set, found: pb.set, ...(adapter ? {adapter} : {})});
}

/**
 * Adaptador sugerido para ligar `from` a `to` (nunca aplicado sozinho): 'select' (to ⊂ from: seletor de fases),
 * 'permute' (mesmo conjunto, ordem diferente não ocorre aqui porque o conjunto é canônico), 'neutral' (só difere por N),
 * ou null se não há adaptação direta.
 */
export function suggestAdapter(from, to) {
  const a = canonicalSet(from), b = canonicalSet(to);
  if (!a.ok || !b.ok || a.set === b.set) return null;
  if (a.list.filter((c) => c !== 'N').join('') === b.list.filter((c) => c !== 'N').join('')) return 'neutral';
  return b.list.every((c) => a.list.includes(c)) ? 'select' : null;
}

/**
 * Plano de achatamento (seção 5.4): para uma rede de grupo de raiz `root`, as redes escalares, UMA por condutor, em ordem canônica.
 * A chave `root#C` é determinística e independente da ordem de desenho. Feixe anônimo usa o índice posicional `root[i]` (legado).
 * @returns {{ok:true, nets:Array<{conductor:string|number, key:string}>} | {ok:false, code:string}}
 */
export function flattenNets(root, domain) {
  const p = parseBundleDomain(domain);
  if (!p) return diag('bundle-domain-invalid', {domain});
  if (typeof root !== 'string' || !root) return diag('root-invalid');
  if (!p.identified) return {ok: true, nets: Array.from({length: p.size}, (_, i) => ({conductor: i, key: `${root}[${i}]`}))};
  return {ok: true, nets: p.list.map((c) => ({conductor: c, key: `${root}${SET_SEPARATOR}${c}`}))};
}

/**
 * Mapa condutor -> pino físico de um componente com porta de grupo (descritor `group.members`, seção 5.3).
 * Exige que os membros cubram EXATAMENTE o conjunto do domínio: nada faltando, nada sobrando, sem pino repetido.
 * @returns {{ok:true, members:Record<string,string>} | {ok:false, code:string, ...}}
 */
export function resolveGroupMembers(domain, members) {
  const p = parseBundleDomain(domain);
  if (!p?.identified) return diag('bundle-domain-invalid', {domain});
  if (members === null || typeof members !== 'object' || Array.isArray(members)) return diag('group-members-invalid');
  const keys = Object.keys(members);
  for (const k of keys) if (!p.list.includes(k)) return diag('group-conductor-unknown', {conductor: k});
  for (const c of p.list) if (typeof members[c] !== 'string' || !members[c]) return diag('group-conductor-missing', {conductor: c});
  const pins = new Set();
  for (const c of p.list) {
    if (pins.has(members[c])) return diag('group-pin-duplicate', {pin: members[c]});
    pins.add(members[c]);
  }
  return {ok: true, members: Object.fromEntries(p.list.map((c) => [c, members[c]]))};
}

/**
 * Seletor de fases explícito (ABC -> AB, ABCN -> ABC, ...): subconjunto próprio do conjunto de origem. Devolve os condutores
 * mantidos e os descartados. Nunca é inferido; quem chama decide e registra a escolha.
 */
export function selectConductors(from, to) {
  const a = canonicalSet(from), b = canonicalSet(to);
  if (!a.ok) return a;
  if (!b.ok) return b;
  const missing = b.list.find((c) => !a.list.includes(c));
  if (missing) return diag('select-not-subset', {conductor: missing, from: a.set, to: b.set});
  if (a.set === b.set) return diag('select-identity', {set: a.set});
  return {ok: true, from: a.set, to: b.set, kept: b.list, dropped: a.list.filter((c) => !b.list.includes(c))};
}

/**
 * Permutação explícita de condutores (ex.: troca de sequência ACB). `order` é um mapa condutor -> condutor do outro lado
 * e deve ser uma bijeção sobre o conjunto que só troca A, B e C entre si: N e G ficam nas suas posições (`permutation-fixed-conductor`). Identidade é aceita (devolve `identity: true`).
 */
export function permuteConductors(set, order) {
  const c = canonicalSet(set);
  if (!c.ok) return c;
  if (order === null || typeof order !== 'object' || Array.isArray(order)) return diag('permutation-invalid');
  // Só A, B e C trocam entre si; N e G são fixos (ligação trocada de neutro/terra seria falta, modelada por outro mecanismo).
  for (const k of c.list) if ((k === 'N' || k === 'G') && order[k] !== k) return diag('permutation-fixed-conductor', {conductor: k});
  for (const k of c.list) if ((k === 'A' || k === 'B' || k === 'C') && ['N', 'G'].includes(order[k])) return diag('permutation-fixed-conductor', {conductor: order[k]});
  const targets = new Set();
  for (const k of c.list) {
    const t = order[k];
    if (!c.list.includes(t)) return diag('permutation-invalid', {conductor: k});
    if (targets.has(t)) return diag('permutation-not-bijective', {conductor: t});
    targets.add(t);
  }
  if (Object.keys(order).length !== c.list.length) return diag('permutation-invalid');
  return {ok: true, set: c.set, map: Object.fromEntries(c.list.map((k) => [k, order[k]])), identity: c.list.every((k) => order[k] === k)};
}

/** Verdadeiro se o conjunto contém neutro (`N`). */
export const hasNeutral = (set) => { const c = canonicalSet(set); return c.ok && c.list.includes('N'); };
/** Conjunto sem o condutor neutro (`ABCN` -> `ABC`); `null` se restar vazio (`N`). */
export function withoutNeutral(set) {
  const c = canonicalSet(set);
  if (!c.ok) return null;
  const r = c.list.filter((x) => x !== 'N').join('');
  return r || null;
}
