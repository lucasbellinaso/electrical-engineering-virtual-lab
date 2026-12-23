// Groups of components (docs/FAST-SIM.md, "Grupos de componentes") and scenarios that take components out of the simulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, fromJSON } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { classifyChange } from '../assets/js/evlm/compile-fastsim.js';
import * as S from '../assets/js/fastsim/scenarios.js';

const registry = createFastSimRegistry();
const comp = (id, more = {}) => ({ id, type: 'resistor', position: { x: 0, y: 0 }, ...more });
const drawing = (...components) => ({ components });

test('a group is a name in the component: put in, taken out, undone, and kept in the document', () => {
  const doc = createDocument({ domain: 'fastsim', registry }), stack = createCommandStack(doc);
  const a = stack.addComponent({ type: 'resistor' }), b = stack.addComponent({ type: 'resistor', position: { x: 100, y: 0 } }), g = stack.addComponent({ type: 'ground', position: { x: 200, y: 0 } });
  assert.equal(stack.setGroup([a, b, g], 'MRAC'), true);
  assert.deepEqual([a, b, g].map((id) => doc.getComponent(id).group), ['MRAC', 'MRAC', undefined], 'a ground cannot leave the simulation, so it is in no group');
  assert.equal(stack.setGroup([a, b], 'MRAC'), false, 'nothing changes');
  assert.deepEqual(fromJSON(doc.toJSON(), registry).state.components.map((c) => c.group), ['MRAC', 'MRAC', undefined]);
  assert.throws(() => stack.setGroup([a], ' x'), /grupo inválido/i); assert.throws(() => stack.setGroup([a], 'x'.repeat(61)), /grupo inválido/i);
  stack.setGroup([a], ''); assert.ok(!('group' in doc.getComponent(a))); stack.undo(); assert.equal(doc.getComponent(a).group, 'MRAC');
});

test('scenarios say what is out of the simulation with the name of a group, and one that does not say it has it in', () => {
  const both = (pi, mrac) => S.partsOf(drawing(comp('P1', { group: 'PI', disabled: pi }), comp('P2', { group: 'PI', disabled: pi }), comp('M1', { group: 'MRAC', disabled: mrac }), comp('R3')));
  const snap = (p) => S.snapshot({ parameters: { G: { value: 1 } }, simulation: { tStop: 1 } }, p), a = both(false, true), b = both(true, false);
  const one = S.addScenario([], { label: 'PI', current: snap(a), base: snap(a) }), kept = S.fold(one.scenarios, a);
  assert.deepEqual(kept, [{ name: 'pi', label: 'PI', values: {} }]);
  const two = S.fold(S.addScenario(S.unfold(kept, b), { label: 'MRAC', current: snap(b), base: snap(a) }).scenarios, b);
  assert.deepEqual(two, [{ name: 'pi', label: 'PI', values: {}, disabled: ['MRAC'] }, { name: 'mrac', label: 'MRAC', values: {}, disabled: ['PI'] }]);
  const list = S.unfold(two, a); assert.equal(S.activeScenario(list, snap(a)).name, 'pi'); assert.equal(S.activeScenario(list, snap(b)).name, 'mrac'); assert.equal(S.activeScenario(list, snap(both(false, false))), null);
  assert.deepEqual(S.rowsOf(list, a).map((r) => [r.name, r.keys.length, r.off]), [['PI', 2, true], ['MRAC', 1, true]]);
  assert.deepEqual(S.fold(S.releaseKey(list, S.rowsOf(list, a)[0].keys), a), [{ name: 'pi', label: 'PI', values: {}, disabled: ['MRAC'] }, { name: 'mrac', label: 'MRAC', values: {} }]);
});

test('a component by itself, part of a group, an array, and a name that is not there', () => {
  const p = S.partsOf(drawing(comp('A', { group: 'g' }), comp('B', { group: 'g' }), comp('R3'), comp('L_1'), comp('L_2')), () => true, { L_1: 'L(1)', L_2: 'L(2)' });
  const back = (disabled) => S.fold(S.unfold([{ name: 's', label: 'S', values: {}, disabled }], p), p)[0].disabled;
  assert.deepEqual(back(['g', 'R3']), ['g', 'R3']); assert.deepEqual(back(['A', 'B']), ['g']); assert.deepEqual(back(['A']), ['A']);
  assert.deepEqual(S.unfold([{ name: 's', values: {}, disabled: ['L'] }], p)[0].values, { '@off:L_1': true, '@off:L_2': true });
  assert.deepEqual(back(['gone', 'R3']), ['R3', 'gone'], 'what is not in the drawing now is not lost');
  // a component that enters the group is out with it, without a word in the scenario
  const more = S.partsOf(drawing(comp('A', { group: 'g' }), comp('B', { group: 'g' }), comp('C', { group: 'g' })));
  assert.equal(S.unfold([{ name: 's', values: {}, disabled: ['g'] }], more)[0].values['@off:C'], true);
});

