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

test('código EEVL Scripts reproduz polos de malha fechada (Padé com atraso contínuo) e margem de fase exata do app', async () => {
  const { runScript } = await import('./helpers/run-script.mjs');
  const Pm = await import('../assets/js/core/polynomial.js'), C = await import('../assets/js/core/control.js');
  const cases = [
    {domain: 'c', plant: {num: '1', den: 's^2 + s + 1'}, gc: {num: [2, 2], den: [1, 0]}},
    {domain: 'c', plant: {num: '1 - s', den: '(s + 1)(s + 2)', fden: '0.05 s + 1'}, gc: {num: [-0.3, -0.6], den: [1, 0]}},
    {domain: 'c', plant: {num: '1', den: 's + 1', delay: 0.5, pade: 4}, gc: {num: [0.5, 0.5], den: [1, 0]}},
    {domain: 'zoh', plant: {num: '1', den: 's(0.5s + 1)', Ts: 0.1, delay: 0.2}, gc: {num: [2, -1.8], den: [1, -0.5]}},
    {domain: 'd', plant: {num: '0.1', den: 'z - 0.9', Ts: 0.1, fnum: '1', fden: 'z'}, gc: {num: [1, -0.8], den: [1, -1]}},
  ];
  for (const c of cases) {
    const cfg = {domain: c.domain, Ts: 0.1, delay: 0, pade: 4, fnum: '1', fden: '1', ...c.plant};
    const P = M.computePlant(cfg);
    const code = M.eevlScriptsCode({
      domain: c.domain, Ts: P.Ts, K: 1, gc: c.gc, sensor: {num: P.fnum, den: P.fden},
      plant: c.domain === 'zoh' ? {num: M.parsePoly(cfg.num), den: M.parsePoly(cfg.den)} : {num: P.num, den: P.den},
      delay: P.delay, padeOrder: P.padeOrder,
      delaySamples: P.discrete && cfg.delay > 0 ? Math.round(cfg.delay / P.Ts) : 0,
    });
    const r = await runScript(code + 'pr = real(p); pim = imag(p);');
    assert.ok(r.ok, `${c.domain}: ${JSON.stringify(r.error)}\n${code}`);
    // Polos do app: raízes de Dc·Dp·Df + Nc·Np·Nf (Padé incluído em numR/denR).
    const ch = Pm.padd(Pm.pprod([c.gc.den, P.denR, P.fden]), Pm.pprod([c.gc.num, P.numR, P.fnum]));
    const re = [...(r.env.pr.re ?? r.env.pr.data ?? [r.env.pr])].map(Number), im = [...(r.env.pim.re ?? r.env.pim.data ?? [r.env.pim])].map(Number);
    assert.equal(re.length, ch.length - 1, `${c.domain}: número de polos`);
    const scale = ch.reduce((s, x) => s + Math.abs(x), 0);
    re.forEach((x, i) => {
      const v = Pm.polyvalComplex(ch, [x, im[i]]);
      assert.ok(Math.hypot(...(Array.isArray(v) ? v : [v.re, v.im])) <= 1e-7 * scale * Math.max(1, Math.hypot(x, im[i])) ** (ch.length - 1), `${c.domain}: polo ${x}+j${im[i]}`);
    });
    if (!P.discrete) {   // margem de fase exata, com o atraso (o app usa o atraso exato no Bode e nas margens)
      const z = Pm.roots(Pm.pprod([c.gc.num, P.num, P.fnum])), p = Pm.roots(Pm.pprod([c.gc.den, P.den, P.fden]));
      const k = Pm.plead(Pm.pprod([c.gc.num, P.num, P.fnum])) / Pm.plead(Pm.pprod([c.gc.den, P.den, P.fden]));
      const mg = C.margins(C.makeFR(z, p, k, false, 0, P.delay), 1e-4, 1e4);
      const pmS = Number(r.env.Pm.re?.[0] ?? r.env.Pm);
      if (Number.isFinite(mg.pm.pm)) assert.ok(Math.abs(pmS - mg.pm.pm) < 1e-6, `${c.domain}: Pm ${pmS} vs ${mg.pm.pm}`);
    }
  }
});

