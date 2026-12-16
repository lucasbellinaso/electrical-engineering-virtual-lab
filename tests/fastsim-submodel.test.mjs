import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { flattenModel, validateModel } from '../assets/js/fastsim/model.js';
import { renameSubmodel, createFastsimRegistry, deriveSubSpec, buildSubPackage, extractSubmodel, sameConnectivity, newSubmodel, reconcileModel, submodelUsers, subTypeName } from '../assets/js/fastsim/submodel.js';
import { fromJSON, computeNets, descriptorPorts } from '../assets/js/editor/document.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fssub-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const run = (m, p) => runModel(m, p, { loader });

/** Editor document: comps [id, type, x, y, params?], nets [[ 'A.p', 'B.n', ... ]] (star wires, L-shaped). */
function diagram(reg, comps, nets) {
  const cs = comps.map(([id, type, x, y, params = {}]) => {
    const d = reg.getType(type);
    return { id, type, domainId: d.domainId, position: { x, y }, rotation: 0, mirror: false, params: { ...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...params } };
  });
  const pos = (ref) => { const [c, p] = ref.split('.'), cc = cs.find((q) => q.id === c), pp = descriptorPorts(reg.getType(cc.type), cc.params).find((q) => q.id === p); return { x: cc.position.x + pp.offset.x, y: cc.position.y + pp.offset.y }; };
  const wires = [];
  for (const n of nets) for (const b of n.slice(1)) {
    const A = pos(n[0]), B = pos(b), [ci, pi] = n[0].split('.'), [cj, pj] = b.split('.');
    wires.push({ id: `W${wires.length + 1}`, from: { componentId: ci, portId: pi }, to: { componentId: cj, portId: pj }, vertices: A.x === B.x || A.y === B.y ? [] : [{ x: A.x, y: B.y }] });
  }
  const d = { format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: cs, junctions: [], wires, meta: {}, counters: { component: {}, wire: 0, junction: 0 } };
  return fromJSON(d, reg).toJSON();
}
const base = createFastsimRegistry();
const rcSub = () => ({
  format: 'eevl-fastsim-model', version: 1, name: 'rc', constants: { Cc: 1e-6 }, parameters: { R: { value: 1000, unit: 'Ω' } }, states: {}, scripts: { init: '', functions: '', post: '' },
  diagram: diagram(base, [['PE1', 'port', 0, 0, { name: 'in', portKind: 'e' }], ['PE2', 'port', 600, 0, { name: 'out', portKind: 'e' }], ['R1', 'resistor', 200, 100, { R: 'R' }], ['C1', 'capacitor', 400, 200, { C: 'Cc' }], ['GND1', 'ground', 400, 400]],
    [['PE1.p', 'R1.p'], ['R1.n', 'C1.p', 'PE2.p'], ['C1.n', 'GND1.p']]),
  external: { ports: [], symbol: { label: 'RC' } }, submodels: {},
});

test('descritor derivado do submodelo: portas, lados, tamanho e parâmetros', () => {
  const sub = rcSub();
  const s = deriveSubSpec('rc', sub);
  assert.equal(s.type, 'sub.rc'); assert.equal(s.title, 'RC');
  assert.deepEqual(s.ports.map((p) => [p.id, p.side, p.kind, p.domain]), [['in', 'l', 'electrical', 'electrical'], ['out', 'r', 'electrical', 'electrical']]);
  assert.equal(s.W, 80); assert.equal(s.H, 40);
  assert.equal(s.params.R.default, '1000'); assert.equal(s.params.R.unit, 'Ω');
  // sinais: entradas à esquerda, saídas à direita; external.ports manda
  sub.diagram.components.push({ ...sub.diagram.components[0], id: 'PI1', type: 'port', params: { name: 'u', portKind: 'in' } }, { ...sub.diagram.components[0], id: 'PO1', type: 'port', params: { name: 'y', portKind: 'out' } });
  sub.external.ports = [{ id: 'in', side: 't', order: 0 }];
  const s2 = deriveSubSpec('rc', sub), by = Object.fromEntries(s2.ports.map((p) => [p.id, p]));
  assert.equal(by.in.side, 't'); assert.equal(by.u.side, 'l'); assert.equal(by.u.kind, 'signal-in'); assert.equal(by.y.side, 'r'); assert.equal(by.y.kind, 'signal-out'); assert.equal(by.y.domain, 'signal');
  // registro dinâmico
  const reg = createFastsimRegistry({ rc: sub });
  assert.ok(reg.hasType('sub.rc') && reg.getType('sub.rc').interface);
  assert.equal(reg.getType('sub.rc').ports.length, 4);
  assert.equal(buildSubPackage({}), null);
  reg.setSubmodels({}); assert.ok(!reg.hasType('sub.rc'));
});

