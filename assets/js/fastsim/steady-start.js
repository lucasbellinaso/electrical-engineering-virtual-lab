/**
 * Partida da simulação temporal em regime permanente senoidal (`simulation.steadyStart`, docs/SEP-EMT-START.md): o ponto de operação do próprio circuito compilado, em fasores, dá o estado em t = 0
 * (correntes dos indutores, tensões dos capacitores, fluxo ou ângulo dos rotores, velocidades e janelas das cargas de potência constante).
 *
 * A rede é linear com as chaves na posição inicial: x' = A·x + B·u. As fontes senoidais têm uma só frequência e as constantes entram por superposição. As cargas de potência constante com ângulo próprio
 * e as fem das máquinas dependem da solução e saem de um Newton, com o equilíbrio de torque de cada eixo. Nada aqui altera o circuito: o que não tem regime calculável devolve o motivo.
 * Fasores de pico, x(t) = Re(X·e^{jωt}).
 * @module fastsim/steady-start
 */
import * as c from '../core/complex.js';
import { csolve } from '../core/cmatrix.js';
import { BLOCKS } from './blocks.js';
import { phasorMachine } from './sep-machine.js';

const ZERO = c.make(), A1 = c.fromPolar(1, 2 * Math.PI / 3), A2 = c.conj(A1), TAU = 2 * Math.PI;
const refuse = (reason) => { throw Object.assign(new Error(reason), { steadyStart: true }); };
const at = (X, angle) => X.re * Math.cos(angle) - X.im * Math.sin(angle);   // Re(X·e^{jθ})
/** Fasores de pico das sequências positiva e negativa de um trio. */
const sequences = ([a, b, d]) => [c.scale(c.add(a, c.add(c.mul(A1, b), c.mul(A2, d))), 1 / 3), c.scale(c.add(a, c.add(c.mul(A2, b), c.mul(A1, d))), 1 / 3)];
const phases = (p, n) => [c.add(p, n), c.add(c.mul(A2, p), c.mul(A1, n)), c.add(c.mul(A1, p), c.mul(A2, n))];
/** Um sinal comandado só por constantes e degraus fica parado até o primeiro degrau: `producer` dá o bloco que o produz. */
function settled(sig, producer, seen = new Set()) {
  const b = producer.get(sig);
  if (!b || seen.has(sig)) return false;
  if (b.type === 'constant' || b.type === 'step') return true;
  if (!b.inSig.length || !(BLOCKS[b.type].pure || b.type === 'gatedelay')) return false;
  seen.add(sig);
  return b.inSig.every((s) => settled(s, producer, new Set(seen)));
}
/** M·X = rhs com um passo de refinamento. Num sistema singular a correção é da ordem da própria solução; num mal escalado (kV com resistências de 1 MΩ em paralelo) ela fica no arredondamento. */
function solve(M, rhs, what) {
  const none = () => refuse(`${what} não tem regime permanente único`);
  try {
    const X = csolve(M, rhs), fix = csolve(M, rhs.map((row, i) => row.map((v, j) => M[i].reduce((t, m, k) => c.sub(t, c.mul(m, X[k][j])), v))));
    const size = (Y, j) => Math.max(...Y.map((row) => c.abs(row[j])));
    if (rhs[0].some((_, j) => !(size(fix, j) <= 1e-6 * size(X, j)))) none();
    return X.map((row, k) => row.map((v, j) => c.add(v, fix[k][j])));
  } catch (e) { if (e.steadyStart) throw e; return none(); }
}

/**
 * @param {object} s estado do motor depois da passada inicial: `{plan, sigs, inst, motors, sw, xe, xm, devices}`; `devices`: as sondas de `probeDevices` (network.js)
 * @returns {{applied: boolean, reason?: string, frequency?: number, iterations?: number}} aplicado, os vetores `xe` e `xm`, os estados `motors[].st` e as janelas das cargas já têm o regime; senão nada muda
 */
export function steadyStart(s) {
  try { return apply(s, operatingPoint(s)); }
  catch (e) { if (!e.steadyStart) throw e; return { applied: false, reason: e.message }; }
}

