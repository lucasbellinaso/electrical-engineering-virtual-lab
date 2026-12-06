import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {messages, templates, patterns} from '../assets/js/legacy-locales/bjt-lab.js';
import {translateText, templateKey} from '../assets/js/legacy-i18n.js';
import {transportModel, thermalVoltage, referenceIcbo} from './helpers/bjt-lab-reference.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const app = await read('simulators/analog-electronics/bjt-lab/app.html');

// The supplied file stays untouched, so the model is evaluated straight from its inline script:
// the physics block (Ebers-Moll transport form, leakage, temperature) and the state solver.
const start = app.indexOf('/* ---------- Física (Ebers-Moll, forma de transporte) ---------- */');
const end = app.indexOf('/* ---------- Geometria');
const clampLine = app.match(/^const clamp=.*$/m)?.[0];
assert.ok(start > 0 && end > start && clampLine, 'model block markers must exist in app.html');
const model = runInNewContext(`${clampLine}\n${app.slice(start, end)}\n({K, phys, em, bisect, S, solve, get R() { return R; }});`, {Math});
const {K, phys, em, S} = model;
const at = (state) => { Object.assign(S, {type: 'npn', mode: 'both', v1: 0.7, v2: 5, beta: 100, T: 25}, state); model.solve(); return model.R; };
const rel = (actual, expected) => Math.abs(actual - expected) / Math.abs(expected);
const near = (actual, expected, tol, message) => assert.ok(rel(actual, expected) <= tol, `${message}: ${actual} vs ${expected}`);

test('published parameters: I_S = 5 fA and I_CBO = 5 nA at 25 °C, V_A = 80 V, β_R = 1, and I_CBO doubles every 10 °C', () => {
  assert.equal(K.IS0, 5e-15);
  assert.equal(K.ICBO0, 5e-9);
  assert.equal(K.VA, 80);
  assert.equal(K.BR, 1);
  const p = phys(25);
  near(p.IS, 5e-15, 1e-12, 'I_S(25 °C)');
  near(p.VT, thermalVoltage(25), 1e-4, 'V_T = kT/q');
  for (const T of [-20, 0, 25, 35, 45, 100, 125]) near(phys(T).ICBO, referenceIcbo(T), 1e-12, `I_CBO(${T} °C)`);
  assert.ok(phys(100).IS > 1000 * phys(25).IS, 'I_S grows steeply with temperature');
});

test('collector and base currents agree with the textbook transport model when leakage is negligible', () => {
  for (const [vbe, vce] of [[0.65, 5], [0.7, 5], [0.72, 2], [0.7, 12], [0.74, 8]]) {
    for (const beta of [40, 100, 300]) {
      const r = at({v1: vbe, v2: vce, beta});
      const ref = transportModel(vbe, vbe - vce, {betaF: beta});
      near(r.ic, ref.ic, 5e-3, `I_C at V_BE=${vbe} V_CE=${vce} β=${beta}`);
      near(r.ib, ref.ib, 5e-3, `I_B at V_BE=${vbe} V_CE=${vce} β=${beta}`);
      assert.equal(r.reg, 'act');
    }
  }
});

test('active region: α ≈ β/(β + 1), I_C/I_B ≈ β(1 + V_CB/V_A) and KCL I_E = I_C + I_B', () => {
  const r = at({v1: 0.7, v2: 5, beta: 100});
  const vcb = 5 - 0.7;
  near(r.ic / r.ib, 100 * (1 + vcb / 80), 1e-3, 'β_CC with the Early factor');
  near(r.ic / r.ie, r.ic / (r.ic + r.ib), 1e-12, 'α from KCL');
  assert.ok(Math.abs(r.ic / r.ie - 100 / 101) < 0.003, `α = ${r.ic / r.ie}`);
  assert.ok(r.ic > 1e-4 && r.ic < 1e-2, `I_C = ${r.ic} A is in the milliampere range at 0.7 V`);
});

test('Early effect: I_C grows with V_CE in the ratio (1 − V_BC/V_A)', () => {
  const low = at({v1: 0.7, v2: 5}), high = at({v1: 0.7, v2: 12});
  near(high.ic / low.ic, (1 + (12 - 0.7) / 80) / (1 + (5 - 0.7) / 80), 1e-6, 'I_C(12 V)/I_C(5 V)');
});

