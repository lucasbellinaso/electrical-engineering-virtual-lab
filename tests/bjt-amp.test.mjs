import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {messages, templates, patterns} from '../assets/js/legacy-locales/bjt-amp.js';
import {translateText, templateKey} from '../assets/js/legacy-i18n.js';
import {referenceBias, referenceSmallSignal} from './helpers/bjt-amp-reference.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const app = await read('simulators/analog-electronics/bjt-amp/app.html');

// The supplied file stays untouched, so the engine is evaluated straight from its inline script.
// Only the marked pure block (DC bias, r_e small-signal model, Ebers-Moll waveforms, swing) is run.
const start = app.indexOf('/*ENGINE-BEGIN*/');
const end = app.indexOf('/*ENGINE-END*/');
assert.ok(start > 0 && end > start, 'engine markers must exist in app.html');
const ENG = runInNewContext(`${app.slice(start + '/*ENGINE-BEGIN*/'.length, end)}\nENG;`, {Math, Number, Infinity, isFinite});

const VT = 0.026;
const base = {VCC: 20, RB: 470e3, R1: 56e3, R2: 8.2e3, RF: 250e3, RC: 2.2e3, RE: 560, CE: false, load: false, RO: 1e3, Rs: 0,
  beta: 120, VBE: 0.7, roMode: 'inf', ro: 50e3, VA: 100, VT, VCEsat: 0.2, amp: 0.001, f: 1000, approx: false, type: 'npn'};
const near = (actual, expected, message, rel = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= rel * Math.max(1, Math.abs(expected)), `${message}: ${actual} != ${expected}`);

// Boylestad & Nashelsky (11th ed., chapter 4) bias examples. The book rounds intermediate values and sometimes uses
// IC ≅ IE, so the published IB (1 %) and VCE (0.15 V) are loose checks; the reference helper is exact.
const cases = [
  {name: 'fixed bias', p: {topo: 'fixed', VCC: 12, RB: 240e3, RC: 2.2e3, beta: 50}, IB: 47.083e-6, VCE: 6.8},
  {name: 'emitter-stabilized', p: {topo: 'emitter', VCC: 20, RB: 430e3, RC: 2e3, RE: 1e3, beta: 50}, IB: 40.1e-6, VCE: 13.94},
  {name: 'voltage divider', p: {topo: 'divider', VCC: 22, R1: 39e3, R2: 3.9e3, RC: 10e3, RE: 1.5e3, beta: 100}, IB: 8.38e-6, VCE: 12.22},
  {name: 'collector feedback', p: {topo: 'feedback', VCC: 10, RF: 250e3, RC: 4.7e3, RE: 1.2e3, beta: 90}, IB: 11.9e-6, VCE: 3.69}
];

test('DC bias matches the textbook equations and the published example values', () => {
  for (const c of cases) {
    const p = {...base, ...c.p};
    const q = ENG.dc(p), ref = referenceBias(p);
    assert.equal(q.region, 'active', c.name);
    for (const key of ['IB', 'IC', 'IE', 'VCE']) near(q[key], ref[key], `${c.name} ${key}`);
    near(q.IE, q.IB + q.IC, `${c.name} KCL IE = IB + IC`);
    near(q.IC, p.beta * q.IB, `${c.name} IC = βIB`);
    assert.ok(Math.abs(q.IB - c.IB) / c.IB < 0.01, `${c.name}: IB ${q.IB} vs book ${c.IB}`);
    assert.ok(Math.abs(q.VCE - c.VCE) < 0.15, `${c.name}: VCE ${q.VCE} vs book ${c.VCE}`);
    if (p.topo === 'divider') { near(q.ETh, ref.ETh, 'ETh'); near(q.RTh, ref.RTh, 'RTh'); }
  }
});

test('operating region: cutoff without base drive and saturation when the output loop cannot hold VCE', () => {
  const cut = ENG.dc({...base, topo: 'divider', R1: 1e6, R2: 1e3});
  assert.equal(cut.region, 'cutoff');
  assert.equal(cut.IC, 0);
  assert.equal(ENG.ac({...base}, cut), null, 'no r_e model outside the active region');
  const sat = ENG.dc({...base, topo: 'fixed', RB: 20e3});
  assert.equal(sat.region, 'sat');
  assert.equal(ENG.ac({...base, topo: 'fixed', RB: 20e3}, sat), null);
  assert.equal(ENG.swing(base, sat, null), null);
});

