// Página de ajuda do EEVL Scripts (experiments/scripts/help.html) e o núcleo sem DOM (help-core.js).
import { LINK_ORIGINS } from '../assets/js/remote-file.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseHelpCommand, helpEntry, allEntries, formatHelpText, formatNotFound, suggestNames, helpUrl, searchText, matchesQuery, fold, CATEGORIES } from '../experiments/scripts/help-core.js';
import { SECTIONS } from '../experiments/scripts/help-content/index.js';
import { functionNames } from '../assets/js/script/runtime/runtime.js';

const dir = new URL('../experiments/scripts/', import.meta.url);
const read = (n) => readFile(new URL(n, dir), 'utf8');

const LINKS = ` ${LINK_ORIGINS.join(' ')}`;
test('help.html: CSP igual à do EEVL Scripts, nada inline, módulo local', async () => {
  const html = await read('help.html');
  const studio = await read('index.html');
  const csp = (h) => h.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.ok(csp(html));
  assert.equal(csp(studio).split(LINKS).length, 2);   // a página principal alcança também as três origens de «Abrir de link», e só elas a mais; as páginas auxiliares não usam a rede
  assert.equal(csp(html), csp(studio).replace(LINKS, ''));
  assert.ok(!csp(html).includes('unsafe-eval') && !csp(html).includes('unsafe-inline'));
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) { assert.match(m[1], /\bsrc="help\.js"/); assert.equal(m[2].trim(), ''); }
  assert.ok(!/<style\b/i.test(html) && !/\sstyle\s*=/i.test(html) && !/\son[a-z]+\s*=/i.test(html));
  assert.match(html, /type="module"/);
  for (const m of html.matchAll(/(?:href|src)="([^"#]+)"/g)) assert.ok(!/^(https?:)?\/\//.test(m[1]) && !m[1].startsWith('/'), `caminho não relativo: ${m[1]}`);
});

test('help.js e help-core.js: sem eval, sem innerHTML, caminhos relativos', async () => {
  for (const f of ['help.js', 'help-core.js']) {
    const js = await read(f);
    assert.ok(!/\beval\s*\(/.test(js) && !/new\s+Function/.test(js), `${f}: eval/Function`);
    assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(js), `${f}: HTML dinâmico`);
    for (const m of js.matchAll(/from '([^']+)'/g)) assert.ok(m[1].startsWith('./') || m[1].startsWith('../'), `import não relativo: ${m[1]}`);
  }
  // a casca comum (assets/js/help/shell.js) tem o copiar e o anúncio; as páginas só a importam
  const shell = await readFile(new URL('../assets/js/help/shell.js', import.meta.url), 'utf8');
  assert.ok(!/\beval\s*\(/.test(shell) && !/new\s+Function/.test(shell) && !/innerHTML|insertAdjacentHTML|document\.write/.test(shell), 'shell.js: eval/HTML dinâmico');
  assert.match(shell, /navigator\.clipboard\.writeText/);
  assert.match(shell, /aria-live|copy-status/);
  assert.match(await read('help.js'), /from '\.\.\/\.\.\/assets\/js\/help\/shell\.js'/);
});

test('chaves de tradução usadas por help.html, help.js e app.js existem em locales.json (inclusive categorias)', async () => {
  const loc = JSON.parse(await read('locales.json'));
  const used = new Set();
  for (const f of ['help.html', 'index.html']) for (const m of (await read(f)).matchAll(/data-m(?:-aria|-tip|-placeholder)?="(\w+)"/g)) used.add(m[1]);
  for (const f of ['help.js', 'app.js']) for (const m of (await read(f)).matchAll(/\btr\('(\w+)'/g)) used.add(m[1]);
  for (const c of CATEGORIES) used.add(`helpCat_${c}`);
  for (const k of used) for (const l of ['pt-BR', 'en', 'es']) assert.ok(k in loc[l], `${l}: chave ausente ${k}`);
});

test('ids: nomes de funções e de tópicos não colidem com os ids da página', async () => {
  const html = await read('help.html');
  const staticIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const dynamic = new Set(['functions', 'functions-h', ...CATEGORIES.flatMap((c) => [`cat-${c}`, `cat-${c}-h`])]);
  const taken = new Set([...staticIds, ...dynamic]);
  const seen = new Set();
  const add = (id) => { assert.ok(!taken.has(id), `colisão com id da página: ${id}`); assert.ok(!seen.has(id), `id repetido: ${id}`); seen.add(id); };
  for (const sec of SECTIONS) { add(sec.id); add(`${sec.id}-h`); for (const t of sec.topics) add(t.id); }
  for (const n of functionNames()) { add(n); for (const a of helpEntry(n).aliases) add(a); }
});

test('parseHelpCommand reconhece help e rejeita o que não é pedido de ajuda', () => {
  assert.deepEqual(parseHelpCommand('help'), { name: null });
  assert.deepEqual(parseHelpCommand('  help  '), { name: null });
  assert.deepEqual(parseHelpCommand('help()'), { name: null });
  assert.deepEqual(parseHelpCommand('help sin'), { name: 'sin' });
  assert.deepEqual(parseHelpCommand('help sin;'), { name: 'sin' });
  assert.deepEqual(parseHelpCommand('help π'), { name: 'π' });
  assert.deepEqual(parseHelpCommand('help("sin")'), { name: 'sin' });
  assert.deepEqual(parseHelpCommand("help('sin');"), { name: 'sin' });
  assert.equal(parseHelpCommand('help("1x")').invalid, true);
  for (const s of ['help = 3', 'help(3)', 'help sin cos', 'x = help', 'helpme', 'help.x', 'disp(1)', '']) assert.equal(parseHelpCommand(s), null, s);
});

test('formatHelpText: doc, formas, nomes alternativos e funções relacionadas', () => {
  const t = formatHelpText(helpEntry('sqrt'), {});
  assert.match(t, /^sqrt\n/);
  assert.match(t, /Raiz quadrada/);
  assert.match(t, /Outros nomes: realsqrt/);
  assert.match(t, /\n  y = sqrt\(x\)\n      raiz quadrada elemento a elemento/);
  assert.match(t, /Veja também: complexsqrt/);
  assert.ok(t.endsWith('\n'));
  const a = formatHelpText(helpEntry('realsqrt'), { alias: '{alias} is another name for {name}.', forms: 'Forms:' });
  assert.match(a, /^sqrt\nrealsqrt is another name for sqrt\./);
  assert.match(a, /Forms:/);
  assert.equal(helpEntry('naoexiste'), null);
  assert.equal(helpUrl('sin'), 'help.html#sin');
  assert.equal(helpUrl('π'), 'help.html#%CF%80');
  assert.equal(helpUrl(null), 'help.html');
});

test('formatHelpText cobre toda função registrada sem lançar e inclui cada forma', () => {
  for (const e of allEntries()) {
    const t = formatHelpText(e, {});
    for (const f of e.forms) assert.ok(t.includes(f.call), `${e.name}: ${f.call}`);
  }
  assert.equal(allEntries().length, functionNames().length);
});

test('suggestNames e formatNotFound', () => {
  assert.ok(suggestNames('sinn').includes('sin'));
  assert.equal(suggestNames('compex')[0], 'complex');
  assert.ok(suggestNames('ode4').includes('ode45'));
  assert.deepEqual(suggestNames('zzzzzzzz'), []);
  assert.ok(suggestNames('step').length <= 5);
  const m = formatNotFound('sinn', {});
  assert.match(m, /^'sinn' não é uma função do EEVL Scripts\.\nVocê quis dizer: sin/);
  assert.equal(formatNotFound('zzzzzzzz', {}), "'zzzzzzzz' não é uma função do EEVL Scripts.\n");
});

test('busca: sem acentos, sem diferenciar maiúsculas, todos os termos', () => {
  assert.equal(fold('Transformada Ótima'), 'transformada otima');
  const fft = searchText(helpEntry('fft'));
  assert.ok(matchesQuery(fft, 'FOURIER transformada'));
  assert.ok(matchesQuery(fft, 'transformacao') === false);
  assert.ok(matchesQuery(searchText(helpEntry('sqrt')), 'realsqrt'));
  assert.ok(matchesQuery(searchText(helpEntry('mod')), 'divisão'));
  assert.ok(matchesQuery(searchText(helpEntry('mod')), 'divisao'));
});
