// Transformadas inversas de Clarke/Park pelo caminho completo do FastSim (modelo → compilação → motor), contra as projeções escritas
// aqui a partir das definições de docs/FAST-SIM.md (linhas 328-330): eixo d na fase a com θ = 0 (refaxis = d) ou o eixo q (refaxis = q),
// q adiantado (lead) ou atrasado (lag) de 90°, escala de amplitude (k = 2/3) ou de potência (k = √(2/3)), com ou sem componente zero.
// Cobre dq2abc, ab2abc, ab2dq e dq2ab (matriz de cobertura por componente: docs/validation/COBERTURA-COMPONENTES.md), que antes só
// tinham ida e volta e comparação com cópia do código anterior. Tolerância 1e-9 (as entradas vêm de senos e rampas em ponto flutuante).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-tr-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const f = 50, w = 2 * Math.PI * f, dt = 1e-4, tStop = 0.02, TOL = 1e-9, PHI = 0.4;
const run = (components, names) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'tr', netlist: {components: [...components, ...names.map((n) => C('P' + n, 'probe', {u: n}, {name: n}))]},
  simulation: {tStop, dt, decimation: 1}}, {}, {loader});
const OPTIONS = [];
for (const scaling of ['amplitude', 'power']) for (const zeroseq of ['no', 'yes']) for (const refaxis of ['d', 'q']) for (const qaxis of ['lead', 'lag']) OPTIONS.push({scaling, zeroseq, refaxis, qaxis});
// eixos d e q em função de θ (docs/FAST-SIM.md:341)
const axes = (th, {refaxis, qaxis}) => { const s = qaxis === 'lag' ? -Math.PI / 2 : Math.PI / 2, d = refaxis === 'q' ? th - s : th; return [d, d + s]; };
const k3 = (scaling) => (scaling === 'power' ? Math.sqrt(2 / 3) : 1);          // inversa: x = k3·Σ (componente · cos(eixo − fase))
const z3 = (scaling) => (scaling === 'power' ? 1 / Math.sqrt(3) : 1);          // inversa da componente zero
const PH = [0, 2 * Math.PI / 3, -2 * Math.PI / 3];
const vec = (r, n, k) => r.signals[n][k];               // sinal vetorial: um vetor de amostras por componente
const theta = C('TH', 'ramp', {y: 'th'}, {slope: w});
const close = (got, exp, msg) => assert.ok(Math.abs(got - exp) <= TOL * Math.max(1, Math.abs(exp)), `${msg}: ${got} != ${exp}`);

test('dq2abc: dq constante (A, B, Z) e θ = ωt dão a projeção inversa em abc, nas 16 combinações de opções', async () => {
  const A = 7, B = -2, Z = 1.5;
  for (const p of OPTIONS) {
    const n = p.zeroseq === 'yes' ? 3 : 2, src = [C('D', 'constant', {y: 'd'}, {value: A}), C('Q', 'constant', {y: 'q'}, {value: B}), C('Z', 'constant', {y: 'z'}, {value: Z}),
      C('M', 'mux', {u1: 'd', u2: 'q', ...(n === 3 ? {u3: 'z'} : {}), y: 'dq'}, {n})];
    const r = await run([...src, theta, C('T', 'dq2abc', {dq: 'dq', theta: 'th', abc: 'abc'}, p)], ['abc', 'th']);
    const th = Array.from(r.signals.th);
    for (let i = 0; i < th.length; i++) {
      const [ad, aq] = axes(th[i], p);
      for (let k = 0; k < 3; k++) {
        const exp = k3(p.scaling) * (A * Math.cos(ad - PH[k]) + B * Math.cos(aq - PH[k])) + (n === 3 ? z3(p.scaling) * Z : 0);
        close(vec(r, 'abc', k)[i], exp, `${JSON.stringify(p)} t=${i * dt} fase ${k}`);
      }
    }
  }
});