function operatingPoint({ plan, sigs, inst, motors, sw, devices }) {
  const E = plan.elec, producer = new Map(), nu = E?.net.nu ?? 0;
  if (!E) refuse('não há rede elétrica');
  for (const b of plan.blocks) for (const o of b.outSig) producer.set(o, b);
  if (E.pvs?.length) refuse('há gerador fotovoltaico');
  if (E.ctls?.length) refuse('há R, L ou C com valor por controle externo');

  /* entradas conhecidas: fasor e parcela constante */
  const known = Array(nu).fill(ZERO), dc = new Float64Array(nu), cores = new Map(), waves = [];
  E.inputs.forEach((q, k) => {
    if (q.kind === 'dc') dc[k] = q.value;
    else if (q.kind === 'sine') {
      if (q.startTime > 0) refuse('há fonte senoidal com instante de início');
      dc[k] = q.off;
      if (q.amp !== 0) { waves.push(q.w); known[k] = c.fromPolar(q.amp, q.ph - Math.PI / 2); }
    } else if (q.kind === 'sig') {
      const b = producer.get(q.sig);
      if (settled(q.sig, producer)) dc[k] = sigs[q.sig][0];
      else if (b?.type === 'sine' && sigs[q.sig].length === 1) {
        const p = inst.find((i) => i.pb === b).state;
        if (p.startTime > 0) refuse('há fonte senoidal com instante de início');
        dc[k] = p.off[0]; waves.push(p.w); known[k] = c.fromPolar(p.amp[0], p.ph - Math.PI / 2);
      } else if ((b?.type === 'cpl_ac3_core' || b?.type === 'cpl_ac1_core') && b.params.angle === 'int') {
        if (!cores.has(b)) cores.set(b, { block: b, inputs: [] });
        cores.get(b).inputs[b.outSig.indexOf(q.sig)] = k;
      } else if (b?.type.startsWith('cpl_')) refuse(`a carga ${name(b.id)} usa ângulo externo`);
      else refuse(`a fonte comandada por ${plan.signals[q.sig].name} não tem regime conhecido`);
    }
  });
  if (!waves.length) refuse('não há fonte senoidal');
  const w = waves[0];
  if (!(w > 0) || waves.some((x) => Math.abs(x - w) > 1e-9 * w)) refuse('há fontes de frequências diferentes');

  /* rede: saídas em função das entradas, em ω */
  const { A, B, C, D } = E.net.continuousModel(sw), nx = E.net.nx, ny = E.net.ny, bias = [...dc, 1];   // a última coluna de B e D é a parcela constante dos elementos
  const matrix = (jw) => Array.from({ length: nx }, (_, i) => Array.from({ length: nx }, (_, j) => c.make(-A[i][j], i === j ? jw : 0)));
  const nl = [];   // entradas que dependem da solução
  for (const u of cores.values()) nl.push(...u.inputs);
  for (const mo of motors) for (let j = 0; j < 3; j++) nl.push(mo.m.base + j);
  const drive = (i) => { let v = ZERO; for (let k = 0; k < nu; k++) if (known[k].re || known[k].im) v = c.add(v, c.scale(known[k], B[i][k])); return v; };
  const X = nx ? solve(matrix(w), Array.from({ length: nx }, (_, i) => [drive(i), ...nl.map((k) => c.make(B[i][k]))]), 'a rede elétrica') : [];
  /** Saída `o` com as entradas não lineares `u`: `[parcela das fontes, coeficiente de cada uma]`. */
  const response = (o) => Array.from({ length: nl.length + 1 }, (_, q) => {
    let v = ZERO;
    for (let j = 0; j < nx; j++) { const g = C[o][j]; if (g) v = c.add(v, c.scale(X[j][q], g)); }
    if (q) return c.add(v, c.make(D[o][nl[q - 1]]));
    for (let k = 0; k < nu; k++) v = c.add(v, c.scale(known[k], D[o][k]));
    return v;
  });
  const eval1 = (r, u) => r.reduce((v, h, q) => (q ? c.add(v, c.mul(h, u[q - 1])) : h), ZERO);
  let xdc = new Float64Array(nx);
  if (nx && B.some((row) => bias.some((x, k) => x * row[k] !== 0))) xdc = Float64Array.from(solve(matrix(0), Array.from({ length: nx }, (_, i) => [c.make(bias.reduce((v, x, k) => v + x * B[i][k], 0))]), 'a parcela contínua da rede'), (row) => row[0].re);
  const ydc = (o) => { let v = 0; for (let j = 0; j < nx; j++) v += C[o][j] * xdc[j]; bias.forEach((x, k) => { v += D[o][k] * x; }); return v; };

  /* cargas: a lei de cada núcleo é a do próprio bloco, com a janela já no fasor */
  const outOf = new Map(E.sensors.map((q) => [q.sig, q.out]));
  const loads = [...cores.values()].map(({ block, inputs }) => {
    const node = inst.find((i) => i.pb === block), three = block.type === 'cpl_ac3_core', st = node.state, meas = three ? 2 : 1;
    if (Math.abs(TAU * st.f - w) > 1e-9 * w) refuse(`${name(block.id)}: f difere da frequência das fontes`);
    block.inSig.slice(meas).forEach((g) => { if (!settled(g, producer)) refuse(`${name(block.id)}: a referência de potência varia no tempo`); });
    return { node, three, inputs, sense: block.inSig.slice(0, meas).map((g) => response(outOf.get(g))) };
  });
  const window = (V, f, t) => ({ ready: true, t, Vhat: c.abs(V), delta: c.arg(V), f });
  /** Correntes (fasores) da carga com as tensões medidas `v`. */
  const loadCurrents = ({ node, three, inputs }, v) => {
    const st = node.state, V = three ? c.scale(c.add(c.scale(v[0], 2), v[1]), 1 / 3) : v[0], beta = three ? c.scale(v[1], 1 / Math.sqrt(3)) : ZERO, J = c.make(0, 1);   // α = (2·vab + vbc)/3, β = vbc/√3
    const pos = three ? c.scale(c.add(V, c.mul(J, beta)), 0.5) : V, neg = three ? c.scale(c.sub(V, c.mul(J, beta)), 0.5) : ZERO, i = [];
    for (const t of [0, 0.25 / st.f]) {   // i(0) = Re I, i(T/4) = −Im I
      const outs = node.outs.map(() => new Float64Array(1));
      node.B.output({ ...st, win: window(pos, st.f, t), ...(three ? { neg: window(neg, st.f, t), i: new Float64Array(3), d: new Float64Array(3) } : {}) }, node.ins, outs);
      i.push(outs.map((y) => y[0]));
    }
    return inputs.map((_, k) => c.make(i[0][k], -i[1][k]));
  };

  /* máquinas: torque pedido pelo eixo, afim nas velocidades, e fem em função da corrente */
  const shafts = mechanics(plan, sigs, motors, producer), J = c.make(0, 1);
  const machines = motors.map((mo, m) => {
    const motor = mo.m.motor;
    if ((motor.nph ?? 3) !== 3) refuse(`${mo.m.id}: a máquina CC não tem regime senoidal`);
    const p = motor.params.p, sync = motor.angle !== undefined, imposed = shafts.imposed[m];
    if (sync && imposed !== null && Math.abs(p * imposed - w) > 1e-6 * w) refuse(`${mo.m.id}: a velocidade imposta ao eixo não é a síncrona`);
    const If = motor.hasField ? ydc(mo.m.iOut[3]) : 0;
    return { mo, m, motor, p, sync, imposed, If, flux: sync ? (motor.params.lambda ?? 0) + (motor.hasField ? motor.params.field.Maf * If : 0) : 0, sense: mo.m.iOut.slice(0, 3).map(response), currents: mo.m.iOut.slice(0, 3) };
  });
  const speeds = (q) => machines.map((k) => k.imposed ?? (k.sync ? w / k.p : (1 - q[k.m]) * w / k.p));
  /** fem das fases e torque com as correntes `i` e o estado `x` (escorregamento ou ângulo do rotor em t = 0). */
  const machineLaw = (k, i, x) => {
    const [I1, I2] = sequences(i), motor = k.motor;
    if (k.sync) {
      const r = c.fromPolar(1, x), dq = c.mul(I1, c.conj(r)), dL = motor.dL;
      const e = c.add(c.scale(c.mul(J, r), w * k.flux), c.scale(c.mul(J, c.mul(c.mul(r, r), c.conj(I1))), dL * w));
      return { e: phases(e, ZERO), torque: 1.5 * k.p * (k.flux * dq.im + 2 * dL * dq.re * dq.im) };
    }
    const P = motor.params, g = P.Lm / motor.Lrr, a = P.Rr / motor.Lrr, b = P.Lm * a, we = (1 - x) * w, pole = c.make(-a, we);
    const psi1 = c.div(c.scale(I1, b), c.make(a, w - we)), psi2 = c.div(c.scale(c.conj(I2), b), c.make(a, -w - we));   // vetores em e^{jωt} e e^{−jωt}
    const torque = 1.5 * k.p * g * (c.mul(c.conj(psi1), I1).im + c.mul(c.conj(psi2), c.conj(I2)).im);
    return { e: phases(c.scale(c.mul(pole, psi1), g), c.conj(c.scale(c.mul(pole, psi2), g))), torque, psi: [psi1, psi2] };
  };
  const wanted = (k, q) => (k.sync && k.imposed !== null ? (k.mo.m.flowPm + k.mo.m.flowB * k.imposed ** 2) / k.imposed : shafts.torque(speeds(q), k.m));

  /* Newton nas entradas não lineares e no estado de cada rotor */
  const mBase = nl.length - 3 * machines.length, turning = machines.filter((k) => k.sync || k.imposed === null);
  const u = nl.map(() => ZERO), q = machines.map((k) => (k.imposed !== null && !k.sync ? 1 - k.p * k.imposed / w : 0));
  const Vtop = Math.max(...known.map((v) => c.abs(v)), 1e-9), currentsOf = (k) => k.sense.map((r) => eval1(r, u));
  let iterations = 0;
  if (machines.length) {   // cada rotor parte do modelo do fluxo de potência na tensão que a rede tem com as máquinas em vazio; depois, na tensão com as correntes dele
    noLoad();
    let V = machines.map((k) => sequences(u.slice(mBase + 3 * k.m, mBase + 3 * k.m + 3)));
    for (let n = 0; n < 3; n++) {
      for (const k of turning) q[k.m] = stable(k, V[k.m]);
      newton([]);
      V = machines.map(terminal);
    }
  }
  if (nl.length) newton(turning);
  for (const k of turning) if (Math.abs(((stable(k, terminal(k)) - q[k.m] + 3 * Math.PI) % TAU + TAU) % TAU - Math.PI) > 0.02) refuse(`${k.mo.m.id}: não há ponto de operação estável para o eixo`);

  /* o regime só vale se curvas, diodos e tiristores ficam no mesmo trecho ou estado em todo o ciclo, e nenhum comando de chave muda */
  const state = X.map((row) => eval1(row, u)), input = known.slice(); nl.forEach((k, j) => { input[k] = u[j]; });
  const all = Array.from({ length: ny }, (_, o) => {
    let v = ZERO;
    for (let j = 0; j < nx; j++) { const g = C[o][j]; if (g) v = c.add(v, c.scale(state[j], g)); }
    for (let k = 0; k < nu; k++) { const g = D[o][k]; if (g) v = c.add(v, c.scale(input[k], g)); }
    return { v, d: ydc(o) };
  });
  const trace = commands({ producer, inst, sigs, sensor: (g) => (outOf.has(g) ? all[outOf.get(g)] : null) });
  E.swSig.forEach((g, k) => {
    if (g === undefined) return;
    const on = above(range(trace(g)), 0.5);
    if (on === null || on !== (sw[k] === 1) !== !!E.swInv?.[k]) refuse(`o comando de ${E.net.switchIds[k]} varia no tempo, ou não dá para garantir que fica parado`);
  });
  for (const k of machines) {   // o equilíbrio dos rotores é o da fundamental no estator com corrente de campo constante
    const small = 1e-6 * Vtop, P = k.motor.params;
    if (k.motor.hasField && w * Math.abs(P.field.Maf) * c.abs(all[k.mo.m.iOut[3]].v) > small) refuse(`${k.mo.m.id}: a corrente de campo tem parcela alternada`);
    if (k.currents.some((o) => w * (k.motor.Leq ?? k.motor.L0) * Math.abs(all[o].d) > small)) refuse(`${k.mo.m.id}: há corrente contínua no estator`);
  }
  for (const g of E.net.initialSegments) {
    const swing = g.state < 0 ? Infinity : c.abs(state[g.state]), mid = g.state < 0 ? 0 : xdc[g.state];
    if (mid - swing < g.lo || mid + swing > g.hi) refuse(`${g.id}: o elemento não linear sai do trecho inicial da curva durante o ciclo`);
  }
  for (const d of devices) {
    const { v, d: mean } = all[d.out], k = E.net.switchIds.indexOf(d.id);
    if (d.kind === 'igbt') refuse(`${d.id}: circuitos com IGBT ou MOSFET não têm regime senoidal calculável`);
    if (!(d.kind === 'thyristor' && sw[k] === 0) && mean + c.abs(v) > d.vf) refuse(`${d.id}: ${d.kind === 'diode' ? 'o diodo' : 'o tiristor'} conduz durante o ciclo`);
  }
  return { w, iterations, loads, machines, q, x0: Float64Array.from(state, (v, j) => v.re + xdc[j]), speeds: speeds(q), shafts, law: (k) => { const i = k.sense.map((r) => eval1(r, u)); return { i, ...machineLaw(k, i, q[k.m]) }; }, volts: (L) => L.sense.map((r) => eval1(r, u)), currents: (L) => L.inputs.map((k) => u[nl.indexOf(k)]) };

  /** Correntes das cargas, fem das máquinas e, nos eixos `slots`, o equilíbrio de torque. */
  function residual(slots) {
    const out = [], torque = []; let n = 0;
    for (const L of loads) { loadCurrents(L, L.sense.map((r) => eval1(r, u))).forEach((v, j) => { const d = c.sub(u[n + j], v); out.push(d.re, d.im); }); n += L.inputs.length; }
    for (const k of machines) {
      const law = machineLaw(k, currentsOf(k), q[k.m]);
      law.e.forEach((v, j) => { const d = c.sub(u[mBase + 3 * k.m + j], v); out.push(d.re, d.im); });
      if (slots.includes(k)) torque.push(law.torque - wanted(k, q));
    }
    return [...out, ...torque];
  }
  function newton(slots) {
    const m = 2 * nl.length, size = m + slots.length, get = (j) => (j < m ? (j % 2 ? u[j >> 1].im : u[j >> 1].re) : q[slots[j - m].m]);
    const set = (j, v) => { if (j >= m) q[slots[j - m].m] = v; else { const z = u[j >> 1]; u[j >> 1] = j % 2 ? c.make(z.re, v) : c.make(v, z.im); } };
    if (loads.length && u.slice(0, mBase).every((v) => c.abs(v) === 0)) loads.reduce((n, L) => { loadCurrents(L, L.sense.map((r) => eval1(r, u))).forEach((v, j) => { u[n + j] = v; }); return n + L.inputs.length; }, 0);
    // escalas: corrente das cargas, tensão das fem e, no torque, a potência de curto-circuito da máquina
    const load = Math.max(...u.slice(0, mBase).map((v) => c.abs(v)), 1e-9), rated = (k) => k.p * Vtop * Vtop / (w * c.abs(c.make(k.motor.Req ?? k.motor.params.Rs, w * (k.motor.Leq ?? k.motor.L0))));
    const scale = Array.from({ length: size }, (_, j) => (j < 2 * mBase ? load : j < m ? Vtop : 1)), weight = scale.map((v, j) => 1 / (j < m ? v : rated(slots[j - m])));
    const norm = (r) => Math.max(...r.map((v, j) => Math.abs(v * weight[j]))), h = 1e-6;
    let r = residual(slots), err = norm(r);
    for (let n = 0; err > 1e-11 && n < 40; n++, iterations++) {
      const M = Array.from({ length: size }, () => Array(size));
      for (let j = 0; j < size; j++) {
        const v = get(j); set(j, v + h * scale[j]); const up = residual(slots); set(j, v - h * scale[j]); const down = residual(slots); set(j, v);
        for (let i = 0; i < size; i++) M[i][j] = c.make((up[i] - down[i]) * weight[i] / (2 * h));
      }
      const step = solve(M, r.map((v, i) => [c.make(-v * weight[i])]), 'o ponto de operação das cargas e máquinas').map((v) => v[0].re), from = step.map((_, j) => get(j));
      const reach = Math.max(1e-12, ...slots.map((k, j) => Math.abs(step[m + j]) / (k.sync ? 0.5 : 0.05)));   // passo limitado em ângulo e escorregamento: não salta para outro ramo do torque
      let k = Math.min(1, 1 / reach), next, e;
      for (;; k /= 2) { from.forEach((v, j) => set(j, v + k * step[j] * scale[j])); next = residual(slots); e = norm(next); if (e < err || k < 1e-3) break; }
      if (!(e < err)) { from.forEach((v, j) => set(j, v)); break; }   // chegou ao arredondamento, ou não há descida
      r = next; err = e;
    }
    if (!(err < 1e-7)) refuse('o ponto de operação das cargas e máquinas não convergiu; a potência pedida pode passar da que a rede entrega');
  }
  /** fem que anulam as correntes das máquinas: a tensão da rede com elas em vazio. */
  function noLoad() {
    const n = 3 * machines.length, sense = machines.flatMap((k) => k.sense);
    const e = solve(sense.map((r, i) => Array.from({ length: n }, (_, j) => c.add(r[1 + mBase + j], c.make(i === j ? 1e-9 : 0)))), sense.map((r) => [c.scale(r[0], -1)]), 'a tensão em vazio das máquinas');
    e.forEach((v, j) => { u[mBase + j] = v[0]; });
  }
  /** Tensão nos terminais, sequências positiva e negativa: a fem mais as quedas no ramo da máquina (devices.js). */
  function terminal(k) {
    const i = sequences(currentsOf(k)), e = sequences(u.slice(mBase + 3 * k.m, mBase + 3 * k.m + 3)), P = k.motor.params, Rc = k.motor.Rc, z = (R, L) => c.make(R, w * L);
    const [inner, outer] = k.sync ? [z(0, k.motor.L0), z(P.Rs, 0)] : Rc > 0 ? [z(k.motor.Req - P.Rs, P.Lm * P.Lr / k.motor.Lrr), z(P.Rs, P.Ls)] : [z(k.motor.Req, k.motor.Leq), ZERO];
    return e.map((v, j) => { const g = c.add(v, c.mul(inner, i[j])); return c.add(g, c.mul(outer, c.add(i[j], c.scale(g, Rc > 0 ? 1 / Rc : 0)))); });
  }
  /** Escorregamento ou ângulo do rotor no ramo estável, com a tensão `V` nos terminais e o torque que o eixo pede. */
  function stable(k, [V, V2]) {
    const T = k.motor.params, Pm = wanted(k, q) * (k.sync ? w / k.p : (1 - q[k.m]) * w / k.p);
    const r = phasorMachine({ type: k.sync ? (k.motor.hasField ? 'wfsm' : 'pmsm') : 'induction_motor', params: { ...T, ...(T.field ?? {}), flowPm: Pm, flowIf: k.If } }, w / TAU).admittance(c.abs(V) / Math.SQRT2, k.sync ? 0 : c.abs(V2) / Math.SQRT2);
    if (r.stalled) refuse(`${k.mo.m.id}: a potência do eixo passa da máxima da máquina`);
    return k.sync ? c.arg(V) - r.x - Math.PI / 2 : r.x;
  }
}
const name = (id) => String(id).replace(/^__cplcore_/, '');

