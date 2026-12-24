// The .evlm compiler for the FastSim (assets/js/evlm/compile-fastsim.js, docs/evlm/PLANO.md PR 6c.1): one compilation path for the
// editor, the text and the AI, independent of the page and of the drawing; the kinds of change (graphic, numeric, structural); and the
// same numbers from an .evlm as from the equivalent JSON model: time steps, every recorded signal (control signals and events included),
// the sample times of discrete signals, the initial workspace (initial conditions) and the post script's results.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileEvlm, classifyChange, ENGINE_LIMITS } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { buildSimpleC } from '../assets/js/fastsim/simple-c-build.js';
import { compileWithWcc } from '../assets/js/c-compiler/compile-core.js';
import { makeLoader } from './helpers/harness.mjs';

const FS = new URL('../experiments/fast-sim/examples/', import.meta.url), DOCS = new URL('../docs/evlm/examples/', import.meta.url);
const fsFiles = readdirSync(FS).filter((f) => /\.(json|evlm)$/.test(f)).sort();
const read = (base, f) => readFileSync(new URL(f, base), 'utf8');
const compile = (text, opts = {}) => compileEvlm(text, { engine: FASTSIM_ENGINE, ...opts });

test('the compiler knows nothing of the page or of the drawing: it imports only the language modules', () => {
  const seen = new Set(), queue = ['compile-fastsim.js'];
  while (queue.length) {
    const f = queue.shift();
    if (seen.has(f)) continue;
    seen.add(f);
    const src = readFileSync(new URL(`../assets/js/evlm/${f}`, import.meta.url), 'utf8');
    for (const m of src.matchAll(/^import[^'"]*from\s+['"]([^'"]+)['"]/gm)) {
      assert.match(m[1], /^\.\/[\w-]+\.js$/, `${f} imports ${m[1]}`);
      queue.push(m[1].slice(2));
    }
    assert.ok(!/\b(document|window|DOMParser|HTMLElement)\b\s*[.(]/.test(src), `${f} touches the page`);
  }
  assert.ok(seen.size > 3);
});

test('the editor draws exactly what the compiler gives: the view adds only layout, wires and drawings', () => {
  const strip = (m) => JSON.stringify(m, (k, v) => (['layout', 'wiring', 'drawings'].includes(k) ? undefined : v));
  for (const [base, f] of [...fsFiles.filter((x) => x.endsWith('.evlm')).map((x) => [FS, x]), ...readdirSync(DOCS).map((x) => [DOCS, x])]) {
    const text = read(base, f), c = compile(text), v = evlmView(text, { merge: false });
    assert.equal(strip(v.model), strip(c.model), f);
    assert.deepEqual(v.problems, c.problems, f);
    assert.equal(v.canSimulate, c.canSimulate, f);
  }
});

test('one list says what the FastSim does not run yet, and every such line stops Simulate with its line', () => {
  for (const f of readdirSync(DOCS)) {
    const c = compile(read(DOCS, f));
    for (const e of c.problems.engine) {
      assert.equal(e.code, 'E116', f);
      assert.ok(ENGINE_LIMITS.includes(e.kind), `${f}: ${e.kind}`);
    }
    if (c.problems.engine.length) assert.equal(c.canSimulate, false, f);
  }
  assert.ok(compile(read(DOCS, 'buck_isr.evlm')).problems.engine.some((e) => e.kind === 'library' && e.line > 0));
});

test('kinds of change: graphic, numeric (with what changed) and structural', () => {
  const text = read(DOCS, 'buck_interleaved.evlm'), ir = (t, o) => compile(t, o).ir;
  const base = ir(text);
  assert.equal(classifyChange(base, ir(text)).kind, 'none');
  // only the drawing, or only where things are written
  assert.equal(classifyChange(base, ir(text.replace('  netlist\n', '  netlist\n    % uma nota\n'))).kind, 'graphic');
  assert.equal(classifyChange(base, ir(text.replace(/\nend\s*$/, '\n  layout\n    V1 = place(x=10, y=20)\n  end\nend\n'))).kind, 'graphic');
  // values: a parameter, a component's literal argument, the run settings
  const n1 = classifyChange(base, ir(text.replace("R = param(1,", "R = param(2,")));
  assert.equal(n1.kind, 'numeric');
  assert.deepEqual(n1.numeric.filter((x) => x.path[0] === 'parameters').map((x) => [x.path[1], x.from, x.to]), [['R', 1, 2]]);
  assert.ok(n1.numeric.some((x) => x.path[0] === 'components' && x.path[1] === 'R1' && x.path[2] === 'R' && x.to === 2), 'the value reaches the component that uses it');
  const sim = text.match(/simulation = transient\(([^)]*)\)/);
  if (sim) assert.equal(classifyChange(base, ir(text.replace(sim[0], sim[0].replace(/tStop=[^,)]+/, 'tStop=0.123')))).kind, 'numeric');
  // structure: a component, an expression's form, a structural count, a variant
  assert.equal(classifyChange(base, ir(text.replace('    C1 = capacitor', '    R0 = resistor(p=vo, n=gnd, R=1e3)\n    C1 = capacitor'))).kind, 'structural');
  assert.equal(classifyChange(base, ir(text.replace('C1 = capacitor(p=vo, n=gnd, C=C)', 'C1 = capacitor(p=vo, n=gnd, C=2*C)'))).kind, 'structural');
  assert.equal(classifyChange(base, ir(text, { values: { N: 6 } })).kind, 'structural');
  const pll = read(DOCS, 'pll_lab.evlm');
  assert.equal(classifyChange(ir(pll), ir(pll, { values: { method: 'dsogi' } })).kind, 'structural');
});

