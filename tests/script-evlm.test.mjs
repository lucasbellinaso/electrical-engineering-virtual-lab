// simulate e validate do EEVL Scripts (runtime/fn-evlm.js, translate/async.js, rt.callAsync): o mesmo núcleo da AI Connection e do
// terminal (assets/js/evlm/run.js), com resultado em estruturas e todas as amostras gravadas. Os scripts rodam nos dois modos, com o
// pedido atendido como a página atende (aqui pelo runModel do Node; na página pelo Worker do Fast Sim, exec/evlm-host.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translate, scanFileNames } from '../assets/js/script/translate/translate.js';
import { validateGenerated } from '../assets/js/script/translate/validate.js';
import { EMITTED_RT_FAST } from '../assets/js/script/translate/codegen-fast.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { evlmSimulate, evlmValidate } from '../assets/js/evlm/tools.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { localizeError } from '../assets/js/script/messages/index.js';
import { simulateResult as simulateResultFn } from '../assets/js/script/runtime/fn-evlm.js';
import { formatRuntimeMessage } from '../assets/js/script/runtime/errors.js';

const rt = { ...runtime, ...support };
const loader = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const run = (m, p) => runModel(m, p, { loader });
const BUCK = readFileSync(new URL('../docs/evlm/examples/buck_interleaved.evlm', import.meta.url), 'utf8');
// RC de primeira ordem (10 V, C = 1 µF): no fim (1 ms) vo = 10·(1 − e^(−1/R·1000)); 6,3212 V com R = 1 kΩ. Rápido o bastante para
// os otimizadores chamarem dezenas de vezes.
const RC = `evlm 1
model rc
  parameters
    R = param(500, unit='ohm', min=1)
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=10)
    R1 = resistor(p=a, n=vo, R=R)
    C1 = capacitor(p=vo, n=gnd, C=1e-6)
    VM = voltmeter(p=vo, n=gnd, v=vm)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
end
`;
// RC com a fonte V e o resistor R como parâmetros: vo(0,5 ms) = 3,9347 V e vo(1 ms) = 6,3212 V com V = 10 e R = 1 kΩ (dois parâmetros
// independentes para fminsearch).
const RC2 = RC.replace("R = param(500, unit='ohm', min=1)", "R = param(500, unit='ohm', min=1)\n    V = param(8, unit='V')").replace('V=10', 'V=V');
// Um bloco script que acumula a entrada num persistent: se o estado passasse de uma execução para a outra, a saída cresceria.
const ACC = `evlm 1
model acc
  parameters
    k = param(1)
  end
  netlist
    REF = constant(y=u, value=k)
    S = script(fn=acum, inputs=[u], outputs=[y], Ts=1e-4)
    P = probe(u=y, name='y')
  end
  simulation = transient(tStop=1e-3, dt=1e-5)

  \`\`\`evls functions
  function y = acum(u)
    persistent s
    if isempty(s)
      s = 0;
    end
    s = s + u;
    y = s;
  end
  \`\`\`
end
`;
const FILES = { 'buck.evlm': BUCK, 'rc.evlm': RC, 'rc2.evlm': RC2, 'acc.evlm': ACC, 'quebrado.evlm': 'model x\n  netlist\n    R1 = resistor(p=a, n=gnd, R=1\n  end\nend\n' };

async function script(src, mode, { calls = [], externalFiles = null } = {}) {
  const r = translate(src, { mode, validate: true, ...(externalFiles ? { externalFiles } : {}) });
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
  // um handle para simulate: recusado na tradução no rápido e na chamada na depuração (o handle chama o registro, que não espera)
  assert.deepEqual((await script("h = @simulate;", 'fast')).compile, ['asyncHandle']);
  assert.equal((await script("h = @simulate;\nr = h('buck.evlm');", 'debug')).err, 'asyncOnly@2');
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
  for (const code of ['asyncHandle']) for (const lang of ['en', 'es']) assert.ok(!/Erro/.test(localizeError(code, params, lang)), code);
});


