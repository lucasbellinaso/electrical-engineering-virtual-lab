// rms_mean: escolha das saídas (`outputs` = both | rms | mean), rótulos no símbolo, conversão preservando o fio, arquivos antigos, texto do modelo e motor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRegistry, createDocument } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { fastsimDomain, getSpec } from '../assets/js/editor/domains/fastsim.js';
import { fastsimSymbolRenderer } from '../assets/js/editor/domains/fastsim-view.js';
import { rmsMeanOutputs, rmsMeanChoice, rmsMeanPortCarry } from '../assets/js/fastsim/measure-pins.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsrmso-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const pins = (p) => getSpec('rms_mean', p).ports.map((q) => q.id);
const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));

test('portas por escolha: padrão (e arquivos antigos, sem `outputs`) = u, rms, mean; só rms; só mean', () => {
  assert.deepEqual(pins({}), ['u', 'rms', 'mean']);
  assert.deepEqual(pins({ outputs: 'both' }), ['u', 'rms', 'mean']);
  assert.deepEqual(pins({ outputs: 'rms' }), ['u', 'rms']);
  assert.deepEqual(pins({ outputs: 'mean' }), ['u', 'mean']);
  assert.deepEqual(pins({ outputs: 'lixo' }), ['u', 'rms', 'mean']);
  assert.equal(rmsMeanChoice({ outputs: 'RMS' }), 'rms');
  assert.deepEqual(getSpec('rms_mean', {}).ports.map((q) => [q.id, q.offset.x, q.offset.y]), [['u', 0, 20], ['rms', 90, 20], ['mean', 90, 40]]);   // geometria antiga (exemplos desenhados à mão)
  assert.equal(getSpec('rms_mean', { outputs: 'mean' }).H, 40);
});

test('trocar a escolha: o fio do único pino passa para o pino que ocupa o lugar (rms <-> mean); ao passar a ambas nada se perde; ao tirar um, só o fio dele some', () => {
  assert.deepEqual(rmsMeanPortCarry({ outputs: 'rms' }, { outputs: 'mean' }), { rms: 'mean' });
  assert.deepEqual(rmsMeanPortCarry({ outputs: 'both' }, { outputs: 'mean' }), {});
  const registry = createRegistry([fastsimDomain]), st = createCommandStack(createDocument({ domain: 'fastsim', registry }));
  const m = st.addComponent({ type: 'rms_mean', position: { x: 0, y: 0 }, params: { outputs: 'rms' } });
  const g = st.addComponent({ type: 'gain', position: { x: 200, y: 0 } });
  const ends = () => st.doc.state.wires.map((w) => [w.from, w.to].filter((e) => e.componentId === m).map((e) => e.portId)).flat();
  st.addWire({ from: { componentId: m, portId: 'rms' }, to: { componentId: g, portId: 'u' }, vertices: [] });
  st.setParam(m, 'outputs', 'mean');
  assert.deepEqual(ends(), ['mean'], 'o fio seguiu para a média');
  assert.equal(st.doc.state.wires.length, 1);
  st.setParam(m, 'outputs', 'both');
  assert.deepEqual(ends(), ['mean']);
  st.setParam(m, 'outputs', 'rms');
  assert.deepEqual(ends(), [], 'com ambas, trocar para rms remove o fio da média');
});

test('símbolo: cada saída é rotulada ao lado do pino (RMS e média), a entrada u também, em todas as escolhas', () => {
  const registry = createRegistry([fastsimDomain]);
  const fake = { createElementNS: (ns, tag) => ({ tag, attrs: {}, children: [], style: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }, get textContent() { return this.text; } }) };
  for (const outputs of ['both', 'rms', 'mean']) {
    const d = registry.getType('rms_mean'), params = { ...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), outputs };
    const out = fastsimSymbolRenderer({ id: 'P', type: 'rms_mean', domainId: d.domainId, position: { x: 0, y: 0 }, rotation: 0, mirror: false, params }, { document: fake });
    const texts = []; const walk = (n) => { if (n.text) texts.push(n.text); (n.children ?? []).forEach(walk); }; walk(out.node);
    const flat = texts.join('|');
    assert.ok(/RMS|rms/.test(flat) === (outputs !== 'mean'), `${outputs}: rótulo RMS (${flat})`);
    assert.ok(/avg|x̄|bar/.test(flat) === (outputs !== 'rms'), `${outputs}: rótulo da média (${flat})`);
  }
});

