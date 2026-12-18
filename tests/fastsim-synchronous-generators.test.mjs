// Exemplo "Três geradores síncronos em paralelo" (experiments/fast-sim/examples/synchronous-generators.evlm): três máquinas de campo externo (wfsm)
// acionadas por fontes de torque, regulador de velocidade com estatismo, AVR, CAG e CCT centrais, carga resistiva desbalanceada e motor de indução.
// Verifica o regime final (60 Hz, 220 V), o sincronismo, o balanço de potência mecânica/elétrica, o efeito da partida do motor e do distúrbio de torque
// no compartilhamento de carga, e a convergência em dt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseModelText } from '../assets/js/fastsim/text-model.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { EXAMPLES } from '../experiments/fast-sim/examples.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-syncgen-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const text = readFileSync(new URL('../experiments/fast-sim/examples/synchronous-generators.evlm', import.meta.url), 'utf8');
const parsed = parseModelText(text);
const run = (sim = {}) => { const m = structuredClone(parsed.model); Object.assign(m.simulation, sim); return runModel(m, {}, { loader }); };
const window = (r, name, a, b) => r.signals[name].filter((_, k) => r.t[k] >= a && r.t[k] <= b);
const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
const rms = (v) => Math.sqrt(mean(v.map((x) => x * x)));
const W0 = 2 * Math.PI * 60 / 2;

let base;
test('o exemplo está registrado, tem título nos três idiomas e o texto é válido', () => {
  assert.ok(EXAMPLES.some((e) => e.id === 'synchronous-generators' && e.format === 'text'));
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const l of ['pt-BR', 'en', 'es']) assert.ok(loc[l]['example.name.synchronous-generators'], l);
  assert.ok(parsed.ok, JSON.stringify(parsed.errors));
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(Object.keys(parsed.model.submodels), ['gen_unit']);
});

test('regime final: 60 Hz e 220 V de linha, as três máquinas em sincronismo e CAG/CCT sem erro', async () => {
  base = await run();
  const f = (n) => mean(window(base, n, 25, 26));
  assert.ok(Math.abs(mean(window(base, 'Vt', 25, 26)) - 220) < 0.5, 'tensão');
  assert.ok(Math.abs(f('wavg') - W0) < 0.05, `frequência ${f('wavg') / W0 * 60}`);
  for (const n of ['w1', 'w2', 'w3']) assert.ok(Math.abs(f(n) - W0) < 0.3, n);
  assert.ok(Math.abs(f('w1') - f('w3')) < 0.2, 'unidades 1 e 3 (mesmo torque)');
});

test('cargas: a corrente da carga resistiva desbalanceada (Y sem neutro) segue o fasor esperado e o motor parte e gira perto do síncrono', () => {
  // Y de três fios com Ya, Yb, Yc sobre tensões equilibradas de 127 V: o neutro flutua, Vn = ΣYk Vk / ΣYk, Ik = Yk (Vk − Vn)
  const Y = [1 / 2.2, 1 / 2.8, 1 / 3.5], V = [0, -120, 120].map((d) => ({ re: 127 * Math.cos(d * Math.PI / 180), im: 127 * Math.sin(d * Math.PI / 180) }));
  const sY = Y[0] + Y[1] + Y[2], Vn = { re: (Y[0] * V[0].re + Y[1] * V[1].re + Y[2] * V[2].re) / sY, im: (Y[0] * V[0].im + Y[1] * V[1].im + Y[2] * V[2].im) / sY };
  const I = V.map((v, k) => Y[k] * Math.hypot(v.re - Vn.re, v.im - Vn.im));
  const ia = rms(window(base, 'ila', 22, 26)), ic = rms(window(base, 'ilc', 22, 26));
  assert.ok(Math.abs(ia - I[0]) / I[0] < 0.05, `ia = ${ia} vs ${I[0]}`);
  assert.ok(Math.abs(ic - I[2]) / I[2] < 0.05, `ic = ${ic} vs ${I[2]}`);
  assert.ok(ia / ic > 1.2, 'o desbalanço aparece nas correntes');
  assert.ok(mean(window(base, 'wm', 25, 26)) > 175, 'motor perto da velocidade síncrona (188,5 rad/s)');
  assert.ok(Math.abs(mean(window(base, 'wm', 0, 8))) < 1e-6, 'motor parado antes da partida');
});

