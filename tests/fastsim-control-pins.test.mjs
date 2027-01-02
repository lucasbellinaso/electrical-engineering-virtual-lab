// C8 visual: the enable and trigger pins of a conditioned submodel on the Canvas: the bottom face, side by side, with their own symbols; the settings are parameters of the port
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry, getSubSpec, listSubPorts, reconcileModel} from '../assets/js/fastsim/submodel.js';
import {subControls, controlConflicts, legacyControlFields} from '../assets/js/fastsim/sub-controls.js';
import {fastsimSymbolRenderer} from '../assets/js/editor/domains/fastsim-view.js';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {flattenModel} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-ctl-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const port = (id, name, portKind, extra = {}) => ({id, type: 'port', params: {name, portKind, ...extra}, ports: {}});
const sub = (extra = {}, external) => ({name: 'Acc', diagram: {components: [port('PI', 'u', 'in'), port('PT', 'tr', 'in', {control: 'trigger', edge: 'falling', runAtStart: true}), port('PE', 'en', 'in', {control: 'enable', outputs: 'reset'}), port('PO', 'y', 'out')]}, ...(external ? {external} : {}), ...extra});
const spec = (s, key = 'acc') => { createFastSimRegistry({[key]: s}); return getSubSpec(`sub.${key}`); };

test('os pinos Enable e Trigger ficam na face inferior, lado a lado (Enable primeiro); dados à esquerda e saídas à direita', () => {
  const s = spec(sub());
  const at = (id) => s.ports.find((p) => p.id === id);
  assert.deepEqual([at('u').side, at('y').side, at('en').side, at('tr').side], ['l', 'r', 'b', 'b']);
  assert.equal(at('en').control, 'enable'); assert.equal(at('tr').control, 'trigger'); assert.equal(at('u').control, undefined);
  assert.ok(at('en').offset.x < at('tr').offset.x && at('en').offset.y === s.H && at('tr').offset.y === s.H, 'lado a lado, na borda de baixo');
  assert.deepEqual(s.issues, []);
});

test('um só controle presente: o outro some sem deixar lugar; sem controle o símbolo é o de antes', () => {
  const onlyEn = spec({name: 'A', diagram: {components: [port('PI', 'u', 'in'), port('PE', 'en', 'in', {control: 'enable'}), port('PO', 'y', 'out')]}}, 'a');
  assert.deepEqual(onlyEn.ports.map((p) => [p.id, p.side]), [['u', 'l'], ['en', 'b'], ['y', 'r']]);
  const none = spec({name: 'B', diagram: {components: [port('PI', 'u', 'in'), port('PO', 'y', 'out')]}}, 'b');
  assert.ok(none.ports.every((p) => p.control === undefined && p.side !== 'b'));
});

test('o lugar escrito em external.ports ainda vale para o pino de controle', () => {
  const s = spec(sub({}, {ports: [{id: 'en', side: 't', order: 0}]}));
  assert.equal(s.ports.find((p) => p.id === 'en').side, 't');
  assert.equal(s.ports.find((p) => p.id === 'tr').side, 'b');
});

test('a porta é a única fonte do controle: só a primeira porta de cada um conta e só uma entrada de sinal pode ser controle', () => {
  assert.deepEqual(subControls(sub()), {enable: {port: 'en', outputs: 'reset'}, trigger: {port: 'tr', edge: 'falling', runAtStart: true}});
  assert.equal(subControls({diagram: {components: [port('A', 'a', 'out', {control: 'enable'})]}}).enable, undefined);
  assert.deepEqual(subControls({name: 'F', enable: {port: 'a'}, diagram: {components: [port('A', 'a', 'in')]}}), {}, 'os campos antigos não são lidos');
  assert.deepEqual(legacyControlFields({enable: {port: 'a'}, trigger: {port: 'b'}}), ['enable', 'trigger']);
});

test('dois controles do mesmo tipo são recusados: problema do submodelo e erro do motor; o campo antigo é recusado com o nome', () => {
  const twice = {name: 'T', diagram: {components: [port('A', 'a', 'in', {control: 'enable'}), port('B', 'b', 'in', {control: 'enable'}), port('O', 'y', 'out')]}};
  assert.deepEqual(controlConflicts(twice), [{control: 'enable', ports: ['a', 'b']}]);
  assert.match(listSubPorts(twice).issues.join('|'), /mais de uma porta Enable: a, b/);
  assert.ok(spec(twice, 'twice').issues.some((s) => /Enable/.test(s)));
  const model = evlmView(TEXT.replace('S = acc(u=u1, en=e1, y=out)', 'S = acc()').replace("P1 = probe(u=out, name='out')", '')).model, acc = model.submodels.acc;   // the same model, with a second Enable pin
  const comps = (acc.diagram ?? acc.netlist).components;
  comps.find((c) => c.type === 'port' && c.params.name === 'u').params.control = 'enable';
  assert.throws(() => flattenModel(model), /mais de uma porta Enable/);
  comps.find((c) => c.type === 'port' && c.params.name === 'u').params.control = '';
  acc.enable = {port: 'en', outputs: 'reset'};
  assert.throws(() => flattenModel(model), /enable não é mais campo do submodelo: use a porta de entrada com control = enable/);
});

