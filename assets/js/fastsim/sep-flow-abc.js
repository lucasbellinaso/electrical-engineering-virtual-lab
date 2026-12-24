/**
 * Fluxo de potência ABC e 012 de uma Região SEP desenhada (Etapa E; docs/SEP-FLOW-CANVAS.md): a rede já reconhecida por sep-flow-network.js vira um circuito de condutores
 * (fases, neutros e terra), resolvido por power-systems/nodal-flow.js. As ligações dos bancos e dos transformadores são as mesmas da simulação temporal (`shuntBank`, `transformerBank`).
 * @module fastsim/sep-flow-abc
 */
import * as c from '../core/complex.js';
import { cadd, cinv, cmmul, cscale, ctranspose, czeros } from '../core/cmatrix.js';
import { gridImpedances } from '../editor/grid-equivalent.js?v=1.1.183';
import { lineGroundPin, lineMatrices, lineNeutral } from '../editor/line-parameters.js?v=1.1.183';
import { solveNodalFlow } from '../power-systems/nodal-flow.js';
import { transformPhaseMatrix, transformPhasor } from '../power-systems/three-phase.js';
import { bankConnection, loadWye } from '../editor/phase-sets.js?v=1.1.183';
import { cplAc3Split, loadBranches } from './cpl-ac.js';
import { shuntBank, transformerBank } from './model.js';
import { machineCurrent } from './sep-machine.js';
import { cascadePi, flowTerminals } from './sep-flow-network.js';

const SQRT3 = Math.sqrt(3), TAU = 2 * Math.PI, ONE = c.make(1), ABC = ['a', 'b', 'c'], ABC2 = ['a2', 'b2', 'c2'];
/** Impedância que faz o papel de uma nula e menor impedância distinguida, relativas às da rede (`networkScales`), e admitância magnetizante mínima (relativa ao porte da rede) de um transformador sem ramo de magnetização. */
const MIN_Z = 1e-6, MIN_REAL = 1e-9, MIN_YM = 1e-9;
const phaseOf = (k) => c.fromPolar(1, -TAU * k / 3), scaleAll = (M, s) => M.map((r) => r.map((x) => c.scale(x, s)));
const complexMatrix = (R, X) => R.map((r, i) => r.map((v, j) => c.make(v, X[i][j])));
/** Leva uma admitância entre "ramos" (tensão = Σ A·V dos nós) para os nós: Aᵀ·Y·A (A real). */
const toNodes = (A, Y) => cmmul(cmmul(ctranspose(A), Y), A);
/** Matriz de incidência: uma linha por ramo `[nó +, nó −]`, índices em `n` nós. */
const incidence = (pairs, n) => pairs.map(([p, q]) => Array.from({ length: n }, (_, k) => c.make((k === p ? 1 : 0) - (k === q ? 1 : 0))));
/** `shuntBank` e `transformerBank` tratam um pino ausente como nó isolado: a referência precisa de um nome. */
const GROUND = '0', named = (id) => id ?? GROUND, unnamed = (id) => (id === GROUND ? null : id);
const blocks = (rows) => rows.flatMap((row) => row[0].map((_, i) => row.flatMap((M) => M[i])));

/** Admitância nodal (2 terminais × n fases + retorno) de um π com matrizes de fase n×n. */
function piElement({ z, y }) {
  const n = z.length, ys = cinv(z), h = y ? cscale(y, 0.5) : czeros(n, n), d = cadd(ys, h), Y = blocks([[d, cscale(ys, -1)], [cscale(ys, -1), d]]);
  return toNodes(incidence(Array.from({ length: 2 * n }, (_, k) => [k, 2 * n]), 2 * n + 1), Y);
}
/** Transformador: modelo T de cada enrolamento com a tensão interna de cada perna eliminada. `legs`: [[v1, v2(, v3)] por perna] como pares de nós; `ym`: admitância magnetizante (uma linha por perna) no lado 1. */
export function transformerAdmittance({ legs, turns, z, ym, size }) {
  const nw = turns.length, y = z.map((v) => c.div(ONE, v)), pairs = legs.flat(), N = pairs.length, a = turns.map((t) => t / turns[0]);
  // E = D·v, D = (Ym + Σ a²y)⁻¹·[a·y]; i = y·(v − a·E)
  const M = ym.map((r, i) => r.map((v, j) => (i === j ? y.reduce((s, q, k) => c.add(s, c.scale(q, a[k] * a[k])), v) : v)));
  const G = Array.from({ length: legs.length }, (_, leg) => Array.from({ length: N }, (_x, w) => (Math.floor(w / nw) === leg ? c.scale(y[w % nw], a[w % nw]) : c.make()))), D = cmmul(cinv(M), G);
  const Yw = Array.from({ length: N }, (_, w) => Array.from({ length: N }, (_x, v) => { const k = w % nw, leg = Math.floor(w / nw), t = c.scale(c.mul(y[k], D[leg][v]), -a[k]); return w === v ? c.add(y[k], t) : t; }));
  return toNodes(incidence(pairs, size), Yw);
}

