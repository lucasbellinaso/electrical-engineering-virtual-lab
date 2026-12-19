// Bloco nlss (Non-linear state space, estilo S-Function): contínuo integrado pelo solver (rk4/heun/rosenbrock/euler) e discreto x[k+1] = f(x,u,k).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-nlss-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

/** Modelo: constante `u` -> nlss -> probes y1..ynout. */
const model = ({ functions, params, nin = 1, nout = 1, u = '0', sim = {}, init = '' }) => ({
  format: 'eevl-fastsim-model', version: 1, name: 'nlss', constants: {}, parameters: {}, states: {},
  scripts: { init, functions, post: '' },
  simulation: { tStop: 1, dt: 1e-3, decimation: 1, ...sim },
  netlist: { components: [
    { id: 'C1', type: 'constant', params: { value: u }, ports: { y: 'u' } },
    { id: 'N1', type: 'nlss', params: { nin, nout, ...params }, ports: { u1: 'u', ...Object.fromEntries(Array.from({ length: nout }, (_, k) => [`y${k + 1}`, `y${k + 1}`])) } },
    ...Array.from({ length: nout }, (_, k) => ({ id: `P${k + 1}`, type: 'probe', params: { name: `y${k + 1}` }, ports: { u: `y${k + 1}` } })),
  ] },
});
const run = (m) => runModel(m, {}, { loader });
const maxErr = (t, y, ref) => { let e = 0; for (let k = 0; k < t.length; k++) e = Math.max(e, Math.abs(y[k] - ref(t[k]))); return e; };

/** Referência independente: RK4 de passo fino (h) de x' = F(t, x). */
function rk4(F, x0, T, h) {
  const out = [{ t: 0, x: x0.slice() }]; let x = x0.slice(), t = 0;
  const add = (a, b, s) => a.map((v, i) => v + s * b[i]);
  while (t < T - 1e-12) {
    const k1 = F(t, x), k2 = F(t + h / 2, add(x, k1, h / 2)), k3 = F(t + h / 2, add(x, k2, h / 2)), k4 = F(t + h, add(x, k3, h));
    x = x.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])); t += h; out.push({ t, x: x.slice() });
  }
  return (tq, j) => out[Math.min(out.length - 1, Math.round(tq / h))].x[j];
}

test('ẋ = −x: solução exata e^{−t} (rk4, heun, rosenbrock)', async () => {
  const fn = 'function dx = f(x, u, t)\n  dx = -x;\nend\nfunction y = g(x, u, t)\n  y = x;\nend\n';
  const tol = { rk4: 1e-12, heun: 1e-6, rosenbrock: 1e-6 };
  for (const method of ['rk4', 'heun', 'rosenbrock']) {
    const r = await run(model({ functions: fn, params: { x0: '1', method } }));
    const e = maxErr(r.t, r.signals.y1, (t) => Math.exp(-t));
    assert.ok(e < tol[method], `${method}: erro ${e}`);
  }
});

test('pêndulo não linear: θ″ = −(g/L) sin θ − c θ′ + u, contra RK4 de passo fino', async () => {
  const fn = 'function dx = f(x, u, t, w2, c)\n  dx = [x(2); -w2*sin(x(1)) - c*x(2) + u];\nend\nfunction y = g(x, u, t, w2, c)\n  y = x(1);\nend\n';
  const w2 = 9.81 / 0.5, c = 0.1;
  const r = await run(model({ functions: fn, u: '0.2', params: { x0: '[2.5 0]', args: 'w2, c' }, init: `w2 = ${w2}; c = ${c};`, sim: { tStop: 5, dt: 1e-3 } }));
  const ref = rk4((t, x) => [x[1], -w2 * Math.sin(x[0]) - c * x[1] + 0.2], [2.5, 0], 5, 1e-4);
  const e = maxErr(r.t, r.signals.y1, (t) => ref(t, 0));
  assert.ok(e < 1e-8, `erro máximo ${e}`);
  assert.ok(Math.max(...r.signals.y1) > 2.4 && Math.min(...r.signals.y1) < 0.5);
});

