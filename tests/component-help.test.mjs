// Ajuda por componente do FastSim: o conteúdo (assets/js/help/components/fastsim) contra o descritor do editor, as âncoras que o
// botão Help do inspetor usa, o registro de referências e a página experiments/fast-sim/help.html.
// Rascunhos podem ter parâmetros ainda sem explicação (a lista de pendências sai como diagnóstico); o que o teste reprova é
// explicação que aponta para o que não existe mais, página sem entrada no índice e âncora do botão que não leva a lugar nenhum.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fastsimDomain } from '../assets/js/editor/domains/fastsim.js';
import {
  helpHash, componentHelpUrl, parseHelpHash, resolveTarget, anchorsOf, pageAnchor, tutorialAnchor, referenceProblems, bibtex,
  paramText, paramExample, HELP_LANGS, REFERENCE_KINDS, REFERENCE_ROLES,
} from '../assets/js/help/component-help.js';
import katex from '../assets/vendor/katex/katex.mjs';
import { parseModelText } from '../assets/js/fastsim/text-model.js';
import { parse as parseScript } from '../assets/js/script/parser.js';

const types = fastsimDomain.types;
const dir = new URL('../assets/js/help/components/fastsim/', import.meta.url);
const fast = new URL('../experiments/fast-sim/', import.meta.url);
const readJson = async (url) => JSON.parse(await readFile(url, 'utf8'));
const index = await readJson(new URL('index.json', dir));
const files = (await readdir(dir)).filter((f) => f.endsWith('.json') && f !== 'index.json').sort();
// As páginas vêm dos arquivos pt-BR do disco (não do índice), para que um arquivo fora do índice só reprove o teste do índice.
const pages = new Map();
for (const f of files.filter((x) => x.endsWith('.pt-BR.json'))) pages.set(f.slice(0, -'.pt-BR.json'.length), await readJson(new URL(f, dir)));
const tutDir = new URL('../assets/js/help/tutorials/fastsim/', import.meta.url);
const tutIndex = await readJson(new URL('index.json', tutDir));
const tutFiles = (await readdir(tutDir)).filter((f) => f.endsWith('.json') && f !== 'index.json').sort();
const tutorials = new Map();
for (const f of tutFiles.filter((x) => x.endsWith('.pt-BR.json'))) tutorials.set(f.slice(0, -'.pt-BR.json'.length), await readJson(new URL(f, tutDir)));

/** Toda a matemática de um texto: trechos $…$ em linha. */
const inlineTex = (text) => [...String(text ?? '').matchAll(/\$([^$]+)\$/g)].map((m) => m[1]);
/** LaTeX que o KaTeX local precisa compilar sem erro (a página mostra o código cru quando falha). */
function texProblems(tex, where) {
  try { katex.renderToString(tex, { throwOnError: true, strict: 'ignore', displayMode: true }); return []; } catch (e) { return [`${where}: LaTeX inválido «${tex}»: ${e.message}`]; }
}
/** Lista {tex, text} de equações: formato e compilação. */
function equationProblems(list, where) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return [`${where}: equations deve ser uma lista`];
  return list.flatMap((e, i) => (e && typeof e.tex === 'string' && e.tex.trim()
    ? [...texProblems(e.tex, `${where}#${i}`), ...inlineTex(e.text).flatMap((t) => texProblems(t, `${where}#${i} (texto)`))]
    : [`${where}#${i}: equação sem tex`]));
}
/** Exemplos {title, text, code}: o código é netlist do modelo de texto e precisa passar no parser (tipos, portas e parâmetros reais). */
function exampleProblems(list, where) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return [`${where}: examples deve ser uma lista`];
  const out = [];
  list.forEach((x, i) => {
    if (!x || !(x.text || x.code)) { out.push(`${where}#${i}: exemplo vazio`); return; }
    out.push(...inlineTex(x.text).flatMap((t) => texProblems(t, `${where}#${i}`)));
    if (x.code !== undefined) {
      const body = String(x.code).split('\n').map((l) => `    ${l}`).join('\n');
      const r = parseModelText(`model exemplo\n  netlist\n${body}\n  end\nend\n`, { lang: 'pt-BR' });
      if (!r.ok) out.push(`${where}#${i}: netlist do exemplo não passa no parser: ${r.errors.map((e) => e.message).join(' | ')}`);
    }
  });
  return out;
}
const plain = Object.fromEntries(pages);

