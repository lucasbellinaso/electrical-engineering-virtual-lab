// Regressão do modelo do SISO integrado (simulators/control-systems/siso/model.js) contra o
// arquivo original fornecido (Control Systems/SisoApp - projeto de controladores.html).
// O original continua byte a byte; o app integrado usa o núcleo compartilhado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sisoModel as ref} from './helpers/siso-reference.mjs';
import * as M from '../simulators/control-systems/siso/model.js';

// Objetos criados no vm têm outro realm: copia antes de comparar.
const plain = (v) => (Array.isArray(v) || ArrayBuffer.isView(v)) ? Array.from(v, plain)
  : (v !== null && typeof v === 'object') ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
const close = (a, b, tol, path = '') => {
  if (Array.isArray(a)) { assert.equal(a.length, b.length, `${path} comprimento`); a.forEach((x, i) => close(x, b[i], tol, `${path}[${i}]`)); return; }
  if (a !== null && typeof a === 'object') { assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), path); for (const k of Object.keys(a)) close(a[k], b[k], tol, `${path}.${k}`); return; }
  if (typeof a === 'number' && Number.isFinite(a)) { assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${path}: ${a} vs ${b}`); return; }
  assert.deepEqual(a, b, path);
};

// Exemplos do aplicativo e casos de borda (atraso com Padé, ZOH com atraso arredondado, Gf).
const plants = [
  {domain: 'c', num: '1', den: 's^2 + s + 1'},
  {domain: 'c', num: '1', den: 's(0.5s + 1)'},
  {domain: 'c', num: '1 - s', den: '(s + 1)(s + 2)'},
  {domain: 'c', num: '1', den: 's + 1', delay: 0.5, pade: 4},
  {domain: 'c', num: '48', den: '1e-3*100e-6 s^2 + 1e-3/10 s + 1', fnum: '1', fden: '1e-5 s + 1'},
  {domain: 'zoh', num: '1', den: 's + 1', Ts: 0.1},
  {domain: 'zoh', num: '10*(0.5s+1)', den: '(s+1)(s^2+2s+5)', Ts: 0.05, delay: 0.12},
  {domain: 'd', num: '0.1', den: 'z - 0.9', Ts: 0.1, fnum: '[1]', fden: '[1, 0]'},
].map((p) => ({Ts: 0.1, delay: 0, pade: 4, fnum: '1', fden: '1', ...p}));

test('parser de campos idêntico ao original', () => {
  for (const s of ['1 2 3', '[1, 2, 3]', '(s+1)(s^2+2s+5)', '10*(0.5s+1)', '2 s^3 - s/4 + pi', '(z-0.5)**2', '1e-3*100e-6 s^2 + 1e-3/10 s + 1'])
    assert.deepEqual(M.parsePoly(s), plain(ref.parsePoly(s)), s);
  for (const bad of ['', 's/(s+1)', 's^0.5', 'x+1', '(s+1'])
    assert.throws(() => M.parsePoly(bad), (e) => { assert.throws(() => ref.parsePoly(bad)); return true; }, bad);
  for (const s of ['1, 2.5, -3', '0.5+2j, -1j, 3', ''])
    assert.deepEqual(M.parseList(s, s.includes('j')), plain(ref.parseList(s, s.includes('j'))), s);
});

test('planta processada coincide com o original (núcleo compartilhado, tolerância 1e-12)', () => {
  for (const p of plants) {
    const got = M.computePlant({...p}), want = plain(ref.computePlant({...p}));
    close(plain(got), want, 1e-12, `${p.domain} ${p.num}/${p.den}`);
  }
});

test('fatores do controlador idênticos ao original', () => {
  for (const type of M.FACTOR_TYPES) for (const disc of [false, true])
    assert.deepEqual(M.factorPoly(type, 3, 0.4, disc, 0.05), plain(ref.factorPoly(type, 3, 0.4, disc, 0.05)), `${type} ${disc}`);
});

test('malha fechada e simulação coincidem com o original', () => {
  const Gc = {num: [2, 2], den: [1, 0]}, Gp = {num: [1], den: [1, 1, 1]}, Gf = {num: [1], den: [0.01, 1]};
  const sys = M.closedLoopSS(Gc, Gp, Gf), sref = plain(ref.closedLoopSS(Gc, Gp, Gf));
  assert.deepEqual(plain(sys), sref);
  const K = 2001, dt = 0.005, one = new Float64Array(K).fill(1), zero = new Float64Array(K), du = new Float64Array(K).fill(0.5, 1000);
  for (const disc of [false, true]) {
    const got = M.simulate(sys, [one, du, zero, zero], dt, disc), want = ref.simulate(sref, [one, du, zero, zero], dt, disc);
    close(plain(got), plain(want), disc ? 0 : 1e-10, `simulate discrete=${disc}`);
  }
});

const base = () => M.serializeConfig({
  funit: 'Hz',
  plant: {domain: 'c', Ts: 0.1, num: '1', den: 's^2 + s + 1', delay: 0, pade: 4, fnum: '1', fden: '1'},
  ctrl: {kdb: 0, sign: 1, kmin: -80, kmax: 80, rows: [{en: true, type: 'integrator', w: 1, zeta: 0.707}]},
  req: {os: 10, tr: '', ts: '', tstep: ''},
  dist: {T: 20, dt: 0.001, rows: [{en: true, input: 'r', type: 'steps', f: 1, t: '0', a: '1', rate: '', _err: 'interno'}]},
});

test('configuração: serialização remove campos internos e o link faz ida e volta', () => {
  const cfg = base();
  assert.equal('_err' in cfg.dist.rows[0], false);
  assert.ok(M.validateConfig(cfg));
  assert.deepEqual(M.decodeConfigHash('#' + M.encodeConfigHash(cfg)), cfg);
  assert.equal(M.decodeConfigHash('#outro'), null);
});

test('configuração: mesclagem parcial e entradas inválidas', () => {
  const cfg = base();
  const merged = M.mergeConfig(cfg, {plant: {den: '(s+1)^3'}, ctrl: {rows: [{type: 'real zero', w: 2}]}});
  assert.equal(merged.plant.den, '(s+1)^3');
  assert.equal(merged.plant.num, '1');
  assert.deepEqual(merged.ctrl.rows, [{en: true, type: 'real zero', w: 2, zeta: 0.707}]);
  assert.equal(cfg.plant.den, 's^2 + s + 1', 'a base não é alterada');
  const bad = [
    {plant: {domain: 'x'}}, {ctrl: {sign: 2}}, {ctrl: {kdb: Infinity}}, {ctrl: {rows: [{type: 'lead'}]}},
    {ctrl: {rows: [{type: 'real pole', w: 0}]}}, {ctrl: {rows: [{type: 'complex pole', w: 1, zeta: 1}]}},
    {dist: {rows: [{input: 'q', type: 'steps'}]}}, {dist: {rows: [{input: 'r', type: 'impulse'}]}},
    {req: {os: 'muito'}}, {funit: 'kHz'}, {plant: 'texto'},
  ];
  for (const patch of bad) assert.throws(() => M.mergeConfig(cfg, patch), TypeError, JSON.stringify(patch));
  assert.equal(M.validateConfig({plant: {}}), false);
  assert.throws(() => M.mergeConfig(cfg, {ctrl: {rows: Array.from({length: 65}, () => ({type: 'integrator'}))}}), TypeError);
});

test('tipo do sistema e constantes de erro: casos analíticos', () => {
  const ec = (n, d, disc = false, Ts) => M.errorConstants(n, d, disc, Ts);
  let r = ec([10], [1, 2, 0]);                       // 10/(s(s+2)): Kv = 5
  assert.deepEqual([r.type, r.kv, r.step, r.ramp, r.parabola], [1, 5, 0, 0.2, Infinity]);
  r = ec([2], [1, 1]);                               // 2/(s+1): Kp = 2
  assert.equal(r.type, 0); assert.equal(r.kp, 2); assert.equal(r.step, 1 / 3); assert.equal(r.ramp, Infinity);
  r = ec([3, 3], [1, 0, 0]);                         // 3(s+1)/s²: Ka = 3
  assert.deepEqual([r.type, r.ka, r.ramp, r.parabola], [2, 3, 0, 1 / 3]);
  r = ec([1, 0], [1, 2]);                            // derivador: L(0) = 0
  assert.deepEqual([r.type, r.kp, r.step], [0, 0, 1]);
  r = ec([-4], [1, 4]);                              // ganho negativo: Kp = −1, erro infinito
  assert.equal(r.kp, -1); assert.equal(r.step, Infinity);
  r = ec([0.5], [1, -1], true, 0.1);                 // 0,5/(z−1), Ts = 0,1: Kv = 5
  assert.equal(r.type, 1); assert.ok(Math.abs(r.kv - 5) < 1e-12);
  r = ec([0.25, 0.25], [1, -2, 1], true, 0.5);       // 0,25(z+1)/(z−1)², Ts = 0,5: Ka = 0,5/0,25 = 2
  assert.equal(r.type, 2); assert.ok(Math.abs(r.ka - 2) < 1e-12);
  // 1/s discretizado por ZOH: G(z) = Ts/(z − 1); mesmo Kv = 1 do contínuo.
  const P = M.computePlant({domain: 'zoh', Ts: 0.1, num: '1', den: 's', delay: 0, pade: 4, fnum: '1', fden: '1'});
  r = ec(P.num, P.den, true, 0.1);
  assert.equal(r.type, 1); assert.ok(Math.abs(r.kv - 1) < 1e-9, r.kv);
});