test('Van der Pol (μ = 1) com duas saídas (x1 e x2)', async () => {
  const fn = 'function dx = vdp(x, u, t, mu)\n  dx = [x(2); mu*(1 - x(1)^2)*x(2) - x(1)];\nend\n';
  const r = await run(model({ functions: fn, nout: 2, params: { fn: 'vdp', gn: '', x0: '[2 0]', args: 'mu' }, init: 'mu = 1;', sim: { tStop: 20, dt: 2e-3 } }));
  const ref = rk4((t, x) => [x[1], (1 - x[0] * x[0]) * x[1] - x[0]], [2, 0], 20, 1e-4);
  assert.ok(maxErr(r.t, r.signals.y1, (t) => ref(t, 0)) < 1e-6);
  assert.ok(maxErr(r.t, r.signals.y2, (t) => ref(t, 1)) < 1e-6);
  const amp = Math.max(...Array.from(r.signals.y1).slice(5000));
  assert.ok(Math.abs(amp - 2.0086) < 0.01, `amplitude do ciclo limite ${amp}`);   // ciclo limite de Van der Pol: pico ≈ 2,0086
});

test('motor CC com atrito de Coulomb (regularizado): corrente e velocidade', async () => {
  const fn = 'function dx = mot(x, u, t, R, L, Ke, J, B, Tc, epsf)\n  dx = [(u - R*x(1) - Ke*x(2))/L; (Ke*x(1) - B*x(2) - Tc*tanh(x(2)/epsf))/J];\nend\n';
  const P = { R: 1, L: 5e-3, Ke: 0.1, J: 1e-3, B: 1e-4, Tc: 0.02, epsf: 0.05 };
  const r = await run(model({ functions: fn, nout: 2, u: '12', params: { fn: 'mot', gn: '', x0: '[0 0]', args: 'R, L, Ke, J, B, Tc, epsf' },
    init: Object.entries(P).map(([k, v]) => `${k} = ${v};`).join(' '), sim: { tStop: 1, dt: 1e-4 } }));
  const ref = rk4((t, x) => [(12 - P.R * x[0] - P.Ke * x[1]) / P.L, (P.Ke * x[0] - P.B * x[1] - P.Tc * Math.tanh(x[1] / P.epsf)) / P.J], [0, 0], 1, 1e-5);
  assert.ok(maxErr(r.t, r.signals.y1, (t) => ref(t, 0)) < 1e-6, 'corrente');
  assert.ok(maxErr(r.t, r.signals.y2, (t) => ref(t, 1)) < 1e-6, 'velocidade');
  const w = r.signals.y2[r.signals.y2.length - 1];   // regime: Ke·i = B·ω + Tc·tanh, i = (12 − Ke ω)/R
  assert.ok(Math.abs(w - 117.6) < 1, `velocidade em regime ${w}`);
});

test('discreto: x[k+1] = 0,9 x + u, saída segurada entre amostras e k passado à função', async () => {
  const fn = 'function xn = f(x, u, k)\n  xn = 0.9*x + u;\nend\nfunction y = g(x, u, k)\n  y = x;\nend\n';
  const r = await run(model({ functions: fn, u: '1', params: { domain: 'discrete', Ts: '0.01', x0: '0' }, sim: { tStop: 0.2, dt: 1e-3 } }));
  const y = r.signals.y1, ts = r.times.y1;   // sinal discreto: só as amostras (offset + n·Ts), saída segurada entre elas
  assert.equal(y.length, 21);   // t = 0, Ts, …, 0,2 s
  for (let n = 0; n < y.length; n++) { assert.ok(Math.abs(y[n] - 10 * (1 - 0.9 ** n)) < 1e-12, `n=${n}`); assert.ok(Math.abs(ts[n] - 0.01 * n) < 1e-12); }
  const kidx = await run(model({ functions: 'function xn = f(x, u, k)\n  xn = k;\nend\nfunction y = g(x, u, k)\n  y = x;\nend\n', params: { domain: 'discrete', Ts: '0.01', x0: '-1' }, sim: { tStop: 0.05, dt: 1e-3 } }));
  assert.deepEqual(Array.from(kidx.signals.y1).slice(0, 5), [-1, 0, 1, 2, 3]);   // x[k+1] = k
});

