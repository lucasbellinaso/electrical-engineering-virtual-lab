// FastSim «Comece por aqui» (experiments/fast-sim/tour/): the steps are valid and their static targets exist in the page, the texts keep every
// variable, equation and control reference identical to the app's, the RC models parse and match the analytic response, and the invitation
// code in app.js uses the same storage key and roteiro version as the launcher.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildSteps, TOUR_EVENTS} from '../experiments/fast-sim/tour/steps.js';
import {TOUR_KEY, TOUR_VERSION} from '../experiments/fast-sim/tour/launcher.js';
import {validateSteps, wordCount, DEFAULT_EVENTS} from '../assets/js/ui/guided-tour-core.js?v=1.1.138';
import {ENGINE_LABELS} from '../assets/js/ui/guided-tour.js?v=1.1.138';
import {tokenize, uiKeys, protectedSpans} from '../assets/js/ui/guided-tour-text.js?v=1.1.138';
import {runModel} from '../assets/js/fastsim/runner.js';
import {parseEvlmModel, evlmView} from '../assets/js/evlm/fastsim-view.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = new URL('../experiments/fast-sim/', import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), 'utf8');
const dict = JSON.parse(read('tour/tour-locales.json'));
const locales = JSON.parse(read('locales.json'));
const html = read('index.html');
const steps = buildSteps();
const texts = Object.fromEntries(steps.map((s) => [s.id, {title: dict['pt-BR'][`tour.${s.id}.title`], text: dict['pt-BR'][`tour.${s.id}.text`]}]));
const phoneTexts = Object.entries(dict['pt-BR']).filter(([k]) => k.endsWith('.phone'));

test('steps: valid, ids unique, every step has a title and a text of at most 45 words', () => {
  assert.deepEqual(validateSteps(steps, {events: [...new Set([...DEFAULT_EVENTS, ...TOUR_EVENTS])], texts}), []);
  assert.equal(steps.length, 21);
  assert.equal(steps[0].id, 'welcome');
  assert.equal(steps.at(-1).id, 'end');
});

test('phone: every .phone text belongs to a step, has at most 45 words and references existing controls', () => {
  assert.ok(phoneTexts.length >= 6);
  for (const [k, v] of phoneTexts) {
    const id = k.slice(5, -6);
    assert.ok(steps.some((s) => s.id === id), `${k}: no such step`);
    assert.ok(wordCount(v) <= 45, `${k}: ${wordCount(v)} words`);
    for (const key of uiKeys(v)) for (const lang of ['pt-BR', 'en', 'es']) assert.ok(locales[lang][key] !== undefined, `${k}: {ui:${key}} missing in ${lang}`);
  }
});

test('phone: the step targets named for the phone exist in index.html or are dynamic', () => {
  const dynamic = ['.ce-insp-win .eev-inspector-head', '#menu-tour', '#sim-fields', '.ce-toolbar'];
  for (const s of steps) {
    const t = s.phone?.target;
    if (t === undefined || typeof t === 'function') continue;
    for (const sel of [t].flat()) {
      if (dynamic.includes(sel) || sel.startsWith('#panel-console')) continue;
      const id = /^#([\w-]+)$/.exec(sel)?.[1];
      assert.ok(id && new RegExp(`\\bid="${id}"`).test(html), `${s.id}: ${sel}`);
    }
  }
});

test('steps: every static selector names an element of index.html (dynamic targets are listed)', () => {
  const dynamic = new Set(['.ce-insp-win', '.ce-pal[data-type="wire-probe"]', '.ce-pal[data-type="cmd_slider"]']);   // built by the app after load
  const selectors = steps.flatMap((s) => (typeof s.target === 'string' ? [s.target] : Array.isArray(s.target) ? s.target : []));
  assert.ok(selectors.length > 20);
  for (const sel of selectors) {
    if (dynamic.has(sel)) continue;
    const id = /^#([\w-]+)$/.exec(sel)?.[1];
    assert.ok(id, `unexpected selector shape: ${sel}`);
    assert.ok(new RegExp(`\\bid="${id}"`).test(html), `${sel} is not in index.html`);
  }
});

test('texts: every {ui:key} exists in the three languages of locales.json; math and code spans are well formed', () => {
  for (const [id, {title, text}] of Object.entries(texts)) {
    assert.ok(title && text, id);
    for (const key of uiKeys(text)) for (const lang of ['pt-BR', 'en', 'es']) assert.ok(locales[lang][key] !== undefined, `${id}: {ui:${key}} missing in ${lang}`);
    tokenize(title);
  }
});

