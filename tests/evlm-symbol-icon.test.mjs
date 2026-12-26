// Ícone da paleta de um submodelo (docs/COMPONENTES-PERSONALIZADOS.md, 4.2; S2c): `icon = box(...)` e desenhos com `view='icon'`, e o tamanho da moldura com glyphs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { createDocument, emptyState } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { createFastSimRegistry, deriveSubSpec, reconcileModel } from '../assets/js/fastsim/submodel.js';
import { externalFromState, glyphRoom, symbolDocument, symbolRefusal } from '../assets/js/evlm/symbol-edit.js';

const EXT = `external\nsymbol = box(width=120, height=80)\nicon = box(width=40, height=40)\nvi = pin(side='left', order=1)\nvo = pin(side='right', order=1)\nL1 = line(points=[10 40; 110 40])\nI1 = line(points=[5 20; 35 20], view='icon')\nI2 = glyph('igbt', x=5, y=5, view='icon')\nend\n`;
const model = (ext = EXT) => `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = conv(vi=a, vo=o)\nR1 = resistor(p=o, n=gnd, R=1)\nend\nmodel conv\nports\nvi = electrical()\nvo = electrical()\nend\nnetlist\nR1 = resistor(p=vi, n=vo, R=1)\nend\n${ext}end\nend\n`;

test('icon e view=icon chegam ao símbolo, o texto escrito de volta é o mesmo, e o Canvas não desenha os desenhos do ícone', () => {
  const v = evlmView(model(), { lang: 'pt-BR' }), s = v.model.submodels.conv.external.symbol;
  assert.deepEqual(v.problems.validation, []);
  assert.deepEqual(s.icon, { width: 40, height: 40 });
  assert.deepEqual(s.drawings.map((d) => [d.id, d.view ?? null]), [['L1', null], ['I1', 'icon'], ['I2', 'icon']]);
  const printed = printEvlmModel(v.model).text;
  for (const l of ['icon = box(width=40, height=40)', "view='icon'", "I2 = glyph('igbt', x=5, y=5, view='icon')"]) assert.ok(printed.includes(l), `${l}\n${printed}`);
  assert.deepEqual(evlmView(printed, { lang: 'pt-BR' }).model.submodels.conv.external, v.model.submodels.conv.external);
  const spec = deriveSubSpec('conv', v.model.submodels.conv);
  assert.deepEqual(spec.drawings.map((d) => d.id), ['L1']);
  assert.deepEqual([spec.icon.W, spec.icon.H, spec.icon.drawings.map((d) => d.id)], [40, 40, ['I1', 'I2']]);
  assert.equal(deriveSubSpec('conv', evlmView(model(EXT.replace(/\nicon = box[^\n]*/, ''))).model.submodels.conv).icon, undefined, 'without the frame, the icon is the symbol made small');
});

test("uma vista que este EEVL não desenha (view='single', por ora) ou uma moldura icon errada: W211, e o resto fica", () => {
  for (const [bad, name] of [["I1 = line(points=[5 20; 35 20], view='single')", 'I1'], ["I1 = line(points=[5 20; 35 20], view='nada')", 'I1']]) {
    const v = evlmView(model(EXT.replace("I1 = line(points=[5 20; 35 20], view='icon')", bad)), { lang: 'pt-BR' });
    assert.match(JSON.stringify(v.problems.validation), new RegExp(`W211[^]*\\b${name}\\b`));
    assert.deepEqual(v.model.submodels.conv.external.symbol.drawings.map((d) => d.id), ['L1', 'I2']);
  }
  // um glyph também: vista desconhecida, reservada ou vazia
  for (const view of ['single', 'nada', '']) {
    const g = evlmView(model(EXT.replace("I2 = glyph('igbt', x=5, y=5, view='icon')", `I2 = glyph('igbt', x=5, y=5, view='${view}')`)), { lang: 'pt-BR' });
    assert.match(JSON.stringify(g.problems.validation), /W211[^]*\bI2\b/, `view='${view}'`);
    assert.deepEqual(g.model.submodels.conv.external.symbol.drawings.map((d) => d.id), ['L1', 'I1'], `view='${view}'`);
  }
  const v = evlmView(model(EXT.replace('icon = box(width=40, height=40)', 'icon = box(width=5, height=40)')), { lang: 'pt-BR' });
  assert.match(JSON.stringify(v.problems.validation), /icon\.width/);
  assert.equal(v.model.submodels.conv.external.symbol.icon, undefined);
});