test('sem passagem direta não há laço algébrico; com passagem direta o laço é erro', async () => {
  const fn = 'function dx = f(x, u, t)\n  dx = -x + u;\nend\nfunction y = g(x, u, t)\n  y = x;\nend\nfunction y = h(x, u, t)\n  y = x + u;\nend\n';
  const loop = (params) => ({
    ...model({ functions: fn, params: { x0: '1', ...params } }),
    netlist: { components: [
      { id: 'N1', type: 'nlss', params: { nin: 1, nout: 1, x0: '1', ...params }, ports: { u1: 'v', y1: 'y' } },
      { id: 'K', type: 'gain', params: { K: '-2' }, ports: { u: 'y', y: 'v' } },
      { id: 'P', type: 'probe', params: { name: 'y' }, ports: { u: 'y' } },
    ] },
  });
  const r = await run(loop({}));   // x' = −x − 2x = −3x
  assert.ok(maxErr(r.t, r.signals.y, (t) => Math.exp(-3 * t)) < 1e-9);
  await assert.rejects(run(loop({ gn: 'h', feedthrough: 'yes' })), /laço algébrico/);
});

test('entradas inválidas: função com tamanho errado, método desconhecido, y = x com nout ≠ n', async () => {
  const fn = 'function dx = f(x, u, t)\n  dx = [x; x];\nend\nfunction y = g(x, u, t)\n  y = x;\nend\n';
  await assert.rejects(run(model({ functions: fn, params: { x0: '1' } })), /devolveu 2 elemento\(s\); esperado 1/);
  await assert.rejects(run(model({ functions: 'function dx = f(x, u, t)\n dx = -x;\nend\nfunction y = g(x,u,t)\n y = x;\nend\n', params: { x0: '1', method: 'foo' } })), /method 'foo' inválido/);
  await assert.rejects(run(model({ functions: 'function dx = f(x, u, t)\n dx = -x;\nend\n', nout: 2, params: { x0: '1', gn: '' } })), /nout \(2\) deve ser igual/);
  await assert.rejects(run(model({ functions: 'function dx = f(x, u, t)\n dx = 1/0 - 1/0;\nend\nfunction y = g(x,u,t)\n y = x;\nend\n', params: { x0: '1' } })), /não finito/);
});

/* ---------------- exemplos, texto e editor ---------------- */
import { readFileSync } from 'node:fs';
import { parseModelText, printModelText, mergeTextIntoModel } from '../assets/js/fastsim/text-model.js';
import { createRegistry } from '../assets/js/editor/document.js';
import { fastsimDomain, getSpec, FASTSIM_CATEGORIES } from '../assets/js/editor/domains/fastsim.js';
import { EXAMPLES } from '../experiments/fast-sim/examples.js';
import { parseEvlmModel } from '../assets/js/evlm/fastsim-view.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { makeLoader } from './helpers/harness.mjs';

const example = (id) => { const p = parseEvlmModel(readFileSync(new URL(`../experiments/fast-sim/examples/${id}.evlm`, import.meta.url), 'utf8')); assert.equal(p.ok, true, JSON.stringify(p.errors)); return mergeTextIntoModel(null, p).model; };

test('exemplo pêndulo: contra RK4 de passo fino', async () => {
  const r = await run(example('nlss-pendulum'));
  const [g, L, m, c, th0, T0] = [9.81, 0.5, 0.2, 0.15, 2.5, 0.3];
  const ref = rk4((t, x) => [x[1], -(g / L) * Math.sin(x[0]) - c * x[1] + (t >= 4 ? T0 : 0) / (m * L * L)], [th0, 0], 8, 1e-4);
  const e = maxErr(r.t, r.signals.theta, (t) => ref(t, 0));
  assert.ok(e < 5e-3, `erro ${e}`);   // o degrau em t = 4 s cai entre amostras de dt = 1 ms: diferença de ordem dt
  assert.ok(Math.abs(r.signals.theta[0] - th0) < 1e-12);
});

test('exemplo Van der Pol: ciclo limite (pico ≈ 2,0086) e referência', async () => {
  const r = await run(example('nlss-van-der-pol'));
  const ref = rk4((t, x) => [x[1], (1 - x[0] * x[0]) * x[1] - x[0]], [0.2, 0], 30, 1e-4);
  assert.ok(maxErr(r.t, r.signals.x1, (t) => ref(t, 0)) < 1e-5);
  const tail = Array.from(r.signals.x1).slice(Math.floor(r.signals.x1.length * 0.5));
  assert.ok(Math.abs(Math.max(...tail) - 2.0086) < 0.01);
});

