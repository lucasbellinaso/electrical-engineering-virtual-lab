/**
 * Curto-circuito de uma Região SEP desenhada (docs/SEP-SHORT-CIRCUIT.md): parte da solução pré-falta do circuito por fase (sep-flow-abc.js), troca as cargas por equivalentes lineares e
 * resolve a mesma rede com as faltas desenhadas. Dá também, para cada barra, os níveis de curto-circuito franco, pelo equivalente de Thévenin. Regime permanente: sem componente contínua.
 * @module fastsim/sep-short-circuit
 */
import * as c from '../core/complex.js';
import { csolve } from '../core/cmatrix.js';
import { nodalThevenin, solveNodalFlow } from '../power-systems/nodal-flow.js';
import { transformPhaseMatrix } from '../power-systems/three-phase.js';
import { phaseCircuit, phaseSolution, toSequence } from './sep-flow-abc.js';

const PAIRS = [[0, 1], [1, 2], [2, 0]];
/** Admitância de um ramo RL ou RC em paralelo, dada na fundamental, na ordem harmônica `h`. */
const atOrder = (y, h) => c.make(y.re, y.im < 0 ? y.im / h : y.im * h);

/**
 * Carga como elemento linear, a partir da sua tensão e corrente pré-falta: cada parcela que consome vira a admitância i/v; a que gera (P < 0) mantém a corrente, como um conversor
 * controlado, porque uma resistência negativa não representa a contribuição dela para a falta. Quem decide é o sinal da potência especificada: a calculada numa carga só reativa é resíduo.
 * `h`: a carga na ordem harmônica h, sem a corrente imposta, que é só da fundamental.
 * Só as parcelas com admitância ligam os seus nós (`links`): uma fonte de corrente não é caminho para a terra.
 */
export function linearLoad(load, state, h = 1) {
  const n = load.nodes.length, links = [], Y = Array.from({ length: n }, () => Array.from({ length: n }, () => c.make())), J = Array.from({ length: n }, () => c.make());
  load.parts.forEach((p, k) => {
    const { v, i } = state[k];
    if (p.P < 0) { if (h === 1) p.u.forEach((u, a) => { J[a] = c.sub(J[a], c.mul(u, i)); }); return; }
    if (!(c.abs(i) > 0)) return;
    const y = atOrder(c.div(i, v), h);
    links.push(p.t.flatMap((t, a) => (c.abs(t) > 0 ? [a] : [])));
    p.u.forEach((u, a) => p.t.forEach((t, b) => { Y[a][b] = c.add(Y[a][b], c.mul(c.mul(u, y), t)); }));
  });
  return { id: load.id, nodes: load.nodes, Y, J, links };
}

/**
 * Correntes de curto franco numa barra de tensões pré-falta `v` (V, fase à referência) e Thévenin `Z` (Ω, 3×3): a maior corrente de fase (A RMS) de cada tipo, entre as fases possíveis.
 * Sem caminho para a terra (`floating`) a falta fase-terra não tem corrente e a bifásica com terra é igual à bifásica. Num ramal, `v` e `Z` têm só as fases que ele tem e os tipos impossíveis dão null.
 */
export function faultLevels(v, Z, floating = false) {
  const max = (list) => Math.max(...list), top = (x) => max(x.map((r) => c.abs(r[0]))), ONE = c.make(1);
  // três fases ligadas entre si, sem terra: V − Z·I = Vn e Σ I = 0
  const n = v.length, pairs = PAIRS.filter(([j, k]) => j < n && k < n), three = n < 3 ? null : csolve([...Z.map((r) => [...r, ONE]), [ONE, ONE, ONE, c.make()]], [...v.map((x) => [x]), [c.make()]]).slice(0, 3);
  const pair = pairs.map(([j, k]) => c.abs(c.div(c.sub(v[j], v[k]), c.sub(c.add(Z[j][j], Z[k][k]), c.add(Z[j][k], Z[k][j])))));
  const ground = floating ? pair : pairs.map(([j, k]) => top(csolve([[Z[j][j], Z[j][k]], [Z[k][j], Z[k][k]]], [[v[j]], [v[k]]])));
  return { three: three && top(three), single: floating ? 0 : max(v.map((x, k) => c.abs(c.div(x, Z[k][k])))), pair: pair.length ? max(pair) : null, pairGround: pair.length ? max(ground) : null };
}

