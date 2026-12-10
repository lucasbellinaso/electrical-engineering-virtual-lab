import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {messages, templates, patterns} from '../assets/js/legacy-locales/fet-amp.js';
import {messages as bjtMessages, templates as bjtTemplates} from '../assets/js/legacy-locales/bjt-amp.js';
import {translateText, templateKey} from '../assets/js/legacy-i18n.js';
import {referenceBias, referenceDrainCurrent, referenceSmallSignal} from './helpers/fet-amp-reference.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const app = await read('simulators/analog-electronics/fet-amp/app.html');

// The supplied file stays untouched, so the engine is evaluated straight from its inline script.
// Only the marked pure block (DC bias, small-signal model, square-law waveforms, swing) is run.
const start = app.indexOf('/*ENGINE-BEGIN*/');
const end = app.indexOf('/*ENGINE-END*/');
assert.ok(start > 0 && end > start, 'engine markers must exist in app.html');
const ENG = runInNewContext(`${app.slice(start + '/*ENGINE-BEGIN*/'.length, end)}\nENG;`, {Math, Number, Infinity, isFinite});

const base = {topo: 'self', dev: 'jfet', ch: 'n', VDD: 24, VGG: 1.5, RG: 1e6, R1: 2.2e6, R2: 330e3, RD: 2.2e3, RS: 680, CS: true,
  load: false, RO: 10e3, Rs: 0, IDSS: 10e-3, VP: 4, k: 0.3e-3, VT: 3, rdMode: 'inf', rd: 50e3, yos: 25e-6, lam: 0.01, amp: 0.01, f: 1000};
const near = (actual, expected, message, rel = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= rel * Math.max(1, Math.abs(expected)), `${message}: ${actual} != ${expected}`);

// Boylestad & Nashelsky bias examples (JFET self-bias and divider, depletion MOSFET divider, enhancement MOSFET divider).
// The book reads the Q point from graphs and rounds, so the published values are loose checks; the reference helper is exact.
const cases = [
  {name: 'JFET fixed bias', p: {topo: 'fixed', VDD: 14, VGG: 1.5, RD: 1.8e3, IDSS: 12e-3, VP: 4}, ID: 4.69e-3, VGS: -1.5, VDS: 5.56},
  {name: 'JFET self-bias', p: {topo: 'self', VDD: 20, RD: 3.3e3, RS: 1e3, IDSS: 8e-3, VP: 6}, ID: 2.6e-3, VGS: -2.6, VDS: 8.82},
  {name: 'JFET voltage divider', p: {topo: 'divider', VDD: 16, R1: 2.1e6, R2: 270e3, RD: 2.4e3, RS: 1.5e3, IDSS: 8e-3, VP: 4}, ID: 2.4e-3, VGS: -1.8, VDS: 6.64},
  {name: 'depletion MOSFET voltage divider', p: {topo: 'divider', dev: 'dmos', VDD: 18, R1: 110e6, R2: 10e6, RD: 1.8e3, RS: 750, IDSS: 6e-3, VP: 3}, ID: 3.1e-3, VGS: -0.8, VDS: 10.1},
  {name: 'enhancement MOSFET voltage divider', p: {topo: 'divider', dev: 'emos', VDD: 40, R1: 22e6, R2: 18e6, RD: 3e3, RS: 820, k: 0.12e-3, VT: 5}, ID: 6.7e-3, VGS: 12.5, VDS: 14.4}
];

test('DC bias matches the device equations and the published example values', () => {
  for (const c of cases) {
    const p = {...base, ...c.p};
    const q = ENG.dc(p), ref = referenceBias(p);
    assert.equal(q.region, 'sat', c.name);
    for (const key of ['VG', 'ID', 'VGS', 'VS', 'VD', 'VDS']) near(q[key], ref[key], `${c.name} ${key}`, 1e-7);
    near(q.ID, referenceDrainCurrent(p, q.VGS), `${c.name} ID on the device curve`, 1e-7);
    assert.ok(Math.abs(q.ID - c.ID) / c.ID < 0.03, `${c.name}: ID ${q.ID} vs book ${c.ID}`);
    assert.ok(Math.abs(q.VGS - c.VGS) < 0.05, `${c.name}: VGS ${q.VGS} vs book ${c.VGS}`);
    assert.ok(Math.abs(q.VDS - c.VDS) < 0.15, `${c.name}: VDS ${q.VDS} vs book ${c.VDS}`);
  }
});