test('o índice lista exatamente as páginas que existem e cada arquivo tem idioma válido', () => {
  const langs = new Set(HELP_LANGS);
  const onDisk = files.map((f) => { const m = /^(.+)\.(pt-BR|en|es)\.json$/.exec(f); assert.ok(m && langs.has(m[2]), `nome de arquivo inesperado: ${f}`); return m; });
  assert.deepEqual([...new Set(onDisk.filter((m) => m[2] === 'pt-BR').map((m) => m[1]))].sort(), [...index.pages].sort(), 'index.json difere dos arquivos pt-BR');
  for (const m of onDisk) assert.ok(index.pages.includes(m[1]), `arquivo sem entrada no índice: ${m[0]}`);
  assert.equal(new Set(index.pages).size, index.pages.length, 'página repetida no índice');
});

test('cada página: esquema, tipo e variações existem no descritor, e nenhuma explicação aponta para parâmetro inexistente', () => {
  for (const [page, c] of pages) {
    assert.equal(c.schema, 'eevl-help-component/0-draft', page);
    assert.equal(c.app, 'fastsim', page);
    assert.equal(c.type, page, `${page}: type difere do nome do arquivo`);
    assert.equal(c.lang, 'pt-BR', page);
    assert.ok(c.title && c.summary, `${page}: sem título ou resumo`);
    assert.ok(types[c.type], `${page}: tipo ${c.type} não existe no descritor`);
    const vtypes = Object.values(c.variations).map((v) => v.type);
    for (const [id, v] of Object.entries(c.variations)) {
      assert.ok(types[v.type], `${page}/${id}: tipo ${v.type} não existe`);
      assert.ok(v.label && v.summary, `${page}/${id}: sem rótulo ou resumo`);
      for (const name of Object.keys(v.params)) assert.ok(name in types[v.type].params, `${page}/${id}: explicação do parâmetro inexistente ${name}`);
    }
    for (const name of Object.keys(c.common?.params || {})) {
      const owners = vtypes.length ? vtypes : [c.type];
      assert.ok(owners.some((t) => name in types[t].params), `${page}: parâmetro comum ${name} não existe em nenhuma variação`);
    }
    // portas declaradas existem no descritor (quando a lista de portas é fixa; a de diodo, IGBT etc. depende dos parâmetros)
    // (portas que dependem dos parâmetros, como o pino térmico j do diodo e do IGBT, não são conferidas; entradas com vários pinos no mesmo item, como «a1, b1, a2, b2, …» ou «p / a, b, c», são descrições de família e não são conferidas pino a pino)
    for (const p of c.ports || []) {
      if (!/^\w+$/.test(p.id)) continue;
      const all = [c.type, ...vtypes].map((t) => types[t].ports), lists = all.filter(Array.isArray);
      if (lists.length === all.length) assert.ok(lists.some((l) => l.some((q) => q.id === p.id)), `${page}: porta ${p.id} não existe no descritor`);
    }
  }
});

