// Etapa U3: achatamento dos feixes identificados na compilação e TESTE NUMÉRICO PRINCIPAL (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, 15.2):
// o mesmo circuito desenhado (a) convencional, com um fio por condutor, e (b) com os trechos trifásicos levados por feixes identificados
// (Agrupar/Separar com `conductors`, ABC e ABCN) tem netlists isomorfas e respostas iguais. A representação não pode alterar a resposta física.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {fromJSON, componentPorts} from '../assets/js/editor/document.js';
import {flattenNets} from '../assets/js/editor/conductors.js';
import {C, makeLoader} from './helpers/harness.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-u3-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));

// ---- construtor de diagrama a partir de componentes com ligações por nome de rede (rede '0' = terra) ----
// `links`: trechos levados por feixe no desenho unifilar. Cada um tem o conjunto, as redes do lado 1 e as do lado 2 (na ordem canônica do conjunto).
// Convencional: as redes dos dois lados são a mesma (um fio por condutor). Unifilar: Agrupar -> fio do feixe -> Separar.
function diagram(parts, links, {unifilar, swapAt = null}) {
  const renames = new Map(), extra = [];
  links.forEach((l, i) => {
    const n = l.set.length;
    if (!unifilar) { l.side2.forEach((net, k) => renames.set(net, l.side1[k])); return; }
    // trocar dois condutores no fio do feixe (teste de sensibilidade): nos pinos do Separar, os condutores `a` e `b` aparecem trocados
    const side2 = [...l.side2];
    if (swapAt && swapAt.link === i) { const [a, b] = swapAt.pair; [side2[a], side2[b]] = [side2[b], side2[a]]; }
    extra.push({id: `J${i}`, type: 'mux', params: {n, as: 'bundle', conductors: l.set}, ports: {...Object.fromEntries(l.side1.map((net, k) => [`u${k + 1}`, net])), y: `B${i}`}});
    extra.push({id: `S${i}`, type: 'demux', params: {n, as: 'bundle', conductors: l.set}, ports: {u: `B${i}`, ...Object.fromEntries(side2.map((net, k) => [`y${k + 1}`, net]))}});
  });
  const rn = (net) => { while (renames.has(net)) net = renames.get(net); return net; };
  const all = [...parts.map((c) => ({...c, ports: Object.fromEntries(Object.entries(c.ports).map(([k, v]) => [k, rn(v)]))})), ...extra];
  const nets = new Map();
  for (const c of all) for (const [pin, net] of Object.entries(c.ports)) { if (!nets.has(net)) nets.set(net, []); nets.get(net).push([c.id, pin]); }
  if (nets.has('0')) { all.push({id: 'G0', type: 'ground', params: {}, ports: {p: '0'}}); nets.get('0').push(['G0', 'p']); }
  const cs = all.map((p, i) => {
    const d = reg.getType(p.type);
    return {id: p.id, type: p.type, domainId: d.domainId, position: {x: 300 * (i % 9) + 7 * (i % 5), y: 260 * Math.floor(i / 9) + 11 * (i % 7)}, rotation: 0, mirror: false,
      params: {...Object.fromEntries(Object.entries(d.params).map(([k, sp]) => [k, sp.default])), ...p.params}};
  });
  const pos = (id, pin) => { const cc = cs.find((q) => q.id === id), pp = componentPorts(reg, cc).find((q) => q.id === pin); if (!pp) throw new Error(`${id}.${pin}`); return {x: cc.position.x + pp.offset.x, y: cc.position.y + pp.offset.y}; };
  const wires = []; let w = 0;
  for (const refs of nets.values()) for (let k = 1; k < refs.length; k++) {
    const [ci, pi] = refs[0], [cj, pj] = refs[k], A = pos(ci, pi), B = pos(cj, pj);
    wires.push({id: `W${++w}`, from: {componentId: ci, portId: pi}, to: {componentId: cj, portId: pj}, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]});
  }
  return {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: cs, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}};
}

