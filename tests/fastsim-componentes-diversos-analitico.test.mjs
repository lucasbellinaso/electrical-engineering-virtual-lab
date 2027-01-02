// Componentes diversos pelo caminho completo do FastSim (modelo → compilação → motor), contra valores calculados aqui a partir do
// comportamento documentado, nunca do código do motor. Fecha as lacunas torque_sensor, heat_meter, switch_spdt, rpk, zpk, cmd_switch,
// cmd_numeric e random da matriz de cobertura por componente (docs/validation/COBERTURA-COMPONENTES.md). Cada teste cita as linhas da
// documentação em que se apoia e justifica a tolerância. Ajuda dos componentes: assets/js/help/components/fastsim/ (abaixo, "ajuda/").
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {createTimedReplay} from '../assets/js/editor/widgets/command-queue.js';
import {scenarioCommands} from '../assets/js/editor/domains/fastsim-widgets.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-diversos-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const model = (components, simulation) => ({format: 'eevl-fastsim-model', version: 1, name: 'diversos', netlist: {components}, simulation: {decimation: 1, ...simulation}});
const run = (components, simulation, extra = {}) => runModel(model(components, simulation), {}, {loader, ...extra});
const probes = (...names) => names.map((n) => C('P_' + n, 'probe', {u: n}, {name: n}));
const maxErr = (r, name, f) => { let e = 0; for (let k = 0; k < r.t.length; k++) e = Math.max(e, Math.abs(r.signals[name][k] - f(r.t[k], k))); return e; };

// ---------------------------------------------------------------- torque_sensor
test('torque_sensor: torque transmitido B·ω(t) num volante com atrito e 1 N·m exato no caso J1 + J2/N² com engrenagem', async () => {
  // ajuda/torque_sensor.pt-BR.json:37-38: eixo rígido entre p e n, T = torque que passa de p para n, atualizado no fim de cada passo
  // mecânico (mechDecimation = 1 aqui, docs/FAST-SIM.md:52); :15: positivo de p para n. Volante J = 1 com ω0 = 3 e torque externo 2
  // (o exemplo da própria ajuda, :51): J ω' = 2 − B ω → ω(t) = 2 + (3 − 2)·e^{−t}, e o sensor lê o torque que vai ao atrito, B·ω(t).
  // Tolerância 1e-9: rede mecânica linear discretizada exatamente (ZOH, entrada constante), só ponto flutuante (observado ~1e-14).
  const dt = 1e-3;
  const a = await run([C('K', 'constant', {y: 'u'}, {value: 2}), C('TQ', 'shaft_torque', {p: 'a', u: 'u'}), C('J', 'inertia', {p: 'a'}, {J: 1, w0: 3}),
    C('S', 'torque_sensor', {p: 'a', n: 'b', T: 't1'}), C('F', 'friction', {p: 'b'}, {B: 1}), ...probes('t1')], {tStop: 5, dt, mechDecimation: 1});
  const ea = maxErr(a, 't1', (t) => 1 * (2 + Math.exp(-t)));
  assert.ok(ea <= 1e-9, `volante: erro ${ea}`);
  // Caso de tests/fastsim-shaft.test.mjs:55 com o sensor antigo: T = 2 em J1 = 0,5 e, depois do sensor, engrenagem N = 4 e J2 = 8.
  // Inércia vista pelo eixo de entrada J1 + J2/N² = 1 (docs/FAST-SIM.md:1344-1345, T(n) = N·T(p), ω(p) = N·ω(n)) → α = 2 rad/s², e o
  // sensor lê o torque que acelera J2/N²: (8/16)·2 = 1 N·m, desde o primeiro passo (o acoplamento é rígido, sem transitório).
  // Tolerância 1e-12: valor algébrico constante.
  const b = await run([C('K', 'constant', {y: 'u'}, {value: 2}), C('TQ', 'shaft_torque', {p: 'a', u: 'u'}), C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: 0.5}),
    C('S', 'torque_sensor', {p: 'b', n: 'c', T: 'tq'}), C('G', 'gearbox', {p: 'c', n: 'd'}, {ratio: 4}), C('J2', 'inertia', {p: 'd'}, {J: 8}), ...probes('tq')], {tStop: 1, dt, mechDecimation: 1});
  const eb = maxErr(b, 'tq', () => 1);
  assert.ok(eb <= 1e-12, `engrenagem: erro ${eb}`);
});

