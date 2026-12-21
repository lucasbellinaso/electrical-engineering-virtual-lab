// Terminal current of the inductor with a parallel resistance (docs/validation/fastsim-componentes.md, item 4): the state/ideal-branch current iL
// (probe `<id>.i`, unchanged) differs from the current at the terminal, iTerminal = iL + vL/Rpar (output `<id>.iTerminal`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNetwork } from '../assets/js/fastsim/network.js';

const probed = (net) => { net.addProbe({ id: 'L1.i', type: 'i', element: 'L1' }); net.addProbe({ id: 'AM.i', type: 'i', element: 'AM' }); return net; };
// V -> series ammeter (0 V source) -> DCR -> inductor to ground. The ammeter reads the terminal current of the whole component.
const build = ({ rser = 0, rpar, i0 = 0, flip = false }) => probed(createNetwork({ elements: [
  { id: 'V1', kind: 'V', a: 'a', b: '0', input: 0 },
  { id: 'AM', kind: 'V', a: 'a', b: 'm', gain: 0, input: 1 },
  ...(rser > 0 ? [{ id: 'Rs', kind: 'R', a: 'm', b: 'x', value: rser }] : []),
  flip ? { id: 'L1', kind: 'L', a: '0', b: rser > 0 ? 'x' : 'm', value: 1e-3, i0, ...(rpar ? { rpar } : {}) }
       : { id: 'L1', kind: 'L', a: rser > 0 ? 'x' : 'm', b: '0', value: 1e-3, i0, ...(rpar ? { rpar } : {}) }] }));

test('10 V on an inductor with Rpar = 10 Ω, iL(0) = 0: the state probe reads 0 A, the terminal current 1 A (the source current)', () => {
  const net = build({ rpar: 10 }), st = net.stepper(1e-9), x = net.x0(), y = new Float64Array(net.ny);
  st.step(x, [10, 0], [], y);
  assert.ok(Math.abs(y[net.outputIndex('L1.i')]) < 1e-4, `iL ${y[net.outputIndex('L1.i')]}`);
  assert.ok(Math.abs(y[net.outputIndex('L1.iTerminal')] - 1) < 1e-4, `iTerminal ${y[net.outputIndex('L1.iTerminal')]}`);
  assert.ok(Math.abs(y[net.outputIndex('AM.i')] - y[net.outputIndex('L1.iTerminal')]) < 1e-9);
});

test('iTerminal equals the series ammeter at every step: DCR, initial current, reversed polarity, Rpar disabled', () => {
  const cases = [{ rpar: 10 }, { rpar: 10, rser: 0.5, i0: 2 }, { rpar: 4, rser: 1, i0: -3, flip: true }, { rpar: 0, rser: 1, i0: 1 }, { i0: 0.5 }];
  for (const c of cases) {
    const net = build(c), dt = 2e-5, st = net.stepper(dt), x = net.x0(), y = new Float64Array(net.ny);
    const it = net.outputIndex('L1.iTerminal'), il = net.outputIndex('L1.i'), am = net.outputIndex('AM.i');
    for (let k = 0; k < 400; k++) {
      st.step(x, [k < 200 ? 10 : -4, 0], [], y);
      const ref = c.flip ? -y[am] : y[am];   // flipped: the element current runs a -> b = ground -> node, against the ammeter
      assert.ok(Math.abs(y[it] - ref) <= 1e-9 * (1 + Math.abs(ref)), `${JSON.stringify(c)} step ${k}: ${y[it]} vs ${ref}`);
      if (!c.rpar) assert.equal(y[it], y[il], 'without Rpar iTerminal = iL');
    }
  }
});

test('power balance: terminal power = d(L iL²/2)/dt + vL²/Rpar + DCR dissipation', () => {
  const L = 1e-3, rpar = 10, rser = 0.5, dt = 1e-6, net = build({ rpar, rser, i0: 1 }), st = net.stepper(dt), x = net.x0(), y = new Float64Array(net.ny);
  const it = net.outputIndex('L1.iTerminal');
  let e0 = 0.5 * L * x[0] ** 2, pin = 0, pr = 0, prs = 0;
  const vv = 10;
  for (let k = 0; k < 2000; k++) {
    st.step(x, [vv, 0], [], y);
    const iT = y[it], vl = vv - rser * iT;      // voltage across the inductor branch: source minus DCR drop
    pin += vv * iT * dt; pr += (vl * vl / rpar) * dt; prs += rser * iT * iT * dt;
  }
  const dE = 0.5 * L * x[0] ** 2 - e0;
  assert.ok(Math.abs(pin - (dE + pr + prs)) / pin < 5e-3, `in ${pin} vs ${dE + pr + prs}`);
});