let wccFiles;
/** The C compiler of the site, read once and only when a model has C code. */
const wcc = () => (wccFiles ??= { wasmBytes: readFileSync(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url)), sysroot: JSON.parse(readFileSync(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url), 'utf8')) });

/** Every number a run gives that a model decides. */
function sameRun(a, b, label) {
  assert.deepEqual(Array.from(b.t), Array.from(a.t), `${label}: time steps`);
  assert.deepEqual(Object.keys(b.signals).sort(), Object.keys(a.signals).sort(), `${label}: signals`);
  for (const k of Object.keys(a.signals)) assert.deepEqual(Array.from(b.signals[k]), Array.from(a.signals[k]), `${label}: signal ${k}`);
  for (const k of Object.keys(a.times ?? {})) assert.deepEqual(Array.from(b.times[k] ?? []), Array.from(a.times[k]), `${label}: sample times of ${k}`);
  const vars = (x) => JSON.stringify(x ?? {}, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : typeof v === 'function' ? undefined : v));
  assert.equal(vars(b.initVars), vars(a.initVars), `${label}: initial workspace`);
  assert.equal(vars(b.postVars), vars(a.postVars), `${label}: post script`);
}
const short = (m) => {
  const s = m.simulation ?? {}, dt = Number(s.dt) || 1e-6, dec = Number(s.decimation) || 1;
  return { ...m, simulation: { ...s, tStop: Math.min(Number(s.tStop) || 0.01, 200 * dt * dec) } };   // 200 recorded points
};