// Função objetivo que simula o RC (rc.evlm): vo no fim de 1 ms vale 6,3212 V com R = 1 kΩ.
const OPT_FNS = "\nfunction v = vfinal(R)\n  r = simulate('rc.evlm', 'R', R);\n  v = r.signals.VM(end);\nend\nfunction c = custo(R)\n  c = (vfinal(R) - 6.3212)^2;\nend";

test('fminsearch, fminbnd e fzero esperam uma função objetivo que simula, nos dois modos e com o mesmo resultado', async () => {
  const cases = [
    ['R = fminbnd(@(R) custo(R), 200, 5000);', ['R']],
    ['f = @(R) custo(R);\ng = f;\nR = fminbnd(g, 200, 5000);', ['R']], // numa variável, copiada para outra
    ['R = fzero(@(R) vfinal(R) - 6.3212, [200 5000]);', ['R']],
    ['[R, c, flag] = fminsearch(@custo, 500);', ['R', 'c', 'flag']], // handle de uma função que espera
    ['f = @(R) custo(R);\nc = f(1000);', ['c']], // a variável chamada direto
    ['R = ajusta(6.3212);\nfunction R = ajusta(alvo)\n  R = fzero(@(R) vfinal(R) - alvo, 800);\nend', ['R']], // dentro de uma função, com captura
  ];
  for (const [src, names] of cases) {
    const dc = [], fc = [];
    const d = await script(src + OPT_FNS, 'debug', { calls: dc });
    const f = await script(src + OPT_FNS, 'fast', { calls: fc });
    assert.ok(!d.compile, src);
    assert.ok(!f.compile, src);
    assert.equal(d.err, null, src);
    assert.equal(f.err, null, src);
    for (const n of names) assert.deepEqual(f.env[n], d.env[n], `${src}: ${n}`);
    // os mesmos pontos, na mesma ordem: o caminho que espera não muda o algoritmo
    assert.deepEqual(fc.map((c) => c.values.R), dc.map((c) => c.values.R), src);
    if (names.includes('R')) assert.ok(Math.abs(d.env.R - 1000) < 1, `${src}: R = ${d.env.R}`);
  }
  // o mesmo resultado de fminbnd com uma função síncrona que devolve os mesmos valores (as simulações de cima, em tabela)
  const dc = [];
  const d = await script('R = fminbnd(@(R) custo(R), 200, 5000);' + OPT_FNS, 'debug', { calls: dc });
  const table = new Map();
  for (const c of dc) table.set(c.values.R, null);
  for (const R of table.keys()) table.set(R, (await runEvlm(RC, { values: { R }, run })).signals.VM.at(-1));
  const { fminbnd } = await import('../assets/js/core/solvers.js');
  assert.equal(fminbnd((R) => (table.get(R) - 6.3212) ** 2, 200, 5000).x, d.env.R);
});

test('uma função que simula, chamada por quem não espera: erro asyncInSyncCall, sem começar a simulação', async () => {
  const ode = '[t, y] = ode45(@(t, y) -custo(y), [0 1e-3], 1000);' + OPT_FNS;
  const dc = [], fc = [];
  assert.equal((await script(ode, 'debug', { calls: dc })).err, 'asyncInSyncCall@3'); // na linha do simulate
  assert.equal((await script(ode, 'fast', { calls: fc })).err, 'asyncInSyncCall@1'); // na linha do ode45
  assert.equal(dc.length, 0, 'depuração: nenhum pedido de simulação antes do erro');
  assert.equal(fc.length, 0, 'rápido: nenhum pedido de simulação antes do erro');
  // no rápido, uma função guardada num campo de estrutura não é acompanhada pela tradução: o fminbnd chama sem esperar e para
  // antes de qualquer simulação; na depuração funciona
  const field = 's.f = @(R) custo(R);\nR = otimiza(s);\nfunction R = otimiza(s)\n  R = fminbnd(s.f, 200, 5000);\nend' + OPT_FNS;
  const d = await script(field, 'debug');
  assert.equal(d.err, null);
  assert.ok(Math.abs(d.env.R - 1000) < 1);
  const fc2 = [];
  assert.equal((await script(field, 'fast', { calls: fc2 })).err, 'asyncInSyncCall@4');
  assert.equal(fc2.length, 0);
});