// ---------------------------------------------------------------- heat_meter
test('heat_meter: fonte de calor P em Rth ∥ Cth, medidores em série: P na fonte, P(1 − e^{−t/RC}) na resistência e P·e^{−t/RC} na capacitância', async () => {
  // ajuda/heat_meter.pt-BR.json:37-38: fonte de temperatura nula entre p e n, q = potência de p para n (:15, positiva de p para n);
  // :41-42: rede térmica com discretização exata (ZOH) a cada thermalDecimation passos (1 aqui), entradas constantes no intervalo.
  // docs/FAST-SIM.md:274 (heat_meter em série), :259 (heat_source injeta gain·u em p). Nó j com Rth à terra e Cth (T0 = 0, a própria
  // referência): C·T' = P − T/R → T = P·R·(1 − e^{−t/RC}); q_R = T/R e q_C = P − q_R. Tolerância 1e-9·P: solução exata da rede linear com
  // P constante, só ponto flutuante (observado ~2e-11 W em 30 000 passos).
  const P = 50, R = 0.5, Cth = 20, tau = R * Cth;
  const r = await run([C('K', 'constant', {y: 'pw'}, {value: P}), C('HQ', 'heat_source', {p: 's', n: '0', u: 'pw'}, {gain: 1}),
    C('H1', 'heat_meter', {p: 's', n: 'j', q: 'q1'}), C('H2', 'heat_meter', {p: 'j', n: 'k', q: 'q2'}), C('RT', 'thermal_resistor', {p: 'k', n: '0'}, {R}),
    C('H3', 'heat_meter', {p: 'j', n: 'm', q: 'q3'}), C('CT', 'thermal_capacitor', {p: 'm'}, {C: Cth, T0: 0}), ...probes('q1', 'q2', 'q3')],
  {tStop: 3 * tau, dt: 1e-3, thermalDecimation: 1, mechDecimation: 1});
  const e1 = maxErr(r, 'q1', () => P), e2 = maxErr(r, 'q2', (t) => P * (1 - Math.exp(-t / tau))), e3 = maxErr(r, 'q3', (t) => P * Math.exp(-t / tau));
  assert.ok(Math.max(e1, e2, e3) <= 1e-9 * P, `erros ${e1} ${e2} ${e3}`);
  // e o sentido: o mesmo medidor invertido lê −q (ajuda/heat_meter.pt-BR.json:15)
  const inv = await run([C('K', 'constant', {y: 'pw'}, {value: P}), C('HQ', 'heat_source', {p: 's', n: '0', u: 'pw'}, {gain: 1}),
    C('H1', 'heat_meter', {p: 'j', n: 's', q: 'q1'}), C('RT', 'thermal_resistor', {p: 'j', n: '0'}, {R}), ...probes('q1')], {tStop: 0.01, dt: 1e-3, thermalDecimation: 1});
  assert.ok(maxErr(inv, 'q1', () => -P) <= 1e-9 * P, 'medidor invertido');
});