test('exemplo motor CC com atrito de Coulomb: aderência abaixo de Tc·R/Ke (0,2 V) e regime em 12 V', async () => {
  const r = await run(example('nlss-dc-motor-coulomb'));
  const Ke = 0.1, Tc = 0.02, B = 1e-4, R = 1, wc = 0.05, i0 = r.t.findIndex((t) => t >= 0.5);
  assert.ok(Math.abs(r.signals.w[i0]) < 0.1, `parado com 0,15 V: ${r.signals.w[i0]}`);   // Ke·V/R = 0,015 < Tc: só um deslizamento residual (regularização tanh)
  const ref = rk4((t, x) => { const u = t >= 0.6 ? 12 : t >= 0.2 ? 0.15 : 0; return [(u - R * x[0] - Ke * x[1]) / 5e-3, (Ke * x[0] - B * x[1] - Tc * Math.tanh(x[1] / wc)) / 1e-3]; }, [0, 0], 1, 1e-5);
  assert.ok(maxErr(r.t, r.signals.w, (t) => ref(t, 1)) < 1e-2, 'velocidade contra RK4 de passo fino (a regularização tanh, wc = 0,05 rad/s, é mais rápida que dt na partida: erro máx. ≈ 2e-3 rad/s)');
  const F = (w) => Ke * (12 - Ke * w) / R - B * w - Tc * Math.tanh(w / wc);   // regime a 12 V (F(w) = 0, bissecção): o rotor tende a ele
  let lo = 0, hi = 200; for (let k = 0; k < 100; k++) { const mid = (lo + hi) / 2; if (F(mid) > 0) lo = mid; else hi = mid; }
  assert.ok(r.signals.w.at(-1) < lo && r.signals.w.at(-1) > 0.95 * lo, `${r.signals.w.at(-1)} → ${lo}`);
});

test('texto: nlss imprime e relê (idempotente) e roda igual', async () => {
  const m1 = example('nlss-van-der-pol');
  const text = printEvlmModel(m1).text, p2 = parseEvlmModel(text);
  assert.equal(p2.ok, true, JSON.stringify(p2.errors));
  const m2 = mergeTextIntoModel(null, p2).model;
  assert.equal(printEvlmModel(m2).text, text);
  assert.match(text, /nlss\(/);
  const a = await run(m1), b = await run(m2);
  assert.deepEqual(Array.from(a.signals.x1), Array.from(b.signals.x1));
});

test('editor: bloco na categoria Scripts, portas nin/nout, equação padrão na face (contínuo e discreto)', async () => {
  const registry = createRegistry([fastsimDomain]);
  const d = registry.getType('nlss');
  assert.ok(FASTSIM_CATEGORIES.find((c) => c.id === 'scripts').types.includes('nlss'));
  const params = (over = {}) => ({ ...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...over });
  const ids = (p) => getSpec('nlss', p).ports.map((q) => q.id);
  assert.deepEqual(ids(params()), ['u1', 'y1']);
  assert.deepEqual(ids(params({ nin: 2, nout: 3 })), ['u1', 'u2', 'y1', 'y2', 'y3']);
  const view = await import('../assets/js/editor/domains/fastsim-view.js');
  const fake = { createElementNS: (ns, tag) => ({ tag, attrs: {}, children: [], style: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; } }) };
  const tex = (p) => { const out = view.fastsimSymbolRenderer({ id: 'N', type: 'nlss', domainId: d.domainId, position: { x: 0, y: 0 }, rotation: 0, mirror: false, params: p }, { document: fake }); const all = []; const walk = (n) => { all.push(n); for (const c of n.children ?? []) walk(c); }; walk(out.node); return all.map((n) => n.attrs?.['data-tex']).filter(Boolean); };
  assert.deepEqual(tex(params()), ['\\dot{x}=f(x,u,t)', 'y=g(x,u,t)']);
  assert.deepEqual(tex(params({ domain: 'discrete' })), ['x[k{+}1]=f(x,u,k)', 'y=g(x,u,k)']);
  assert.ok(EXAMPLES.some((e) => e.id === 'nlss-pendulum') && EXAMPLES.some((e) => e.id === 'nlss-van-der-pol') && EXAMPLES.some((e) => e.id === 'nlss-dc-motor-coulomb'));
});