test('diagrama pai com duas instâncias do submodelo RC (R diferente) == modelo plano equivalente', async () => {
  const subs = { rc: rcSub() };
  const reg = createFastsimRegistry(subs);
  const parentDiagram = diagram(reg, [
    ['V1', 'vdc', 0, 0, { V: '5' }], ['X1', 'sub.rc', 300, 0, { R: '1000' }], ['X2', 'sub.rc', 300, 300, { R: '2000' }], ['GND1', 'ground', 0, 600],
    ['VM1', 'voltmeter', 700, 0, { symbolStyle: 'differential', output: true }], ['VM2', 'voltmeter', 700, 300, { symbolStyle: 'differential', output: true }], ['PR1', 'probe', 900, 0, { name: 'v1' }], ['PR2', 'probe', 900, 300, { name: 'v2' }]],
  [['V1.p', 'X1.in', 'X2.in'], ['X1.out', 'VM1.p'], ['X2.out', 'VM2.p'], ['V1.n', 'GND1.p', 'VM1.n', 'VM2.n'], ['VM1.v', 'PR1.u'], ['VM2.v', 'PR2.u']]);
  const sim = { tStop: 5e-3, dt: 1e-5, decimation: 1 };
  const m = { format: 'eevl-fastsim-model', version: 1, name: 'h', diagram: parentDiagram, submodels: subs, simulation: sim };
  const chk = validateModel(m); assert.ok(chk.ok, chk.errors.join('; '));
  assert.deepEqual(chk.flat.components.map((c) => c.id).sort(), ['GND1', 'PR1', 'PR2', 'V1', 'VM1', 'VM2', 'X1/C1', 'X1/GND1', 'X1/R1', 'X2/C1', 'X2/GND1', 'X2/R1']);
  assert.equal(chk.flat.scopes.length, 2);
  const flatM = { format: 'eevl-fastsim-model', version: 1, name: 'f', simulation: sim, netlist: { components: [
    { id: 'V1', type: 'vdc', params: { V: 5 }, ports: { p: 'a', n: '0' } },
    { id: 'R1', type: 'resistor', params: { R: 1000 }, ports: { p: 'a', n: 'b1' } }, { id: 'C1', type: 'capacitor', params: { C: 1e-6 }, ports: { p: 'b1', n: '0' } },
    { id: 'R2', type: 'resistor', params: { R: 2000 }, ports: { p: 'a', n: 'b2' } }, { id: 'C2', type: 'capacitor', params: { C: 1e-6 }, ports: { p: 'b2', n: '0' } },
    { id: 'VM1', type: 'voltmeter', params: {}, ports: { p: 'b1', n: '0', v: 's1' } }, { id: 'VM2', type: 'voltmeter', params: {}, ports: { p: 'b2', n: '0', v: 's2' } },
    { id: 'PR1', type: 'probe', params: { name: 'v1' }, ports: { u: 's1' } }, { id: 'PR2', type: 'probe', params: { name: 'v2' }, ports: { u: 's2' } }] } };
  const [h, f] = [await run(m), await run(flatM)];
  // Visual resizing is local to X1 and has no effect on the flattened circuit.
  const {createCommandStack} = await import('../assets/js/editor/commands.js');
  const doc = fromJSON(parentDiagram, reg), commands = createCommandStack(doc);
  commands.setDisplay('X1', {text:'A longer label'}, {width:180, height:45});
  const enlarged = {...m, diagram: doc.toJSON()};
  assert.deepEqual(flattenModel(enlarged), flattenModel(m));
  const enlargedRun = await run(enlarged);
  assert.deepEqual(enlargedRun.signals, h.signals);

  for (const k of [10, 100, 500]) {
    for (const [name, tau] of [['v1', 1e-3], ['v2', 2e-3]]) {
      assert.ok(Math.abs(h.signals[name][k] - f.signals[name][k]) < 1e-9, `${name}[${k}]`);
      assert.ok(Math.abs(h.signals[name][k] - 5 * (1 - Math.exp(-h.t[k] / tau))) < 1e-6);
    }
  }
});

