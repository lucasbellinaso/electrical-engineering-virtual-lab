// Varredura do erro angular entre a tensão da rede e o ângulo externo (−180° a +180°) para o carga/gerador de potência constante CA (trifásico e monofásico):
// os limites físicos de corrente e de potência aparente valem SEMPRE (Ilim = min(Imax, 2·Slim/(n·V̂)) com a magnitude real da tensão), nas duas formulações,
// nos quatro quadrantes, com subtensão, passagem por zero e todas as prioridades. Regressão da revisão da #579 (P = 5 kW, Imax = 10 A, Slim = 1 kVA, 311 V).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cplAc3Currents, cplAc1Current, limitCurrent, saturatePowers } from '../assets/js/fastsim/cpl-ac.js';

const rad = (d) => d * Math.PI / 180;
const angles = Array.from({ length: 73 }, (_, k) => -180 + 5 * k);
const TOL = 1e-9;
/** tensões de linha e fase de uma rede equilibrada de pico V com fase θ + δ (θ = ângulo externo) */
const lines = (V, theta, deltaDeg) => { const a = rad(deltaDeg) + theta, va = V * Math.cos(a), vb = V * Math.cos(a - 2 * Math.PI / 3); return { vab: va - vb, vbc: vb - V * Math.cos(a + 2 * Math.PI / 3) }; };
const peak3 = (i) => Math.hypot((2 * i[0] - i[1] - i[2]) / 3, (i[1] - i[2]) / Math.sqrt(3));
const quadrants = [[5000, 0], [5000, 3000], [-5000, 3000], [-5000, -3000], [5000, -3000], [0, 4000], [0, -4000], [1000, 500], [-1000, 0], [0, 0]];

test('trifásico: |I| ≤ Ilim e S ≤ Slim em toda a varredura angular, nas duas formulações, quadrantes, prioridades e tensões (inclui subtensão e zero)', () => {
  const i = new Float64Array(3), cfgs = [{ Imax: 10, Slim: 1000, Vmin: 1 }, { Imax: 10, Slim: 0, Vmin: 1 }, { Imax: 10, Slim: 1000, Vmin: 0 }, { Imax: 3, Slim: 5000, Vmin: 20 }];
  let n = 0;
  for (const cfg of cfgs) for (const V of [311, 100, 20, 2, 0.5, 0]) for (const pqform of ['aligned', 'exact']) for (const priority of ['P', 'Q', 'FP'])
    for (const [P, Q] of quadrants) for (const d of angles) for (const theta of [0.3, 2.5]) {
      const { vab, vbc } = lines(V, theta, d), r = cplAc3Currents({ vab, vbc, theta, P, Q, pqform, priority, ...cfg }, i);
      n++;
      assert.ok(i.every(Number.isFinite), 'finito');
      assert.ok(Math.abs(i[0] + i[1] + i[2]) <= TOL * (1 + cfg.Imax), 'soma nula');
      const Ilim = cfg.Slim > 0 && V > 0 ? Math.min(cfg.Imax, 2 * cfg.Slim / (3 * V)) : cfg.Imax, I = peak3(i);
      assert.ok(I <= Ilim * (1 + 1e-9) + 1e-12, `corrente ${I} > Ilim ${Ilim} (V=${V}, δ=${d}°, ${pqform}, ${priority}, P=${P}, Q=${Q})`);
      if (cfg.Slim > 0) assert.ok(1.5 * Math.hypot(r.vd, r.vq) * I <= cfg.Slim * (1 + 1e-9) + 1e-9, `potência aparente (V=${V}, δ=${d}°, ${pqform})`);
    }
  assert.ok(n > 2e5);
});