test('a new component that is out when a scenario is saved was in the others', () => {
  const p0 = S.partsOf(drawing(comp('A'))), p1 = S.partsOf(drawing(comp('A'), comp('B', { disabled: true }))), snap = (p) => S.snapshot({}, p);
  const r = S.addScenario([{ name: 'a', label: 'A', values: {} }], { label: 'B', current: snap(p1), base: snap(p0) });
  assert.deepEqual(S.fold(r.scenarios, p1).map((s) => s.disabled), [undefined, ['B']]);
});

test('the names follow a new name of the component or of the group, a group undone, and the undo of each', () => {
  const list = [{ name: 's', values: {}, disabled: ['g', 'R3'] }], a = drawing(comp('A', { group: 'g' }), comp('B', { group: 'g' }), comp('R3', { position: { x: 50, y: 0 } }));
  const of = (l, x, y) => S.followNames(l, x, y)?.[0].disabled ?? null;
  const renamed = drawing(comp('A', { group: 'h' }), comp('B', { group: 'h' }), comp('Rc', { position: { x: 50, y: 0 } })), next = S.followNames(list, a, renamed);
  assert.deepEqual(next[0].disabled, ['h', 'Rc']); assert.deepEqual(of(next, renamed, a), ['g', 'R3'], 'undo');
  assert.deepEqual(of(list, a, drawing(comp('A'), comp('B'), a.components[2])), ['A', 'B', 'R3'], 'no group any more');
  assert.equal(of(list, a, drawing(comp('A', { group: 'g' }), comp('B'), a.components[2])), null, 'one left the group');
  assert.equal(of(list, a, drawing(a.components[2])), null, 'deleted: an undo brings them back');
});

const TEXT = `evlm 1
model grupos
  parameters
    n = param(2, structural=true)
  end
  netlist
    G = ground(p=gnd)
    V = vdc(p=x, n=gnd, V=1)
    R1 = resistor(p=x, n=gnd, R=1)   % carga
    R2 = resistor(p=x, n=gnd, R=2)
    for k = 1:n
      C(k) = capacitor(p=x, n=gnd, C=1e-6)
    end
  end
  simulation = transient(tStop=0.001, dt=1e-5)
end
`;
const edit = (doc, fn) => { const m = structuredClone(doc.view.model); fn(m, (id) => m.diagram.components.find((c) => c.id === id)); return applyDiagram(doc, m, doc.view.viewRevision); };
test('.evlm: group= is written, read, changed and taken out; it is not a change of the model that runs', () => {
  const doc = createEvlmDocument(TEXT), before = doc.view.ir;
  edit(doc, (m, c) => { c('R1').group = "carga d'água"; c('R2').group = "carga d'água"; });
  assert.match(doc.text, /R1 = resistor\(p=x, n=gnd, R=1, group='carga d''água'\)   % carga/); assert.equal(doc.view.model.diagram.components.find((c) => c.id === 'R2').group, "carga d'água");
  assert.equal(classifyChange(before, doc.view.ir).kind, 'graphic');
  assert.equal(createEvlmDocument(printEvlmModel(doc.view.model).text).view.model.diagram.components.find((c) => c.id === 'R1').group, "carga d'água");
  edit(doc, (m, c) => { delete c('R1').group; c('R2').group = 'B'; }); assert.match(doc.text, /R1 = resistor\(p=x, n=gnd, R=1\)/); assert.match(doc.text, /group='B'/);
});

test('.evlm: the instances of an array change together, in the line of the for, and one of them alone is refused', () => {
  const doc = createEvlmDocument(TEXT);
  edit(doc, (m, c) => { for (const id of ['C_1', 'C_2']) { c(id).group = 'filtro'; c(id).disabled = true; } });
  assert.match(doc.text, /C\(k\) = capacitor\(p=x, n=gnd, C=1e-6, disabled=true, group='filtro'\)/); assert.deepEqual(['C_1', 'C_2'].map((id) => doc.view.model.diagram.components.find((c) => c.id === id).disabled), [true, true]);
  const was = doc.text; assert.throws(() => edit(doc, (m, c) => { c('C_1').group = 'outro'; }), /array/); assert.equal(doc.text, was);
});

