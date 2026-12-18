import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {periodOf, minSamplingPeriod, estimateMinTs, minSourcePeriod} from '../assets/js/fastsim/min-ts.js';
import {evalConstant} from '../assets/js/fastsim/sample-rate.js';
import {formatSimulationSummary} from '../assets/js/ui/simulation-types.js';

test('periodOf: blocos amostrados, portadora e pulso', () => {
  assert.deepEqual(periodOf('dtf', {Ts: 1e-4}), {Ts: 1e-4, kind: 'sampled'});
  assert.equal(periodOf('gain', {k: 2}), null);
  assert.equal(periodOf('script', {Ts: 0}), null);
  assert.deepEqual(periodOf('carrier', {f: 20e3}), {Ts: 5e-5, kind: 'pwm'});
  assert.deepEqual(periodOf('pulse', {timing: 'freq', f: 10e3, duty: 0.3}), {Ts: 1e-4, kind: 'pwm'});
  assert.deepEqual(periodOf('pulse', {timing: 'levels', per: 2e-3}), {Ts: 2e-3, kind: 'pwm'});
  assert.equal(periodOf('carrier', {f: 0}), null);
});

test('minSamplingPeriod escolhe o menor e informa a origem', () => {
  const r = minSamplingPeriod([
    {id: 'D1', type: 'dtf', params: {Ts: 1e-3}}, {id: 'C1', type: 'carrier', params: {f: 10e3}}, {id: 'G1', type: 'gain', params: {}}, {id: 'Z1', type: 'zoh', params: {Ts: 2e-4}}]);
  assert.equal(r.id, 'C1'); assert.equal(r.Ts, 1e-4); assert.equal(r.kind, 'pwm');
  assert.equal(minSamplingPeriod([{id: 'G', type: 'gain', params: {}}]), null);
  assert.equal(minSamplingPeriod([]), null);
});

test('evalConstant aceita variáveis numéricas apenas quando fornecidas', () => {
  assert.equal(evalConstant('1/fsw', {fsw: 1e4}), 1e-4);
  assert.equal(evalConstant('2*Ts', {Ts: 3e-5}), 6e-5);
  assert.equal(evalConstant('1/fsw'), null);
  assert.equal(evalConstant('f(1)', {f: 3}), null);
  assert.equal(evalConstant('toString', {}), null);
});

test('estimateMinTs resolve constantes/parâmetros do modelo e olha submodelos', () => {
  const model = {constants: {fsw: 20e3}, parameters: {Tc: {value: 1e-3}},
    diagram: {components: [{id: 'C1', type: 'carrier', params: {f: 'fsw'}}, {id: 'D1', type: 'dtf', params: {Ts: 'Tc'}}]},
    submodels: {ctl: {constants: {Tz: 2e-5}, parameters: {}, diagram: {components: [{id: 'Z', type: 'zoh', params: {Ts: '2*Tz'}}]}}}};
  const r = estimateMinTs(model);
  assert.equal(r.Ts, 4e-5); assert.equal(r.id, 'ctl/Z');
  assert.equal(estimateMinTs({diagram: {components: [{id: 'D', type: 'dtf', params: {Ts: 'desconhecido'}}]}}), null);
  assert.equal(estimateMinTs({}), null);
});

test('minSourcePeriod (Spice): fontes periódicas', () => {
  const parse = (v) => { const m = /^([\d.]+)(k|m|u)?/.exec(String(v)); return Number(m[1]) * ({k: 1e3, m: 1e-3, u: 1e-6}[m[2]] ?? 1); };
  const comps = [{id: 'V1', params: {mode: 'square', freq: '10k'}}, {id: 'V2', params: {mode: 'pulse', per: '20u'}}, {id: 'V3', params: {mode: 'sin', freq: '1M'}}, {id: 'V4', params: {mode: 'dc'}}];
  const r = minSourcePeriod(comps, parse);
  assert.equal(r.id, 'V2'); assert.ok(Math.abs(r.Ts - 2e-5) < 1e-18);
  assert.equal(minSourcePeriod([{id: 'V', params: {mode: 'dc'}}], parse), null);
});

test('resumo: linha Ts min só com minTs > 0 em transitório com passo', () => {
  assert.equal(formatSimulationSummary({type: 'tran', dt: '1u', end: '0.1', minTs: 5e-5}), 't: 1 μs → 0.1 s\nTs min: 50 μs');
  assert.equal(formatSimulationSummary({type: 'tran', dt: '1u', end: '0.1', resolution: 'dt/64', minTs: 1e-4}), 't: 1 μs → 0.1 s\ndt/64\nTs min: 100 μs');
  assert.equal(formatSimulationSummary({type: 'tran', dt: '1u', end: '0.1'}), 't: 1 μs → 0.1 s');
});

test('exemplos do Fast Sim: estimativa estática não falha e é positiva quando existe', () => {
  const dir = new URL('../experiments/fast-sim/examples/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const m = JSON.parse(readFileSync(new URL(f, dir), 'utf8')), r = estimateMinTs(m);
    if (r) assert.ok(r.Ts > 0 && Number.isFinite(r.Ts), f);
  }
});
