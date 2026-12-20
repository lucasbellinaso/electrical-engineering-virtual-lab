// simulate e validate dentro do parfor (docs/SCRIPT-PARFOR.md, "Simulações .evlm"): a iteração simula no próprio Worker
// (exec/parfor-simulate.js, createIterationEvlm), com os .evlm citados no corpo e os descritores de component() levados pela sessão.
// Aqui cada bloco de iterações roda como num Worker novo: entradas e arquivos passam por structuredClone (o postMessage), e cada bloco
// tem o seu núcleo do .evlm. Referência do for: o mesmo pedido atendido como a página atende (runEvlm com o runModel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { translate } from '../assets/js/script/translate/translate.js';
import { runScript } from './helpers/run-script.mjs';
import { makeLoader } from './helpers/harness.mjs';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { executeParforTask } from '../assets/js/script/exec/parfor-task.js';
import { prepareParfor, mergeParfor, readEvlmPayload, PARFOR_LIMITS } from '../assets/js/script/exec/parfor-data.js';
import { encodeModelInputs, decodeModelInput, parforFiles } from '../assets/js/script/exec/parfor-evlm.js';
import { createIterationEvlm } from '../assets/js/script/exec/parfor-simulate.js';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { localizeError } from '../assets/js/script/messages/index.js';
import { parforMessage } from '../assets/js/script/messages/parfor.js';
import { structEqual } from '../assets/js/script/runtime/struct.js';