test('.evlm: the names a scenario disables are checked', () => {
  const codes = (more, of = "disabled=['g', 'R2', C]") => createEvlmDocument(TEXT.replace('R=1)', `R=1, ${more})`).replace('  netlist', `  scenarios\n    a = scenario(${of})\n  end\n  netlist`)).view.problems.validation.filter((p) => p.code !== 'W201').map((p) => [p.code, p.params.param]);
  assert.deepEqual(codes("group='g'"), []); assert.deepEqual(codes("group='h'"), [['W212', 'g']]); assert.deepEqual(codes('group=h').map((x) => x[0]).sort(), ['E123', 'W212']);
  assert.deepEqual(codes("group='g'", 'disabled=3').map((x) => x[0]), ['E123']);
});

test('a submodel that has a parameter named group keeps it', () => {
  const v = createEvlmDocument(`evlm 1
model raiz
  netlist
    G = ground(p=gnd)
    V = vdc(p=x, n=gnd, V=1)
    B = bloco(p=x, n=gnd, group=5)
    B2 = bloco(p=x, n=gnd, disabled=true)
  end
  model bloco
    ports
      p = electrical()
      n = electrical()
    end
    parameters
      group = param(3)
    end
    netlist
      R = resistor(p=p, n=n, R=group)
    end
  end
end
`).view;
  const b = v.model.diagram.components.find((c) => c.id === 'B'); assert.equal(b.group, undefined); assert.equal(String(b.params.group), '5');
});

test('.evlm: um grupo não pode ter o nome de um componente (nem de um array)', () => {
  const codes = (more) => createEvlmDocument(TEXT.replace('R=1)', `R=1, ${more})`)).view.problems.validation.filter((p) => p.code !== 'W201').map((p) => [p.code, p.params.name]);
  assert.deepEqual(codes("group='R2'"), [['E123', 'R2']]);
  assert.deepEqual(codes("group='C'"), [['E123', 'C']], 'o nome do array também');
  assert.deepEqual(codes("group='filtro'"), []);
});

test('o editor não cria nem renomeia um componente com o nome de um grupo, e não dá a um grupo o nome de um componente', () => {
  const doc = createDocument({ domain: 'fastsim', registry }), stack = createCommandStack(doc);
  const a = stack.addComponent({ type: 'resistor', id: 'R1' }), b = stack.addComponent({ type: 'resistor', id: 'R2', position: { x: 100, y: 0 } });
  assert.throws(() => stack.setGroup([a], 'R2'), /nome de um componente/);
  stack.setGroup([a], 'R3');
  assert.throws(() => stack.renameComponent(b, 'R3'), /nome de um grupo/);
  assert.throws(() => stack.addComponent({ type: 'resistor', id: 'R3', position: { x: 200, y: 0 } }), /nome de um grupo/);
  assert.notEqual(stack.addComponent({ type: 'resistor', position: { x: 300, y: 0 } }), 'R3', 'o id gerado pula o nome do grupo');
});

test('um cenário que muda o n estrutural desliga o grupo inteiro no desenho que ele compila, de 2 para 3 e de 3 para 2', () => {
  const grouped = TEXT.replace('C(k) = capacitor(p=x, n=gnd, C=1e-6)', "C(k) = capacitor(p=x, n=gnd, C=1e-6, group='filtro')");
  const scenarios = [{ name: 'a', label: 'A', values: { n: 2 } }, { name: 'b', label: 'B', values: { n: 3 }, disabled: ['filtro'] }];
  // como o aplicativo: cada cenário é compilado com os seus valores e os nomes são lidos no desenho que resultou
  const offOf = (s) => {
    const { view } = createEvlmDocument(grouped, { values: s.values });
    const mine = S.unfold(scenarios, S.partsOf(view.model.diagram, () => true, view.ids?.[view.root])).find((x) => x.name === s.name);
    const comps = view.model.diagram.components.filter((c) => c.type === 'capacitor').map((c) => c.id);
    return { comps, off: comps.filter((id) => mine.values[S.offKey(id)] === true) };
  };
  assert.deepEqual(offOf(scenarios[1]), { comps: ['C_1', 'C_2', 'C_3'], off: ['C_1', 'C_2', 'C_3'] }, 'os três do grupo, não só os dois do desenho aberto');
  assert.deepEqual(offOf(scenarios[0]), { comps: ['C_1', 'C_2'], off: [] });
  const swapped = [{ name: 'a', label: 'A', values: { n: 3 } }, { name: 'b', label: 'B', values: { n: 2 }, disabled: ['filtro'] }];
  const { view } = createEvlmDocument(grouped, { values: { n: 2 } });
  const mine = S.unfold(swapped, S.partsOf(view.model.diagram, () => true, view.ids?.[view.root])).find((x) => x.name === 'b');
  assert.deepEqual(['C_1', 'C_2'].map((id) => mine.values[S.offKey(id)]), [true, true]);
});