// ---------------------------------------------------------------- switch_spdt
test('switch_spdt: tensões analíticas com Ron/Roff explícitos nos dois estados e instantes de comutação com tdOn/tdOff contados em passos', async () => {
  // ajuda/switch.pt-BR.json:127-128: dois contatos independentes, s_pn = c e s_pq = 1 − c, cada um com o seu atraso; :199: cada contato é
  // Ron fechado e Roff aberto; :203: c = 1 se g > 0,5; :207-208 (docs/FAST-SIM.md:1393): fechar espera N_on = ⌈tdOn/Δt⌉ passos e abrir
  // N_off = ⌈tdOff/Δt⌉, e o primeiro passo não tem atraso. Base sem atraso: o comando lido em t_k vale no passo [t_k, t_{k+1}], cuja
  // solução é gravada em t_{k+1}, a regra de um passo das entradas comandadas por sinal (docs/FAST-SIM.md:72). Comando por `points` em
  // degraus (ajuda/constant.pt-BR.json:261), com as trocas fora da grade. Tolerância 1e-9 nas tensões: rede resistiva, sem estados.
  const V = 10, Ron = 1, Roff = 1000, R1 = 4, R2 = 9, dt = 1e-5, tUp = 1.0005e-3, tDown = 2.0005e-3;
  const vN = (closed) => V * R1 / (R1 + (closed ? Ron : Roff)), vQ = (closed) => V * R2 / (R2 + (closed ? Ron : Roff));
  for (const [tdOn, tdOff] of [[0, 0], [3e-5, 0], [0, 2.5e-5], [4e-5, 1e-5]]) for (const switchingEvents of [false, true]) {
    const r = await run([C('V', 'vdc', {p: 'a', n: '0'}, {V}), C('G', 'points', {y: 'g'}, {t: `[0 ${tUp} ${tDown}]`, y: '[0 1 0]', interp: 'steps'}),
      C('S', 'switch_spdt', {p: 'a', n: 'x', q: 'y', g: 'g'}, {Ron, Roff, tdOn, tdOff}),
      C('R1', 'resistor', {p: 'x', n: '0'}, {R: R1}), C('R2', 'resistor', {p: 'y', n: '0'}, {R: R2}),
      C('M1', 'voltmeter', {p: 'x', v: 'vx'}, {grounded: '1'}), C('M2', 'voltmeter', {p: 'y', v: 'vy'}, {grounded: '1'}), ...probes('vx', 'vy')],
    {tStop: 3e-3, dt, switchingEvents});
    const t = Array.from(r.t), kUp = t.findIndex((x) => x >= tUp), kDown = t.findIndex((x) => x >= tDown);
    const nOn = Math.ceil(tdOn / dt), nOff = Math.ceil(tdOff / dt);
    // estado esperado de cada contato na amostra k: o pedido muda na amostra do comando + 1 (base) + o atraso da transição do contato
    const contact = (k, closesAtUp) => {
      const up = kUp + 1 + (closesAtUp ? nOn : nOff), down = kDown + 1 + (closesAtUp ? nOff : nOn);
      const afterUp = k >= up && k < down;   // entre as duas trocas (os atrasos aqui são bem menores que o pulso)
      return closesAtUp ? afterUp : !afterUp;
    };
    for (let k = 0; k < t.length; k++) {
      const tag = `tdOn=${tdOn} tdOff=${tdOff} eventos=${switchingEvents} k=${k}`;
      assert.ok(Math.abs(r.signals.vx[k] - vN(contact(k, true))) <= 1e-9 * V, `${tag} NA: ${r.signals.vx[k]}`);
      assert.ok(Math.abs(r.signals.vy[k] - vQ(contact(k, false))) <= 1e-9 * V, `${tag} NF: ${r.signals.vy[k]}`);
    }
  }
});

// ---------------------------------------------------------------- zpk e rpk
const cx = (re, im = 0) => ({re, im}), cadd = (a, b) => cx(a.re + b.re, a.im + b.im), csub = (a, b) => cx(a.re - b.re, a.im - b.im);
const cmul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re), cdiv = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const cexp = (a, t) => { const m = Math.exp(a.re * t); return cx(m * Math.cos(a.im * t), m * Math.sin(a.im * t)); };

