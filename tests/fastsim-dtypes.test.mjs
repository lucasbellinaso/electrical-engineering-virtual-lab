import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { toRuntime, fromRuntime } from '../assets/js/script/exec/function-module.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsdt-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, extra = {}, simulation = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-4, decimation: 1, ...simulation }, ...extra });
const run = (m) => runModel(m, {}, { loader });
const near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('real2complex -> gain/sum/product complexos -> complex2real e abs_angle', async () => {
  const r = await run(model([
    C('A', 'constant', { y: 'a' }, { value: 3 }), C('B', 'constant', { y: 'b' }, { value: 4 }), C('Z', 'real2complex', { re: 'a', im: 'b', z: 'z' }),
    C('G', 'gain', { u: 'z', y: 'g' }, { K: 2 }),                       // 6+8j
    C('Sm', 'sum', { u1: 'g', u2: 'a', y: 's' }, { signs: '+-' }),      // 3+8j (real convertido a complexo)
    C('Pr', 'product', { u1: 'z', u2: 'z', y: 'p' }),                   // (3+4j)^2 = -7+24j
    C('X', 'complex2real', { z: 's', re: 're', im: 'im' }), C('M', 'abs_angle', { z: 'p', abs: 'mag', ang: 'ang' }),
    C('P1', 'probe', { u: 's' }, { name: 's' }), C('P2', 'probe', { u: 'p' }, { name: 'p' }), C('P3', 'probe', { u: 're' }, { name: 're' }),
    C('P4', 'probe', { u: 'im' }, { name: 'im' }), C('P5', 'probe', { u: 'mag' }, { name: 'mag' }), C('P6', 'probe', { u: 'ang' }, { name: 'ang' })]));
  near(r.signals['s.re'][3], 3); near(r.signals['s.im'][3], 8);
  near(r.signals['p.re'][3], -7); near(r.signals['p.im'][3], 24);
  near(r.signals.re[3], 3); near(r.signals.im[3], 8);
  near(r.signals.mag[3], 25); near(r.signals.ang[3], Math.atan2(24, -7));
  assert.ok(!('s' in r.signals));
});

test('vetor complexo: mux/demux/zoh/delay preservam re e im; séries name.re / name.im por elemento', async () => {
  const r = await run(model([
    C('S', 'sine', { y: 'x' }, { amp: 1, f: 1000, phase: 0, offset: 0 }), C('K', 'constant', { y: 'k' }, { value: 2 }),
    C('Z1', 'real2complex', { re: 'x', im: 'k', z: 'z1' }), C('Z2', 'real2complex', { re: 'k', im: 'x', z: 'z2' }),
    C('Mx', 'mux', { u1: 'z1', u2: 'z2', y: 'zz' }, { n: 2 }), C('Zo', 'zoh', { u: 'zz', y: 'zh' }, { Ts: 2e-4 }),
    C('Dm', 'demux', { u: 'zh', y1: 'o1', y2: 'o2' }, { n: 2 }), C('P', 'probe', { u: 'zz' }, { name: 'zz' }), C('P2', 'probe', { u: 'o2' }, { name: 'o2' })]));
  assert.equal(r.signals['zz.re'].length, 2); assert.equal(r.signals['zz.im'].length, 2);
  for (let k = 0; k < r.t.length; k++) { near(r.signals['zz.re'][0][k], r.signals['zz.im'][1][k]); near(r.signals['zz.im'][0][k], 2); near(r.signals['zz.re'][1][k], 2); }
  near(r.signals['o2.re'][4], r.signals['zz.re'][1][4]); near(r.signals['o2.im'][4], r.signals['zz.im'][1][4]);
});

test('compare/not/pwm produzem bool; datatype converte bool/int/real; quantizer int', async () => {
  const r = await run(model([
    C('R', 'ramp', { y: 'r' }, { slope: 1000, t0: 0 }), C('K', 'constant', { y: 'k' }, { value: 0.35 }), C('Cm', 'compare', { a: 'r', b: 'k', y: 'cmp' }, { op: '>' }),
    C('N', 'not', { u: 'cmp', y: 'nc' }), C('Bd', 'datatype', { u: 'r', y: 'bl' }, { to: 'bool' }), C('Id', 'datatype', { u: 'r', y: 'it' }, { to: 'int' }),
    C('Q', 'quantizer', { u: 'r', y: 'qi' }, { q: 0.25, dtype: 'int' }), C('Gs', 'gain', { u: 'it', y: 'gi' }, { K: 0.5 }),
    ...['cmp', 'nc', 'bl', 'it', 'qi', 'gi'].map((n) => C(`P_${n}`, 'probe', { u: n }, { name: n }))]));
  const i = 5;   // t = 5e-4 -> r = 0.5
  assert.equal(r.signals.cmp[i], 1); assert.equal(r.signals.cmp[2], 0); assert.equal(r.signals.nc[i], 0);
  assert.equal(r.signals.bl[0], 0); assert.equal(r.signals.bl[i], 1);
  assert.equal(r.signals.it[i], 1);   // round(0,5) = 1 (arredonda para cima)
  assert.equal(r.signals.qi[i], 2);   // nível inteiro round(0,5/0,25)
  near(r.signals.gi[i], 0.5);
});

