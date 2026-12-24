/**
 * O arquivo de biblioteca `.evlib` (docs/EVLIB.md): texto, com vários modelos EVLM dentro. Só os modelos do primeiro nível são componentes;
 * um modelo dentro de outro é peça auxiliar. Este módulo não conhece simulador nem interface: lê, confere, altera e escreve o texto.
 *
 *   parseLibrary(text, {lang})         -> {ok, library, errors: [{code, key?, params?, line, message?}]}
 *   printLibrary(library)              -> o texto; parseLibrary(printLibrary(x)) devolve o mesmo conteúdo
 *   newLibrary(name, {id, lang, taken})
 *   putComponent, removeComponent, renameComponent, moveComponent, withDetails -> uma biblioteca nova (a recebida não muda), com a versão ajustada
 *   componentInfo(text)                -> {name, title, description, references, simulators} de um bloco `model ... end`
 *   spiceFences(text)                  -> os textos das cercas ```spice do componente
 *   mergeModels(before, text)          -> `text` com o modelo do outro simulador que só `before` tem
 *   normalizedText(text), componentHash(text) -> a forma sem comentários, espaços nem procedência, e o SHA-256 dela
 *
 * Uma biblioteca é `{name, id, version, title, description, authors, license, components: [{name, title, description, references, simulators, text}]}`; `text` é o
 * bloco `model ... end` como escrito (sem recuo), com os comentários. `simulators` diz para quais simuladores ele tem modelo: 'spice' quando traz
 * uma cerca ```spice; 'fastsim' quando traz qualquer outra coisa além dos dados (ou nada: um modelo vazio é um EVLM por escrever).
 * @module component-library/format
 */
import { parseEvlm } from '../evlm/parser.js';
import { duplicateModels } from '../evlm/resolve-models.js';
import { formatEvlm } from '../evlm/format.js';
import { sha256Text } from '../evlm/sha256.js';
import { peopleText, personFromLine, personLine, readPeople } from '../evlm/work.js';

export const LIBRARY_VERSION = 1;
export const LIBRARY_EXTENSION = '.evlib';
export const LIBRARY_LIMITS = Object.freeze({ bytes: 2 * 1024 * 1024, components: 200, title: 80, description: 2000, references: 10, reference: 1000 });
export const COMPONENT_NAME_RE = /^(?!.*__)[A-Za-z][A-Za-z0-9_]{0,47}$/;
export const LIBRARY_ID_RE = /^(?=.{1,64}$)[a-z0-9]+(\.[a-z0-9_-]+)+$/;
const VERSION_RE = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const LANGS = ['pt-BR', 'en', 'es'];
const isModel = (i) => i.type === 'model';

/* ----------------------------- textos ----------------------------- */
/** Os textos de `references = works('...', '...')`: os trabalhos a citar por quem usa o modelo. */
const worksOf = (call) => (call?.type === 'call' && call.callee === 'works' ? call.args.filter((a) => a.type === 'string' && a.value.trim()).map((a) => a.value) : []);
const quote = (t) => `'${String(t).replace(/[\r\n]+/g, ' ').replace(/'/g, "''")}'`;
const textCall = (o) => `text(${LANGS.filter((l) => o?.[l]).map((l) => `${l.replace('-', '_')}=${quote(o[l])}`).join(', ')})`;
/** O texto no idioma pedido; senão em inglês, em português, no que houver; senão `fallback`. */
export const localText = (o, lang, fallback = '') => o?.[lang] || o?.en || o?.['pt-BR'] || Object.values(o ?? {}).find(Boolean) || fallback;
const textOf = (call) => Object.fromEntries((call?.kwargs ?? []).filter((k) => k.value.type === 'string' && LANGS.includes(k.name.replace('_', '-'))).map((k) => [k.name.replace('_', '-'), k.value.value]));

/** Um identificador a partir de um nome livre ("Buck síncrono" -> "Buck_sincrono"). */
export function identFrom(name, fallback = 'componente') {
  const s = String(name).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^[_0-9]+|_+$/g, '').slice(0, 48).replace(/_+$/, '');
  if (!COMPONENT_NAME_RE.test(s) || FORBIDDEN.has(s)) return fallback;
  return parseEvlm(`evlm 1\nmodel ${s}\nend\n`).errors.length ? `${s.slice(0, 46)}_1` : s;   // uma palavra da linguagem (end, for...)
}

