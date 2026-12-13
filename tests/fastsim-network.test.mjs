import test from 'node:test';
import assert from 'node:assert/strict';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { createInductionMotor, igbtConductionLoss, switchingEnergy } from '../assets/js/fastsim/devices.js';

const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-30);

test('RC charging matches analytic solution (exact ZOH)', () => {
  const R = 1e3, C = 1e-6, V = 5, dt = 1e-4;
  const net = createNetwork({ nodes: ['1', '2'], elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'R1', kind: 'R', a: '1', b: '2', value: R },
    { id: 'C1', kind: 'C', a: '2', b: '0', value: C }] });
  const st = net.stepper(dt), x = net.x0(), u = [V];
  for (let k = 1; k <= 50; k++) {
    st.step(x, u, []);
    assert.ok(rel(x[0], V * (1 - Math.exp(-k * dt / (R * C)))) < 1e-9);
  }
});

test('RL step response', () => {
  const R = 10, L = 1e-2, V = 5, dt = 1e-4;
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'R1', kind: 'R', a: '1', b: '2', value: R },
    { id: 'L1', kind: 'L', a: '2', b: '0', value: L }] });
  const st = net.stepper(dt), x = net.x0();
  for (let k = 1; k <= 40; k++) {
    st.step(x, [V], []);
    assert.ok(rel(x[0], V / R * (1 - Math.exp(-R * k * dt / L))) < 1e-9);
  }
});

test('series RLC underdamped vs analytic', () => {
  const R = 10, L = 1e-3, C = 1e-6, V = 10, dt = 2e-6;
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'R1', kind: 'R', a: '1', b: '2', value: R },
    { id: 'L1', kind: 'L', a: '2', b: '3', value: L },
    { id: 'C1', kind: 'C', a: '3', b: '0', value: C }] });
  assert.deepEqual(net.stateNames, ['i(L1)', 'v(C1)']);
  const al = R / (2 * L), wd = Math.sqrt(1 / (L * C) - al * al);
  const st = net.stepper(dt), x = net.x0();
  for (let k = 1; k <= 1000; k++) {
    st.step(x, [V], []);
    const t = k * dt;
    const vc = V * (1 - Math.exp(-al * t) * (Math.cos(wd * t) + al / wd * Math.sin(wd * t)));
    assert.ok(Math.abs(x[1] - vc) < 1e-9 * V, `k=${k}`);
  }
});

test('ideal switch toggling changes topology and cache counts hits', () => {
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'S1', kind: 'SW', a: '1', b: '2', ron: 1e-3, roff: 1e9 },
    { id: 'R1', kind: 'R', a: '2', b: '0', value: 10 }] });
  net.addProbe({ id: 'vr', type: 'v', a: '2', b: '0' });
  const st = net.stepper(1e-5), x = net.x0(), y = new Float64Array(net.ny);
  const iv = net.outputIndex('vr');
  st.step(x, [10], [1], y); assert.ok(Math.abs(y[iv] - 10 * 10 / 10.001) < 1e-6);
  st.step(x, [10], [0], y); assert.ok(Math.abs(y[iv]) < 1e-6);
  st.step(x, [10], [1], y); st.step(x, [10], [0], y);
  const s = st.stats();
  assert.equal(s.topologies, 2); assert.equal(s.cacheMisses, 2); assert.equal(s.cacheHits, 2);
});

test('half-wave rectifier with diode drop', () => {
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'D1', kind: 'D', a: '1', b: '2', ron: 1e-3, roff: 1e7, vf: 0.7 },
    { id: 'R1', kind: 'R', a: '2', b: '0', value: 100 }] });
  net.addProbe({ id: 'vo', type: 'v', a: '2', b: '0' });
  const dt = 1e-5, st = net.stepper(dt), x = net.x0(), y = new Float64Array(net.ny), iv = net.outputIndex('vo');
  let maxv = 0, minv = 0;
  for (let k = 0; k < 4000; k++) {
    const vin = 10 * Math.sin(2 * Math.PI * 50 * k * dt);
    st.step(x, [vin], [], y);
    if (vin > 2) assert.ok(Math.abs(y[iv] - (vin - 0.7)) < 0.15, `k=${k} vin=${vin} vo=${y[iv]}`);
    if (vin < -1) assert.ok(Math.abs(y[iv]) < 1e-3);
    maxv = Math.max(maxv, y[iv]); minv = Math.min(minv, y[iv]);
  }
  assert.ok(maxv > 9 && minv > -1e-3);
});

