// Ajuda do EEVL Scripts: confere assets/js/script/runtime/help-forms.js contra o Function Registry.
// Toda função registrada precisa de formas de uso. Função acrescentada ao registro DEPOIS deste arquivo faz
// o primeiro teste falhar até ganhar formas em help-forms.js: é proposital (a ajuda não pode ficar defasada).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { translate } from '../assets/js/script/translate/translate.js';
import { parse } from '../assets/js/script/parser.js';
import { tokenize } from '../assets/js/script/lexer.js';
import { HELP_FORMS, HELP_PRELUDE, HELP_OMITTED, CATEGORIES } from '../assets/js/script/runtime/help-forms.js';
import { readFileSync } from 'node:fs';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { runModel } from '../assets/js/fastsim/runner.js';

// simulate/validate: o .evlm das formas ('modelo.evlm') é um exemplo do repositório, e o pedido roda como na página (evlm/run.js)
const MODEL_FILES = { 'modelo.evlm': readFileSync(new URL('../docs/evlm/examples/buck_interleaved.evlm', import.meta.url), 'utf8') };
const loader = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const { lookup, functionNames } = runtime;
const rt = Object.freeze({ ...runtime, ...support });
const rtNames = Object.keys(rt);

async function runScript(source) {
  const tr = translate(source, { mode: 'debug', name: 'help', validate: true, validateOptions: { allowedRt: rtNames }, knownVariables: [] });
  if (!tr.ok) return { error: `tradução: ${tr.errors.map((e) => e.message).join('; ')}` };
  const mod = await import(`data:text/javascript;base64,${Buffer.from(tr.code).toString('base64')}`);
  const env = Object.create(null);
  const session = { format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) };
  const hooks = () => { runtime.setOutputSink(() => {}); runtime.setSession(session); runtime.setFileSession({ files: MODEL_FILES, folder: 'help' }); };
  const evlm = async ({ op, text, values, lang }) => {
    // no Node o simulador roda no mesmo runtime e troca os ganchos do script; a página o roda em outro Worker
    try { return op === 'validate' ? validateEvlm(text, { values, lang }) : await runEvlm(text, { values, lang, run: (m, p) => runModel(m, p, { loader }) }); }
    finally { hooks(); }
  };
  const io = { env, decls: Object.create(null), format: 'short', lang: 'pt-BR', write() {}, display() {}, publish() {}, setFormat() {}, clc() {}, clearVars() {}, evlm };
  runtime.resetFigures(); // cada Run do editor recomeça sem figuras
  hooks();
  try {
    const gen = mod.main(rt, env, io);
    // o condutor espera a promessa de rt.callAsync e retoma o gerador com o valor (ou com o erro)
    for (let r = gen.next(); !r.done;) {
      if (r.value && typeof r.value.then === 'function') {
        let v, failed = false;
        try { v = await r.value; } catch (e) { v = e; failed = true; }
        r = failed ? gen.throw(v) : gen.next(v);
      } else r = gen.next();
    }
  } catch (e) {
    return { error: e.message };
  } finally {
    runtime.setSession(null);
    runtime.setOutputSink(null);
    runtime.resetFileSession();
  }
  return { env };
}

const allForms = () => Object.entries(HELP_FORMS).flatMap(([name, e]) => e.forms.map((f) => ({ name, ...f })));

test('toda função registrada tem ao menos uma forma (ou está na lista de omissões justificada)', () => {
  const missing = functionNames().filter((n) => !(HELP_FORMS[n]?.forms?.length) && !(n in HELP_OMITTED));
  assert.deepEqual(missing, [], `funções sem formas em help-forms.js: ${missing.join(', ')}`);
  for (const [n, why] of Object.entries(HELP_OMITTED)) {
    assert.ok(lookup(n), `omissão de função inexistente: ${n}`);
    assert.ok(typeof why === 'string' && why.length > 10, `omissão sem justificativa: ${n}`);
    assert.ok(!HELP_FORMS[n], `${n} está omitida e também tem formas`);
  }
});

test('toda entrada de HELP_FORMS é uma função registrada, com categoria válida e formas bem formadas', () => {
  for (const [name, e] of Object.entries(HELP_FORMS)) {
    assert.ok(lookup(name), `função inexistente: ${name}`);
    assert.ok(CATEGORIES.includes(e.cat), `categoria inválida em ${name}: ${e.cat}`);
    assert.ok(e.forms.length > 0);
    for (const f of e.forms) {
      assert.ok(typeof f.call === 'string' && f.call.trim(), `${name}: call vazio`);
      assert.ok(typeof f.text === 'string' && f.text.trim().length > 5, `${name}: texto vazio em ${f.call}`);
    }
    for (const r of e.related || []) assert.ok(HELP_FORMS[r] && r !== name, `${name}: relacionada inválida ${r}`);
  }
  for (const c of CATEGORIES) assert.ok(Object.values(HELP_FORMS).some((e) => e.cat === c), `categoria vazia: ${c}`);
});

test('nomes alternativos (aliases) aparecem como formas da função principal', () => {
  for (const n of functionNames()) {
    for (const al of lookup(n).aliases || []) {
      assert.ok(HELP_FORMS[n]?.forms.some((f) => new RegExp(`\\b${al}\\b`).test(f.call)), `alias ${al} de ${n} sem forma`);
    }
  }
});

test('nenhuma forma cita função inexistente', () => {
  const vars = new Set([...HELP_PRELUDE.matchAll(/\b([A-Za-z_]\w*)\s*=(?!=)/g)].map((m) => m[1]));
  for (const f of allForms()) {
    const { tokens } = tokenize(f.call);
    for (const m of f.call.matchAll(/@\(([^)]*)\)/g)) for (const v of m[1].split(',')) vars.add(v.trim());
    for (const m of f.call.matchAll(/\b([A-Za-z_]\w*)\s*=(?!=)/g)) vars.add(m[1]);
    for (const m of f.call.matchAll(/\[([^\]=]*)\]\s*=(?!=)/g)) for (const v of m[1].split(',')) vars.add(v.trim());
    for (let i = 0; i < tokens.length - 1; i++) {
      const t = tokens[i];
      if (t.type !== 'ident') continue;
      const next = tokens[i + 1];
      const isCall = next.type === 'op' && next.value === '(';
      const afterAt = f.call[t.start - 1] === '@';
      if (isCall || afterAt) assert.ok(lookup(t.value) || vars.has(f.call.slice(t.start, t.end)), `${f.name}: '${f.call}' cita função inexistente '${f.call.slice(t.start, t.end)}'`);
    }
  }
});

test('toda forma é analisada sem erro pelo parser do EEVL Scripts', () => {
  for (const f of allForms()) {
    const r = parse(f.call);
    assert.deepEqual(r.errors, [], `${f.name}: ${f.call}: ${JSON.stringify(r.errors)}`);
  }
  assert.deepEqual(parse(HELP_PRELUDE).errors, []);
});

test('toda forma executa no runtime com as variáveis de HELP_PRELUDE (só `throws` termina em erro)', async () => {
  const base = await runScript(HELP_PRELUDE);
  assert.ok(!base.error, base.error);
  for (const f of allForms()) {
    const r = await runScript(`${HELP_PRELUDE}\n${f.call}`);
    if (f.throws) assert.ok(r.error, `${f.name}: ${f.call} deveria dar erro`);
    else assert.ok(!r.error, `${f.name}: ${f.call} => ${r.error}`);
  }
});
