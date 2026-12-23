// A published .evlm leaves out parameters equal to the default (docs/FAST-SIM.md, "Abrir por link"): a changed default would change it without a word.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { currentDefaults } from './helpers/fastsim-defaults.mjs';

test('no default of a run setting or of a component changed or went away', () => {
  const saved = JSON.parse(readFileSync(new URL('./fixtures/fastsim-defaults.json', import.meta.url), 'utf8')), now = JSON.parse(JSON.stringify(currentDefaults())), changed = [];
  const compare = (name, was, is) => { for (const [k, v] of Object.entries(was)) if (!is || !(k in is) || is[k] !== v) changed.push(`${name}.${k}: ${JSON.stringify(v)} -> ${is && k in is ? JSON.stringify(is[k]) : 'gone'}`); };
  compare('simulation', saved.simulation, now.simulation);
  for (const [type, params] of Object.entries(saved.components)) compare(type, params, now.components[type]);
  assert.deepEqual(changed, [], 'Models already published would change. If that is decided, run node scripts/update-fastsim-defaults.mjs and say it in the PR.');
  assert.ok(Object.keys(saved.components).length > 50);
});