/** Faixa [mínimo, máximo] de um valor de `commands` ao longo do ciclo; null se não há limite conhecido. */
function range(x) {
  if (!x || x.lo !== undefined) return x;
  const a = c.abs(x.v), [lo, hi] = [x.d - a, x.d + a];
  return x.abs ? { lo: lo > 0 ? lo : hi < 0 ? -hi : 0, hi: Math.max(-lo, hi) } : { lo, hi };
}
/** `x > level` em todo o ciclo: true, false ou null (muda, ou passa rente demais para decidir). */
function above(x, level) {
  if (!x) return null;
  const tol = x.lo === x.hi ? 0 : 1e-9 * Math.max(Math.abs(x.lo), Math.abs(x.hi), Math.abs(level));
  return x.lo > level + tol ? true : x.hi <= level - tol ? false : null;
}
/**
 * Comando de uma chave ao longo do ciclo, com as medidas já em regime: função `sinal -> valor`, ou null se não dá para saber. O valor é uma onda `{v, d}` (fasor e média; constante com v = 0), o módulo dela
 * (`abs: true`) ou uma faixa `{lo, hi}`. Ganho, soma, módulo, comparação e lógica têm regra exata ou conservadora; outro bloco sem memória só serve com entradas constantes. Um atraso só tem regime com a
 * entrada parada, e num laço vale o seu valor inicial, conferido depois.
 */