// netlist canônica: componentes por id; redes numeradas na ordem do primeiro uso (nomes das redes não importam)
function canonical(nl) {
  const ids = new Map();
  return [...nl.components].sort((a, b) => (a.id < b.id ? -1 : 1)).map((c) => [c.id, c.type, Object.keys(c.ports).sort().map((k) => {
    const v = c.ports[k]; if (!ids.has(v)) ids.set(v, ids.size); return [k, ids.get(v)];
  })]);
}

// ---- circuito do plano 15.2 ----
// fonte 3φ Yg -> impedância de fonte -> [trecho ABC] -> linha RL -> transformador Δ–Yg (neutro com impedância de aterramento)
// -> [trecho ABCN] -> carga desequilibrada com banco de capacitores (Y no neutro) e falta A–G chaveada em t2.
const PH = ['a', 'b', 'c'];
function circuit({fault = true, load = {Ra: 8, Rb: 12, Rc: 20, La: 20e-3, Lb: 35e-3, Lc: 10e-3}, tFault = 0.06, rg = 2, cbank = 40e-6} = {}) {
  const P = [C('V', 'vsine3p', {a: 'Sa', an: '0', b: 'Sb', bn: '0', c: 'Sc', cn: '0'}, {Vpk: '311', f: '60'})];
  for (const k of PH) {
    P.push(C(`Rs${k}`, 'resistor', {p: `S${k}`, n: `s1${k}`}, {R: '0.2'}), C(`Ls${k}`, 'inductor', {p: `s1${k}`, n: `s2${k}`}, {L: '1e-3', rpar: '1e6'}),
      C(`AM${k}`, 'ammeter', {p: `s2${k}`, n: `L1${k}`, i: `i${k}`}, {output: true}),
      C(`Rl${k}`, 'resistor', {p: `L2${k}`, n: `l1${k}`}, {R: '0.5'}), C(`Ll${k}`, 'inductor', {p: `l1${k}`, n: `T${k.toUpperCase()}`}, {L: '2e-3', rpar: '1e6'}));
  }
  for (const K of ['A', 'B', 'C']) P.push(C(`Rb${K}`, 'resistor', {p: `T${K}`, n: '0'}, {R: '1e7'}));   // resistência de dreno: sem nó só de indutores (primário em Δ)
  P.push(C('T', 'transformer3ph', {A: 'TA', B: 'TB', C: 'TC', a: 'Qa', b: 'Qb', c: 'Qc', n: 'nt'}, {conn1: 'D', conn2: 'Y', n1: '1', n2: '1', r1: '0.05', r2: '0.05', ll1: '2e-4', ll2: '2e-4', lm: '0.5'}));
  P.push(C('AMn', 'ammeter', {p: 'nt', n: 'ng', i: 'iN'}, {output: true}), C('Rg', 'resistor', {p: 'ng', n: '0'}, {R: String(rg)}));
  for (const k of PH) {
    const K = k.toUpperCase();
    P.push(C(`R${K}`, 'resistor', {p: `M${k}`, n: `m${k}`}, {R: String(load[`R${k}`])}), C(`L${K}`, 'inductor', {p: `m${k}`, n: 'Mn'}, {L: String(load[`L${k}`])}),
      C(`Cb${k}`, 'capacitor', {p: `M${k}`, n: 'Mn'}, {C: String(cbank)}), C(`VM${k}`, 'voltmeter', {p: `M${k}`, v: `v${k}`}, {output: true}));
  }
  P.push(C('VMn', 'voltmeter', {p: 'Mn', v: 'vn'}, {output: true}));
  if (fault) P.push(C('STEP', 'step', {y: 'gf'}, {t0: String(tFault), before: '0', after: '1'}), C('AMf', 'ammeter', {p: 'Ma', n: 'fa', i: 'iF'}, {output: true}), C('SWf', 'switch', {p: 'fa', n: 'fx', g: 'gf'}, {}), C('Rf', 'resistor', {p: 'fx', n: '0'}, {R: '0.5'}));
  for (const sig of SIGNALS) if (fault || sig !== 'iF') P.push(C(`PR_${sig}`, 'probe', {u: sig}, {name: sig}));
  return P;
}
const SIGNALS = ['ia', 'ib', 'ic', 'iN', 'iF', 'va', 'vb', 'vc', 'vn'];