const isSpice = (i) => i.type === 'fence' && i.lang === 'spice';
const isData = (i) => i.type === 'statement' && ['title', 'description', 'authors', 'version', 'license', 'publication', 'references', 'provenance', 'tested'].includes(i.name);
const simulatorsOf = (node) => { const spice = node.items.some(isSpice); return [...(!spice || node.items.some((i) => !isSpice(i) && !isData(i)) ? ['fastsim'] : []), ...(spice ? ['spice'] : [])]; };

/* ----------------------------- leitura ----------------------------- */
/** As linhas de um bloco sem o recuo comum da primeira linha (o interior das cercas acompanha o bloco). */
function dedent(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const pad = /^[ \t]*/.exec(lines.at(-1))[0].length;   // a primeira linha já vem sem recuo: o do `end` é o do bloco
  return lines.map((l, i) => (i === 0 ? l : l.slice(Math.min(pad, /^[ \t]*/.exec(l)[0].length)))).join('\n').replace(/[ \t]+$/gm, '');
}

/**
 * Lê um `.evlib`. O cabeçalho vira o de um `.evlm` com o mesmo comprimento (`evlib` -> `evlm `, `library` -> `model  `), e o leitor da
 * linguagem faz o resto: as linhas dos erros são as do arquivo.
 */
export function parseLibrary(text, { lang = 'pt-BR' } = {}) {
  const src = String(text ?? '').replace(/^\uFEFF/, ''), errors = [];
  const fail = (key, line = 1, params = {}) => { errors.push({ code: 'L', key, line, params }); };
  const done = (library = null) => ({ ok: errors.length === 0, library: errors.length ? null : library, errors });
  if (new TextEncoder().encode(src).length > LIBRARY_LIMITS.bytes) { fail('tooBig', 1, { mb: LIBRARY_LIMITS.bytes / 1048576 }); return done(); }
  const blank = '(?:[ \\t]*(?:%[^\\r\\n]*)?(?:\\r\\n|\\n|\\r))*[ \\t]*';
  const head = new RegExp(`^(${blank})evlib([ \\t]+)(\\d+)([ \\t]*(?:%[^\\r\\n]*)?(?:\\r\\n|\\n|\\r)${blank})library(?=[ \\t]+[A-Za-z_])`).exec(src);
  if (!head) { fail('header'); return done(); }
  if (Number(head[3]) > LIBRARY_VERSION) { fail('newer', 1, { version: head[3], max: LIBRARY_VERSION }); return done(); }
  if (Number(head[3]) !== LIBRARY_VERSION) { fail('header'); return done(); }
  const tree = parseEvlm(`${head[1]}evlm ${head[2]}${head[3]}${head[4]}model  ${src.slice(head[0].length)}`, { lang });
  if (tree.errors.length || !tree.model) {
    for (const e of tree.errors.slice(0, 20)) errors.push({ code: e.code, line: e.line, message: e.message });
    if (!errors.length) fail('header');
    return done();
  }
  const root = tree.model;
  const lib = { name: root.name, id: '', version: '', title: {}, description: {}, authors: [], license: '', components: [] };
  const seen = new Set();
  for (const it of root.items) {
    if (isModel(it)) {
      if (!COMPONENT_NAME_RE.test(it.name) || FORBIDDEN.has(it.name)) fail('componentName', it.line, { name: it.name });
      const words = (f) => { const v = it.items.find((i) => i.type === 'statement' && i.name === f)?.value; return v?.type === 'call' ? textOf(v) : {}; };
      lib.components.push({ name: it.name, title: words('title'), description: words('description'), references: worksOf(it.items.find((i) => i.type === 'statement' && i.name === 'references')?.value), simulators: simulatorsOf(it), text: dedent(src.slice(it.span[0], it.span[1])) });
      continue;
    }
    if (it.type !== 'statement') { fail('onlyModels', it.line, { name: it.name ?? it.type }); continue; }
    if (seen.has(it.name)) { fail('twice', it.line, { name: it.name }); continue; }
    seen.add(it.name);
    const v = it.value;
    if (it.name === 'title' || it.name === 'description') {
      if (v?.type !== 'call' || v.callee !== 'text') { fail('metaText', it.line, { name: it.name }); continue; }
      lib[it.name] = textOf(v);
      if (Object.values(lib[it.name]).some((t) => t.length > LIBRARY_LIMITS[it.name])) fail('tooLong', it.line, { name: it.name, max: LIBRARY_LIMITS[it.name] });
    } else if (it.name === 'id' || it.name === 'version' || it.name === 'license') {
      if (v?.type !== 'string') { fail('metaString', it.line, { name: it.name }); continue; }
      lib[it.name] = v.value;
    } else if (it.name === 'authors') {
      const all = readPeople(v);
      if (!all) { fail('metaList', it.line, { name: it.name }); continue; }
      lib.authors = all;
    } else fail('unknownLine', it.line, { name: it.name });
  }
  if (!LIBRARY_ID_RE.test(lib.id)) fail('id', root.line, { id: lib.id });
  if (!VERSION_RE.test(lib.version)) fail('version', root.line, { version: lib.version });
  if (lib.components.length > LIBRARY_LIMITS.components) fail('tooMany', root.line, { max: LIBRARY_LIMITS.components });
  for (const d of duplicateModels(root)) fail('sameName', d.node.line, { name: d.name, first: d.line });
  return done(lib);
}