function commands({ producer, inst, sigs, sensor }) {
  const nodes = new Map(inst.map((i) => [i.pb, i])), flat = (d) => ({ v: ZERO, d }), open = new Map(), EITHER = { lo: 0, hi: 1 };
  const value = (x) => { const r = range(x); return r && r.lo === r.hi ? r.lo : null; };   // só de um valor constante
  const scaled = (x, k) => { if (x.lo === undefined && (!x.abs || k >= 0)) return { ...x, v: c.scale(x.v, k), d: x.d * k }; const r = range(x); return k < 0 ? { lo: k * r.hi, hi: k * r.lo } : { lo: k * r.lo, hi: k * r.hi }; };
  const total = (list) => (list.every((x) => x.lo === undefined && !x.abs) ? list.reduce((t, x) => ({ v: c.add(t.v, x.v), d: t.d + x.d })) : list.map(range).reduce((t, x) => ({ lo: t.lo + x.lo, hi: t.hi + x.hi })));
  /** Módulos de duas ondas proporcionais (tensão e corrente de uma resistência): os zeros coincidem, e a comparação que admite a igualdade vale o ciclo todo. */
  const moduli = (op, x, y) => {
    if (!x.abs || !y.abs) return null;   // uma faixa não tem fasor
    const X = c.abs(x.v) + Math.abs(x.d), Y = c.abs(y.v) + Math.abs(y.d);
    if (!(X > 0) || !(Y > 0)) return null;
    const same = (s) => c.abs(c.sub(c.scale(x.v, 1 / X), c.scale(y.v, s / Y))) + Math.abs(x.d / X - s * y.d / Y) < 1e-9;
    if (!same(1) && !same(-1)) return null;
    return X <= Y ? { '>': 0, '<=': 1 }[op] ?? null : { '<': 0, '>=': 1 }[op] ?? null;
  };
  const compare = (op, x, y) => {
    if (!x || !y) return null;
    const known = moduli(op, x, y); if (known !== null) return known;
    const strict = op === '>' || op === '<', diff = op === '>' || op === '<=' ? total([x, scaled(y, -1)]) : total([y, scaled(x, -1)]), r = above(range(diff), 0);   // > e ≤ olham x − y > 0; < e ≥, y − x > 0
    return r === null ? null : Number(r === strict);
  };
  const trace = (sig) => {
    const b = producer.get(sig), measured = sensor(sig);
    if (measured) return measured;
    if (!b || sigs[sig].length !== 1) return null;
    if (b.type === 'constant' || b.type === 'step') return flat(sigs[sig][0]);
    if (['delay', 'delayn', 'gatedelay'].includes(b.type)) {
      if (open.has(b)) { open.set(b, true); return flat(sigs[sig][0]); }
      open.set(b, false);
      const u = value(trace(b.inSig[0])), looped = open.get(b), i = nodes.get(b);
      open.delete(b);
      if (u === null) return null;
      const y = b.type === 'gatedelay' ? Number((u > 0.5) !== i.state.inv) : u;
      return looped && y !== sigs[sig][0] ? null : flat(y);
    }
    if (!BLOCKS[b.type].pure || !b.inSig.length) return null;
    const i = nodes.get(b), scalar = b.inSig.every((g) => sigs[g].length === 1), u = scalar ? b.inSig.map(trace) : [];
    const run = (ins) => { const outs = i.outs.map((y) => new Float64Array(y.length)); i.B.output(i.state, ins, outs, { t: 0, k: 0, dry: true }); return outs[b.outSig.indexOf(sig)][0]; };
    if (scalar && u.every((x) => value(x) !== null)) return flat(run(u.map((x) => Float64Array.of(value(x)))));
    if (b.inSig.every((g) => settled(g, producer))) return flat(run(b.inSig.map((g) => sigs[g])));
    if (!scalar) return null;
    if (b.type === 'logic' || b.type === 'not') {   // vale se a saída é a mesma para os dois estados de cada entrada indefinida
      const states = u.map((x) => { const r = range(x); return !r || r.lo <= 0 && r.hi >= 0 && r.lo !== r.hi ? [0, 1] : [Number(r.lo !== 0)]; });
      if (states.filter((x) => x.length > 1).length > 8) return EITHER;
      const seen = new Set(states.reduce((all, x) => all.flatMap((head) => x.map((v) => [...head, v])), [[]]).map((x) => run(x.map((v) => Float64Array.of(v)))));
      return seen.size === 1 ? flat([...seen][0]) : EITHER;
    }
    if (b.type === 'compare') { const r = compare(b.params.op ?? '>', ...u); return r === null ? EITHER : flat(r); }
    if (u.some((x) => !x)) return null;
    if (b.type === 'gain' && i.state.m === null) return scaled(u[0], i.state.k);
    if (b.type === 'sum' && u.length === i.state.sg.length) return total(u.map((x, k) => scaled(x, i.state.sg[k])));
    if (b.type === 'mathfn' && b.params.fn === 'abs') return u[0].lo === undefined ? { ...u[0], abs: true } : { lo: u[0].lo > 0 ? u[0].lo : u[0].hi < 0 ? -u[0].hi : 0, hi: Math.max(-u[0].lo, u[0].hi) };
    return null;
  };
  return trace;
}

