// PWM com portadora interna e até 3 entradas (docs/FAST-SIM.md, `pwm`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { portSpecs } from '../assets/js/fastsim/model.js';
import { fromJSON } from '../assets/js/editor/document.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fspwm-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const T = 1e-5;
/** Period mean (T) of the voltage at node `p`, asked on a voltmeter: the series `analysis_VM_mean`. */
const VM = (p) => C('VM', 'voltmeter', { p, n: '0', v: 'vm' }, { analysisMean: true, analysisPeriod: String(T) });

/** Razão cíclica da saída `pin` de um PWM de três entradas, medida numa chave com resistor. */
async function duty(carrier, pin) {
  const r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: [
    C('G', 'ground', { p: '0' }), C('V', 'vdc', { p: 'in', n: '0' }, { V: '1' }),
    C('S', 'switch', { p: 'in', n: 'o', g: pin }, { Ron: 1e-6, Roff: 1e9 }), C('R', 'resistor', { p: 'o', n: '0' }, { R: '10' }), VM('o'),
    C('A', 'constant', { y: 'a' }, { value: '-0.5' }), C('B', 'constant', { y: 'b' }, { value: '0' }), C('D', 'constant', { y: 'c' }, { value: '0.4' }),
    C('P', 'probe', { u: 'a' }, { name: 'a' }),
    C('W', 'pwm', { m: 'a', m2: 'b', m3: 'c', g: 'g', gn: 'gn', g2: 'g2', g2n: 'g2n', g3: 'g3', g3n: 'g3n' }, { n: 3, carrier, f: '100e3' })] },
    simulation: { tStop: 20 * T, dt: T / 37, decimation: 1, switchingEvents: true } }, {}, { loader });
  const v = r.signals[Object.keys(r.signals).find((k) => /_mean$/.test(k))];
  return Array.from(v.length === 1 ? v[0] : v).slice(-5);
}
const near = (list, x) => list.forEach((v) => assert.ok(Math.abs(v - x) < 1e-3, `${v} vs ${x}`));

for (const carrier of ['triangle', 'sawtooth']) {
  test(`pwm de três entradas, portadora interna ${carrier}: um par por entrada`, async () => {
    for (const [pin, d] of [['g', 0.25], ['gn', 0.75], ['g2', 0.5], ['g2n', 0.5], ['g3', 0.7], ['g3n', 0.3]]) near(await duty(carrier, pin), d);
  });
}

test('pinos: a portadora externa tem o pino c; a interna não; n define os pares', () => {
  const ids = (p) => portSpecs('pwm', p).map((x) => x.id);
  assert.deepEqual(ids({ n: 1, carrier: 'external' }), ['m', 'c', 'g', 'gn']);
  assert.deepEqual(ids({ n: 3, carrier: 'sawtooth' }), ['m', 'm2', 'm3', 'g', 'gn', 'g2', 'g2n', 'g3', 'g3n']);
});

test('arquivo salvo sem `carrier` abre com portadora externa', () => {
  const registry = createFastSimRegistry({});
  const file = JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/buck-submodel.json', import.meta.url), 'utf8'));
  const find = (o) => { if (o && typeof o === 'object') { if (Array.isArray(o.components) && o.wires && o.components.some((c) => c.type === 'pwm')) return o; for (const v of Object.values(o)) { const d = find(v); if (d) return d; } } return null; };
  const diagram = find(file);
  delete diagram.components.find((c) => c.type === 'pwm').params.carrier;   // como os arquivos salvos antes do parâmetro
  const { state } = fromJSON(diagram, createFastSimRegistry(file.submodels ?? file.lib ?? {}));
  assert.equal(state.components.find((c) => c.type === 'pwm').params.carrier, 'external');
});