/**
 * Escalas (VA) das aproximações numéricas, tiradas só dos elementos reais: a potência-base é uma escolha de unidade e não pode mudar o resultado.
 * `size`: a maior potência V²/|z| dos elementos, ou a maior carga; os bancos série, a impedância posta num fio e as faltas (`small`) podem ter impedâncias muito menores que as do resto e ficam à parte.
 * `ideal`: V²/ideal é a impedância que faz o papel de uma nula, 10⁶ vezes menor que a do porte da rede e, havendo impedâncias menores, 10⁴ vezes menor que a menor delas, ou o que o arredondamento permite.
 * `limit`: V²/limit é a menor impedância não nula que a precisão numérica distingue; uma menor é elevada a ela, sem virar ideal.
 */
function networkScales(records) {
  const of = (small) => records.filter((r) => r.small === small && r.S > 0 && Number.isFinite(r.S)).reduce((m, r) => Math.max(m, r.S), 0);
  const main = of(false), size = main || of(true) || 1e6, limit = main ? main / MIN_REAL : Infinity, top = Math.max(size, Math.min(of(true), limit));
  return { size, limit, ideal: Math.max(size / MIN_Z, Math.min(1e4 * top, Math.sqrt(size * top / Number.EPSILON))) };
}
/** Circuito por fase da rede de `regionFlowNetwork`: a entrada de `solveNodalFlow` e, por elemento, os nós de cada terminal. As faltas desenhadas só entram com `faults`.
 * `harmonic` (ímpar, padrão 1): a mesma rede nessa ordem harmônica, com as fontes em curto; cabe a quem chama dar as máquinas e as cargas nessa ordem.
 * `zero(V)`: módulo da impedância (Ω) usada no lugar de um elemento ideal; `ideal`: barras presas a uma fonte de tensão ideal, direto ou por elementos ideais. */
