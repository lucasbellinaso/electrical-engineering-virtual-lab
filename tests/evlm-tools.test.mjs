// The .evlm tools of the AI Connection (evlm.catalog, evlm.validate, evlm.simulate; assets/js/evlm/tools.js) and the command line
// (scripts/evlm.mjs): they answer what the Fast Sim page answers, because they use its compiler, runner and check evaluator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evlmCatalog, evlmValidate, evlmSimulate, evlmTool } from '../assets/js/evlm/tools.js';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { compileWithWcc } from '../assets/js/c-compiler/compile-core.js';
import { runParams } from '../experiments/fast-sim/model-core.js';
import { runRequest } from '../experiments/ai-connection/runner.js';
import { makeLoader } from './helpers/harness.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'evlm-tools-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const run = (model, params) => runModel(model, params, { loader });
const wasmBytes = readFileSync(join(root, 'assets/vendor/wcc/1/cc.wasm'));
const sysroot = JSON.parse(readFileSync(join(root, 'assets/vendor/wcc/1/sysroot.json'), 'utf8'));
const compileC = (job) => compileWithWcc(job, { wasmBytes, sysroot });

const RC = (extra = '') => `evlm 1
model rc
  parameters
    Vin = param(10, unit='V', min=0)
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=Vin)
    R1 = resistor(p=a, n=vo, R=1000)
    C1 = capacitor(p=vo, n=gnd, C=1e-6)
    VM = voltmeter(p=vo, n=gnd, v=vm)
    P1 = probe(u=vm, name='vout')
  end
  simulation = transient(tStop=6e-3, dt=1e-6)
  checks
    c1 = steady(vo, min=0.98*Vin, max=1.02*Vin, after=5e-3, label='Output settled')
    c2 = peak(vout, max=10.5)${extra}
  end
end
`;

test('evlm.catalog: the components the Fast Sim runs, and one with its pins, arguments and a line to start from', () => {
  const all = evlmCatalog();
  assert.ok(all.components.some((c) => c.type === 'resistor' && c.pins === 'p:e n:e'));
  assert.ok(all.components.length > 50);
  assert.ok(evlmCatalog({ category: 'electrical' }).components.every((c) => c.category === 'electrical'));
  const r = evlmCatalog({ type: 'resistor', lang: 'pt-BR' });
  assert.equal(r.found, true);
  assert.deepEqual(r.ports, [{ id: 'p', kind: 'e' }, { id: 'n', kind: 'e' }]);
  assert.equal(r.params.R.kind, 'number');
  assert.match(r.example, /^R1 = resistor\(p=np, n=nn, R=1\)$/);
  // the example line of every component is read by the validator as that component (no unknown component or argument)
  for (const c of all.components) {
    const e = evlmCatalog({ type: c.type });
    const v = compileEvlm(`evlm 1\nmodel m\n  netlist\n    ${e.example}\n  end\nend\n`, { engine: FASTSIM_ENGINE, lang: 'en' });
    const bad = v.problems.validation.filter((p) => ['unknownComponent', 'unknownArgument', 'unknownParam'].includes(p.kind));
    assert.deepEqual(bad, [], `${c.type}: ${e.example}`);
  }
  const miss = evlmCatalog({ type: 'resist' });
  assert.equal(miss.found, false);
  assert.ok(miss.suggestions.includes('resistor'));
  assert.throws(() => evlmCatalog({ typ: 'resistor' }), /Invalid input fields: typ/);
  assert.throws(() => evlmCatalog({ category: 'nope' }), /Invalid category/);
  assert.throws(() => evlmCatalog({ lang: 'fr' }), /Invalid lang/);
});

