// Comportamentos de controle do FastSim que a V1 (tests/fastsim-v1-integracao-temporal.test.mjs) achou sem contrato escrito e que passaram a
// ser definidos em docs/FAST-SIM.md:
//  1. enable aninhado com dois níveis desligados ao mesmo tempo e modos diferentes (:1227-1229);
//  2. bloco com states=reset religado entre dois ticks do seu relógio (:1230);
//  3. Timer discreto com T que não é múltiplo de Ts (:319, "Duração no discreto").
// Oráculo: sequências escritas à mão a partir do texto do contrato; nada do motor é importado. Passo dt = 2^-12 s e rampas com slope 1/dt:
// instantes e valores exatos em ponto flutuante, comparações de igualdade exata. Cada caso inclui o ponto em que a alternativa descartada
// (anotada ao lado) daria outro número, para o teste falhar se o comportamento mudar.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-comport-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));

const dt = 2 ** -12;
const arr = (x) => Array.from(x ?? []);
const errors = (v) => [...v.problems.syntax, ...v.problems.validation.filter((i) => i.severity === 'error'), ...v.problems.engine].map((i) => i.code);
const runText = async (text, logs) => {
  const v = evlmView(text);
  assert.deepEqual(errors(v), []);
  return runModel(v.model, {}, {loader, ...(logs ? {onLog: (x) => logs.push(x)} : {})});
};
// sequência à mão por trechos [de, até, valor], valor 'k' = a rampa u(k) = k
const pieces = (K, list) => {
  const out = new Array(K + 1).fill(NaN);
  for (const [a, b, v] of list) for (let k = a; k <= b; k++) out[k] = v === 'k' ? k : v;
  assert.ok(out.every((x) => !Number.isNaN(x)), 'oráculo: trechos não cobrem 0..K');
  return out;
};
// sinal de habilitação: 1, e 0 nos passos k ∈ [a, b] de cada janela (degraus no meio do passo: nível sem ambiguidade na grade)
const enableSteps = (name, wins) => {
  const lines = [], ins = ['kone'];
  wins.forEach(([a, b], i) => {
    lines.push(`W${name}${i}a = step(y=w${name}${i}a, t0=${(a - 0.5) * dt}, before=0, after=-1)`, `W${name}${i}b = step(y=w${name}${i}b, t0=${(b + 0.5) * dt}, before=0, after=1)`);
    ins.push(`w${name}${i}a`, `w${name}${i}b`);
  });
  lines.push(`S${name} = sum(${ins.map((x, i) => `u${i + 1}=${x}`).join(', ')}, y=${name}, signs='${'+'.repeat(ins.length)}')`);
  return lines.join('\n    ');
};
// dois níveis: outer(enable eo) contém inner(enable ei), que contém o bloco `block` (entrada u, saída y)
const nestedText = ({K, outer, inner, eo, ei, block}) => `evlm 1
model m
  simulation = transient(tStop=${K * dt}, dt=${dt}, decimation=1)
  netlist
    KE = constant(y=kone, value=1)
    R = ramp(y=u, slope=${1 / dt})
    ${enableSteps('eo', eo)}
    ${enableSteps('ei', ei)}
    O = outer(u=u, en=eo, en2=ei, y=out)
    P = probe(u=out, name='out')
  end
  model outer
    ports
      u = input()
      en = enable(${outer})
      en2 = input()
      y = output()
    end
    netlist
      I = inner(u=u, en=en2, y=y)
    end
  end
  model inner
    ports
      u = input()
      en = enable(${inner})
      y = output()
    end
    netlist
      ${block}
    end
  end
end
`;

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* 1. Enable aninhado: o nível desligado mais externo decide as saídas; states=reset de um nível vale para tudo dentro dele        */
/* ------------------------------------------------------------------------------------------------------------------------------ */
// docs/FAST-SIM.md:1227 (nível efetivamente desligado), :1228 (saídas: o desligado mais externo decide; hold = valor visível no último
// passo em que esse nível estava efetivamente ligado), :1229 (estados: cada nível com states=reset reinicia tudo o que está dentro dele).
// Bloco de saída: gain 1 da rampa (y = k quando roda), para que o valor visível identifique o passo em que foi retido.
const gainBlock = 'G = gain(u=u, y=y, K=1)';
// Janelas: de fora primeiro e de dentro depois, sobrepostas ([10, 20] e [15, 25]); depois de dentro primeiro ([30, 40] e [35, 45]).
const EO = [[10, 20], [35, 45]], EI = [[15, 25], [30, 40]], K1 = 60;