test('o seletor da página bate com o mecanismo do descritor (níveis, parâmetro level ou família)', () => {
  for (const [page, c] of pages) {
    const kind = c.selector?.kind;
    const base = types[c.type];
    if (kind === 'level') {
      for (const lv of base.levels) {
        const v = c.variations[lv.id];
        assert.ok(v, `${page}: o nível ${lv.id} do descritor não tem variação`);
        assert.equal(v.type, lv.type, `${page}/${lv.id}: tipo da variação difere do nível`);
      }
      assert.deepEqual(Object.keys(c.variations).sort(), base.levels.map((l) => l.id).sort(), `${page}: variações e níveis diferem`);
    } else if (kind === 'param') {
      const opts = base.params[c.selector.key]?.options;
      assert.ok(opts, `${page}: o parâmetro ${c.selector.key} não é uma lista no descritor`);
      for (const o of opts) assert.ok(c.variations[o], `${page}: a opção ${o} de ${c.selector.key} não tem variação`);
    } else if (kind === 'family') {
      assert.ok(Object.keys(c.variations).length > 1, `${page}: família sem variações`);
    } else assert.equal(Object.keys(c.variations).length, 0, `${page}: variações sem seletor`);
  }
});

test('toda âncora usada pelo botão Help existe: cada variação e cada nível do descritor resolvem para uma seção', () => {
  for (const [page, c] of pages) {
    const anchors = new Set(anchorsOf(page, c));
    const requests = [];
    for (const [id, v] of Object.entries(c.variations)) {
      const level = types[v.type].params.level?.options?.includes(id) ? id : undefined;   // o inspetor manda o parâmetro `level` do componente
      requests.push({ comp: { type: v.type, params: level ? { level } : {} }, want: id });
    }
    if (!Object.keys(c.variations).length) requests.push({ comp: { type: c.type, params: {} }, want: null });
    for (const { comp, want } of requests) {
      const hit = resolveTarget(plain, parseHelpHash(helpHash(comp)));
      assert.ok(hit, `${page}: pedido sem destino: ${helpHash(comp)}`);
      assert.equal(hit.page, page);
      assert.equal(hit.variation, want, `${page}: ${helpHash(comp)} abriu a variação errada`);
      assert.ok(anchors.has(pageAnchor(hit.page, hit.variation)), `âncora inexistente: ${pageAnchor(hit.page, hit.variation)}`);
    }
  }
});

test('helpHash, parseHelpHash e resolveTarget: pedido do inspetor, âncora canônica e tipo sem página', () => {
  assert.equal(helpHash({ type: 'diode', params: { level: 'basic' } }), '#t=diode&level=basic');
  assert.equal(helpHash({ type: 'resistor', params: { R: '1' } }), '#t=resistor');
  assert.equal(componentHelpUrl('help.html', { type: 'nl_resistor', params: {} }), 'help.html#t=nl_resistor');
  assert.deepEqual(parseHelpHash('#t=diode&level=basic'), { kind: 'request', type: 'diode', level: 'basic' });
  assert.deepEqual(parseHelpHash('#c-resistor/nonlinear'), { kind: 'anchor', page: 'resistor', variation: 'nonlinear' });
  assert.deepEqual(parseHelpHash('#c-ground'), { kind: 'anchor', page: 'ground', variation: null });
  for (const bad of ['', '#', '#t=', '#qualquer', null, undefined]) assert.equal(parseHelpHash(bad), null, String(bad));
  assert.deepEqual(resolveTarget(plain, { type: 'diode', level: 'basic' }), { page: 'diode', variation: 'basic' });
  assert.deepEqual(resolveTarget(plain, { type: 'diode', level: null }), { page: 'diode', variation: 'ideal' }, 'sem nível: a primeira variação do tipo');
  assert.deepEqual(resolveTarget(plain, { type: 'diode', level: 'inexistente' }), { page: 'diode', variation: 'ideal' });
  assert.equal(resolveTarget(plain, { type: 'tipo_inexistente' }), null, 'sem página: nulo (a página mostra o índice)');
  assert.equal(resolveTarget(new Map(), { type: 'resistor' }), null);
});