test('o código das funções que esperam passa no validador: anônimas, handles e chamadas com await só onde a análise marca', () => {
  const src = 'f = @(R) custo(R);\nc = f(1000);\nR = fminbnd(f, 200, 5000);\nx = fzero(@(x) x^2 - 2, 1);\ng = @(x) x + 1;\nh = @custo;' + OPT_FNS;
  const fast = translate(src, { mode: 'fast', validate: true });
  assert.ok(fast.ok, JSON.stringify(fast.errors));
  assert.match(fast.code, /rt\.makeAnonAsync\("@\(R\) custo\(R\)", 1, async function \(/);
  assert.match(fast.code, /\(await rt\.indexOrCallAwait\(/);
  assert.match(fast.code, /\(await rt\.callStepsAsync\("fminbnd"/);
  assert.match(fast.code, /rt\.userHandleAsync\(rt, "custo"/);
  assert.match(fast.code, /rt\.callFunction\("fzero"/); // a função que não espera continua síncrona
  assert.match(fast.code, /rt\.makeAnonSync\("@\(x\) x \+ 1"/);
  const debug = translate(src, { mode: 'debug', validate: true });
  assert.ok(debug.ok, JSON.stringify(debug.errors));
  assert.match(debug.code, /\(yield\* rt\.callSteps\("fminbnd"/);
  assert.match(debug.code, /\(yield\* rt\.callSteps\("fzero"/);
  // async e await fora desses lugares continuam recusados
  const ok = (code) => validateGenerated(code, { mode: 'fast', allowedRt: EMITTED_RT_FAST }).ok;
  const head = 'export async function main(rt, env, io) { let v_x; ';
  assert.ok(ok(`${head}v_x = rt.makeAnonAsync("t", 1, async function (args, nargout, io) { return [1]; }, io); }`));
  assert.ok(!ok(`${head}v_x = rt.makeAnonSync("t", 1, async function (args, nargout, io) { return [1]; }, io); }`));
  assert.ok(!ok(`${head}v_x = rt.one(rt.horzcat(1, async function (args, nargout, io) { return [1]; }), "t"); }`));
  assert.ok(ok(`${head}v_x = (await rt.callStepsAsync("fzero", [1], 1, io)); }`));
  assert.ok(!ok(`${head}v_x = (await rt.subsref(1, [1])); }`));
});

test('simulate dentro de parfor (direto ou numa função) passa pela tradução: a iteração simula no próprio Worker', async () => {
  // a execução e a igualdade com o for: tests/script-parfor-simulate.test.mjs
  for (const src of ['y = zeros(1, 2);\nparfor i = 1:2\n  y(i) = vfinal(500*i);\nend' + OPT_FNS,
    "y = zeros(1, 2);\nparfor i = 1:2\n  r = simulate('rc.evlm', 'R', 500*i);\n  y(i) = numel(r.t);\nend"]) {
    for (const mode of ['debug', 'fast']) {
      const r = translate(src, { mode, validate: true });
      assert.ok(r.ok, `${mode}: ${src} ${r.errors?.[0]?.message}`);
      assert.match(r.code, /\\"waits\\":true/, 'o plano marca a região que simula');
    }
  }
});

test('as funções que esperam a função objetivo são exatamente as entradas do registro com steps', async () => {
  const { STEPPED_FUNCTIONS } = await import('../assets/js/script/translate/async.js');
  const { lookup, names } = await import('../assets/js/script/runtime/registry.js');
  const withSteps = names().filter((n) => typeof lookup(n).steps === 'function').sort();
  assert.deepEqual(withSteps, [...STEPPED_FUNCTIONS].sort());
});

// ---- nomes de sinais e bases de tempo (revisão da #540) ------------------------------------------------------------------------
const f64 = (...x) => Float64Array.from(x);
const rawOf = (signals, times = {}, t = f64(0, 1, 2)) => ({
  ok: true, canSimulate: true, problems: [], checks: [], passed: null, t, signals, times, parameters: {}, output: [], stats: {},
});
const field = (s, k) => (s.elems[0].has(k) ? s.elems[0].get(k) : undefined);
/** Confere r.signals, r.time e r.info.signalNames contra o resultado bruto: cada campo aponta para o seu sinal e a sua base de tempo. */
function checkCorrespondence(r, raw) {
  const signals = field(r, 'signals'), time = field(r, 'time'), info = field(r, 'info'), t = field(r, 't');
  const renamed = field(info, 'signalNames');
  assert.equal(signals.fields.length, Object.keys(raw.signals).length);
  for (const f of signals.fields) {
    const original = renamed && renamed.elems[0].has(f) ? renamed.elems[0].get(f) : f;
    assert.ok(original in raw.signals, `${f}: ${original}`);
    const v = signals.elems[0].get(f), want = raw.signals[original];
    const channels = Array.isArray(want) ? want : [want];
    assert.equal(v.cols, channels.length, f);
    assert.deepEqual(Array.from(v.re), channels.flatMap((c) => Array.from(c)), f);
    if (raw.times[original]) {
      const tf = time.elems[0].get(f);
      assert.ok(tf, `${f}: base de tempo com o mesmo nome do sinal`);
      assert.deepEqual(Array.from(tf.re), Array.from(raw.times[original]), f);
      assert.equal(tf.rows, v.rows, `${f}: uma linha de tempo por amostra`);
    } else {
      assert.ok(!time.fields.includes(f), `${f}: sem base própria, usa r.t`);
      assert.equal(v.rows, t.rows, `${f}: as linhas de r.t`);
    }
  }
  assert.ok(time.fields.every((f) => signals.fields.includes(f)), 'todo campo de r.time é de um sinal');
}

test('simulate: cada base de tempo fica no campo do seu sinal, e nomes já válidos ficam como estão', () => {
  const sim = (raw) => { const r = simulateResultFn(raw, 'm.evlm'); checkCorrespondence(r, raw); return r; };
  // o caso da revisão: vo_ é nome válido e fica; o tempo de vo_ é r.time.vo_
  let raw = rawOf({ vo: f64(1, 2, 3), vo_: f64(3, 4) }, { vo_: f64(0, 1.5) });
  let r = sim(raw);
  assert.deepEqual(field(r, 'signals').fields, ['vo', 'vo_']);
  assert.deepEqual(field(r, 'time').fields, ['vo_']);
  assert.equal(field(field(r, 'info'), 'signalNames'), undefined);
  // colisão depois da normalização: o nome válido fica, o normalizado ganha sufixo, e o tempo acompanha o sinal certo
  raw = rawOf({ 'v.o': f64(1, 2), v_o: f64(3, 4, 5) }, { 'v.o': f64(0, 2) }); // a de tempo próprio vem antes
  r = sim(raw);
  assert.deepEqual(field(r, 'signals').fields, ['v_o_2', 'v_o']);
  assert.deepEqual(field(r, 'time').fields, ['v_o_2']);
  assert.deepEqual(field(field(r, 'info'), 'signalNames').elems[0].get('v_o_2'), 'v.o');
  // bases diferentes, tempo global e tempo próprio juntos, e um sinal vetorial com base própria
  raw = rawOf({ a: f64(1, 2, 3), 'X1.y': f64(9, 8), 'b-c': f64(7), abc: [f64(1, 2, 3, 4), f64(5, 6, 7, 8), f64(9, 10, 11, 12)] },
    { 'X1.y': f64(0, 1.5), 'b-c': f64(2), abc: f64(0, 0.5, 1, 1.5) });
  r = sim(raw);
  assert.deepEqual(field(r, 'signals').fields, ['a', 'X1_y', 'b_c', 'abc']); // na ordem do simulador
  const abc = field(field(r, 'signals'), 'abc');
  assert.deepEqual([abc.rows, abc.cols], [4, 3]);
  assert.equal(field(field(r, 'time'), 'abc').rows, 4);
  assert.equal(field(field(r, 'time'), 'b_c').rows, 1);
  // nomes que não começam por letra e muito longos, e o resultado bruto de um modelo real
  raw = rawOf({ '1x': f64(1, 2, 3), x1x: f64(4, 5, 6), [`s${'q'.repeat(70)}`]: f64(1, 1, 1) });
  r = sim(raw);
  assert.ok(field(r, 'signals').fields.every((f) => f.length <= 63));
  assert.equal(new Set(field(r, 'signals').fields).size, 3);
});

test('simulate num modelo real com sinais discretos e contínuos: linhas de cada sinal iguais às da sua base de tempo', async () => {
  const text = `evlm 1
model mix
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=10)
    R1 = resistor(p=a, n=vo, R=1000)
    C1 = capacitor(p=vo, n=gnd, C=1e-6)
    VM = voltmeter(p=vo, n=gnd, v=vm)
    S = script(fn=dobro, inputs=[vm], outputs=[d], Ts=2e-4)
    P = probe(u=d, name='d')
  end
  simulation = transient(tStop=1e-3, dt=1e-5)

  \`\`\`evls functions
  function y = dobro(x)
    y = 2*x;
  end
  \`\`\`
end
`;
  const raw = await runEvlm(text, { run });
  assert.ok(raw.ok, JSON.stringify(raw.problems));
  assert.ok(Object.keys(raw.times).length >= 1, 'há um sinal com base própria');
  assert.ok(Object.keys(raw.signals).some((k) => !raw.times[k]), 'e um no tempo global');
  checkCorrespondence(simulateResultFn(raw, 'mix.evlm'), raw);
});
// ---- otimização: revisão da #541 ------------------------------------------------------------------------------------------------
const CUSTO = "\nfunction J = custo(R)\n  r = simulate('rc.evlm', 'R', R);\n  J = (r.signals.VM(end) - 6.3212)^2;\nend";
const ERRO = "\nfunction e = erro(R)\n  r = simulate('rc.evlm', 'R', R);\n  e = r.signals.VM(end) - 6.3212;\nend";

/** Roda nos dois modos, confere que não houve erro, que o rápido deu as mesmas variáveis e pediu os mesmos pontos que a depuração. */
async function sameInBoth(src, names, opts = {}) {
  const dc = [], fc = [];
  const d = await script(src, 'debug', { ...opts, calls: dc });
  const f = await script(src, 'fast', { ...opts, calls: fc });
  assert.ok(!d.compile, `${src}: ${d.compile}`);
  assert.ok(!f.compile, `${src}: ${f.compile}`);
  assert.equal(d.err, null, `depuração: ${src}`);
  assert.equal(f.err, null, `rápido: ${src}`);
  for (const n of names) assert.deepEqual(f.env[n], d.env[n], `${src}: ${n}`);
  assert.deepEqual(fc.map((c) => c.values), dc.map((c) => c.values), `${src}: os mesmos pontos`);
  assert.ok(dc.length > 0, src);
  return { d, f, calls: dc };
}

test('Fast Run: a função objetivo pode chegar ao otimizador como argumento, por funções intermediárias, nas três rotinas', async () => {
  const otimiza = "\nfunction R = otimiza(f)\n  R = fminbnd(f, 200, 5000);\nend";
  const raiz = "\nfunction R = raiz(g, x0)\n  R = fzero(g, x0);\nend";
  const busca = "\nfunction R = busca(h)\n  R = fminsearch(h, 500);\nend";
  const cadeia = "\nfunction R = externa(f)\n  R = meio(f);\nend\nfunction R = meio(f)\n  g = f;\n  R = otimiza(g);\nend";
  const embrulha = "\nfunction R = embrulha(f)\n  R = fminbnd(@(x) f(x) + 0, 200, 5000);\nend";
  const cases = [
    'R = otimiza(@custo);' + otimiza + CUSTO, // o caso da revisão: função nomeada
    'R = otimiza(@(R) custo(R));' + otimiza + CUSTO, // anônima
    'h = @custo;\nR = otimiza(h);' + otimiza + CUSTO, // handle numa variável
    'R = raiz(@erro, [200 5000]);' + raiz + ERRO, // fzero
    'R = raiz(@(x) erro(x), 800);' + raiz + ERRO,
    'R = busca(@custo);' + busca + CUSTO, // fminsearch
    'R = externa(@custo);' + cadeia + otimiza + CUSTO, // duas funções intermediárias, com cópia da variável
    'R = embrulha(@custo);' + embrulha + CUSTO, // o parâmetro capturado por uma anônima
  ];
  for (const src of cases) {
    const { d } = await sameInBoth(src, ['R']);
    assert.ok(Math.abs(d.env.R - 1000) < 1, `${src}: R = ${d.env.R}`);
  }
  // a versão síncrona continua sendo a chamada com uma função comum, e só ela existe quando nada espera
  const src = 'a = otimiza(@(x) (x - 3)^2);\nb = otimiza(@custo);' + otimiza.replace('200, 5000', '0, 5000') + CUSTO;
  const t = translate(src, { mode: 'fast', validate: true });
  assert.ok(t.ok, JSON.stringify(t.errors));
  assert.match(t.code, /v_a = rt\.one\(uf_otimiza\(/);
  assert.match(t.code, /v_b = rt\.one\(\(await ufw_otimiza\(/);
  assert.match(t.code, /\nfunction uf_otimiza\(/);
  assert.match(t.code, /\nasync function ufw_otimiza\([^]*rt\.callStepsAsync\("fminbnd"/);
  const plain = translate('a = otimiza(@(x) (x - 3)^2);' + otimiza, { mode: 'fast', validate: true });
  assert.ok(plain.ok && !/ufw_|async|await/.test(plain.code), 'sem nada que espere, o código não muda');
});

test('fminsearch com dois parâmetros, simulate com estrutura e a função objetivo num arquivo da pasta', async () => {
  const fit = "function J = ajuste(x)\n  p.V = x(1);\n  p.R = x(2);\n  r = simulate('rc2.evlm', p);\n  J = (r.signals.VM(6) - 3.9347)^2 + (r.signals.VM(end) - 6.3212)^2;\nend\n";
  const src = "[x, J, flag] = fminsearch(@ajuste, [8 700], 'TolX', 1e-6, 'TolFun', 1e-10, 'MaxFunEvals', 400);";
  const { d } = await sameInBoth(src, ['x', 'J', 'flag'], { externalFiles: { 'lib/ajuste.m': fit } });
  const x = Array.from(d.env.x.re);
  assert.ok(Math.abs(x[0] - 10) < 0.01 && Math.abs(x[1] - 1000) < 2, `x = ${x}`);
  // a mesma função num arquivo, passada por uma função intermediária local
  await sameInBoth("x = busca2(@ajuste);\nfunction x = busca2(f)\n  x = fminsearch(f, [8 700]);\nend", ['x'], { externalFiles: { 'lib/ajuste.m': fit } });
});

test('cada avaliação começa do estado inicial do modelo, e o valor no ótimo é o mesmo de uma simulação avulsa', async () => {
  // y(fim) = 11·k com o persistent zerado; com estado passando de uma execução para a outra, cresceria a cada chamada
  const fn = "\nfunction J = custoP(k)\n  r = simulate('acc.evlm', 'k', k);\n  J = (r.signals.y(end) - 55)^2;\nend";
  const { d } = await sameInBoth('[k, J] = fminbnd(@custoP, 1, 10);\nJ2 = custoP(k);\nJ3 = custoP(k);' + fn, ['k', 'J', 'J2', 'J3']);
  assert.ok(Math.abs(d.env.k - 5) < 1e-3, `k = ${d.env.k}`);
  assert.equal(d.env.J2, d.env.J);
  assert.equal(d.env.J3, d.env.J);
});

test('um erro de simulação no meio da otimização para o script na linha do simulate, nos dois modos', async () => {
  // o primeiro ponto de fminbnd em [-5, 5] é negativo: R < 1 viola o min do parâmetro
  const src = 'R = fminbnd(@custo, -5, 5);' + CUSTO;
  const dc = [], fc = [];
  assert.equal((await script(src, 'debug', { calls: dc })).err, 'evlmInvalid@3');
  assert.equal((await script(src, 'fast', { calls: fc })).err, 'evlmInvalid@3');
  assert.equal(dc.length, 1);
  assert.equal(fc.length, 1);
  const viaParam = 'R = otimiza(@custo);\nfunction R = otimiza(f)\n  R = fminbnd(f, -5, 5);\nend' + CUSTO;
  assert.equal((await script(viaParam, 'debug')).err, 'evlmInvalid@6');
  assert.equal((await script(viaParam, 'fast')).err, 'evlmInvalid@6');
});

test('os otimizadores com funções comuns dão os mesmos resultados de antes, nos dois modos', async () => {
  const { fzero: coreFzero, fminbnd: coreFminbnd } = await import('../assets/js/core/solvers.js');
  const { nelderMead } = await import('../assets/js/script/runtime/fn-handles.js');
  const src = '[a, fa, ea] = fzero(@(x) cos(x) - x, 0.5);\n[b, fb, eb] = fminbnd(@(x) (x - 2)^2 + sin(5*x), 0, 5);\n'
    + '[c, fc, ec] = fminsearch(@(x) 100*(x(2) - x(1)^2)^2 + (1 - x(1))^2, [-1.2 1]);';
  const d = await script(src, 'debug');
  const f = await script(src, 'fast');
  assert.equal(d.err, null);
  for (const n of ['a', 'fa', 'ea', 'b', 'fb', 'eb', 'c', 'fc', 'ec']) assert.deepEqual(f.env[n], d.env[n], n);
  const z = coreFzero((x) => Math.cos(x) - x, 0.5), m = coreFminbnd((x) => (x - 2) ** 2 + Math.sin(5 * x), 0, 5);
  assert.equal(d.env.a, z.x);
  assert.equal(d.env.fa, z.fval);
  assert.equal(d.env.b, m.x);
  const nm = nelderMead((x) => 100 * (x[1] - x[0] ** 2) ** 2 + (1 - x[0]) ** 2, [-1.2, 1]);
  assert.deepEqual(Array.from(d.env.c.re), nm.x);
  assert.equal(d.env.fc, nm.fval);
});

test('Stop durante uma otimização encerra o Worker de simulação e descarta a resposta atrasada; a execução seguinte simula de novo', async () => {
  const { createSession } = await import('../assets/js/script/exec/host.js');
  const all = [];
  class FakeWorker {
    constructor(url) { this.url = String(url); this.sent = []; this.terminated = false; all.push(this); }
    postMessage(m) { this.sent.push(m); }
    terminate() { this.terminated = true; }
    say(m) { if (this.onmessage) this.onmessage({ data: m }); }
  }
  const until = async (cond) => { for (let k = 0; k < 400 && !cond(); k++) await new Promise((r) => setTimeout(r, 5)); assert.ok(cond()); };
  const sims = () => all.filter((w) => w.url.includes('sim-worker'));
  const scripts = () => all.filter((w) => !w.url.includes('sim-worker'));
  const s = createSession({ workerUrl: 'http://x/runtime-worker.js', onMessage: () => {}, createWorker: (url) => new FakeWorker(url) });
  const src = 'R = fminbnd(@custo, 200, 5000);' + CUSTO;
  s.run(src, { files: { 'rc.evlm': RC }, folder: 'proj' });
  const w1 = scripts()[0];
  w1.say({ type: 'ready' });
  // o otimizador pede a primeira avaliação; a página compila e manda ao Worker de simulação
  w1.say({ type: 'evlm', id: 1, op: 'simulate', text: RC, values: { R: 2000 }, lang: 'en' });
  await until(() => sims().length === 1 && sims()[0].sent.length === 1);
  const sim1 = sims()[0];
  assert.equal(sim1.sent[0].type, 'run');
  s.stop(); // Stop no meio da simulação
  assert.ok(w1.terminated, 'Worker do script encerrado');
  assert.ok(sim1.terminated, 'Worker de simulação encerrado');
  const answer = { type: 'result', t: Float64Array.of(0, 1e-3), signals: { VM: Float64Array.of(0, 6) }, times: {}, output: [], stats: {} };
  sim1.say(answer); // resposta atrasada do Worker encerrado
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(!w1.sent.some((m) => m.type === 'evlm-result'), 'a resposta atrasada não chega a ninguém');
  // nova execução: novo Worker do script, novo Worker de simulação, resposta entregue
  const w2 = scripts().at(-1);
  assert.notEqual(w2, w1);
  w2.say({ type: 'ready' });
  s.run(src, { files: { 'rc.evlm': RC }, folder: 'proj' });
  w2.say({ type: 'evlm', id: 1, op: 'simulate', text: RC, values: { R: 2000 }, lang: 'en' });
  await until(() => sims().length === 2 && sims()[1].sent.length === 1);
  const sim2 = sims()[1];
  assert.notEqual(sim2, sim1);
  sim2.say(answer);
  await until(() => w2.sent.some((m) => m.type === 'evlm-result'));
  const reply = w2.sent.find((m) => m.type === 'evlm-result');
  assert.equal(reply.id, 1);
  assert.ok(reply.result && reply.result.ok, JSON.stringify(reply.error));
  s.dispose();
  assert.ok(sim2.terminated);
});

test('uma função que já espera (chama validate ou simulate) e também recebe a função objetivo por argumento, nas três rotinas', async () => {
  const cases = [
    "R = otimiza(@custo);\nfunction R = otimiza(f)\n  ok = validate('rc.evlm');\n  R = fminbnd(f, 200, 5000);\nend" + CUSTO, // o caso da revisão
    "R = otimiza(@(x) custo(x));\nfunction R = otimiza(f)\n  r0 = simulate('rc.evlm', 'R', 500);\n  R = fminsearch(f, 500) + 0*r0.signals.VM(1);\nend" + CUSTO,
    "R = raiz(@erro);\nfunction R = raiz(g)\n  ok = validate('rc.evlm', 'R', 800);\n  h = g;\n  R = fzero(h, [200 5000]);\nend" + ERRO,
    // o parâmetro passado adiante a uma função comum que otimiza: a chamada usa a versão ufw_ dela
    "R = otimiza(@custo);\nfunction R = otimiza(f)\n  ok = validate('rc.evlm');\n  R = passo(f);\nend\nfunction R = passo(f)\n  R = fminbnd(f, 200, 5000);\nend" + CUSTO,
  ];
  for (const src of cases) {
    const { d } = await sameInBoth(src, ['R']);
    assert.ok(Math.abs(d.env.R - 1000) < 1, `${src}: R = ${d.env.R}`);
  }
  // com uma função comum, a mesma função que já espera continua funcionando (callStepsAsync chama direto)
  const plain = "R = otimiza(@(x) (x - 3)^2);\nfunction R = otimiza(f)\n  ok = validate('rc.evlm');\n  R = fminbnd(f, 0, 5);\nend";
  const { d } = await sameInBoth(plain, ['R']);
  assert.ok(Math.abs(d.env.R - 3) < 1e-3);
  // um índice numa matriz recebida como parâmetro não vira espera: só os parâmetros que podem receber uma função que espera
  const t = translate("y = f(rand(1, 3));\nfunction y = f(x)\n  ok = validate('rc.evlm');\n  y = x(2);\nend", { mode: 'fast', validate: true });
  assert.ok(t.ok, JSON.stringify(t.errors));
  assert.ok(!/indexOrCallAwait|callStepsAsync/.test(t.code), 'x(2) continua síncrono');
});