test('init do filho roda por instância com os parâmetros injetados; override é avaliado no escopo do pai', async () => {
  const sub = {
    format: 'eevl-fastsim-model', version: 1, name: 'g', parameters: { K: { value: 1 } }, states: {}, scripts: { init: 'Kd = K * 10;', functions: '', post: '' },
    netlist: { components: [
      { id: 'G', type: 'gain', params: { K: 'Kd' }, ports: { u: 'a', y: 'b' } },
      { id: 'PI', type: 'port', params: { name: 'u', portKind: 'in' }, ports: { y: 'a' } }, { id: 'PO', type: 'port', params: { name: 'y', portKind: 'out' }, ports: { u: 'b' } }] },
  };
  const m = { format: 'eevl-fastsim-model', version: 1, name: 'p', submodels: { g: sub }, parameters: { base: { value: 3 } }, simulation: { tStop: 1e-3, dt: 1e-4, decimation: 1 }, netlist: { components: [
    { id: 'C', type: 'constant', params: { value: 1 }, ports: { y: 'c' } },
    { id: 'A', type: 'g', params: { K: 'base*2' }, ports: { u: 'c', y: 'ya' } }, { id: 'B', type: 'g', params: { K: '5' }, ports: { u: 'c', y: 'yb' } },
    { id: 'PA', type: 'probe', params: { name: 'pa' }, ports: { u: 'ya' } }, { id: 'PB', type: 'probe', params: { name: 'pb' }, ports: { u: 'yb' } }] } };
  const r = await run(m);
  assert.equal(r.signals.pa.at(-1), 60); assert.equal(r.signals.pb.at(-1), 50);
});

test('funções de mesmo nome em submodelos diferentes não colidem (prefixo da chave) e ciclos são erros', () => {
  const mk = (fn) => ({ format: 'eevl-fastsim-model', version: 1, name: 'x', scripts: { init: '', functions: `function [y, S] = ${fn}(u, t, S)\n y = u;\nend`, post: '' }, netlist: { components: [] } });
  const m = { format: 'eevl-fastsim-model', version: 1, name: 'p', submodels: { a: mk('same'), b: mk('same') }, netlist: { components: [{ id: 'A', type: 'a', params: {}, ports: {} }, { id: 'B', type: 'b', params: {}, ports: {} }] } };
  const fl = flattenModel(m);   // Fase 2: `same` vira `a__same` e `b__same` (docs/FAST-SIM.md seção 3)
  assert.ok(/function \[y, S\] = a__same/.test(fl.scripts.functions) && /function \[y, S\] = b__same/.test(fl.scripts.functions));
  const cyc = { format: 'eevl-fastsim-model', version: 1, name: 'p', submodels: { a: { netlist: { components: [{ id: 'B', type: 'a', params: {}, ports: {} }] } } }, netlist: { components: [{ id: 'A', type: 'a', params: {}, ports: {} }] } };
  assert.throws(() => flattenModel(cyc), /ciclo/);
});