test('buck converter average output ~ D*Vin', () => {
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: 'in', b: '0', input: 0 },
    { id: 'S1', kind: 'SW', a: 'in', b: 'x', ron: 1e-2, roff: 1e7 },
    { id: 'D1', kind: 'D', a: '0', b: 'x', ron: 1e-2, roff: 1e7, vf: 0 },
    { id: 'L1', kind: 'L', a: 'x', b: 'out', value: 1e-3 },
    { id: 'C1', kind: 'C', a: 'out', b: '0', value: 100e-6 },
    { id: 'R1', kind: 'R', a: 'out', b: '0', value: 10 }] });
  const dt = 1e-6, fsw = 20e3, Dc = 0.5, st = net.stepper(dt), x = net.x0();
  const n = 20000; let sum = 0, cnt = 0;
  for (let k = 0; k < n; k++) {
    const ph = (k * dt * fsw) % 1;
    st.step(x, [100], [ph < Dc ? 1 : 0]);
    if (k >= n - 5000) { sum += x[1]; cnt++; }
  }
  assert.ok(Math.abs(sum / cnt - Dc * 100) / (Dc * 100) < 0.02, `avg=${sum / cnt}`);
  assert.ok(st.stats().topologies <= 4);
});

test('IGBTD element: gate on conducts, gate off blocks forward and freewheels reverse', () => {
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'T1', kind: 'IGBTD', a: '1', b: '2', ron: 1e-2, roff: 1e7, vf: 0.7 },
    { id: 'R1', kind: 'R', a: '2', b: '0', value: 10 }] });
  const st = net.stepper(1e-5), x = net.x0(), y = new Float64Array(net.ny), ii = net.outputIndex('T1.i');
  st.step(x, [10], [1], y); assert.ok(y[ii] > 0.99);
  st.step(x, [10], [0], y); assert.ok(Math.abs(y[ii]) < 1e-5);
  st.step(x, [-10], [0], y); assert.ok(y[ii] < -0.8);   // diodo conduz e→c
});

test('singular networks raise FASTSIM_SINGULAR', () => {
  const loop = { elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'V2', kind: 'V', a: '1', b: '0', input: 1 }] };
  assert.throws(() => createNetwork(loop).stepper(1e-3).step(new Float64Array(0), [1, 1], []), { code: 'FASTSIM_SINGULAR' });
  const cut = { elements: [
    { id: 'I1', kind: 'I', a: '0', b: '1', input: 0 },
    { id: 'L1', kind: 'L', a: '1', b: '0', value: 1e-3 },
    { id: 'L2', kind: 'L', a: '1', b: '2', value: 1e-3 }, { id: 'L3', kind: 'L', a: '2', b: '0', value: 1e-3 }] };
  assert.throws(() => createNetwork(cut).stepper(1e-3).step(new Float64Array(3), [1], []), { code: 'FASTSIM_SINGULAR' });
  // regularizado com rpar
  const ok = JSON.parse(JSON.stringify(cut)); for (const e of ok.elements) if (e.kind === 'L') e.rpar = 1e6;
  createNetwork(ok).stepper(1e-3).step(new Float64Array(3), [1], []);
});

test('mechanical analog: inertia + friction spin-down', () => {
  const J = 0.05, B = 0.02, dt = 1e-2;
  const net = createNetwork({ domain: 'mechanical', elements: [
    { id: 'J', kind: 'C', a: 'w', b: '0', value: J, v0: 100 },
    { id: 'B', kind: 'R', a: 'w', b: '0', value: 1 / B }] });
  const st = net.stepper(dt), x = net.x0();
  for (let k = 1; k <= 100; k++) { st.step(x, [], []); assert.ok(rel(x[0], 100 * Math.exp(-B / J * k * dt)) < 1e-9); }
});

