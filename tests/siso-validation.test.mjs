// Validação do SisoApp contra referência independente (python-control 0.10 + NumPy/SciPy), gerada por
// scripts/reference/gen_siso_control.py em tests/fixtures/siso-python-control.json.
// Compara margens (com atraso exato quando há atraso contínuo), polos de malha fechada e resposta ao degrau
// calculados pela cadeia do app: planta processada (model.js), fatores do controlador, makeFR/margins (core),
// raízes do polinômio característico e closedLoopSS + simulate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../simulators/control-systems/siso/model.js';
import { makeFR, margins } from '../assets/js/core/control.js';
import { roots, pprod, padd, pscale, plead } from '../assets/js/core/polynomial.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/siso-python-control.json', import.meta.url), 'utf8'));
const dec = (v) => (v === 'Infinity' ? Infinity : v === '-Infinity' ? -Infinity : v === 'NaN' ? NaN : v);
const POLE = new Set(['integrator', 'real pole', 'complex pole', 'unit delay']);

function appPipeline(c) {
  const p = c.plant, Ts = p.Ts ?? 0.1;
  const cfg = { domain: p.domain, num: p.num.join(' '), den: p.den.join(' '), Ts, delay: p.delay ?? 0, pade: p.pade ?? 4,
    fnum: (c.sensor?.num ?? [1]).join(' '), fden: (c.sensor?.den ?? [1]).join(' ') };
  const P = M.computePlant(cfg);
  const d = P.discrete;
  const nf = [], df = [];
  for (const r of c.rows) (POLE.has(r.type) ? df : nf).push(M.factorPoly(r.type, r.w ?? 1, r.zeta ?? 0.707, d, P.Ts));
  const cn = pscale(pprod(nf), c.K), cd = pprod(df);
  const Lz = roots(cn).concat(P.zeros, P.fzeros), Lp = roots(cd).concat(P.poles, P.fpoles);
  const kL = plead(cn) * plead(P.num) * plead(P.fnum) / (plead(cd) * plead(P.den) * plead(P.fden));
  const fr = makeFR(Lz, Lp, kL, d, P.Ts, P.delay);
  // faixa de busca das margens: a mesma regra de analyze() em app.js
  const charFreq = (r) => { if (!d) return Math.hypot(r[0], r[1]); const m = Math.hypot(r[0], r[1]); return m < 1e-12 ? NaN : Math.hypot(Math.log(m), Math.atan2(r[1], r[0])) / P.Ts; };
  let cf = Lz.concat(Lp).map(charFreq).filter((w) => isFinite(w) && w > 1e-9);
  if (P.delay > 0) cf.push(1 / P.delay);
  if (!cf.length) cf = [1];
  let wlo = 0.05 * Math.min(...cf); const whi = d ? 0.9999 * Math.PI / P.Ts : 20 * Math.max(...cf);
  if (d) wlo = Math.min(wlo, whi / 1000);
  const mg = margins(fr, wlo / 1000, d ? whi : whi * 1000);
  const cl = roots(padd(pprod([cd, P.denR, P.fden]), pprod([cn, P.numR, P.fnum])));
  const sys = M.closedLoopSS({ num: cn, den: cd }, { num: P.numR, den: P.denR }, { num: P.fnum, den: P.fden });
  return { P, mg, cl, sys };
}

// Ordena por parte real arredondada (pares conjugados empatam) e depois pela imaginária.
const sortPairs = (a) => a.map((z) => [z[0], Math.abs(z[1]) < 1e-12 ? 0 : z[1]])
  .sort((p, q) => (Math.round(p[0] * 1e6) - Math.round(q[0] * 1e6)) || p[1] - q[1]);

for (const ref of fx.cases) {
  test(`python-control: ${ref.id}`, () => {
    const c = ref.case, { mg, cl, sys, P } = appPipeline(c);
    // margens: tolerância relativa 1e-5. A fase do app é a soma dos ângulos das raízes; raízes múltiplas (por exemplo,
    // (s + 1)³) são obtidas com erro da ordem de ε^(1/m) ≈ 1e-5, o que desloca a fase em ~1e-4° (caso three-poles-lag).
    const m = ref.margins, nearOrInf = (a, b, tol, what) => {
      b = dec(b);
      if (!Number.isFinite(b)) { assert.ok(!Number.isFinite(a), `${what}: ${a} vs ${b}`); return; }
      assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);
    };
    nearOrInf(mg.pm.pm, m.pm, 1e-5, 'margem de fase');
    nearOrInf(mg.gm.gm, m.gm, 1e-5, 'margem de ganho');
    if (Number.isFinite(dec(m.pm))) nearOrInf(mg.pm.w, m.wpm, 1e-5, 'cruzamento de ganho');
    if (Number.isFinite(dec(m.gm))) nearOrInf(mg.gm.w, m.wgm, 1e-5, 'cruzamento de fase');
    // polos de malha fechada (mesmo conjunto; tolerância relativa ao módulo)
    const a = sortPairs(cl), b = sortPairs(ref.clPoles);
    assert.equal(a.length, b.length, 'número de polos');
    a.forEach((z, i) => assert.ok(Math.hypot(z[0] - b[i][0], z[1] - b[i][1]) <= 1e-7 * Math.max(1, Math.hypot(...b[i])), `polo ${i}: ${z} vs ${b[i]}`));
    // degrau r → y nos instantes da referência (uniformes)
    const t = ref.step.t, y = ref.step.y, K = t.length, dt = t[1] - t[0];
    const one = new Float64Array(K).fill(1), zero = new Float64Array(K);
    const [yy] = M.simulate(sys, [one, zero, zero, zero], dt, P.discrete);
    const scale = Math.max(1, ...y.map(Math.abs));
    let err = 0; for (let k = 0; k < K; k++) err = Math.max(err, Math.abs(yy[k] - y[k]));
    assert.ok(err <= 1e-8 * scale, `degrau: erro máximo ${err}`);
  });
}

test('referência registra versões e convenções', () => {
  assert.match(fx.meta.control, /^0\.\d+/);
  assert.ok(fx.cases.length >= 10);
});
