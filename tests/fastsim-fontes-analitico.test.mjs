// Fontes CA controladas e de corrente multifásicas pelo caminho completo do FastSim (modelo → compilação → motor), contra valores
// calculados aqui a partir do comportamento documentado, nunca do código do motor. Fecha as lacunas vsinec, isine2p, isine2pc, isine3p e
// isine3pc da matriz de cobertura por componente (docs/validation/COBERTURA-COMPONENTES.md).
//
// Comportamento usado (citações):
// - docs/FAST-SIM.md:68-69: variante bifásica, a segunda fase atrasa `shift` graus (90, 120 ou 180).
// - docs/FAST-SIM.md:69-72: variante de controle externo (amplitude, frequência em Hz e fase em graus por pinos); o ângulo integra a
//   frequência (onda contínua quando ela muda), pino solto usa a propriedade e a saída responde um passo depois.
// - assets/js/help/components/fastsim/isine.pt-BR.json:185 e :189 (vsine.pt-BR.json:183 e :187): i_m(t) = Ipk·sen(2πf(t − ts) + φ − mδ) + Ioff,
//   δ = shift (duas fases) ou 120° (três fases), e antes de ts o valor inicial (beforeStart = initial) ou só o offset.
// - isine.pt-BR.json:193 (vsine.pt-BR.json:191): a saída gravada no fim do passo usa o valor exato naquele instante.
// - isine.pt-BR.json:121 e :125 (vsine.pt-BR.json:119 e :123): θ_{k+1} = θ_k + 2π f_k Δt, θ_0 = 0, i_m(t_k) = Ioff + A_k·sen(θ_k + φ_k − mδ);
//   o valor calculado no passo k é aplicado durante o passo e aparece gravado um passo depois (texto da linha :126 / :124).
// - isine.pt-BR.json:20 e :36: a corrente atravessa a fonte de p (a) para n (an), isto é, sai por n para o circuito externo.
//
// Tolerâncias: 1e-9·max(1, |esperado|). As cargas são resistores puros (sem estados), então a tensão é R·i no mesmo instante e o único
// erro é de ponto flutuante: o ângulo das versões controladas é uma soma de até 2000 parcelas 2πfΔt (erro observado ~1e-12).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fontes-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const TOL = 1e-9, dt = 1e-5, tStop = 0.02, RAD = Math.PI / 180;
const run = (components) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'fontes', netlist: {components}, simulation: {tStop, dt, decimation: 1}}, {}, {loader});
// carga resistiva do nó `n` à terra, com voltímetro e sonda gravando `v<n>`
const load = (n, R) => [C('R' + n, 'resistor', {p: n, n: '0'}, {R}), C('M' + n, 'voltmeter', {p: n, v: 'v' + n}, {grounded: '1'}), C('P' + n, 'probe', {u: 'v' + n}, {name: 'v' + n})];
const close = (got, exp, msg) => assert.ok(Math.abs(got - exp) <= TOL * Math.max(1, Math.abs(exp)), `${msg}: ${got} != ${exp}`);
// ângulo das versões controladas (isine.pt-BR.json:121): θ_0 = 0, θ_{k+1} = θ_k + 2π f(t_k) Δt (sem o mod 2π, que não muda o seno)
const angles = (t, freq) => { const th = [0]; for (let k = 1; k < t.length; k++) th.push(th[k - 1] + 2 * Math.PI * freq(t[k - 1]) * dt); return th; };

test('isine2p: duas correntes em resistores, a fase b atrasa shift (90, 120 e 180°), com offset e início em startTime só com o offset', async () => {
  const I = 2, f = 50, PH = 30, off = 0.25, ts = 0.005, w = 2 * Math.PI * f;
  for (const shift of ['90', '120', '180']) {
    const d = Number(shift) * RAD;
    const r = await run([
      C('I2', 'isine2p', {a: '0', an: 'x', b: '0', bn: 'y'}, {Ipk: I, f, phase: PH, offset: off, shift}),
      C('J2', 'isine2p', {a: '0', an: 'u', b: '0', bn: 'z'}, {Ipk: I, f, phase: PH, offset: off, shift, startTime: ts, beforeStart: 'offset'}),
      ...load('x', 5), ...load('y', 7), ...load('u', 5), ...load('z', 7)]);
    const t = Array.from(r.t);
    for (let k = 0; k < t.length; k++) {
      // a corrente sai por an/bn e desce pelo resistor: v = +R·i (isine.pt-BR.json:20, :36)
      close(r.signals.vx[k], 5 * (I * Math.sin(w * t[k] + PH * RAD) + off), `${shift} fase a t=${t[k]}`);
      close(r.signals.vy[k], 7 * (I * Math.sin(w * t[k] + PH * RAD - d) + off), `${shift} fase b t=${t[k]}`);
      if (Math.abs(t[k] - ts) < dt / 2) continue;   // a amostra em t = ts fica fora: o lado da desigualdade t ≥ ts é de ponto flutuante
      const before = t[k] < ts;
      close(r.signals.vu[k], 5 * (before ? off : I * Math.sin(w * (t[k] - ts) + PH * RAD) + off), `${shift} com startTime, fase a t=${t[k]}`);
      close(r.signals.vz[k], 7 * (before ? off : I * Math.sin(w * (t[k] - ts) + PH * RAD - d) + off), `${shift} com startTime, fase b t=${t[k]}`);
    }
  }
});