/** Ordens ímpares seguidas na falta com saliência: a 3ª reage sobre a sequência negativa da fundamental; a 5ª mudou as correntes em menos de 0,02 % nos casos conferidos. */
const ORDERS = [1, 3];

/**
 * Falta desenhada com a saliência transitória das síncronas (`machine.salient`). Com o rotor girando em ω, a parte da indutância que varia com 2θ liga a corrente de sequência positiva da ordem h ao seu
 * conjugado (h = 1), e a de sequência negativa da ordem h à positiva da ordem h + 2 (e o contrário). Cada ligação entra como fonte atrás de Z = R + jh(X'd + Xq)/2 e a rede é resolvida em cada ordem, por
 * substituições sucessivas, até as correntes das máquinas não mudarem. Sem máquina saliente é uma solução só.
 * `solve(máquinas, h)`: a rede com as faltas na ordem h.
 */
function salientFault(net, before, machines, solve) {
  const turned = [...(before.machines ?? [])].flatMap(([id, { v, i, x }]) => {
    const e = net.elements.find((q) => q.id === id), s = e.machine.salient; if (!s) return [];
    const k = c.scale(c.fromPolar(1, 2 * (c.arg(v[1]) - x)), s.X), Y = ORDERS.map((h) => c.div(c.make(1), c.make(s.Z.re, h * s.Z.im)));
    // fem interna: a que, com a corrente pré-falta, dá a tensão pré-falta
    const E = c.sub(c.sub(v[1], c.mul(s.Z, i)), c.mul(c.make(0, 1), c.mul(k, c.conj(i)))), I = ORDERS.map((h) => [h === 1 ? i : c.make(), c.make()]);
    return [{ id, nets: net.buses.find((b) => b.id === e.terminals[0].bus).nets, k, Y, E, I }];
  });
  if (!turned.length) return solve(machines, 1);
  const scale = Math.max(...turned.map((m) => c.abs(m.E) * c.abs(m.Y[0])));
  /** Fontes [positiva, negativa] da máquina na ordem de índice n. */
  const sources = (m, n) => {
    const w = c.make(0, ORDERS[n]), next = m.I[n + 1]?.[0] ?? c.make();
    return [n ? c.mul(w, c.mul(m.k, m.I[n - 1][1])) : c.add(m.E, c.mul(w, c.mul(m.k, c.conj(m.I[0][0])))), c.mul(w, c.mul(c.conj(m.k), next))];
  };
  let first = null;
  for (let pass = 0; pass < 400; pass++) {
    let change = 0;
    for (let n = 0; n < ORDERS.length; n++) {
      const h = ORDERS[n], list = new Map([...machines].map(([id, m]) => [id, h === 1 ? m : { Y1: atOrder(m.Y1, h), Y2: atOrder(m.Y2, h), J: c.make() }]));
      for (const m of turned) { const [p, q] = sources(m, n); list.set(m.id, { Y1: m.Y[n], Y2: m.Y[n], J: c.mul(m.Y[n], p), J2: c.mul(m.Y[n], q) }); }
      const r = solve(list, h); if (!r.converged) return r;
      if (n === 0) first = r;
      for (const m of turned) {
        const V = toSequence(r.bus(m.nets)), { J, J2 } = list.get(m.id), I = [c.sub(c.mul(m.Y[n], V[1]), J), c.sub(c.mul(m.Y[n], V[2]), J2)];
        change = Math.max(change, ...I.map((x, k) => c.abs(c.sub(x, m.I[n][k])))); m.I[n] = I;
      }
    }
    if (change <= 1e-9 * scale) return first;
  }
  return { converged: false };
}

