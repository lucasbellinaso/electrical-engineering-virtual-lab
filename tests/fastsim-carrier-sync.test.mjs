// C8c, parte 2: o pino `sync` do carrier (pulso de 1 passo no início de cada período) como origem do disparo; o Ts do subsistema vem do período da portadora.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {triggerPeriod} from '../assets/js/fastsim/sub-controls.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-carrier-sync-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const errors = (v) => [...v.problems.syntax, ...v.problems.validation.filter((i) => i.severity === 'error'), ...v.problems.engine].map((i) => i.code);
const run = async (t, logs) => { const v = evlmView(t); assert.deepEqual(errors(v), []); return runModel(v.model, {}, {loader, ...(logs ? {onLog: (x) => logs.push(x)} : {})}); };
// carrier of 5 kHz at dt = 20 us: a period of 10 steps
const carrier = (extra = '', sync = 'sync=tk, ') => `evlm 1
model m
  simulation = transient(tStop=0.002, dt=2e-5, decimation=1)
  netlist
    C = carrier(y=c, ${sync}f=5000, min=0, max=1${extra})
    P1 = probe(u=c, name='c')
    P2 = probe(u=tk, name='tk')
  end
end
`;
const ones = (a) => Array.from(a).flatMap((x, i) => (x > 0.5 ? [i] : []));

test('the sync pin is a pulse of one step at the start of each period, whatever the duty', async () => {
  for (const duty of [0.5, 0.2, 0, 1]) {
    const r = await run(carrier(`, duty=${duty}`));
    assert.deepEqual(ones(r.signals.tk).slice(0, 5), [0, 10, 20, 30, 40], `duty ${duty}`);
  }
});