test('planta paramétrica: parser com parâmetros, atraso por expressão e erros', () => {
  const p = {L: 1e-3, C: 100e-6, R: 10, Vin: 48, T: 0.25};
  assert.deepEqual(M.parsePoly('L*C s^2 + L/R s + 1', p), M.parsePoly('1e-3*100e-6 s^2 + 1e-3/10 s + 1'));
  assert.deepEqual(M.parsePoly('Vin', p), [48]);
  assert.deepEqual(M.parsePoly('(T s + 1)^2', p), M.parsePoly('(0.25 s + 1)^2'));
  // sem o mapa, os mesmos textos sem parâmetros dão exatamente o resultado do original
  assert.deepEqual(M.parsePoly('s(0.5s + 1)'), plain(ref.parsePoly('s(0.5s + 1)')));
  assert.throws(() => M.parsePoly('Ls + 1', p), /parâmetro "Ls" não definido/);
  assert.throws(() => M.parsePoly('x + 1', p), /parâmetro "x" não definido/);
  assert.equal(M.constValue('2*T', p), 0.5);
  assert.throws(() => M.constValue('T s', p), /não pode conter s/);
  const P = M.computePlant({domain: 'c', num: 'Vin', den: 'L*C s^2 + L/R s + 1', delay: 'T', pade: 2, fnum: '1', fden: '1', Ts: 0.1}, p);
  assert.equal(P.delay, 0.25);
  assert.deepEqual(P.num, [48]);
});

test('família de plantas: vértices, grade, Monte Carlo reprodutível e limites', () => {
  const rows = [{name: 'a', nom: 1, min: 0.5, max: 2}, {name: 'b', nom: 3, min: 3, max: 3}, {name: 'c', nom: 0, min: -1, max: 1}];
  const v = M.familySamples(rows, {mode: 'vertices', n: 3, count: 10, seed: 1});
  assert.equal(v.length, 4);   // só a e c variam
  assert.deepEqual(v.map((x) => [x.a, x.b, x.c]), [[0.5, 3, -1], [0.5, 3, 1], [2, 3, -1], [2, 3, 1]]);
  const g = M.familySamples(rows, {mode: 'grid', n: 3, count: 10, seed: 1});
  assert.equal(g.length, 9);
  assert.deepEqual([...new Set(g.map((x) => x.a))], [0.5, 1.25, 2]);
  const m1 = M.familySamples(rows, {mode: 'montecarlo', n: 3, count: 50, seed: 42}), m2 = M.familySamples(rows, {mode: 'montecarlo', n: 3, count: 50, seed: 42});
  assert.deepEqual(m1, m2);
  assert.notDeepEqual(m1, M.familySamples(rows, {mode: 'montecarlo', n: 3, count: 50, seed: 43}));
  assert.ok(m1.every((x) => x.a >= 0.5 && x.a <= 2 && x.c >= -1 && x.c <= 1 && x.b === 3));
  assert.deepEqual(M.familySamples(rows, {mode: 'none', n: 3, count: 10, seed: 1}), []);
  assert.deepEqual(M.familySamples([{name: 'a', nom: 1, min: 1, max: 1}], {mode: 'vertices', n: 3, count: 10, seed: 1}), []);
  const many = Array.from({length: 8}, (_, i) => ({name: `p${i}`, nom: 1, min: 0, max: 2}));
  assert.throws(() => M.familySamples(many, {mode: 'vertices', n: 3, count: 10, seed: 1}), /256 plantas/);
});

