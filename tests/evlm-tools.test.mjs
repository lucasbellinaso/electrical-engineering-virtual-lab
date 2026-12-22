// The .evlm tools of the AI Connection (evlm.catalog, evlm.validate, evlm.simulate; assets/js/evlm/tools.js) and the command line
// (scripts/evlm.mjs): they answer what the FastSim page answers, because they use its compiler, runner and check evaluator.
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

test('evlm.catalog: the components the FastSim runs, and one with its pins, arguments and a line to start from', () => {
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
  // the values go to the compiler: an unknown name or a wrong kind is a problem of the model, and nothing runs
  for (const [parameters, code] of [[{ Vx: 1 }, /Vx is not a parameter/], [{ Vin: 'a' }, /expects a number/]]) {
    const r = await evlmSimulate({ text: RC(), parameters }, { run: () => assert.fail('must not run') });
    assert.equal(r.ok, false);
    assert.ok(r.problems.some((p) => p.severity === 'error' && code.test(p.message)), JSON.stringify(r.problems));
  }
  await assert.rejects(evlmSimulate({ text: RC(), parameters: { Vin: { a: 1 } } }, { run }), /Invalid value for parameter Vin/);
  await assert.rejects(evlmSimulate({ text: RC(), parameters: { Vin: NaN } }, { run }), /Invalid value for parameter Vin/);
  await assert.rejects(evlmSimulate({ text: RC(), signals: ['nada'] }, { run }), /Unknown signals: nada/);
  await assert.rejects(evlmSimulate({ text: RC(), maxPoints: 1 }, { run }), /Invalid maxPoints/);
  // a model the FastSim cannot run is answered with its problems, not run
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
  assert.equal(r.status, 2, 'an unknown parameter: not simulated');
  assert.equal(JSON.parse(r.stdout).ok, false);
  r = cli('check', good, '--param', 'Vin=-1');
  assert.equal(r.status, 2, 'a value outside its limits (min=0): not simulated');
  assert.match(r.stdout, /Vin = -1 is outside its limits/);
  const none = f('none.evlm', RC().replace(/  checks\n[\s\S]*?  end\n/, ''));
  r = cli('check', none);
  assert.equal(r.status, 0, 'no checks is not a failure');
  assert.match(r.stdout, /none\.evlm: no checks/);
  assert.equal(cli('frobnicate', good).status, 2);
  assert.equal(cli('check').status, 2);
  assert.equal(cli('check', join(dir, 'missing.evlm')).status, 2);
});

const buck = readFileSync(join(root, 'docs/evlm/examples/buck_interleaved.evlm'), 'utf8');
const arms = (model) => ((model.netlist ?? model.diagram).components ?? []).filter((c) => c.type === 'switch').length / 2;

test('parameters go to the compiler: N = 6 builds six arms, and validation, requirements, variants and the run use the same values', async () => {
  // the run sees the model the compiler built with N = 6; a short stand-in run keeps the test fast (the structure is what is checked)
  let seen = null;
  const record = async (model, params) => { seen = { model, params }; return { t: Float64Array.from([0, 1]), signals: {}, times: {}, checks: [], output: [] }; };
  const six = await evlmSimulate({ text: buck, parameters: { N: 6 } }, { run: record });
  assert.equal(six.ok, true, JSON.stringify(six.problems));
  assert.equal(arms(seen.model), 6, 'six arms in the plant that runs');
  assert.equal(seen.params.N, 6, 'and N = 6 in its workspace');
  assert.equal(six.passed, null, 'no checks came back from this run: null, not true');
  await evlmSimulate({ text: buck }, { run: record });
  assert.equal(arms(seen.model), 4, 'the default stays 4');
  assert.deepEqual(evlmValidate({ text: buck, parameters: { N: 6 } }).parameters.find((p) => p.name === 'N'), { name: 'N', value: 6, min: 1, max: 12 });
  // invalid, fractional, outside the limits and violated requirements: problems with their codes, and nothing runs
  const refuse = async (parameters, codes) => {
    const r = await evlmSimulate({ text: buck, parameters }, { run: () => assert.fail(`must not run with ${JSON.stringify(parameters)}`) });
    assert.equal(r.ok, false, JSON.stringify(parameters));
    for (const code of codes) assert.ok(r.problems.some((p) => p.code === code && p.severity === 'error'), `${JSON.stringify(parameters)}: ${code} in ${JSON.stringify(r.problems.map((p) => p.code))}`);
    const v = evlmValidate({ text: buck, parameters });
    assert.equal(v.ok, false, 'evlm.validate says the same');
  };
  await refuse({ N: 2.5 }, ['E102']);
  await refuse({ N: 0 }, ['E115', 'E117']);
  await refuse({ N: 20 }, ['E117']);
  await refuse({ D: 1.5 }, ['E115', 'E117']);
  await refuse({ N: 'six' }, ['E117']);
  // the same through the command line, with a real run of the six arms
  const cli = spawnSync(process.execPath, [join(root, 'scripts/evlm.mjs'), 'validate', join(root, 'docs/evlm/examples/buck_interleaved.evlm'), '--param', 'N=2.5'], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stdout, /E102/);
});