const RMS_ONLY_EXAMPLES = new Set(['inverter-pll-pq.evlm']);
test('an .evlm gives the same numbers as the equivalent JSON model, in every FastSim example', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'evlm-eq-')), loader = makeLoader(dir);
  try {
    for (const f of fsFiles) {
      if (RMS_ONLY_EXAMPLES.has(f)) continue;   // phasor components (RMS dynamics of a SEP region): no time-domain model; their numbers are checked by tests/sep-rms-example-inverter.test.mjs
      // the JSON model as the editor holds it, and the .evlm of the same model compiled by the one path
      const raw = read(FS, f);
      const json = f.endsWith('.json') ? (JSON.parse(raw).model ?? JSON.parse(raw)) : evlmView(raw).model;
      const text = f.endsWith('.json') ? printEvlmModel(json).text : raw;
      const c = compile(text);
      assert.ok(c.canSimulate, `${f}: ${JSON.stringify([...c.problems.validation, ...c.problems.engine].slice(0, 2))}`);
      const ja = short(json), jb = short(c.model);
      for (const m of [ja, jb]) await buildSimpleC(m, (job) => compileWithWcc(job, wcc()));   // Simple C blocks run compiled, as in the editor
      const [a, b] = await Promise.all([runModel(ja, {}, { loader }), runModel(jb, {}, { loader })]);
      assert.ok(a.t.length > 10, `${f}: ran`);
      sameRun(a, b, f);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a language example the FastSim can run compiles and runs; one it cannot says why on its line', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'evlm-run-')), loader = makeLoader(dir);
  try {
    const c = compile(read(DOCS, 'buck_interleaved.evlm'));
    assert.ok(c.canSimulate);
    const r = await runModel(short(c.model), {}, { loader });
    assert.ok(r.t.length > 10 && Object.keys(r.signals).length > 0);
    const isr = compile(read(DOCS, 'buck_isr.evlm'));
    assert.equal(isr.canSimulate, false);
    assert.ok(isr.problems.engine.every((e) => e.line > 0 || ['system', 'analysis'].includes(e.kind)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('kinds of change: graphic metadata is taken off by its place, never by the name of a key', () => {
  const ir = (t) => compile(t).ir;
  // an external file's source is its address: changing it, or a file's text, is structure, not drawing
  const isr = read(DOCS, 'buck_isr.evlm'), url = isr.match(/https:\/\/raw\.githubusercontent\.com\/[^'"\s)]+/)?.[0];
  assert.ok(url, 'buck_isr has an external file');
  assert.equal(classifyChange(ir(isr), ir(isr.replace(url, url.replace('v1.0', 'v1.1')))).kind, 'structural');
  assert.equal(classifyChange(ir(isr), ir(isr.replace('return clamp(x, DMIN, DMAX);', 'return clamp(x, DMIN, 0.9f);'))).kind, 'structural');
  // names a person chose that match metadata keys (source, line, layout, span, wires) are model, not drawing
  const named = [
    'evlm 1', 'model nomes', '  parameters', '    source = param(5, unit=\'V\')', '    line = param(2, unit=\'ohm\')', '    span = param(3, unit=\'ohm\')', '  end',
    '  netlist', '    layout = vdc(p=a, n=gnd, V=source)', '    wires = resistor(p=a, n=b, R=line)', '    drawings = resistor(p=b, n=gnd, R=span)', '  end', 'end', '',
  ].join('\n');
  const base = ir(named);
  for (const [from, to, what] of [['source = param(5', 'source = param(6', 'source'], ['line = param(2', 'line = param(4', 'line'], ['span = param(3', 'span = param(7', 'span']]) {
    const r = classifyChange(base, ir(named.replace(from, to)));
    assert.equal(r.kind, 'numeric', what);
    assert.ok(r.numeric.some((x) => x.path.join('/') === `parameters/${what}`), what);
  }
  assert.equal(classifyChange(base, ir(named.replace('    wires = resistor(p=a, n=b, R=line)', '    wires = resistor(p=a, n=gnd, R=line)'))).kind, 'structural', 'a component named wires rewired');
  assert.equal(classifyChange(base, ir(named.replace(/\nend\n$/, '\n  layout\n    layout = place(x=10, y=20)\n  end\nend\n'))).kind, 'graphic', 'only its position');
});

test('kinds of change: a number that changes structure is structure, and in doubt the model is compiled again', () => {
  const ir = (t) => compile(t).ir;
  const text = read(DOCS, 'buck_interleaved.evlm');
  // a structural parameter written as a literal
  assert.equal(classifyChange(ir(text), ir(text.replace(/N = param\(4,/, 'N = param(6,'))).kind, 'structural');
  // a vector or matrix that changes size; the same size is a value
  const withM = text.replace("    R = param(1, unit='ohm', min=0.01, label='Carga')\n", "    R = param(1, unit='ohm', min=0.01, label='Carga')\n    G = param([1 2; 3 4])\n");
  assert.equal(classifyChange(ir(withM), ir(withM.replace('[1 2; 3 4]', '[1 2 3; 4 5 6]'))).kind, 'structural');
  assert.equal(classifyChange(ir(withM), ir(withM.replace('[1 2; 3 4]', '[1 2; 3 5]'))).kind, 'numeric');
  // an integer argument (a size, a count of ports), a choice, a text: structure
  const withB = text.replace('    C1 = capacitor', "    CB = circbuf(u=d, y=cb, size=4)\n    GA = gain(u=d, y=gd, K=2)\n    C1 = capacitor");
  assert.equal(classifyChange(ir(withB), ir(withB.replace('size=4', 'size=5'))).kind, 'structural');
  assert.equal(classifyChange(ir(withB), ir(withB.replace('K=2)', "K=2, symbolStyle='square')"))).kind, 'structural');
  assert.equal(classifyChange(ir(withB), ir(withB.replace('K=2', 'K=3'))).kind, 'numeric');
  // run settings other than the end time build the run again
  assert.equal(classifyChange(ir(text), ir(text.replace('dt=1e-8', 'dt=2e-8'))).kind, 'structural');
  assert.equal(classifyChange(ir(text), ir(text.replace('tStop=2e-3', 'tStop=4e-3'))).kind, 'numeric');
});