test('small-signal r_e model (ro → ∞) matches the textbook closed forms for every topology', () => {
  const variants = [
    {topo: 'fixed'}, {topo: 'emitter', CE: true}, {topo: 'emitter', CE: false}, {topo: 'emitter', CE: false, load: true},
    {topo: 'divider', CE: true, load: true}, {topo: 'divider', CE: false}, {topo: 'feedback', CE: true}, {topo: 'feedback', CE: true, load: true, RO: 10e3}
  ];
  for (const v of variants) {
    const p = {...base, ...v}, q = ENG.dc(p), a = ENG.ac(p, q), ref = referenceSmallSignal(p, q.IE);
    const label = JSON.stringify(v);
    near(a.re, ref.re, `${label} re`);
    near(a.bre, (p.beta + 1) * ref.re, `${label} (β + 1)re`);
    for (const key of ['Zi', 'Zo', 'Av']) near(a[key], ref[key], `${label} ${key}`, 1e-7);
    assert.ok(a.Av < 0, `${label}: common emitter inverts`);
    near(a.Avs, a.Av * a.Zi / (a.Zi + p.Rs), `${label} Avs`);
    if (p.topo !== 'feedback') {
      const closed = ENG.acClosed(p, q, a);
      for (const key of ['Zi', 'Zo', 'Av']) near(closed[key], a[key], `${label} closed-form ${key}`, 1e-7);
    }
  }
});

test('finite ro: closed forms agree with the nodal solution and the gain magnitude drops', () => {
  for (const topo of ['fixed', 'emitter', 'divider']) for (const CE of [true, false]) for (const roMode of ['val', 'va']) {
    const p = {...base, topo, CE, roMode, load: true, RO: 4.7e3}, q = ENG.dc(p), a = ENG.ac(p, q), c = ENG.acClosed(p, q, a);
    const ideal = ENG.ac({...p, roMode: 'inf'}, q);
    for (const key of ['Zi', 'Zo', 'Av', 'Ai']) near(c[key], a[key], `${topo} CE=${CE} ${roMode} ${key}`, 1e-7);
    assert.ok(Math.abs(a.Av) <= Math.abs(ideal.Av) + 1e-12, `${topo} CE=${CE} ${roMode}: |Av| with ro`);
    if (roMode === 'va') near(a.ro, p.VA / q.IC, 'ro = VA/ICQ');
  }
});

test('large-signal Ebers-Moll waveform agrees with the linear gain for a small input and starts at the Q point', () => {
  for (const topo of ['fixed', 'emitter', 'divider', 'feedback']) {
    const p = {...base, topo, CE: topo !== 'fixed', amp: 1e-4}, q = ENG.dc(p), a = ENG.ac(p, q);
    const w = ENG.largeSignal(p, q, a, {amp: p.amp, f: 1000, N: 240, periods: 2});
    near(w.vc[0], q.VC, `${topo} VC at t = 0`, 1e-6);
    const peak = Math.max(...w.vo.map(Math.abs));
    assert.ok(Math.abs(peak / (Math.abs(a.Avs) * p.amp) - 1) < 0.03, `${topo}: simulated ${peak} vs linear ${Math.abs(a.Avs) * p.amp}`);
    assert.ok(w.vo.every(Number.isFinite) && w.ic.every(i => Number.isFinite(i) && i >= -1e-9), `${topo}: finite, non-negative iC`);
  }
});

test('swing: the symmetric limit is the smaller of the distances to saturation and to cutoff on the AC load line', () => {
  const p = {...base, topo: 'divider', CE: true, load: true}, q = ENG.dc(p), a = ENG.ac(p, q), s = ENG.swing(p, q, a);
  near(s.toSat, q.VCE - p.VCEsat, 'to saturation');
  near(s.toCut, q.IC * a.Rac, 'to cutoff');
  near(s.vceMax, Math.min(s.toSat, s.toCut), 'symmetric swing');
});