// trechos levados por feixe no desenho unifilar: ABC (fonte -> linha) e ABCN (secundário -> carga, com o condutor neutro)
const LINKS = [
  {set: 'ABC', side1: ['L1a', 'L1b', 'L1c'], side2: ['L2a', 'L2b', 'L2c']},
  {set: 'ABCN', side1: ['Qa', 'Qb', 'Qc', 'nt'], side2: ['Ma', 'Mb', 'Mc', 'Mn']},
];

const SIM = {tStop: 0.12, dt: 5e-5, decimation: 1};
const build = (parts, o) => diagram(parts, LINKS, o);
const run = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: SIM}, {}, {loader});
const netlistOf = (d) => toNetlist({diagram: fromJSON(d, reg).toJSON()}, reg);
const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

// critério misto da seção 15.2: |x_uni − x_conv| ≤ atol + rtol·|x_conv|, rtol = 1e-9, atol = 1e-12·F, F = maior amplitude da grandeza entre as três fases
function compare(conv, uni, groups, {rtol = 1e-9, atolK = 1e-12} = {}) {
  let worst = 0;
  const bad = [];
  assert.equal(conv.t.length, uni.t.length);
  for (const names of groups) {
    const F = Math.max(...names.map((n) => peak(conv.signals[n])));
    for (const n of names) {
      const a = conv.signals[n], b = uni.signals[n];
      assert.equal(a.length, b.length, n);
      for (let k = 0; k < a.length; k++) {
        const d = Math.abs(b[k] - a[k]), tol = atolK * F + rtol * Math.abs(a[k]);
        worst = Math.max(worst, d / (tol || 1));
        if (!(d <= tol)) { bad.push(`${n}[${k}]: ${a[k]} vs ${b[k]}`); break; }
      }
    }
  }
  return {ok: bad.length === 0, bad, worst};
}
const GROUPS = [['ia', 'ib', 'ic', 'iN'], ['va', 'vb', 'vc', 'vn']];   // iF só existe no circuito com falta e é comparada à parte

// fasores da fundamental (60 Hz) numa janela de ciclos inteiros, e componentes simétricas (Fortescue)
function phasor(t, y, f, t0, t1) {
  let re = 0, im = 0, n = 0;
  for (let k = 0; k < t.length; k++) if (t[k] >= t0 && t[k] < t1) { re += y[k] * Math.cos(2 * Math.PI * f * t[k]); im -= y[k] * Math.sin(2 * Math.PI * f * t[k]); n++; }
  return {re: 2 * re / n, im: 2 * im / n};
}
const cmul = (a, b) => ({re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re});
const cadd = (...xs) => xs.reduce((s, x) => ({re: s.re + x.re, im: s.im + x.im}), {re: 0, im: 0});
const sequence = (A, B, C) => {
  const a = {re: -0.5, im: Math.sqrt(3) / 2}, a2 = cmul(a, a), sc = (z) => ({re: z.re / 3, im: z.im / 3});
  return {s0: sc(cadd(A, B, C)), s1: sc(cadd(A, cmul(a, B), cmul(a2, C))), s2: sc(cadd(A, cmul(a2, B), cmul(a, C)))};
};
const mag = (z) => Math.hypot(z.re, z.im);

test('as netlists achatadas do desenho convencional e do unifilar são isomorfas e não têm Agrupar/Separar', () => {
  const conv = netlistOf(build(circuit(), {unifilar: false})), uni = netlistOf(build(circuit(), {unifilar: true}));
  assert.ok(!uni.components.some((c) => c.type === 'mux' || c.type === 'demux'));
  assert.deepEqual(canonical(uni), canonical(conv));
  // a rede de cada condutor liga o mesmo par de pinos nas duas versões
  const net = (nl, id, pin) => nl.components.find((c) => c.id === id).ports[pin];
  for (const nl of [conv, uni]) {
    for (const k of PH) assert.equal(net(nl, `Rl${k}`, 'p'), net(nl, `AM${k}`, 'n'), `fase ${k}`);
    assert.equal(net(nl, 'VMn', 'p'), net(nl, 'AMn', 'p'), 'neutro atravessa o feixe ABCN');
    assert.notEqual(net(nl, 'AMa', 'n'), net(nl, 'AMb', 'n'));
  }
});