test('zpk e rpk contínuos: resposta ao degrau contra a soma analítica por frações parciais (polos reais e par complexo)', async () => {
  // ajuda/tf.pt-BR.json:33 (zpk: H = k Π(s − z_i)/Π(s − p_j)) e :37 (paralela: H = Σ r_j/(s − p_j) + d); docs/FAST-SIM.md:930 (complexos na
  // sintaxe do Scripts, em pares conjugados) e :921 (tipos zpk/rpk, portas u e y); ajuda/tf.pt-BR.json:94-95: ZOH exato com o passo, exato
  // para entrada constante no passo, e estado inicial nulo (:23). O degrau vale 1 desde t = 0 (ajuda/constant.pt-BR.json:65), então as
  // amostras são a resposta contínua exata: y(t) = Σ_j Res[H(s)/s, p_j]·e^{p_j t} + H(0) (frações parciais de H(s)/s, calculadas aqui).
  // Tolerância 1e-9: só ponto flutuante da exponencial de matriz (observado < 1e-13).
  const r = await run([C('S', 'step', {y: 'u'}, {t0: 0, before: 0, after: 1}),
    C('Z1', 'zpk', {u: 'u', y: 'y1'}, {z: '[]', p: '[-1 -5]', k: 7}),
    C('Z2', 'zpk', {u: 'u', y: 'y2'}, {z: '[-2]', p: '[-1+2j -1-2j]', k: 3}),
    C('R1', 'rpk', {u: 'u', y: 'y3'}, {r: '[3 -2]', p: '[-1 -4]', d: 0.5}),
    C('R2', 'rpk', {u: 'u', y: 'y4'}, {r: '[1+0.5j 1-0.5j]', p: '[-2+3j -2-3j]', d: 0}),
    ...probes('y1', 'y2', 'y3', 'y4')], {tStop: 3, dt: 1e-3});
  // 7/((s+1)(s+5))·1/s = 7·[1/5 /s − 1/4 /(s+1) + 1/20 /(s+5)]
  const y1 = (t) => 7 * (1 / 5 - Math.exp(-t) / 4 + Math.exp(-5 * t) / 20);
  // 3(s+2)/((s − p)(s − p̄))·1/s: H(0) = 3·2/5 e o par p = −1 + 2j com resíduo R = 3(p + 2)/(p(p − p̄)), y = H(0) + 2·Re(R e^{pt})
  const p = cx(-1, 2), Rp = cdiv(cmul(cx(3), cadd(p, cx(2))), cmul(p, csub(p, cx(-1, -2))));
  const y2 = (t) => 3 * 2 / 5 + 2 * cmul(Rp, cexp(p, t)).re;
  // paralela com degrau: y = d + Σ (r_j/p_j)(e^{p_j t} − 1)
  const y3 = (t) => 0.5 + (3 / -1) * (Math.exp(-t) - 1) + (-2 / -4) * (Math.exp(-4 * t) - 1);
  const rr = cx(1, 0.5), pp = cx(-2, 3), y4 = (t) => 2 * cdiv(cmul(rr, csub(cexp(pp, t), cx(1))), pp).re;
  for (const [name, f] of [['y1', y1], ['y2', y2], ['y3', y3], ['y4', y4]]) { const e = maxErr(r, name, f); assert.ok(e <= 1e-9, `${name}: erro ${e}`); }
});

