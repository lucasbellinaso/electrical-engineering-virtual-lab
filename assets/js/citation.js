// EEVL · Citações dos aplicativos (núcleo sem DOM). Regra do autor (19/12/2026): aplicativos maiores e autônomos
// (units em data/citation.json: Scripts, SisoApp, MRAC, FastSim, Spice) têm registro e DOI próprios; os demais são
// citados como parte da plataforma, com a autoria do aplicativo e o DOI geral do EEVL. DOI vazio = ainda não
// registrado: a citação usa o link. Nomes de pessoas: o último termo é o sobrenome (uso brasileiro, sem partícula).
// Formatos: ABNT (NBR 6023), APA 7 e BibTeX (@software). Títulos acadêmicos não entram em citações.

/** {given, family} de um nome completo: o último termo é o sobrenome. */
export function splitName(name) {
  const parts = String(name).trim().split(/\s+/);
  const family = parts.pop() || '';
  return { given: parts.join(' '), family };
}

const abntName = (n) => { const { given, family } = splitName(n); return given ? `${family.toUpperCase()}, ${given}` : family.toUpperCase(); };
const apaName = (n) => { const { given, family } = splitName(n); return given ? `${family}, ${given.split(/\s+/).map((g) => `${g[0]}.`).join(' ')}` : family; };
const bibName = (n) => { const { given, family } = splitName(n); return given ? `${family}, ${given}` : family; };

function apaJoin(list) {
  if (list.length <= 1) return list.join('');
  if (list.length === 2) return `${list[0]}, & ${list[1]}`;
  return `${list.slice(0, -1).join(', ')}, & ${list.at(-1)}`;
}