test('páginas e tipos do descritor: pendências (diagnóstico) e tipos já cobertos', (t) => {
  const covered = new Set();
  for (const [page, c] of pages) { covered.add(c.type); for (const v of Object.values(c.variations)) covered.add(v.type); }
  const all = Object.keys(types);
  const without = all.filter((k) => !covered.has(k));
  let undocumented = 0;
  for (const [, c] of pages) for (const v of Object.values(c.variations).length ? Object.values(c.variations) : [{ type: c.type, params: {} }]) {
    const known = new Set([...Object.keys(v.params), ...Object.keys(c.common?.params || {})]);
    undocumented += Object.keys(types[v.type].params).filter((n) => !known.has(n)).length;
  }
  t.diagnostic(`${covered.size} de ${all.length} tipos com página; ${without.length} sem página; ${undocumented} parâmetros ainda sem explicação nas páginas existentes`);
  assert.deepEqual(without, [], 'todo tipo do descritor tem página de ajuda');
});

test('referências: formato, obrigatoriedade e BibTeX do mesmo registro', () => {
  // a lista de obrigatórias é uma só (index.json) e cada página nela precisa de ao menos uma referência válida
  for (const p of index.referencesRequired) { assert.ok(pages.has(p), `obrigatória sem página: ${p}`); assert.ok(referencesOf(pages.get(p)).length > 0, `${p}: referência obrigatória ausente`); }
  // toda referência existente é válida e tem id único na página; nada é acessado pela rede
  for (const [page, c] of pages) {
    const refs = referencesOf(c);
    assert.equal(new Set(refs.map((r) => r.id)).size, refs.length, `${page}: id de referência repetido`);
    for (const r of refs) assert.deepEqual(referenceProblems(r), [], `${page}/${r.id}`);
  }
  // o validador e o BibTeX, com um registro sintético (não é referência real: só exercita o formato)
  const sample = { id: 'exemplo-1', kind: 'article', role: 'method', cite: 'A. Autor and B. Autora, "Título de teste," Periódico Fictício, vol. 1, no. 2, pp. 3-4, 2001.', doi: '10.1000/xyz123',
    bib: { type: 'article', authors: ['Autor, A.', 'Autora, B.'], title: 'Título de teste', journal: 'Periódico Fictício', volume: 1, number: 2, pages: '3--4', year: 2001 } };
  assert.deepEqual(referenceProblems(sample), []);
  const bib = bibtex(sample);
  assert.match(bib, /^@article\{exemplo-1,\n/);
  assert.match(bib, /author = \{Autor, A\. and Autora, B\.\}/);
  assert.match(bib, /pages = \{3--4\}/);
  assert.match(bib, /doi = \{10\.1000\/xyz123\}/);
  assert.match(bibtex({ id: 'a b', kind: 'internal', role: 'background', cite: 'docs/FAST-SIM.md, seção 4 & notas {x}' }), /^@misc\{a_b,\n  note = \{docs\/FAST-SIM\.md, seção 4 \\& notas \\\{x\\\}\}\n\}$/);
  const bad = (patch) => referenceProblems({ ...sample, ...patch });
  assert.ok(bad({ id: '' }).length && bad({ kind: 'blog' }).length && bad({ role: 'x' }).length && bad({ cite: ' ' }).length);
  assert.ok(bad({ doi: 'doi:10.1/x' }).length && bad({ url: 'http://x.org' }).length);
  assert.ok(bad({ cite: 'Outro título, 2001' }).length, 'cite precisa mencionar o título de bib');
  assert.ok(REFERENCE_KINDS.includes('internal') && REFERENCE_ROLES.includes('validation'));
});
function referencesOf(c) { return [...(c.references || []), ...Object.values(c.variations || {}).flatMap((v) => v.references || [])]; }

test('help.html: CSP do editor sem as origens dos links de biblioteca, nada inline, caminhos relativos, módulo local', async () => {
  const html = await readFile(new URL('help.html', fast), 'utf8');
  const editor = await readFile(new URL('index.html', fast), 'utf8');
  const csp = (h) => h.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.ok(csp(html));
  assert.equal(csp(html), csp(editor).replace(/connect-src [^;]+/, "connect-src 'self'"), 'a CSP da ajuda é a do editor (o painel do celular é um iframe do mesmo site), e a ajuda não busca nada fora do site');
  assert.ok(!csp(html).includes('unsafe-eval') && !csp(html).includes('unsafe-inline'));
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) { assert.match(m[1], /\bsrc="help\.js"/); assert.equal(m[2].trim(), ''); }
  assert.ok(!/<style\b/i.test(html) && !/\sstyle\s*=/i.test(html) && !/\son[a-z]+\s*=/i.test(html));
  for (const m of html.matchAll(/(?:href|src)="([^"#]+)"/g)) assert.ok(!/^(https?:)?\/\//.test(m[1]) && !m[1].startsWith('/'), `caminho não relativo: ${m[1]}`);
  for (const f of ['help.js', '../../assets/js/help/shell.js', '../../assets/js/help/component-help.js', '../../assets/js/editor/view/help-panel.js']) {
    const js = await readFile(new URL(f, fast), 'utf8');
    assert.ok(!/\beval\s*\(/.test(js) && !/new\s+Function/.test(js), `${f}: eval/Function`);
    assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(js), `${f}: HTML dinâmico`);
    for (const m of js.matchAll(/from '([^']+)'/g)) assert.ok(m[1].startsWith('./') || m[1].startsWith('../'), `${f}: import não relativo: ${m[1]}`);
  }
});

test('textos: help-locales.json completo nas três línguas e todas as chaves usadas existem', async () => {
  const loc = await readJson(new URL('help-locales.json', fast));
  const keys = Object.keys(loc['pt-BR']);
  for (const l of HELP_LANGS) { assert.deepEqual(Object.keys(loc[l]).sort(), [...keys].sort(), `${l}: chaves diferentes de pt-BR`); for (const [k, v] of Object.entries(loc[l])) assert.ok(String(v).trim(), `${l}.${k} vazio`); }
  const used = new Set();
  const html = await readFile(new URL('help.html', fast), 'utf8');
  const js = await readFile(new URL('help.js', fast), 'utf8');
  for (const m of html.matchAll(/data-m(?:-aria|-tip|-placeholder)?="(\w+)"/g)) used.add(m[1]);
  for (const m of js.matchAll(/\btr\('(\w+)'/g)) used.add(m[1]);
  for (const r of REFERENCE_ROLES) used.add(`helpRefRole_${r}`);
  for (const k of used) assert.ok(keys.includes(k), `chave ausente em help-locales.json: ${k}`);
  // o botão do inspetor: rótulo nas três línguas do editor
  const editorLoc = await readJson(new URL('locales.json', fast));
  for (const l of HELP_LANGS) assert.ok(editorLoc[l]['inspector.help'], `${l}: inspector.help`);
});

test('o editor informa a página de ajuda ao inspetor e o inspetor só mostra o botão quando recebe o endereço', async () => {
  const app = await readFile(new URL('app.js', fast), 'utf8');
  assert.match(app, /componentHelpUrl\(HELP_PAGE, comp\)/);
  assert.match(app, /const HELP_PAGE = 'help\.html'/);
  const insp = await readFile(new URL('../../assets/js/editor/view/inspector.js', fast), 'utf8');
  assert.match(insp, /typeof helpUrl === 'function' && helpUrl\(comp\)/);
  assert.equal((insp.match(/inspector\.help/g) || []).length, 1, 'um único botão Help, sem "?" por campo');
  const spice = await readFile(new URL('../circuit-editor/app.js', fast), 'utf8');
  assert.ok(!/helpUrl/.test(spice), 'o Spice só informa a ajuda quando tiver página própria');
  const scriptsHelp = await readFile(new URL('../scripts/help.html', fast), 'utf8');
  assert.match(scriptsHelp, /href="\.\.\/\.\.\/assets\/css\/help\.css"/, 'o EEVL Scripts usa a folha comum');
});

test('equações, matemática em linha, pinos, parâmetros e exemplos: formato, KaTeX e netlist válidos', () => {
  const problems = [];
  for (const [page, c] of pages) {
    const texts = [c.summary, ...(c.common?.notes || [])];
    problems.push(...equationProblems(c.equations, `${page}/equations`), ...equationProblems(c.common?.equations, `${page}/common`));
    problems.push(...exampleProblems(c.examples, `${page}/examples`));
    for (const p of c.ports || []) {
      for (const k of ['var', 'unit', 'example', 'text', 'kind']) if (p[k] !== undefined && typeof p[k] !== 'string') problems.push(`${page}/porta ${p.id}: ${k} deve ser texto`);
      texts.push(p.text, p.var, p.example);
    }
    const allParams = [c.common?.params || {}];
    for (const [id, v] of Object.entries(c.variations || {})) {
      problems.push(...equationProblems(v.equations, `${page}/${id}`), ...exampleProblems(v.examples, `${page}/${id}/examples`));
      texts.push(v.summary, ...(v.notes || []));
      for (const p of v.ports || []) texts.push(p.text, p.var, p.example);
      allParams.push(v.params || {});
    }
    for (const ps of allParams) for (const [name, val] of Object.entries(ps)) {
      const ok = typeof val === 'string' || (val && typeof val === 'object' && typeof val.text === 'string' && (val.example === undefined || typeof val.example === 'string'));
      if (!ok) problems.push(`${page}/${name}: explicação deve ser texto ou {text, example}`);
      else if (!paramText(val).trim()) problems.push(`${page}/${name}: explicação vazia`);
      texts.push(paramText(val), paramExample(val));
    }
    for (const t of texts) for (const tex of inlineTex(t)) problems.push(...texProblems(tex, `${page} (texto)`));
  }
  assert.deepEqual(problems, []);
});

test('tutoriais das funções: índice, esquema, equações, código do EEVL Scripts e links', () => {
  assert.deepEqual([...tutorials.keys()].sort(), [...tutIndex.pages].sort(), 'tutorials/fastsim/index.json difere dos arquivos pt-BR');
  for (const f of tutFiles) assert.match(f, /^[\w-]+\.(pt-BR|en|es)\.json$/, `nome de arquivo inesperado: ${f}`);
  const problems = [];
  for (const [id, c] of tutorials) {
    assert.equal(c.schema, 'eevl-help-tutorial/0-draft', id);
    assert.equal(c.app, 'fastsim', id);
    assert.equal(c.id, id, `${id}: id difere do nome do arquivo`);
    assert.equal(c.lang, 'pt-BR', id);
    assert.ok(c.title && c.summary && Array.isArray(c.sections) && c.sections.length, `${id}: título, resumo e seções`);
    const texts = [c.summary, c.where];
    c.sections.forEach((sec, i) => {
      problems.push(...equationProblems(sec.equations, `${id}/seção ${i}`));
      texts.push(sec.text, ...(sec.steps || []), ...(sec.items || []), ...(sec.notes || []));
      if (sec.code !== undefined) {
        const r = parseScript(String(sec.code));
        if (!r.ok) problems.push(`${id}/seção ${i}: código não passa no parser do EEVL Scripts: ${r.errors.map((e) => e.message).join(' | ')}`);
      }
    });
    for (const t of texts) for (const tex of inlineTex(t)) problems.push(...texProblems(tex, `${id} (texto)`));
    for (const s of c.seeAlso || []) if (!tutorials.has(s) && !pages.has(s) && !types[s]) problems.push(`${id}: ver também aponta para o inexistente ${s}`);
  }
  assert.deepEqual(problems, []);
  assert.deepEqual(parseHelpHash(`#${tutorialAnchor('compare')}`), { kind: 'tutorial', id: 'compare' });
});