test('the quadratic of the self-bias loop keeps only the physical root', () => {
  const p = {...base, topo: 'self', RS: 1e3, IDSS: 8e-3, VP: 6}, q = ENG.dc(p);
  const root = q.r2;
  assert.ok(Number.isFinite(root) && root > q.ID, 'the discarded root is the larger one');
  assert.ok(q.VG - root * q.RSdc < q.Vt, 'the discarded root has |VGS| beyond |VP| (cutoff)');
  near(q.qa * q.ID ** 2 + q.qb * q.ID + q.qc, 0, 'ID solves the quadratic', 1e-9);
});

test('operating region: cutoff, ohmic region and a self-biased enhancement MOSFET', () => {
  const cut = ENG.dc({...base, topo: 'fixed', VGG: 5});
  assert.equal(cut.region, 'cutoff');
  assert.equal(cut.ID, 0);
  assert.equal(ENG.ac({...base, topo: 'fixed', VGG: 5}, cut), null, 'no small-signal model outside saturation');
  const ohmic = {...base, topo: 'fixed', VGG: 0, RD: 10e3}, q = ENG.dc(ohmic);
  assert.equal(q.region, 'ohmic');
  assert.equal(ENG.ac(ohmic, q), null);
  assert.ok(q.IDa < q.ID, 'the full square law gives a smaller current in the ohmic region');
  const emos = ENG.dc({...base, topo: 'self', dev: 'emos'});
  assert.equal(emos.region, 'cutoff', 'VGS = −ID·RS never reaches VT > 0');
});

test('JFET gate forward bias is flagged', () => {
  const q = ENG.dc({...base, topo: 'fixed', VGG: -0.5});
  assert.equal(q.gateFwd, true);
  assert.equal(ENG.dc({...base, topo: 'fixed', dev: 'dmos', VGG: -0.5}).gateFwd, false, 'a depletion MOSFET may run with VGS > 0');
});

test('small-signal gm and rd model matches the textbook closed forms for every topology', () => {
  const variants = [
    {topo: 'fixed', rdMode: 'yos'}, {topo: 'self', CS: true}, {topo: 'self', CS: false}, {topo: 'self', CS: false, rdMode: 'val', load: true},
    {topo: 'divider', CS: true, load: true, rdMode: 'lam'}, {topo: 'divider', CS: false, rdMode: 'yos'},
    {topo: 'divider', dev: 'dmos', R1: 10e6, R2: 1e6, RD: 1.8e3, RS: 750, IDSS: 6e-3, VP: 3, CS: false, rdMode: 'val'},
    {topo: 'divider', dev: 'emos', R1: 10e6, R2: 6.8e6, RD: 2.2e3, RS: 1e3, CS: true, rdMode: 'lam', lam: 0.02}
  ];
  for (const v of variants) {
    const p = {...base, ...v}, q = ENG.dc(p), a = ENG.ac(p, q), ref = referenceSmallSignal(p, q);
    const label = JSON.stringify(v);
    assert.equal(q.region, 'sat', label);
    for (const key of ['gm', 'Zi', 'Zo', 'Av']) near(a[key], ref[key], `${label} ${key}`, 1e-7);
    if (Number.isFinite(ref.rd)) near(a.rd, ref.rd, `${label} rd`, 1e-9);
    assert.ok(a.Av < 0, `${label}: common source inverts`);
    near(a.Avs, a.Av * a.Zi / (a.Zi + p.Rs), `${label} Avs`);
    near(ENG.acNodal(p, q, a).Av, a.Av, `${label} nodal check`, 1e-7);
  }
});