test('configuração com parâmetros: padrão, validação e ida e volta pelo link', () => {
  const cfg = base();
  assert.deepEqual(cfg.params, {rows: [], family: {mode: 'vertices', n: 3, count: 50, seed: 1}});
  const withP = M.mergeConfig(cfg, {params: {rows: [{name: 'K1', nom: 2, min: 1, max: 3}], family: {mode: 'grid'}}});
  assert.deepEqual(withP.params.family, {mode: 'grid', n: 3, count: 50, seed: 1});   // família parcial mesclada
  assert.deepEqual(M.decodeConfigHash('#' + M.encodeConfigHash(withP)), withP);
  const bad = [
    [{name: 's', nom: 1, min: 0, max: 2}], [{name: '2x', nom: 1, min: 0, max: 2}], [{name: 'a', nom: 3, min: 0, max: 2}],
    [{name: 'a', nom: 1, min: 0, max: 2}, {name: 'a', nom: 1, min: 0, max: 2}], [{name: 'a', nom: NaN, min: 0, max: 2}],
  ];
  for (const rows of bad) assert.throws(() => M.mergeConfig(cfg, {params: {rows}}), TypeError, JSON.stringify(rows));
  assert.throws(() => M.mergeConfig(cfg, {params: {family: {mode: 'all'}}}), TypeError);
  assert.throws(() => M.mergeConfig(cfg, {params: {family: {count: 500}}}), TypeError);
  // atraso como expressão é aceito na configuração
  assert.equal(M.mergeConfig(cfg, {plant: {delay: '2*T'}}).plant.delay, '2*T');
});

test('forma paralela PID: contínuo e discreto reconstroem G_c; estruturas que não são PID', async () => {
  const Pm = await import('../assets/js/core/polynomial.js');
  const same = (a, b, msg) => {   // mesmo G_c: N1·D2 = N2·D1
    const x = Pm.ptrim(Pm.padd(Pm.pmul(a.num, b.den), Pm.pscale(Pm.pmul(b.num, a.den), -1)));
    const sc = Math.max(...Pm.pmul(a.num, b.den).map(Math.abs));
    assert.ok(x.every((v) => Math.abs(v) <= 1e-12 * sc), `${msg}: ${x}`);
  };
  const cases = [
    { num: [0.7, 2.1, 1], den: [0.1, 1, 0], d: false, kind: 'PID', ref: { Kp: 2, Ki: 1, Kd: 0.5, Tf: 0.1 } },
    { num: [6, 3], den: [3, 0], d: false, kind: 'PI', ref: { Kp: 2, Ki: 1 } },
    { num: [1.5, 2], den: [0.5, 1], d: false, kind: "PD", ref: { Kp: 2, Kd: 0.5, Tf: 0.5 } },   // 2 + 0.5s/(0.5s+1) = (1.5s+2)/(0.5s+1)
    { num: [5], den: [2], d: false, kind: 'P', ref: { Kp: 2.5 } },
    { num: [0.9, -1.58, 0.69], den: [0.2, -0.3, 0.1], d: true, Ts: 0.1, kind: 'PID', ref: { Kp: 2, Ki: 1, Kd: 0.5, Tf: 0.2 } },
    { num: [2, -1.8], den: [1, -1], d: true, Ts: 0.1, kind: 'PI', ref: { Kp: 2, Ki: 2 } },
  ];
  for (const c of cases) {
    const g = M.pidParallel(c.num, c.den, c.d, c.Ts || 0);
    assert.ok(g.ok, JSON.stringify(g));
    assert.equal(g.kind, c.kind);
    for (const [k, v] of Object.entries(c.ref)) assert.ok(Math.abs(g[k] - v) < 1e-12 * Math.max(1, Math.abs(v)), `${c.kind} ${k}: ${g[k]} vs ${v}`);
    same(M.pidToTf(g), { num: c.num, den: c.den }, c.kind);
  }
  const no = (num, den, d, reason) => assert.equal(M.pidParallel(num, den, d, 0.1).reason, reason);
  no([1], [1, 0, 0], false, 'integrators');
  no([1, 1], [1, 2, 5], false, 'complex');
  no([1], [1, 3, 2], false, 'poles');
  no([1, 1], [1, 1, 0, 0], false, 'order');
  no([1, 0], [1, -2], false, 'filterPole');
  no([1, 0, 0], [1, 0], false, 'improper');
  no([1], [1, -2, 1], true, 'integrators');
});

