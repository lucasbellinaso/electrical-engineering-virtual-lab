// Transformadores de 4, 5 e 6 enrolamentos pelo caminho completo do FastSim (modelo → compilação → motor), contra valores calculados
// aqui a partir do comportamento documentado, nunca do código do motor. Fecha as lacunas transformer4, transformer5 e transformer6 da
// matriz de cobertura por componente (docs/validation/COBERTURA-COMPONENTES.md), que antes nenhum teste simulava.
//
// Comportamento usado (citações):
// - docs/FAST-SIM.md:230 e :695: pinos w1a, w1b … wNa, wNb; níveis `ideal` e `equivalent` nos transformadores de 3 a 6 enrolamentos.
// - docs/FAST-SIM.md:693 e assets/js/help/components/fastsim/transformer.pt-BR.json:181: nível ideal, v_k/n_k iguais e Σ n_k·i_k = 0.
// - docs/FAST-SIM.md:694 e transformer.pt-BR.json:208, :212: nível equivalente, v_k = r_k i_k + ℓ_k di_k/dt + e_k, e_k = (n_k/n_1) e_1,
//   e_1 = L_m di_m/dt, i_c = e_1/r_par, n_1 (i_1 − i_m − i_c) + Σ_{k≥2} n_k i_k = 0; correntes de indutância começam em zero.
// - transformer.pt-BR.json:216-217 (docs/FAST-SIM.md:700): cada dispersão ℓ_k > 0 recebe 1 GΩ em paralelo; com ℓ_k = 0 nada é acrescentado.
// - transformer.pt-BR.json:366: o primeiro terminal de cada enrolamento (wka) é o do ponto e a corrente é positiva entrando por ele.
// - assets/js/help/components/fastsim/vsine.pt-BR.json:183 e :191: a fonte é V·sen(ωt + φ) e o valor gravado é o exato do instante.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-trmulti-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const Vpk = 100, f = 50, w = 2 * Math.PI * f, PH = 30 * Math.PI / 180;
// espiras, carga de cada enrolamento (o 1 é o primário, sem carga), resistência série e dispersão do nível equivalente
const NS = [1, 0.5, 2, 3, 1.5, 0.8], RL = [0, 10, 20, 30, 15, 25], RR = [20, 0.5, 1, 2, 0.3, 0.7], LL = [2e-3, 1e-3, 3e-3, 0, 2e-3, 1e-3];
const LM = 0.02, RPAR = 2000, RLEAK = 1e9;

/** Fonte vsine no primário (amperímetro A1 entrando no ponto) e, em cada enrolamento k ≥ 2, carga R_k com amperímetro A_k (corrente
 * entrando pelo ponto wka) e voltímetro V_k (wka − wkb). Os secundários têm wkb na terra (referência de cada lado). */
function build(N, params, dt, tStop) {
  const ports = {}, comps = [C('Vs', 'vsine', {p: 'a', n: '0'}, {Vpk, f, phase: 30}), C('A1', 'ammeter', {p: 'a', n: 'w1a', i: 'i1'}), C('V1', 'voltmeter', {p: 'w1a', n: '0', v: 'v1'})];
  for (let k = 1; k <= N; k++) {
    ports[`w${k}a`] = `w${k}a`; ports[`w${k}b`] = '0';
    if (k > 1) comps.push(C('L' + k, 'resistor', {p: 'l' + k, n: '0'}, {R: RL[k - 1]}), C('A' + k, 'ammeter', {p: 'l' + k, n: `w${k}a`, i: 'i' + k}), C('V' + k, 'voltmeter', {p: `w${k}a`, n: '0', v: 'v' + k}));
  }
  comps.push(C('T', 'transformer' + N, ports, params));
  return runModel({format: 'eevl-fastsim-model', version: 1, name: 'tr' + N, netlist: {components: comps}, simulation: {tStop, dt, decimation: 1}}, {}, {loader});
}

test('transformer4/5/6 ideais com cargas resistivas: v_k = (n_k/n_1)·v_1, i_k = −v_k/R_k, i_1 = Σ (n_k/n_1)²·v_1/R_k e Σ n_k·i_k = 0', async () => {
  // Tolerância 1e-9·max(1, |esperado|): o nível ideal não tem estados (restrições algébricas na matriz nodal, transformer.pt-BR.json:185),
  // então o único erro é de ponto flutuante; é a mesma tolerância do caso transformer3 (tests/fastsim-phase2.test.mjs:255).
  const TOL = 1e-9, dt = 1e-5;
  for (const N of [4, 5, 6]) {
    const params = {level: 'ideal'};
    for (let k = 1; k <= N; k++) params['n' + k] = NS[k - 1];
    const r = await build(N, params, dt, 0.02);
    const close = (got, exp, msg) => assert.ok(Math.abs(got - exp) <= TOL * Math.max(1, Math.abs(exp)), `N=${N} ${msg}: ${got} != ${exp}`);
    for (let j = 0; j < r.t.length; j++) {
      const v1 = Vpk * Math.sin(w * r.t[j] + PH);
      close(r.signals.V1[j], v1, `v1 t=${r.t[j]}`);
      let i1 = 0, mmf = NS[0] * r.signals.A1[j];
      for (let k = 2; k <= N; k++) {
        const vk = (NS[k - 1] / NS[0]) * v1;
        close(r.signals['V' + k][j], vk, `v${k}`);
        close(r.signals['A' + k][j], -vk / RL[k - 1], `i${k}`);   // a carga devolve ao ponto: i_k entra por wka com sinal oposto à corrente da carga
        i1 += (NS[k - 1] / NS[0]) ** 2 * v1 / RL[k - 1];
        mmf += NS[k - 1] * r.signals['A' + k][j];
      }
      close(r.signals.A1[j], i1, `i1 t=${r.t[j]}`);
      close(mmf, 0, `Σ n_k i_k t=${r.t[j]}`);
    }
  }
});

