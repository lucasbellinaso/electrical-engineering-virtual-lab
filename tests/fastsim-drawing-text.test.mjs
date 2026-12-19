// Text syntax of the `drawings` section of the text model (assets/js/fastsim/drawing-text.js): every kind of drawing and the notes are written
// as `ID = kind(param=value, ...) at (x, y)` and read back to the same editor components; errors carry the line and the column.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, fromJSON } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { DRAWING_KINDS } from '../assets/js/editor/drawing.js';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';
import { parseModelText, printModelText, mergeTextIntoModel } from '../assets/js/fastsim/text-model.js';
import { parseDrawingLine, printDrawingLine } from '../assets/js/fastsim/drawing-text.js';

const PNG = 'data:image/png;base64,AAAA';
function sketch() {
  const reg = createFastsimRegistry(), doc = createDocument({ registry: reg, domain: 'fastsim' }), stack = createCommandStack(doc);
  for (const kind of DRAWING_KINDS) stack.addComponent({ type: 'drawing', position: { x: 10 * kind.length, y: -8 }, params: { kind, ...(kind === 'image' ? { src: PNG, width: 300, height: 150 } : {}) } });
  const pen = doc.state.components.find((c) => c.params.kind === 'pen').id;
  stack.setParam(pen, 'points', '[{"x":0,"y":0},{"x":3.5,"y":-2},{"x":0.001,"y":40}]');
  stack.setParam(pen, 'strokeStyle', 'dashed'); stack.setParam(pen, 'opacity', 0.25); stack.setParam(pen, 'groupId', 'g-1');
  const box = doc.state.components.find((c) => c.params.kind === 'box').id;
  stack.setParam(box, 'fill', '#aabbcc'); stack.setParam(box, 'behind', true);
  stack.addComponent({ type: 'note', position: { x: 140, y: 200 }, params: { text: "Quote: \"50%\" and it's  two spaces\n$\\frac{1}{2}$ % not a comment\n\nlast" } });
  const note = doc.state.components.find((c) => c.type === 'note').id;
  stack.setParam(note, 'fontFamily', 'Georgia'); stack.setParam(note, 'bold', true); stack.setParam(note, 'size', 20);
  stack.rotate([box], 90);
  return { format: 'eevl-fastsim-model', version: 1, name: 'sketch', diagram: doc.toJSON() };
}
const comps = (diagram) => Object.fromEntries(fromJSON(diagram, createFastsimRegistry()).state.components.map((c) => [c.id, c]));

test('drawings are written as text lines, not JSON, and read back to the same components', () => {
  const m = sketch(), text = printModelText(m);
  const section = text.slice(text.indexOf('  drawings'), text.indexOf('  end', text.indexOf('  drawings')));
  assert.ok(!/^ *\{/m.test(section), section);
  assert.match(section, /^ {4}DRW\d+ = pen\(.*points=\[0 0; 3\.5 -2; 0\.001 40\]/m);
  assert.match(section, /^ {4}TXT1 = note\(text=\['Quote: "50%" and it''s {2}two spaces'; '\$\\frac\{1\}\{2\}\$ % not a comment'; ''; 'last'\]/m);
  const parsed = parseModelText(text);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  const back = mergeTextIntoModel(null, parsed).model;
  assert.deepEqual(comps(back.diagram), comps(m.diagram));
  assert.equal(printModelText(back), text, 'stable');
});

test('a drawing line with rotation, mirror and a trailing comment', () => {
  const r = parseDrawingLine("A1 = arrow(arrowStart='dot', color='#112233') at (-5, 2.5) rot 90 mirror   % seta");
  assert.ok(!r.error, JSON.stringify(r.error));
  assert.equal(r.component.type, 'drawing'); assert.equal(r.component.params.kind, 'arrow');
  assert.deepEqual([r.component.position, r.component.rotation, r.component.mirror], [{ x: -5, y: 2.5 }, 90, true]);
  assert.equal(r.component.params.arrowStart, 'dot'); assert.equal(r.component.params.arrowEnd, 'open');
  assert.equal(printDrawingLine(r.component), "A1 = arrow(color='#112233', arrowStart='dot') at (-5, 2.5) rot 90 mirror");
});

test('errors point to the line and column; unknown parameters are named', () => {
  const src = (line) => `model m\n  drawings\n    ${line}\n  end\nend\n`;
  const kind = parseModelText(src('D1 = triangle() at (0, 0)'));
  assert.equal(kind.errors[0].code, 'drawingSyntax'); assert.deepEqual([kind.errors[0].line, kind.errors[0].col], [3, 10]);
  const param = parseModelText(src("D1 = box(colour='#000000') at (0, 0)"));
  assert.equal(param.errors[0].code, 'drawingParam'); assert.deepEqual([param.errors[0].line, param.errors[0].col], [3, 14]);
  assert.match(param.errors[0].message, /colour/);
  assert.equal(parseModelText(src("D1 = box(width='wide') at (0, 0)")).errors[0].code, 'drawingParam');
  assert.equal(parseModelText(src('D1 = box(behind=1) at (0, 0)')).errors[0].code, 'drawingParam');
  assert.equal(parseModelText(src('D1 = box()')).errors[0].code, 'drawingSyntax');
  assert.equal(parseModelText(src("D1 = box(color='blue') at (0, 0)")).errors[0].code, 'drawingSyntax', 'values are validated by the editor');
  assert.equal(parseModelText(src('{"type":"resistor"}')).errors[0].code, 'drawingSyntax');
});

test('a JSON drawing line written by earlier versions is still read', () => {
  const m = sketch(), legacy = `model sketch\n  drawings\n${m.diagram.components.map((c) => '    ' + JSON.stringify(c)).join('\n')}\n  end\nend\n`;
  const parsed = parseModelText(legacy);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.deepEqual(comps(mergeTextIntoModel(null, parsed).model.diagram), comps(m.diagram));
});