test('V_BE for a fixed collector current falls about 2 mV/°C', () => {
  const vbeFor = (T, ic) => model.bisect(v => at({v1: v, v2: 5, T}).ic - ic, 0.3, 0.9);
  const slope = (vbeFor(45, 1e-3) - vbeFor(25, 1e-3)) / 20;
  assert.ok(slope < -1.5e-3 && slope > -2.6e-3, `dV_BE/dT = ${slope * 1e3} mV/°C`);
});

test('operating regions: cutoff, saturation and the open-terminal modes', () => {
  const cut = at({v1: -0.5, v2: 5});
  assert.equal(cut.reg, 'cut');
  near(cut.ic, referenceIcbo(25), 1e-3, 'cutoff I_C ≈ I_CBO');
  assert.ok(cut.ib < 0, 'the leakage leaves through the base');
  const sat = at({v1: 0.72, v2: 0.1, beta: 100});
  assert.equal(sat.reg, 'sat');
  assert.ok(sat.ic < 100 * sat.ib, 'I_C < βI_B in saturation');
  assert.ok(sat.vbc > 0.5, 'C-B junction forward biased');
  const openC = at({mode: 'be', v1: 0.7});
  assert.equal(openC.reg, 'openC');
  assert.equal(openC.ic, 0);
  assert.equal(openC.ie, openC.ib);
  assert.ok(openC.ie > 0);
  for (const T of [25, 100]) {
    const openE = at({mode: 'cb', v2: 5, T});
    assert.equal(openE.reg, 'openE');
    assert.equal(openE.ie, 0);
    assert.equal(openE.ib, -openE.ic);
    near(openE.ic, referenceIcbo(T), 0.02, `emitter open: I_C ≈ I_CBO at ${T} °C`);
  }
});

test('the solution stays finite and satisfies KCL over the whole slider range', () => {
  for (const mode of ['both', 'be', 'cb']) for (const T of [-20, 25, 125]) for (const beta of [40, 300]) {
    for (let v1 = -1; v1 <= 0.76; v1 += 0.08) for (let v2 = 0; v2 <= 12; v2 += 1.5) {
      const r = at({mode, v1, v2, T, beta});
      for (const k of ['ic', 'ib', 'ie', 'vbe', 'vbc']) assert.ok(Number.isFinite(r[k]), `${mode} ${k} at ${v1}/${v2}`);
      assert.ok(Math.abs(r.ie - r.ic - r.ib) <= 1e-12 + 1e-9 * Math.abs(r.ie), `${mode} KCL at ${v1}/${v2}`);
    }
  }
});

test('the integrated app is byte-identical, has no external runtime dependency and is available offline', async () => {
  assert.equal(app, await read('.github/sources/bjt-lab/TBJs.html'));
  assert.equal(/https?:\/\/(?!www\.w3\.org\/)/i.test(app), false, 'app.html must not reference external URLs');
  assert.equal(/googleapis|gstatic|LMSInitialize/i.test(app), false);
  const catalog = JSON.parse(await read('data/simulators.json'));
  const entry = catalog.find(item => item.id === 'bjt-lab');
  assert.ok(entry, 'bjt-lab is registered in the catalog');
  assert.deepEqual(entry.languages, ['pt-BR', 'en', 'es']);
  assert.equal(entry.category, 'analog-electronics');
  const worker = await read('service-worker.js');
  assert.ok(worker.includes(`'${entry.thumbnail}'`), 'catalog thumbnail is precached by the service worker');
  assert.ok(worker.includes(`'assets/js/legacy-locales/bjt-lab.js'`), 'dictionary is precached');
  const manifest = JSON.parse(await read('data/offline-manifest.json'));
  const files = manifest.simulators['bjt-lab'].files;
  assert.ok(files.includes('assets/js/legacy-locales/bjt-lab.js'));
  assert.ok(files.includes('simulators/analog-electronics/bjt-lab/app.html'));
});

