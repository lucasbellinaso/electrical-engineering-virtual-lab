import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  PT_TABLES, CATALOGS_BY_LANG, WARNINGS_PT, HOST_PT, DETAILS, PHRASES, normalizeLang, localizeError, localizeDetail, localizeWarning, hostMessage,
} from '../assets/js/script/messages/index.js';
import { scanRuntimeDetails } from './helpers/script-details-scan.mjs';
import { runScript } from './helpers/run-script.mjs';

// Parâmetros (p.xxx) que uma função de mensagem lê: o mesmo conjunto nas três línguas.
const paramsOf = (fn) => [...new Set([...fn.toString().matchAll(/\bp\.(\w+)/g)].map((m) => m[1]))].sort().join(',');
const holesOf = (s) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join(',');
// textos que são só código ou idênticos nas línguas
const SAME_OK = new Set(['use axis([xmin xmax ymin ymax]).', 'use scatter(x, y[, s[, c]]).', 'use scatter3(x, y, z[, S[, C]]).', 'índice ausente.', 'use text(x, y, "texto").']);
const FOREIGN = /[ãõç]| deve | não | pode |\bpara o\b/i; // marcas de pt-BR que não podem sobrar em en/es

test('catálogo: todo código de erro tem texto em pt-BR, en e es, com os mesmos parâmetros', () => {
  let n = 0;
  for (const [table, pt] of Object.entries(PT_TABLES)) {
    for (const [code, fn] of Object.entries(pt)) {
      n += 1;
      for (const lang of ['en', 'es']) {
        const f = CATALOGS_BY_LANG[lang][table][code];
        assert.equal(typeof f, 'function', `${lang}/${table}/${code} ausente`);
        assert.equal(paramsOf(f), paramsOf(fn), `parâmetros de ${lang}/${table}/${code}`);
      }
    }
    for (const lang of ['en', 'es']) {
      for (const code of Object.keys(CATALOGS_BY_LANG[lang][table])) assert.ok(PT_TABLES[table][code], `${lang}/${table}/${code} sobra (não existe em pt-BR)`);
    }
  }
  assert.ok(n > 100, `códigos conferidos: ${n}`);
});

test('catálogo: avisos e falhas do host têm as três línguas e os mesmos parâmetros', () => {
  for (const lang of ['en', 'es']) {
    assert.deepEqual(Object.keys(CATALOGS_BY_LANG[lang].warnings).sort(), Object.keys(WARNINGS_PT).sort(), `avisos ${lang}`);
    for (const [id, fn] of Object.entries(WARNINGS_PT)) assert.equal(paramsOf(CATALOGS_BY_LANG[lang].warnings[id]), paramsOf(fn), `${lang}/${id}`);
    assert.deepEqual(Object.keys(CATALOGS_BY_LANG[lang].host).sort(), Object.keys(HOST_PT).sort());
    for (const [id, fn] of Object.entries(HOST_PT)) assert.equal(paramsOf(CATALOGS_BY_LANG[lang].host[id]), paramsOf(fn));
  }
  assert.match(hostMessage('workerFailed', { detail: 'x' }, 'en'), /Worker/);
  assert.match(hostMessage('workerFailed', { detail: 'x' }, 'es'), /Worker/);
  assert.equal(hostMessage('workerFailed', { detail: 'x' }, 'pt-BR'), 'Falha no Worker de execução: x');
});

test('catálogo: en e es renderizam cada código com parâmetros de exemplo, sem restos de pt-BR nem de "undefined"', () => {
  const sample = new Proxy({}, { get: (_, k) => (k === 'quote' ? '"' : k === 'dim' ? 1 : k === 'dir' ? 'h' : k === 'op' ? '+' : k === 'found' ? '<eol>' : k === 'expected' ? 'x' : k === 'block' ? 'if' : 'x1') });
  for (const [table, pt] of Object.entries(PT_TABLES)) {
    for (const code of Object.keys(pt)) {
      const ptText = pt[code](sample);
      for (const lang of ['en', 'es']) {
        const text = CATALOGS_BY_LANG[lang][table][code](sample, (s) => s);
        assert.ok(text && !/undefined/.test(text), `${lang}/${code}: ${text}`);
        if (code !== 'badArgument' && code !== 'userError') assert.notEqual(text, ptText, `${lang}/${code} igual ao pt-BR`);
        assert.doesNotMatch(text, FOREIGN, `${lang}/${code} parece pt-BR: ${text}`);
      }
    }
  }
});