test('erros de tipo: complexo em bloco real, bool em porta complexa, complexo comandando chave', async () => {
  const z = [C('A', 'constant', { y: 'a' }, { value: 1 }), C('Z', 'real2complex', { re: 'a', im: 'a', z: 'z' })];
  await assert.rejects(run(model([...z, C('Sat', 'saturation', { u: 'z', y: 'y' }, {}), C('P', 'probe', { u: 'y' }, { name: 'y' })])), /complexa/);
  await assert.rejects(run(model([...z, C('Cm', 'compare', { a: 'z', b: 'a', y: 'y' }), C('P', 'probe', { u: 'y' }, { name: 'y' })])), /complexa/);
  await assert.rejects(run(model([C('A', 'constant', { y: 'a' }, { value: 1 }), C('B', 'compare', { a: 'a', b: 'a', y: 'b' }, { op: '>=' }), C('X', 'abs_angle', { z: 'b', abs: 'm', ang: 'g' }),
    C('P', 'probe', { u: 'm' }, { name: 'm' })])), /bool/);
  await assert.rejects(run(model([...z, C('V', 'vcontrolled', { p: 'n1', n: '0', u: 'z' }, { gain: 1 }), C('R', 'resistor', { p: 'n1', n: '0' }, { R: 1 }), C('G', 'ground', { p: '0' })])), /complexo/);
  // real/int -> porta complexa: conversão implícita permitida
  const ok = await run(model([C('A', 'constant', { y: 'a' }, { value: -2 }), C('X', 'abs_angle', { z: 'a', abs: 'm', ang: 'g' }), C('P', 'probe', { u: 'm' }, { name: 'm' }), C('P2', 'probe', { u: 'g' }, { name: 'g' })]));
  near(ok.signals.m[0], 2); near(ok.signals.g[0], Math.PI);
});

test('script com argumentos e saídas complexas (runtime recebe {re,im})', async () => {
  const m = model([
    C('A', 'constant', { y: 'a' }, { value: 3 }), C('B', 'constant', { y: 'b' }, { value: 4 }), C('Z', 'real2complex', { re: 'a', im: 'b', z: 'z' }),
    C('Sc', 'script', { u1: 'z', y1: 'w', y2: 'mod' }, { fn: 'rot', nin: 1, nout: 2, Ts: 0, state: '' }),
    C('P', 'probe', { u: 'w' }, { name: 'w' }), C('P2', 'probe', { u: 'mod' }, { name: 'mod' })],
  { scripts: { init: '', functions: 'function [w, m, S] = rot(z, t, S)\n  w = z * (0 + 1i);\n  m = abs(z);\nend\n', post: '' } });
  const r = await run(m);
  near(r.signals['w.re'][2], -4); near(r.signals['w.im'][2], 3); near(r.signals.mod[2], 5);
});

test('toRuntime/fromRuntime: vetor complexo {re, im} ida e volta', () => {
  const v = toRuntime({ re: Float64Array.of(1, 2), im: Float64Array.of(3, 4) });
  const back = fromRuntime(v);
  assert.deepEqual(back, { re: [[1], [2]], im: [[3], [4]] });
});

test('real <-> bool/int implícito: pwm bool alimenta soma real; sinais bool somados viram int', async () => {
  const r = await run(model([
    C('M', 'constant', { y: 'm' }, { value: 0.5 }), C('Cr', 'carrier', { y: 'c' }, { f: 2000, min: 0, max: 1, phase: 0 }),
    C('Pw', 'pwm', { m: 'm', c: 'c', g: 'g', gn: 'gn' }, {}), C('S', 'sum', { u1: 'g', u2: 'gn', y: 'one' }, { signs: '++' }), C('K', 'gain', { u: 'g', y: 'g2' }, { K: 2.5 }),
    C('P', 'probe', { u: 'one' }, { name: 'one' }), C('P2', 'probe', { u: 'g2' }, { name: 'g2' })]));
  for (let k = 0; k < r.t.length; k++) { assert.equal(r.signals.one[k], 1); assert.ok(r.signals.g2[k] === 0 || r.signals.g2[k] === 2.5); }
});