/**
 * Eixos em velocidade constante: 0 = A·x + B·u, com o torque de cada máquina como incógnita e a sua velocidade dada. O torque pedido é afim nas velocidades.
 * `imposed[m]`: a velocidade que uma fonte impõe ao eixo da máquina m, ou null; `state(Ω)`: o vetor de estado da rede mecânica.
 */
function mechanics(plan, sigs, motors, producer) {
  const M = plan.mech;
  if (!M) return { imposed: [], torque: () => 0, state: () => null };
  const n = M.net.nx, { A, B, C, D } = M.net.continuousModel();
  const u = M.inputs.map((q) => { if (q.kind === 'dc') return q.value; if (q.kind !== 'sig') return 0; if (motors.length && !settled(q.sig, producer)) refuse(`o torque ou a velocidade comandada por ${plan.signals[q.sig].name} varia no tempo`); return sigs[q.sig][0]; });
  if (!motors.length) return { imposed: [], torque: () => 0, state: () => null };
  const outs = M.motors.map((m) => m.wOut), column = (m) => M.inputs.findIndex((q) => q.kind === 'motorTe' && q.m === m), feed = (o) => u.reduce((v, x, k) => v + x * D[o][k], 0);
  const top = (o) => Math.max(0, ...Array.from({ length: n }, (_, j) => Math.abs(C[o][j]))), imposed = outs.map((o) => (top(o) > 1e-12 ? null : feed(o))), free = outs.map((_, m) => m).filter((m) => imposed[m] === null), size = n + free.length;
  // incógnitas: x e o torque dos eixos livres; colunas do lado direito: as entradas e a velocidade de cada eixo livre
  const S = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => c.make(i < n ? (j < n ? A[i][j] : B[i][column(free[j - n])]) : j < n ? C[outs[free[i - n]]][j] : 0)));
  const rhs = Array.from({ length: size }, (_, i) => [c.make(i < n ? -u.reduce((v, x, k) => v + x * B[i][k], 0) : -feed(outs[free[i - n]])), ...free.map((_, f) => c.make(i === n + f ? 1 : 0))]);
  const Z = size ? solve(S, rhs, 'a rede mecânica') : [], row = (i, W) => free.reduce((v, m, f) => v + Z[i][f + 1].re * W[m], Z[i][0].re);
  return { imposed, torque: (W, m) => row(n + free.indexOf(m), W), state: (W) => Float64Array.from({ length: n }, (_, i) => row(i, W)) };
}

