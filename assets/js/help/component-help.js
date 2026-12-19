// Ajuda por componente (sem DOM, compartilhada pelos editores): o endereço que o botão Help do inspetor abre, a
// resolução desse endereço para a página e a variação do componente, e o registro de referências (validação e BibTeX).
// O conteúdo vive em assets/js/help/components/<app>/<tipo>.<idioma>.json (esquema eevl-help-component/0-draft) e a
// lista de páginas de cada app, em assets/js/help/components/<app>/index.json. A página de cada app (por exemplo
// experiments/fast-sim/help.html) é quem lê esses arquivos; o inspetor só conhece o endereço base informado pelo app.

export const HELP_LANGS = Object.freeze(['pt-BR', 'en', 'es']);
export const REFERENCE_KINDS = Object.freeze(['article', 'standard', 'thesis', 'book', 'report', 'manual', 'internal']);
export const REFERENCE_ROLES = Object.freeze(['method', 'model', 'validation', 'background']);

/** Id da âncora de uma página de componente (`c-resistor`) ou de uma de suas variações (`c-resistor/nonlinear`). */
export const pageAnchor = (page, variation = null) => (variation == null || variation === '' ? `c-${page}` : `c-${page}/${variation}`);
/** Id da âncora de um tutorial de função do aplicativo (`u-compare`), em assets/js/help/tutorials/<app>/. */
export const tutorialAnchor = (id) => `u-${id}`;

/**
 * Explicação de um parâmetro: texto simples ou `{text, example}` (o exemplo é um valor que se digita no inspetor, como
 * `10e-6` ou `[1 2 1]`). As duas formas valem nas páginas; `paramText`/`paramExample` leem qualquer uma.
 */
export const paramText = (p) => (p && typeof p === 'object' ? String(p.text ?? '') : String(p ?? ''));
export const paramExample = (p) => (p && typeof p === 'object' && p.example !== undefined && p.example !== '' ? String(p.example) : '');

/**
 * Pedido do inspetor, na forma `#t=<tipo>[&level=<nível>]`: o inspetor só conhece o tipo do componente e o parâmetro
 * `level` (nível do modelo); quem sabe a qual página e variação isso corresponde é a página de ajuda (resolveTarget).
 */
export function helpHash(comp) {
  const q = new URLSearchParams({ t: String(comp.type) });
  const level = comp.params?.level;
  if (typeof level === 'string' && level) q.set('level', level);
  return `#${q.toString()}`;
}
/** Endereço do botão Help: `base` (informado pelo app, relativo à página do editor) mais o pedido do componente. */
export const componentHelpUrl = (base, comp) => `${base}${helpHash(comp)}`;

