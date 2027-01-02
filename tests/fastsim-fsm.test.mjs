// C7: sequencer / Moore finite-state machine (fsm) configured by text tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {parseFsm} from '../assets/js/fastsim/blocks.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsm-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const Ts = 1e-4;
const run = (components, simulation = {}, logs) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'fsm', netlist: {components: [...components, C('P', 'probe', {u: 'st'}, {name: 'st'})]},
  simulation: {tStop: 1e-3, dt: 1e-5, decimation: 1, ...simulation}}, {}, {loader, ...(logs ? {onLog: (x) => logs.push(x)} : {})});
const vals = (r, n = 'st') => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);
// a level read at each tick of Ts (piecewise constant input sampled at Ts)
const seq = (name, values) => [C('PT' + name, 'points', {y: name + 'p'}, {t: `[${values.map((_, i) => i * Ts).join(' ')}]`, y: `[${values.join(' ')}]`, interp: 'steps'}), C('SP' + name, 'sampler', {u: name + 'p', y: name}, {Ts})];
const fsm = (ports, p) => C('X', 'fsm', {st: 'st', ...ports}, {domain: 'discrete', Ts: -1, ...p});
const T = {stateNames: 'a, b, c', stateInit: 'a', stateTrans: 'a>b: c1; b>c: c2; c>a: c1 & !c2', stateOut: '0; 1; 2', nin: 2, nout: 1};
const go = async (c1, c2, p = {}, rst) => {
  const n = c1.length;
  return run([...seq('c1', c1), ...seq('c2', c2), ...seq('rst', rst ?? c1.map(() => 0)), fsm({c1: 'c1', c2: 'c2', reset: 'rst', y1: 'y1'}, {...T, ...p}), C('PY', 'probe', {u: 'y1'}, {name: 'y1'})], {tStop: (n - 1) * Ts});
};

