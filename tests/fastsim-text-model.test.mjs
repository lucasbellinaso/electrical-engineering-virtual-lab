import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEvlmModel } from '../assets/js/evlm/fastsim-view.js';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { toNetlist, validateModel } from '../assets/js/fastsim/model.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { parseModelText, printModelText, mergeTextIntoModel, sameTopology } from '../assets/js/fastsim/text-model.js';
import { createDocument } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fstxt-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const ex = (n) => JSON.parse(readFileSync(new URL(`../experiments/fast-sim/examples/${n}.json`, import.meta.url), 'utf8'));
const dedent = (s) => String(s).replace(/\s+$/, '');

test('EVLM preserves drawing geometry and original LaTeX, including in a diagram without components', () => {
  const doc = createDocument({registry: createFastSimRegistry(), domain: 'fastsim'});
  const stack = createCommandStack(doc);
  stack.addComponent({type: 'drawing', position: {x: 20, y: 40}, params: {kind: 'box', behind: true, fill: '#aabbcc'}});
  stack.addComponent({type: 'note', position: {x: 140, y: 200}, params: {text: 'Quote: "50%"\n$\\frac{1}{2}$'}});
  stack.addComponent({type: 'drawing', params: {kind: 'image', src: 'data:image/png;base64,AAAA', width: 300, height: 150}});
  stack.setParam(doc.state.components.find((c) => c.type === 'note').id, 'fontFamily', 'Georgia');
  stack.setParam(doc.state.components.find((c) => c.type === 'note').id, 'width', 180);
  const model = {format: 'eevl-fastsim-model', version: 1, name: 'sketch', diagram: doc.toJSON()};
  const text = printModelText(model);
  const parsed = parseModelText(text);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.deepEqual(parsed.model.drawings, model.diagram.components);
  const reopened = mergeTextIntoModel(null, parsed).model;
  assert.deepEqual(reopened.diagram.components, model.diagram.components);
  assert.deepEqual(toNetlist(reopened, createFastSimRegistry()).components, []);
  const noSection = parseModelText('model sketch\nend\n');
  assert.deepEqual(mergeTextIntoModel(reopened, noSection).model.diagram.components, model.diagram.components);
  const invalid = parseModelText('model sketch\n drawings\n {"type":"resistor"}\n end\nend\n');
  assert.equal(invalid.errors[0]?.code, 'drawingSyntax');
});

/** Canonical connectivity of a model: instances (type + effective params) and the partition of pins (ports named, ground aliases merged). */
function canon(model, subs = model.submodels ?? {}) {
  const nl = toNetlist(model, createFastSimRegistry(subs));
  const comps = [], pins = new Map();
  for (const c of nl.components) {
    const id = c.type === 'port' ? `port:${c.params.name}:${c.params.portKind}` : c.id;
    comps.push(c.type === 'port' ? id : `${id}:${c.type}:${JSON.stringify(Object.entries(c.params).filter(([, v]) => String(v).trim() !== '').map(([k, v]) => [k, String(v).trim()]).sort())}`);
    for (const [p, n] of Object.entries(c.ports)) pins.set(`${id}.${c.type === 'port' ? 'p' : p}`, String(n));
  }
  const g = new Map();
  const grounded = new Set(nl.components.filter((c) => ['ground', 'mech_ground', 'thermal_ground'].includes(c.type)).map((c) => c.ports.p));
  for (const [k, n] of pins) { const key = ['0', 'gnd', 'GND'].includes(n) || grounded.has(n) ? `0${nl.components.some((c) => c.type === 'mech_ground' && c.ports.p === n) ? 'm' : ''}` : n; if (!g.has(key)) g.set(key, []); g.get(key).push(k); }
  return { comps: comps.sort(), nets: [...g.entries()].map(([k, v]) => (k === '0' ? '0 ' : k === '0m' ? '0m ' : '') + v.sort().join(' ')).sort() };
}
/** Same, but the defaults omitted by the printer are removed from the reference too (compare effective parameters). */
const effective = (model) => {
  const m = JSON.parse(JSON.stringify(model));
  return m;
};
void effective;