test('published small-signal result: unbypassed self-bias with yos', () => {
  const p = {...base, topo: 'self', VDD: 20, RD: 3.3e3, RS: 1e3, CS: false, IDSS: 8e-3, VP: 6, rdMode: 'yos', yos: 20e-6};
  const q = ENG.dc(p), a = ENG.ac(p, q);
  assert.ok(Math.abs(a.Av - -1.92) < 0.01, `Av ${a.Av}`);
  assert.ok(Math.abs(a.gm - 1.51e-3) < 0.02e-3, `gm ${a.gm}`);
});

test('large-signal square-law waveform agrees with the linear gain for a small input and starts at the Q point', () => {
  for (const v of [{topo: 'fixed'}, {topo: 'self', CS: true}, {topo: 'self', CS: false, rdMode: 'val'}, {topo: 'divider', load: true, Rs: 10e3}]) {
    const p = {...base, ...v, amp: 1e-4}, q = ENG.dc(p), a = ENG.ac(p, q);
    const w = ENG.largeSignal(p, q, a, {amp: p.amp, f: 1000, N: 240, periods: 2});
    const label = JSON.stringify(v);
    assert.ok(Math.abs(w.vo[0]) < 1e-6, `${label}: vo starts at the Q point`);
    const peak = Math.max(...w.vo.map(Math.abs));
    assert.ok(Math.abs(peak / (Math.abs(a.Avs) * p.amp) - 1) < 0.03, `${label}: simulated ${peak} vs linear ${Math.abs(a.Avs) * p.amp}`);
    assert.ok(w.vo.every(Number.isFinite) && w.id.every(i => Number.isFinite(i) && i >= -1e-9), `${label}: finite, non-negative iD`);
  }
});

test('swing: the symmetric limit is the smaller of the distances to the ohmic region and to cutoff on the AC load line', () => {
  const p = {...base, topo: 'divider', CS: true, load: true}, q = ENG.dc(p), a = ENG.ac(p, q), s = ENG.swing(p, q, a);
  near(s.toCut, q.ID * a.Rac, 'to cutoff');
  near(s.vdsMax, Math.min(s.toOhm, s.toCut), 'symmetric swing');
  const VDS = s.VDSohm, ID = q.ID + s.toOhm / a.Rac;
  near(VDS, Math.sqrt(ID / q.k), 'the ohmic limit sits on the vDS = vGS − Vt boundary', 1e-6);
});

