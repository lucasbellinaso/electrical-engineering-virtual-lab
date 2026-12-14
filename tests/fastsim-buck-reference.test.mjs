import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fs-buck-'));
let seq = 0;
const loader = (code) => {
  const path = join(dir, `m${seq++}.mjs`);
  writeFileSync(path, code);
  return import(pathToFileURL(path).href);
};
test.after(() => rmSync(dir, { recursive: true, force: true }));

// SI units. An asynchronous buck with an ideal PWM command, starting at iL = vC = 0.
const vin = 48, duty = 0.37, period = 100e-6, inductance = 100e-6, capacitance = 220e-6;
const onTime = duty * period, offTime = period - onTime;
const dt = 0.5e-6, cycles = 160, samplesPerCycle = Math.round(period / dt);
// Both gate edges fall on the main grid. The diode extinction need not fall on that grid.

function buckModel(resistance) {
  const part = (id, type, ports, params = {}) => ({ id, type, ports, params });
  const semiconductor = { Ron: 1e-6, Roff: 1e7 };
  return {
    format: 'eevl-fastsim-model',
    version: 1,
    netlist: { components: [
      part('Vin', 'vdc', { p: 'in', n: '0' }, { V: vin }),
      part('Gate', 'pulse', { y: 'gate' }, { timing: 'freq', v1: 0, v2: 1, td: 0, f: 1 / period, duty }),
      part('S', 'switch', { p: 'in', n: 'sw', g: 'gate' }, semiconductor),
      part('D', 'diode', { a: '0', k: 'sw' }, { ...semiconductor, Vf: 0 }),
      part('L', 'inductor', { p: 'sw', n: 'sense' }, { L: inductance, i0: 0 }),
      part('C', 'capacitor', { p: 'out', n: '0' }, { C: capacitance, v0: 0 }),
      part('R', 'resistor', { p: 'out', n: '0' }, { R: resistance }),
      part('AM', 'ammeter', { p: 'sense', n: 'out', i: 'iL' }),
      part('VM', 'voltmeter', { p: 'out', n: '0', v: 'vC' }),
      part('PI', 'probe', { u: 'iL' }, { name: 'iL' }),
      part('PV', 'probe', { u: 'vC' }, { name: 'vC' }),
    ] },
    simulation: { dt, tStop: cycles * period, decimation: 1, switchingEvents: true, eventQuant: 1 / 256 },
  };
}

// Independent ideal reference. During conduction, L·i' = vs − v and C·v' = i − v/R.
// Therefore v − vs is an exponentially damped sinusoid and i = C·v' + v/R.
// Once the freewheel current reaches zero, the load discharges the capacitor alone.
function referenceCycle(resistance, initial) {
  const alpha = 1 / (2 * resistance * capacitance);
  const omega = Math.sqrt(1 / (inductance * capacitance) - alpha ** 2);
  function conducting({ i, v }, input) {
    const a = v - input;
    const b = ((i - v / resistance) / capacitance + alpha * a) / omega;
    return (t) => {
      const sin = Math.sin(omega * t), cos = Math.cos(omega * t);
      const decay = Math.exp(-alpha * t);
      const delta = a * cos + b * sin;
      const voltage = input + decay * delta;
      const dv = decay * (omega * (b * cos - a * sin) - alpha * delta);
      return { i: capacitance * dv + voltage / resistance, v: voltage };
    };
  }

  const on = conducting(initial, vin);
  const freewheel = conducting(on(onTime), 0);
  let extinction = Infinity;
  // In this fixture the positive capacitor voltage makes freewheel current strictly decrease up to its first zero.
  if (freewheel(offTime).i <= 0) {
    let lo = 0, hi = offTime;
    for (let iter = 0; iter < 48; iter++) {
      const mid = (lo + hi) / 2;
      if (freewheel(mid).i > 0) lo = mid;
      else hi = mid;
    }
    extinction = onTime + (lo + hi) / 2;
  }
  const extinctionVoltage = Number.isFinite(extinction) ? freewheel(extinction - onTime).v : 0;
  const sample = (phase) => {
    if (phase <= onTime) return on(phase);
    if (phase < extinction) return freewheel(phase - onTime);
    return { i: 0, v: extinctionVoltage * Math.exp(-(phase - extinction) / (resistance * capacitance)) };
  };
  return { sample, extinction };
}