test('text and true/false parameters: a variant chosen by its text, a flag, through the tools and the command line', async () => {
  const text = `evlm 1
model pick
  parameters
    level = param('low', choices=['low', 'high'])
    double = param(false)
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=1)
    AM = ammeter(p=a, n=b, i=i1)
    P = probe(u=i1, name='i')
  end
  variants level
    case 'low'
      netlist
        R1 = resistor(p=b, n=gnd, R=2)
      end
    case 'high'
      netlist
        R1 = resistor(p=b, n=gnd, R=0.5)
      end
  end
  simulation = transient(tStop=1e-4, dt=1e-6)
  checks
    c1 = expect(~double)
    c2 = expect(strcmp(level, 'low') || strcmp(level, 'high'))
  end
end
`;
  const at = async (parameters) => { const r = await evlmSimulate({ text, parameters, signals: ['i'], maxPoints: 2 }, { run }); assert.equal(r.ok, true, JSON.stringify(r.problems)); return r; };
  assert.ok(Math.abs((await at({})).signals.i[1] - 0.5) < 1e-9, 'low: 2 Ω');
  const high = await at({ level: 'high' });
  assert.ok(Math.abs(high.signals.i[1] - 2) < 1e-9, 'high: the other variant, 0.5 Ω');
  assert.equal(high.passed, true, JSON.stringify(high.checks));
  assert.equal(high.checks[1].passed, true, 'the text reaches the workspace as text (strcmp)');
  assert.equal((await at({ level: 'high', double: true })).passed, false, 'the flag reaches the run');
  const bad = await evlmSimulate({ text, parameters: { level: 'medium' } }, { run });
  assert.equal(bad.ok, false, 'a text outside the choices');
  const bool = await evlmSimulate({ text, parameters: { double: 1 } }, { run });
  assert.equal(bool.ok, false, 'a number for a true/false parameter');
  const p = join(dir, 'pick.evlm');
  writeFileSync(p, text);
  const cli = (...args) => spawnSync(process.execPath, [join(root, 'scripts/evlm.mjs'), ...args], { encoding: 'utf8' });
  let r = cli('simulate', p, '--param', 'level=high', '--signals', 'i', '--points', '2');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Math.abs(JSON.parse(r.stdout).signals.i[1] - 2) < 1e-9);
  r = cli('check', p, '--param', "level='high'", '--param', 'double=true');
  assert.equal(r.status, 1, r.stdout);
  r = cli('check', p, '--param', 'level=medium');
  assert.equal(r.status, 2);
});

test('settle(target=...) reaches every path: the tools, the command line and the check lines', async () => {
  const text = RC().replace("c2 = peak(vout, max=10.5)", "c2 = settle(vo, target=Vin, within=0.02, before=5e-3)");
  const r = await evlmSimulate({ text, maxPoints: 2 }, { run });
  const c2 = r.checks.find((x) => x.name === 'c2');
  assert.equal(c2.passed, true, c2.text);
  assert.equal(c2.limit.target, 10);
  assert.match(c2.text, /\(band ±2% of 10, limit ≤ 0\.005 s\)$/);
  const zero = await evlmSimulate({ text: text.replace('target=Vin', 'target=0'), maxPoints: 2 }, { run });
  assert.match(zero.checks.find((x) => x.name === 'c2').text, /absolute band ±0\.02 around 0/);
  assert.equal(evlmValidate({ text }).ok, true);
});

test('the checks read every recorded sample, whatever maxPoints returns', async () => {
  const a = await evlmSimulate({ text: RC(), maxPoints: 2 }, { run }), b = await evlmSimulate({ text: RC(), maxPoints: 5000 }, { run });
  assert.deepEqual(a.checks, b.checks);
  assert.equal(a.points.returned, 2);
  assert.ok(b.points.returned > 500);
});


test('evlm.catalog: os tipos com perfil unifilar trazem as portas de grupo e a nota de como escrever', async () => {
  const t = evlmCatalog({ type: 'transformer3ph' });
  assert.deepEqual(t.unifilar.ports.map((p) => [p.id, p.conductors ?? (p.neutral ? 'neutro' : '-')]), [['H', 'ABC'], ['Hn', 'neutro'], ['X', 'ABC'], ['Xn', 'neutro']]);
  assert.match(t.unifilar.note, /Grouped ports H, X/); assert.match(t.unifilar.note, /Ports Hn, Xn are ordinary scalar nets/); assert.match(t.unifilar.note, /bus\.A/);
  const r = evlmCatalog({ type: 'resistor3ph' });
  assert.deepEqual(r.unifilar.ports.map((p) => p.id), ['P']); assert.match(r.unifilar.note, /Grouped port P: .*P=bus stands for A=bus\.A, B=bus\.B, C=bus\.C/); assert.doesNotMatch(r.unifilar.note, /scalar/, 'o resistor não tem neutro');
  const v = evlmCatalog({ type: 'vsine3p' });
  assert.deepEqual(v.unifilar.ports.map((p) => p.id), ['S', 'Sn']); assert.match(v.unifilar.note, /Port Sn is an ordinary scalar net/);
  assert.equal(evlmCatalog({ type: 'resistor' }).unifilar, undefined, 'tipo sem perfil unifilar não ganha o campo');
  // o que o catálogo ensina é escrito de fato: valida, simula e dá uma tensão finita e não nula
  const text = 'evlm 1\nmodel m\n  netlist\n    VS = vsine3p(S=bus, Sn=gnd, view=uni, Vpk=311)\n    RL = resistor3ph(P=bus, R=10, view=uni)\n    VM = voltmeter(p=bus.A, grounded=1, output=1)\n    G = ground(p=gnd)\n  end\n  simulation = transient(tStop=0.02, dt=0.00002, decimation=1)\nend\n';
  const ok = evlmValidate({ text });
  assert.equal(ok.ok, true, JSON.stringify(ok.problems)); assert.equal(ok.canSimulate, true);
  const sim = await evlmSimulate({ text, maxPoints: 400 }, { run });
  assert.equal(sim.ok, true, JSON.stringify(sim).slice(0, 300));
  const names = Object.keys(sim.signals), peak = Math.max(...names.flatMap((n) => Array.from(sim.signals[n], Math.abs)));
  assert.ok(Number.isFinite(peak) && peak > 300 && peak < 330, `tensão de pico ${peak}`);
});