test('the integrated app has no external runtime dependency and is available offline', async () => {
  // The only absolute URLs are the SVG namespace and the user-triggered "Open in Falstad" link.
  const urls = [...app.matchAll(/https?:\/\/[^\s"'`)]+/g)].map(m => m[0]);
  assert.deepEqual([...new Set(urls)].sort(), ['http://www.w3.org/2000/svg', 'https://www.falstad.com/circuit/circuitjs.html?cct='].sort());
  assert.equal(/<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)=["']?https?:/i.test(app), false, 'no external resource tags');
  assert.equal(/\bfetch\(|XMLHttpRequest|googleapis|gstatic|@import/i.test(app), false, 'no network requests');
  const catalog = JSON.parse(await read('data/simulators.json'));
  const entry = catalog.find(item => item.id === 'fet-amp');
  assert.ok(entry, 'fet-amp is registered in the catalog');
  assert.equal(entry.category, 'analog-electronics');
  assert.deepEqual(entry.languages, ['pt-BR', 'en', 'es']);
  assert.deepEqual(entry.authors, ['Renan Rodrigo Duarte']);
  assert.match(entry.references[0].title.en, /^BOYLESTAD/);
  const lab = catalog.find(item => item.id === 'fet-lab');
  for (const language of ['en', 'pt-BR', 'es']) assert.notEqual(entry.title[language], lab.title[language], 'distinct from the FET lab');
  const worker = await read('service-worker.js');
  assert.ok(worker.includes(`'${entry.thumbnail}'`), 'catalog thumbnail is precached by the service worker');
  assert.ok(worker.includes(`'assets/js/legacy-locales/fet-amp.js'`), 'translation dictionary is precached');
  const manifest = JSON.parse(await read('data/offline-manifest.json'));
  const files = manifest.simulators['fet-amp'].files;
  assert.ok(files.includes('assets/js/legacy-locales/fet-amp.js'));
  assert.ok(files.includes('simulators/analog-electronics/fet-amp/app.html'));
});

test('translation dictionary: every entry has English and Spanish text, templates keep the number slots, no overlap with bjt-amp', () => {
  assert.ok(Object.keys(messages).length > 200);
  assert.ok(Object.keys(templates).length > 100);
  assert.equal(patterns.length, 0);
  for (const [key, values] of Object.entries(messages)) {
    assert.ok(key.trim() && !/\d/.test(key), `exact key without digits: ${JSON.stringify(key)}`);
    assert.equal(values.length, 2, key);
    for (const value of values) assert.ok(typeof value === 'string' && value.trim(), `empty translation for ${JSON.stringify(key)}`);
    assert.equal(bjtMessages[key], undefined, `already in bjt-amp: ${JSON.stringify(key)}`);
  }
  for (const [key, values] of Object.entries(templates)) {
    assert.ok(key.includes('#') && !/\d/.test(key), `template key: ${JSON.stringify(key)}`);
    assert.equal(templateKey(key.replaceAll('#', '7')).key, key, `round trip ${key}`);
    for (const value of values) assert.equal(value.split('#').length, key.split('#').length, `number slots in ${JSON.stringify(value)}`);
    assert.equal(bjtTemplates[key], undefined, `already in bjt-amp: ${JSON.stringify(key)}`);
  }
});

test('static labels, computed captions and canvas labels are translated, keeping the numbers', () => {
  const expected = [
    ['Amplificadores com FET', 'FET Amplifiers', 'Amplificadores con FET'],
    ['Autopolarização', 'Self-bias', 'Autopolarización'],
    ['Tensão de pinch-off VP', 'Pinch-off voltage VP', 'Tensión de estrangulamiento VP'],
    ['Curva de transferência com a reta de polarização', 'Transfer curve with the bias line', 'Curva de transferencia con la recta de polarización'],
    ['Transistor na região ôhmica', 'Transistor in the ohmic region', 'Transistor en la región óhmica'],
    ['3. Ponto Q pelo método gráfico', '3. Q-point by the graphical method', '3. Punto Q por el método gráfico'],
    ['4. Ponto Q pelo método matemático (equação de 2º grau)', '4. Q-point by the mathematical method (degree-2 equation)', '4. Punto Q por el método matemático (ecuación de 2.º grado)'],
    ['= 3,3 mS. Com v', '= 3,3 mS. With v', '= 3,3 mS. Con v']
  ];
  for (const [pt, en, es] of expected) {
    assert.equal(translateText(pt, 'en'), en, pt);
    assert.equal(translateText(pt, 'es'), es, pt);
    assert.equal(translateText(pt, 'pt-BR'), pt);
  }
});

test('embedded in the site, the app hides its own theme button and follows the page data-theme', () => {
  const start = app.indexOf("host=window.parent.document.documentElement");
  assert.ok(start > 0, 'same-origin parent lookup');
  const block = app.slice(start, start + 600);
  assert.match(block, /\$\('bTheme'\)\.style\.display='none'/);
  assert.match(block, /attributeFilter:\['data-theme'\]/);
});

test('the wrapper keeps the contributed-app notice and declares the three catalog languages', async () => {
  const wrapper = await read('simulators/analog-electronics/fet-amp/index.html');
  assert.ok(wrapper.includes('assets/js/legacy-i18n.js'));
  assert.ok(wrapper.includes('data-simulator="fet-amp"'));
  assert.ok(wrapper.includes('data-i18n="contributedNotice"'));
  assert.ok(wrapper.includes('data-i18n-html="fetAmpLimitations"'));
  assert.ok(wrapper.includes('src="./app.html"'));
  for (const language of ['en', 'pt-BR', 'es']) {
    const locale = JSON.parse(await read(`locales/${language}.json`));
    assert.ok(locale.contributedNotice && locale.fetAmpLimitations, language);
    assert.ok(locale.fetAmpLimitations.includes('g<sub>m</sub>'), language);
  }
});