test('thermal analog: RC step', () => {
  const Rth = 2, Cth = 5, P = 50, dt = 0.1;
  const net = createNetwork({ domain: 'thermal', elements: [
    { id: 'P', kind: 'I', a: '0', b: 'T', input: 0 },
    { id: 'Rth', kind: 'R', a: 'T', b: '0', value: Rth },
    { id: 'Cth', kind: 'C', a: 'T', b: '0', value: Cth }] });
  const st = net.stepper(dt), x = net.x0();
  for (let k = 1; k <= 100; k++) { st.step(x, [P], []); assert.ok(rel(x[0], P * Rth * (1 - Math.exp(-k * dt / (Rth * Cth)))) < 1e-9); }
});

test('IGBT loss helpers', () => {
  const p = { Vce0: 1, rce: 0.01, Vf: 0.8, rf: 0.02 };
  assert.deepEqual(igbtConductionLoss(10, p), { igbt: 10 * 1.1, diode: 0 });
  const d = igbtConductionLoss(-10, p);
  assert.equal(d.igbt, 0); assert.ok(Math.abs(d.diode - 10 * 1.0) < 1e-12);
  assert.equal(switchingEnergy('on', 300, 50, { Eon: 1e-3, Vref: 600, Iref: 100 }), 1e-3 * 0.5 * 0.5);
});

// ---------- motor de indução ----------
function runMotor({ wm, tEnd, dt = 2e-4 }) {
  const m = createInductionMotor({ Rs: 0.5, Rr: 0.4, Ls: 2.5e-3, Lr: 2.5e-3, Lm: 70e-3, p: 2 });
  const net = createNetwork({ elements: [
    ...['a', 'b', 'c'].map((ph, k) => ({ id: `V${ph}`, kind: 'V', a: ph, b: '0', input: k })),
    ...m.electricalElements('M', { a: 'a', b: 'b', c: 'c' }, 3)] });
  for (const ph of 'abc') net.addProbe({ id: `i${ph}`, type: 'i', element: `M_L${ph}` });
  const ii = ['ia', 'ib', 'ic'].map((n) => net.outputIndex(n));
  const st = net.stepper(dt), x = net.x0(), y = new Float64Array(net.ny), s = m.initialState();
  const Vp = 230 * Math.SQRT2 / Math.sqrt(3) * Math.sqrt(3) / Math.SQRT2 * 1; // 230 V de pico por fase
  const we = 2 * Math.PI * 50, u = new Float64Array(6);
  let Te = 0;
  for (let k = 0; k * dt < tEnd; k++) {
    const t = k * dt;
    for (let q = 0; q < 3; q++) u[q] = Vp * Math.cos(we * t - q * 2 * Math.PI / 3);
    const e = m.emf(s, wm); u[3] = e[0]; u[4] = e[1]; u[5] = e[2];
    st.step(x, u, [], y);
    const i = [y[ii[0]], y[ii[1]], y[ii[2]]];
    Te = m.torque(s, i);
    m.stepFlux(s, i, wm, dt);
  }
  return { Te, psi: Math.hypot(s.psia, s.psib), Vp, we, m };
}

test('induction motor at synchronous speed: no torque, flux ~ V/we', () => {
  const we = 2 * Math.PI * 50;
  const r = runMotor({ wm: we / 2, tEnd: 2 });
  // erro O(dt) pelo atraso de um passo da f.c.e.m.: < 3% do torque de rotor bloqueado (~47 N·m)
  assert.ok(Math.abs(r.Te) < 1.4, `Te=${r.Te}`);
  assert.ok(Math.abs(r.psi - r.Vp / we) / (r.Vp / we) < 0.1, `psi=${r.psi}`);
});

test('induction motor locked rotor: positive torque', () => {
  const r = runMotor({ wm: 0, tEnd: 0.5 });
  assert.ok(r.Te > 20, `Te=${r.Te}`);
});

