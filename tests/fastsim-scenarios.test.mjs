// Scenarios (docs/FAST-SIM.md, "Cenários"): what each one holds, and their section of the .evlm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STOP_TIME, activeScenario, addScenario, changedFrom, complete, controlled, matches, releaseKey, removeScenario, renameScenario, sameValue, scenarioName, setSave, snapshot, twin, updateScenario, valuesOf } from '../assets/js/fastsim/scenarios.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { classifyChange } from '../assets/js/evlm/compile-fastsim.js';

const model = (p, tStop = 0.1) => ({ parameters: Object.fromEntries(Object.entries(p).map(([k, value]) => [k, { value }])), simulation: { tStop } });

test('values are compared as numbers when they are numbers, and texts and switches as written', () => {
  assert.ok(sameValue(1e-3, '0.001')); assert.ok(sameValue("'pi'", "'pi'")); assert.ok(sameValue([[1, 2]], '[1 2]')); assert.ok(sameValue(true, true));
  assert.ok(!sameValue(true, 1)); assert.ok(!sameValue("'pi'", "'mrac'")); assert.ok(!sameValue(undefined, 0)); assert.ok(!sameValue('', 0));
});

test('a scenario holds only what varies, and the others say the value they had when a new parameter starts to vary', () => {
  const first = snapshot(model({ G: 1000, L: 1, ctrl: "'pi'" }));
  let { scenarios, name } = addScenario([], { label: 'Sol pleno', current: first, base: first });
  assert.equal(name, 'sol_pleno'); assert.deepEqual(scenarios, [{ name: 'sol_pleno', label: 'Sol pleno', values: {} }]);
  const second = snapshot(model({ G: 50, L: 1, ctrl: "'pi'" }));
  ({ scenarios } = addScenario(scenarios, { label: 'Sombra', current: second, base: first }));
  assert.deepEqual(scenarios.map((s) => s.values), [{ G: 1000 }, { G: 50 }]);
  const third = snapshot(model({ G: 50, L: 1, ctrl: "'mrac'" }, 0.2));
  ({ scenarios } = addScenario(scenarios, { label: 'Sombra', current: third, base: second }));
  assert.deepEqual(scenarios.map(valuesOf), [{ ctrl: "'pi'", [STOP_TIME]: 0.1, G: 1000 }, { ctrl: "'pi'", [STOP_TIME]: 0.1, G: 50 }, { G: 50, ctrl: "'mrac'", [STOP_TIME]: 0.2 }]);
  assert.deepEqual(scenarios.map((s) => s.name), ['sol_pleno', 'sombra', 'sombra_2']);
  assert.deepEqual(controlled(scenarios).sort(), [STOP_TIME, 'G', 'ctrl'].sort());
  // a parameter no scenario sets is common to all: the model stays in its scenario
  const common = snapshot(model({ G: 50, L: 7, ctrl: "'mrac'" }, 0.2));
  assert.equal(activeScenario(scenarios, common).name, 'sombra_2'); assert.deepEqual(changedFrom(third, common), ['L']);
  assert.equal(activeScenario(scenarios, snapshot(model({ G: 49, L: 1, ctrl: "'mrac'" }, 0.2))), null);
});

test('update, rename, remove, stop varying, and two scenarios that say the same', () => {
  const a = snapshot(model({ G: 1, L: 1 })), b = snapshot(model({ G: 2, L: 1 })), c = snapshot(model({ G: 2, L: 5 }));
  let s = addScenario(addScenario([], { label: 'A', current: a, base: a }).scenarios, { label: 'B', current: b, base: a }).scenarios;
  s = updateScenario(s, 'b', { current: c, base: b });
  assert.deepEqual(s.map((x) => x.values), [{ L: 1, G: 1 }, { G: 2, L: 5 }]);
  assert.deepEqual(releaseKey(s, 'L').map((x) => x.values), [{ G: 1 }, { G: 2 }]);
  assert.equal(renameScenario(s, 'b', ' Novo ')[1].label, 'Novo'); assert.equal(renameScenario(s, 'b', 'Novo')[1].name, 'b');
  assert.deepEqual([setSave(s, 'a', true)[0].save, 'save' in setSave(setSave(s, 'a', true), 'a', false)[0], updateScenario(setSave(s, 'b', true), 'b', { current: c, base: c })[1].save], [true, false, true]);
  assert.deepEqual(removeScenario(s, 'a').map((x) => x.name), ['b']);
  assert.equal(twin(s, s[0]), null); const same = releaseKey(releaseKey(s, 'L'), 'G'); assert.equal(twin(same, same[1]).name, 'a');
  assert.ok(matches(s[1], c)); assert.equal(activeScenario(same, a, 'b').name, 'b', 'the one asked for, when several match');
  assert.deepEqual([scenarioName('5 kW, noite'), scenarioName('Ação'), scenarioName('***'), scenarioName('end', [], (n) => n === 'end')], ['c_5_kw_noite', 'acao', 'c', 'end_2']);
});

