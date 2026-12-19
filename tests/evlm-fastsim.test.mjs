// .evlm 1.0 <-> Fast Sim editor (assets/js/evlm/fastsim.js): every example of the Fast Sim goes to text and back with the same drawing
// (positions, rotations, wires and junctions), the same connectivity, parameters, simulation settings and scripts; printing is stable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseEvlmModel, printEvlmModel } from '../assets/js/evlm/fastsim.js';
import { mergeTextIntoModel, sameTopology } from '../assets/js/fastsim/text-model.js';
import { toNetlist } from '../assets/js/fastsim/model.js';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';
import { EXAMPLES_DIR } from './helpers/fastsim-examples.mjs';

const files = readdirSync(EXAMPLES_DIR).filter((f) => /\.(json|evlm)$/.test(f)).sort();

/** The model as the editor holds it: a JSON example as is, a .evlm example read and drawn. */
function editorModel(file) {
  const raw = readFileSync(new URL(file, EXAMPLES_DIR), 'utf8');
  if (file.endsWith('.json')) { const d = JSON.parse(raw); return d.model ?? d; }
  const p = parseEvlmModel(raw);
  assert.ok(p.ok, `${file}: ${JSON.stringify(p.errors)}`);
  return mergeTextIntoModel(null, p).model;
}
/** Text -> model drawn by the editor. */
function reopen(text, label) {
  const p = parseEvlmModel(text);
  assert.ok(p.ok, `${label}: ${JSON.stringify(p.errors.slice(0, 3))}`);
  const r = mergeTextIntoModel(null, p);
  assert.equal(r.layout?.netsRouted ?? 0, 0, `${label}: the stored wires are used, nothing re-routed`);
  return r.model;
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
const same = (a, b, label) => {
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
};

test('every Fast Sim example goes to .evlm and back with the same drawing, connectivity, parameters, simulation and scripts', () => {
  assert.ok(files.length >= 12, `examples: ${files.length}`);
  for (const f of files) {
    const m = editorModel(f);
    const back = reopen(printEvlmModel(m).text, f);
    same(m, back, f);
  }
});

test('printing is stable: text -> editor -> text gives the same text', () => {
  for (const f of files) {
    const text = printEvlmModel(editorModel(f)).text;
    assert.equal(printEvlmModel(reopen(text, f)).text, text, f);
  }
});

test('the .evlm examples are stored in the form the editor prints', () => {
  for (const f of files.filter((x) => x.endsWith('.evlm'))) {
    const raw = readFileSync(new URL(f, EXAMPLES_DIR), 'utf8');
    assert.match(raw, /^(%.*\n)*evlm 1\b/, `${f}: header`);
    const body = (t) => t.slice(t.search(/^model /m));
    assert.equal(body(printEvlmModel(editorModel(f)).text), body(raw), f);
  }
});

test('what the Fast Sim does not simulate yet is an error with its line, not a silent loss', () => {
  const r = parseEvlmModel("evlm 1\nmodel m\n  parameters\n    vin = param(1)\n  end\n  netlist\n    L = lib.filter(u=a, y=b)\n  end\n  lib = library('filtros.evlm')\nend\n");
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'E116' && e.line === 7), JSON.stringify(r.errors));
});
