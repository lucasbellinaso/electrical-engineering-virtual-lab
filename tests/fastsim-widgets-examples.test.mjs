// Examples of the interactive panels (category `widgets`): each one runs, and the recorded scenario drives the circuit to values known by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeLoader} from './helpers/harness.mjs';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {createTimedReplay} from '../assets/js/editor/widgets/command-queue.js';
import {scenarioCommands} from '../assets/js/editor/domains/fastsim-widgets.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsw-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const example = (id) => {
  const view = evlmView(readFileSync(new URL(`../experiments/fast-sim/${EXAMPLES.find((e) => e.id === id).path}`, import.meta.url), 'utf8'));
  assert.ok(view.ok, id);
  return view.model;
};
/** The run of the recorded scenario, with a function that gives the samples of a signal inside [from, to). */
async function recorded(id) {
  const m = example(id), {commands, missing} = scenarioCommands(m.scenarios[0].commands, m.diagram.components);
  assert.deepEqual(missing, [], 'every recorded command has its widget');
  const r = await runModel(m, {}, {loader, commands: createTimedReplay(commands)});
  assert.equal(r.inputLog.length, commands.length); assert.equal(r.inputRefused ?? 0, 0);
  return {r, during: (name, from, to) => [...r.signals[name]].filter((_, k) => r.t[k] >= from && r.t[k] < to)};
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, expected ${b} within ${tol}`);

test('widgets-xy: a circle, an ellipse with phase b at half amplitude, and the ripple of the 5th harmonic', async () => {
  const {during} = await recorded('widgets-xy');
  const radius = (from, to) => { const y = during('XY.y', from, to); return during('XY.x', from, to).map((x, k) => Math.hypot(x, y[k])); };
  const range = (a) => [a.reduce((m, v) => Math.min(m, v), Infinity), a.reduce((m, v) => Math.max(m, v), -Infinity)];
  const [c0, c1] = range(radius(0.001, 0.099));
  near(c0, 1, 1e-6, 'circle, smallest radius'); near(c1, 1, 1e-6, 'circle, largest radius');
  // phase b at 1/2: positive sequence (1 + 1/2 + 1)/3 = 5/6 and negative sequence of magnitude |1 + a/2 + a^2|/3 = 1/6
  const [e0, e1] = range(radius(0.101, 0.199));
  near(e0, 5 / 6 - 1 / 6, 1e-3, 'ellipse, minor semi-axis'); near(e1, 5 / 6 + 1 / 6, 1e-3, 'ellipse, major semi-axis');
  // the 5th harmonic is of negative sequence, amplitude 0.2: the radius goes from 0.8 to 1.2
  const [h0, h1] = range(radius(0.251, 0.4));
  near(h0, 0.8, 1e-3, '5th harmonic, smallest radius'); near(h1, 1.2, 1e-3, '5th harmonic, largest radius');
});
