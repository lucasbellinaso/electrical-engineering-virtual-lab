import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {messages, patterns} from '../assets/js/legacy-locales/fet-lab.js';
import {translateText} from '../assets/js/legacy-i18n.js';
import {integrateFetLab} from './helpers/fet-lab-reference.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const app = await read('simulators/analog-electronics/fet-lab/app.html');

// The supplied file stays untouched, so the model is evaluated straight from its inline script.
// Only the pure block (device parameters, square-law current, region and channel profile) is run.
const start = app.indexOf('/* ---------- Dispositivos ---------- */');
const end = app.indexOf('/* ---------- Estado ---------- */');
assert.ok(start > 0 && end > start, 'model block markers must exist in app.html');
const model = runInNewContext(`${app.slice(start, end)}\n({DEV, ID, region, vovOf, Kof, profile, pinchLen});`, {Math});
const {DEV, ID, region, vovOf, Kof, profile, pinchLen} = model;
const near = (actual, expected, message, tol = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${message}: ${actual} != ${expected}`);

test('JFET follows Shockley saturation current with IDSS = 8 mA and VP = -4 V', () => {
  const d = DEV.jfet;
  for (const [vgs, id] of [[0, 8], [-1, 4.5], [-2, 2], [-3, 0.5], [-4, 0], [-5, 0]]) {
    near(ID(d, vgs, 15), id, `ID(VGS=${vgs})`);
  }
  near(ID(d, 0, 0), 0, 'ID is zero at VDS = 0');
  near(ID(d, -2, -1), 0, 'negative VDS is outside the model and gives zero');
  near(ID(d, 0, 20), ID(d, 0, 15), 'saturation current is flat: no channel-length modulation');
});

test('depletion MOSFET: IDSS at VGS = 0, cutoff at VP = -6 V and enhancement-mode overdrive', () => {
  const d = DEV.depl;
  near(ID(d, 0, 15), 8, 'IDSS');
  near(ID(d, -3, 15), 2, 'ID(VGS = VP/2) = IDSS/4');
  near(ID(d, -6, 15), 0, 'cutoff');
  near(ID(d, 1.5, 15), 12.5, 'VGS > 0 exceeds IDSS: 8 (1 + 1.5/6)^2');
});

test('enhancement MOSFET: no current up to VT = 2 V, then k (VGS - VT)^2 with k = 10/36 mA/V^2', () => {
  const d = DEV.enh;
  near(Kof(d), 10 / 36, 'k');
  near(ID(d, 0, 15), 0, 'VGS = 0');
  near(ID(d, 2, 15), 0, 'VGS = VT');
  near(ID(d, 5, 15), 2.5, 'k * 9');
  near(ID(d, 8, 15), 10, 'k * 36');
  near(ID(d, 8, 3), 7.5, 'triode: k (2 * 6 * 3 - 9)');
});

test('triode and saturation branches meet at VDS = VGS - VP (or VT) with a continuous current', () => {
  for (const [key, d] of Object.entries(DEV)) {
    const [lo, hi] = d.vgs;
    for (let vgs = lo; vgs <= hi + 1e-9; vgs += 0.25) {
      const o = vovOf(d, vgs);
      if (o <= 0) continue;
      const K = Kof(d);
      near(ID(d, vgs, o - 1e-9), K * o * o, `${key} VGS=${vgs} just below the boundary`, 1e-6);
      near(ID(d, vgs, o), K * o * o, `${key} VGS=${vgs} at the boundary`);
      assert.equal(region(d, vgs, o - 0.01), 'ohm', `${key} VGS=${vgs}`);
      assert.equal(region(d, vgs, o), 'sat', `${key} VGS=${vgs}`);
    }
  }
});

test('region is cutoff whenever the overdrive is not positive, and ID is monotonic in VGS and VDS', () => {
  for (const [key, d] of Object.entries(DEV)) {
    const [lo, hi] = d.vgs;
    const cutoff = d.VT !== undefined ? d.VT : d.VP;
    assert.equal(region(d, cutoff, 5), 'off', `${key} at the threshold`);
    assert.equal(region(d, lo, 5), 'off', `${key} at the lowest VGS`);
    for (let vgs = lo; vgs <= hi + 1e-9; vgs += 0.5) {
      let previous = -1;
      for (let vds = 0; vds <= 15 + 1e-9; vds += 0.25) {
        const id = ID(d, vgs, vds);
        assert.ok(Number.isFinite(id) && id >= 0 && id >= previous - 1e-12, `${key} VGS=${vgs} VDS=${vds}`);
        previous = id;
      }
    }
    for (let vds = 0.5; vds <= 15; vds += 2.5) {
      let previous = -1;
      for (let vgs = lo; vgs <= hi + 1e-9; vgs += 0.25) {
        const id = ID(d, vgs, vds);
        assert.ok(id >= previous - 1e-12, `${key} VDS=${vds} VGS=${vgs}`);
        previous = id;
      }
    }
  }
});

test('channel profile stays finite and bounded by the overdrive, and pinch-off length only exists in saturation', () => {
  for (const [key, d] of Object.entries(DEV)) {
    const [lo, hi] = d.vgs;
    for (let vgs = lo; vgs <= hi + 1e-9; vgs += 0.5) {
      for (let vds = 0; vds <= 15; vds += 1) {
        for (let u = 0; u <= 1 + 1e-9; u += 0.1) {
          const {f} = profile(d, vgs, vds, u);
          // The normalised width never exceeds the source-end overdrive over Vn (it may pass 1 for depletion MOSFETs with VGS > 0).
          const limit = Math.max(0, vovOf(d, vgs)) / d.Vn;
          assert.ok(Number.isFinite(f) && f >= 0 && f <= limit + 1e-9, `${key} VGS=${vgs} VDS=${vds} u=${u}: ${f} > ${limit}`);
        }
        const length = pinchLen(d, vgs, vds);
        assert.ok(length >= 0 && length <= 0.26 + 1e-12);
        if (region(d, vgs, vds) !== 'sat') assert.equal(length, 0, `${key} VGS=${vgs} VDS=${vds}`);
      }
    }
  }
});

test('device parameters in the model match the limitation text published in the three locales', async () => {
  assert.equal(DEV.jfet.VP, -4);
  assert.equal(DEV.jfet.IDSS, 8);
  assert.equal(DEV.depl.VP, -6);
  assert.equal(DEV.depl.IDSS, 8);
  assert.equal(DEV.enh.VT, 2);
  near(DEV.enh.k, 0.278, 'k rounds to the documented 0.278', 5e-4);
  for (const [language, decimal] of [['en', '0.278'], ['pt-BR', '0,278'], ['es', '0,278']]) {
    const text = JSON.parse(await read(`locales/${language}.json`)).fetLimitations;
    for (const fragment of ['V<sub>P</sub> = −4 V', 'V<sub>P</sub> = −6 V', 'V<sub>T</sub> = 2 V', 'I<sub>DSS</sub> = 8 mA', `k ≈ ${decimal} mA/V²`]) {
      assert.ok(text.includes(fragment), `${language}: ${fragment}`);
    }
  }
});

test('the integrated app has no external runtime dependency and is available offline', async () => {
  assert.equal(/https?:\/\//i.test(app), false, 'app.html must not reference external URLs');
  assert.equal(/googleapis|gstatic/i.test(app), false);
  const catalog = JSON.parse(await read('data/simulators.json'));
  const entry = catalog.find(item => item.id === 'fet-lab');
  assert.ok(entry, 'fet-lab is registered in the catalog');
  const worker = await read('service-worker.js');
  assert.ok(worker.includes(`'${entry.thumbnail}'`), 'catalog thumbnail is precached by the service worker');
  const manifest = JSON.parse(await read('data/offline-manifest.json'));
  const files = Object.values(manifest).flatMap(function collect(value) {
    return Array.isArray(value?.files) ? value.files : value && typeof value === 'object' ? Object.values(value).flatMap(collect) : [];
  });
  assert.ok(files.includes('assets/js/legacy-locales/fet-lab.js'));
  assert.ok(files.includes('simulators/analog-electronics/fet-lab/app.html'));
});

test('translation dictionary: every entry has English and Spanish text and every pattern compiles', () => {
  assert.ok(Object.keys(messages).length > 50);
  for (const [key, values] of Object.entries(messages)) {
    assert.ok(key.trim(), 'empty key');
    assert.equal(values.length, 2, key);
    for (const value of values) assert.ok(typeof value === 'string' && value.trim(), `empty translation for ${JSON.stringify(key)}`);
  }
  for (const item of patterns) {
    const regex = new RegExp(item.source);
    const groups = new RegExp(`${item.source}|`).exec('').length - 1;
    for (const language of ['en', 'es']) {
      assert.ok(item[language]?.trim(), `${item.source}: ${language}`);
      for (const [, index] of item[language].matchAll(/\$(\d+)/g)) assert.ok(Number(index) <= groups, `${item.source}: $${index} has no group`);
    }
    assert.ok(regex instanceof RegExp);
  }
});

test('static labels, ARIA names, region names and caption fragments are translated into English and Spanish', () => {
  const expected = [
    ['Laboratório de FETs', 'FET laboratory', 'Laboratorio de FETs'],
    ['MOSFET depleção', 'Depletion MOSFET', 'MOSFET de empobrecimiento'],
    ['MOSFET intensificação', 'Enhancement MOSFET', 'MOSFET de enriquecimiento'],
    ['Seção transversal', 'Cross-section', 'Sección transversal'],
    ['Região', 'Region', 'Región'],
    ['ôhmica', 'ohmic', 'óhmica'],
    ['saturação', 'saturation', 'saturación'],
    ['corte', 'cutoff', 'corte'],
    ['Zerar', 'Reset', 'Poner a cero'],
    ['Tensão gate-fonte V', 'Gate-source voltage V', 'Tensión compuerta-fuente V'],
    ['Tensão dreno-fonte V', 'Drain-source voltage V', 'Tensión drenador-fuente V'],
    ['Seção transversal animada do transistor', 'Animated cross-section of the transistor', 'Sección transversal animada del transistor'],
    ['Equação do dispositivo', 'Device equation', 'Ecuación del dispositivo'],
    ['Saturação (pinch-off).', 'Saturation (pinch-off).', 'Saturación (pinch-off).'],
    ['canal n induzido', 'induced n channel', 'canal n inducido'],
    ['canal esvaziado', 'channel depleted', 'canal vaciado'],
    ['Tipo de canal', 'Channel type', 'Tipo de canal'],
    ['Canal p', 'p channel', 'Canal p'],
    ['JFET de canal p', 'p-channel JFET', 'JFET de canal p'],
    ['MOSFET tipo intensificação, canal p', 'Enhancement-mode MOSFET, p-channel', 'MOSFET de enriquecimiento, canal p'],
    ['canal p induzido', 'induced p channel', 'canal p inducido'],
    ['elétrons repelidos (depleção)', 'electrons repelled (depletion)', 'electrones repelidos (agotamiento)']
  ];
  for (const [pt, en, es] of expected) {
    assert.equal(translateText(pt, 'en'), en, pt);
    assert.equal(translateText(pt, 'es'), es, pt);
    assert.equal(translateText(pt, 'pt-BR'), pt);
  }
});

test('numeric caption patterns keep the values and translate the sentence around them', () => {
  const cutoff = '= −4 V: as regiões de depleção das duas junções se encontram em todo o comprimento do canal. Não há caminho para os elétrons e I';
  assert.match(translateText(cutoff, 'en'), /^= −4 V: the depletion regions of both junctions meet/);
  assert.match(translateText(cutoff, 'es'), /^= −4 V: las regiones de agotamiento de ambas uniones/);
  assert.equal(translateText('fica em 2,50 mA.', 'en'), 'stays at 2,50 mA.');
  assert.equal(translateText('fica em 2,50 mA.', 'es'), 'se mantiene en 2,50 mA.');
  assert.equal(translateText('= 1,50 mA cresce com V', 'en'), '= 1,50 mA rises with V');
});

test('p-channel captions name holes as carriers and keep the absolute-value bars and numbers', () => {
  const cutoff = '= 4 V: as regiões de depleção das duas junções se encontram em todo o comprimento do canal. Não há caminho para as lacunas e I';
  assert.match(translateText(cutoff, 'en'), /^= 4 V: .* no path for the holes and I$/);
  assert.match(translateText(cutoff, 'es'), /^= 4 V: .* camino para los huecos e I$/);
  assert.equal(translateText('| = 2,50 V. (Com V', 'en'), '| = 2,50 V. (With V');
  assert.equal(translateText('= 3,73 mA cresce com |V', 'es'), '= 3,73 mA crece con |V');
  assert.equal(translateText('fica em 2,00 mA. No canal p o sentido definido de I', 'en'), 'stays at 2,00 mA. In the p channel the defined direction of I');
  assert.match(translateText('= 0 o canal parte com a largura máxima. As lacunas apenas se agitam termicamente: sem campo longitudinal não há deriva e I', 'en'), /Holes only move thermally/);
});

test('the site copy differs from the supplied file only by the SCORM completion script', async () => {
  const source = await read('.github/sources/fet-lab/laboratorio_fets.html');
  assert.match(source, /LMSInitialize/, 'the supplied file keeps its SCORM snippet');
  assert.equal(/LMS|SCORM/.test(app), false, 'app.html has no LMS calls');
  assert.equal(app, integrateFetLab(source));
});

test('the wrapper keeps the contributed-app notice and declares the three catalog languages', async () => {
  const wrapper = await read('simulators/analog-electronics/fet-lab/index.html');
  assert.ok(wrapper.includes('assets/js/legacy-i18n.js'));
  assert.ok(wrapper.includes('data-i18n="contributedNotice"'));
  assert.ok(wrapper.includes('src="./app.html"'));
  for (const language of ['en', 'pt-BR', 'es']) {
    const locale = JSON.parse(await read(`locales/${language}.json`));
    assert.ok(locale.contributedNotice && locale.fetLimitations, language);
  }
});
