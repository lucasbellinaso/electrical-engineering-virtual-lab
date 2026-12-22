/**
 * Curto-circuito de uma Região SEP desenhada (docs/SEP-SHORT-CIRCUIT.md): parte da solução pré-falta do circuito por fase (sep-flow-abc.js), troca as cargas por equivalentes lineares e
 * resolve a mesma rede com as faltas desenhadas. Dá também, para cada barra, os níveis de curto-circuito franco, pelo equivalente de Thévenin. Regime permanente: sem componente contínua.
 * @module fastsim/sep-short-circuit
 */
import * as c from '../core/complex.js';
import { csolve } from '../core/cmatrix.js';
import { nodalThevenin, solveNodalFlow } from '../power-systems/nodal-flow.js';
import { transformPhaseMatrix } from '../power-systems/three-phase.js';
import { phaseCircuit, phaseSolution } from './sep-flow-abc.js';

const PAIRS = [[0, 1], [1, 2], [2, 0]];

/**
 * Carga como elemento linear, a partir da sua tensão e corrente pré-falta: cada parcela que consome vira a admitância i/v; a que gera (P < 0) mantém a corrente, como um conversor
 * controlado, porque uma resistência negativa não representa a contribuição dela para a falta. Quem decide é o sinal da potência especificada: a calculada numa carga só reativa é resíduo.
 * Só as parcelas com admitância ligam os seus nós (`links`): uma fonte de corrente não é caminho para a terra.
 */
export function linearLoad(load, state) {
  const n = load.nodes.length, links = [], Y = Array.from({ length: n }, () => Array.from({ length: n }, () => c.make())), J = Array.from({ length: n }, () => c.make());
  load.parts.forEach((p, k) => {
    const { v, i } = state[k];
    if (p.P < 0) { p.u.forEach((u, a) => { J[a] = c.sub(J[a], c.mul(u, i)); }); return; }
    if (!(c.abs(i) > 0)) return;
    const y = c.div(i, v);
    links.push(p.t.flatMap((t, a) => (c.abs(t) > 0 ? [a] : [])));
    p.u.forEach((u, a) => p.t.forEach((t, b) => { Y[a][b] = c.add(Y[a][b], c.mul(c.mul(u, y), t)); }));
  });
  return { id: load.id, nodes: load.nodes, Y, J, links };
}

/**
 * Correntes de curto franco numa barra de tensões pré-falta `v` (V, fase à referência) e Thévenin `Z` (Ω, 3×3): a maior corrente de fase (A RMS) de cada tipo, entre as fases possíveis.
 * Sem caminho para a terra (`floating`) a falta fase-terra não tem corrente e a bifásica com terra é igual à bifásica.
 */
export function faultLevels(v, Z, floating = false) {
  const max = (list) => Math.max(...list), top = (x) => max(x.map((r) => c.abs(r[0]))), ONE = c.make(1);
  // três fases ligadas entre si, sem terra: V − Z·I = Vn e Σ I = 0
  const three = csolve([...Z.map((r) => [...r, ONE]), [ONE, ONE, ONE, c.make()]], [...v.map((x) => [x]), [c.make()]]).slice(0, 3);
  const pair = PAIRS.map(([j, k]) => c.abs(c.div(c.sub(v[j], v[k]), c.sub(c.add(Z[j][j], Z[k][k]), c.add(Z[j][k], Z[k][j])))));
  const ground = floating ? pair : PAIRS.map(([j, k]) => top(csolve([[Z[j][j], Z[j][k]], [Z[k][j], Z[k][k]]], [[v[j]], [v[k]]])));
  return { three: top(three), single: floating ? 0 : max(v.map((x, k) => c.abs(c.div(x, Z[k][k])))), pair: max(pair), pairGround: max(ground) };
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
  const linear = [...before.loads.values()].filter((l) => !l.machine).map((l) => linearLoad(l, before.parts.get(l.id))), live = net.buses.filter((b) => b.live);
  const network = (circuit) => ({ ...circuit.input, elements: [...circuit.input.elements, ...linear], loads: [] });
  const sound = phaseCircuit(net, region, { machines }), seen = nodalThevenin(network(sound), live.map((b) => b.nets), { trios: sound.trios });
  if (!seen) return { singular: true, solution: null, faults: [], levels: [] };
  const levels = live.map((b, k) => {
    const { Z, floating } = seen[k], base = { bus: b.id, floating }, Zs = transformPhaseMatrix(Z, 'abc', '012');
    if (sound.ideal.has(b.id)) {
      const v = before.bus(b.nets), some = Z.every((r, i) => c.abs(r[i]) > 1e3 * sound.zero(b.Vnom)), single = floating ? 0 : some ? Math.max(...v.map((x, i) => c.abs(c.div(x, Z[i][i])))) : Infinity;
      return { ...base, ideal: true, Z1: null, Z0: null, three: Infinity, single, pair: Infinity, pairGround: Infinity, Scc: Infinity };
    }
    const I = faultLevels(before.bus(b.nets), Z, floating);
    return { ...base, ideal: false, Z1: Zs[1][1], Z0: floating ? null : Zs[0][0], ...I, Scc: Math.sqrt(3) * b.Vnom * I.three };
  });
  const drawn = net.elements.filter((e) => e.kind === 'fault' && e.live);
  if (!drawn.length) return { solution: null, faults: [], levels };
  const circuit = phaseCircuit(net, region, { faults: true, machines }), input = network(circuit), solution = phaseSolution({ ...circuit, input }, solveNodalFlow(input, { ...options, trios: circuit.trios }));
  if (!solution.converged) return { singular: true, solution: null, faults: [], levels };
  return { solution, faults: drawn.map((e) => ({ id: e.id, bus: e.terminals[0].bus, type: e.fault.type, currents: solution.element(e.id).currents[0] })), levels };
}
