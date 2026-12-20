// The parameter window of a block (docs/evlm/PLANO.md, step 7; docs/evlm/README.md, `parameters`): the fields of a submodel instance come
// from the `param(...)` of the submodel. Each kind of value gives its control; label, group, condition and range reach the inspector; a
// text parameter ('srf') reaches the run; and changing an instance's value changes the result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { paramControl, orderByGroup, valueOfText, rangeError, quote } from '../assets/js/fastsim/param-window.js';
import { whenActive } from '../assets/js/fastsim/param-when.js';
import { deriveSubSpec, createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { parseField } from '../assets/js/editor/view/inspector.js';
import { paramActiveByWhen } from '../assets/js/editor/document.js';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { makeLoader } from './helpers/harness.mjs';
import { evlmValidate, evlmSimulate } from '../assets/js/evlm/tools.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'evlm-param-window-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const TEXT = ({ inst = "method='dsogi', Kp=3", root = '' } = {}) => `evlm 1
model top
  parameters
    mode = param('fast', choices=['fast', 'slow'])${root}
  end
  netlist
    G = ground(p=gnd)
    X1 = stage(a=n1, ${inst})
    R1 = resistor(p=n1, n=gnd, R=2)
    AM = ammeter(p=n1, n=n2, i=i1)
    R2 = resistor(p=n2, n=gnd, R=1e9)
  end
  simulation = transient(tStop=1e-4, dt=1e-6)
  checks
    c1 = expect(strcmp(mode, 'fast'))
  end

  model stage
    ports
      a = electrical()
    end
    parameters
      show = param(true, label='Mostrar')
      Kp = param(177.7, unit='V', min=0, max=1000, when=method == 'srf', group='PI', label='Ganho')
      method = param('srf', choices=['srf', 'dsogi'], group='Método', label='Método')
      Ki = param(10, unit='V', group='PI', label='Ganho integral')
      K = param([1 2], label='Vetor')
      Tp = param(inherit, unit='s', label='Período')
    end
    netlist
      V = vdc(p=a, n=gnd, V=Kp)
    end
  end
end
`;

test('each kind of value gives its control, with label, group, condition and range', () => {
  assert.deepEqual(paramControl({ value: true, description: 'Mostrar' }), { type: 'boolean', default: true, label: 'Mostrar' });
  assert.deepEqual(paramControl({ value: "'srf'", choices: ['srf', 'dsogi'], group: 'Método', description: 'Método' }),
    { type: 'enum', options: ["'srf'", "'dsogi'"], optionLabels: { "'srf'": 'srf', "'dsogi'": 'dsogi' }, default: "'srf'", label: 'Método', group: 'Método' });
  assert.deepEqual(paramControl({ value: 177.7, unit: 'V', min: 0, max: 1000, when: "method == 'srf'", group: 'PI', description: 'Ganho' }),
    { type: 'string', default: '177.7', unit: 'V', range: { min: 0, max: 1000 }, label: 'Ganho', group: 'PI', whenExpr: "method == 'srf'" });
  assert.deepEqual(paramControl({ value: [[1, 2], [3, 4]] }), { type: 'string', default: '[1 2; 3 4]' });
  assert.deepEqual(paramControl({ value: 'inherit', unit: 's' }), { type: 'string', default: 'inherit', unit: 's' });
  assert.deepEqual(paramControl(5), { type: 'string', default: '5' });
  assert.equal(paramControl({ value: "'x'", choices: ['srf'] }).default, "'srf'", 'a value outside the choices takes the first');
  assert.equal(quote("it's"), "'it''s'");
  assert.deepEqual(orderByGroup(['a', 'b', 'c', 'd', 'e'], { a: { group: 'G1' }, b: {}, c: { group: 'G2' }, d: { group: 'G1' }, e: {} }), ['b', 'e', 'a', 'd', 'c']);
});

test('a condition is evaluated with the values in the window; one that cannot be read shows the field', () => {
  assert.equal(whenActive("method == 'srf'", { method: "'srf'" }), true);
  assert.equal(whenActive("method == 'srf'", { method: "'dsogi'" }), false);
  assert.equal(whenActive('show && Kp > 2', { show: true, Kp: '3' }), true);
  assert.equal(whenActive('show && Kp > 2', { show: false, Kp: '3' }), false);
  assert.equal(whenActive('Kp > 2', { Kp: '2*Kmax' }), true, 'an expression the window cannot evaluate: shown');
  assert.equal(whenActive('Kp >', {}), true, 'a condition that does not parse: shown');
  assert.equal(whenActive('', {}), true);
  assert.equal(valueOfText("'a''b'"), "a'b");
  assert.equal(valueOfText('false'), false);
  assert.equal(valueOfText('-1e3'), -1000);
  assert.equal(valueOfText('Vin'), undefined);
  assert.deepEqual(rangeError({ min: 0, max: 10 }, '11'), { key: 'inspector.aboveMax', params: { max: '10' } });
  assert.equal(rangeError({ min: 0, max: 10 }, '2*K'), null);
});

test('a submodel instance is drawn and inspected with the window its params describe', () => {
  const c = compileEvlm(TEXT(), { engine: FASTSIM_ENGINE, lang: 'en' });
  assert.ok(c.canSimulate, JSON.stringify(c.problems));
  const sub = c.model.submodels.stage;
  assert.deepEqual(sub.parameters.Kp, { value: 177.7, unit: 'V', description: 'Ganho', min: 0, max: 1000, group: 'PI', when: "method == 'srf'" });
  assert.equal(sub.parameters.method.value, "'srf'", 'a text stays in quotes: the run evaluates it');
  const spec = deriveSubSpec('stage', sub);
  assert.deepEqual(Object.keys(spec.params), ['show', 'K', 'Tp', 'Kp', 'Ki', 'method'], 'without a group first, then PI, then Método');
  assert.deepEqual(Object.fromEntries(Object.entries(spec.params).map(([k, p]) => [k, p.type])),
    { show: 'boolean', K: 'string', Tp: 'string', Kp: 'string', Ki: 'string', method: 'enum' });
  // the editor's registry takes the window's fields as they are
  const registry = createFastSimRegistry(c.model.submodels), d = registry.getType('sub.stage');
  assert.equal(d.params.Kp.label, 'Ganho');
  assert.equal(d.params.Kp.group, 'PI');
  assert.equal(d.params.Kp.whenExpr, "method == 'srf'");
  assert.deepEqual({ ...d.params.Kp.range }, { min: 0, max: 1000 });
  assert.deepEqual({ ...d.params.method.optionLabels }, { "'srf'": 'srf', "'dsogi'": 'dsogi' });
  assert.equal(paramActiveByWhen(d, {}, 'Kp'), true, 'the editor alone never hides it: the page evaluates the condition');
  // the inspector's field checks the range of a number and leaves an expression to the run
  assert.equal(parseField(d.params.Kp, '2000').key, 'inspector.aboveMax');
  assert.equal(parseField(d.params.Kp, '-1').key, 'inspector.belowMin');
  assert.deepEqual(parseField(d.params.Kp, '500'), { ok: true, value: '500' });
  assert.deepEqual(parseField(d.params.Kp, '2*Kmax'), { ok: true, value: '2*Kmax' });
  // the instance's own values: the text in quotes, the number as written
  const x1 = (c.model.diagram ?? c.model.netlist).components.find((x) => x.id === 'X1');
  assert.deepEqual(x1.params, { method: "'dsogi'", Kp: '3' });
});

test('text parameters reach the run, and changing an instance\'s value changes the result', async () => {
  const run = async (opts, params = {}) => {
    const c = compileEvlm(TEXT(opts), { engine: FASTSIM_ENGINE, lang: 'en' });
    assert.ok(c.canSimulate, JSON.stringify(c.problems));
    return runModel(c.model, params, { loader });
  };
  const a = await run();
  assert.equal(a.checks[0].passed, true, 'the root text parameter is text in the workspace (strcmp)');
  const x1 = a.instances.find((i) => i.tag === 'X1/');
  assert.equal(x1.vars.method, 'dsogi');
  assert.equal(x1.vars.Tp, 'inherit');
  assert.equal(x1.vars.show, 1);
  assert.deepEqual(x1.vars.K, [[1, 2]]);
  const iOf = (r) => r.signals.AM.at(-1);
  assert.ok(Math.abs(iOf(a) - 3 / 1e9) < 1e-15, `Kp=3 gives 3 V on the load: ${iOf(a)}`);
  const b = await run({ inst: "method='srf', Kp=7, show=false" });
  assert.ok(Math.abs(iOf(b) - 7 / 1e9) < 1e-15, 'Kp=7: the instance value reaches the block');
  assert.equal(b.instances.find((i) => i.tag === 'X1/').vars.show, 0);
  const c = await run({ inst: 'Kp=Kroot', root: '\n    Kroot = param(5)' }, { Kroot: 9 });
  assert.ok(Math.abs(iOf(c) - 9 / 1e9) < 1e-15, 'an instance value written with a root parameter follows the window');
  // a text given for the run (compileEvlm values, as evlm.simulate and the command line do) replaces the default in quotes
  const given = compileEvlm(TEXT(), { engine: FASTSIM_ENGINE, lang: 'en', values: { mode: 'slow' } });
  assert.ok(given.canSimulate, JSON.stringify(given.problems));
  assert.equal(given.model.parameters.mode.value, "'slow'");
  const g = await runModel(given.model, {}, { loader });
  assert.equal(g.checks[0].passed, false);
  assert.equal(g.initVars.mode, 'slow');
  const d = await run({}, { mode: "'slow'" });
  assert.equal(d.checks[0].passed, false, 'the window\'s value of a text parameter is the one the run uses');
});

const LIMITS = (inst, root = '') => `evlm 1
model top
  parameters
    Kbase = param(50)${root}
  end
  netlist
    G = ground(p=gnd)
    ${inst}
    R1 = resistor(p=n1, n=gnd, R=2)
  end
  simulation = transient(tStop=1e-5, dt=1e-6)

  model stage
    ports
      a = electrical()
    end
    parameters
      Kp = param(177.7, unit='V', min=0, max=Kmax)
      Kmax = param(1000)
      method = param('srf', choices=['srf', 'dsogi'])
    end
    netlist
      V = vdc(p=a, n=gnd, V=Kp)
      R = resistor(p=a, n=gnd, R=1)
    end
  end
end
`;
const errorsOf = (text, values) => compileEvlm(text, { engine: FASTSIM_ENGINE, lang: 'en', values }).problems.validation.filter((p) => p.severity === 'error').map((p) => `${p.code} ${p.line}: ${p.message}`);

test('an instance\'s value is checked against its submodel\'s min, max and choices after it is evaluated where it is written', () => {
  const one = (inst, values) => errorsOf(LIMITS(`X1 = stage(a=n1, ${inst})`), values);
  assert.deepEqual(one('Kp=2000'), ['E117 8: X1.Kp = 2000 is outside its limits (max = 1000).']);
  assert.deepEqual(one('Kp=-1'), ['E117 8: X1.Kp = -1 is outside its limits (min = 0).']);
  assert.deepEqual(one('Kp=Kbase*10'), [], '500: inside');
  assert.deepEqual(one('Kp=Kbase*10', { Kbase: 200 }), ['E117 8: X1.Kp = 2000 is outside its limits (max = 1000).'], 'the root parameter given for the run (compiler values): 2000');
  assert.deepEqual(errorsOf(LIMITS('X1 = stage(a=n1, Kp=Kbase*10)', '\n    Kbase2 = param(2100)').replace('Kp=Kbase*10', 'Kp=Kbase2*10')), ['E117 9: X1.Kp = 21000 is outside its limits (max = 1000).'], 'a root expression');
  assert.deepEqual(one("method='abc'"), ['E106 8: abc is not an option of X1.method: use srf, dsogi.']);
  assert.deepEqual(one("method='dsogi', Kp=1000"), [], 'the limit itself is inside');
  // an array: each instance with its own value, the one outside named
  const arr = errorsOf(LIMITS('for k = 1:3\n      X(k) = stage(a=n1, Kp=k*400)\n    end', '\n    Nx = param(3, structural=true)'));
  assert.deepEqual(arr, ['E117 10: X(3).Kp = 1200 is outside its limits (max = 1000).']);
});

test('the limit check is the compiler\'s: the page, the AI Connection and the command line give the same problem, and the text keeps the expression', async () => {
  const text = LIMITS('X1 = stage(a=n1, Kp=Kbase*10)');
  // the page: the document's view with the values of the window
  const doc = createEvlmDocument(text, { lang: 'en' });
  assert.equal(doc.view.canSimulate, true, 'Kbase = 50: 500 is inside');
  const page = compileEvlm(text, { engine: FASTSIM_ENGINE, lang: 'en', values: { Kbase: 200 } });
  assert.equal(page.canSimulate, false);
  const ai = await evlmSimulate({ text, parameters: { Kbase: 200 } }, { run: () => assert.fail('must not run') });
  assert.equal(ai.ok, false);
  const msg = 'X1.Kp = 2000 is outside its limits (max = 1000).';
  assert.ok(ai.problems.some((p) => p.message === msg));
  assert.ok(evlmValidate({ text, parameters: { Kbase: 200 } }).problems.some((p) => p.message === msg));
  assert.ok(page.problems.validation.some((p) => p.message === msg));
  const root = fileURLToPath(new URL('..', import.meta.url)), f = join(dir, 'limits.evlm');
  writeFileSync(f, text);
  const cli = spawnSync(process.execPath, [join(root, 'scripts/evlm.mjs'), 'validate', f, '--param', 'Kbase=200'], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.ok(cli.stdout.includes(msg), cli.stdout);
  assert.equal(spawnSync(process.execPath, [join(root, 'scripts/evlm.mjs'), 'validate', f], { encoding: 'utf8' }).status, 0);
  // the document keeps what was written: the instance's expression, not its value
  assert.match(doc.text, /X1 = stage\(a=n1, Kp=Kbase\*10\)/);
  assert.equal((page.model.diagram ?? page.model.netlist).components.find((c) => c.id === 'X1').params.Kp, 'Kbase*10');
});

