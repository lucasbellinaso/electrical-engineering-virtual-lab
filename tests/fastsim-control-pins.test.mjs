// C8 visual: the enable and trigger pins of a conditioned submodel on the Canvas: the bottom face, side by side, with their own symbols; the settings are parameters of the port
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry, getSubSpec, listSubPorts} from '../assets/js/fastsim/submodel.js';
import {subControls} from '../assets/js/fastsim/sub-controls.js';
import {fastsimSymbolRenderer} from '../assets/js/editor/domains/fastsim-view.js';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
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

test('o contrato do motor (sub.enable / sub.trigger) e a porta com control dão a mesma resposta; os campos valem primeiro; só a primeira porta de cada controle conta', () => {
  const fromPorts = subControls(sub());
  assert.deepEqual(fromPorts, {enable: {port: 'en', outputs: 'reset'}, trigger: {port: 'tr', edge: 'falling', runAtStart: true}});
  const plain = {diagram: {components: [port('A', 'a', 'in'), port('B', 'b', 'in')]}, enable: {port: 'a', outputs: 'reset'}, trigger: {port: 'b', edge: 'falling', runAtStart: true}};
  assert.deepEqual(subControls(plain), {enable: plain.enable, trigger: plain.trigger});
  assert.equal(listSubPorts(plain).ports.find((p) => p.name === 'a').control, 'enable');
  const twice = {diagram: {components: [port('A', 'a', 'in', {control: 'enable'}), port('B', 'b', 'in', {control: 'enable'})]}};
  assert.equal(subControls(twice).enable.port, 'a');
  assert.equal(listSubPorts(twice).ports.find((p) => p.name === 'b').control, undefined, 'a segunda permanece entrada comum');
  assert.equal(subControls({diagram: {components: [port('A', 'a', 'out', {control: 'enable'})]}}).enable, undefined, 'só uma entrada de sinal pode ser controle');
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
test('EVLM -> Canvas -> EVLM guarda a configuração na porta, e o JSON com o contrato antigo do motor simula igual', async () => {
  const v = evlmView(TEXT, {lang: 'pt-BR'});
  assert.deepEqual(v.problems.engine, []);
  const acc = v.model.submodels.acc;
  assert.equal(acc.enable, undefined, 'a configuração fica na porta, não duplicada no submodelo');
  const en = (acc.diagram ?? acc.netlist).components.find((c) => c.type === 'port' && c.params.name === 'en').params;
  assert.deepEqual({portKind: en.portKind, control: en.control, outputs: en.outputs, states: en.states}, {portKind: 'in', control: 'enable', outputs: 'reset', states: 'hold'});
  const {text} = printEvlmModel(v.model);
  assert.match(text, /en = enable\(outputs=reset, states=hold\)/);
  const a = await runModel(v.model, {}, {loader});
  const legacy = structuredClone(v.model), sa = legacy.submodels.acc;
  sa.enable = {port: 'en', outputs: 'reset', states: 'hold'};
  for (const c of (sa.diagram ?? sa.netlist).components) if (c.type === 'port') for (const k of ['control', 'outputs', 'states', 'edge', 'runAtStart']) delete c.params[k];
  const b = await runModel(legacy, {}, {loader});
  assert.deepEqual(Array.from(a.signals.out), Array.from(b.signals.out));
  assert.ok(a.signals.out[10] > 0 && a.signals.out[40] === 0, 'enable liga até 3 ms e zera a saída depois');
});