test('ab2abc: αβ girante de amplitude A dá o conjunto trifásico equilibrado (e a componente zero somada), nas duas escalas', async () => {
  const A = 5, Z = -0.8;
  for (const scaling of ['amplitude', 'power']) for (const zeroseq of ['no', 'yes']) {
    const n = zeroseq === 'yes' ? 3 : 2, s = scaling === 'power' ? Math.sqrt(3 / 2) : 1;
    const src = [C('SA', 'sine', {y: 'al'}, {amp: A * s, f, phase: 90}), C('SB', 'sine', {y: 'be'}, {amp: A * s, f}), C('Z', 'constant', {y: 'z'}, {value: Z}),
      C('M', 'mux', {u1: 'al', u2: 'be', ...(n === 3 ? {u3: 'z'} : {}), y: 'ab'}, {n})];
    const r = await run([...src, C('T', 'ab2abc', {ab: 'ab', abc: 'abc'}, {scaling, zeroseq})], ['abc']);
    const N = r.signals.abc[0].length;
    for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) {
      const exp = A * Math.cos(w * i * dt - PH[k]) + (n === 3 ? z3(scaling) * Z : 0);
      close(vec(r, 'abc', k)[i], exp, `${scaling}/${zeroseq} t=${i * dt} fase ${k}`);
    }
  }
});

test('ab2dq: αβ girante A·(cos ωt, sen ωt) com θ = ωt + φ dá dq constante, projeção nos eixos, nas oito combinações', async () => {
  const A = 3;
  for (const zeroseq of ['no', 'yes']) for (const refaxis of ['d', 'q']) for (const qaxis of ['lead', 'lag']) {
    const p = {zeroseq, refaxis, qaxis}, n = zeroseq === 'yes' ? 3 : 2;
    const src = [C('SA', 'sine', {y: 'al'}, {amp: A, f, phase: 90}), C('SB', 'sine', {y: 'be'}, {amp: A, f}), C('Z', 'constant', {y: 'z'}, {value: 0.25}),
      C('M', 'mux', {u1: 'al', u2: 'be', ...(n === 3 ? {u3: 'z'} : {}), y: 'ab'}, {n}), C('TH', 'ramp', {y: 'th'}, {slope: w, y0: PHI}), C('T', 'ab2dq', {ab: 'ab', theta: 'th', dq: 'dq'}, p)];
    const r = await run(src, ['dq', 'th']);
    const th = Array.from(r.signals.th);
    for (let i = 0; i < th.length; i++) {
      const al = A * Math.cos(w * i * dt), be = A * Math.sin(w * i * dt), [ad, aq] = axes(th[i], p);
      close(vec(r, 'dq', 0)[i], al * Math.cos(ad) + be * Math.sin(ad), `${JSON.stringify(p)} d t=${i * dt}`);
      close(vec(r, 'dq', 1)[i], al * Math.cos(aq) + be * Math.sin(aq), `${JSON.stringify(p)} q t=${i * dt}`);
      if (n === 3) close(vec(r, 'dq', 2)[i], 0.25, `${JSON.stringify(p)} zero`);
    }
  }
});

test('dq2ab: dq constante e θ = ωt dão αβ = d·(cos θd, sen θd) + q·(cos θq, sen θq), nas oito combinações', async () => {
  const A = 4, B = 1.5;
  for (const zeroseq of ['no', 'yes']) for (const refaxis of ['d', 'q']) for (const qaxis of ['lead', 'lag']) {
    const p = {zeroseq, refaxis, qaxis}, n = zeroseq === 'yes' ? 3 : 2;
    const src = [C('D', 'constant', {y: 'd'}, {value: A}), C('Q', 'constant', {y: 'q'}, {value: B}), C('Z', 'constant', {y: 'z'}, {value: -1}),
      C('M', 'mux', {u1: 'd', u2: 'q', ...(n === 3 ? {u3: 'z'} : {}), y: 'dq'}, {n})];
    const r = await run([...src, theta, C('T', 'dq2ab', {dq: 'dq', theta: 'th', ab: 'ab'}, p)], ['ab', 'th']);
    const th = Array.from(r.signals.th);
    for (let i = 0; i < th.length; i++) {
      const [ad, aq] = axes(th[i], p);
      close(vec(r, 'ab', 0)[i], A * Math.cos(ad) + B * Math.cos(aq), `${JSON.stringify(p)} α t=${i * dt}`);
      close(vec(r, 'ab', 1)[i], A * Math.sin(ad) + B * Math.sin(aq), `${JSON.stringify(p)} β t=${i * dt}`);
      if (n === 3) close(vec(r, 'ab', 2)[i], -1, `${JSON.stringify(p)} zero`);
    }
  }
});