test('alterar hold/reset, trocar Enable por Trigger ou remover o controle na porta vale de verdade (não há outra cópia)', () => {
  const s = {name: 'L', diagram: {components: [port('PI', 'u', 'in'), port('PE', 'en', 'in', {control: 'enable', outputs: 'reset', states: 'hold'}), port('PO', 'y', 'out')]}};
  const en = s.diagram.components[1].params;
  assert.deepEqual(subControls(s), {enable: {port: 'en', outputs: 'reset', states: 'hold'}});
  en.outputs = 'hold';
  assert.equal(subControls(s).enable.outputs, 'hold');
  en.control = 'trigger'; en.edge = 'both';
  assert.deepEqual(subControls(s), {trigger: {port: 'en', edge: 'both'}});
  en.control = '';
  assert.deepEqual(subControls(s), {});
  assert.equal(spec(s, 'l').ports.find((p) => p.id === 'en').side, 'l', 'volta a ser uma entrada de dados, à esquerda');
});

test('converter uma entrada comum em controle leva o pino para a face inferior, mesmo com external.ports de outros pinos; o lado escrito para ele é respeitado', () => {
  const mk = (control, external) => ({name: 'C', diagram: {components: [port('PI', 'u', 'in'), port('PE', 'en', 'in', control ? {control} : {}), port('PO', 'y', 'out')]}, external});
  const others = {ports: [{id: 'u', side: 'l', order: 0}, {id: 'y', side: 'r', order: 0}]};
  assert.equal(spec(mk('', others), 'c1').ports.find((p) => p.id === 'en').side, 'l');
  assert.equal(spec(mk('enable', others), 'c2').ports.find((p) => p.id === 'en').side, 'b');
  assert.equal(spec(mk('enable', {ports: [...others.ports, {id: 'en', side: 't', order: 0}]}), 'c3').ports.find((p) => p.id === 'en').side, 't');
});

test('o símbolo desenha o quadrado do Enable e o triângulo do Trigger com os rótulos EN e TRIG', () => {
  const s = spec(sub());
  const fake = {createElementNS: (ns, tag) => ({tag, attrs: {}, children: [], style: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }, get textContent() { return this.text; }})};
  const out = fastsimSymbolRenderer({id: 'X1', type: s.type, position: {x: 0, y: 0}, rotation: 0, mirror: false, params: {}}, {document: fake});
  const all = []; const walk = (n) => { all.push(n); for (const c of n.children ?? []) walk(c); };
  walk(out.node);
  const pins = Object.fromEntries(all.filter((n) => n.attrs?.['data-pin']).map((n) => [n.attrs['data-pin'], n]));
  assert.equal(pins.en.tag, 'rect'); assert.equal(pins.en.attrs['data-control'], 'enable');
  assert.equal(pins.tr.tag, 'path'); assert.equal(pins.tr.attrs['data-control'], 'trigger');
  assert.equal(pins.u.tag, 'circle'); assert.equal(pins.y.tag, 'circle');
  const words = JSON.stringify(all.map((n) => n.text ?? n.attrs?.text ?? '').filter(Boolean)) + JSON.stringify(all.map((n) => n.children?.map((c) => c.text)).flat().filter(Boolean));
  assert.match(words, /EN/); assert.match(words, /TRIG/);
});

const TEXT = `evlm 1
model m
  simulation = transient(tStop=0.009, dt=1e-4, decimation=1)
  netlist
    K1 = constant(y=u1, value=1000)
    E1 = step(y=e1, t0=0.003, before=1, after=0)
    S = acc(u=u1, en=e1, y=out)
    P1 = probe(u=out, name='out')
  end
  model acc
    ports
      u = input()
      en = enable(outputs=reset, states=hold)
      y = output()
    end
    netlist
      I1 = integrator(u=u, y=y)
    end
  end
end
`;
test('EVLM -> Canvas -> EVLM guarda a configuração na porta, grava de volta igual e simula', async () => {
  const v = evlmView(TEXT, {lang: 'pt-BR'});
  assert.deepEqual(v.problems.engine, []);
  const acc = v.model.submodels.acc;
  assert.equal(acc.enable, undefined, 'a configuração fica na porta');
  const en = (acc.diagram ?? acc.netlist).components.find((c) => c.type === 'port' && c.params.name === 'en').params;
  assert.deepEqual({portKind: en.portKind, control: en.control, outputs: en.outputs, states: en.states}, {portKind: 'in', control: 'enable', outputs: 'reset', states: 'hold'});
  const {text} = printEvlmModel(v.model);
  assert.match(text, /en = enable\(outputs=reset, states=hold\)/);
  const a = await runModel(v.model, {}, {loader});
  const again = await runModel(evlmView(text).model, {}, {loader});
  assert.deepEqual(Array.from(again.signals.out), Array.from(a.signals.out));
  assert.ok(a.signals.out[10] > 0 && a.signals.out[40] === 0, 'enable liga até 3 ms e zera a saída depois');
});

test('exportar para EVLM não apaga nem troca um controle inválido: para com o motivo (campo antigo; dois Enable), também depois de reconciliar', () => {
  const fresh = () => evlmView(TEXT).model;
  const ok = printEvlmModel(reconcileModel(fresh())).text;
  assert.match(ok, /en = enable\(outputs=reset, states=hold\)/);
  const portsOf = (m) => (m.submodels.acc.diagram ?? m.submodels.acc.netlist).components.filter((c) => c.type === 'port');
  const a = fresh();   // the setting moved to the old field of the submodel, the port no longer says Enable
  for (const c of portsOf(a)) if (c.params.name === 'en') { delete c.params.control; delete c.params.outputs; delete c.params.states; }
  a.submodels.acc.enable = {port: 'en', outputs: 'reset'};
  assert.throws(() => printEvlmModel(reconcileModel(a)), /enable não é mais campo do submodelo/);
  const b = fresh();   // two Enable ports
  portsOf(b).find((c) => c.params.name === 'u').params.control = 'enable';
  assert.throws(() => printEvlmModel(reconcileModel(b)), /mais de uma porta Enable: u, en|mais de uma porta Enable: en, u/);
});