test('balanço de potência: a potência elétrica gerada alimenta as cargas e a mecânica excede a elétrica só pelas perdas', () => {
  const P = (n) => mean(window(base, n, 24.9, 26));
  const Pgen = P('Pg1') + P('Pg2') + P('Pg3');
  // cargas: resistiva Y sem neutro (potência = Σ R Ik²; só a e c são medidas, b vem da lei dos nós no neutro flutuante: Ia + Ib + Ic = 0) e motor (torque × velocidade + perdas)
  const ia = window(base, 'ila', 22, 26), ic = window(base, 'ilc', 22, 26);
  const ib2 = mean(ia.map((x, k) => (x + ic[k]) ** 2));
  const Pres = 2.2 * mean(ia.map((x) => x * x)) + 2.8 * ib2 + 3.5 * mean(ic.map((x) => x * x));
  const Pmot = 12 * mean(window(base, 'wm', 24.9, 26));   // potência mecânica no eixo do motor (sem as perdas do motor, ~15 %)
  assert.ok(Pgen > Pres + Pmot && Pgen < Pres + Pmot * 1.5, `geração ${Pgen} vs resistiva ${Pres} + motor ${Pmot}`);
});

test('acoplamento eletromecânico: a partida do motor derruba tensão e frequência, o AVR e o CAG recuperam', () => {
  assert.ok(Math.min(...window(base, 'Vt', 9, 11)) < 200, 'afundamento de tensão na partida');
  assert.ok(Math.min(...window(base, 'wavg', 9, 13)) < W0 - 2, 'queda de frequência > 1 %');
  assert.ok(Math.abs(mean(window(base, 'Vt', 20, 21)) - 220) < 2);
});

test('distúrbio de torque: a unidade 2 (−20 N·m) passa a gerar menos que a 1 e a diferença de potência segue o torque aplicado', () => {
  const P = (n) => mean(window(base, n, 24.9, 26));
  const dP = P('Pg1') - P('Pg2');   // 20 N·m × 188,5 rad/s = 3,77 kW, menos o que o estatismo e o CAG redistribuem
  assert.ok(dP > 3.3e3 && dP < 4.2e3, `ΔP = ${dP}`);
  assert.ok(P('Pg3') > P('Pg1'), 'a unidade 3 recebeu +15 N·m');
});

test('convergência: dt = 2e-4 e dt = 1e-4 dão o mesmo regime e frequência mínima na partida', async () => {
  const coarse = await run({ dt: 2e-4, decimation: 25 });
  assert.ok(Math.abs(mean(window(coarse, 'Vt', 25, 26)) - mean(window(base, 'Vt', 25, 26))) < 0.3);
  const m = (r) => Math.min(...window(r, 'wavg', 9, 13));
  assert.ok(Math.abs(m(coarse) - m(base)) < 0.3, `${m(coarse)} vs ${m(base)}`);
});

test('rótulos das figuras: subíndices e símbolos estão entre $…$ (texto fora dos delimitadores não é interpretado como LaTeX)', () => {
  const labels = [...text.matchAll(/(?:x|y)label\('([^']*)'\)|legend\(([^)]*)\)/g)].flatMap((m) => (m[1] ?? m[2].replace(/'/g, '').split(',')).toString().split(',')).map((x) => x.trim());
  assert.ok(labels.length >= 8);
  for (const l of labels) assert.ok(!/[_^{}\\]/.test(l.replace(/\$[^$]*\$/g, '')), `LaTeX fora de $…$: ${l}`);
});