test('revisão da #579: P = 5 kW, Q = 0, Imax = 10 A, Slim = 1 kVA, 311 V — a corrente alinhada e a exata coincidem em 0° e nunca passam de 2,144 A', () => {
  const i = new Float64Array(3), out = {};
  for (const d of [0, 60, 120, 180]) for (const pqform of ['aligned', 'exact']) {
    const { vab, vbc } = lines(311, 0.7, d); cplAc3Currents({ vab, vbc, theta: 0.7, P: 5000, Q: 0, Imax: 10, Slim: 1000, Vmin: 1, pqform }, i);
    out[`${pqform}${d}`] = peak3(i);
  }
  assert.ok(Math.abs(out.aligned0 - 2.1436) < 1e-3 && Math.abs(out.exact0 - 2.1436) < 1e-3);
  for (const [k, v] of Object.entries(out)) assert.ok(v <= 2.1437, `${k}: ${v}`);
  assert.ok(Math.abs(out.exact180 - 2.1436) < 1e-3 && Math.abs(out.exact120 - 2.1436) < 1e-3, 'exata: mesma magnitude em qualquer erro angular');
  assert.equal(out.aligned120 < 2.1437, true);
  assert.ok(out.aligned180 < 1e-9, 'alinhada com v_d < 0 não conduz (sem inverter o sentido)');
});

test('trifásico: sem saturação a formulação exata entrega P e Q para qualquer erro angular; a alinhada entrega P − Q·tanδ (modelo de PLL defasada)', () => {
  const i = new Float64Array(3);
  for (const d of [-80, -45, -10, 0, 10, 45, 80]) {
    const V = 311, theta = 1.1, { vab, vbc } = lines(V, theta, d), P = 2000, Q = 800;
    for (const pqform of ['exact', 'aligned']) {
      const r = cplAc3Currents({ vab, vbc, theta, P, Q, Imax: 100, Slim: 0, Vmin: 1, pqform }, i);
      // potência real a partir das correntes: P = 1,5·(vd·id + vq·iq) com as mesmas projeções
      const va = (2 * vab + vbc) / 3, vb = (vbc - vab) / 3, vc = -va - vb;
      const pr = va * i[0] + vb * i[1] + vc * i[2];   // potência instantânea trifásica = potência ativa em regime equilibrado
      if (pqform === 'exact') assert.ok(Math.abs(pr - P) < 1e-6 * P, `exata δ=${d}°: ${pr}`);
      else assert.ok(Math.abs(pr - (P - Q * Math.tan(rad(d)))) < 1e-6 * Math.abs(P), `alinhada δ=${d}°: ${pr}`);
      assert.ok(Number.isFinite(r.Vhat));
    }
  }
});

test('limitCurrent: escala preservando a direção; sem Slim vale só Imax; V = 0 não divide por zero', () => {
  const a = limitCurrent(30, 40, 100, 10, 0, 3);
  assert.ok(a.clipped && Math.abs(Math.hypot(a.a, a.b) - 10) < 1e-12 && Math.abs(a.a / a.b - 0.75) < 1e-12);
  const b = limitCurrent(30, 40, 100, 10, 300, 3);   // 2·300/(3·100) = 2 A
  assert.ok(Math.abs(Math.hypot(b.a, b.b) - 2) < 1e-12);
  assert.ok(!limitCurrent(1, 1, 100, 10, 300, 3).clipped);
  assert.equal(limitCurrent(1, 1, 0, 10, 300, 3).clipped, false);
});

test('monofásico: |I| ≤ Ilim = min(Imax, 2·Slim/V̂) em toda a varredura de θ, quadrantes, prioridades, subtensão e amplitude errada', () => {
  let n = 0;
  for (const cfg of [{ Imax: 10, Slim: 1000, Vmin: 1 }, { Imax: 10, Slim: 0, Vmin: 1 }, { Imax: 4, Slim: 300, Vmin: 0 }]) for (const Vhat of [311, 100, 5, 0.5, 0]) for (const priority of ['P', 'Q', 'FP'])
    for (const [P, Q] of quadrants) for (const d of angles) {
      const r = cplAc1Current({ Vhat, theta: rad(d), P, Q, priority, ...cfg });
      n++;
      assert.ok(Number.isFinite(r.i));
      const Ilim = cfg.Slim > 0 && Vhat > 0 ? Math.min(cfg.Imax, 2 * cfg.Slim / Vhat) : cfg.Imax;
      assert.ok(Math.hypot(r.Ip, r.Iq) <= Ilim * (1 + 1e-9) + 1e-12, `|I| (V̂=${Vhat}, ${priority}, P=${P}, Q=${Q})`);
      assert.ok(Math.abs(r.i) <= Ilim * (1 + 1e-9) + 1e-12);
      if (cfg.Slim > 0) assert.ok(0.5 * Vhat * Math.hypot(r.Ip, r.Iq) <= cfg.Slim * (1 + 1e-9) + 1e-9, 'S ≤ Slim');
    }
  assert.ok(n > 2000);
});

