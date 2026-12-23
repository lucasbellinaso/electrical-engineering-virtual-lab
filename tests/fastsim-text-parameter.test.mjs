// Root parameters that are not numbers (a text with choices, true / false, an inherited period): the page's checks and the writing of a choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkModel, isNumericParam, newModel, parseParam, parseValue, runParams } from '../experiments/fast-sim/model-core.js';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';

const withParam = (value) => ({ ...newModel(), parameters: { p: { value } } });

test('a parameter cell reads a text in quotes, true / false, a period word, a number and a matrix', () => {
  for (const [text, value] of [["'srf'", "'srf'"], [" 'it''s' ", "'it''s'"], ['true', true], ['false', false], ['inherit', 'inherit'], ['continuous', 'continuous'], ['1e-3', 1e-3], ['[1 2; 3 4]', [[1, 2], [3, 4]]]]) {
    assert.deepEqual(parseParam(text), value); assert.ok(checkModel(withParam(value)).ok, text);
  }
  for (const bad of ['', 'srf', "'srf", "'a'b'", "'a'; x = 1; 'b'", "'a\nb'", '1 + 2', '[1 2; 3]']) { assert.throws(() => parseParam(bad), RangeError, bad); assert.ok(!checkModel(withParam(bad)).ok, bad); }
  assert.throws(() => parseValue("'srf'"), RangeError, 'a constant stays a number or a matrix');
});

test('only a single number can be swept', () => {
  assert.deepEqual([3, '2', "'srf'", true, [[1, 2]], 'inherit', undefined].map((value) => isNumericParam({ value })), [true, true, false, false, false, false, false]);
});

test('the PLL example of the language opens, with its values sent to the run', () => {
  const c = compileEvlm(readFileSync(new URL('../docs/evlm/examples/pll_lab.evlm', import.meta.url), 'utf8'), { engine: FASTSIM_ENGINE });
  const r = checkModel(c.model);
  assert.ok(r.ok, r.message);
  const p = runParams(r.model);
  assert.deepEqual([p.method, p.showLock, p.Ts, p.f1], ["'srf'", true, 'inherit', 60]);
});

const MODEL = `evlm 1\nmodel t\nparameters\nm = param('a', choices=['a', 'b'])\nn = param('x', choices=['x', 'y'])\nend\nnetlist\nG = ground(p=gnd)\nV = vdc(p=x, n=gnd, V=1)\nend\nvariants m\ncase 'a'\nnetlist\nR = resistor(p=x, n=gnd, R=1)\nend\ncase 'b'\nnetlist\nR = resistor(p=x, n=gnd, R=1)\nR2 = resistor(p=x, n=gnd, R=2)\nend\nend\nend\n`;
test('choosing a case in the table writes only that value and draws the diagram again; another text does not', () => {
  const choose = (name, value) => {
    const doc = createEvlmDocument(MODEL), edited = structuredClone(doc.view.model);
    edited.parameters[name].value = value;
    return { doc, r: applyDiagram(doc, edited, doc.view.revision ?? doc.viewRevision) };
  };
  const a = choose('m', "'b'");
  assert.equal(a.r.redraw, true);
  assert.equal(a.doc.text, MODEL.replace("m = param('a'", "m = param('b'"));
  assert.ok(a.doc.view.model.diagram.components.some((c) => c.id === 'R2'));
  const b = choose('n', "'y'");
  assert.equal(b.r.redraw, false);
  assert.equal(b.doc.text, MODEL.replace("n = param('x'", "n = param('y'"));
});
