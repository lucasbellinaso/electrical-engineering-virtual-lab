// simulate e validate do EEVL Scripts (runtime/fn-evlm.js, translate/async.js, rt.callAsync): o mesmo núcleo da AI Connection e do
// terminal (assets/js/evlm/run.js), com resultado em estruturas e todas as amostras gravadas. Os scripts rodam nos dois modos, com o
// pedido atendido como a página atende (aqui pelo runModel do Node; na página pelo Worker do Fast Sim, exec/evlm-host.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translate, scanFileNames } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { evlmSimulate, evlmValidate } from '../assets/js/evlm/tools.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { localizeError } from '../assets/js/script/messages/index.js';
import { formatRuntimeMessage } from '../assets/js/script/runtime/errors.js';

const rt = { ...runtime, ...support };
const loader = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const run = (m, p) => runModel(m, p, { loader });
const BUCK = readFileSync(new URL('../docs/evlm/examples/buck_interleaved.evlm', import.meta.url), 'utf8');
const FILES = { 'buck.evlm': BUCK, 'quebrado.evlm': 'model x\n  netlist\n    R1 = resistor(p=a, n=gnd, R=1\n  end\nend\n' };

async function script(src, mode, { calls = [] } = {}) {
  const r = translate(src, { mode });
  if (!r.ok) return { compile: r.errors.map((e) => e.code), async: null };
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null);
  let out = '';
  const sink = (t) => { out += t; };
  const session = { format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) };
  const hooks = () => { rt.setOutputSink(sink); rt.setSession(session); rt.setFileSession({ files: FILES, folder: 'proj' }); };
  const evlm = async (req) => {
    calls.push(req);
    // no Node o simulador roda no mesmo runtime e troca os ganchos do script; a página o roda em outro Worker
    try { return req.op === 'validate' ? validateEvlm(req.text, req) : await runEvlm(req.text, { ...req, run }); } finally { hooks(); }
  };
  const io = { env, decls: Object.create(null), format: 'short', lang: 'pt-BR', write: sink, evlm,
    display(n, v) { out += `${rt.formatValue(v, { name: n })}\n`; }, publish() {}, setFormat() {}, clc() {}, clearVars() {} };
  hooks();
  rt.setActiveIo(io);
  let err = null;
  try {
    if (mode === 'fast') await mod.main(rt, env, io);
    else {
      const g = mod.main(rt, env, io);
      for (let s = g.next(); !s.done;) {
        if (s.value && typeof s.value.then === 'function') {
          let v, failed = false;
          try { v = await s.value; } catch (e) { v = e; failed = true; }
          s = failed ? g.throw(v) : g.next(v);
        } else s = g.next();
      }
    }
  } catch (e) { err = `${e.code}@${e.line}`; } finally { rt.setOutputSink(null); rt.setSession(null); rt.resetFileSession(); }
  return { out, err, env, async: r.async };
}

async function both(src) {
  const d = await script(src, 'debug');
  const f = await script(src, 'fast');
  assert.deepEqual(f.compile, d.compile, src);
  if (!d.compile) assert.equal(f.err, d.err, src);
  return { d, f };
}
const lines = (out) => out.trim().split('\n').map((l) => l.trim());
const col = (m) => Array.from(m.re);