test('criar submodelo a partir da seleção preserva a conectividade e o resultado', async () => {
  const parent = { constants: {}, parameters: { Rv: { value: 1000 } }, states: {} };
  const diag = diagram(base, [
    ['V1', 'vdc', 0, 0, { V: '5' }], ['R1', 'resistor', 300, 0, { R: 'Rv' }], ['C1', 'capacitor', 500, 200, { C: '1e-6' }], ['GND1', 'ground', 500, 500],
    ['VM1', 'voltmeter', 800, 0, { symbolStyle: 'differential', output: true }], ['PR1', 'probe', 1000, 0, { name: 'vo' }]],
  [['V1.p', 'R1.p'], ['R1.n', 'C1.p', 'VM1.p'], ['C1.n', 'GND1.p', 'V1.n', 'VM1.n'], ['VM1.v', 'PR1.u']]);
  const sim = { tStop: 5e-3, dt: 1e-5, decimation: 1 };
  const before = { format: 'eevl-fastsim-model', version: 1, name: 'b', ...parent, diagram: diag, simulation: sim };
  const r = extractSubmodel({ diagram: diag, selection: ['R1', 'C1'], key: 'rc1', parent });
  assert.equal(r.instanceId, 'X1'); assert.deepEqual(r.autoParams, ['Rv']);
  const after = { ...before, diagram: r.diagram, submodels: { rc1: r.submodel } };
  after.submodels.rc1.parameters.Rv.value = 1000;
  const fb = flattenModel(before), fa = flattenModel(after);
  const cmp = sameConnectivity(fb, fa, 'X1');
  assert.ok(cmp.ok, JSON.stringify(cmp));
  assert.deepEqual(fa.components.map((c) => c.id).sort(), ['GND1', 'PR1', 'V1', 'VM1', 'X1/C1', 'X1/R1']);
  // o diagrama pai novo e o do submodelo são válidos no editor
  const reg = createFastsimRegistry(after.submodels);
  assert.equal(fromJSON(r.diagram, reg).state.components.length, 5);
  const inner = fromJSON(r.submodel.diagram, reg).state;
  assert.equal(inner.components.filter((c) => c.type === 'port').length, 3);
  assert.ok(computeNets(inner, reg).length >= 3);
  const [rb, ra] = [await run(before), await run(after)];
  for (const k of [10, 100, 500]) assert.ok(Math.abs(rb.signals.vo[k] - ra.signals.vo[k]) < 1e-9);
  // reconciliar após mudança de interface: porta removida => fio removido
  const mod = structuredClone(after);
  mod.submodels.rc1.diagram.components = mod.submodels.rc1.diagram.components.filter((c) => c.type !== 'port' || c.params.name !== r.submodel.external.ports[0].id);
  reconcileModel(mod);
  assert.ok(mod.diagram.wires.length < after.diagram.wires.length);
  assert.deepEqual(submodelUsers(after, 'rc1'), ['']);
  assert.ok(newSubmodel('n').diagram.components.length === 0);
  assert.equal(subTypeName('a'), 'sub.a');
});

test('exemplo buck-submodel: diagrama hierárquico válido e simulação coerente', async () => {
  const m = JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/buck-submodel.json', import.meta.url), 'utf8'));
  assert.ok(Object.keys(m.submodels).length >= 1);
  const chk = validateModel(m); assert.ok(chk.ok, chk.errors.join('; '));
  m.simulation.tStop = 0.01;
  const r = await run(m);
  const vo = r.signals.vo.at(-1);
  assert.ok(Number.isFinite(vo) && vo > 0, `vo=${vo}`);
});

test('renomear submodelo atualiza os tipos das instâncias; JSON do exemplo buck em dia com o gerador', async () => {
  const m = JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/buck-submodel.json', import.meta.url), 'utf8'));
  const { EXAMPLES } = await import('../scripts/build-fastsim-examples.mjs');
  assert.deepEqual(EXAMPLES['buck-submodel']().model, m);
  const r = renameSubmodel(structuredClone(m), 'buck_stage', 'stage2');
  assert.ok(r.diagram.components.some((c) => c.type === 'sub.stage2') && !r.submodels.buck_stage);
  assert.ok(validateModel(r).ok);
  assert.throws(() => renameSubmodel(structuredClone(m), 'buck_stage', '1x'), /inválida/);
});

test('registry.nodeLabel (editor "name node" hook) gives every net the single label, with a prefix by domain', () => {
  const reg = createFastsimRegistry();
  const d = diagram(reg, [['C', 'constant', 0, 0], ['P', 'probe', 200, 0], ['R', 'resistor', 0, 200], ['G', 'ground', 100, 300], ['H', 'label', 0, 400], ['T', 'thermal_resistor', 0, 500]],
    [['C.y', 'P.u'], ['R.n', 'G.p']]);
  const doc = fromJSON(d, reg), nets = computeNets(doc.state, reg), of = (id, p) => nets.find((n) => n.ports.some((q) => q.componentId === id && q.portId === p));
  assert.deepEqual(reg.nodeLabel(of('C', 'y'), { getComponent: (id) => doc.state.components.find((c) => c.id === id) }), { type: 'label', prefix: 'sig' });
  assert.deepEqual(reg.nodeLabel(of('R', 'n'), { getComponent: (id) => doc.state.components.find((c) => c.id === id) }), { type: 'label', prefix: 'N' });
  assert.deepEqual(reg.nodeLabel(of('T', 'p') ?? { ports: [{ componentId: 'T', portId: 'p' }] }, { getComponent: (id) => doc.state.components.find((c) => c.id === id) }), { type: 'label', prefix: 'T' });
});
