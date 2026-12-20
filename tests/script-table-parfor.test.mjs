// Etapa F das tabelas (docs/PROPOSTA-SCRIPTS-TABLE.md): uma tabela de casos, com descritores de component(...), como entrada do for e
// do parfor. Seis casos (três cargas × duas tensões) em série e em paralelo dão o mesmo resultado bit a bit, cada resultado é o do
// SEU caso (associação pela linha, não pela ordem de conclusão), o estado não passa de uma simulação à seguinte (A → B → A), a
// tabela atravessa o postMessage conferida dos dois lados, e Stop cancela os Workers e descarta respostas atrasadas.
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
import { prepareParfor, mergeParfor, PARFOR_LIMITS } from '../assets/js/script/exec/parfor-data.js';
import { encodeModelInputs, decodeModelInput, parforFiles } from '../assets/js/script/exec/parfor-evlm.js';
import { createIterationEvlm } from '../assets/js/script/exec/parfor-simulate.js';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { runModel } from '../assets/js/fastsim/runner.js';

const rt = { ...runtime, ...support };
const dir = mkdtempSync(join(tmpdir(), 'table-parfor-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const loadCode = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const example = (n) => readFileSync(new URL(`../docs/evlm/examples/${n}`, import.meta.url), 'utf8');

// as cargas sem a lista de opções (choices), para aceitar também a carga de um arquivo
const LIVRE = example('cargas_substituiveis.evlm').replace(/\n\s*choices=\[[^\n]*\],/, '');
// bloco script com persistent: se o estado passasse de uma simulação para a seguinte, a saída cresceria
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
const FILES = { 'livre.evlm': LIVRE, 'acc.evlm': ACC, 'cargas/rl.evlm': RL_FILE };
const files = () => ({ files: { ...FILES }, folder: 'proj', problems: null });

const pageEvlm = async (req) => {
  const saved = { session: rt.getSession(), warn: rt.getWarningSink(), out: rt.getOutputSink() };
  try { return req.op === 'validate' ? validateEvlm(req.text, req) : await runEvlm(req.text, { ...req, run: (m, p) => runModel(m, p, { loader }) }); }
  finally { rt.setSession(saved.session); rt.setWarningSink(saved.warn); rt.setOutputSink(saved.out); }
};
const requests = [];
// o executor da página: blocos contíguos, cada um como num Worker novo (núcleo do .evlm novo, dados clonados como no postMessage).
// Os blocos terminam em ordem INVERSA, para que a associação ao caso não dependa da ordem de conclusão.
const parfor = async (text, bounds, inputs, outputs, workers = PARFOR_LIMITS.workers, evlm = undefined) => {
  const { count, plan } = prepareParfor(text, bounds, inputs, outputs, workers, evlm);
  requests.push({ plan, inputs, evlm });
  if (!count) return outputs;
  const lanes = Math.min(workers, count), jobs = [];
  for (let lane = 0; lane < lanes; lane++) {
    const start = bounds[0] + Math.floor(lane * count / lanes), end = bounds[0] + Math.floor((lane + 1) * count / lanes) - 1;
    const message = structuredClone({ text, start, end, inputs, widths: plan.outputs.map(() => 1), lang: 'pt-BR', ...(evlm ? { evlm } : {}) });
    jobs.push({ lane, message });
  }
  const parts = new Array(jobs.length);
  for (const { lane, message } of jobs.reverse()) parts[lane] = await executeParforTask(message, rt, loadCode, { evlm: createIterationEvlm({ loader }) });
  const values = new Float64Array(parts.reduce((n, p) => n + p.length, 0)); let offset = 0;
  for (const p of parts) { values.set(p, offset); offset += p.length; }
  return mergeParfor(outputs, bounds, values, plan);
};
const serial = (src) => src.replace(/\bparfor\b\s*(\(([^,()]*)(,[^()]*)?\)|)/g, (m, all, range) => `for ${range ?? m.slice(6)}`);
async function both(src, names) {
  const runs = [];
  for (const mode of ['debug', 'fast']) {
    const par = await runScript(src, { mode, files: files(), parfor, evlm: pageEvlm });
    const ser = await runScript(serial(src), { mode, files: files(), evlm: pageEvlm });
    assert.equal(par.error, null, `${mode} parfor: ${JSON.stringify(par.error)}`);
    assert.equal(ser.error, null, `${mode} for: ${JSON.stringify(ser.error)}`);
    for (const n of names) assert.deepEqual(Array.from(par.env[n].re), Array.from(ser.env[n].re), `${mode}: ${n} igual ao for, bit a bit`);
    runs.push({ mode, par, ser });
  }
  return runs;
}

// O exemplo da proposta (seção 4), com as cargas substituíveis no lugar do buck: Entradas = combinations(Carga, Vdc).
const SIX = `Carga(1) = component('resistor', 'R', 10); Carga(2) = component('#carga_rl'); Carga(3) = component('cargas/rl.evlm', 'R', 5);
Vdc = [5 10];
Entradas = combinations(Carga, Vdc);
N = height(Entradas); Caso = (1:N)'; Imed = zeros(N, 1); Vfim = zeros(N, 1);
parfor (k = 1:N, workers = 3)
  p = table2struct(Entradas(k, :));
  r = simulate('livre.evlm', p);
  Imed(k) = trapz(r.t, r.signals.AM) / (r.t(end) - r.t(1));
  Vfim(k) = r.signals.VM(end);
end
Resultados = [table(Caso) Entradas table(Imed, Vfim)];
Ranking = sortrows(Resultados, 'Imed');`;

test('seis casos (3 cargas × 2 tensões) em série e em paralelo: o mesmo resultado, bit a bit, nos dois modos', async () => {
  const runs = await both(SIX, ['Imed', 'Vfim']);
  const env = runs[0].par.env;
  assert.equal(env.Resultados.rows, 6);
  assert.deepEqual(env.Resultados.names, ['Caso', 'Carga', 'Vdc', 'Imed', 'Vfim']);
  const imed = Array.from(env.Imed.re);
  assert.equal(new Set(imed).size, 6, 'seis correntes diferentes');
  // a mesma carga com o dobro da tensão: o dobro da corrente (circuito linear, condição inicial nula)
  for (const k of [0, 2, 4]) assert.ok(Math.abs(imed[k + 1] / imed[k] - 2) < 1e-9, `caso ${k + 1}: ${imed[k + 1] / imed[k]}`);
  const req = requests.at(-1);
  assert.ok(req.inputs.some((v) => v?.table), 'a tabela segue aos Workers como dados');
  assert.deepEqual(Object.keys(req.evlm.files).sort(), ['cargas/rl.evlm', 'livre.evlm'], 'o .evlm do descritor dentro da tabela também vai');
  assert.equal(req.plan.waits, true);
});

test('cada resultado é o do seu caso: igual à simulação daquela linha sozinha, com o Caso preservado no Ranking', async () => {
  const src = `${SIX}
Ref = zeros(N, 1);
for k = 1:N
  r = simulate('livre.evlm', 'Carga', Entradas.Carga(k), 'Vdc', Entradas.Vdc(k));
  Ref(k) = trapz(r.t, r.signals.AM) / (r.t(end) - r.t(1));
end`;
  for (const mode of ['debug', 'fast']) {
    const r = await runScript(src, { mode, files: files(), parfor, evlm: pageEvlm });
    assert.equal(r.error, null, JSON.stringify(r.error));
    assert.deepEqual(Array.from(r.env.Imed.re), Array.from(r.env.Ref.re), `${mode}: associação por caso`);
    const rk = r.env.Ranking;
    const caso = Array.from(rk.columns[0].re), im = Array.from(rk.columns[3].re), ref = Array.from(r.env.Ref.re);
    caso.forEach((c, i) => assert.equal(im[i], ref[c - 1], `linha ${i + 1} do Ranking é o caso ${c}`));
    for (let i = 1; i < im.length; i++) assert.ok(im[i - 1] <= im[i]);
  }
});

test('isolamento A → B → A: a terceira linha dá o mesmo que a primeira, com estado persistente no modelo e no mesmo Worker', async () => {
  const src = `T = table([1; 3; 1], 'VariableNames', {'k'}); y = zeros(3, 1);
parfor (i = 1:3, workers = 1)
  p = table2struct(T(i, :));
  r = simulate('acc.evlm', p);
  y(i) = r.signals.y(end);
end`;
  const runs = await both(src, ['y']);
  const y = Array.from(runs[0].par.env.y.re);
  assert.equal(y[0], y[2]); assert.equal(y[1], 3 * y[0]);
});

test('a tabela atravessa o postMessage conferida: texto, lógico, descritores; o resto é recusado antes dos Workers', async () => {
  const { env } = await runScript("Q(1) = component('resistor', 'R', 1); Q(2) = component('#x');\nT = table([1; 2], {'a'; 'b'}, [true; false], Q, 'VariableNames', {'n', 's', 'ok', 'Q'});", { mode: 'fast' });
  const [enc] = encodeModelInputs([env.T]);
  const back = decodeModelInput(structuredClone(enc));
  assert.deepEqual(back.names, env.T.names); assert.equal(back.rows, 2);
  assert.deepEqual(back.columns[1].items, ['a', 'b']); assert.equal(back.columns[2].logical, true);
  assert.equal(back.columns[3].elems[1].get('ref'), 'x');
  for (const bad of ["T = table([1+2i; 3]);", "T = table({1; 'a'});", "s(1).a = 1; s(2).a = 2; T = table(s);"]) {
    const r = await runScript(bad, { mode: 'fast' });
    assert.throws(() => encodeModelInputs([r.env.T]), /table variables must be/, bad);
  }
  assert.throws(() => decodeModelInput({ table: { rows: 2, names: ['a'], columns: [{ m: [1, 1, false, [1]] }], descriptions: null } }), /invalid table input/);
  const files = parforFiles({ evlm: [] }, [env.T], (p) => (p === '#x' ? null : 'evlm 1'));
  assert.equal(files, undefined, 'descritor de biblioteca não pede arquivo');
});

test('a análise aceita ler a linha da tabela na iteração; escrever na tabela continua recusado', () => {
  const ok = (src) => translate(src, { mode: 'fast', validate: true });
  assert.ok(ok("T = table([1;2]); y = zeros(2,1);\nparfor k = 1:height(T)\n p = table2struct(T(k, :)); y(k) = p.Var1 * width(T);\nend").ok);
  assert.ok(ok("T = table([1;2]); y = zeros(2,1);\nparfor k = 1:2\n y(k) = T.Var1(k);\nend").ok);
  for (const src of [
    "T = table([1;2]); y = zeros(2,1);\nparfor k = 1:2\n T.Var1(k) = 0; y(k) = 1;\nend",
    "T = table([1;2]); y = zeros(2,1);\nparfor k = 1:2\n y(k) = T{k, 1};\nend",
  ]) assert.deepEqual(ok(src).errors?.map((e) => e.code), ['parforUnsupported'], src);
});

test('Stop no meio da região: os Workers são encerrados e respostas atrasadas são descartadas', async () => {
  const { createParforExecutor } = await import('../assets/js/script/exec/parfor-executor.js');
  const workers = [];
  class SlowWorker extends EventTarget {
    constructor() { super(); this.terminated = false; workers.push(this); }
    postMessage(message) {
      setTimeout(() => { if (!this.terminated) this.dispatchEvent(Object.assign(new Event('message'), { data: { type: 'parfor-task-result', id: message.id, values: new Float64Array(message.end - message.start + 1) } })); }, 200);
    }
    terminate() { this.terminated = true; }
  }
  const executor = createParforExecutor({ createWorker: () => new SlowWorker() });
  const text = JSON.stringify({ index: 'k', inputs: ['T'], outputs: ['y'], body: 'y(k)=1;', line: 1, bodyLine: 1, waits: true });
  const { env } = await runScript("T = table([1; 2; 3; 4; 5; 6]);", { mode: 'fast' });
  const pending = executor.run({ text, bounds: [1, 1, 6], inputs: encodeModelInputs([env.T]), workers: 3 });
  await new Promise((r) => setTimeout(r, 20));
  executor.dispose();
  await assert.rejects(pending);
  assert.equal(workers.length, 3);
  assert.ok(workers.every((w) => w.terminated), 'todos os Workers encerrados');
  await new Promise((r) => setTimeout(r, 250));
});

test('respostas atrasadas já encaminhadas por Workers que ignoram o encerramento são descartadas (Stop e erro de uma faixa)', async () => {
  const { createParforExecutor } = await import('../assets/js/script/exec/parfor-executor.js');
  const text = JSON.stringify({ index: 'k', inputs: ['T'], outputs: ['y'], body: 'y(k)=1;', line: 1, bodyLine: 1, waits: true });
  const { env } = await runScript('T = table([1; 2; 3; 4]);', { mode: 'fast' });
  const inputs = encodeModelInputs([env.T]);
  const all = [];
  // Worker de teste: terminate() não impede nada (pior caso): a resposta atrasada é entregue a quem ainda escuta.
  class StubbornWorker extends EventTarget {
    constructor(plan) { super(); this.plan = plan; this.terminated = false; this.live = new Set(); this.delivered = 0; all.push(this); }
    addEventListener(type, fn, o) { if (type === 'message') this.live.add(fn); super.addEventListener(type, fn, o); }
    removeEventListener(type, fn, o) { if (type === 'message') this.live.delete(fn); super.removeEventListener(type, fn, o); }
    postMessage(message) { this.message = message; }
    terminate() { this.terminated = true; }
    reply(fill) {
      const data = this.plan === 'fail'
        ? { type: 'parfor-task-result', id: this.message.id, error: { message: 'falhou' } }
        : { type: 'parfor-task-result', id: this.message.id, values: new Float64Array(this.message.end - this.message.start + 1).fill(fill) };
      this.dispatchEvent(Object.assign(new Event('message'), { data }));
    }
  }
  // 1) Stop (dispose) com as duas respostas ainda no ar: depois do encerramento, nenhuma escuta recebe a resposta atrasada.
  let executor = createParforExecutor({ createWorker: () => new StubbornWorker('ok') });
  let pending = executor.run({ text, bounds: [1, 1, 4], inputs, workers: 2 });
  const settled = pending.then(() => 'resolveu', () => 'rejeitou');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(all.length, 2);
  executor.dispose();
  assert.ok(all.every((w) => w.terminated && w.live.size === 0), 'Workers encerrados e sem escuta');
  for (const w of all) w.reply(99); // respostas atrasadas, depois do Stop
  assert.equal(await settled, 'rejeitou', 'a região parada não é concluída por uma resposta atrasada');
  // 2) Uma faixa falha e a outra ainda responde depois do cancelamento: a resposta atrasada não vaza para a região seguinte.
  all.length = 0;
  let plans = ['fail', 'ok'];
  executor = createParforExecutor({ createWorker: () => new StubbornWorker(plans.shift() ?? 'ok') });
  try {
    const first = executor.run({ text, bounds: [1, 1, 4], inputs, workers: 2 });
    const firstSettled = first.then(() => 'resolveu', (e) => e);
    await new Promise((r) => setTimeout(r, 20));
    const [bad, slow] = all;
    bad.reply(0);
    const error = await firstSettled;
    assert.ok(error instanceof Error, 'a faixa que falhou derruba a região');
    assert.ok(slow.terminated && slow.live.size === 0, 'a faixa lenta foi cancelada e não escuta mais');
    slow.reply(99); // chega depois do cancelamento
    const second = executor.run({ text, bounds: [1, 1, 4], inputs, workers: 2 });
    await new Promise((r) => setTimeout(r, 20));
    const fresh = all.slice(2);
    assert.equal(fresh.length, 2);
    fresh.forEach((w) => w.reply(1));
    assert.deepEqual([...await second], [1, 1, 1, 1], 'a região seguinte só vê as respostas dos seus próprios Workers');
  } finally { executor.dispose(); }
});