/* ----------------------------- escrita ----------------------------- */
const indent = (text) => text.split('\n').map((l) => (l ? `  ${l}` : l)).join('\n');
export function printLibrary(lib) {
  const L = [`evlib ${LIBRARY_VERSION}`, `library ${lib.name}`];
  for (const f of ['title', 'description']) if (Object.values(lib[f] ?? {}).some(Boolean)) L.push(`  ${f} = ${textCall(lib[f])}`);
  L.push(`  id = ${quote(lib.id)}`, `  version = ${quote(lib.version)}`);
  if (lib.authors?.length) L.push(`  authors = ${peopleText(lib.authors)}`);
  if (lib.license) L.push(`  license = ${quote(lib.license)}`);
  for (const c of lib.components) L.push('', indent(c.text));
  L.push('end', '');
  return L.join('\n');
}

/* ----------------------------- um componente ----------------------------- */
const wrap = (text) => `evlm 1\nmodel evlib_component\n${text}\nend\n`;
const OFFSET = 'evlm 1\nmodel evlib_component\n'.length;
function componentNode(text) {
  const t = parseEvlm(wrap(text)), nodes = t.model?.items.filter(isModel) ?? [];
  if (t.errors.length || nodes.length !== 1 || t.model.items.length !== 1) throw new Error(t.errors[0]?.message ?? 'evlib: um componente é um bloco model ... end');
  return nodes[0];
}
export function componentInfo(text) {
  const n = componentNode(text);
  return { name: n.name, title: textOf(statementOf(n, 'title')?.value), description: textOf(statementOf(n, 'description')?.value), references: worksOf(statementOf(n, 'references')?.value), simulators: simulatorsOf(n) };
}
export const spiceFences = (text) => componentNode(text).items.filter(isSpice).map((f) => f.text);
/** As linhas [primeira, última) das cercas ```spice do primeiro nível, no texto do bloco. */
const spiceLines = (text) => componentNode(text).items.filter(isSpice).map((f) => [f.line - 3, f.endLine - 2]);
/**
 * Um componente pode ter um modelo para cada simulador. Regravado a partir de um deles, o modelo do outro continua no bloco: o de `before`
 * que `text` não traz. O nome e o título são os de `text`.
 */