export function phaseCircuit(net, region, options = {}) {
  const records = [];
  buildCircuit(net, region, options, null, records);
  return buildCircuit(net, region, options, networkScales(records));
}
function buildCircuit(net, region, { faults = false, machines = null, states = null, harmonic = 1 }, scales, records = []) {
  const zero = (V) => (scales ? V * V / scales.ideal : 1), record = (V, z, small = false) => records.push({ S: V * V / z, small }), joined = [], held = [];
  /** Só uma impedância exatamente nula é ideal; o valor que a substitui é uma aproximação numérica. Na passagem de medida (sem `scales`) qualquer valor serve. */
  const isZero = (z) => !(c.abs(z) > 0), series = (z, V) => { if (isZero(z)) return c.make(0, zero(V)); const least = scales ? V * V / scales.limit : 0, m = c.abs(z); return m < least ? c.scale(z, least / m) : z; };
  const W = TAU * region.fNom * harmonic, atOrder = (z) => (harmonic === 1 ? z : c.make(z.re, z.im * harmonic)), byId = new Map(net.members.map((x) => [x.id, x])), S = region.Sbase, nodes = new Map(), elements = [], loads = [], fixed = new Map(), terminals = new Map();
  const live = net.buses.filter((b) => b.live), bus = new Map(live.map((b) => [b.id, b]));
  for (const b of live) for (const n of b.nets) if (n !== undefined) nodes.set(n, b.Vnom / SQRT3);
  for (const e of net.elements) {
    if (!e.live || e.open || (e.kind === 'fault' && !faults)) continue;
    const x = byId.get(e.id), p = x.params, ends = e.terminals.map((t) => bus.get(t.bus)), V = ends.find(Boolean).Vnom, num = (k, dflt) => (p[k] === undefined || p[k] === '' ? dflt : Number(p[k]));
    /** Nó de um pino; um neutro sem ligação é um nó isolado do próprio componente. */
    const node = (pin, name = `${x.id}.${pin}`, Vn = V) => { const n = net.node(x, pin), id = n === undefined ? name : n; if (id !== null && !nodes.has(id)) nodes.set(id, Vn / SQRT3); return id; };
    // redes de cada fase, por terminal: `undefined` na fase que o componente não tem, mesmo que a barra a tenha; null: lado sem tensão de uma chave com só o neutro fechado
    const pins3 = e.single ? null : flowTerminals(x.type, p), phases = ends.map((b, s) => (b ? b.nets.map((n, k) => (pins3 && pins3[s][k] === undefined ? undefined : n)) : null)), there = [0, 1, 2].filter((k) => phases.find(Boolean)[k] !== undefined);
    const list = [], add = (id) => { list.push(id); return list.length - 1; };
    if (e.kind === 'source') {
      const f = phases[0], n = node(x.type === 'vsine3p' ? 'an' : 'n'), emf = e.role === 'emf', angle = num('phase', 0) * Math.PI / 180;
      const E = x.type === 'vsine3p' ? num('Vpk', 311) / Math.SQRT2 : x.type === 'vsine3' ? num('Vll', 380) / SQRT3 : num('Vn', 13800) * (emf ? 1 : num('Vset', 1)) / SQRT3, e3 = ABC.map((_, k) => c.scale(c.mul(phaseOf(k), c.fromPolar(1, angle)), harmonic === 1 ? E : 0));
      terminals.set(x.id, [f]);
      if (emf) records.push({ S: num('Scc', 250e6), small: false }); else held.push(e.terminals[0].bus);
      if (!emf && n === null) { f.forEach((id, k) => fixed.set(id, e3[k])); continue; }
      let z = series(c.make(), V), m = c.make();
      if (emf) { const x0 = num('xr0', -1), xr = num('xr', 8), g = gridImpedances({ Vn: num('Vn', 13800), Scc: num('Scc', 250e6), xr, fn: region.fNom, z0z1: num('z0z1', 1), xr0: x0 < 0 ? xr : x0 }); z = atOrder(c.make(g.self.R, g.self.X)); m = atOrder(c.make(g.mutual.R, g.mutual.X)); }
      const y = cinv([0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? z : m)))), A = incidence([[0, 3], [1, 3], [2, 3]], 4), J = cmmul(ctranspose(A), cmmul(y, e3.map((v) => [v]))).map((r) => r[0]);
      elements.push({ id: x.id, nodes: [...f, n], Y: toNodes(A, y), J, links: [[0, 1, 2, 3]] });
    } else if (e.kind === 'line') {
      const N = num('sections', 1), m = lineMatrices({ ...p, model: String(p.lineModel ?? 'pi'), input: String(p.input ?? 'sequence') }), g = lineGroundPin(p) ? node('g') : null, k = (M) => scaleAll(M.map((r) => r.map((v) => c.make(v))), 1 / N);
      const cell = { z: complexMatrix(m.R, m.L.map((r) => r.map((v) => v * W))).map((r) => r.map((v) => c.scale(v, 1 / N))), y: m.C ? k(m.C).map((r) => r.map((v) => c.make(0, W * v.re))) : null };
      record(V, c.abs(cell.z[0][0]) * N, p.lineModel === 'impedance');   // a impedância posta num fio pode ser muito pequena, como a de um banco série
      const wires = [0, 1].map((s) => [...there.map((q) => phases[s][q]), ...(lineNeutral(p) ? [node(['pn', 'qn'][s], undefined, ends[s]?.Vnom)] : [])]), n = wires[0].length;   // o condutor de neutro, se houver, é o último
      elements.push({ id: x.id, nodes: [...wires[0], ...wires[1], g], Y: piElement(cascadePi(cell.z, cell.y, N)), links: wires[0].map((_, q) => [q, q + n]), ...(lineNeutral(p) ? { neutrals: [n - 1, 2 * n - 1] } : {}) });   // a capacitância não é caminho galvânico, mas fixa o modo comum
      if (m.C) elements.at(-1).links.push([...wires[0].keys(), 2 * n]);
      terminals.set(x.id, phases);
    } else if (e.kind === 'switch') {   // um contato fechado é Ron; um aberto não liga nada (Roff da simulação temporal é a fuga de um contato real, desprezada aqui)
      const ron = num('Ron', 1e-3), y = c.make(1 / ron), m = c.make(-1 / ron), ends2 = e.single ? [[node('p'), node('n')]] : e.poles.map((k) => (k < 3 ? [phases[0]?.[k], phases[1]?.[k]] : [node('p4'), node('n4', undefined, ends[1]?.Vnom)]));
      if (!(ron > 0)) throw Object.assign(new RangeError('Invalid element'), { diag: { component: x.id, param: 'Ron', value: p.Ron } });
      record(V, ron, true);
      e.closed.forEach((shut, k) => { if (shut) elements.push({ id: e.single ? x.id : `${x.id}#${e.poles[k] + 1}`, of: x.id, single: e.single, nodes: ends2[k], Y: [[y, m], [m, y]], links: [[0, 1]] }); });
      terminals.set(x.id, phases);
    } else if (e.kind === 'series' || e.kind === 'shunt') {
      const cells = e.single ? [x] : shuntBank({ ...x, ports: Object.fromEntries([...ABC.map((k, j) => [k, phases[0][j]]), ...(e.kind === 'series' ? ABC2.map((k, j) => [k, phases[1][j]]) : bankConnection(p) === 'Yg' ? [['n', named(node('n'))]] : [])]) });
      cells.forEach((q) => {
        const pos = (k) => (Number(q.params[k] ?? 0) > 0 ? Number(q.params[k]) : 0), ends2 = e.single ? [node('p'), node('n')] : [q.ports.p, q.ports.n].map(unnamed);
        for (const id of ends2) if (id !== null && !nodes.has(id)) nodes.set(id, V / SQRT3);
        let z = q.type === 'resistor' ? c.make(Number(q.params.R)) : q.type === 'capacitor' ? c.make(pos('rser'), -1 / (W * Number(q.params.C))) : c.make(0, W * Number(q.params.L));
        if (q.type === 'inductor') { if (pos('rpar')) z = c.div(c.scale(z, pos('rpar')), c.add(z, c.make(pos('rpar')))); z = c.add(z, c.make(pos('rser'))); }
        if (!Number.isFinite(z.re) || !Number.isFinite(z.im)) throw Object.assign(new RangeError('Invalid element'), { diag: { component: x.id, param: { resistor: 'R', capacitor: 'C', inductor: 'L' }[q.type], value: String(q.params.R ?? q.params.L ?? q.params.C) } });
        record(V, c.abs(z), e.kind === 'series'); if (e.kind === 'series' && isZero(z)) joined.push(e.terminals.map((t) => t.bus));
        const y = c.div(ONE, series(z, V));
        elements.push({ id: e.single ? x.id : q.id, of: x.id, single: e.single, nodes: ends2, Y: [[y, c.scale(y, -1)], [c.scale(y, -1), y]], links: [[0, 1]] });
      });
      terminals.set(x.id, phases);
    } else if (e.kind === 'transformer' && !e.regulator) {
      const ideal = String(p.level ?? 'equivalent') === 'ideal', nw = ends.length, pins = [['A', 'B', 'C'], ABC, ['t1', 't2', 't3']], neutral = ['N', 'n', 'tn'];
      const ports = {};
      for (let k = 0; k < nw; k++) { pins[k].forEach((pin, j) => { ports[pin] = phases[k][j]; }); if (String(p[`conn${k + 1}`] ?? 'Y') !== 'D' && String(p[`grounding${k + 1}`] ?? 'pin') !== 'solid') ports[neutral[k]] = named(node(neutral[k], `${x.id}.${neutral[k]}`, ends[k].Vnom)); }
      const where = new Map(), slot = (id) => { if (id === null) return add(null); if (!where.has(id)) where.set(id, add(id)); return where.get(id); }, legs = transformerBank({ ...x, ports });
      const winding = nw === 3 ? [['w1a', 'w1b'], ['w2a', 'w2b'], ['w3a', 'w3b']] : [['p1', 'p2'], ['s1', 's2']];
      const pairs = legs.map((l) => winding.map(([q, r]) => [slot(unnamed(l.ports[q])), slot(unnamed(l.ports[r]))])), turns = winding.map((_, k) => Number(legs[0].params[`n${k + 1}`] ?? 1));
      const z = winding.map((_, k) => { const v = ideal ? c.make() : c.make(num(`r${k + 1}`, 0), W * num(`ll${k + 1}`, 0)); return v; }), none = z.map(isZero);
      { const real = z.map((v, k) => ends[k].Vnom ** 2 / c.abs(v)).filter(Number.isFinite); if (real.length) records.push({ S: Math.min(...real), small: false }); }
      if (none.filter(Boolean).length > 1) joined.push(e.terminals.filter((_, k) => none[k]).map((t) => t.bus));
      const lm = ideal ? 0 : num('lm', 0.1), lm0 = ideal || pairs.length < 3 ? 0 : num('lm0', 0), row = pairs.map((_, k) => k), gp = !ideal && num('rpar', 1e8) > 0 ? 1 / num('rpar', 1e8) : 0;
      const self = lm0 > 0 ? (lm0 + 2 * lm) / 3 : lm, mutual = lm0 > 0 ? (lm0 - lm) / 3 : 0;
      let ym = lm > 0 ? cinv(row.map((i) => row.map((j) => c.make(0, W * (i === j ? self : mutual)))))  : czeros(row.length, row.length);
      ym = ym.map((r, i) => r.map((v, j) => (i === j ? c.add(v, c.make(gp || (lm > 0 ? 0 : MIN_YM * (scales?.size ?? 1) / V ** 2))) : v)));
      elements.push({ id: x.id, nodes: list, Y: transformerAdmittance({ legs: pairs, turns, z: z.map((v, k) => series(v, ends[k].Vnom)), ym, size: list.length }), links: pairs.flat() });
      terminals.set(x.id, phases);
    } else if (e.regulator) {   // um autotransformador por fase: Vout − Vn = a·(Vin − Vn), com a impedância série do lado da saída
      const back = node('n'), { p: set, taps } = e.regulator, zs = c.make(set.R, W * set.L), y = c.div(ONE, series(zs, V)), none = isZero(zs), ym = c.make(MIN_YM * (scales?.size ?? 1) / V ** 2);
      if (none) joined.push(e.terminals.map((t) => t.bus)); else record(V, c.abs(zs), true);
      for (const k of there) {
        const a = set.ratio(taps[k]), A = [[c.make(-a), c.make(a - 1), ONE]], shunt = [[ONE, c.make(-1), c.make()]];
        elements.push({ id: `${x.id}#${ABC[k]}`, of: x.id, nodes: [phases[0][k], back, phases[1][k]], Y: cadd(toNodes(A, [[y]]), toNodes(shunt, [[ym]])), links: [[0, 1, 2]] });
      }
      terminals.set(x.id, phases);
    } else if (e.kind === 'load') {
      const f = phases[0], { parts: powers, zip } = e.load, split = cplAc3Split(p), delta = !loadWye(p), V0 = zip ? zip.V0 / Math.SQRT2 : V / SQRT3, frac = (a, b) => [a, b, Math.max(0, 1 - a - b)];
      const law = zip ? { p: frac(zip.zp, zip.ip), q: frac(zip.zq, zip.iq) } : null, total = powers.reduce((s, q) => [s[0] + q[0], s[1] + q[1]], [0, 0]);
      let list2, parts;
      if (!split) {   // o núcleo trifásico em dq absorve corrente de sequência positiva: v = V1, S = 3·V1·conj(I1)
        list2 = f; parts = [{ t: ABC.map((_, k) => c.scale(c.conj(phaseOf(k)), 1 / 3)), u: ABC.map((_, k) => phaseOf(k)), m: 3, P: total[0], Q: total[1], vn: V0, zip: law, limit: 1, ratio: 1 }];
      } else {   // uma carga por fase ou, em triângulo, por par de fases presentes
        const branches = loadBranches(p), n = branches.length;
        list2 = delta ? there.map((k) => f[k]) : [...there.map((k) => f[k]), node('n')];
        parts = branches.map(([, k], i) => { const from = there.indexOf(k), to = delta ? there.indexOf((k + 1) % 3) : there.length, t = list2.map((_, j) => c.make((j === from ? 1 : 0) - (j === to ? 1 : 0))), [P, Q] = e.load.per ? powers[i] : [total[0] / n, total[1] / n];
          return { t, u: t, m: 1, P, Q, vn: V0 * (delta ? SQRT3 : 1), zip: law, limit: n, ratio: delta ? SQRT3 : 1 }; });
      }
      records.push({ S: Math.hypot(...total), small: false });
      loads.push({ id: x.id, nodes: list2, parts });
      terminals.set(x.id, [f]);
    } else if (e.kind === 'machine') {   // sem neutro: não há caminho de sequência zero
      const f = phases[0], v0 = V / SQRT3, frozen = machines?.get(x.id), at = e.machine.admittance(v0), sequences = (Y1, Y2) => transformPhaseMatrix([[c.make(), c.make(), c.make()], [c.make(), Y1, c.make()], [c.make(), c.make(), Y2]], '012', 'abc');
      records.push({ S: V * V * c.abs(at.y), small: false });
      if (frozen) elements.push({ id: x.id, nodes: f, Y: sequences(frozen.Y1, frozen.Y2), J: ABC.map((_, k) => c.add(c.mul(phaseOf(k), frozen.J), c.mul(c.conj(phaseOf(k)), frozen.J2 ?? c.make()))), links: [[0, 1, 2]] });
      else {   // sequência positiva: a corrente depende de |V1|; negativa: uma admitância; `states`: o escorregamento e |V2| da solução anterior
        elements.push({ id: `${x.id}#2`, of: x.id, nodes: f, Y: sequences(c.make(), e.machine.Y2(states?.get(x.id).x ?? at.x)), links: [[0, 1, 2]] });
        loads.push({ id: x.id, machine: true, nodes: f, parts: [{ t: ABC.map((_, k) => c.scale(c.conj(phaseOf(k)), 1 / 3)), u: ABC.map((_, k) => phaseOf(k)), m: 3, P: 3 * v0 * v0 * at.y.re, Q: -3 * v0 * v0 * at.y.im, vn: v0, law: (v) => machineCurrent(e.machine, v, states?.get(x.id).V2) }] });
      }
      terminals.set(x.id, [f]);
    } else if (e.kind === 'fault') {   // cada fase em falta vai por `path` ao nó de falta, e este, nos tipos com terra, por `ground` ao pino n (faultBank, model.js)
      const { phases: involved, grounded } = e.fault, path = atOrder(e.fault.path), ground = atOrder(e.fault.ground), earth = grounded ? node('n') : null, direct = grounded && !(c.abs(ground) > 0), f = direct ? earth : `${x.id}.f`;
      if (!direct) nodes.set(f, V / SQRT3);
      record(V, c.abs(path), true); if (grounded && !direct) record(V, c.abs(ground), true);
      const branch = (tag, a, b, z) => { const y = c.div(ONE, z), m = c.scale(y, -1); elements.push({ id: `${x.id}#${tag}`, of: x.id, nodes: [a, b], Y: [[y, m], [m, y]], links: [[0, 1]] }); };
      for (const k of involved) branch(k, phases[0]['abc'.indexOf(k)], f, path);
      if (grounded && !direct) branch('g', f, earth, ground);
      terminals.set(x.id, phases);
    }
  }
  const ideal = new Set(held);   // barras presas a uma fonte ideal, direto ou por elementos ideais
  for (let more = true; more;) { more = false; for (const g of joined) if (g.some((b) => ideal.has(b)) && g.some((b) => !ideal.has(b))) { g.forEach((b) => ideal.add(b)); more = true; } }
  return { ideal, zero, input: { Sbase: S, nodes: [...nodes].map(([id, V]) => ({ id, V })), fixed, elements, loads }, terminals, trios: live.map((b) => b.nets.filter((n) => n !== undefined)), roots: net.elements.filter((e) => e.live && e.kind === 'source').map((e) => bus.get(e.terminals[0].bus).nets[0]) };
}