test('evlm.validate: the problems the page lists, with line and column, the parameters and the checks', () => {
  const good = evlmValidate({ text: RC() });
  assert.equal(good.ok, true);
  assert.equal(good.canSimulate, true);
  assert.deepEqual(good.problems, []);
  assert.deepEqual(good.parameters, [{ name: 'Vin', value: 10, unit: 'V', min: 0 }]);
  assert.deepEqual(good.checks, [{ name: 'c1', type: 'steady', signal: 'vo', line: 16 }, { name: 'c2', type: 'peak', signal: 'vout', line: 17 }]);
  const text = RC().replace('resistor(', 'resistr(').replace('C=1e-6)', 'C=1e-6');
  const bad = evlmValidate({ text, lang: 'pt-BR' });
  assert.equal(bad.ok, false);
  const page = compileEvlm(text, { engine: FASTSIM_ENGINE, lang: 'pt-BR' }).problems;
  assert.deepEqual(bad.problems.map((p) => [p.line, p.col, p.message]), [...page.syntax, ...page.validation, ...page.engine].map((p) => [p.line, p.col, p.message]),
    'the same problems, in the order the Text tab lists them');
  assert.equal(bad.problems[0].where, 'syntax');
  assert.throws(() => evlmValidate({ text: '' }), /Invalid text/);
  assert.throws(() => evlmValidate({ text: 'x'.repeat(600000) }), /more than/);
});

test('evlm.simulate: the checks the page gets, parameters, signals and points', async () => {
  // the page: the drawn model of the document, with the values of the parameter window
  const view = createEvlmDocument(RC(), { lang: 'en' }).view;
  const page = await run(structuredClone(view.model), runParams(view.model));
  const r = await evlmSimulate({ text: RC(), signals: ['vout'], maxPoints: 7 }, { run });
  assert.equal(r.ok, true);
  assert.deepEqual(r.checks.map(({ text, ...x }) => x), page.checks, 'the same check results as the page');
  assert.deepEqual(r.checks.map((x) => [x.name, x.passed]), [['c1', true], ['c2', true]]);
  assert.equal(r.passed, true);
  assert.equal(r.t.length, 7);
  assert.deepEqual(Object.keys(r.signals), ['vout']);
  assert.equal(r.t[6], page.t.at(-1));
  assert.equal(r.signals.vout[6], page.signals.vout.at(-1));
  assert.match(r.checks[0].text, /^✓ c1 Output settled: vo from 9\.9\d+ to 9\.9\d+ \(limit 9\.8 to 10\.2\)$/);
  // a parameter of this run: the limits follow it, and a peak above 10.5 fails
  const high = await evlmSimulate({ text: RC(), parameters: { Vin: 12 }, maxPoints: 2 }, { run });
  assert.deepEqual(high.checks.map((x) => [x.name, x.passed]), [['c1', true], ['c2', false]]);
  assert.equal(high.passed, false);
  assert.deepEqual(high.checks[0].limit, { min: 11.76, max: 12.24 });
  assert.deepEqual(Object.keys(high.signals).sort(), ['VM', 'vout'], 'every recorded signal, the hidden probes of the checks not among them');
  await assert.rejects(evlmSimulate({ text: RC(), parameters: { Vx: 1 } }, { run }), /Unknown parameter: Vx/);
  await assert.rejects(evlmSimulate({ text: RC(), parameters: { Vin: 'a' } }, { run }), /Invalid value for parameter Vin/);
  await assert.rejects(evlmSimulate({ text: RC(), signals: ['nada'] }, { run }), /Unknown signals: nada/);
  await assert.rejects(evlmSimulate({ text: RC(), maxPoints: 1 }, { run }), /Invalid maxPoints/);
  // a model the Fast Sim cannot run is answered with its problems, not run
  const no = await evlmSimulate({ text: RC().replace('resistor(', 'resistr(') }, { run });
  assert.equal(no.ok, false);
  assert.equal(no.canSimulate, false);
  assert.ok(no.problems.some((p) => p.code === 'E101'));
});