test('enable aninhado, de fora hold e de dentro reset desligados juntos: a saída fica retida pelo de fora e não é zerada pelo de dentro', async () => {
  const r = await runText(nestedText({K: K1, outer: 'outputs=hold, states=hold', inner: 'outputs=reset, states=hold', eo: EO, ei: EI, block: gainBlock}));
  const ref = pieces(K1, [
    [0, 9, 'k'],
    [10, 20, 9],      // de fora desligado (hold) retém 9; o de dentro desliga em 15 sem efeito visível (regra antiga: 0 em 15..20, "qualquer reset zera")
    [21, 25, 0],      // o de fora religou, o de dentro (reset) continua desligado: 0
    [26, 29, 'k'],
    [30, 34, 0],      // de dentro desligado sozinho: 0
    [35, 45, 0],      // o de fora desliga com 0 visível e retém 0; o de dentro religa em 41 sem efeito (regra antiga: 29 em 41..45, o último valor do bloco rodando)
    [46, K1, 'k']]);
  assert.deepEqual(arr(r.signals.out), ref);
});

test('enable aninhado, de fora reset e de dentro hold: 0 enquanto o de fora está desligado; depois, o valor de quando o de dentro deixou de rodar', async () => {
  const r = await runText(nestedText({K: K1, outer: 'outputs=reset, states=hold', inner: 'outputs=hold, states=hold', eo: EO, ei: EI, block: gainBlock}));
  const ref = pieces(K1, [
    [0, 9, 'k'],
    [10, 20, 0],      // de fora (reset) desligado: 0, qualquer que seja o de dentro
    [21, 25, 9],      // o de fora religou, o de dentro (hold) continua desligado: o valor de quando deixou de rodar (9, antes do desligamento do de fora)
    [26, 29, 'k'],
    [30, 34, 29],     // de dentro sozinho: retém 29
    [35, 45, 0],      // de fora desligado: 0 (também depois que o de dentro religa em 41)
    [46, K1, 'k']]);
  assert.deepEqual(arr(r.signals.out), ref);
});

// Estados: dtf 1/(z − 1) de 1 com Ts = dt conta os passos executados desde a condição inicial (y = x; x ← x + 1). Só o de fora desliga em
// [10, 14]; só o de dentro em [30, 32]. Saídas em hold nos dois níveis.
const countBlock = `A = dtf(u=one, y=y, num='[1]', den='[1 -1]', Ts=${dt})\n      K1 = constant(y=one, value=1)`;
const statesRun = (outer, inner) => runText(nestedText({K: 40, outer: `outputs=hold, states=${outer}`, inner: `outputs=hold, states=${inner}`, eo: [[10, 14]], ei: [[30, 32]], block: countBlock}));

test('enable aninhado, estados: states=reset do de dentro vale quando o de fora é desligado (o de dentro também deixou de rodar)', async () => {
  const r = await statesRun('hold', 'reset');
  const ref = [
    ...Array.from({length: 10}, (_, k) => k),        // 0..9
    9, 9, 9, 9, 9,                                    // de fora desligado: retém 9
    ...Array.from({length: 15}, (_, j) => j),         // 15..29: recomeça de 0 (regra antiga, reset só pelo próprio enable: 10, 11, …)
    14, 14, 14,                                       // de dentro desligado: retém 14
    ...Array.from({length: 8}, (_, j) => j)];         // 33..40: recomeça de 0
  assert.deepEqual(arr(r.signals.out), ref);
});