/** Potência complexa Σ V·conj(I). */
const power = (v, i) => v.reduce((s, x, k) => c.add(s, c.mul(x, c.conj(i[k]))), c.make());

/**
 * Resolve o circuito por fase. Devolve `{converged, reason, singular?, iterations, residual, bus(id), element(id)}`:
 * `bus`: tensões de fase à referência (V RMS), `undefined` numa fase ausente; `element`: `{terminals: [{currents}], power}` com as correntes ENTRANDO por fase (A RMS) e a potência total do componente, com os neutros; `parts(id)`: tensão
 * e corrente de cada parcela de uma carga.
 */
export function solvePhaseFlow(net, region, options = {}) {
  const running = net.elements.filter((e) => e.live && e.kind === 'machine');
  let states = null, iterations = 0;
  for (let pass = 0; ; pass++) {
    const circuit = phaseCircuit(net, region, { states }), r = phaseSolution(circuit, solveNodalFlow(circuit.input, { ...options, trios: circuit.trios, roots: circuit.roots }));
    iterations += r.iterations;
    if (!r.converged || !running.length) return r;
    // no motor de indução a tensão de sequência negativa entra no equilíbrio do eixo e a admitância dela depende do escorregamento: refaz com as duas da solução até não mudarem
    const now = new Map(running.map((e) => { const v = toSequence(r.bus(net.buses.find((b) => b.id === e.terminals[0].bus).nets)), V2 = c.abs(v[2]); return [e.id, { ...machineCurrent(e.machine, v[1], V2), v, V2 }]; }));
    const settled = states && running.every((e) => { const { v, x, V2 } = now.get(e.id), was = states.get(e.id); return Math.abs(V2 - was.V2) + Math.abs(x - was.x) * V2 <= 1e-9 * c.abs(v[1]); });
    if (settled || running.every((e) => e.machine.state !== 'slip')) return { ...r, iterations, machines: now };
    if (pass === 50) return { converged: false, reason: 'iteration limit', iterations, residual: r.residual };
    states = new Map([...now].map(([id, { x, V2 }]) => [id, { x, V2 }]));
  }
}
/** Leitura por barra e por elemento de uma solução `r` de `circuit` (a de `solvePhaseFlow`). */
export function phaseSolution({ input, terminals }, r) {
  if (!r.converged) return r;
  const volt = (id) => (id === null ? c.make() : r.voltage.get(id)), own = new Map();
  for (const e of input.elements) own.set(e.of ?? e.id, [...(own.get(e.of ?? e.id) ?? []), e]);
  for (const l of input.loads) own.set(l.id, [...(own.get(l.id) ?? []), l]);
  return { ...r, loads: new Map(input.loads.map((l) => [l.id, l])), bus: (nets) => nets.map(volt),
    element(id) {
      const list = own.get(id), trios = terminals.get(id);
      if (!list) { const i = trios[0].map((n) => c.scale(r.fixedCurrent.get(n), -1)); return { currents: [i], power: power(trios[0].map(volt), i) }; }   // fonte ideal: entrega o que a rede pede
      const at = new Map();
      let total = c.make();
      for (const e of list) { const i = r.currents.get(e.id); e.nodes.forEach((n, k) => { if (n !== null) at.set(n, c.add(at.get(n) ?? c.make(), i[k])); }); total = c.add(total, power(e.nodes.map(volt), i)); }
      if (list[0].single) return { single: r.currents.get(id)[0], power: total };
      const own4 = list[0].neutrals;   // condutor de neutro de uma linha: a corrente que entra em cada ponta
      return { currents: trios.map((t) => (t ?? ABC).map((n) => at.get(n) ?? c.make())), power: total, ...(own4 ? { neutral: own4.map((k) => ({ v: volt(list[0].nodes[k]), i: r.currents.get(list[0].id)[k] })) } : {}) };
    } };
}
export const toSequence = (v) => transformPhasor(v, 'abc', '012');