test('código do EEVL Scripts: PID na forma paralela e família de plantas com margens mínimas', async () => {
  const { runScript } = await import('./helpers/run-script.mjs');
  const Pm = await import('../assets/js/core/polynomial.js'), C = await import('../assets/js/core/control.js');
  const num = (v) => Number(v?.re?.[0] ?? v);
  const marginOf = (gc, p) => {
    const N = Pm.pprod([gc.num, p.num, p.fnum]), D = Pm.pprod([gc.den, p.den, p.fden]);
    return C.margins(C.makeFR(Pm.roots(N), Pm.roots(D), Pm.plead(N) / Pm.plead(D), false, 0, p.delay || 0), 1e-4, 1e4);
  };
  const gc = { num: [0.7, 2.1, 1], den: [0.1, 1, 0] };
  const pid = M.pidParallel(gc.num, gc.den, false, 0);
  const cfg = { domain: 'c', num: 'k', den: '(s + a)(s + 2)', delay: 'T', pade: 4, fnum: '1', fden: '1', Ts: 0.1 };
  const vals = [{ k: 1, a: 1, T: 0.1 }, { k: 2, a: 1, T: 0.1 }, { k: 1, a: 3, T: 0.2 }, { k: 2, a: 3, T: 0.2 }];
  const plants = vals.map((v) => { const P = M.computePlant(cfg, v); return { num: P.num, den: P.den, fnum: P.fnum, fden: P.fden, delay: P.delay, delaySamples: 0 }; });
  const nomP = M.computePlant(cfg, { k: 1.5, a: 2, T: 0.15 });
  const code = M.eevlScriptsCode({
    domain: 'c', Ts: 0, K: 1, gc, pid, plant: { num: nomP.num, den: nomP.den }, sensor: { num: [1], den: [1] },
    delay: nomP.delay, padeOrder: 4, delaySamples: 0,
    family: { names: ['k', 'a', 'T'], label: 'vértices', values: vals.map((v) => [v.k, v.a, v.T]), plants },
  });
  assert.match(code, /Kp = 2; Ki = 1; Kd = 0\.5; Tf = 0\.1;/);
  assert.match(code, /Gc = Kp \+ Ki\/s \+ Kd\*s\/\(Tf\*s \+ 1\);/);
  const r = await runScript(code);
  assert.ok(r.ok, `${JSON.stringify(r.error)}\n${code}`);
  const mgs = plants.map((p) => marginOf(gc, p));
  const pmMin = Math.min(...mgs.map((m) => m.pm.pm)), iPm = mgs.findIndex((m) => m.pm.pm === pmMin);
  assert.ok(Math.abs(num(r.env.PmMin) - pmMin) < 1e-6, `PmMin ${num(r.env.PmMin)} vs ${pmMin}`);
  assert.equal(num(r.env.iPm), iPm + 1);
  assert.ok(Math.abs(num(r.env.Pm) - marginOf(gc, { ...nomP, fnum: [1], fden: [1] }).pm.pm) < 1e-6, 'Pm nominal');
});

test('código do EEVL Scripts: discreto com atraso de amostras não duplica o atraso', async () => {
  const { runScript } = await import('./helpers/run-script.mjs');
  const cfg = { domain: 'd', num: '0.1', den: 'z - 0.9', Ts: 0.1, delay: 0.2, pade: 4, fnum: '1', fden: '1' };
  const P = M.computePlant(cfg);
  const gc = { num: [2, -1.8], den: [1, -1] };
  const code = M.eevlScriptsCode({
    domain: 'd', Ts: 0.1, K: 1, gc, pid: M.pidParallel(gc.num, gc.den, true, 0.1),
    plant: { num: M.parsePoly(cfg.num), den: M.parsePoly(cfg.den) }, sensor: { num: [1], den: [1] }, delay: 0, padeOrder: 0, delaySamples: 2,
  });
  const r = await runScript(code + 'pr = real(p); pim = imag(p);');
  assert.ok(r.ok, JSON.stringify(r.error));
  // Polos do app: Dc·Dp(z)·z² + Nc·Np (o atraso já está em P.den)
  const Pm = await import('../assets/js/core/polynomial.js');
  const ch = Pm.padd(Pm.pmul(gc.den, P.den), Pm.pmul(gc.num, P.num));
  assert.equal(Array.from(r.env.pr.re ?? [r.env.pr]).length, ch.length - 1);
});