test('switch iteration limit rejects inconsistent diodes, including event substeps', () => {
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'D1', kind: 'D', a: '1', b: '2', vf: 0.7, ron: 0.001, roff: 1e7 },
    { id: 'R1', kind: 'R', a: '2', b: '0', value: 100 },
    { id: 'S1', kind: 'SW', a: '3', b: '0', ron: 1, roff: 1e7 }] });
  net.addProbe({ id: 'vo', type: 'v', a: '2', b: '0' });
  for (const events of [null, [{ tau: 0.5e-5, switchIndex: 0, newState: 1 }]]) {
    for (const limit of [1, 2, 8]) {
      const st = net.stepper(1e-5, { maxSwitchIter: limit }), x = net.x0(), y = new Float64Array(net.ny);
      const run = () => events ? st.stepEvents(x, [10], [0], events, y) : st.step(x, [10], [0], y);
      if (limit === 1) assert.throws(run, (e) => e.code === 'FASTSIM_CONVERGENCE' && /D1.*tensão/.test(e.message) && (!events || /subpasso t=0/.test(e.message)));
      else { run(); assert.ok(Math.abs(y[net.outputIndex('vo')] - 9.3 * 100 / 100.001) < 1e-8); }
    }
  }
});

test('switch iteration limit rejects inconsistent NR segments', () => {
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'NR1', kind: 'NR', a: '1', b: '0', x: [0, 1, 2], y: [0, 1, 3] }] });
  const st = net.stepper(1e-3, { maxSwitchIter: 1 });
  assert.throws(() => st.step(net.x0(), [2], []), (e) => e.code === 'FASTSIM_CONVERGENCE' && /NR1.*segmento/.test(e.message));
  const st2 = net.stepper(1e-3, { maxSwitchIter: 2 });
  assert.equal(st2.step(net.x0(), [2], []).iterations, 2);
});

test('event reports the position of a later nonconvergent substep', () => {
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'S1', kind: 'SW', a: '1', b: '2', ron: 0.001, roff: 1e7 },
    { id: 'D1', kind: 'D', a: '2', b: '3', vf: 0.7, ron: 0.001, roff: 1e7 },
    { id: 'R2', kind: 'R', a: '2', b: '0', value: 100 },
    { id: 'R1', kind: 'R', a: '3', b: '0', value: 100 }] });
  const st = net.stepper(1e-5, { maxSwitchIter: 1 });
  assert.throws(() => st.stepEvents(net.x0(), [10], [0], [{ tau: 0.5e-5, switchIndex: 0, newState: 1 }]),
    (e) => e.code === 'FASTSIM_CONVERGENCE' && /D1/.test(e.message) && /subpasso t=0\.000005 s/.test(e.message));
});

test('diode crossing at a sampled boundary resolves the new topology without advancing twice', () => {
  const net = createNetwork({ elements: [
    { id: 'V', kind: 'V', a: 'in', b: '0', input: 0 },
    { id: 'R', kind: 'R', a: 'in', b: 'x', value: 100 },
    { id: 'C', kind: 'C', a: 'x', b: '0', value: 1e-5, v0: 0 },
    { id: 'D', kind: 'D', a: 'x', b: '0', vf: 0.7, ron: 1, roff: 1e7 }] });
  const dt = 0.001, x = net.x0(), y = new Float64Array(net.ny);
  const limited = net.stepper(dt, {maxSwitchIter: 1});
  assert.throws(() => limited.step(x, [2], [], y), e => e.code === 'FASTSIM_CONVERGENCE' && e.offset === dt);
  assert.equal(x[0], 0);
  const st = net.stepper(dt, {maxSwitchIter: 2});
  st.step(x, [2], [], y);
  const expected = 2 / 1.00001 * (1 - Math.exp(-1.00001));
  assert.ok(Math.abs(x[0] - expected) < 1e-10);
  assert.equal(st.diodeStates[0], 1);
  assert.ok(Math.abs(y[net.outputIndex('D.i')] - (expected - 0.7)) < 1e-10);
});