test('isine3p: três correntes em estrela resistiva, defasadas de 0°, −120° e +120°, com offset e início em startTime no valor inicial', async () => {
  const I = 3, f = 60, PH = -20, off = -0.5, ts = 0.004, w = 2 * Math.PI * f, RS = [5, 7, 3], N = ['p', 'q', 's'], NS = ['g', 'h', 'e'];
  const r = await run([
    C('I3', 'isine3p', {a: '0', an: 'p', b: '0', bn: 'q', c: '0', cn: 's'}, {Ipk: I, f, phase: PH, offset: off}),
    C('J3', 'isine3p', {a: '0', an: 'g', b: '0', bn: 'h', c: '0', cn: 'e'}, {Ipk: I, f, phase: PH, offset: off, startTime: ts, beforeStart: 'initial'}),
    ...N.flatMap((n, m) => load(n, RS[m])), ...NS.flatMap((n, m) => load(n, RS[m]))]);
  const t = Array.from(r.t);
  for (let k = 0; k < t.length; k++) for (let m = 0; m < 3; m++) {
    const lag = m * 120 * RAD;   // fase c atrasa 240° = adianta 120° (isine.pt-BR.json:189)
    close(r.signals['v' + N[m]][k], RS[m] * (I * Math.sin(w * t[k] + PH * RAD - lag) + off), `fase ${m} t=${t[k]}`);
    if (Math.abs(t[k] - ts) < dt / 2) continue;
    const exp = t[k] < ts ? I * Math.sin(PH * RAD - lag) + off : I * Math.sin(w * (t[k] - ts) + PH * RAD - lag) + off;   // isine.pt-BR.json:185
    close(r.signals['v' + NS[m]][k], RS[m] * exp, `com startTime, fase ${m} t=${t[k]}`);
  }
});

test('vsinec: amplitude (degrau), frequência (degrau 50 → 80 Hz) e fase por pinos; gravado um passo depois, ângulo contínuo no salto', async () => {
  const f0 = 50, f1 = 80, tf = 0.010005, a0 = 3, a1 = 5, ta = 0.015005, PH = 20, off = 0.5;
  const r = await run([
    C('A', 'step', {y: 'amp'}, {t0: ta, before: a0, after: a1}), C('F', 'step', {y: 'fr'}, {t0: tf, before: f0, after: f1}), C('P', 'constant', {y: 'ph'}, {value: PH}),
    C('V', 'vsinec', {p: 'a', n: '0', amp: 'amp', f: 'fr', ph: 'ph'}, {Vpk: 100, f: 60, phase: 0, offset: off}), ...load('a', 2),
    // mesma fonte com os três pinos soltos: valem Vpk, f e phase (docs/FAST-SIM.md:71)
    C('W', 'vsinec', {p: 'b', n: '0'}, {Vpk: 4, f: 60, phase: -45, offset: off}), ...load('b', 3)]);
  const t = Array.from(r.t);
  // degraus: `before` para t < t0 e `after` para t ≥ t0 (assets/js/help/components/fastsim/constant.pt-BR.json:65); os t0 ficam fora da
  // grade (meio passo depois), então nenhuma amostra cai no próprio instante da troca
  const freq = (x) => (x >= tf ? f1 : f0), amp = (x) => (x >= ta ? a1 : a0);
  const th = angles(t, freq), thw = angles(t, () => 60);
  for (let k = 1; k < t.length; k++) {
    // valor calculado no passo k − 1 (com os sinais de t_{k−1}) e gravado em t_k (vsine.pt-BR.json:123-124)
    close(r.signals.va[k], off + amp(t[k - 1]) * Math.sin(th[k - 1] + PH * RAD), `pinos t=${t[k]}`);
    close(r.signals.vb[k], off + 4 * Math.sin(thw[k - 1] - 45 * RAD), `pinos soltos t=${t[k]}`);
  }
  // continuidade prometida (docs/FAST-SIM.md:70-71): no salto de frequência a variação entre amostras não passa de A·2π·f1·Δt
  const kf = t.findIndex((x) => x >= tf);
  for (let k = kf - 2; k <= kf + 3; k++) assert.ok(Math.abs(r.signals.va[k] - r.signals.va[k - 1]) <= a0 * 2 * Math.PI * f1 * dt * (1 + 1e-9), `salto em t=${t[k]}`);
  // a nova frequência só entra no ângulo do passo seguinte: com f1 já no passo do salto a onda sairia da tolerância
  const early = off + a0 * Math.sin(th[kf + 1] + 2 * Math.PI * (f1 - f0) * dt + PH * RAD);
  assert.ok(Math.abs(r.signals.va[kf + 2] - early) > 1e3 * TOL * a0, 'o salto de frequência entrou um passo cedo');
});