test('simulate devolve a estrutura com todas as amostras gravadas, igual ao núcleo e aos checks da AI Connection', async () => {
  const { d, f } = await both("r = simulate('buck.evlm', 'N', 3);");
  assert.equal(d.err, null);
  const raw = await runEvlm(BUCK, { values: { N: 3 }, lang: 'pt-BR', run });
  for (const { env } of [d, f]) {
    const r = env.r;
    assert.deepEqual(r.fields, ['t', 'signals', 'time', 'checks', 'passed', 'params', 'info']);
    const get = (s, k) => s.elems[0].get(k);
    const t = get(r, 't');
    assert.equal(t.rows, raw.t.length);
    assert.equal(t.cols, 1);
    assert.ok(t.rows > 5000, 'todas as amostras, sem o limite de 5000 nem os 200 pontos da AI Connection');
    assert.deepEqual(col(t), Array.from(raw.t));
    const signals = get(r, 'signals');
    assert.deepEqual(signals.fields, Object.keys(raw.signals));
    assert.deepEqual(signals.fields.filter((n) => n.startsWith('AM_')).length, 3, 'N = 3 braços');
    assert.deepEqual(col(get(signals, 'VM')), Array.from(raw.signals.VM));
    assert.equal(get(r, 'passed'), raw.passed);
    const checks = get(r, 'checks');
    assert.equal(checks.cols, raw.checks.length);
    assert.equal(checks.elems[0].get('text'), raw.checks[0].text);
    assert.equal(checks.elems[1].get('passed'), raw.checks[1].passed);
    assert.equal(get(get(r, 'params'), 'N'), 3);
    assert.equal(get(get(r, 'params'), 'Vdc'), 48);
    const info = get(r, 'info');
    assert.equal(get(info, 'file'), 'buck.evlm');
    assert.equal(get(info, 'points'), raw.t.length);
  }
  // a AI Connection reduz o mesmo resultado aos pontos pedidos, com os mesmos checks
  const ai = await evlmSimulate({ text: BUCK, parameters: { N: 3 }, lang: 'pt-BR' }, { run });
  assert.deepEqual(ai.checks.map((c) => c.text), raw.checks.map((c) => c.text));
  assert.deepEqual(ai.points, { recorded: raw.t.length, returned: 200 });
});

test('parâmetros por estrutura e por pares, chamadas dentro de funções do usuário (inclusive em cadeia) e no laço', async () => {
  const { d, f } = await both(`p.N = 2; p.D = 0.5;
r = simulate('buck.evlm', p);
disp(r.params.N); disp(r.params.D);
v = medias([1 2]);
disp(numel(v));
function v = medias(ns)
  v = zeros(1, numel(ns));
  for k = 1:numel(ns)
    v(k) = media(ns(k));
  end
end
function m = media(n)
  r = simulate('buck.evlm', 'N', n);
  m = mean(r.signals.VM);
end`);
  assert.equal(d.err, null);
  assert.deepEqual(lines(d.out), ['2', '0.5000', '2']);
  assert.deepEqual(lines(f.out), lines(d.out));
  assert.equal(f.async, true, 'o modo rápido marca main como assíncrona');
  const v = d.env.v;
  assert.ok(Math.abs(v.re[0] - 12) < 1, `média de vout ~ D*Vdc = 12: ${v.re[0]}`);
});

test('validate: [ok, problemas] com os mesmos erros da AI Connection; sozinho mostra os problemas', async () => {
  const { d, f } = await both(`[ok, p] = validate('buck.evlm', 'N', 0);
disp(ok); disp(numel(p) > 0); disp(p(1).severity);
ok2 = validate('buck.evlm', 'N', 3); disp(ok2)
[ok3, p3] = validate('buck.evlm'); disp(ok3); disp(size(p3, 1));
validate('buck.evlm', 'N', 2.5);`);
  assert.equal(d.err, null);
  const ai = evlmValidate({ text: BUCK, parameters: { N: 0 }, lang: 'pt-BR' });
  const p = d.env.p;
  assert.deepEqual(p.fields, ['where', 'severity', 'code', 'line', 'col', 'message']);
  assert.deepEqual(p.elems.map((m) => m.get('message')), ai.problems.map((x) => x.message));
  assert.ok(p.elems.some((m) => /fora dos limites/.test(m.get('message'))), 'N = 0 fora de min = 1');
  const l = lines(d.out);
  assert.deepEqual(l.slice(0, 3), ['0', '1', 'error']);
  assert.ok(l.includes('1'));
  assert.ok(l.some((x) => /N vale 2.5/.test(x)), 'validate sem saída mostra os problemas');
  assert.deepEqual(lines(f.out).slice(0, 3), l.slice(0, 3));
});