export function mergeModels(before, text) {
  const old = componentInfo(before), now = componentInfo(text), has = (x, s) => x.simulators.includes(s);
  const lines = (t) => t.split('\n'), cut = (t) => { const L = lines(t); for (const [a, b] of spiceLines(t).reverse()) L.splice(a, b - a); return L; };
  const fences = (t) => spiceLines(t).flatMap(([a, b]) => lines(t).slice(a, b));
  const withFences = (L, f) => [...L.slice(0, -1), ...f, L.at(-1)].join('\n');
  // a descrição e os trabalhos de antes ficam quando o modelo novo não traz os seus (o canvas não os edita)
  const kept = { description: Object.values(now.description).some(Boolean) ? now.description : old.description, references: now.references.length ? now.references : old.references };
  if (has(old, 'spice') && !has(now, 'spice')) return withTexts(withFences(lines(text), fences(before)), kept);
  if (has(old, 'fastsim') && !has(now, 'fastsim')) return withTexts(withFences(cut(before), fences(text)), { name: now.name, title: now.title, ...kept });
  return withTexts(text, kept);
}
const statementOf = (n, field) => n.items.find((i) => i.type === 'statement' && i.name === field);
/** O bloco com outro nome, título, descrição ou trabalhos a citar (um texto vazio tira a linha; ausente, não muda); o resto fica como escrito. */
export function withTexts(text, { name, ...fields }) {
  const n = componentNode(text), edits = [], added = [];
  if (name !== undefined) { const head = /^model\s+/.exec(text)[0].length; edits.push([head, head + n.name.length, name]); }
  for (const field of ['title', 'description', 'references']) {
    const value = fields[field];
    if (value === undefined) continue;
    const st = statementOf(n, field), has = Object.values(value).some(Boolean), line = `${field} = ${field === 'references' ? `works(${value.map(quote).join(', ')})` : textCall(value)}`;
    if (st) {
      let [a, b] = [st.span[0] - OFFSET, st.span[1] - OFFSET];
      if (!has) { while (a > 0 && text[a - 1] !== '\n') a--; const e = text.indexOf('\n', b); b = e < 0 ? text.length : e + 1; }
      edits.push([a, b, has ? line : '']);
    } else if (has) added.push(`\n  ${line}`);
  }
  if (added.length) {   // depois do título, quando há; senão na primeira linha
    const title = fields.title === undefined || Object.values(fields.title).some(Boolean) ? statementOf(n, 'title') : null, from = title ? title.span[1] - OFFSET : 0, e = text.indexOf('\n', from);
    edits.push([e, e, added.join('')]);
  }
  return edits.sort((x, y) => y[0] - x[0]).reduce((s, [a, b, t]) => s.slice(0, a) + t + s.slice(b), text);
}
export const withNameAndTitle = (text, { name, title }) => withTexts(text, { name, title });
/** O bloco sem comentários, linhas em branco, espaços de estilo nem a linha `provenance`: o que identifica o conteúdo. */
export function normalizedText(text) {
  const src = wrap(text), t = parseEvlm(src);
  if (t.errors.length) throw new Error(t.errors[0].message);
  const cuts = [];
  for (const m of t.model.items.filter(isModel)) for (const i of m.items) if (i.type === 'statement' && i.name === 'provenance') cuts.push(i.span);
  let clean = src;
  for (const [a, b] of cuts.sort((x, y) => y[0] - x[0])) clean = clean.slice(0, a) + clean.slice(b);
  // os comentários saem linha a linha pela posição do leitor, que sabe o que está dentro de um texto ou de uma cerca
  const lines = clean.split('\n');
  for (const c of [...parseEvlm(clean).comments].sort((x, y) => y.line - x.line || y.col - x.col)) lines[c.line - 1] = lines[c.line - 1].slice(0, c.col - 1);
  return formatEvlm(lines.join('\n')).text.split('\n').filter((l) => l.trim()).join('\n');
}
export const componentHash = (text) => sha256Text(normalizedText(text));

