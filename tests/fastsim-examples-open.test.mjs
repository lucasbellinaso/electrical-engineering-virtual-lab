// The examples open protected (docs/FAST-SIM.md, "Modo protegido") with every parameter of the main model released: the reader changes values, not the circuit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXAMPLES } from '../experiments/fast-sim/examples.js';
import { checkModel } from '../experiments/fast-sim/model-core.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';

for (const ex of EXAMPLES) test(`${ex.id}: every parameter is released, and the run settings are not`, () => {
  const text = readFileSync(new URL(`../experiments/fast-sim/${ex.path}`, import.meta.url), 'utf8');
  const r = checkModel(ex.format === 'text' ? createEvlmDocument(text).view.model : JSON.parse(text));
  assert.ok(r.ok, r.message);
  assert.deepEqual(Object.entries(r.model.parameters).filter(([, p]) => p.open !== true).map(([k]) => k), []);
  assert.notEqual(r.model.simulation.open, true);
});