test('zpk e rpk discretos (Ts > 0): amostras nos instantes n·Ts contra a recursão escrita à mão', async () => {
  // docs/FAST-SIM.md:927 e :919 (os layouts valem no discreto, em z), :917 e ajuda/tf.pt-BR.json:102 (paralela discreta: H(z) = Σ r_j/(1 − p_j z⁻¹) + d);
  // ajuda/tf.pt-BR.json:98-99: potências decrescentes de z, calculada nos instantes offset + n·Ts e segurada; sinal discreto gravado só
  // nas amostras, com os instantes em times (docs/FAST-SIM.md:1001-1004). Tolerância 1e-12·max(1, |y|): recursões idênticas em ponto flutuante de poucos termos.
  const Ts = 0.01, M = 50;
  const r = await run([C('S', 'step', {y: 'u'}, {t0: 0, before: 0, after: 1}),
    C('D1', 'zpk', {u: 'u', y: 'y5'}, {z: '[0.5]', p: '[0.9 0.2]', k: 2, Ts}),
    C('D2', 'rpk', {u: 'u', y: 'y6'}, {r: '[0.3 -0.1]', p: '[0.8 -0.5]', d: 0.2, Ts}), ...probes('y5', 'y6')], {tStop: (M - 1) * Ts, dt: 1e-3});
  // 2(z − 0,5)/((z − 0,9)(z − 0,2)) = 2(z − 0,5)/(z² − 1,1z + 0,18): y[n] = 1,1y[n−1] − 0,18y[n−2] + 2u[n−1] − u[n−2]
  const u = (n) => (n >= 0 ? 1 : 0), Y5 = [], Y6 = [], x = [0, 0];
  for (let n = 0; n < M; n++) {
    Y5.push(1.1 * (Y5[n - 1] ?? 0) - 0.18 * (Y5[n - 2] ?? 0) + 2 * u(n - 1) - u(n - 2));
    x[0] = 0.8 * x[0] + u(n); x[1] = -0.5 * x[1] + u(n);   // cada r/(1 − p z⁻¹) é x[n] = p·x[n−1] + u[n], saída r·x[n]
    Y6.push(0.3 * x[0] - 0.1 * x[1] + 0.2 * u(n));
  }
  for (const [name, Y] of [['y5', Y5], ['y6', Y6]]) {
    assert.equal(r.signals[name].length, M, `${name}: uma amostra por período`);
    for (let n = 0; n < M; n++) {
      assert.ok(Math.abs(r.times[name][n] - n * Ts) < 1e-12, `${name}: instante ${n}`);
      assert.ok(Math.abs(r.signals[name][n] - Y[n]) <= 1e-12 * Math.max(1, Math.abs(Y[n])), `${name}[${n}]: ${r.signals[name][n]} != ${Y[n]}`);
    }
  }
});

// ---------------------------------------------------------------- cmd_switch e cmd_numeric
test('cmd_switch e cmd_numeric: valor inicial e comandos gravados, cada um valendo no primeiro passo a partir do seu instante', async () => {
  // ajuda/cmd_switch.pt-BR.json:21-22 e cmd_numeric.pt-BR.json:21-22: y(t_k) = último comando aplicado ou o valor inicial (:31 e :43);
  // docs/SHARED-COMPONENTS.md:627 (antes do primeiro comando vale `initial`), :666-667 (comandos gravados repetidos sem Canvas por
  // createTimedReplay(scenarioCommands(...))) e docs/FAST-SIM.md:1527 (com outro passo, cada comando vale no primeiro passo a partir do
  // instante dele). A chave dá 0 ou 1 (ajuda/cmd_switch.pt-BR.json:15). Passo k esperado = menor k com k·Δt ≥ t_comando; os instantes
  // fora da grade não têm ambiguidade, e o da grade (0,0042) segue tests/fastsim-widgets-acceptance.test.mjs:41 (comando em 37·Δt na
  // amostra 37). Igualdade exata: os valores são os digitados.
  const dt = 1e-4, comps = [C('SW1', 'cmd_switch', {y: 's'}, {initial: true}), C('SW2', 'cmd_switch', {y: 'r'}, {initial: false}),
    C('N1', 'cmd_numeric', {y: 'n'}, {min: -5, max: 5, step: 0.5, initial: 1.5}),
    C('N2', 'cmd_numeric', {y: 'm'}, {min: -10, max: 10, step: 1, initial: 2, integer: true}), ...probes('s', 'r', 'n', 'm')];
  const sim = {tStop: 0.01, dt};
  const plain = await run(comps, sim);
  for (const [name, v] of [['s', 1], ['r', 0], ['n', 1.5], ['m', 2]]) assert.ok(plain.signals[name].every((x) => x === v), `${name} sem comandos fica em ${v}`);
  const rows = [[0.00305, 'N1', -2.5], [0.0042, 'SW1', 0], [0.00455, 'SW2', 1], [0.00655, 'SW1', 1], [0.0071, 'N2', -7], [0.00805, 'N1', 4], [0.00915, 'SW2', 0]];
  const {commands, missing} = scenarioCommands(rows, comps);
  assert.deepEqual(missing, []);
  const r = await run(comps, sim, {commands: createTimedReplay(commands)});
  const stepOf = (tc) => Math.ceil(tc / dt - 1e-9);
  const initial = {SW1: 1, SW2: 0, N1: 1.5, N2: 2}, signal = {SW1: 's', SW2: 'r', N1: 'n', N2: 'm'};
  for (const id of Object.keys(initial)) {
    const mine = rows.filter((q) => q[1] === id).map(([tc, , v]) => [stepOf(tc), v]);
    for (let k = 0; k < r.t.length; k++) {
      let exp = initial[id];
      for (const [kc, v] of mine) if (k >= kc) exp = v;
      assert.equal(r.signals[signal[id]][k], exp, `${id} na amostra ${k}`);
    }
  }
  // o registro confirma o passo efetivo de cada comando (docs/SHARED-COMPONENTS.md:629-630)
  assert.deepEqual(r.inputLog.map((e) => [e.id, e.step, e.value]), rows.map(([tc, id, v]) => [id, stepOf(tc), v]));
});