/* ----------------------------- versões e mudanças ----------------------------- */
export function compareVersions(a, b) {
  const [x, y] = [a, b].map((v) => (VERSION_RE.exec(v) ?? [0, 0, 0, 0]).slice(1).map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return Math.sign(x[i] - y[i]);
  return 0;
}
/** `major`: componente removido ou renomeado; `minor`: componente novo; `patch`: o resto. */
export function bumpVersion(v, kind) {
  const [a, b, c] = VERSION_RE.exec(v)?.slice(1).map(Number) ?? [1, 0, 0];
  return kind === 'major' ? `${a + 1}.0.0` : kind === 'minor' ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
}
/** Uma biblioteca vazia do usuário, com um id que ninguém em `taken` usa. */
export function newLibrary(title, { lang = 'pt-BR', taken = [] } = {}) {
  const name = identFrom(title, 'biblioteca');
  return { name, id: freeId(`user.${name.toLowerCase()}`, taken), version: '1.0.0', title: { [lang]: String(title).trim().slice(0, LIBRARY_LIMITS.title) }, description: {}, authors: [], license: '', components: [] };
}
export function freeId(id, taken) {
  const used = new Set(taken);
  let n = id.slice(0, 64);
  for (let k = 2; used.has(n); k++) n = `${id.slice(0, 64 - `-${k}`.length)}-${k}`;
  return n;
}
/** Um nome de componente livre na biblioteca (`buck`, `buck_2`, ...). */
export function freeComponentName(lib, name) {
  let n = name;
  for (let k = 2; lib.components.some((c) => c.name === n); k++) n = `${name.slice(0, 48 - `_${k}`.length)}_${k}`;
  return n;
}
/** Acrescenta o componente no fim, ou põe no lugar do de mesmo nome (`replace`). */
export function putComponent(lib, text, { replace = false } = {}) {
  const { name } = componentInfo(text), at = lib.components.findIndex((c) => c.name === name);
  if (at >= 0 && !replace) throw new Error(`evlib: ${name} já existe`);
  if (at < 0 && lib.components.length >= LIBRARY_LIMITS.components) throw new Error(`evlib: até ${LIBRARY_LIMITS.components} componentes`);
  const components = [...lib.components], next = at < 0 ? text : mergeModels(lib.components[at].text, text);
  components.splice(at < 0 ? components.length : at, at < 0 ? 0 : 1, { ...componentInfo(next), text: next });
  return { ...lib, components, version: bumpVersion(lib.version, at < 0 ? 'minor' : 'patch') };
}
export const removeComponent = (lib, name) => ({ ...lib, components: lib.components.filter((c) => c.name !== name), version: bumpVersion(lib.version, 'major') });
export function renameComponent(lib, from, { name, title }) {
  if (name !== from && lib.components.some((c) => c.name === name)) throw new Error(`evlib: ${name} já existe`);
  const components = lib.components.map((c) => (c.name === from ? { ...c, name, title, text: withNameAndTitle(c.text, { name, title }) } : c));
  return { ...lib, components, version: bumpVersion(lib.version, name === from ? 'patch' : 'major') };
}
/**
 * A descrição de um componente, nos idiomas de `description` (o texto que a paleta e as propriedades mostram como ajuda), e os trabalhos a citar por
 * quem o usa (`references`: uma citação completa por texto; quase sempre vazio).
 */
export function describeComponent(lib, name, { description, references }) {
  const clean = Object.fromEntries(Object.entries(description).map(([l, t]) => [l, String(t).replace(/\s+/g, ' ').trim().slice(0, LIBRARY_LIMITS.description)]).filter(([, t]) => t));
  const works = [...new Set(references.map((t) => String(t).replace(/\s+/g, ' ').trim().slice(0, LIBRARY_LIMITS.reference)).filter(Boolean))].slice(0, LIBRARY_LIMITS.references);
  const components = lib.components.map((c) => (c.name === name ? { ...c, description: clean, references: works, text: withTexts(c.text, { description: clean, references: works }) } : c));
  return { ...lib, components, version: bumpVersion(lib.version, 'patch') };
}
/** Autoria (o nome, `Nome; instituição; ORCID` ou {name, institution?, orcid?}), licença e descrição: textos aparados, autores sem vazios nem repetidos. Sem mudança, devolve a mesma biblioteca. */
export function withDetails(lib, { authors = lib.authors, license = lib.license, description = lib.description } = {}) {
  const clean = (t) => String(t).replace(/\s+/g, ' ').trim();
  const next = { authors: [...new Set(authors.map((a) => clean(personLine(a))).filter(Boolean))].map(personFromLine).filter(Boolean), license: clean(license), description: Object.fromEntries(Object.entries(description).map(([l, t]) => [l, clean(t)]).filter(([, t]) => t)) };
  if (JSON.stringify(next) === JSON.stringify({ authors: lib.authors, license: lib.license, description: lib.description })) return lib;
  return { ...lib, ...next, version: bumpVersion(lib.version, 'patch') };
}
export function moveComponent(lib, name, step) {
  const components = [...lib.components], i = components.findIndex((c) => c.name === name), j = i + step;
  if (i < 0 || j < 0 || j >= components.length) return lib;
  [components[i], components[j]] = [components[j], components[i]];
  return { ...lib, components, version: bumpVersion(lib.version, 'patch') };
}
