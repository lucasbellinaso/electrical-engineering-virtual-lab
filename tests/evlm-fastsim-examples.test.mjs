// The Fast Sim examples and .evlm 1.0 (docs/evlm/PLANO.md, PR 6b.4): every example opens in the editor's view, saves back byte for byte,
// and a model with no text yet (a .json example) becomes a new .evlm document that opens with the same drawing (positions, rotations, wires
// and junctions), connectivity, parameters, simulation settings and scripts. Printing is stable, and the .evlm examples are stored in the
// form the printer writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { diagramSteps } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { sameTopology } from '../assets/js/fastsim/text-model.js';
import { toNetlist } from '../assets/js/fastsim/model.js';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';

const DIR = new URL('../experiments/fast-sim/examples/', import.meta.url);
const files = readdirSync(DIR).filter((f) => /\.(json|evlm)$/.test(f)).sort();
const raw = (f) => readFileSync(new URL(f, DIR), 'utf8');

/** The model as the editor holds it: a .json example as is, an .evlm example drawn from its view. */
function editorModel(f) {
  if (f.endsWith('.json')) { const d = JSON.parse(raw(f)); return d.model ?? d; }
  const v = evlmView(raw(f));
  assert.ok(v.ok, `${f}: ${JSON.stringify([...v.problems.syntax, ...v.problems.validation].slice(0, 3))}`);
  return v.model;
}
/** Text -> model drawn by the editor, from the stored drawing (nothing re-routed). */
function reopen(text, label) {
  const v = evlmView(text);
  assert.ok(v.ok, `${label}: ${JSON.stringify([...v.problems.syntax, ...v.problems.validation].slice(0, 3))}`);
  return v.model;
}
/** The drawing of a level; a port component is named by its port (the text names it PORT_<name>, the editor may have another id). */
const drawing = (d) => {
  const key = new Map(d.components.map((c) => [c.id, c.type === 'port' ? `PORT_${c.params.name}` : c.id]));
  const end = (e) => (e?.componentId ? { ...e, componentId: key.get(e.componentId) } : e);
  return {
    components: d.components.map((c) => `${key.get(c.id)}:${c.type}@${c.position?.x},${c.position?.y},${c.rotation ?? 0},${!!c.mirror}`).sort(),
    wires: d.wires.map((w) => JSON.stringify([end(w.from), end(w.to), w.vertices ?? []])).sort(),
    junctions: (d.junctions ?? []).map((j) => JSON.stringify(j.position)).sort(),
  };
};
const levels = (m) => [['main', m], ...Object.entries(m.submodels ?? {})];
const value = (p) => (p && typeof p === 'object' && 'value' in p ? p.value : p);
export function sameModel(a, b, label) {
  for (const [[name, x], [, y]] of levels(a).map((l, i) => [l, levels(b)[i]])) {
    const where = `${label}/${name}`;
    assert.ok(y, `${where}: level missing after the round trip`);
    if (x.diagram) assert.deepEqual(drawing(y.diagram), drawing(x.diagram), `${where}: drawing`);
    const reg = createFastsimRegistry({ ...(a.submodels ?? {}) }), reg2 = createFastsimRegistry({ ...(b.submodels ?? {}) });
    assert.ok(sameTopology(toNetlist(y, reg2), toNetlist(x, reg)), `${where}: connectivity`);
    assert.deepEqual(Object.keys(y.parameters ?? {}).sort(), Object.keys(x.parameters ?? {}).sort(), `${where}: parameters`);
    for (const k of Object.keys(x.parameters ?? {})) assert.equal(String(value(y.parameters[k])), String(value(x.parameters[k])), `${where}: parameter ${k}`);
    const trim = (s) => (s ?? '').replace(/\s+$/, '');
    for (const k of ['init', 'functions', 'post']) assert.equal(trim(y.scripts?.[k]), trim(x.scripts?.[k]), `${where}: script ${k}`);
  }
  for (const [k, v] of Object.entries(a.simulation ?? {})) if (v !== undefined && v !== '') assert.equal(String(b.simulation?.[k]), String(v), `${label}: simulation ${k}`);
}

test('every .evlm example opens and saves back byte for byte, and an untouched diagram writes nothing', () => {
  const evlm = files.filter((f) => f.endsWith('.evlm'));
  assert.ok(evlm.length >= 7, `examples: ${evlm.length}`);
  for (const f of evlm) {
    const text = raw(f), doc = createEvlmDocument(text);
    assert.ok(doc.view.ok, `${f}: ${JSON.stringify(doc.view.problems)}`);
    assert.equal(doc.text, text, f);
    assert.deepEqual(diagramSteps(doc.view, structuredClone(doc.view.model)), { steps: [], refused: [], notes: [], redraw: false }, f);
  }
});

test('every Fast Sim example becomes a new .evlm document with the same drawing, connectivity, parameters, simulation and scripts', () => {
  assert.ok(files.length >= 12, `examples: ${files.length}`);
  for (const f of files) {
    const m = editorModel(f);
    sameModel(m, reopen(printEvlmModel(m).text, f), f);
  }
});

test('printing is stable: text -> editor -> text gives the same text', () => {
  for (const f of files) {
    const text = printEvlmModel(editorModel(f)).text;
    assert.equal(printEvlmModel(reopen(text, f)).text, text, f);
  }
});

test('the .evlm examples are stored in the form the printer writes', () => {
  for (const f of files.filter((x) => x.endsWith('.evlm'))) {
    const text = raw(f);
    assert.match(text, /^(%.*\n)*evlm 1\b/, `${f}: header`);
    const body = (t) => t.slice(t.search(/^model /m));
    assert.equal(body(printEvlmModel(editorModel(f)).text), body(text), f);
  }
});