for (const [resistance, expectedMode] of [[2, 'CCM'], [3.3, 'DCM'], [8, 'DCM']]) {
  test(`Buck a ${resistance} Ω (${expectedMode}): tensão, corrente e extinção contra solução ideal`, async (t) => {
    const result = await runModel(buckModel(resistance), {}, { loader });
    let initial = { i: 0, v: 0 };
    let maxVoltageError = 0, maxCurrentError = 0;
    let extinction;
    const { iL, vC } = result.signals;
    assert.equal(result.t.length, cycles * samplesPerCycle + 1);
    assert.equal(result.stats.eventDivisions, 256);
    for (let cycle = 0; cycle < cycles; cycle++) {
      const reference = referenceCycle(resistance, initial);
      const start = cycle * samplesPerCycle;
      for (let n = 0; n < samplesPerCycle; n++) {
        const index = start + n;
        assert.ok(Math.abs(result.t[index] - index * dt) < 1e-12, `t[${index}]=${result.t[index]}`);
        const { i, v } = reference.sample(n * dt);
        maxVoltageError = Math.max(maxVoltageError, Math.abs(vC[index] - v));
        maxCurrentError = Math.max(maxCurrentError, Math.abs(iL[index] - i));
      }
      initial = reference.sample(period);
      extinction = reference.extinction;
    }
    t.diagnostic(`erro máximo vC=${maxVoltageError.toExponential(4)} V, iL=${maxCurrentError.toExponential(4)} A`);
    assert.ok(maxVoltageError < 2e-4, `erro de tensão: ${maxVoltageError} V`);
    assert.ok(maxCurrentError < 2e-3, `erro de corrente: ${maxCurrentError} A`);

    const finalStart = (cycles - 1) * samplesPerCycle;
    const lastCurrent = iL.slice(finalStart, finalStart + samplesPerCycle);
    const lastVoltage = vC.slice(finalStart, finalStart + samplesPerCycle);
    const averageVoltage = lastVoltage.reduce((sum, value) => sum + value, 0) / samplesPerCycle;
    // Limite de ondulação pequena e ganho de regime. Erickson e Maksimović, Fundamentals
    // of Power Electronics, cap. 5, p. 19: https://ieee.li/pdf/introduction_to_power_electronics/chapter_05.pdf#page=19
    const k = 2 * inductance / (resistance * period);
    const gain = k >= 1 - duty ? duty : 2 / (1 + Math.sqrt(1 + 4 * k / duty ** 2));
    t.diagnostic(`Vout médio=${averageVoltage.toFixed(5)} V, aproximação=${(vin * gain).toFixed(5)} V`);
    assert.ok(Math.abs(averageVoltage - vin * gain) < 0.1);
    if (expectedMode === 'CCM') {
      assert.equal(extinction, Infinity);
      assert.ok(Math.min(...lastCurrent) > 0.5);
    } else {
      assert.ok(extinction > onTime && extinction < period);
      const firstZero = lastCurrent.findIndex((current, n) => n * dt > onTime && Math.abs(current) < 1e-4);
      t.diagnostic(`extinção analítica=${(extinction * 1e6).toFixed(4)} µs, primeira amostra em zero=${(firstZero * dt * 1e6).toFixed(4)} µs`);
      // The output is sampled, so the first zero sample must be within one dt of the root.
      assert.ok(firstZero >= 0 && Math.abs(firstZero * dt - extinction) <= dt);
      assert.ok(lastCurrent.slice(firstZero).every((current) => Math.abs(current) < 1e-4));
      assert.ok(result.stats.diodeSplits > cycles / 2);
    }
  });
}