test('monofásico sem saturação: Ip = 2P/V̂, Iq = 2Q/V̂ e as prioridades coincidem com saturatePowers', () => {
  const r = cplAc1Current({ Vhat: 200, theta: 0, P: 1000, Q: 500, Imax: 100, Slim: 0, Vmin: 1 });
  assert.ok(Math.abs(r.Ip - 10) < 1e-12 && Math.abs(r.Iq - 5) < 1e-12 && Math.abs(r.i - 10) < 1e-12);
  const s = cplAc1Current({ Vhat: 200, theta: 0, P: 1000, Q: 500, Imax: 100, Slim: 800, Vmin: 1, priority: 'Q' });
  const [Pl, Ql] = saturatePowers(1000, 500, 800, 'Q');
  assert.ok(Math.abs(s.P - Pl) < 1e-9 && Math.abs(s.Q - Ql) < 1e-9);
});

test('trifásico: potências pedidas, limitadas e realizadas coerentes com as correntes finais (regularização e saturação), nas duas formulações', () => {
  const i = new Float64Array(3);
  for (const pqform of ['aligned', 'exact']) for (const V of [311, 150, 15, 3, 0.5]) for (const [P, Q] of [[3000, 1000], [3000, -1000], [-3000, 1000], [-3000, -1000], [9000, 0]]) for (const d of [0, 20, -35]) {
    const theta = 0.9, { vab, vbc } = lines(V, theta, d), cfg = { Imax: 10, Slim: 2500, Vmin: 20, pqform, priority: 'P' };
    const r = cplAc3Currents({ vab, vbc, theta, P, Q, ...cfg }, i);
    assert.equal(r.Preq, P); assert.equal(r.Qreq, Q);
    const va = (2 * vab + vbc) / 3, vb = (vbc - vab) / 3, vc = -va - vb;
    const pr = va * i[0] + vb * i[1] + vc * i[2], qr = ((vb - vc) * i[0] + (vc - va) * i[1] + (va - vb) * i[2]) / Math.sqrt(3);
    assert.ok(Math.abs(r.Pr - pr) <= 1e-9 * (1 + Math.abs(pr)) && Math.abs(r.Qr - qr) <= 1e-9 * (1 + Math.abs(qr)), `realizadas = potências das correntes (${pqform}, V=${V}, δ=${d}°)`);
    if (d === 0) { assert.ok(Math.abs(r.Pr - r.P) <= 1e-6 * (1 + Math.abs(r.P)) && Math.abs(r.Qr - r.Q) <= 1e-6 * (1 + Math.abs(r.Q)), 'sem erro angular, realizadas = limitadas'); }
    assert.ok(Math.hypot(r.P, r.Q) <= 2500 * (1 + 1e-9) + 1e-9, 'limitadas ≤ Slim');
  }
});

test('trifásico em subtensão: corrente nula com tensão nula, contínua com Vmin > 0 e sem NaN com Vmin = 0 (sem regularização a corrente satura em Imax para qualquer V > 0)', () => {
  const i = new Float64Array(3);
  for (const pqform of ['aligned', 'exact']) for (const Vmin of [0, 20]) {
    let prev = null;
    for (let k = 0; k <= 3000; k++) {
      const V = k * 0.02, { vab, vbc } = lines(V, 0.4, 0);
      cplAc3Currents({ vab, vbc, theta: 0.4, P: 800, Q: 300, Imax: 10, Slim: 0, Vmin, pqform }, i);
      assert.ok(i.every(Number.isFinite));
      if (V === 0) assert.ok(i.every((x) => x === 0 || Math.abs(x) < 1e-12), 'tensão nula: corrente nula');
      const I = peak3(i);
      if (prev !== null && Vmin > 0) assert.ok(Math.abs(I - prev) <= 0.5, `salto em ${V} V (${pqform}, Vmin=${Vmin})`);
      prev = I;
    }
  }
});