test('o canto de um glyph é conferido na moldura da sua vista: a do ícone para view=icon, a do símbolo para os outros', () => {
  const ext = (sym, icon, glyph) => EXT.replace('symbol = box(width=120, height=80)', `symbol = box(width=${sym}, height=${sym})`).replace('icon = box(width=40, height=40)', `icon = box(width=${icon}, height=${icon})`).replace("I2 = glyph('igbt', x=5, y=5, view='icon')", glyph).replace('L1 = line(points=[10 40; 110 40])', 'L1 = line(points=[1 1; 2 2])');
  const ids = (t) => evlmView(model(t), { lang: 'pt-BR' }).model.submodels.conv.external.symbol.drawings.map((d) => d.id);
  assert.ok(ids(ext(40, 100, "I2 = glyph('igbt', x=60, y=60, view='icon')")).includes('I2'), 'inside the icon (100), outside the symbol (40): kept');
  assert.ok(!ids(ext(100, 40, "I2 = glyph('igbt', x=60, y=60, view='icon')")).includes('I2'), 'outside the icon (40), inside the symbol (100): W211');
  assert.ok(ids(ext(100, 40, "I2 = glyph('igbt', x=60, y=60)")).includes('I2'), 'a glyph of the symbol: the symbol frame');
  assert.ok(!ids(ext(40, 100, "I2 = glyph('igbt', x=60, y=60)")).includes('I2'), 'and outside it: W211');
});

test('no Canvas do símbolo os desenhos do ícone e a moldura dele ficam como estavam, e contam no limite', () => {
  const doc = createEvlmDocument(model(), { lang: 'pt-BR' }), edited = structuredClone(doc.view.model), s = edited.submodels.conv;
  const canvas = createDocument({ domain: 'fastsim', registry: createFastSimRegistry() }), stack = createCommandStack(canvas);
  stack.applyState(symbolDocument(s.external, emptyState('fastsim')), 'open');
  assert.deepEqual(canvas.state.components.map((c) => c.id), ['L1']);
  assert.equal(canvas.state.meta.symbol.kept, 2);
  assert.equal(symbolRefusal(canvas.state, canvas.state), null);
  const moved = structuredClone(canvas.state); moved.components[0].position = { x: 10, y: 50 };
  stack.applyState(moved, 'move');
  s.external = externalFromState(canvas.state, s.external, ['vi', 'vo']);
  assert.deepEqual(s.external.symbol.icon, { width: 40, height: 40 });
  assert.deepEqual(s.external.symbol.drawings.map((d) => [d.id, d.view ?? null]), [['I1', 'icon'], ['I2', 'icon'], ['L1', null]]);
  reconcileModel(edited); applyDiagram(doc, edited, doc.view.viewRevision);
  assert.match(doc.text, /icon = box\(width=40, height=40\)/);
  assert.match(doc.text, /I1 = line\([^\n]*view='icon'/);
});

test('glyphRoom: largura ou altura digitadas, ou apagadas, nunca deixam o canto de um glyph de fora', () => {
  const drawings = [{ id: 'S', type: 'glyph', glyph: 'igbt', position: { x: 100, y: 30 } }, { id: 'I', type: 'glyph', glyph: 'diode', position: { x: 300, y: 300 }, view: 'icon' }];
  assert.deepEqual(glyphRoom({ width: 60 }, drawings), { width: 100 });
  assert.deepEqual(glyphRoom({ width: 140 }, drawings), { width: 140 });
  assert.deepEqual(glyphRoom({ width: undefined }, drawings), { width: 100 }, 'erased: the room the glyph needs stays');
  assert.deepEqual(glyphRoom({ height: 20 }, drawings), { height: 40 }, 'y=30, rounded up to 40');
  assert.deepEqual(glyphRoom({ label: 'x' }, drawings), { label: 'x' });
  assert.deepEqual(glyphRoom({ width: 20 }, []), { width: 20 }, 'without glyphs, as typed');
  assert.deepEqual(glyphRoom({ width: undefined }, []), { width: undefined }, 'without glyphs, automatic');
});