test('enable aninhado, estados: states=reset do de fora reinicia também o de dentro com states=hold; hold nos dois não reinicia', async () => {
  const a = await statesRun('reset', 'hold');
  const refA = [
    ...Array.from({length: 10}, (_, k) => k), 9, 9, 9, 9, 9,
    ...Array.from({length: 15}, (_, j) => j),         // 15..29: recomeça de 0 (o de fora reinicia tudo o que está dentro dele)
    14, 14, 14,
    ...Array.from({length: 8}, (_, j) => 15 + j)];    // 33..40: o de dentro (hold) continua de 15
  assert.deepEqual(arr(a.signals.out), refA);
  const b = await statesRun('hold', 'hold');
  const refB = [
    ...Array.from({length: 10}, (_, k) => k), 9, 9, 9, 9, 9,
    ...Array.from({length: 15}, (_, j) => 10 + j),    // 15..29: continua de 10
    24, 24, 24,
    ...Array.from({length: 8}, (_, j) => 25 + j)];
  assert.deepEqual(arr(b.signals.out), refB);
});

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* 2. states=reset e religação entre dois ticks: reinício no instante da religação, saída inicial até o próximo tick               */
/* ------------------------------------------------------------------------------------------------------------------------------ */
// docs/FAST-SIM.md:1230. Um nível só. Ts = 4dt (ticks em 0, 4, 8, …); desligado em [9, 13], religado em 14, entre os
// ticks 12 e 16. delay com x0 = −1 de u = k (saída inicial −1) e dtf 1/(z − 1) de u (saída inicial 0). O estado volta ao inicial na
// religação; até o próximo tick continua valendo o que o enable mostrava no último passo desligado; no tick 16 o bloco roda do estado
// inicial. Alternativa descartada (saída inicial desde a religação, como se descreve o Simulink): −1 em 14 e 15, o que faria a saída
// discreta (outputs=hold mantém a taxa) mudar entre ticks, sem aparecer no registro. `oc` = out + rampa nula: a mesma saída vista em
// tempo contínuo, a cada passo.
const reTickRun = (outputs) => runText(`evlm 1
model m
  simulation = transient(tStop=${28 * dt}, dt=${dt}, decimation=1)
  netlist
    KE = constant(y=kone, value=1)
    R = ramp(y=u, slope=${1 / dt})
    ${enableSteps('e', [[9, 13]])}
    S = sub(u=u, en=e, y=out, ya=oa)
    Z0 = ramp(y=z0, slope=0)
    SC = sum(u1=out, u2=z0, y=oc, signs='++')
    P = probe(u=out, name='out')
    PA = probe(u=oa, name='oa')
    PC = probe(u=oc, name='oc')
  end
  model sub
    ports
      u = input()
      en = enable(outputs=${outputs}, states=reset)
      y = output()
      ya = output()
    end
    netlist
      D = delay(u=u, y=y, Ts=${4 * dt}, x0=-1)
      A = dtf(u=u, y=ya, num='[1]', den='[1 -1]', Ts=${4 * dt})
    end
  end
end
`);