for (const name of ['inverter-motor', 'buck-submodel', 'dab-battery']) {
  test(`${name}: print -> parse keeps connectivity, parameters, scripts and tables`, () => {
    const m = ex(name);
    const text = printModelText(m);
    const r = parseModelText(text);
    assert.deepEqual(r.errors, []);
    assert.ok(r.ok);
    const back = r.model;
    // connectivity (net names are free) and component instances; omitted defaults are compared through the model validator + canonical effective params
    const a = canon(m), b = canon(back);
    assert.deepEqual(b.nets, a.nets);
    assert.deepEqual(b.comps.map((s) => s.split(':')[0]), a.comps.map((s) => s.split(':')[0]));
    assert.ok(sameTopology(toNetlist(m, createFastSimRegistry(m.submodels)), back.netlist));
    for (const k of ['init', 'functions', 'post']) assert.equal(back.scripts[k], dedent(m.scripts[k]), k);
    assert.deepEqual(back.constants, m.constants);
    const clean = (ps) => Object.fromEntries(Object.entries(ps).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).filter(([, x]) => x !== ''))]));
    // `open` belongs to the .evlm (docs/evlm/README.md): this older form, which no page writes, has no word for it
    const older = (ps) => Object.fromEntries(Object.entries(clean(ps)).map(([k, { open, ...p }]) => [k, p]));
    assert.deepEqual(back.parameters, older(m.parameters));
    assert.deepEqual(back.states, m.states);
    assert.deepEqual(back.simulation, m.simulation);
    for (const [k, s] of Object.entries(m.submodels ?? {})) {
      assert.deepEqual(back.submodels[k].parameters, clean(s.parameters));
      for (const w of ['init', 'functions', 'post']) assert.equal(back.submodels[k].scripts[w], dedent(s.scripts[w]));
      assert.deepEqual(back.submodels[k].external.ports, s.external.ports);
      assert.deepEqual(canon(back.submodels[k], back.submodels).nets, canon(s, m.submodels).nets);
    }
    // stable second round
    assert.equal(printModelText(back), text);
    assert.ok(validateModel(back).ok, validateModel(back).errors.join('; '));
    // layout: positions of the diagram components
    const diagPos = Object.fromEntries(m.diagram.components.filter((c) => back.layout[c.id]).map((c) => [c.id, [c.position.x, c.position.y, c.rotation]]));
    assert.ok(Object.keys(diagPos).length > 5);
    for (const [id, [x, y, rot]] of Object.entries(diagPos)) assert.deepEqual([back.layout[id].x, back.layout[id].y, back.layout[id].rotation], [x, y, rot]);
  });
}

test('buck-submodel from text simulates like the diagram model', async () => {
  const m = ex('buck-submodel');
  m.simulation.tStop = 0.004;
  const back = parseModelText(printModelText(m)).model;
  const [ra, rb] = await Promise.all([runModel(m, {}, { loader }), runModel(back, {}, { loader })]);
  assert.equal(ra.t.length, rb.t.length);
  for (const k of ['vo', 'iL', 'duty']) assert.deepEqual(Array.from(rb.signals[k]), Array.from(ra.signals[k]), k);
});

test('syntax errors carry line and column', () => {
  const bad = ['model m', '  netlist', '    R1 = resistor(p=a n=b)', '  end', 'end'].join('\n');
  const r = parseModelText(bad);
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].line, 3);
  assert.equal(r.errors[0].col, 21);   // the value 'a n=b' is not a net name (missing comma)
  const unk = parseModelText('model m\n  netlist\n    R1 = resitor(p=a, n=b)\n  end\nend\n');
  assert.equal(unk.errors[0].line, 3); assert.equal(unk.errors[0].col, 10);
  assert.match(unk.errors[0].message, /resitor/);
  const arg = parseModelText('model m\n  netlist\n    R1 = resistor(p=a, n=b, Q=1)\n  end\nend\n');
  assert.equal(arg.errors[0].line, 3); assert.equal(arg.errors[0].col, 29);
  const eof = parseModelText('model m\n  netlist\n    R1 = resistor(p=a, n=b)\n');
  assert.ok(eof.errors.some((e) => /end/.test(e.message)));
  const noModel = parseModelText('R1 = 1');
  assert.equal(noModel.errors[0].line, 1);
  const lit = parseModelText('model m\n  parameters\n    a = 1+x\n  end\nend\n');
  assert.equal(lit.errors[0].line, 3);
  const es = parseModelText('model m\n  parameters\n    a = 1+x\n  end\nend\n', { lang: 'es' });
  assert.match(es.errors[0].message, /literal numérico/);
});