test('texts: pt-BR, en and es all exist, with the same keys, and every .text/.phone fits 45 words', () => {
  assert.deepEqual(Object.keys(dict).sort(), ['en', 'es', 'pt-BR']);
  for (const [lang, d] of Object.entries(dict)) {
    for (const [k, v] of Object.entries(d)) {
      if (/\.(text|phone)$/.test(k)) assert.ok(wordCount(v) <= 45, `${lang}/${k}: ${wordCount(v)} words`);
      tokenize(v);
    }
  }
  // the names of the app's own controls are translated as the app does: the {ui:} references resolve in each language
  for (const lang of ['en', 'es']) for (const v of Object.values(dict[lang])) for (const key of uiKeys(v)) assert.ok(locales[lang][key] !== undefined, `${lang}: {ui:${key}}`);
});

test('texts: the engine labels (gt.*) are all translated, and the spans of every language that exists match pt-BR', () => {
  for (const k of Object.keys(ENGINE_LABELS)) assert.ok(dict['pt-BR'][k], k);
  for (const [lang, d] of Object.entries(dict)) {
    if (lang === 'pt-BR') continue;
    assert.deepEqual(Object.keys(d).sort(), Object.keys(dict['pt-BR']).sort(), `${lang}: same keys as pt-BR`);
    for (const [k, v] of Object.entries(d)) {
      assert.deepEqual(protectedSpans(v), protectedSpans(dict['pt-BR'][k]), `${lang}/${k}: variables and equations are not translated`);
      assert.deepEqual([...v.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), [...dict['pt-BR'][k].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), `${lang}/${k}: placeholders`);
    }
  }
});

test('texts: the LaTeX of every step compiles in the local KaTeX', async () => {
  const katex = (await import('../assets/vendor/katex/katex.mjs')).default;
  let n = 0;
  for (const [lang, d] of Object.entries(dict)) for (const [k, v] of Object.entries(d)) {
    for (const t of tokenize(v)) if (t.type === 'math') { katex.renderToString(t.value, {throwOnError: true, trust: false, strict: 'ignore'}); n++; assert.ok(lang && k); }
  }
  assert.ok(n >= 2, 'the roteiro has equations');
});

test('locales.json: the invitation keys exist in the three languages', () => {
  for (const lang of ['pt-BR', 'en', 'es']) for (const k of ['tour.menu', 'tour.bannerText', 'tour.bannerGo', 'tour.bannerNo', 'tour.resumeText', 'tour.resumeGo', 'tour.undo']) assert.ok(locales[lang][k], `${lang}/${k}`);
});

test('app.js and the launcher agree on the storage key and the roteiro version', () => {
  const app = read('app.js');
  assert.match(app, new RegExp(`const TOUR_KEY = '${TOUR_KEY}', TOUR_VERSION = ${TOUR_VERSION};`));
});

test('models: both RC files parse; the build file leaves the R1-C1 wire and the probe to the student', () => {
  const full = evlmView(read('tour/tour-rc.evlm')), build = evlmView(read('tour/tour-rc-build.evlm'));
  assert.ok(full.ok && build.ok);
  assert.equal(full.model.diagram.wires.length, 4);
  assert.deepEqual(full.model.probes.map((p) => p.name), ['vc']);
  assert.equal(build.model.diagram.wires.length, 3);
  assert.deepEqual(build.model.probes ?? [], []);
  assert.deepEqual(build.model.diagram.components.map((c) => c.id).sort(), full.model.diagram.components.map((c) => c.id).sort());
});

test('model: the tutorial RC reaches 63.2 % of Vdc at tau = RC and follows 5(1 - exp(-t/RC)) within 1e-9 V', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'eevl-tour-'));
  try {
    const parsed = parseEvlmModel(read('tour/tour-rc.evlm'));
    assert.ok(parsed.ok, JSON.stringify(parsed.errors));
    const r = await runModel(parsed.model, {}, {loader: makeLoader(tmp)});
    const Vdc = 5, tau = 1e3 * 1e-6;
    let worst = 0;
    r.t.forEach((t, k) => { worst = Math.max(worst, Math.abs(r.signals.vc[k] - Vdc * (1 - Math.exp(-t / tau)))); });
    assert.ok(worst < 1e-9, `max error ${worst}`);
    assert.match(r.output.join(''), /reaches 63\.2% of Vdc at 1\.000 ms \(RC = 1\.000 ms\)/);
  } finally { rmSync(tmp, {recursive: true, force: true}); }
});