/** Escreve o regime nos estados do motor de simulação. */
function apply({ plan, sigs, motors, xe, xm }, r) {
  const { w } = r, J = c.make(0, 1), dt = plan.sim.dt;
  xe.set(r.x0);
  const shaft = r.shafts.state(r.speeds);
  if (shaft && xm) xm.set(shaft);
  for (const k of r.machines) {
    const st = k.mo.st, { i, psi } = r.law(k), [I1, I2] = sequences(i), vec = c.add(I1, c.conj(I2)), rate = c.sub(c.mul(J, I1), c.mul(J, c.conj(I2)));
    if (psi) { const f = c.add(psi[0], psi[1]); st.psia = f.re; st.psib = f.im; }
    else {
      const th = r.q[k.m] % TAU;
      Object.assign(st, { theta: th < 0 ? th + TAU : th, ia: vec.re, ib: vec.im, dia: w * rate.re, dib: w * rate.im, idp: c.mul(vec, c.fromPolar(1, -th)).re, did: 0, if: k.If, dif: 0 });
    }
    sigs[k.mo.m.teSig][0] = k.motor.torque(st, [...i.map((v) => v.re), k.If]);
  }
  for (const L of r.loads) {   // janelas: as amostras do ciclo que termina em t = 0
    const { node } = L, v = r.volts(L), ins = node.ins.slice(), n = Math.ceil(TAU / w / dt) + 2;
    v.forEach((_, j) => { ins[j] = new Float64Array(1); });
    for (let k = -n; k < 0; k++) { v.forEach((V, j) => { ins[j][0] = at(V, w * k * dt); }); node.B.update(node.state, ins, { dt, t: k * dt, k, dry: false }); }
    r.currents(L).forEach((I, j) => { sigs[plan.elec.inputs[L.inputs[j]].sig][0] = I.re; });   // a primeira amostra já tem a corrente da carga
  }
  return { applied: true, frequency: w / TAU, iterations: r.iterations };
}