test('TESTE PRINCIPAL: convencional × unifilar, carga desequilibrada, banco, falta A–G e neutro aterrado, rtol 1e-9', async () => {
  const conv = await run(build(circuit(), {unifilar: false})), uni = await run(build(circuit(), {unifilar: true}));
  const r = compare(conv, uni, GROUPS);
  assert.ok(r.ok, r.bad.join('; '));
  // a falta existe de fato (corrente de falta e de neutro não nulas) e o desequilíbrio também
  assert.ok(peak(conv.signals.iF) > 10, `corrente de falta ${peak(conv.signals.iF)}`);
  assert.ok(peak(conv.signals.iN) > 1, `corrente de neutro ${peak(conv.signals.iN)}`);
  assert.ok(peak(conv.signals.iF.slice(0, 1000)) < 1e-3, 'sem falta antes de t2 (só fuga do estado aberto da chave)');
  // desequilíbrio: componentes de Fortescue das correntes da fonte (janela de 3 ciclos antes da falta) iguais nas duas versões
  const win = [0.01, 0.01 + 3 / 60];
  const seq = (res) => sequence(...['ia', 'ib', 'ic'].map((n) => phasor(res.t, res.signals[n], 60, ...win)));
  const sc = seq(conv), su = seq(uni);
  for (const k of ['s0', 's1', 's2']) assert.ok(Math.hypot(sc[k].re - su[k].re, sc[k].im - su[k].im) <= 1e-9 * Math.max(mag(sc.s1), 1e-12), `Fortescue ${k}`);
  assert.ok(mag(sc.s2) > 1e-3 * mag(sc.s1), 'há sequência negativa (carga desequilibrada)');
  // a corrente de sequência zero no neutro: iN nas duas versões iguais (compare acima) e com soma das fases secundárias coerente
  assert.ok(peak(conv.signals.iN) > 0);
});

test('sensibilidade: trocar B↔C no fio do feixe, ou alterar levemente a carga, faz o teste FALHAR', async () => {
  const conv = await run(build(circuit(), {unifilar: false}));
  const swapped = await run(build(circuit(), {unifilar: true, swapAt: {link: 0, pair: [1, 2]}}));
  assert.equal(compare(conv, swapped, GROUPS).ok, false, 'B↔C trocados no trecho ABC deveria divergir');
  const swappedN = await run(build(circuit(), {unifilar: true, swapAt: {link: 1, pair: [0, 1]}}));
  assert.equal(compare(conv, swappedN, GROUPS).ok, false, 'A↔B trocados no trecho ABCN deveria divergir');
  const altered = await run(build(circuit({load: {Ra: 8.001, Rb: 12, Rc: 20, La: 20e-3, Lb: 35e-3, Lc: 10e-3}}), {unifilar: true}));
  assert.equal(compare(conv, altered, GROUPS).ok, false, 'carga alterada em 1e-4 relativo deveria divergir');
});