test('what a scenario of a file leaves out is the value of the model as it was written, whichever is opened first', () => {
  const written = snapshot(model({ G: 10, L: 2, n: 1 }, 0.001)), list = [{ name: 'sol', label: 'Sol', values: { G: 10 } }, { name: 'sombra', label: 'Sombra', values: { L: 9, gone: 1 }, tStop: 0.2, save: true }], all = complete(list, written);
  assert.deepEqual(all, [{ name: 'sol', label: 'Sol', values: { G: 10, L: 2 }, tStop: 0.001 }, { name: 'sombra', label: 'Sombra', values: { L: 9, gone: 1, G: 10 }, tStop: 0.2, save: true }]);
  assert.ok(!controlled(all).includes('n'), 'what no scenario sets is common to all'); assert.deepEqual(complete(all, written), all); assert.deepEqual(complete(undefined, written), []);
});

const TEXT = `evlm 1
model t
  parameters
    G = param(1000, unit='W/m2')   % sol
    ctrl = param('pi', choices=['pi', 'mrac'])
    on = param(true)
  end
  netlist
    S = ground(p=gnd)
    V = vdc(p=x, n=gnd, V=G)
    R1 = resistor(p=x, n=gnd, R=1)
  end
  simulation = transient(tStop=0.001, dt=1e-5)
end
`;
test('the section is written, read, changed one line at a time and taken out; it is not a change of the model that runs', () => {
  const doc = createEvlmDocument(TEXT), before = doc.view.ir, put = (scenarios) => { const m = structuredClone(doc.view.model); m.scenarios = scenarios; applyDiagram(doc, m, doc.view.viewRevision); };
  const list = [{ name: 'sol', label: 'Sol', values: { G: 1000, ctrl: "'pi'", on: true } }, { name: 'sombra', label: "Sombra d'água", values: { G: 50, ctrl: "'mrac'", on: false }, tStop: 0.2, save: true }];
  put(list);
  assert.match(doc.text, /sol = scenario\(label='Sol', values=\{G: 1000, ctrl: 'pi', on: true\}\)/);
  assert.match(doc.text, /tStop=0\.2, save=true\)/); assert.match(doc.text, /% sol/);
  assert.deepEqual(doc.view.problems.validation.filter((p) => p.code !== 'W201'), []); assert.ok(doc.view.canSimulate);
  assert.deepEqual(doc.view.model.scenarios, list); assert.equal(classifyChange(before, doc.view.ir).kind, 'graphic');
  assert.deepEqual(createEvlmDocument(printEvlmModel(doc.view.model).text).view.model.scenarios, list);
  put([list[0], { ...list[1], values: { ...list[1].values, G: 60 } }]);
  assert.equal(doc.view.model.scenarios[1].values.G, 60); assert.equal(doc.text.match(/= scenario\(/g).length, 2);
  put([list[1]]); assert.deepEqual(doc.view.model.scenarios.map((s) => s.name), ['sombra']);
  put([]); assert.equal(doc.view.model.scenarios, undefined);
});

test('a value that is not a literal is an error, and a name that is no parameter a warning', () => {
  const of = (line, extra = '') => createEvlmDocument(TEXT.replace('  netlist', `  scenarios\n    a = scenario(${line})\n  end\n  netlist`) + extra).view;
  const codes = (v) => v.problems.validation.filter((p) => p.code !== 'W201').map((p) => [p.code, p.severity]);
  assert.deepEqual(codes(of("label='A', values={G: 2*50}")), []); assert.equal(of('values={G: 2*50}').model.scenarios[0].values.G, 100);
  assert.deepEqual(codes(of('values={G: ctrl}')), [['E123', 'error']]);
  assert.deepEqual(codes(of('values=5')), [['E123', 'error']]); assert.deepEqual(codes(of('values={G: 1}, tStop=0')), [['E123', 'error']]);
  assert.deepEqual(codes(of('values={Gx: 1}')), [['W212', 'warning']]);
});