test('states=reset religado entre ticks (outputs=hold): retém até o próximo tick e então roda do estado inicial; a saída discreta só muda nos ticks', async () => {
  const r = await reTickRun('hold');
  const ticks = Array.from({length: 8}, (_, n) => 4 * n * dt);
  assert.deepEqual(r.rates.out, {Ts: 4 * dt, offset: 0}, 'outputs=hold: a saída continua discreta');
  assert.deepEqual(arr(r.times.out), ticks);
  // delay nos ticks 0, 4, …, 28: −1 (x0), 0, 4, 4 (retido no 12), −1 (16: estado reiniciado guarda x0, não u(12)), 16, 20, 24
  assert.deepEqual(arr(r.signals.out), [-1, 0, 4, 4, -1, 16, 20, 24]);
  // dtf 1/(z − 1): 0, 0, 4, 4 (retido), 0 (16: recomeça), 16, 36, 60
  assert.deepEqual(arr(r.signals.oa), [0, 0, 4, 4, 0, 16, 36, 60]);
  // visto a cada passo: retido 4 de 8 a 15 (também em 14 e 15, já religado), −1 só a partir do tick 16
  assert.deepEqual(arr(r.signals.oc), pieces(28, [[0, 3, -1], [4, 7, 0], [8, 15, 4], [16, 19, -1], [20, 23, 16], [24, 27, 20], [28, 28, 24]]));
});

test('states=reset religado entre ticks (outputs=reset): 0 desligado e até o próximo tick; no tick, a saída do estado inicial (−1 no delay)', async () => {
  const r = await reTickRun('reset');
  assert.equal(r.rates.out ?? null, null, 'outputs=reset: saída na grade contínua');
  assert.deepEqual(arr(r.signals.out), pieces(28, [[0, 3, -1], [4, 7, 0], [8, 8, 4], [9, 15, 0], [16, 19, -1], [20, 23, 16], [24, 27, 20], [28, 28, 24]]));
  assert.deepEqual(arr(r.signals.oa), pieces(28, [[0, 7, 0], [8, 8, 4], [9, 19, 0], [20, 23, 16], [24, 27, 36], [28, 28, 60]]));
});

test('states=reset: a primeira observação depois da religação só registra o nível (contador), como em t = 0; com states=hold a borda perdida conta', async () => {
  // clk sobe em 6,5dt, dentro da janela desligada [4, 8]: com states=hold o contador guarda o nível baixo visto em 3 e conta a subida em 9;
  // com states=reset a referência volta ao estado inicial (sem nível) e a primeira observação, em 9, só registra (docs/FAST-SIM.md:1230)
  const block = `CN = counter(clk=ck, reset=zero, y=y, mode='up')\n      KZ = constant(y=zero, value=0)\n      CK = step(y=ck, t0=${6.5 * dt}, before=0, after=1)`;
  const run = (states) => runText(nestedText({K: 12, outer: 'outputs=hold, states=hold', inner: `outputs=hold, states=${states}`, eo: [], ei: [[4, 8]], block}));
  assert.deepEqual(arr((await run('reset')).signals.out), new Array(13).fill(0));
  assert.deepEqual(arr((await run('hold')).signals.out), [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1]);
});

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* 3. Timer discreto com T que não é múltiplo de Ts: N = ⌈T/Ts⌉                                                                    */
/* ------------------------------------------------------------------------------------------------------------------------------ */
// docs/FAST-SIM.md:319 ("Duração no discreto"). Ts = 4dt (ticks em 0, 4, 8, …); gravado só nos ticks. T = 9dt: T/Ts = 2,25 → N = 3 (o mais
// próximo daria 2, com prazo efetivo 8dt < T). T = dt: N = 1 (o mais próximo daria 0 e o TON seguiria o comando).
const P = (sig) => C(`P_${sig}`, 'probe', {u: sig}, {name: sig});
const timerModel = (K, comps) => ({format: 'eevl-fastsim-model', version: 1, name: 'tm', netlist: {components: comps}, simulation: {dt, decimation: 1, tStop: K * dt}});
const TM = (id, u, y, mode, T) => C(id, 'timer', {u, y}, {mode, domain: 'discrete', T, Ts: 4 * dt});