test('the integrated app has no external runtime dependency and is available offline', async () => {
  // The only absolute URLs are the SVG namespace and the user-triggered "Open in Falstad" link.
  const urls = [...app.matchAll(/https?:\/\/[^\s"'`)]+/g)].map(m => m[0]);
  assert.deepEqual([...new Set(urls)].sort(), ['http://www.w3.org/2000/svg', 'https://www.falstad.com/circuit/circuitjs.html?cct='].sort());
  assert.equal(/<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)=["']?https?:/i.test(app), false, 'no external resource tags');
  assert.equal(/\bfetch\(|XMLHttpRequest|googleapis|gstatic|@import/i.test(app), false, 'no network requests');
  const catalog = JSON.parse(await read('data/simulators.json'));
  const entry = catalog.find(item => item.id === 'bjt-amp');
  assert.ok(entry, 'bjt-amp is registered in the catalog');
  assert.equal(entry.category, 'analog-electronics');
  assert.deepEqual(entry.languages, ['pt-BR', 'en', 'es']);
  assert.deepEqual(entry.authors, ['Renan Rodrigo Duarte']);
  assert.match(entry.references[0].title.en, /^BOYLESTAD/);
  const worker = await read('service-worker.js');
  assert.ok(worker.includes(`'${entry.thumbnail}'`), 'catalog thumbnail is precached by the service worker');
  assert.ok(worker.includes(`'assets/js/legacy-locales/bjt-amp.js'`), 'translation dictionary is precached');
  const manifest = JSON.parse(await read('data/offline-manifest.json'));
  const files = manifest.simulators['bjt-amp'].files;
  assert.ok(files.includes('assets/js/legacy-locales/bjt-amp.js'));
  assert.ok(files.includes('simulators/analog-electronics/bjt-amp/app.html'));
});

test('the contributor directory counts Renan Rodrigo Duarte on his three cataloged contributions', async () => {
  const catalog = JSON.parse(await read('data/simulators.json'));
  const count = catalog.filter(item => item.status === 'available' &&
    [...item.authors, ...item.contributors].includes('Renan Rodrigo Duarte')).length;
  assert.equal(count, 3);
});

test('translation dictionary: every entry has English and Spanish text and templates keep the number slots', () => {
  assert.ok(Object.keys(messages).length > 300);
  assert.ok(Object.keys(templates).length > 100);
  assert.equal(patterns.length, 0);
  for (const [key, values] of Object.entries(messages)) {
    assert.ok(key.trim() && !/\d/.test(key), `exact key without digits: ${JSON.stringify(key)}`);
    assert.equal(values.length, 2, key);
    for (const value of values) assert.ok(typeof value === 'string' && value.trim(), `empty translation for ${JSON.stringify(key)}`);
  }
  for (const [key, values] of Object.entries(templates)) {
    assert.ok(key.includes('#') && !/\d/.test(key), `template key: ${JSON.stringify(key)}`);
    assert.equal(templateKey(key.replaceAll('#', '7')).key, key, `round trip ${key}`);
    for (const value of values) assert.equal(value.split('#').length, key.split('#').length, `number slots in ${JSON.stringify(value)}`);
  }
});

test('static labels, computed captions and canvas labels are translated, keeping the numbers', () => {
  const expected = [
    ['Polarização fixa', 'Fixed bias', 'Polarización fija'],
    ['Divisor de tensão', 'Voltage divider', 'Divisor de voltaje'],
    ['Resolução comentada', 'Annotated solution', 'Resolución comentada'],
    ['Análise CC', 'DC analysis', 'Análisis de CC'],
    ['reta de carga CA', 'AC load line', 'recta de carga de CA'],
    ['t / T (períodos do sinal)', 't / T (signal periods)', 't / T (períodos de la señal)'],
    ['Exemplo 7: PNP com divisor de tensão', 'Example 7: PNP with voltage divider', 'Ejemplo 7: PNP con divisor de voltaje'],
    ['diferença para a forma completa: 0,83%', 'difference from the complete form: 0,83%', 'diferencia con la forma completa: 0,83%'],
    ['✓ vale aqui: β = 120 (erro relativo ≈ 1/β = 0,83%)', '✓ holds here: β = 120 (relative error ≈ 1/β = 0,83%)', '✓ vale aquí: β = 120 (error relativo ≈ 1/β = 0,83%)'],
    ['Probl. 4.27: realimentação do coletor (CC)', 'Prob. 4.27: collector feedback (DC)', 'Probl. 4.27: retroalimentación del colector (CC)'],
    ['Exercícios do Boylestad (Ex. = livro, 7ª ed.; Probl. = solucionário, 11ª ed.)', 'Boylestad exercises (Ex. = textbook, 7th ed.; Prob. = solutions manual, 11th ed.)', 'Ejercicios de Boylestad (Ej. = libro, 7.ª ed.; Probl. = solucionario, 11.ª ed.)'],
    ['= 12,5 mW. Distorção harmônica total na simulação: 0,42%.', '= 12,5 mW. Total harmonic distortion in the simulation: 0,42%.', '= 12,5 mW. Distorsión armónica total en la simulación: 0,42%.']
  ];
  for (const [pt, en, es] of expected) {
    assert.equal(translateText(pt, 'en'), en, pt);
    assert.equal(translateText(pt, 'es'), es, pt);
    assert.equal(translateText(pt, 'pt-BR'), pt);
  }
  // Surrounding whitespace of a text node is preserved.
  assert.equal(translateText(' Análise CA ', 'en'), ' AC analysis ');
  // Unknown numeric text stays unchanged.
  assert.equal(translateText('= 3,3 kΩ', 'en'), '= 3,3 kΩ');
});

test('embedded in the site, the app hides its own theme button and follows the page data-theme', () => {
  const start = app.indexOf("host=window.parent.document.documentElement");
  assert.ok(start > 0, 'same-origin parent lookup');
  const block = app.slice(start, start + 600);
  assert.match(block, /\$\('bTheme'\)\.style\.display='none'/);
  assert.match(block, /attributeFilter:\['data-theme'\]/);
});

test('the wrapper keeps the contributed-app notice and declares the three catalog languages', async () => {
  const wrapper = await read('simulators/analog-electronics/bjt-amp/index.html');
  assert.ok(wrapper.includes('assets/js/legacy-i18n.js'));
  assert.ok(wrapper.includes('data-simulator="bjt-amp"'));
  assert.ok(wrapper.includes('data-i18n="contributedNotice"'));
  assert.ok(wrapper.includes('data-i18n-html="bjtAmpLimitations"'));
  assert.ok(wrapper.includes('src="./app.html"'));
  for (const language of ['en', 'pt-BR', 'es']) {
    const locale = JSON.parse(await read(`locales/${language}.json`));
    assert.ok(locale.contributedNotice && locale.bjtAmpLimitations, language);
    assert.ok(locale.bjtAmpLimitations.includes('r<sub>e</sub>'), language);
  }
});
