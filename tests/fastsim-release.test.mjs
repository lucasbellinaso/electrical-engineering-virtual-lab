// Beta publication of FastSim (docs/FASTSIM-RELEASE-READINESS.md): catalogue entry, offline package, page metadata, product name,
// translations and the pieces the real-browser release checks (scripts/check-fastsim-*-browser.mjs) depend on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { EXAMPLES } from '../experiments/fast-sim/examples.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const json = (p) => JSON.parse(read(p));
const catalog = json('data/simulators.json');
const entry = catalog.find((e) => e.id === 'fast-sim');
const LANGS = ['pt-BR', 'en', 'es'];

test('catálogo: EEVL FastSim, Beta, disponível, nível de validação experimental sem extrapolar', () => {
  assert.ok(entry, 'entrada fast-sim');
  assert.equal(entry.status, 'available');
  assert.match(entry.version, /^beta-\d{4}-\d{2}-\d{2}$/);
  assert.equal(entry.path, 'experiments/fast-sim/index.html');
  assert.ok(existsSync(new URL(`../${entry.path}`, import.meta.url)));
  for (const l of LANGS) {
    assert.equal(entry.title[l], 'EEVL FastSim');
    assert.ok(entry.description[l].length > 120, `descrição ${l}`);
    assert.ok(entry.keywords[l].length >= 5, `palavras-chave ${l}`);
  }
  assert.deepEqual([...entry.languages].sort(), [...LANGS].sort());
  assert.deepEqual(entry.validation, ['experimental']);
  assert.ok(json('data/categories.json').some((c) => c.id === entry.category));
  assert.ok(!catalog.some((e) => /spice/i.test(e.id) && e.status === 'available' && /circuit-editor/.test(e.path)), 'o EEVL Spice não é promovido junto');
});

test('miniatura: a imagem escolhida pelo autor, em WebP 2:1 (a proporção do cartão), leve e disponível offline na casca do catálogo', () => {
  assert.equal(entry.thumbnail, 'assets/images/fast-sim.webp');
  const bytes = readFileSync(new URL(`../${entry.thumbnail}`, import.meta.url));
  assert.equal(bytes.toString('latin1', 8, 12), 'WEBP');
  assert.ok(bytes.length < 120 * 1024, `${bytes.length} bytes`);
  assert.ok(read('service-worker.js').includes(`'${entry.thumbnail}'`));
});

test('pacote offline: o FastSim é um simulador do catálogo (um só pacote), com Worker, locales, compilador C e exemplos', () => {
  const m = json('data/offline-manifest.json');
  assert.ok(m.simulators['fast-sim'] && !m.integrations['fast-sim']);
  const files = new Set(m.simulators['fast-sim'].files);
  for (const f of ['experiments/fast-sim/app.js', 'experiments/fast-sim/locales.json', 'experiments/fast-sim/help.html', 'assets/js/fastsim/sim-worker.js',
    'assets/vendor/plotly-2.35.2.min.js', 'assets/js/offline.js', 'experiments/fast-sim/examples/rl-pi.evlm'])
    assert.ok(files.has(f), f);
  for (const ex of EXAMPLES) assert.ok(files.has(`experiments/fast-sim/${ex.path}`), ex.path);
  assert.ok([...files].some((f) => f.startsWith('assets/vendor/wcc/')), 'compilador C (WASM)');
  for (const f of ['index.js', 'wasi.js', 'fd.js', 'fs_mem.js', 'wasi_defs.js']) assert.ok(files.has(`assets/vendor/browser-wasi-shim/${f}`), `shim WASI do compilador C: ${f}`);
});

test('página: noindex e identificação experimental mantidas; nome do produto escrito FastSim em todo texto de interface', () => {
  const html = read('experiments/fast-sim/index.html');
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /<title>EEVL FastSim \(experimental\)<\/title>/);
  for (const f of ['experiments/fast-sim/locales.json', 'experiments/fast-sim/help-locales.json', 'experiments/fast-sim/index.html', 'experiments/fast-sim/help.html'])
    assert.doesNotMatch(read(f), /Fast Sim|Fastsim|Fast-Sim/, f);
  assert.doesNotMatch(read('data/simulators.json'), /Fast Sim|Fastsim/);
});

test('traduções: pt-BR, en e es têm as mesmas chaves; nenhum exemplo fica sem nome', () => {
  for (const f of ['experiments/fast-sim/locales.json', 'experiments/fast-sim/help-locales.json']) {
    const d = json(f), base = Object.keys(d.en).sort();
    for (const l of LANGS) assert.deepEqual(Object.keys(d[l]).sort(), base, `${f} ${l}`);
    for (const l of LANGS) for (const k of base) assert.equal(typeof d[l][k], 'string', `${f} ${l}.${k}`);
  }
  const loc = json('experiments/fast-sim/locales.json');
  for (const l of LANGS) for (const ex of EXAMPLES) assert.ok(loc[l][`example.name.${ex.id}`], `${l} example.name.${ex.id}`);
});

test('a simulação não depende de uma sonda HEAD ao Worker: o service worker offline só responde GET', () => {
  const app = read('experiments/fast-sim/app.js');
  assert.doesNotMatch(app, /method: 'HEAD'/);
  assert.match(read('service-worker.js'), /request\.method!=='GET'/);
});

test('ajuda dos componentes e tutoriais em en e es: mesma estrutura do português, equações e código idênticos', () => {
  const math = /\$\$[^$]+\$\$|\$[^$]+\$|`[^`]*`/g;
  const leaves = (o, p, out) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) leaves(v, [...p, k], out); else out.set(p.join('.'), o); return out; };
  const noComments = (s) => s.split('\n').map((l) => l.split('%')[0]).join('\n');
  for (const dir of ['assets/js/help/components/fastsim/', 'assets/js/help/tutorials/fastsim/']) {
    const pages = readdirSync(new URL(`../${dir}`, import.meta.url)).filter((f) => f.endsWith('.pt-BR.json'));
    assert.ok(pages.length >= 5);
    for (const f of pages) {
      const pt = leaves(json(dir + f), [], new Map());
      for (const l of ['en', 'es']) {
        const name = dir + f.replace('.pt-BR.', `.${l}.`), tr = leaves(json(name), [], new Map());
        assert.deepEqual([...tr.keys()], [...pt.keys()], name);
        for (const [k, a] of pt) {
          const b = tr.get(k), key = k.split('.').at(-1);
          if (k === 'lang') assert.equal(b, l, name);
          else if (['tex', 'id', 'type'].includes(key)) assert.equal(b, a, `${name} ${k}`);
          else if (key === 'code') assert.equal(noComments(b), noComments(a), `${name} ${k}`);
          else if (typeof a === 'string') assert.deepEqual((b.match(math) ?? []).sort(), (a.match(math) ?? []).sort(), `${name} ${k}`);
          else assert.equal(b, a, `${name} ${k}`);
        }
      }
    }
  }
});