test('without the pin there is no output, and the pin appears only with it', () => {
  const v = evlmView(carrier('', '').replace("    P2 = probe(u=tk, name='tk')\n", ''));
  assert.deepEqual(errors(v), []);
  const text = printEvlmModel(v.model).text;
  assert.ok(!/tickOut/.test(text) && !/sync=/.test(text));
  const w = evlmView(carrier());
  assert.match(printEvlmModel(w.model).text, /C = carrier\(y=c, sync=tk,/);
  assert.ok(!/tickOut/.test(printEvlmModel(w.model).text), 'the pin says it; the parameter is not written');
});

test('triggerPeriod: the sync pin of the carrier gives 1/f; the y pin does not', () => {
  assert.equal(triggerPeriod(['rising'], {type: 'carrier', sync: true, params: {f: 5000}}), 1 / 5000);
  assert.equal(triggerPeriod(['falling'], {type: 'carrier', sync: true, params: {f: 5000}}), 1 / 5000);
  assert.equal(triggerPeriod(['rising'], {type: 'carrier', sync: false, params: {f: 5000}}), null);
  assert.equal(triggerPeriod(['rising'], {type: 'carrier', sync: true, params: {f: 0}}), null);
});

// a ramp of 1000/s sampled by a zoh whose Ts (-1) comes from the tick: the output steps once per carrier period
const sampled = (fast = '') => `evlm 1
model m
  simulation = transient(tStop=0.002, dt=2e-5, decimation=1)
  netlist
    C = carrier(y=c, sync=tk, f=5000, min=0, max=1${fast})
    R = ramp(y=u1, slope=1000)
    S = acc(u=u1, clk=tk, y=out)
    P1 = probe(u=out, name='out')
    P2 = probe(u=tk, name='tk')
  end
  model acc
    ports
      u = input()
      clk = trigger(edge=rising)
      y = output()
    end
    netlist
      I = zoh(u=u, y=y, Ts=-1)
    end
  end
end
`;

test('a triggered subsystem takes its Ts from the carrier period: the output changes at each tick only', async () => {
  const r = await run(sampled());
  const out = Array.from(r.signals.out), ch = out.flatMap((x, i) => (i && x !== out[i - 1] ? [i] : []));
  assert.ok(ch.length >= 10);
  ch.forEach((i) => assert.equal(i % 10, 0, `changes at the tick (${i})`));
  assert.equal(ch[1] - ch[0], 10);
});

test('a carrier period shorter than two steps warns that the sync pulse has no edge', async () => {
  const logs = [];
  await run(sampled().replace('f=5000', 'f=30000'), logs);
  assert.ok(logs.some((l) => /C: o período da portadora .* menos de 2 passos de dt=0\.00002/.test(String(l?.message ?? l))), JSON.stringify(logs).slice(0, 400));
});

test('the example: the PI triggered by the tick regulates the output at the reference', async () => {
  const r = await run(readFileSync(new URL('../experiments/fast-sim/examples/buck-pi-sync.evlm', import.meta.url), 'utf8'));
  const vo = Array.from(r.signals.vo), late = vo.slice(-Math.floor(vo.length / 4));
  assert.ok(Math.min(...late) > 11.5 && Math.max(...late) < 12.5, `vo ${Math.min(...late)}..${Math.max(...late)}`);
});

test('the editor estimate: the carrier sync gives 1/f; a pulse with levels from a parameter is still periodic', async () => {
  const {estimateInheritedTs} = await import('../assets/js/fastsim/inherit-ts-estimate.js');
  const est = (s) => estimateInheritedTs(evlmView(s).model);
  const a = est(sampled());
  assert.deepEqual([a.get('S/I').Ts, a.get('S/I').error], [2e-4, undefined], 'carrier at 5 kHz: 200 us');
  const pulse = (lvl) => sampled().replace("C = carrier(y=c, sync=tk, f=5000, min=0, max=1)", `C = pulse(y=tk, f=5000, duty=0.5, ${lvl})`).replace('  netlist\n', `  parameters\n    Q = param(1)\n  end\n  netlist\n`);
  assert.equal(est(pulse('v2=1')).get('S/I').Ts, 2e-4, 'levels 0 and 1: periodic');
  assert.equal(est(pulse('v2=Q')).get('S/I').Ts, 2e-4, 'a resolvable parameter: periodic');
});

test('the sync pulse is on the step grid whatever the phase and the ratio period/dt: one pulse per period', async () => {
  // f = 5 kHz, dt = 20 us, phase 36 deg: the phases on the grid are never zero, the pulse must still come once per 10 steps
  const a = ones((await run(carrier(', phase=36'))).signals.tk);
  assert.ok(a.length >= 9); a.slice(1).forEach((x, i) => assert.equal(x - a[i], 10));
  // f = 30 kHz, dt = 10 us: a period of 3.33 steps; pulses alternate 3 and 4 steps, a pulse at 0 and one per period up to 200 us
  const text = carrier('', 'sync=tk, ').replace('f=5000', 'f=30000').replace('dt=2e-5', 'dt=1e-5').replace('tStop=0.002', 'tStop=0.0002');
  const b = ones((await run(text)).signals.tk), logs = [];
  await run(sampled().replace('f=5000', 'f=30000').replace('dt=2e-5', 'dt=1e-5'), logs);   // with a triggered subsystem the compiler says it
  assert.equal(b.length, 7, JSON.stringify(b));
  b.slice(1).forEach((x, i) => assert.ok([3, 4].includes(x - b[i]), JSON.stringify(b)));
  assert.ok(logs.some((l) => /não é múltiplo de dt/.test(String(l?.message ?? l))), JSON.stringify(logs).slice(0, 300));
  for (const duty of [0, 1]) { const c = ones((await run(carrier(`, phase=36, duty=${duty}`))).signals.tk); assert.ok(c.length >= 9); }
});

test('off-grid carriers run the triggered subsystem once per period: f = 4700 Hz, phase 10 deg, negative phase, duty 0/1, runAtStart', async () => {
  const cases = [', phase=10', ', phase=-30', ', duty=0', ', duty=1'];
  for (const extra of cases) {
    const r = await run(sampled(extra)), out = Array.from(r.signals.out);
    const ch = out.flatMap((x, i) => (i && x !== out[i - 1] ? [i] : []));
    assert.ok(ch.length >= 8, `${extra}: the subsystem runs (${ch.length} changes)`);
    assert.ok(out.at(-1) > 1, `${extra}: the sampled ramp advanced`);
  }
  const off = await run(sampled().replace('f=5000', 'f=4700')), o = Array.from(off.signals.out);
  const n = o.flatMap((x, i) => (i && x !== o[i - 1] ? [i] : [])).length;
  assert.ok(n >= 8 && o.at(-1) > 1, `f=4700: ${n} runs`);   // T = 212.77 us, about 9 periods in 2 ms
  const start = await run(sampled().replace('trigger(edge=rising)', 'trigger(edge=rising, runAtStart=true)'));
  assert.ok(Array.from(start.signals.out).some((x) => x > 1));
});

test('the sync level follows the nominal grid, not the cuts of another clock: the sampled values do not depend on an unrelated block', async () => {
  const model = (extra) => `evlm 1
model m
  simulation = transient(tStop=0.002, dt=2e-5, decimation=1, switchingEvents=true)
  netlist
    C = carrier(y=c, sync=tk, f=4700, phase=10, min=0, max=1)
    R = ramp(y=u1, slope=1000)
    SH = sample_hold(u=u1, trigger=tk, y=out, domain=continuous)
    P1 = probe(u=out, name='out')${extra}
  end
end
`;
  const without = Array.from((await run(model(''))).signals.out);
  const withCuts = Array.from((await run(model("\n    Z = sampler(u=u1, y=zz, Ts=13e-6)\n    P2 = probe(u=zz, name='zz')"))).signals.out);
  const vals = (a) => [...new Set(a.filter((x) => x > 0).map((x) => +x.toFixed(9)))];
  assert.ok(vals(without).length >= 8);
  assert.deepEqual(vals(withCuts), vals(without), 'same sampled values with and without the cuts');
});

test('both edges of the sync pulse follow the nominal grid, with or without the cuts of another clock (rising, falling)', async () => {
  const model = (edge, extra) => `evlm 1
model m
  simulation = transient(tStop=0.002, dt=2e-5, decimation=1, switchingEvents=true)
  netlist
    C = carrier(y=c, sync=tk, f=4700, phase=10, min=0, max=1)
    R = ramp(y=u1, slope=1000)
    SH = sample_hold(u=u1, trigger=tk, y=out, domain=continuous, edge='${edge}')
    P1 = probe(u=out, name='out')${extra}
  end
end
`;
  const cut = "\n    Z = sampler(u=u1, y=zz, Ts=13e-6)\n    P2 = probe(u=zz, name='zz')";
  const vals = (a) => [...new Set(Array.from(a).filter((x) => x > 0).map((x) => +x.toFixed(9)))];
  for (const edge of ['rising', 'falling']) {
    const a = vals((await run(model(edge, ''))).signals.out), b = vals((await run(model(edge, cut))).signals.out);
    assert.ok(a.length >= 8, edge);
    assert.deepEqual(b, a, `${edge}: same sampled values with and without the cuts`);
  }
});