test('tradução: parâmetro, opções e dicas dos blocos de medição nos 3 idiomas', () => {
  for (const lang of ['pt-BR', 'en', 'es']) for (const k of ['param.rms_mean.outputs', 'opt.rms_mean.both', 'opt.rms_mean.rms', 'opt.rms_mean.mean',
    'tip.voltmeter', 'tip.ammeter', 'tip.abc2dq', 'tip.speed_meter', 'tip.torque_meter', 'tip.temp_sensor', 'tip.heat_meter']) assert.ok(loc[lang][k], `${lang}: ${k}`);
});

const model = (extra, ports) => ({
  format: 'eevl-fastsim-model', version: 1, name: 't',
  netlist: { components: [C('S', 'sine', { y: 'u' }, { amp: 10, f: 60, phase: 0, offset: 2 }), C('M', 'rms_mean', ports, { method: 'window', ...extra }),
    ...Object.entries(ports).filter(([k]) => k !== 'u').map(([k, net]) => C('P' + k, 'probe', { u: net }, { name: k }))] },
  simulation: { tStop: 0.45, dt: 1e-5, decimation: 1 },
});

test('motor: só mean, só rms e ambas dão os mesmos valores; sem `outputs` (arquivo antigo) são as duas saídas', async () => {
  const both = await runModel(model({}, { u: 'u', rms: 'r', mean: 'm' }), {}, { loader });
  const onlyMean = await runModel(model({ outputs: 'mean' }, { u: 'u', mean: 'm' }), {}, { loader });
  const onlyRms = await runModel(model({ outputs: 'rms' }, { u: 'u', rms: 'r' }), {}, { loader });
  const last = (r, k) => r.signals[k][r.signals[k].length - 1];
  assert.ok(Math.abs(last(both, 'mean') - 2) < 1e-6);
  assert.ok(Math.abs(last(both, 'rms') - Math.sqrt(2 * 2 + 50)) < 1e-4);
  assert.equal(last(onlyMean, 'mean'), last(both, 'mean'));
  assert.equal(last(onlyRms, 'rms'), last(both, 'rms'));
  assert.deepEqual(rmsMeanOutputs({}), ['rms', 'mean']);
});

test('texto do modelo: `outputs` decide as portas; ida e volta e o formato antigo (uma só saída ligada, sem outputs) continuam válidos', async () => {
  const text = `model t
netlist
  S = sine(y=u, amp=10, f=60)
  RMa = rms_mean(u=u, rms=r)
  RMb = rms_mean(u=u, mean=m)
  RMc = rms_mean(u=u, outputs=mean, mean=m2)
end
simulation tStop=0.45, dt=1e-5, decimation=1
end`;
  const r = parseModelText(text, { lang: 'en' });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const byId = Object.fromEntries(r.model.netlist.components.map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(byId.RMa.ports).sort(), ['rms', 'u']);
  assert.deepEqual(Object.keys(byId.RMc.ports).sort(), ['mean', 'u']);
  assert.equal(byId.RMc.params.outputs, 'mean');
  const printed = printModelText(r.model);
  assert.match(printed, /RMc = rms_mean\(.*outputs='mean'/);
  const again = parseModelText(printed, { lang: 'en' });
  assert.ok(again.ok, JSON.stringify(again.errors));
  assert.deepEqual(again.model.netlist.components.find((c) => c.id === 'RMc').ports, byId.RMc.ports);
  const res = await runModel(r.model, {}, { loader });
  assert.ok(res.t.length > 10);
});

test('exemplo dos geradores síncronos: continua carregando com rms_mean de uma só saída ligada (escolha = ambas, geometria antiga)', async () => {
  const text = readFileSync(new URL('../experiments/fast-sim/examples/synchronous-generators.evlm', import.meta.url), 'utf8');
  const { parseEvlmModel } = await import('../assets/js/evlm/fastsim-view.js');
  const r = parseEvlmModel(text, { lang: 'en' });
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.ok(r.model.netlist.components.some((c) => c.type === 'rms_mean'));
});