const rt = { ...runtime, ...support };
const dir = mkdtempSync(join(tmpdir(), 'parfor-simulate-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const loadCode = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const example = (n) => readFileSync(new URL(`../docs/evlm/examples/${n}`, import.meta.url), 'utf8');

// RC de primeira ordem (10 V, C = 1 µF): vo(1 ms) = 10·(1 − e^(−1/(R·C)·1e-3)).
const RC = `evlm 1
model rc
  parameters
    R = param(500, unit='ohm', min=1)
    V = param(10, unit='V')
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=V)
    R1 = resistor(p=a, n=vo, R=R)
    C1 = capacitor(p=vo, n=gnd, C=1e-6)
    VM = voltmeter(p=vo, n=gnd, v=vm)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
  checks
    c1 = steady(vm, min=5, max=20, after=9e-4)
  end
end
`;
// um bloco script com persistent: se o estado passasse de uma simulação para a seguinte no mesmo Worker, a saída cresceria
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
// uma carga num arquivo de subpasta, para component('cargas/rl.evlm') e para um descritor de arquivo vindo de fora
const RL_FILE = `evlm 1
model rl
  parameters
    R = param(10, unit='ohm', min=0.1)
    L = param(2e-3, unit='H', min=0)
  end
  ports
    p = electrical()
    n = electrical()
  end
  netlist
    R1 = resistor(p=p, n=m, R=R)
    L1 = inductor(p=m, n=n, L=L)
  end
end
`;
// as cargas sem a lista de opções (choices), para aceitar também a carga do arquivo da subpasta
const LIVRE = example('cargas_substituiveis.evlm').replace(/\n\s*choices=\[[^\n]*\],/, '');
const FILES = { 'livre.evlm': LIVRE, 'rc.evlm': RC, 'acc.evlm': ACC, 'cargas.evlm': example('cargas_substituiveis.evlm'), 'cargas/rl.evlm': RL_FILE, 'buck_isr.evlm': example('buck_isr.evlm') };
const files = () => ({ files: { ...FILES }, folder: 'proj', problems: null });

// a página: o pedido sai do Worker do script e é atendido fora dele; no Node o simulador roda no mesmo runtime e troca os ganchos,
// que voltam depois (como o Worker do Fast Sim, que tem o seu runtime)
const pageEvlm = async (req) => {
  const saved = { session: rt.getSession(), warn: rt.getWarningSink(), out: rt.getOutputSink() };
  try { return req.op === 'validate' ? validateEvlm(req.text, req) : await runEvlm(req.text, { ...req, run: (m, p) => runModel(m, p, { loader }) }); }
  finally { rt.setSession(saved.session); rt.setWarningSink(saved.warn); rt.setOutputSink(saved.out); }
};
const requests = [];
// o executor da página: blocos contíguos, um "Worker" novo (núcleo do .evlm novo) por bloco, dados clonados como no postMessage
const parfor = async (text, bounds, inputs, outputs, workers = PARFOR_LIMITS.workers, evlm = undefined) => {
  const { count, plan, widths } = prepareParfor(text, bounds, inputs, outputs, workers, evlm);
  requests.push({ plan, inputs, evlm });
  if (!count) return outputs;
  const lanes = Math.min(workers, count), parts = [];
  for (let lane = 0; lane < lanes; lane++) {
    const start = bounds[0] + Math.floor(lane * count / lanes), end = bounds[0] + Math.floor((lane + 1) * count / lanes) - 1;
    const message = structuredClone({ text, start, end, inputs, widths, lang: 'pt-BR', ...(evlm ? { evlm } : {}) });
    parts.push(await executeParforTask(message, rt, loadCode, { evlm: createIterationEvlm({ loader }) }));
  }
  const values = new Float64Array(parts.reduce((n, p) => n + p.length, 0)); let offset = 0;
  for (const p of parts) { values.set(p, offset); offset += p.length; }
  return mergeParfor(outputs, bounds, values, plan);
};
const both = async (source, names, opts = {}) => {
  const runs = [];
  for (const mode of ['debug', 'fast']) {
    const par = await runScript(source, { mode, files: files(), parfor, evlm: pageEvlm, ...opts });
    const ser = await runScript(source.replace(/\bparfor\b\s*(\(([^,()]*)(,[^()]*)?\)|)/g, (m, all, range) => `for ${range ?? m.slice(6)}`), { mode, files: files(), evlm: pageEvlm, ...opts });
    assert.equal(par.error, null, `${mode} parfor: ${JSON.stringify(par.error)}`);
    assert.equal(ser.error, null, `${mode} for: ${JSON.stringify(ser.error)}`);
    for (const n of names) assert.deepEqual(Array.from(par.env[n].re), Array.from(ser.env[n].re), `${mode}: ${n} igual ao for, bit a bit`);
    runs.push({ mode, par, ser });
  }
  return runs;
};
const values = (m) => Array.from(m.re);

test('simulate no corpo do parfor dá, bit a bit, o mesmo que o for, nos dois modos e com dois blocos', async () => {
  const src = `K = [500 1000 2000 4000]; y = zeros(1, 4); n = zeros(1, 4); ok = zeros(1, 4);
parfor i = 1:4
  r = simulate('rc.evlm', 'R', K(i));
  y(i) = r.signals.VM(end);
  n(i) = numel(r.t);
  ok(i) = r.passed;
end`;
  const runs = await both(src, ['y', 'n', 'ok']);
  const y = values(runs[0].par.env.y);
  [500, 1000, 2000, 4000].forEach((R, k) => assert.ok(Math.abs(y[k] - 10 * (1 - Math.exp(-1e-3 / (R * 1e-6)))) < 0.05, `R = ${R}: ${y[k]}`));
  assert.deepEqual(values(runs[0].par.env.ok), [1, 1, 0, 0], 'o check final vm > 5, por iteração');
  assert.deepEqual(requests.at(-1).plan.evlm, ['rc.evlm']);
  assert.equal(requests.at(-1).plan.waits, true);
  assert.deepEqual(Object.keys(requests.at(-1).evlm.files), ['rc.evlm'], 'só o arquivo citado vai aos Workers');
});

test('numa função local, com estrutura de parâmetros, campo atribuído e validate: igual ao for', async () => {
  const src = `y = zeros(1, 3); ok = zeros(1, 3); q = zeros(1, 3);
parfor (i = 1:3, workers = 3)
  p = struct('R', 500*i); p.V = 5;
  [o, pr] = validate('rc.evlm', p);
  ok(i) = o;
  q(i) = numel(pr);
  y(i) = vfim(p, 'rc.evlm');
end
function v = vfim(p, arquivo)
  r = simulate(arquivo, p);
  v = r.signals.VM(end);
end`;
  const runs = await both(src, ['y', 'ok', 'q']);
  assert.deepEqual(values(runs[1].par.env.ok), [1, 1, 1]);
  assert.ok(values(runs[1].par.env.y).every((v) => v > 0 && v < 5));
});

test('descritores de component() entram como entrada (array 1×N, arquivo de subpasta) e component() roda na iteração', async () => {
  const src = `Q(1) = component('resistor', 'R', 10); Q(2) = component('#carga_rl'); Q(3) = component('#carga_rc', 'C', 47e-6); Q(4) = component('cargas/rl.evlm', 'L', 1e-3);
y = zeros(1, 4); z = zeros(1, 2);
parfor i = 1:4
  r = simulate('livre.evlm', 'Carga', Q(i));
  y(i) = sum(r.signals.AM);
end
parfor i = 1:2
  r = simulate('livre.evlm', 'Carga', component('cargas/rl.evlm', 'R', 5*i));
  z(i) = r.signals.AM(end);
end`;
  const runs = await both(src, ['y', 'z']);
  const y = values(runs[0].par.env.y);
  assert.equal(new Set(y).size, 4, 'as quatro cargas dão correntes diferentes');
  const [first, second] = requests.slice(-2);
  assert.ok(first.inputs.some((v) => v?.models), 'o array de descritores segue como dados');
  assert.deepEqual(Object.keys(first.evlm.files).sort(), ['cargas/rl.evlm', 'livre.evlm'], 'o arquivo do descritor de entrada também vai');
  assert.deepEqual(second.plan.evlm, ['cargas/rl.evlm', 'livre.evlm'], 'citados em texto no corpo');
});

test('o descritor devolvido em r.params volta como entrada do parfor, e a codificação preserva a estrutura', async () => {
  const src = `r0 = simulate('cargas.evlm', 'Carga', component('#carga_rc', 'C', 22e-6)); D = r0.params.Carga;
y = zeros(1, 2);
parfor i = 1:2
  r = simulate('cargas.evlm', 'Carga', D, 'Vdc', 5*i);
  y(i) = r.signals.VM(end);
end`;
  await both(src, ['y']);
  const { env } = await runScript("Q(1) = component('mosfet', 'Ron', 0.05, 'pins', struct('d', 'p')); Q(2) = component('cargas/rl.evlm#rl', 'R', [1 2; 3 4]); s = component('#x', 'ok', true, 'nome', 'abc');", { mode: 'fast' });
  for (const v of [env.Q, env.s]) {
    const [enc] = encodeModelInputs([v]);
    const back = decodeModelInput(structuredClone(enc));
    assert.ok(structEqual(back, v, (a, b) => JSON.stringify(a.re ? [a.rows, a.cols, !!a.logical, Array.from(a.re)] : a) === JSON.stringify(b.re ? [b.rows, b.cols, !!b.logical, Array.from(b.re)] : b)), 'mesma estrutura de volta');
  }
});

test('cada simulação da iteração começa do estado inicial do modelo (persistent), também no mesmo Worker', async () => {
  const src = `y = zeros(1, 4); k = [1 2 1 2];
parfor (i = 1:4, workers = 1)
  r = simulate('acc.evlm', 'k', k(i));
  y(i) = r.signals.y(end);
end`;
  const runs = await both(src, ['y']);
  const y = values(runs[0].par.env.y);
  assert.equal(y[0], y[2]); assert.equal(y[1], y[3]); assert.equal(y[1], 2 * y[0]);
});

test('erros: arquivo ausente igual ao for, nome montado na hora, simple_c, estrutura que não é modelo', async () => {
  for (const mode of ['debug', 'fast']) {
    const missing = "y = zeros(1, 2);\nparfor i = 1:2\n  r = simulate('nao.evlm');\n  y(i) = 1;\nend";
    const par = await runScript(missing, { mode, files: files(), parfor, evlm: pageEvlm });
    const ser = await runScript(missing.replace('parfor', 'for'), { mode, files: files(), evlm: pageEvlm });
    assert.equal(par.error.code, 'parforFailed');
    assert.ok(par.error.message.includes(ser.error.message), `${par.error.message} | ${ser.error.message}`);
    const built = await runScript("y = zeros(1, 2);\nparfor i = 1:2\n  r = simulate(['r' 'c.evlm'], 'R', i);\n  y(i) = 1;\nend", { mode, files: files(), parfor, evlm: pageEvlm });
    assert.ok(built.error.message.includes(localizeError('parforEvlmFile', { name: 'rc.evlm' }, 'pt-BR', 'x')), built.error.message);
    const c = await runScript("y = zeros(1, 1);\nparfor i = 1:1\n  r = simulate('buck_isr.evlm');\n  y(i) = 1;\nend", { mode, files: files(), parfor, evlm: pageEvlm });
    assert.ok(c.error.message.includes(localizeError('parforSimpleC', {}, 'pt-BR', 'x')), c.error.message);
    const s = await runScript("s = struct('a', 2); y = zeros(1, 2);\nparfor i = 1:2\n  y(i) = s.a*i;\nend", { mode, files: files(), parfor, evlm: pageEvlm });
    assert.equal(s.error.code, 'parforFailed');
    assert.match(s.error.message, /component\(\.\.\.\)/);
  }
  for (const lang of ['en', 'es']) for (const code of ['parforEvlmFile', 'parforSimpleC']) assert.ok(!localizeError(code, { name: 'x.evlm' }, lang, 'x').startsWith('x'), `${code} ${lang}`);
});

test('a análise: textos, campos e component na iteração; campo numa temporária nova e handle para simulate continuam recusados', () => {
  const ok = (src) => translate(src, { mode: 'fast', validate: true });
  assert.ok(ok("y=zeros(1,2);\nparfor i=1:2\n p=struct('R',i); p.V=2; r=simulate('rc.evlm',p); y(i)=r.t(end);\nend").ok);
  assert.ok(ok("y=zeros(1,2);\nparfor i=1:2\n q=component('resistor','R',i); y(i)=ismodel(q);\nend").ok);
  for (const src of [
    "y=zeros(1,2);\nparfor i=1:2\n p.V=2; y(i)=1;\nend",                       // campo numa temporária que a iteração não atribuiu antes
    "p=struct('V',1); y=zeros(1,2);\nparfor i=1:2\n p.V=i; y(i)=p.V;\nend",     // escrever numa entrada
    "y=zeros(1,2);\nparfor i=1:2\n f=@simulate; y(i)=1;\nend",
    "y=zeros(1,2);\nparfor i=1:2\n y(i)=1; disp('x');\nend",
  ]) assert.deepEqual(ok(src).errors?.map((e) => e.code), ['parforUnsupported'], src);
});

test('o pedido: arquivos conferidos e contados nos 16 MiB; a região que simula tem prazo de 10 minutos', () => {
  assert.throws(() => readEvlmPayload({ files: { '../x.evlm': 'a' }, problems: {} }), /invalid \.evlm files/);
  assert.throws(() => readEvlmPayload({ files: { 'x.evlm': 3 }, problems: {} }), /invalid \.evlm files/);
  assert.throws(() => readEvlmPayload({ files: {}, problems: { 'x.evlm': { code: 'a b', params: {} } } }), /invalid \.evlm files/);
  assert.equal(readEvlmPayload({ files: { 'a/x.evlm': 'abc' }, problems: { 'y.evlm': { code: 'fileNotFound', params: { name: 'y.evlm', noFolder: false } } } }).bytes, 6);
  const plan = JSON.parse(JSON.stringify({ evlm: ['rc.evlm'] }));
  const got = parforFiles(plan, [], (p) => { if (p === 'rc.evlm') return RC; throw Object.assign(new Error('x'), { code: 'fileNotFound', params: { name: p } }); });
  assert.deepEqual(Object.keys(got.files), ['rc.evlm']);
  assert.equal(parforFiles({}, [], () => ''), undefined, 'sem .evlm citado, nada é lido');
  assert.equal(PARFOR_LIMITS.waitsTimeoutMs, 600000);
  for (const lang of ['pt-BR', 'en', 'es']) assert.match(parforMessage({ detail: 'Worker task timed out after 10 minutes' }, lang), /10.min/);
});