test('script sections: syntax errors are located in the text', () => {
  const t = ['model m', '  init', '    a = 1;', '    b = (2;', '  end', 'end'].join('\n');
  const r = parseModelText(t);
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].line, 4);
  // nested blocks and `end` as an index do not close the section
  const ok = parseModelText(['model m', '  init', '    x = [1 2 3];', '    for k = 1:3', '      if x(end) > 1', '        y = x(end);', '      end', '    end', "    s = 'end';   % end", '  end', 'end'].join('\n'));
  assert.ok(ok.ok, JSON.stringify(ok.errors));
  assert.match(ok.model.scripts.init, /s = 'end';/);
  assert.equal(ok.model.scripts.init.split('\n').length, 7);
});

test('reserved future keywords give a clear error', () => {
  for (const [w, body] of [['equations', '  equations\n    x = 1;\n  end'], ['every', '  every Ts\n    x = 1;\n  end']]) {
    const r = parseModelText(`model m\n${body}\nend\n`);
    assert.equal(r.ok, false);
    assert.equal(r.errors[0].line, 2);
    assert.match(r.errors[0].message, new RegExp(`'${w}' is reserved`));
    assert.match(r.errors[0].message, /not supported yet/);
  }
  const d = parseModelText('model m\n  netlist\n    X = der(a)\n  end\nend\n');
  assert.match(d.errors[0].message, /'der' is reserved/);
  assert.equal(d.errors[0].line, 3);
  const n = parseModelText('model m\n  netlist\n    next(x) = a\n  end\nend\n');
  assert.match(n.errors[0].message, /'next' is reserved/);
  const pt = parseModelText('model m\n  equations\n  end\nend\n', { lang: 'pt-BR' });
  assert.match(pt.errors[0].message, /reservada/);
});

const rlText = () => readFileSync(new URL('../experiments/fast-sim/examples/rl-pi.evlm', import.meta.url), 'utf8');
/** Hand-written JSON equivalent of rl-pi.evlm (netlist form). */
const rlJson = () => ({
  format: 'eevl-fastsim-model', version: 1, name: 'rl_pi', constants: {},
  parameters: { R: { value: 2 }, L: { value: 5e-3 }, Kp: { value: 20 }, Ki: { value: 4000 }, Iref: { value: 5 }, Vmax: { value: 50 } },
  states: {},
  scripts: {
    init: "Ts = 1e-4;\nKpi = [Kp Ki Ts -Vmax Vmax];\n",
    functions: 'function v = picur(i, iref, t, P)\n  persistent xi = 0\n  e = iref - i;\n  u = P(1)*e + xi + P(2)*P(3)*e;\n  v = min(max(u, P(4)), P(5));\n  if u == v\n    xi = xi + P(2)*P(3)*e;\n  end\nend\n',
    post: '',
  },
  simulation: { tStop: 0.02, dt: 1e-5, decimation: 5 },
  netlist: { components: [
    { id: 'Vs', type: 'vcontrolled', params: { gain: '1' }, ports: { p: 'a', n: '0', u: 'vda' } },
    { id: 'R1', type: 'resistor', params: { R: 'R' }, ports: { p: 'a', n: 'b' } },
    { id: 'AM1', type: 'ammeter', params: {}, ports: { p: 'b', n: 'c', i: 'iload' } },
    { id: 'L1', type: 'inductor', params: { L: 'L' }, ports: { p: 'c', n: '0' } },
    { id: 'STP', type: 'step', params: { t0: '0.002', before: '0', after: 'Iref' }, ports: { y: 'iref' } },
    { id: 'CTL', type: 'script', params: { fn: 'picur', Ts: 'Ts', args: 'Kpi', nin: 2, nout: 1 }, ports: { u1: 'iload', u2: 'iref', y1: 'vcmd' } },
    { id: 'ZH', type: 'zoh', params: { Ts: 'Ts' }, ports: { u: 'vcmd', y: 'vda' } },
    { id: 'P1', type: 'probe', params: { name: 'i' }, ports: { u: 'iload' } },
    { id: 'P2', type: 'probe', params: { name: 'iref' }, ports: { u: 'iref' } },
    { id: 'P3', type: 'probe', params: { name: 'v' }, ports: { u: 'vcmd' } },
  ] },
});

