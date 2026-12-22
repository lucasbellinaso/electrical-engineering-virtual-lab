// O símbolo próprio de um submodelo (docs/COMPONENTES-PERSONALIZADOS.md, S1): do `external` ao editor, ao texto e à biblioteca.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { deriveSubSpec } from '../assets/js/fastsim/submodel.js';
import { sizedSubSpec } from '../assets/js/editor/domains/fastsim-display-areas.js';
import { componentFromModel, readComponent, placeComponent } from '../assets/js/fastsim/component-library.js';
import { flattenModel } from '../assets/js/fastsim/model.js';

const EXT = `external\nsymbol = box(width=115, height=80, label='Buck')\nvi = pin(side='left', order=1)\nref = pin(side='left', order=2)\nvo = pin(side='right', order=1)\nL1 = line(points=[10 20; 30 20; 60 5], x=2, y=3)\nC1 = circle(points=[50 40; 60 40], color='#ff0000', strokeWidth=2, fill='#00ff00')\nA1 = arrow(points=[0 0; 0 20], x=90, y=30, rot=90)\nT1 = note(text='$V_o$', size=12, x=70, y=50)\nend\n`;
const model = (ext = EXT) => `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = buck(vi=a, ref=gnd, vo=o)\nR1 = resistor(p=o, n=gnd, R=1)\nend\nmodel buck\nports\nvi = electrical()\nref = electrical()\nvo = electrical()\nend\nnetlist\nR1 = resistor(p=vi, n=vo, R=1)\nR2 = resistor(p=vo, n=ref, R=9)\nend\n${ext}end\nend\n`;
const symbolOf = (m) => m.submodels.buck.external.symbol;

test('tamanho, rótulo e desenhos chegam ao editor; sem cor ou espessura, a do símbolo', () => {
  const v = evlmView(model(), { lang: 'pt-BR' }), s = symbolOf(v.model);
  assert.deepEqual(v.problems.validation, []);
  assert.deepEqual([s.label, s.width, s.height, s.drawings.map((d) => d.id)], ['Buck', 115, 80, ['L1', 'C1', 'A1', 'T1']]);
  const [L1, C1, A1, T1] = s.drawings;
  assert.deepEqual([L1.position, JSON.parse(L1.params.points).length, 'color' in L1.params, 'strokeWidth' in L1.params], [{ x: 2, y: 3 }, 3, false, false]);
  assert.deepEqual([C1.params.color, C1.params.strokeWidth, C1.params.fill, A1.rotation, T1.type, T1.params.text], ['#ff0000', 2, '#00ff00', 90, 'note', '$V_o$']);
});
test('o tamanho fica na grade, cabe as portas e cresce com a instância; sem external nada muda', () => {
  const spec = deriveSubSpec('buck', evlmView(model()).model.submodels.buck);
  assert.deepEqual([spec.W, spec.H, spec.title, spec.drawings.length], [120, 80, 'Buck', 4]);
  for (const p of spec.ports) assert.ok(p.offset.x % 10 === 0 && p.offset.y % 10 === 0, p.id);
  assert.deepEqual(spec.ports.map((p) => [p.id, p.offset.x, p.offset.y]), [['vi', 0, 20], ['ref', 0, 40], ['vo', 120, 20]]);
  const big = sizedSubSpec(spec, { [spec.sizeKeys.cols]: 9 });
  assert.deepEqual([big.W, big.base.W], [180, 120]);
  const small = deriveSubSpec('buck', evlmView(model("external\nsymbol = box(width=20, height=20)\nend\n")).model.submodels.buck);
  assert.ok(small.W === 40 && small.H === 60, `${small.W}x${small.H}`);
  const plain = deriveSubSpec('buck', evlmView(model('')).model.submodels.buck);
  assert.deepEqual([plain.W, plain.H, plain.title, plain.drawings], [80, 60, 'buck', []]);
  assert.equal(deriveSubSpec('buck', evlmView(model(EXT.replace(", label='Buck'", ''))).model.submodels.buck).title, '', 'um símbolo desenhado só tem título se o autor escrever');
});
test('ida e volta: imprimir e ler de novo dá o mesmo símbolo', () => {
  const m = evlmView(model()).model, text = printEvlmModel(m).text;
  assert.match(text, /symbol = box\(width=115, height=80, label='Buck'\)/);
  assert.deepEqual(symbolOf(evlmView(text).model), symbolOf(m));
});
test('mudar o rótulo na página não perde tamanho nem desenhos, e o símbolo não muda a netlist', () => {
  const doc = createEvlmDocument(model(), { lang: 'pt-BR' }), edited = structuredClone(doc.view.model);
  edited.submodels.buck.external.symbol.label = 'Novo';
  applyDiagram(doc, edited, doc.view.viewRevision);
  const s = symbolOf(doc.view.model);
  assert.deepEqual([s.label, s.width, s.drawings.length], ['Novo', 115, 4]);
  const net = (t) => flattenModel(evlmView(t).model).components.map((c) => [c.id, c.type, c.params]);
  assert.deepEqual(net(model()), net(model('')));
});
test('a cópia para a biblioteca e a volta ao circuito levam o símbolo', () => {
  const view = evlmView(model()), text = componentFromModel(view.model, 'buck', { name: 'buck', title: 'Buck', view });
  const read = readComponent(text);
  assert.equal(read.ok, true, JSON.stringify(read.problems));
  const placed = placeComponent({}, read, null);
  assert.deepEqual(placed.submodels[placed.key].external.symbol, symbolOf(view.model));
});