const MONTHS = { 'pt-BR': ['jan.', 'fev.', 'mar.', 'abr.', 'maio', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'] };
const abntDate = (d) => `${d.getDate()} ${MONTHS['pt-BR'][d.getMonth()]} ${d.getFullYear()}`;
const doiUrl = (doi) => (doi ? `https://doi.org/${doi}` : '');
const bibKey = (authors, year, id) => `${splitName(authors[0] || 'eevl').family.normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase()}${year}${String(id).replace(/[^a-z0-9]/gi, '')}`;
const bibEscape = (s) => String(s).replace(/([{}&%#_$])/g, '\\$1');

/**
 * Descrição de citação de um aplicativo.
 * entry: {id, title, authors[], version?, year?, path}; platform e units de data/citation.json.
 * Devolve {id, title, authors, version, year, url, doi, own, abnt, apa, bibtex, platformTitle}.
 */
export function buildCitation(entry, citation, accessed = new Date()) {
  const platform = citation.platform, unit = citation.units?.[entry.id];
  const own = !!unit;
  const doi = own ? (unit.doi || '') : (platform.doi || '');
  const url = new URL(entry.path, platform.siteUrl).href;
  const authors = entry.authors?.length ? entry.authors : platform.authors;
  const year = entry.year || accessed.getFullYear();
  const v = entry.version ? entry.version : '';
  const link = doi ? doiUrl(doi) : url;
  // ABNT: AUTOR. Título. Versão. [Local]: EEVL, ano. Disponível em: … Acesso em: …
  const abnt = `${authors.map(abntName).join('; ')}. ${entry.title}${v ? `. Versão ${v}` : ''}. ${own ? '' : `In: ${platform.title}. `}[S. l.]: EEVL, ${year}. `
    + `${doi ? `DOI: ${doi}. ` : ''}Disponível em: ${url}. Acesso em: ${abntDate(accessed)}.`;
  // APA 7: Autor, A. A. (ano). Título (Versão x) [Software]. Editora. URL/DOI
  const apa = `${apaJoin(authors.map(apaName))} (${year}). ${entry.title}${v ? ` (Version ${v})` : ''} [Computer software]. ${own ? 'EEVL' : platform.title}. ${link}`;
  const bib = [
    `@software{${bibKey(authors, year, entry.id)},`,
    `  author = {${authors.map(bibName).map(bibEscape).join(' and ')}},`,
    `  title = {${bibEscape(entry.title)}},`,
    ...(v ? [`  version = {${bibEscape(v)}},`] : []),
    `  year = {${year}},`,
    ...(own ? [] : [`  note = {Part of ${bibEscape(platform.title)}},`]),
    ...(doi ? [`  doi = {${doi}},`] : []),
    `  url = {${link}},`,
    `  urldate = {${accessed.toISOString().slice(0, 10)}}`,
    '}',
  ].join('\n');
  return { id: entry.id, title: entry.title, authors, version: v, year, url, doi, own, abnt, apa, bibtex: bib, platformTitle: platform.title };
}

/** O DOI escrito numa citação, ou ''. Um DOI pode ter e terminar em parênteses: do fim só saem a pontuação da frase e um fecho sem abertura nele. */
function doiIn(text) {
  let d = /\b10\.\d{4,9}\/[^\s"]+/.exec(text)?.[0] ?? '';
  const count = (c) => d.split(c).length - 1, opens = { ')': '(', ']': '[', '}': '{', '>': '<' };
  for (;;) {
    const last = d.at(-1);
    if (last && ('.,;:\''.includes(last) || (opens[last] && count(last) > count(opens[last])))) d = d.slice(0, -1); else return d;
  }
}
/**
 * Os trabalhos a citar pelos componentes usados num circuito. `items`: [{component, references: [citação completa]}]. O DOI é o que estiver
 * escrito na citação; o mesmo trabalho (mesmo DOI ou mesmo texto) aparece uma vez, com os componentes que o pedem.
 * Devolve [{text, doi, components, bibtex}]. O EEVL repete o que o autor do componente escreveu: não confere nem completa a citação.
 */
export function citedWorks(items) {
  const out = new Map();
  for (const { component, references } of items) for (const raw of references ?? []) {
    const text = String(raw).trim();
    if (!text) continue;
    const doi = doiIn(text), key = doi ? doi.toLowerCase() : text.toLowerCase().replace(/\s+/g, ' ');
    const w = out.get(key) ?? { text, doi, components: [] };
    if (!w.components.includes(component)) w.components.push(component);
    out.set(key, w);
  }
  return [...out.values()].map((w, i) => ({ ...w, bibtex: `@misc{eevlcomponent${i + 1},\n  note = {${bibEscape(w.text)}}${w.doi ? `,\n  doi = {${w.doi}},\n  url = {${doiUrl(w.doi)}}` : ''}\n}` }));
}

const bibField = (name, value) => (value ? [`  ${name} = {${bibEscape(value)}},`] : []);
const sentence = (t) => (t ? `${String(t).replace(/[.\s]+$/, '')}. ` : '');
/**
 * As citações do trabalho aberto: o artigo (`publication`) e o modelo (`authors`), com os dados que o autor escreveu e nada além deles.
 * `work`: {authors: [nome], version, license, publication: {authors: 'Nome; Nome', title, year, venue, volume, number, pages, doi, url}}; `references`: as citações completas do modelo. A que
 * tem o DOI do artigo é a citação dele, como o autor a escreveu (traz volume e páginas). `url`: o endereço do modelo, quando há.
 * Devolve {paper, model, references}: `references` sem a do artigo; `paper` e `model` são {title, doi, url, text?, abnt, apa, bibtex} ou null.
 */
export function workCitations({ title, work, references = [], date = '', url = '', kind = 'model' }, accessed = new Date()) {
  const authors = work?.authors ?? [], p = work?.publication, wrote = String(p?.authors ?? '').split(';').map((t) => t.trim()).filter(Boolean);   // who wrote the paper may not be who made the model: without `authors` in publication, the paper is cited without them
  const abntOf = (list) => (list.length ? `${list.map(abntName).join('; ')}. ` : ''), apaOf = (list) => (list.length ? `${sentence(apaJoin(list.map(apaName))).replace(/ $/, '')} ` : ''), bibOf = (list) => (list.length ? [`  author = {${list.map(bibName).map(bibEscape).join(' and ')}},`] : []);
  const seen = (link) => (link ? `Disponível em: ${link}. Acesso em: ${abntDate(accessed)}.` : ''), bibtex = (lines) => [...lines.slice(0, -1), lines.at(-1).replace(/,$/, ''), '}'].join('\n');
  let paper = null, others = references;
  if (p && (p.title || p.doi)) {
    const same = (t) => p.doi && doiIn(t).toLowerCase() === p.doi.toLowerCase(), link = p.doi ? doiUrl(p.doi) : p.url ?? '', name = p.title || p.doi;
    others = references.filter((t) => !same(t));
    const abntWhere = [p.venue, p.volume && `v. ${p.volume}`, p.number && `n. ${p.number}`, p.pages && `p. ${p.pages}`, p.year].filter(Boolean).join(', '), apaWhere = [p.venue, p.volume ? `${p.volume}${p.number ? `(${p.number})` : ''}` : p.number, p.pages].filter(Boolean).join(', ');
    paper = { title: name, doi: p.doi ?? '', url: p.url ?? '', text: references.find(same) ?? '',
      abnt: `${abntOf(wrote)}${sentence(name)}${abntWhere}${abntWhere ? '. ' : ''}${p.doi ? `DOI: ${p.doi}. ` : ''}${seen(link)}`.trim(),
      apa: `${wrote.length ? `${apaOf(wrote)}${p.year ? `(${p.year}). ` : ''}${sentence(name)}` : `${sentence(name)}${p.year ? `(${p.year}). ` : ''}`}${sentence(apaWhere)}${link}`.trim(),
      bibtex: bibtex([`@${p.venue ? 'article' : 'misc'}{${bibKey(wrote, p.year ?? '', '')},`, ...bibOf(wrote), ...bibField('title', p.title), ...bibField('journal', p.venue), ...bibField('volume', p.volume), ...bibField('number', p.number), ...bibField('pages', p.pages?.replace(/\s*[-–—]+\s*/, '--')), ...bibField('year', p.year), ...(p.doi ? [`  doi = {${p.doi}},`] : []), ...(link ? [`  url = {${link}},`] : [])]) };
  }
  let model = null;
  const what = kind === 'script' ? ['Script para o EEVL Scripts', 'EEVL Scripts code'] : ['Modelo de simulação para o EEVL', 'Simulation model for EEVL'];   // `kind`: 'model' (FastSim) ou 'script'
  if (authors.length) {
    const year = String(date).slice(0, 4), link = url || p?.repository || '', v = work.version;
    model = { title, doi: '', url: link, text: '',
      abnt: `${abntOf(authors)}${sentence(title)}${v ? `Versão ${v}. ` : ''}${what[0]}${year ? `, ${year}` : ''}. ${seen(link)}`.trim(),
      apa: `${apaOf(authors)}(${year || 'n.d.'}). ${title}${v ? ` (Version ${v})` : ''} [${what[1]}]. ${link}`.trim(),
      bibtex: bibtex([`@misc{${bibKey(authors, year, 'model')},`, ...bibOf(authors), ...bibField('title', title), ...bibField('version', v), ...bibField('year', year), `  note = {${what[1]}},`, ...(link ? [`  url = {${link}},`, `  urldate = {${accessed.toISOString().slice(0, 10)}},`] : [])]) };
  }
  return { paper, model, references: others };
}

/** Entrada de citação do aplicativo cujo caminho é `path` (catálogo ou units com path), ou null. */
export function findCitationEntry(path, catalog, citation, localize = (t) => (typeof t === 'string' ? t : t?.['pt-BR'] || t?.en || '')) {
  const app = catalog.find((s) => s.path === path && s.status === 'available');
  if (app) {
    // Versões internas como 'original-2026-11-25' (cópia do original) não são versões de software: ficam de fora.
    return { id: app.id, title: localize(app.title), authors: app.authors || [], version: /^\d/.test(app.version || '') ? app.version : undefined, year: Number(String(app.updated || app.created || '').slice(0, 4)) || undefined, path: app.path };
  }
  for (const [id, u] of Object.entries(citation.units || {})) {
    if (u.path === path) return { id, title: localize(u.title), authors: u.authors || [], version: u.version, year: u.year, path: u.path };
  }
  return null;
}
