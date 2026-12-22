// Modelo ZIP de carga (Etapa Z1, docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md seção 11): núcleo puro e integração nos `cpl_ac1` / `cpl_ac3`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { zipPowers, zipFactor, zipConfig, applyZip } from '../assets/js/fastsim/zip.js';
import { cplAc1Current, cplAc3Currents } from '../assets/js/fastsim/cpl-ac.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} ≠ ${b}`);

test('exemplo numérico do plano: P0 = 1 MW, Q0 = 0,3 Mvar, P (0,3; 0,4; 0,3), Q (0,5; 0; 0,5), v = 0,9 → 903 kW e 271,5 kvar', () => {
  const r = zipPowers({ P0: 1e6, Q0: 0.3e6, zp: 0.3, ip: 0.4, zq: 0.5, iq: 0 }, 0.9);
  near(r.P, 903e3, 1e-12, 'P'); near(r.Q, 271.5e3, 1e-12, 'Q');
});

test('casos puros: Z (v²), I (v) e P constante (1); em v = 1 qualquer composição devolve P0 e Q0', () => {
  assert.equal(zipFactor(1, 0, 0.8), 0.8 * 0.8); assert.equal(zipFactor(0, 1, 0.8), 0.8); assert.equal(zipFactor(0, 0, 0.8), 1);
  for (const [z, i] of [[0.2, 0.5], [1, 0], [0, 1], [0.6, 0.1]]) near(zipFactor(z, i, 1), 1, 1e-15, `v=1 (${z},${i})`);
});

test('zipConfig: potência constante = null; coeficientes fora de [0,1], soma > 1 e V0 inválido são recusados', () => {
  assert.equal(zipConfig({}), null); assert.equal(zipConfig({ loadModel: 'constant-power', V0: -3 }), null);
  assert.deepEqual(zipConfig({ loadModel: 'zip', V0: '311', zp: '0.3', ip: 0.2 }), { V0: 311, zp: 0.3, ip: 0.2, zq: 0, iq: 0 });
  assert.throws(() => zipConfig({ loadModel: 'zip', V0: 0 }), /V0/);
  assert.throws(() => zipConfig({ loadModel: 'zip', V0: 311, zp: 0.7, ip: 0.5 }), /ZIP de P/);
  assert.throws(() => zipConfig({ loadModel: 'zip', V0: 311, zq: -0.1 }), /ZIP de Q/);
  assert.throws(() => zipConfig({ loadModel: 'banana' }), /loadModel/);
  assert.deepEqual(applyZip(null, 5, 6, 100), [5, 6]);
});

test('monofásico: a potência média absorvida de uma carga ZIP segue o polinômio da tensão (varredura de v)', () => {
  const zip = zipConfig({ loadModel: 'zip', V0: 311, zp: 0.3, ip: 0.4, zq: 0.5, iq: 0 }), P0 = 1000, Q0 = 300;
  for (const v of [0.7, 0.9, 1, 1.1]) {
    const Vhat = 311 * v, r = cplAc1Current({ Vhat, theta: 0, P: P0, Q: Q0, Imax: 1e3, Slim: 0, Vmin: 1, zip });
    const want = zipPowers({ P0, Q0, zp: 0.3, ip: 0.4, zq: 0.5, iq: 0 }, v);
    near(0.5 * Vhat * r.Ip, want.P, 1e-9, `P v=${v}`); near(0.5 * Vhat * r.Iq, want.Q, 1e-9, `Q v=${v}`);
  }
  const base = cplAc1Current({ Vhat: 280, theta: 0, P: 1000, Q: 300, Imax: 1e3, Slim: 0, Vmin: 1 }), cp = cplAc1Current({ Vhat: 280, theta: 0, P: 1000, Q: 300, Imax: 1e3, Slim: 0, Vmin: 1, zip: null });
  assert.equal(base.i, cp.i, 'sem ZIP o resultado não muda');
});

test('trifásico (alinhado e exato): P e Q realizadas seguem o ZIP; Z puro dá corrente proporcional à tensão', () => {
  const lines = (V, th) => ({ vab: V * Math.sqrt(3) * Math.cos(th + Math.PI / 6), vbc: V * Math.sqrt(3) * Math.cos(th - Math.PI / 2) });
  const i = new Float64Array(3), P0 = 9000, Q0 = 3000;
  for (const pqform of ['aligned', 'exact']) {
    const zip = zipConfig({ loadModel: 'zip', V0: 311, zp: 0.3, ip: 0.4, zq: 0.5, iq: 0 });
    for (const v of [0.8, 1, 1.1]) {
      const { vab, vbc } = lines(311 * v, 0), r = cplAc3Currents({ vab, vbc, theta: 0, P: P0, Q: Q0, Imax: 1e3, Slim: 0, Vmin: 1, pqform, zip }, i), want = zipPowers({ P0, Q0, zp: 0.3, ip: 0.4, zq: 0.5, iq: 0 }, v);
      near(r.P, want.P, 1e-9, `${pqform} P v=${v}`); near(r.Q, want.Q, 1e-9, `${pqform} Q v=${v}`);
    }
    const z = zipConfig({ loadModel: 'zip', V0: 311, zp: 1, zq: 1 }), a = lines(311, 0), b = lines(155.5, 0);
    const i1 = new Float64Array(3), i2 = new Float64Array(3);
    cplAc3Currents({ ...a, theta: 0, P: P0, Q: Q0, Imax: 1e3, Slim: 0, Vmin: 1, pqform, zip: z }, i1); cplAc3Currents({ ...b, theta: 0, P: P0, Q: Q0, Imax: 1e3, Slim: 0, Vmin: 1, pqform, zip: z }, i2);
    near(Math.hypot(...i2) / Math.hypot(...i1), 0.5, 1e-9, `${pqform} Z puro: corrente proporcional a V`);
  }
});