/** Lê o hash da página: {kind:'request', type, level} (do botão), {kind:'anchor', page, variation} (âncora canônica), {kind:'tutorial', id} ou null. */
export function parseHelpHash(hash) {
  let h = String(hash || '').replace(/^#/, '');
  try { h = decodeURIComponent(h); } catch { /* mantém o texto */ }
  if (!h) return null;
  if (h.startsWith('t=')) {
    const q = new URLSearchParams(h);
    const type = q.get('t');
    return type ? { kind: 'request', type, level: q.get('level') || null } : null;
  }
  const u = /^u-([\w-]+)$/.exec(h);
  if (u) return { kind: 'tutorial', id: u[1] };
  const m = /^c-([^/]+)(?:\/(.+))?$/.exec(h);
  return m ? { kind: 'anchor', page: m[1], variation: m[2] ?? null } : null;
}

/**
 * Para o tipo (e nível do modelo) pedido pelo botão, acha a página e a variação. `pages`: Map ou objeto `{pagina: conteudo}`.
 * Quando vários tipos de variação coincidem (o diodo de nível 1 e 2 é o mesmo tipo), vale a que tem o id igual ao nível;
 * sem nível, a primeira listada. Devolve null se nenhuma página descreve o tipo (a página mostra o índice, nunca um erro).
 */
export function resolveTarget(pages, { type, level = null }) {
  const entries = pages instanceof Map ? [...pages.entries()] : Object.entries(pages);
  for (const [page, content] of entries) {
    const hits = Object.entries(content.variations || {}).filter(([, v]) => v.type === type);
    if (!hits.length) { if (content.type === type) return { page, variation: null }; continue; }   // component without variations: its own page
    const exact = level != null ? hits.find(([id]) => id === level) : null;
    return { page, variation: (exact || hits[0])[0] };
  }
  return null;
}

/** Todas as âncoras que uma página de componente expõe (página e cada variação). */
export function anchorsOf(page, content) {
  return [pageAnchor(page), ...Object.keys(content.variations || {}).map((v) => pageAnchor(page, v))];
}

// ---- Referências (IEEE, com BibTeX do mesmo registro) -----------------------------------------
const DOI_RE = /^10\.\d{4,9}\/\S+$/;

/** Problemas de um registro de referência (lista vazia = válido). Não acessa a rede: `doi` e `url` só têm o formato conferido. */
export function referenceProblems(ref) {
  const out = [];
  if (!ref || typeof ref !== 'object') return ['registro inválido'];
  if (!ref.id || typeof ref.id !== 'string') out.push('id vazio');
  if (!REFERENCE_KINDS.includes(ref.kind)) out.push(`kind inválido: ${ref.kind}`);
  if (!REFERENCE_ROLES.includes(ref.role)) out.push(`role inválido: ${ref.role}`);
  if (!ref.cite || typeof ref.cite !== 'string' || !ref.cite.trim()) out.push('cite vazio');
  if (ref.doi !== undefined && !DOI_RE.test(ref.doi)) out.push(`doi fora do formato: ${ref.doi}`);
  if (ref.url !== undefined && !/^https:\/\//.test(ref.url)) out.push(`url deve ser https: ${ref.url}`);
  if (ref.bib) {
    if (!ref.bib.title || !ref.bib.year) out.push('bib sem title ou year');
    else if (typeof ref.cite === 'string' && !(ref.cite.includes(ref.bib.title) && ref.cite.includes(String(ref.bib.year)))) out.push('cite não menciona o título e o ano de bib');
  }
  return out;
}

const BIB_TYPES = { article: 'article', book: 'book', phdthesis: 'phdthesis', mastersthesis: 'mastersthesis', techreport: 'techreport', manual: 'manual', misc: 'misc', inproceedings: 'inproceedings' };
const bibEscape = (s) => String(s).replace(/\\/g, '\\textbackslash{}').replace(/([{}%&#_$])/g, '\\$1');
const bibKey = (id) => String(id).replace(/[^A-Za-z0-9:_-]/g, '_');

/**
 * BibTeX do registro. Com `bib` (campos estruturados: type, authors[], title, journal, booktitle, publisher, school,
 * institution, volume, number, pages, year, edition, address) sai a entrada completa; sem `bib`, uma `@misc` cuja nota é a
 * própria citação. `doi` e `url` do registro entram nos dois casos.
 */
export function bibtex(ref) {
  const fields = [];
  const add = (k, v, raw = false) => { if (v !== undefined && v !== null && v !== '') fields.push(`  ${k} = {${raw ? v : bibEscape(v)}}`); };
  let type = 'misc';
  const b = ref.bib;
  if (b) {
    type = BIB_TYPES[b.type] || 'misc';
    add('author', (b.authors || []).join(' and '));
    add('title', b.title);
    for (const k of ['journal', 'booktitle', 'publisher', 'school', 'institution', 'volume', 'number', 'edition', 'address']) add(k, b[k]);
    add('pages', b.pages, true);
    add('year', b.year);
  } else add('note', ref.cite);
  add('doi', ref.doi, true);
  add('url', ref.url, true);
  return `@${type}{${bibKey(ref.id)},\n${fields.join(',\n')}\n}`;
}
