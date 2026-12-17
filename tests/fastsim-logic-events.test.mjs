// Instantes exatos através do `logic` e no salto do dente de serra (docs/FAST-SIM.md, "Eventos de comutação").
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsle-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const T = 1e-5;
/** Period mean (T) of the voltage at node `p`, asked on a voltmeter: the series `analysis_VM_mean`. */
const VM = (p) => C('VM', 'voltmeter', { p, n: '0', v: 'vm' }, { analysisMean: true, analysisPeriod: String(T) });

/** Média por período da tensão no resistor de uma chave comandada por `g`: é a razão cíclica de `g`. */
async function duty(blocks) {
  const components = [C('G', 'ground', { p: '0' }), C('V', 'vdc', { p: 'in', n: '0' }, { V: '1' }),
    C('S', 'switch', { p: 'in', n: 'out', g: 'g' }, { Ron: 1e-6, Roff: 1e9 }), C('R', 'resistor', { p: 'out', n: '0' }, { R: '10' }), VM('out'),
    C('SAW', 'carrier', { y: 'saw' }, { f: '100e3', min: '0', max: '1', duty: '1' }), C('P', 'probe', { u: 'saw' }, { name: 'saw' }), ...blocks];
  const r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components },
    simulation: { tStop: 20 * T, dt: T / 37, decimation: 1, switchingEvents: true } }, {}, { loader });
  const v = r.signals[Object.keys(r.signals).find((k) => /_mean$/.test(k))];
  return Array.from(v.length === 1 ? v[0] : v).slice(-5);
}
const K = (id, net, value) => C(id, 'constant', { y: net }, { value: String(value) });
const cmp = (id, y, b, op) => C(id, 'compare', { a: 'saw', b, y }, { op });
const near = (list, expected) => list.forEach((x) => assert.ok(Math.abs(x - expected) < 1e-3, `${x} vs ${expected}`));

test('comparador contra dente de serra: o salto não desloca a borda', async () => {
  near(await duty([K('H', 'h', 0.5), cmp('A', 'g', 'h', '<')]), 0.5);
  near(await duty([K('D', 'd', 0.31), cmp('A', 'g', 'd', '>=')]), 0.69);
});

test('logic mantém o instante exato: defasagem por dois comparadores e AND', async () => {
  for (const d of [0.013, 0.137, 0.31]) {
    // chave ligada só enquanto a janela defasada e a NOT da janela em fase se sobrepõem: a razão cíclica é d
    near(await duty([K('D', 'd', d), K('H', 'h', 0.5), K('DH', 'dh', d + 0.5),
      cmp('A', 'ca', 'd', '>='), cmp('B', 'cb', 'dh', '<'), C('L', 'logic', { u1: 'ca', u2: 'cb', y: 'w' }, { op: 'and' }),
      cmp('P1', 'p', 'h', '<'), C('N', 'not', { u: 'p', y: 'np' }), C('L2', 'logic', { u1: 'np', u2: 'w', y: 'g' }, { op: 'nor' })]), d);
  }
});