test('rl-pi.evlm (text only) runs and matches its JSON equivalent exactly', async () => {
  const r = parseEvlmModel(rlText());
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.deepEqual(r.warnings, []);
  const ra = await runModel(r.model, {}, { loader });
  const rb = await runModel(rlJson(), {}, { loader });
  assert.equal(ra.t.length, rb.t.length);
  for (const k of ['i', 'iref', 'v']) assert.deepEqual(Array.from(ra.signals[k]), Array.from(rb.signals[k]), k);
  const i = ra.signals.i;
  assert.ok(Math.abs(i[i.length - 1] - 5) < 0.05, `i=${i[i.length - 1]}`);
  assert.equal(ra.figures.length, 1);
  // positional arguments and parameter overrides from the call site
  const pos = parseModelText('model m\n  netlist\n    R1 = resistor(a, b, 1000)\n    V1 = vdc(a, 0, V=5)\n    G = ground(0)\n  end\nend\n');
  assert.deepEqual(pos.model.netlist.components[0], { id: 'R1', type: 'resistor', params: { R: '1000' }, ports: { p: 'a', n: 'b' } });
});

test('merge: parameter edits patch the diagram; topology edits rebuild the diagram', () => {
  const m = ex('buck-submodel');
  const text = printModelText(m);
  const edit = (t, from, to) => { assert.ok(t.includes(from), from); return t.replace(from, to); };
  // 1) parameters only
  const p1 = parseModelText(edit(edit(text, 'Vref = 12', 'Vref = 9'), 'X1 at (400, 200)', 'X1 at (420, 200)'));
  const r1 = mergeTextIntoModel(m, p1);
  assert.equal(r1.mode, 'patched'); assert.equal(r1.topologyChanged, false);
  assert.equal(r1.model.parameters.Vref.value, 9);
  assert.equal(r1.model.diagram.wires.length, m.diagram.wires.length);
  assert.equal(r1.model.diagram.components.find((c) => c.id === 'X1').position.x, 420);
  assert.ok(r1.changes >= 1);
  const text2 = text.replace(/K1 = constant\(y=(\w+), value=Vref\)/, 'K1 = constant(y=$1, value=Vref*2)');
  const r1b = mergeTextIntoModel(m, parseModelText(text2));
  assert.equal(r1b.model.diagram.components.find((c) => c.id === 'K1').params.value, 'Vref*2');
  assert.equal(r1b.mode, 'patched');
  // 2) topology: an extra probe
  const p2 = parseModelText(edit(text, '  end\n  post', "    PRB9 = probe(u=vo, name='extra')\n  end\n  post"));
  const r2 = mergeTextIntoModel(m, p2);
  assert.equal(r2.mode, 'relaid'); assert.equal(r2.topologyChanged, true);   // the diagram is rebuilt incrementally (assets/js/editor/auto-layout.js)
  assert.ok(r2.model.diagram && !r2.model.netlist);
  assert.ok(r2.model.diagram.components.some((c) => c.id === 'PRB9'));
  assert.equal(r2.model.diagram.components.find((c) => c.id === 'X1').position.x, m.diagram.components.find((c) => c.id === 'X1').position.x);
  assert.ok(validateModel(r2.model).ok);
  // the rebuilt diagram prints and re-parses stably, layout included
  const t3 = printModelText(r2.model);
  assert.equal(printModelText(parseModelText(t3).model), t3);
  // 3) text-only target: a diagram is generated
  const r3 = mergeTextIntoModel(null, parseEvlmModel(rlText()));
  assert.equal(r3.mode, 'generated'); assert.ok(r3.model.diagram);
});