test('evlm.simulate: a simple_c block is compiled with the C compiler it is given', async () => {
  const text = `evlm 1
model gain
  netlist
    REF = constant(y=r, value=2)
    K = simple_c(inputs={x: r}, outputs={y: o}, Ts=1e-4)
    P = probe(u=o, name='out')
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
  checks
    c1 = steady(out, min=5.99, max=6.01, after=2e-4)
  end

  \`\`\`c K
  y = 3.0f * x;
  \`\`\`
end
`;
  const r = await evlmSimulate({ text }, { run, compileC });
  assert.equal(r.passed, true, JSON.stringify(r.checks));
  // code not compiled yet (compiled modules are kept by their code): with no compiler, a clear error
  await assert.rejects(evlmSimulate({ text: text.replace('3.0f', '4.0f') }, { run }), /no C compiler/);
});

test('the AI Connection routes the .evlm tools and answers in the eevl-tools/1 envelope', async () => {
  const c = await runRequest({ tool: 'evlm.catalog', input: { type: 'capacitor' } });
  assert.equal(c.protocol, 'eevl-tools/1');
  assert.equal(c.ok, true);
  assert.equal(c.result.type, 'capacitor');
  const v = await runRequest({ tool: 'evlm.validate', input: { text: RC().replace('resistor(', 'resistr(') } });
  assert.equal(v.ok, false, 'a text with an error is not ok');
  assert.ok(v.result.problems.length);
  const e = await runRequest({ tool: 'evlm.validate', input: { text: RC(), extra: 1 } });
  assert.equal(e.ok, false);
  assert.match(e.error, /Invalid input fields: extra/);
  // the catalog's own examples run
  const catalog = JSON.parse(readFileSync(join(root, 'experiments/ai-connection/tools.json'), 'utf8'));
  for (const t of catalog.tools.filter((x) => x.id.startsWith('evlm.'))) {
    assert.equal(t.example.tool, t.id);
    const r = await evlmTool(t.id, t.example.input, { run });
    assert.ok(r.found !== false && r.ok !== false && r.passed !== false, `${t.id}: ${JSON.stringify(r).slice(0, 300)}`);
  }
});

test('the command line validates, simulates and fails on a broken check', () => {
  const f = (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; };
  const good = f('good.evlm', RC()), broken = f('broken.evlm', RC().replace('max=10.5', 'max=9')), bad = f('bad.evlm', RC().replace('resistor(', 'resistr('));
  const cli = (...args) => spawnSync(process.execPath, [join(root, 'scripts/evlm.mjs'), ...args], { encoding: 'utf8' });
  let r = cli('validate', good);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /good\.evlm: ok/);
  r = cli('validate', bad);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /bad\.evlm:9:10: error E101: Unknown component: resistr/);
  r = cli('check', good);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /good\.evlm:16: ✓ c1 Output settled/);
  assert.match(r.stdout, /2 of 2 checks passed/);
  r = cli('check', good, broken);
  assert.equal(r.status, 1, 'one broken check fails the command');
  assert.match(r.stdout, /broken\.evlm:17: ✗ c2: vout from 0 to 9\.9\d+ \(limit ≤ 9\)/);
  r = cli('check', good, '--param', 'Vin=12', '--lang', 'pt-BR');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /✓ c1 Output settled: vo de 11\.\d+ a 11\.\d+ \(limite 11\.76 a 12\.24\)/);
  r = cli('check', bad);
  assert.equal(r.status, 2, 'a model that cannot be simulated');
  r = cli('check', good, '--json');
  assert.deepEqual(JSON.parse(r.stdout.trim()).checks.map((x) => x.passed), [true, true]);
  r = cli('simulate', good, '--points', '3', '--signals', 'vout');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.t.length, 3);
  assert.equal(out.passed, true);
  r = cli('simulate', good, '--param', 'Vx=1');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Unknown parameter: Vx/);
  assert.equal(cli('frobnicate', good).status, 2);
  assert.equal(cli('check').status, 2);
  assert.equal(cli('check', join(dir, 'missing.evlm')).status, 2);
});