test('Timer discreto: T = 2,25·Ts conta 3 ticks em TON, TOF e TP (prazo efetivo 12dt ≥ T = 9dt), com aviso de arredondamento para cima', async () => {
  const logs = [];
  const r = await runModel(timerModel(32, [
    C('U', 'step', {y: 'up'}, {t0: 2.5 * dt, before: 0, after: 1}),        // sobe entre os ticks 0 e 4: vista no tick 4
    C('D', 'step', {y: 'dn'}, {t0: 6.5 * dt, before: 1, after: 0}),        // desce entre os ticks 4 e 8: vista no tick 8
    TM('TON', 'up', 'ton', 'ton', 9 * dt), TM('TOF', 'dn', 'tof', 'tof', 9 * dt), TM('TP', 'up', 'tp', 'tp', 9 * dt),
    TM('T1', 'up', 't1', 'ton', dt),
    P('ton'), P('tof'), P('tp'), P('t1')]), {}, {loader, onLog: (x) => logs.push(x)});
  const ticks = Array.from({length: 9}, (_, n) => 4 * n * dt);
  for (const n of ['ton', 'tof', 'tp', 't1']) assert.deepEqual(arr(r.times[n]), ticks, `${n}: instantes`);
  //                                    tick: 0  4  8  12 16 20 24 28 32
  assert.deepEqual(arr(r.signals.ton), [0, 0, 0, 0, 1, 1, 1, 1, 1]);   // subida no tick 4 + 3 ticks = 16 (N = 2 daria 1 já em 12)
  assert.deepEqual(arr(r.signals.tof), [1, 1, 1, 1, 1, 0, 0, 0, 0]);   // descida no tick 8 + 3 ticks = 20
  assert.deepEqual(arr(r.signals.tp), [0, 1, 1, 1, 0, 0, 0, 0, 0]);    // pulso nos ticks 4, 8, 12: 3 ticks
  assert.deepEqual(arr(r.signals.t1), [0, 0, 1, 1, 1, 1, 1, 1, 1]);    // T = dt < Ts: N = 1, um tick depois da subida (N = 0 daria 1 em 4)
  const warn = logs.filter((l) => /TON: arredondamento de T=/.test(l));
  assert.equal(warn.length, 1, logs.join('\n'));
  assert.match(warn[0], /N=3, T efetivo=.*para cima/);
  assert.ok(logs.some((l) => /T1: arredondamento de T=.*N=1,/.test(l)), logs.join('\n'));
});

test('Timer discreto: múltiplo exato (T = 3·Ts, também em decimal 0,3 e 0,1) não sobe um tick nem avisa', async () => {
  const logs = [];
  const r = await runModel(timerModel(32, [
    C('U', 'step', {y: 'up'}, {t0: 2.5 * dt, before: 0, after: 1}),
    TM('TON', 'up', 'ton', 'ton', 12 * dt), P('ton')]), {}, {loader, onLog: (x) => logs.push(x)});
  assert.deepEqual(arr(r.signals.ton), [0, 0, 0, 0, 1, 1, 1, 1, 1]);   // 4 + 3 ticks = 16, como com T = 9dt
  assert.ok(!logs.some((l) => /arredondamento/.test(l)), logs.join('\n'));
  // decimal: razão binária 0,3/0,1 = 2,9999999999999996 e 30000/0,3 = 100000 + 3,7e-12; o motor (dt = 0,1) conta 3 ticks
  const logs2 = [];
  const d = await runModel({format: 'eevl-fastsim-model', version: 1, name: 'tm', simulation: {dt: 0.1, decimation: 1, tStop: 0.8}, netlist: {components: [
    C('U', 'step', {y: 'up'}, {t0: 0.05, before: 0, after: 1}),
    C('TM', 'timer', {u: 'up', y: 'y'}, {mode: 'ton', domain: 'discrete', T: 0.3, Ts: 0.1}), P('y')]}}, {}, {loader, onLog: (x) => logs2.push(x)});
  assert.deepEqual(arr(d.signals.y), [0, 0, 0, 0, 1, 1, 1, 1, 1]);     // subida vista em 0,1 s; 3 ticks → 0,4 s
  assert.ok(!logs2.some((l) => /arredondamento/.test(l)), logs2.join('\n'));
});