test('controle: carga e fonte equilibradas, neutro isolado, sem falta -> corrente de neutro e sequências 0 e 2 nulas nas duas versões', async () => {
  const bal = circuit({fault: false, load: {Ra: 10, Rb: 10, Rc: 10, La: 20e-3, Lb: 20e-3, Lc: 20e-3}, rg: 1e9});
  const conv = await run(build(bal, {unifilar: false})), uni = await run(build(bal, {unifilar: true}));
  assert.ok(compare(conv, uni, GROUPS).ok);
  for (const res of [conv, uni]) {
    const F = Math.max(...['ia', 'ib', 'ic'].map((n) => peak(res.signals[n])));
    assert.ok(F > 1, 'há corrente de fase');
    const settled = res.t.map((t, k) => (t > 0.03 ? k : -1)).filter((k) => k >= 0);
    assert.ok(Math.max(...settled.map((k) => Math.abs(res.signals.iN[k]))) <= 1e-9 * F, 'corrente de neutro nula');
    // sequência zero INSTANTÂNEA nula (simetria), vale em todo o intervalo estacionário
    for (const k of settled) assert.ok(Math.abs(res.signals.ia[k] + res.signals.ib[k] + res.signals.ic[k]) <= 1e-9 * F, `sequência zero em ${k}`);
    // sequências por fasores (DFT numa janela de 2 ciclos, depois de extintos os transitórios): a negativa é desprezível frente à positiva.
    // A DFT discreta de janela não inteira de amostras vaza ~1e-4 do próprio sinal, por isso aqui a tolerância é 1e-3·F (não os 1e-9 da simetria exata acima)
    const [A, B, C2] = ['ia', 'ib', 'ic'].map((n) => phasor(res.t, res.signals[n], 60, 0.08, 0.08 + 2 / 60));
    const s = sequence(A, B, C2);
    assert.ok(mag(s.s0) <= 1e-3 * F && mag(s.s2) <= 1e-3 * F && mag(s.s1) > 0.5 * F, 'só sequência positiva');
  }
});

test('ramal sem a fase C (AB): a corrente de retorno fecha entre A e B e não há condutor C no ramal', async () => {
  // fonte ABC -> trecho ABC -> seleção das fases A e B num Separar/Agrupar -> carga bifásica entre A e B (feixe AB)
  const parts = [C('V', 'vsine3p', {a: 'Sa', an: '0', b: 'Sb', bn: '0', c: 'Sc', cn: '0'}, {Vpk: '311', f: '60'}),
    C('AMa', 'ammeter', {p: 'Sa', n: 'Xa', i: 'ia'}, {output: true}), C('AMb', 'ammeter', {p: 'Sb', n: 'Xb', i: 'ib'}, {output: true}),
    C('AMr', 'ammeter', {p: 'Ya', n: 'Ya2', i: 'ir'}, {output: true}), C('RL', 'resistor', {p: 'Ya2', n: 'Yb'}, {R: '15'}), C('LL', 'inductor', {p: 'Ya', n: 'Yb2'}, {L: '10e-3'}), C('Rz', 'resistor', {p: 'Yb2', n: 'Yb'}, {R: '1'}),
    C('PRa', 'probe', {u: 'ia'}, {name: 'ia'}), C('PRb', 'probe', {u: 'ib'}, {name: 'ib'}), C('PRr', 'probe', {u: 'ir'}, {name: 'ir'}),
    C('Rc', 'resistor', {p: 'Sc', n: '0'}, {R: '1e6'})];
  const links = [{set: 'AB', side1: ['Xa', 'Xb'], side2: ['Ya', 'Yb']}];
  const mk = (unifilar) => diagram(parts, links, {unifilar});
  const sim = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: {tStop: 0.05, dt: 5e-5, decimation: 1}}, {}, {loader});
  const conv = await sim(mk(false)), uni = await sim(mk(true));
  assert.ok(compare(conv, uni, [['ia', 'ib', 'ir']]).ok);
  const F = peak(uni.signals.ia);
  assert.ok(F > 1);
  for (let k = 0; k < uni.t.length; k++) assert.ok(Math.abs(uni.signals.ia[k] + uni.signals.ib[k]) <= 1e-9 * F, `ia + ib = 0 em ${k}`);   // não há terceiro condutor para a corrente voltar
  const nl = netlistOf(mk(true));
  const cNet = nl.components.find((c) => c.id === 'V').ports.c;
  const branch = nl.components.filter((c) => ['RL', 'LL', 'Rz', 'AMr'].includes(c.id));
  assert.ok(branch.every((c) => Object.values(c.ports).every((n) => n !== cNet)), 'nenhum componente do ramal toca a rede da fase C');
});

test('achatamento por nome: cada condutor do feixe vira uma rede escalar de chave determinística', () => {
  const f = flattenNets('B1', 'b.e#ABCN');
  assert.deepEqual(f.nets.map((n) => n.conductor), ['A', 'B', 'C', 'N']);
});