/**
 * @param {object} net rede de `regionFlowNetwork` com `kind: 'fault'` nos elementos de falta
 * @param {object} region região normalizada
 * @param {object} before solução pré-falta de `solvePhaseFlow`
 * @returns {{singular?: boolean, solution: object|null, faults: object[], levels: object[]}} `solution`: a rede com TODAS as faltas aplicadas, lida como a de `solvePhaseFlow` (null sem falta energizada);
 *   `faults`: `{id, bus, type, currents}`, correntes de fase (complexas, A) que saem da barra; `levels`: por barra energizada, `{bus, ideal, floating, Z1, Z0, three, single, pair, pairGround, Scc}`,
 *   com Z em Ω, correntes em A e Scc = √3·Vnom·I trifásica em VA. Numa barra presa a uma fonte ideal (`ideal`), Z1 é nula e as
 *   correntes sem limite são Infinity; a fase-terra é finita se a sequência zero tiver impedância, e nula sem caminho para a terra.
 */
export function solveShortCircuit(net, region, before, options = {}) {
  // máquina: a tensão atrás da impedância transitória fica a pré-falta, J = Y1·V1 − I1; as sequências negativa e zero não têm fonte
  const machines = new Map([...(before.machines ?? [])].map(([id, { v, i, x }]) => { const f = net.elements.find((e) => e.id === id).machine.fault(x); return [id, { ...f, J: c.sub(c.mul(f.Y1, v[1]), i) }]; }));
  const loadsAt = (h) => [...before.loads.values()].filter((l) => !l.machine).map((l) => linearLoad(l, before.parts.get(l.id), h)), linear = loadsAt(1), live = net.buses.filter((b) => b.live);
  const network = (circuit) => ({ ...circuit.input, elements: [...circuit.input.elements, ...linear], loads: [] });
  const sound = phaseCircuit(net, region, { machines }), seen = nodalThevenin(network(sound), live.map((b) => b.nets.filter((n) => n !== undefined)), { trios: sound.trios });
  if (!seen) return { singular: true, solution: null, faults: [], levels: [] };
  const levels = live.map((b, k) => {
    const { Z, floating } = seen[k], base = { bus: b.id, floating }, whole = Z.length === 3, Zs = whole ? transformPhaseMatrix(Z, 'abc', '012') : null, v = before.bus(b.nets).filter((x) => x !== undefined);   // sem as três fases não há sequências nem Scc trifásica
    if (sound.ideal.has(b.id)) {
      const some = Z.every((r, i) => c.abs(r[i]) > 1e3 * sound.zero(b.Vnom)), single = floating ? 0 : some ? Math.max(...v.map((x, i) => c.abs(c.div(x, Z[i][i])))) : Infinity;
      return { ...base, ideal: true, Z1: null, Z0: null, three: whole ? Infinity : null, single, pair: v.length > 1 ? Infinity : null, pairGround: v.length > 1 ? Infinity : null, Scc: whole ? Infinity : null };
    }
    const I = faultLevels(v, Z, floating);
    return { ...base, ideal: false, Z1: Zs && Zs[1][1], Z0: floating || !Zs ? null : Zs[0][0], ...I, Scc: whole ? Math.sqrt(3) * b.Vnom * I.three : null };
  });
  const drawn = net.elements.filter((e) => e.kind === 'fault' && e.live);
  if (!drawn.length) return { solution: null, faults: [], levels };
  const solution = salientFault(net, before, machines, (list, h) => {
    const circuit = phaseCircuit(net, region, { faults: true, machines: list, harmonic: h }), input = { ...circuit.input, elements: [...circuit.input.elements, ...(h === 1 ? linear : loadsAt(h))], loads: [] };
    return phaseSolution({ ...circuit, input }, solveNodalFlow(input, { ...options, trios: circuit.trios }));
  });
  if (!solution.converged) return { singular: true, solution: null, faults: [], levels };
  return { solution, faults: drawn.map((e) => ({ id: e.id, bus: e.terminals[0].bus, type: e.fault.type, currents: solution.element(e.id).currents[0] })), levels };
}