// aritmética complexa mínima para os fasores
const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const inv = (a) => { const d = a.re * a.re + a.im * a.im; return cx(a.re / d, -a.im / d); }, scale = (a, s) => cx(a.re * s, a.im * s), abs = (a) => Math.hypot(a.re, a.im);

test('transformer4/5/6 no nível equivalente (r_k, ℓ_k, L_m ∥ r_par): regime senoidal contra a solução fasorial do circuito documentado', async () => {
  // Fasores com a convenção x(t) = Im(X·e^{jωt}) (fonte V·sen(ωt + φ) → V1 = V·e^{jφ}). Do circuito de transformer.pt-BR.json:208-212:
  //   enrolamento k ≥ 2 com carga: −R_k I_k = Z_k I_k + (n_k/n_1) E_1 → I_k = −(n_k/n_1) E_1 / (R_k + Z_k), Z_k = r_k + (jωℓ_k ∥ 1 GΩ);
  //   primário: I_1 = E_1·Y, Y = 1/(jωL_m) + 1/r_par + Σ (n_k/n_1)²/(R_k + Z_k), e V_1 = Z_1 I_1 + E_1 → E_1 = V_1/(1 + Z_1 Y).
  // Tolerância 1e-6·|X| no último ciclo. O modo mais lento é a corrente contínua de magnetização, que decai com τ = L_m/R_th, R_th =
  // r_1 ∥ r_par ∥ (R_k + r_k)(n_1/n_k)² (as dispersões são curtas nessa escala de tempo); o teste exige janela depois de 20τ (e^{−20} ≈ 2e-9).
  // O resto é a discretização do motor com fonte no ponto médio (vsine.pt-BR.json:191), muito abaixo disso com ωΔt = 6e-3 (observado ~1e-10).
  const dt = 2e-5, tStop = 0.4, per = Math.round(1 / f / dt);
  for (const N of [4, 5, 6]) {
    const params = {level: 'equivalent', lm: LM, rpar: RPAR};
    for (let k = 1; k <= N; k++) Object.assign(params, {['n' + k]: NS[k - 1], ['r' + k]: RR[k - 1], ['ll' + k]: LL[k - 1]});
    let gth = 1 / RR[0] + 1 / RPAR;
    for (let k = 2; k <= N; k++) gth += (NS[k - 1] / NS[0]) ** 2 / (RL[k - 1] + RR[k - 1]);
    assert.ok(tStop - 1 / f > 20 * LM * gth, `N=${N}: a janela começa antes de 20τ`);
    const zs = (k) => { const l = LL[k - 1]; return add(cx(RR[k - 1]), l > 0 ? inv(add(inv(cx(0, w * l)), cx(1 / RLEAK))) : cx(0)); };
    const V1 = cx(Vpk * Math.cos(PH), Vpk * Math.sin(PH)), Zload = {};
    let Y = add(inv(cx(0, w * LM)), cx(1 / RPAR));
    for (let k = 2; k <= N; k++) { Zload[k] = add(zs(k), cx(RL[k - 1])); Y = add(Y, scale(inv(Zload[k]), (NS[k - 1] / NS[0]) ** 2)); }
    const E1 = mul(V1, inv(add(cx(1), mul(zs(1), Y))));
    const phasors = {A1: mul(E1, Y), V1};
    for (let k = 2; k <= N; k++) { const Ik = scale(mul(E1, inv(Zload[k])), -NS[k - 1] / NS[0]); phasors['A' + k] = Ik; phasors['V' + k] = scale(Ik, -RL[k - 1]); }
    const r = await build(N, params, dt, tStop), n = r.t.length;
    for (const [name, X] of Object.entries(phasors)) {
      let err = 0;
      for (let j = n - per; j < n; j++) err = Math.max(err, Math.abs(r.signals[name][j] - (X.re * Math.sin(w * r.t[j]) + X.im * Math.cos(w * r.t[j]))));
      assert.ok(err <= 1e-6 * abs(X), `N=${N} ${name}: erro ${err} para |X| = ${abs(X)}`);
    }
  }
});