test('isine2pc: amplitude por pino e frequência e fase pelas propriedades, fase b atrasa shift; gravado um passo depois', async () => {
  const I = 2, f = 50, PH = 30, off = 0.25, w = 2 * Math.PI * f;
  for (const shift of ['90', '120', '180']) {
    const d = Number(shift) * RAD;
    const r = await run([C('A', 'constant', {y: 'amp'}, {value: I}),
      C('I2C', 'isine2pc', {a: '0', an: 'u', b: '0', bn: 'z', amp: 'amp'}, {Ipk: 99, f, phase: PH, offset: off, shift}), ...load('u', 5), ...load('z', 7)]);
    const t = Array.from(r.t);
    for (let k = 1; k < t.length; k++) {
      const th = w * t[k - 1];   // com f constante, θ_{k−1} = 2πf·t_{k−1} (isine.pt-BR.json:121)
      close(r.signals.vu[k], 5 * (I * Math.sin(th + PH * RAD) + off), `${shift} fase a t=${t[k]}`);
      close(r.signals.vz[k], 7 * (I * Math.sin(th + PH * RAD - d) + off), `${shift} fase b t=${t[k]}`);
    }
  }
  // todos os pinos, com degrau de frequência: mesmas equações da monofásica controlada com m = 0, 1 (isine.pt-BR.json, variação 2c)
  const r = await run([C('A', 'constant', {y: 'amp'}, {value: 1.5}), C('F', 'step', {y: 'fr'}, {t0: 0.010005, before: 50, after: 70}), C('P', 'constant', {y: 'ph'}, {value: -10}),
    C('I2C', 'isine2pc', {a: '0', an: 'u', b: '0', bn: 'z', amp: 'amp', f: 'fr', ph: 'ph'}, {shift: '120'}), ...load('u', 4), ...load('z', 6)]);
  const t = Array.from(r.t), th = angles(t, (x) => (x >= 0.010005 ? 70 : 50));
  for (let k = 1; k < t.length; k++) {
    close(r.signals.vu[k], 4 * 1.5 * Math.sin(th[k - 1] - 10 * RAD), `pinos fase a t=${t[k]}`);
    close(r.signals.vz[k], 6 * 1.5 * Math.sin(th[k - 1] - 10 * RAD - 120 * RAD), `pinos fase b t=${t[k]}`);
  }
});

test('isine3pc: trifásica comandada por pinos com degrau de frequência: i_m = amp·sen(θ_{k−1} + φ − m·120°), gravado um passo depois', async () => {
  const A = 3, f0 = 50, f1 = 80, tf = 0.010005, PH = 20, RS = [5, 2, 8], N = ['x', 'y', 'z'];
  const r = await run([
    C('A', 'constant', {y: 'amp'}, {value: A}), C('F', 'step', {y: 'fr'}, {t0: tf, before: f0, after: f1}), C('P', 'constant', {y: 'ph'}, {value: PH}),
    C('I3', 'isine3pc', {a: '0', an: 'x', b: '0', bn: 'y', c: '0', cn: 'z', amp: 'amp', f: 'fr', ph: 'ph'}, {Ipk: 1, f: 60, offset: 0.1}),
    ...N.flatMap((n, m) => load(n, RS[m]))]);
  const t = Array.from(r.t), th = angles(t, (x) => (x >= tf ? f1 : f0));
  for (let k = 1; k < t.length; k++) for (let m = 0; m < 3; m++) {
    close(r.signals['v' + N[m]][k], RS[m] * (0.1 + A * Math.sin(th[k - 1] + PH * RAD - m * 120 * RAD)), `fase ${m} t=${t[k]}`);
  }
  // amostra de t = 0: a equação de isine.pt-BR.json:125 com k = 0 e θ_0 = 0
  for (let m = 0; m < 3; m++) close(r.signals['v' + N[m]][0], RS[m] * (0.1 + A * Math.sin(PH * RAD - m * 120 * RAD)), `fase ${m} t=0`);
});