test('parseFsm valida estados, destinos, condições, pinos e saídas', () => {
  const ok = parseFsm(T, 'X');
  assert.deepEqual(ok.names, ['a', 'b', 'c']);
  assert.equal(ok.init, 0);
  assert.deepEqual(ok.outs, [[0], [1], [2]]);
  assert.deepEqual(ok.trans[2][0], {to: 0, lits: [{pin: 1, neg: false}, {pin: 2, neg: true}], after: 0});
  const bad = (p, re) => assert.throws(() => parseFsm({...T, ...p}, 'X'), re);
  bad({stateNames: ''}, /stateNames está vazio/);
  bad({stateNames: 'a, a'}, /estado repetido 'a'/);
  bad({stateNames: 'a, 1b'}, /nome de estado inválido/);
  bad({stateInit: 'z'}, /stateInit 'z' não é um estado/);
  bad({stateTrans: 'a>z: c1'}, /destino 'z' não é um estado/);
  bad({stateTrans: 'q>a: c1'}, /origem 'q' não é um estado/);
  bad({stateTrans: 'a>b: c3'}, /c3 não existe/);
  bad({stateTrans: 'a>b: x1'}, /condição inválida/);
  bad({stateTrans: 'a>b'}, /sem condição nem tempo/);
  bad({stateTrans: 'a>b: c1 after -1'}, /after deve ser um número >= 0/);
  bad({stateOut: '0; 1; 2; 3'}, /4 linhas para 3 estados/);
  bad({stateOut: '0,1; 1; 2'}, /2 valores para nout = 1/);
  bad({stateOut: 'x; 1; 2'}, /valor inválido 'x'/);
  bad({nin: 9}, /nin deve ser um inteiro de 1 a 8/);
});
test('Moore: prioridade pela ordem, condições por nível e uma mudança por instante', async () => {
  // c1 = 1 on ticks 1..; b>c needs c2; a>b first: ticks: a, b(c1), b (c2=0), c (c2), a (c1 & !c2 -> c2=1 keeps c), ...
  const r = await go([0, 1, 1, 1, 1, 0], [0, 0, 0, 1, 0, 0]);
  assert.deepEqual(vals(r), [0, 1, 1, 2, 0, 0]);
  assert.deepEqual(vals(r, 'y1'), [0, 1, 1, 2, 0, 0]);                     // Moore outputs are per state (index here)
});
test('prioridade explícita: com duas guardas verdadeiras vale a primeira da lista; invertida vale a outra', async () => {
  const a = await go([1, 1, 1], [0, 0, 0], {stateTrans: 'a>b: c1; a>c: c1'});
  const b = await go([1, 1, 1], [0, 0, 0], {stateTrans: 'a>c: c1; a>b: c1'});
  assert.deepEqual(vals(a), [1, 1, 1]);
  assert.deepEqual(vals(b), [2, 2, 2]);
});
test('no máximo uma mudança por instante: um ciclo imediato a>b, b>a alterna um estado por tick, sem laço de tempo zero', async () => {
  const r = await go([1, 1, 1, 1, 1], [0, 0, 0, 0, 0], {stateTrans: 'a>b: 1; b>a: 1'});
  assert.deepEqual(vals(r), [1, 0, 1, 0, 1]);
});
test('estado sem transição é terminal e reset prevalece, reiniciando a permanência', async () => {
  const r = await go([1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0], {stateTrans: 'a>b: c1'}, [0, 0, 1, 1, 0, 0]);
  assert.deepEqual(vals(r), [1, 1, 0, 0, 1, 1]);                           // b is terminal; reset holds a; released, a goes to b again
});
test('timeout (after) em discreto: vence no primeiro tick >= T e é cancelado por outra transição de maior prioridade', async () => {
  const p = {stateTrans: 'a>c: c2; a>b: after 3.5e-4'};
  assert.deepEqual(vals(await go([0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], p)), [0, 0, 0, 0, 1, 1, 1]);   // 3.5 ticks -> the 4th tick
  assert.deepEqual(vals(await go([0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0], p)), [0, 0, 2, 2, 2, 2, 2]);   // cancelled by the guard of higher priority
  // dwell restarts in a new state: b>a after 2 ticks, a>b after 1 tick
  const q = {stateTrans: 'a>b: after 1e-4; b>a: after 2e-4'};
  assert.deepEqual(vals(await go(Array(9).fill(0), Array(9).fill(0), q)), [0, 1, 1, 0, 1, 1, 0, 1, 1]);
});
test('contínuo: vence no primeiro passo aceito >= T e avisa que o passo não é cortado', async () => {
  const logs = [];
  const r = await run([C('R', 'constant', {y: 'z'}, {value: 0}), C('X', 'fsm', {c1: 'z', c2: 'z', reset: 'z', st: 'st'}, {...T, stateTrans: 'a>b: after 3e-4', domain: 'continuous'})], {tStop: 6e-4, dt: 1e-4}, logs);
  assert.deepEqual(vals(r), [0, 0, 0, 1, 1, 1, 1]);
  assert.ok(logs.some((x) => x.includes('sequenciador contínuo avalia os tempos')), logs.join('|'));
});
test('reset vindo da própria saída lê o passo anterior (sem laço algébrico); auto herda a taxa', async () => {
  const r = await run([...seq('c1', [1, 1, 1, 1, 1, 1]), C('K', 'constant', {y: 'two'}, {value: 2}), C('CMP', 'compare', {a: 'st', b: 'two', y: 'rst'}, {op: '>='}),
    fsm({c1: 'c1', c2: 'c1', reset: 'rst'}, {...T, stateTrans: 'a>b: c1; b>c: c1', domain: 'auto', Ts: 1e-4})], {tStop: 5 * Ts});
  assert.deepEqual(vals(r), [1, 2, 0, 1, 2, 0]);                            // reaches c (2); the registered reset acts one tick later
  assert.deepEqual(r.rates.st, {Ts, offset: 0});
});
test('pré-carga → energização → operação → falha → reconexão (exemplo de referência)', async () => {
  const P = {nin: 3, nout: 2, stateNames: 'precharge, energize, run, fault', stateInit: 'precharge',
    stateTrans: 'run>fault: c3; energize>fault: c3; precharge>energize: c1 after 2e-4; energize>run: c2; fault>precharge: !c3 after 3e-4',
    stateOut: '1,0; 1,1; 0,1; 0,0'};
  const n = 14, c1 = Array(n).fill(1), c2 = Array(n).fill(1), c3 = Array(n).fill(0); c3[7] = c3[8] = 1;
  const r = await run([...seq('c1', c1), ...seq('c2', c2), ...seq('c3', c3), ...seq('rst', Array(n).fill(0)), C('X', 'fsm', {c1: 'c1', c2: 'c2', c3: 'c3', reset: 'rst', st: 'st', y1: 'y1', y2: 'y2'}, {domain: 'discrete', Ts: -1, ...P}),
    C('PA', 'probe', {u: 'y1'}, {name: 'y1'}), C('PB', 'probe', {u: 'y2'}, {name: 'y2'})], {tStop: (n - 1) * Ts});
  assert.deepEqual(vals(r), [0, 0, 1, 2, 2, 2, 2, 3, 3, 3, 0, 0, 1, 2]);   // fault (3) at the tick c3 rises; re-entry only after c3 falls and 3 ticks, then 2 ticks of precharge
  assert.deepEqual(vals(r, 'y1'), [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0]);
  assert.deepEqual(vals(r, 'y2'), [0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1]);
});
test('entrada complexa e largura vetorial são recusadas', async () => {
  await assert.rejects(run([C('K', 'constant', {y: 'v'}, {value: '[1 2]'}), fsm({c1: 'v', c2: 'v', reset: 'v'}, {...T, Ts: 1e-4})]), /devem ser escalares/);
});

test('auto-transição (origem = destino) não reinicia a permanência; a permanência só conta desde a entrada no estado, com eventos intermediários', async () => {
  // a>a: c1 is a self-transition (it keeps the state and the dwell), a>b after 3 ticks still fires at the 4th tick
  const p = {stateTrans: 'a>a: c1; a>b: after 3e-4'};
  assert.deepEqual(vals(await go([0, 1, 0, 1, 0, 0, 0], Array(7).fill(0), p)), [0, 0, 0, 0, 1, 1, 1]);
  // intermediate events of the other guards do not restart it either
  assert.deepEqual(vals(await go([0, 1, 0, 1, 0, 0, 0], Array(7).fill(0), {stateTrans: 'a>b: c2 & c1 after 3e-4'})), [0, 0, 0, 0, 0, 0, 0]);
});
test('discreto com offset não nulo: só avalia nos ticks deslocados e mantém o estado entre eles', async () => {
  const r = await run([C('K1', 'constant', {y: 'one'}, {value: 1}), C('K0', 'constant', {y: 'zero'}, {value: 0}),
    C('X', 'fsm', {c1: 'one', c2: 'zero', reset: 'zero', st: 'st'}, {...T, stateTrans: 'a>b: c1; b>c: c1', domain: 'discrete', Ts: 2e-4, offset: 1e-4})], {tStop: 7e-4, dt: 1e-4});
  assert.deepEqual(vals(r), [1, 2, 2, 2]);                                   // recorded at the shifted ticks 1, 3, 5, 7 (x 100 µs): a>b, then b>c, c has no outgoing transition
});