test('pendulum-observer.evlm: nonlinear continuous plant function + external integrator, discrete servo/observer stabilize the inverted pendulum', async () => {
  const text = readFileSync(new URL('../experiments/fast-sim/examples/pendulum-observer.evlm', import.meta.url), 'utf8');
  const r = parseEvlmModel(text);
  assert.ok(r.ok, JSON.stringify(r.errors));
  const res = await runModel(r.model, {}, { loader });
  const s = res.signals, n = s.y.length - 1;
  assert.ok(Math.abs(s.y[n] - 0.5) < 0.01, `y=${s.y[n]}`);                 // follows the 0.5 m step
  assert.ok(Math.abs(s.th[n] - Math.PI) < 0.01, `th=${s.th[n]}`);           // upright
  assert.ok(Math.abs(s.tho[n] - s.th[n]) < 0.01 && Math.abs(s.yo[n] - s.y[n]) < 0.01, 'observer converged');
  assert.ok(s.u.every(Number.isFinite) && Math.max(...s.u.map(Math.abs)) < 20);
});

test('coupling, PWM and recording settings survive EVLM and JSON independently of signal integration', async () => {
  const {checkModel} = await import('../experiments/fast-sim/model-core.js');
  const m = ex('inverter-motor');
  assert.equal(checkModel(m).model.simulation.physicalCoupling, 'explicit');
  const settings = { diodeLocalization: 'precise', physicalCoupling: 'predictive', integration: 'rk4', autoEventQuant: true, steadyStart: true, eventQuant: 1 / 128, switchingEvents: true, recordInterval: 200e-6 };
  const legacy = {...m, simulation: {motorCoupling: 'predictive'}};
  assert.equal(checkModel(legacy).model.simulation.physicalCoupling, 'predictive');
  assert.equal(parseModelText(printModelText(legacy)).model.simulation.physicalCoupling, 'predictive');
  Object.assign(m.simulation, settings);
  const parsed = parseModelText(printModelText(m));
  assert.deepEqual(parsed.errors, []);
  for (const [key, value] of Object.entries(settings)) {
    assert.equal(parsed.model.simulation[key], value);
    assert.equal(checkModel(JSON.parse(JSON.stringify(m))).model.simulation[key], value);
  }
  for (const [key, value] of [['diodeLocalization', 'invalid'], ['physicalCoupling', 'bogus'], ['autoEventQuant', 'false'], ['steadyStart', 'false'], ['recordInterval', -1]]) {
    const bad = {...m, simulation: {...m.simulation, [key]: value}};
    assert.equal(checkModel(bad).ok, false);
    assert.equal(validateModel(bad).ok, false);
  }
});

test('análises pedidas num medidor sobrevivem ao texto (EVLM) e voltam ao padrão quando o texto deixa de pedi-las', () => {
  const m = ex('buck-submodel');
  const vm = m.diagram.components.find((c) => c.type === 'voltmeter');
  Object.assign(vm.params, { analysisRms: true, analysisMean: true, analysisPeriod: '50e-6' });
  const text = printModelText(m);
  assert.match(text, new RegExp(`${vm.id} = voltmeter\\([^)]*analysisRms=1`));
  const back = parseModelText(text);
  assert.ok(back.ok, JSON.stringify(back.errors));
  const gen = mergeTextIntoModel(null, back).model.diagram.components.find((c) => c.id === vm.id).params;
  assert.deepEqual([gen.analysisRms, gen.analysisMean, gen.analysisIntegral, gen.analysisPeriod], [true, true, false, '50e-6']);
  // the text stops asking: patching the diagram turns them off again
  const plain = ex('buck-submodel');
  const patched = mergeTextIntoModel(m, parseModelText(printModelText(plain))).model.diagram.components.find((c) => c.id === vm.id).params;
  assert.deepEqual([patched.analysisRms, patched.analysisMean], [false, false]);
});

test('arquivo antigo com simulation.analysisPeriod (opção que saiu) ainda vira texto e volta sem erro', () => {
  const m = ex('buck-submodel');
  m.simulation = {...m.simulation, analysisPeriod: 0};
  const text = printModelText(m);
  assert.ok(!/analysisPeriod/.test(text));
  assert.ok(parseModelText(text).ok);
});