test('translation dictionary: every entry has English and Spanish text and templates keep the number slots', () => {
  assert.ok(Object.keys(messages).length > 100);
  assert.ok(Object.keys(templates).length > 50);
  assert.equal(patterns.length, 0);
  for (const [key, values] of Object.entries(messages)) {
    assert.equal(values.length, 2, key);
    for (const value of values) assert.ok(typeof value === 'string' && value.trim(), `empty translation for ${JSON.stringify(key)}`);
  }
  for (const [key, values] of Object.entries(templates)) {
    assert.equal(templateKey(key).numbers.length, 0, `template key holds a raw number: ${key}`);
    const slots = key.split('#').length - 1;
    assert.ok(slots > 0, key);
    for (const value of values) assert.equal(value.split('#').length - 1, slots, `${key} → ${value}`);
  }
});

test('static labels, computed captions and canvas labels are translated, keeping the numbers', () => {
  const expected = [
    ['Transistor bipolar de junção NPN', 'NPN bipolar junction transistor', 'Transistor bipolar de unión NPN'],
    ['Só C-B (emissor aberto)', 'C-B only (emitter open)', 'Solo C-B (emisor abierto)'],
    ['Região ativa', 'Active region', 'Región activa'],
    ['excesso de minoritários na base', 'excess minority carriers in the base', 'exceso de minoritarios en la base'],
    ['Coletor', 'Collector', 'Colector'],
    ['direta (fraca)', 'forward (weak)', 'directa (débil)'],
    ['= 1,23 mA é quase igual a I', '= 1,23 mA is almost equal to I', '= 1,23 mA es casi igual a I'],
    ['= 12,3 µA, da ordem de microampères.', '= 12,3 µA, on the order of microamperes.', '= 12,3 µA, del orden de microamperios.'],
    ['= −0,50 V, coletor aberto.', '= −0,50 V, collector open.', '= −0,50 V, colector abierto.'],
    ['7. Corrente de fuga I_CBO a 100 °C', '7. Leakage current I_CBO at 100 °C', '7. Corriente de fuga I_CBO a 100 °C']
  ];
  for (const [pt, en, es] of expected) {
    assert.equal(translateText(pt, 'en'), en, pt);
    assert.equal(translateText(pt, 'es'), es, pt);
    assert.equal(translateText(pt, 'pt-BR'), pt);
  }
  // PNP: the carriers swap and the translation keeps the right roles.
  const pnp = 'na base n essas lacunas são portadores minoritários e atravessam por difusão. Como a base é fina e pouco dopada, poucas se recombinam com os elétrons da base. Repor esses elétrons (e os poucos que a base injeta no emissor) é a corrente de base, I';
  assert.match(translateText(pnp, 'en'), /^in the n base these holes are minority carriers .* with the base electrons/);
});

test('the contributor directory counts Renan Rodrigo Duarte on the BJT laboratory', async () => {
  const catalog = JSON.parse(await read('data/simulators.json'));
  assert.deepEqual(catalog.find(item => item.id === 'bjt-lab').authors, ['Renan Rodrigo Duarte']);
});

test('embedded in the site, the app hides its own theme button and follows the page data-theme', () => {
  assert.match(app, /window\.parent\.document\.documentElement/);
  assert.match(app, /\$\('bTheme'\)\.style\.display='none'/);
});

test('the wrapper keeps the contributed-app notice and declares the three catalog languages', async () => {
  const wrapper = await read('simulators/analog-electronics/bjt-lab/index.html');
  assert.ok(wrapper.includes('data-simulator="bjt-lab"'));
  assert.ok(wrapper.includes('assets/js/legacy-i18n.js'));
  assert.ok(wrapper.includes('data-i18n="contributedNotice"'));
  assert.ok(wrapper.includes('data-i18n-html="bjtLabLimitations"'));
  assert.ok(wrapper.includes('src="./app.html"'));
  for (const language of ['en', 'pt-BR', 'es']) {
    const locale = JSON.parse(await read(`locales/${language}.json`));
    assert.ok(locale.contributedNotice && locale.bjtLabLimitations, language);
    for (const fragment of ['5 fA', '80 V', '5 nA', '10 °C']) assert.ok(locale.bjtLabLimitations.includes(fragment), `${language}: ${fragment}`);
  }
});