test('erros: argumentos, valor, modelo inválido, arquivo ausente e chamadas que não podem esperar', async () => {
  const cases = [
    ["r = simulate('buck.evlm', 'N');", 'evlmArgs@1'],
    ["r = simulate(3);", 'evlmArgs@1'],
    ["r = simulate('buck.evlm', 'N', 2+1i);", 'evlmBadValue@1'],
    ["x = 1;\nr = simulate('buck.evlm', 'N', 0);", 'evlmInvalid@2'],
    ["r = simulate('quebrado.evlm');", 'evlmInvalid@1'],
    ["r = simulate('nao_existe.evlm');", 'fileNotFound@1'],
  ];
  for (const [src, code] of cases) {
    const { d, f } = await both(src);
    assert.equal(d.err, code, src);
    assert.equal(f.err, code, src);
  }
  // a mensagem de um modelo inválido traz os problemas do compilador, com a linha
  const e = await script("r = simulate('buck.evlm', 'N', 0);", 'debug');
  assert.equal(e.err, 'evlmInvalid@1');
  // fminsearch chama a função sem esperar: erro claro na depuração; no rápido, a anônima que espera nem traduz
  const opt = "k = fminsearch(@(n) custo(n), 2);\nfunction c = custo(n)\n  r = simulate('buck.evlm', 'N', round(n));\n  c = mean(r.signals.VM);\nend";
  assert.equal((await script(opt, 'debug')).err, 'asyncInSyncCall@3');
  assert.deepEqual((await script(opt, 'fast')).compile, ['asyncAnonymous']);
  assert.deepEqual((await script("h = @simulate;", 'fast')).compile, ['asyncHandle']);
  assert.equal((await script("h = @simulate;\nr = h('buck.evlm');", 'debug')).err, 'asyncOnly@2'); // o handle chama o registro, que não espera
  assert.deepEqual((await script("h = @custo;\nfunction c = custo(n)\n  r = simulate('buck.evlm');\n  c = 1;\nend", 'fast')).compile, ['asyncHandle']);
});

test('o código emitido passa no validador nos dois modos e só as funções que esperam ficam assíncronas', () => {
  const src = "r = f(2);\ng(1);\nfunction r = f(n)\n  r = h(n);\nend\nfunction r = h(n)\n  r = simulate('buck.evlm', 'N', n);\nend\nfunction g(x)\n  disp(x);\nend";
  for (const mode of ['debug', 'fast']) {
    const t = translate(src, { mode, validate: true });
    assert.ok(t.ok, JSON.stringify(t.errors));
    if (mode === 'fast') {
      assert.match(t.code, /async function uf_f\(/);
      assert.match(t.code, /async function uf_h\(/);
      assert.match(t.code, /\nfunction uf_g\(/);
      assert.match(t.code, /\(await rt\.callAsync\("simulate"/);
    } else assert.match(t.code, /\(yield rt\.callAsync\("simulate"/);
  }
});

test('o arquivo .evlm entra na lista de leitura, para a página enviá-lo ao script', () => {
  assert.deepEqual(scanFileNames("r = simulate('buck.evlm', 'N', 2);\nok = validate('outro.evlm');").read.sort(), ['buck.evlm', 'outro.evlm']);
  assert.equal(scanFileNames("f = sprintf('m%d.evlm', 1); r = simulate(f);").dynamic, true);
});

test('mensagens de simulate/validate existem nos três idiomas', () => {
  const params = { name: 'simulate', file: 'm.evlm', detail: '3: x', type: 'um valor complexo' };
  for (const code of ['evlmArgs', 'evlmBadValue', 'evlmInvalid', 'evlmFailed', 'asyncOnly', 'asyncInSyncCall']) {
    for (const lang of ['en', 'es']) {
      const m = localizeError(code, params, lang);
      assert.ok(m && m !== formatRuntimeMessage(code, params) && !/Error \(/.test(m), `${code} ${lang}: ${m}`);
    }
  }
  for (const code of ['asyncAnonymous', 'asyncHandle']) for (const lang of ['en', 'es']) assert.ok(!/Erro/.test(localizeError(code, params, lang)), code);
});