// ---------------------------------------------------------------- random
// Φ(x) da normal padrão por erf de Abramowitz e Stegun 7.1.26 (erro < 1,5e-7, desprezível diante do limite do teste KS abaixo)
const Phi = (x) => { const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.3275911 * z); const e = 1 - t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z); return 0.5 * (1 + (x >= 0 ? e : -e)); };
const ks = (xs, cdf) => { const s = [...xs].sort((a, b) => a - b), n = s.length; let d = 0; s.forEach((x, i) => { const F = cdf(x); d = Math.max(d, F - i / n, (i + 1) / n - F); }); return d; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, variance = (a) => { const m = mean(a); return a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1); };
const corr = (a, b) => { const ma = mean(a), mb = mean(b); let s = 0, sa = 0, sb = 0; for (let i = 0; i < a.length; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; } return s / Math.sqrt(sa * sb); };

test('random: mantido no período, independente do passo, uniforme e gaussiana com média, variância e KS dentro de limites estatísticos', async () => {
  // ajuda/constant.pt-BR.json:303-304: k = ⌊t/T_r⌋ e a amostra depende só da semente e de k (não muda com Δt; também :297);
  // :307-308: uniforme y = min + (max − min)·U1 em [min, max); :311-312: gaussiana y = μ + σ·√(−2 ln(1 − U1))·cos(2π U2) (Box–Muller);
  // :316: sementes diferentes dão ruídos independentes; docs/FAST-SIM.md:282 (mesma semente, mesmo sinal). A função h não é
  // documentada, então não há sequência para reimplementar: os limites são estatísticos para N = 20 000 amostras i.i.d., a 5σ
  // (probabilidade de falso alarme < 1e-6 por conferência; a semente é fixa, então o resultado é determinístico):
  // média ±5·σ_x/√N, variância amostral ±5·σ²·√(2/(N−1)) (gaussiana) ou ±5·√((μ4 − σ⁴)/N) (uniforme, μ4 = (b−a)⁴/80),
  // correlação entre amostras consecutivas e entre sementes |ρ| ≤ 5/√N, e Kolmogorov–Smirnov D ≤ 2,7/√N (P(D√N > 2,7) ≈ 2e^{−2·2,7²} ≈ 9e-7).
  const Tr = 1e-4, N = 20000, lo = -2, hi = 3, mu = 1, sg = 2;
  const src = (seed, sub = 4) => run([
    C('U', 'random', {y: 'u'}, {dist: 'uniform', min: lo, max: hi, period: Tr, seed}), C('G', 'random', {y: 'g'}, {dist: 'gaussian', mean: mu, sigma: sg, period: Tr, seed}),
    C('U1', 'random', {y: 'u1'}, {dist: 'uniform', min: 0, max: 1, period: Tr, seed}), C('G1', 'random', {y: 'g1'}, {dist: 'gaussian', mean: 0, sigma: 1, period: Tr, seed}),
    ...probes('u', 'g', 'u1', 'g1')], {tStop: N * Tr, dt: Tr / sub});
  const r = await src(7), r8 = await src(8), fine = await src(7, 10);
  // uma amostra por período, no meio dele (índice 4k + 2 com Δt = T_r/4), e as três amostras internas do período iguais a ela
  const per = (res, name, sub = 4) => Array.from({length: N}, (_, k) => res.signals[name][sub * k + sub / 2]);
  const U = per(r, 'u'), G = per(r, 'g'), U1 = per(r, 'u1'), G1 = per(r, 'g1');
  for (let k = 0; k < N; k++) for (let j = 1; j < 4; j++) assert.equal(r.signals.u[4 * k + j], U[k], `mantido no período ${k}`);
  // mesmo sinal com outro passo (Δt = T_r/10, amostra no meio do período: índice 10k + 5)
  assert.deepEqual(per(fine, 'u', 10), U); assert.deepEqual(per(fine, 'g', 10), G);
  // uniforme: faixa [min, max), média (a + b)/2, variância (b − a)²/12, KS contra a reta
  assert.ok(U.every((y) => y >= lo && y < hi), 'uniforme fora de [min, max)');
  const sU = (hi - lo) / Math.sqrt(12), mu4 = (hi - lo) ** 4 / 80;
  assert.ok(Math.abs(mean(U) - (lo + hi) / 2) <= 5 * sU / Math.sqrt(N), `média uniforme ${mean(U)}`);
  assert.ok(Math.abs(variance(U) - sU ** 2) <= 5 * Math.sqrt((mu4 - sU ** 4) / N), `variância uniforme ${variance(U)}`);
  assert.ok(ks(U, (y) => (y - lo) / (hi - lo)) <= 2.7 / Math.sqrt(N), 'KS uniforme');
  // gaussiana: média μ, variância σ², KS contra Φ((y − μ)/σ)
  assert.ok(Math.abs(mean(G) - mu) <= 5 * sg / Math.sqrt(N), `média gaussiana ${mean(G)}`);
  assert.ok(Math.abs(variance(G) - sg ** 2) <= 5 * sg ** 2 * Math.sqrt(2 / (N - 1)), `variância gaussiana ${variance(G)}`);
  assert.ok(ks(G, (y) => Phi((y - mu) / sg)) <= 2.7 / Math.sqrt(N), 'KS gaussiana');
  // independência: períodos consecutivos e sementes diferentes sem correlação
  const lim = 5 / Math.sqrt(N);
  for (const [a, name] of [[U, 'uniforme'], [G, 'gaussiana']]) assert.ok(Math.abs(corr(a.slice(1), a.slice(0, -1))) <= lim, `${name}: correlação entre períodos`);
  assert.ok(Math.abs(corr(U, per(r8, 'u'))) <= lim && Math.abs(corr(G, per(r8, 'g'))) <= lim, 'sementes 7 e 8 correlacionadas');
  // mesma semente e mesmo k: a gaussiana usa o mesmo U1 da uniforme (:303), logo |y − μ|/σ ≤ √(−2 ln(1 − U1)) (|cos| ≤ 1), com folga de
  // arredondamento 1e-9; e a cota é atingida quase com igualdade em algum período (cos(2πU2) perto de ±1)
  let ratio = 0;
  for (let k = 0; k < N; k++) { const q = Math.abs(G1[k]) / Math.sqrt(-2 * Math.log(1 - U1[k])); assert.ok(q <= 1 + 1e-9, `Box–Muller no período ${k}: ${q}`); ratio = Math.max(ratio, q); }
  assert.ok(ratio > 0.999, `a cota de Box–Muller nunca é atingida (${ratio}): a gaussiana não usa o U1 da uniforme`);
});
