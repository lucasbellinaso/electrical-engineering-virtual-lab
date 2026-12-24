// The version a model or a paper names (assets/js/eevl-version.js) and its record in the text: `tested = eevl(version=..., date=...)`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EEVL_RELEASES, EEVL_VERSION, EEVL_VERSION_DOI, compareVersions, localDay, otherVersion, testedLabel, testedNow } from '../assets/js/eevl-version.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { classifyChange } from '../assets/js/evlm/compile-fastsim.js';
import { DEFAULT_SIM } from '../assets/js/fastsim/model.js';

const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const MODEL = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV = vdc(p=x, n=gnd, V=1)   % fonte\nR1 = resistor(p=x, n=gnd, R=1)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nend\n`;

test('one number: the page, package.json and the DOI of that release in the README', () => {
  assert.equal(EEVL_VERSION, JSON.parse(file('package.json')).version);
  assert.ok(file('README.md').includes(`[v${EEVL_VERSION}](https://doi.org/${EEVL_VERSION_DOI})`));
});

test('the day is the one where the person is, and the label says version and day', () => {
  const now = new Date(2026, 11, 3, 23, 50);
  assert.equal(localDay(now), '2026-12-03');
  assert.equal(testedLabel(testedNow(now)), `${EEVL_VERSION} (2026-12-03)`);
  assert.deepEqual([testedLabel(undefined), testedLabel({}), testedLabel({ version: '0.9' })], ['', '', '0.9']);
});

test('recorded in the text with every run setting, read again, replaced by a new record, and nothing else changes', () => {
  const doc = createEvlmDocument(MODEL), record = (date) => {
    const m = structuredClone(doc.view.model); m.tested = { version: '1.0.0', date }; m.simulation = { ...DEFAULT_SIM, ...m.simulation };
    applyDiagram(doc, m, doc.view.viewRevision);
  };
  const before = doc.view;
  record('2026-12-23');
  assert.match(doc.text, /^ *tested = eevl\(version='1\.0\.0', date='2026-12-23'\)$/m); assert.match(doc.text, /% fonte/);
  assert.deepEqual(doc.view.problems, before.problems);
  assert.deepEqual(doc.view.model.tested, { version: '1.0.0', date: '2026-12-23' });
  assert.deepEqual(Object.keys(DEFAULT_SIM).filter((k) => !(k in doc.view.model.simulation)), []);
  assert.deepEqual([doc.view.model.simulation.tStop, doc.view.model.simulation.dt], [1e-3, 1e-5]);
  const first = doc.view.ir;
  record('2027-01-05');
  assert.equal(doc.text.match(/tested =/g).length, 1); assert.equal(doc.view.model.tested.date, '2027-01-05');
  assert.equal(classifyChange(first, doc.view.ir).kind, 'graphic', 'the record is information, not a change of the model');
  assert.deepEqual(createEvlmDocument(printEvlmModel(doc.view.model).text).view.model.tested, doc.view.model.tested);
  assert.ok(!printEvlmModel(before.model).text.includes('tested'));
});

test('a model tested with another version: it opens there, only its files are kept, the page is old, or nobody knows it', () => {
  assert.deepEqual([EEVL_RELEASES.at(-1).version, EEVL_RELEASES.at(-1).doi], [EEVL_VERSION, EEVL_VERSION_DOI]);
  const releases = [{ version: '1.0.0', doi: '10.5281/zenodo.1', url: '' }, { version: '1.1.0', doi: '10.5281/zenodo.2', url: 'https://x.org/1.1.0/' }, { version: '2.0.0', doi: '10.5281/zenodo.3', url: '' }], of = (v) => otherVersion(v, { current: '2.0.0', releases });
  assert.deepEqual([of('2.0.0'), of(undefined)], [null, null]); assert.deepEqual(['1.0.0', '1.1.0', '2.0.1', '0.9.0', 'beta'].map((v) => of(v).kind), ['archived', 'open', 'newer', 'unknown', 'unknown']); assert.equal(of('1.1.0').url, 'https://x.org/1.1.0/');
  assert.ok(compareVersions('1.10.0', '1.9.3') > 0); assert.equal(compareVersions('1.0', '1.0.0'), 0); assert.ok(Number.isNaN(compareVersions('x', '1.0.0')));
});