test('the output script gets the name of the scenario, and what it writes is answered as files', async () => {
  const { runModel, runScriptRole } = await import('../assets/js/fastsim/runner.js'), { makeLoader } = await import('./helpers/harness.mjs');
  const { mkdtempSync, rmSync } = await import('node:fs'), dir = mkdtempSync(`${(await import('node:os')).tmpdir()}/fs-scn-`), loader = makeLoader(dir);
  const post = "```evls post\nif isempty(scenario)\n  q = 1;\nelse\n  writematrix([1 2], [scenario '.csv']);\nend\n```\nend\n", m = createEvlmDocument(TEXT.replace(/end\n$/, post)).view.model;
  const params = { G: 1, ctrl: "'pi'", on: true };
  const named = await runModel(m, params, { loader, scenario: 'sombra' }), none = await runModel(m, params, { loader });
  assert.deepEqual(named.files, { 'sombra.csv': '1,2\n' }); assert.equal(none.files, undefined); assert.equal(none.postVars.q, 1);
  assert.deepEqual((await runScriptRole(m, 'post', params, { loader, result: named, scenario: 'de_novo' })).files, { 'de_novo.csv': '1,2\n' });
  rmSync(dir, { recursive: true, force: true });
});

test('a scenario has its own step and decimation, as it has its stop time', () => {
  const text = (kw) => `evlm 1\nmodel m\n  scenarios\n    a = scenario(label='A', values={}, ${kw})\n  end\n  netlist\n    G = ground(p=gnd)\n    V = vdc(p=x, n=gnd, V=1)\n    R = resistor(p=x, n=gnd, R=1)\n  end\n  simulation = transient(tStop=1, dt=1e-3, decimation=2)\nend\n`;
  const v = createEvlmDocument(text('tStop=5, dt=0.01, decimation=20')).view, [a] = v.model.scenarios;
  assert.deepEqual([a.tStop, a.dt, a.decimation], [5, 0.01, 20]); assert.match(printEvlmModel(v.model).text, /tStop=5, dt=0\.01, decimation=20/);
  const now = { parameters: {}, simulation: { tStop: 1, dt: 1e-3, decimation: 2 } }, all = complete([a, { name: 'b', label: 'B', values: {}, dt: 1e-4 }], snapshot(now));
  assert.deepEqual([all[1].tStop, all[1].dt, all[1].decimation], [1, 1e-4, 2], 'what it leaves out is the setting of the model'); assert.equal(activeScenario(all, snapshot(now)), null);
  for (const bad of ['dt=0', "dt='x'", 'decimation=1.5']) assert.ok(createEvlmDocument(text(bad)).view.problems.validation.some((p) => p.code === 'E123'), bad);
});

test('a parameter with the name of something every object has is a value as any other', () => {
  const src = (g) => `evlm 1\nmodel m\n  parameters\n    constructor = param(${g})\n    toString = param(1)\n  end\n  netlist\n    G = ground(p=gnd)\n    V = vdc(p=x, n=gnd, V=constructor)\n    R = resistor(p=x, n=gnd, R=toString)\n  end\nend\n`;
  const m = createEvlmDocument(src(5)).view.model; assert.ok(m && Object.hasOwn(m.parameters, 'constructor'), 'the language takes the name');
  const base = snapshot(m), now = { ...base, constructor: 7 }, one = addScenario([], { label: 'A', current: base, base }), two = addScenario(one.scenarios, { label: 'B', current: now, base });
  assert.deepEqual(two.scenarios.map((s) => Object.hasOwn(s.values, 'constructor') && Number(s.values.constructor)), [5, 7]);
  assert.deepEqual(setSave(two.scenarios, 'b', true)[1].values, two.scenarios[1].values); assert.equal(activeScenario(two.scenarios, now).name, 'b');
});
