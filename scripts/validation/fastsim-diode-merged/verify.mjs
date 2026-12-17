import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => JSON.parse(readFileSync(new URL(name + '.json', import.meta.url)));
const rows = [0, 1].flatMap(i => read('matrix-final-' + i).results);
assert.equal(rows.length, 45);
const modes = ['off', 'fast', 'precise'];
const metrics = row => [...row.phaseRms, row.rmsPeriodMeanVab, row.speedFinal, row.torqueFinal, row.lossMeanW];
for (const mode of modes) {
  for (const dt of [10, 5, 2, 1, 0.5]) {
    const deltas = [];
    for (const roff of [1e7, 1e8, 1e9]) {
      const find = step => rows.find(r => r.mode === mode && r.roff === roff && r.dt === step);
      const row = find(dt);
      assert.ok(row);
      if (row.error) {
        assert.match(row.error, /falha ao localizar evento de Q[1-6]/);
        console.log(mode, dt, roff, row.error);
        continue;
      }
      assert.equal(row.stats.diodeLocalization, mode);
      assert.equal(row.stats.eventDivisions, 256);
      assert.equal(row.stats.steps, 1e6 / dt);
      assert.ok([...metrics(row), row.meanVab].every(Number.isFinite));
      const reference = metrics(find(0.5));
      const delta = metrics(row).map((x, i) => Math.abs(x - reference[i]));
      deltas.push([Math.max(...delta.slice(0, 3)), ...delta.slice(3)]);
    }
    const maxima = deltas[0]?.map((_, i) => Math.max(...deltas.map(d => d[i])).toPrecision(4));
    console.log(mode, dt, deltas.length, maxima);
  }
}
const runs = read('benchmark').runs;
assert.equal(runs.length, 12);
assert.ok(runs.every(r => !r.error && r.finite && r.samples === 10001));
const energy = read('energy-results').results;
assert.equal(energy.length, 6);
for (const r of energy) {
  assert.ok(Math.abs(r.seconds - 0.02) < 1e-12);
  assert.ok(Math.abs(r.dc_J - r.ac_pole_J - r.device_terminal_J - r.residual_J) < 1e-13);
}
for (const r of read('diagnosis')) {
  assert.ok(rows.some(x => x.dt === r.dtUs && x.roff === r.roff && x.error === 'Error: ' + r.baseline.message));
  assert.equal(r.instrumented.diagnostic.reason, 'no-representable-interior');
  assert.equal(r.baseline.code, 'DIODE_REFINEMENT_FAILED');
  assert.equal(r.baseline.message, r.instrumented.message);
  assert.equal(r.baseline.time, r.instrumented.time);
}
const events = read('boundaries');
for (const mode of ['fast','precise']) for (const id of ['Q1','Q2']) {
  for (const [step, div] of [[1,256],[1,1024],[0.5,256]]) {
    const found = events.filter(e => e.localization === mode && e.id === id && e.stepUs === step && e.divisions === div);
    assert.equal(found.length, 1);
    const e = found[0];
    assert.deepEqual(e.gates.slice(0,2), [0,0]);
    assert.ok([e.time,...e.ia,...e.vab].every(Number.isFinite));
  }
}
const references = read('reference-results');
assert.equal(references.length, 16);
for (const e of events) {
  const q1 = e.id === 'Q1';
  const start = q1 ? 0.601641 : 0.601759;
  const threshold = (q1 ? -602 : 602) * 1e-9;
  const tolerances = e.stepUs === 1 && e.divisions === 256 ? [1e-10, 1e-12] : [1e-12];
  for (const tol of tolerances) {
    const ref = references.filter(r => r.diode_localization === e.localization &&
      r.step_us === e.stepUs && r.divisions === e.divisions &&
      r.window_start_s === start && r.tolerance === tol);
    assert.equal(ref.length, 1);
    const sides = ref[0].reference_rows_first_us.filter(row =>
      row.Ha === 0 && row.La === 0 && Math.abs(row.ia - threshold) < 1e-10);
    assert.ok(sides.length >= 2);
    const left = sides[0], right = sides.at(-1);
    assert.ok(Math.abs(right.time - left.time) < 1e-14);
    const deltaPs = (e.time - start - left.time) * 1e12;
    console.log(e.stepUs, e.divisions, e.localization, e.id, tol,
      'dt_ps', deltaPs.toFixed(4), 'dV_before_mV', ((e.vab[0] - left.vab)*1000).toFixed(6),
      'dV_after_mV', ((e.vab[1] - right.vab)*1000).toFixed(6));
  }
}