test('detalhes de badArgument: todo texto pt-BR do código-fonte tem tradução en e es, com as mesmas lacunas', () => {
  const keys = new Set(DETAILS.map((d) => d[0]));
  assert.equal(keys.size, DETAILS.length, 'chaves duplicadas');
  const root = fileURLToPath(new URL('../assets/js/script', import.meta.url));
  const found = scanRuntimeDetails(root);
  assert.ok(found.size > 150, `textos varridos: ${found.size}`);
  const missing = [...found].filter((k) => !keys.has(k));
  assert.deepEqual(missing, [], 'detalhes sem tradução (acrescente a details.js)');
  const unused = [...keys].filter((k) => !found.has(k));
  assert.deepEqual(unused, [], 'tradução sem uso no código (remova de details.js)');
  for (const [pt, en, es] of DETAILS) {
    for (const [l, t] of [['en', en], ['es', es]]) {
      assert.ok(typeof t === 'string' && t.length, `${l}: ${pt}`);
      assert.equal(holesOf(t), holesOf(pt), `lacunas ${l}: ${pt}`);
      if (!SAME_OK.has(pt)) assert.notEqual(t, pt, `${l} igual ao pt-BR: ${pt}`);
      assert.doesNotMatch(t.replace(/'[^']*'|"[^"]*"/g, ''), /[ãõç]| não | deve | pode /, `${l} parece pt-BR: ${t}`);
    }
  }
  for (const [pt, [en, es]] of Object.entries(PHRASES)) assert.ok(en && es, `frase ${pt}`);
});

test('localizeDetail e localizeError traduzem sem mudar código nem parâmetros; pt-BR é a identidade', () => {
  assert.equal(localizeDetail('a entrada deve ser real.', 'pt-BR'), 'a entrada deve ser real.');
  assert.equal(localizeDetail('x deve ser real.', 'en'), 'x must be real.');
  assert.equal(localizeDetail('a entrada deve ser real.', 'es'), 'la entrada debe ser real.');
  assert.equal(localizeDetail('flag deve ser 0 ou 1 (ou [] para o padrão).', 'en'), 'flag must be 0 or 1 (or [] for the default).');
  assert.equal(localizeDetail('texto que o catálogo não conhece', 'en'), 'texto que o catálogo não conhece');
  const p = { op: '+', r1: 1, c1: 2, r2: 3, c2: 4 };
  const ptMsg = PT_TABLES.runtime.dimMismatch(p);
  assert.equal(localizeError('dimMismatch', p, 'pt-BR', ptMsg), ptMsg);
  assert.equal(localizeError('dimMismatch', p, 'en', ptMsg), "Dimensions do not match in '+': 1×2 and 3×4.");
  assert.equal(localizeError('dimMismatch', p, 'es', ptMsg), "Las dimensiones no coinciden en '+': 1×2 y 3×4.");
  assert.equal(localizeError('noSuchCode', {}, 'en', 'texto'), 'texto');
  // mesmo código em duas tabelas (noOutput): a tabela é escolhida pela mensagem pt-BR de origem
  const a = PT_TABLES.runtime.noOutput({ name: 'f' });
  const b = PT_TABLES.support.noOutput({ name: 'f' });
  assert.notEqual(a, b);
  assert.match(localizeError('noOutput', { name: 'f' }, 'en', a), /does not return a value\.$/);
  assert.match(localizeError('noOutput', { name: 'f' }, 'en', b), /used in an expression/);
  assert.equal(normalizeLang('es-MX'), 'es');
  assert.equal(normalizeLang('en-GB'), 'en');
  assert.equal(normalizeLang('pt'), 'pt-BR');
  assert.equal(normalizeLang(undefined), 'pt-BR');
  assert.equal(localizeWarning('MATLAB:singularMatrix', {}, 'Matriz singular com a precisão de trabalho.', 'en'), 'Matrix is singular to working precision.');
  assert.equal(localizeWarning('Meu:aviso', {}, 'texto do usuário', 'en'), 'texto do usuário');
});

const SCRIPTS = [
  ['indice fora', 'x = [1 2 3];\ny = x(7);\n', 'indexOutOfBounds', 2],
  ['dimensoes', 'a = [1 2 3] + [1 2];\n', 'dimMismatch', 1],
  ['indefinida', 'x = 1;\ny = naoExiste(x);\n', 'undefinedFunction', 2],
  ['argumento', "x = sort([3 1 2], 'up');\n", 'badArgument', 1],
  ['sintaxe', 'x = (1 + ;\n', null, 1],
  ['funcao pontos', 'x = f(1, 2);\nfunction r = f(a)\n r = a;\nend\n', 'tooManyInputs', 1],
];

for (const mode of ['debug', 'fast']) {
  test(`mensagens em ${mode}: mesmo código e mesma linha nos três idiomas, textos diferentes`, async () => {
    for (const [nome, src, code, line] of SCRIPTS) {
      const r = {};
      for (const lang of ['pt-BR', 'en', 'es']) r[lang] = (await runScript(src, { mode, lang })).error;
      for (const lang of ['pt-BR', 'en', 'es']) assert.ok(r[lang], `${nome}/${lang}: sem erro`);
      if (code) assert.equal(r['pt-BR'].code, code, nome);
      for (const lang of ['en', 'es']) {
        assert.equal(r[lang].code, r['pt-BR'].code, `${nome}/${lang} código`);
        assert.equal(r[lang].line, r['pt-BR'].line, `${nome}/${lang} linha`);
        assert.notEqual(r[lang].message, r['pt-BR'].message, `${nome}/${lang} texto`);
        assert.doesNotMatch(r[lang].message, /[ãõç]| não | deve /, `${nome}/${lang}: ${r[lang].message}`);
      }
      assert.equal(r['pt-BR'].line, line, nome);
    }
  });
}

test('depuração e modo rápido dão a mesma mensagem no mesmo idioma', async () => {
  for (const [nome, src] of SCRIPTS) {
    for (const lang of ['pt-BR', 'en', 'es']) {
      const d = (await runScript(src, { mode: 'debug', lang })).error;
      const f = (await runScript(src, { mode: 'fast', lang })).error;
      assert.deepEqual(f, d, `${nome}/${lang}`);
    }
  }
});

test('erro de argumento: o detail é traduzido e o nome da função preservado', async () => {
  const en = (await runScript("x = sort([3 1 2], 'up');\n", { lang: 'en' })).error;
  const es = (await runScript("x = sort([3 1 2], 'up');\n", { lang: 'es' })).error;
  assert.equal(en.code, 'badArgument');
  assert.match(en.message, /^'sort': /);
  assert.match(en.message, /must be/);
  assert.match(es.message, /^'sort': /);
  assert.match(es.message, /debe ser/);
});

test('avisos do runtime: texto do idioma, prefixo traduzido e aviso do usuário intocado', async () => {
  const src = "A = [1 2; 2 4];\nx = inv(A);\nwarning('meu aviso');\n";
  for (const [lang, singular, prefix] of [['pt-BR', 'Matriz singular', 'Aviso: '], ['en', 'Matrix is singular', 'Warning: '], ['es', 'Matriz singular', 'Advertencia: ']]) {
    const r = await runScript(src, { lang });
    assert.ok(r.text.includes(`${prefix}${singular}`), `${lang}: ${r.text}`);
    assert.ok(r.text.includes(`${prefix}meu aviso`), `${lang}: aviso do usuário`);
  }
});
