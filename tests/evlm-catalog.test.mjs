// Component catalog of .evlm (docs/evlm/catalog.json, assets/js/evlm/catalog-data.js and assets/js/evlm/catalog.js): the files are exactly what
// scripts/build-evlm-catalog.mjs generates from the editor definitions (no hand edits); every palette component and every engine type is in it;
// pins agree with the engine; the parameters listed in `portsFrom` really change the pins; the lookups suggest the closest name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCatalog, catalogJson, catalogModule, CATALOG_JSON, CATALOG_JS } from '../scripts/build-evlm-catalog.mjs';
import { FASTSIM_CATEGORIES, FASTSIM_MODEL_TYPES } from '../assets/js/editor/domains/fastsim.js';
import { portSpecs, optionalPorts } from '../assets/js/fastsim/model.js';
import { CATALOG, component, paramOf, portsOf, closest, distance, suggestComponent, suggestParam, suggestPort, labelOf } from '../assets/js/evlm/catalog.js';

const built = buildCatalog();

test('catalog files are the generated ones', () => {
  assert.equal(readFileSync(CATALOG_JSON, 'utf8'), catalogJson(built), 'docs/evlm/catalog.json: run node scripts/build-evlm-catalog.mjs');
  assert.equal(readFileSync(CATALOG_JS, 'utf8'), catalogModule(built), 'assets/js/evlm/catalog-data.js: run node scripts/build-evlm-catalog.mjs');
  assert.deepEqual(CATALOG, built);
});

test('every palette component and every engine type is in the catalog', () => {
  for (const { id, types } of FASTSIM_CATEGORIES) {
    for (const t of types) {
      assert.ok(component(t), `${t} (${id})`);
      assert.equal(component(t).category, id, t);
      assert.equal(component(t).palette, true, t);
    }
  }
  for (const t of Object.keys(FASTSIM_MODEL_TYPES)) if (t !== 'drawing' && t !== 'note' && t !== 'sep_region') assert.ok(component(t), t);
  assert.equal(Object.values(CATALOG.components).filter((c) => c.palette).length, FASTSIM_CATEGORIES.reduce((n, c) => n + c.types.length, 0));
});

test('pins and parameters agree with the editor and the engine', () => {
  const kinds = new Set(Object.keys(CATALOG.kinds.params)), pinKinds = new Set(Object.keys(CATALOG.kinds.ports));
  for (const [t, c] of Object.entries(CATALOG.components)) {
    const d = FASTSIM_MODEL_TYPES[t], dflt = Object.fromEntries(Object.entries(d.params ?? {}).map(([k, s]) => [k, s.default]));
    assert.deepEqual(c.ports.map((p) => [p.id, p.kind]), portSpecs(t, dflt).map((p) => [p.id, p.dir]), t);
    assert.deepEqual(Object.keys(c.params), Object.keys(d.params ?? {}), t);
    for (const [k, p] of Object.entries(c.params)) {
      assert.ok(kinds.has(p.kind), `${t}.${k}: ${p.kind}`);
      if (p.kind === 'choice') assert.ok(p.choices.includes(p.default), `${t}.${k}: default fora das opções`);
      for (const w of Object.keys(p.when ?? {})) assert.ok(w in c.params, `${t}.${k}: when ${w}`);
    }
    for (const p of c.ports) assert.ok(pinKinds.has(p.kind), `${t}.${p.id}`);
    const optional = optionalPorts(t, dflt);
    assert.deepEqual(c.ports.filter((p) => p.optional).map((p) => p.id), c.ports.filter((p) => optional.has(p.id)).map((p) => p.id), `${t}: pinos opcionais`);
    for (const k of c.portsFrom) assert.ok(k in c.params, `${t}: portsFrom ${k}`);
  }
});

test('portsFrom lists the parameters that change the pins', () => {
  const C = CATALOG.components;
  assert.deepEqual(C.resistor.portsFrom, ['extR']);   // external control of R adds the signal pin u
  assert.deepEqual(C.vdc.portsFrom, []);
  assert.deepEqual(C.sum.portsFrom, ['signs']);
  assert.deepEqual(C.pwm.portsFrom.sort(), ['carrier', 'n']);
  assert.ok(C.expression.portsFrom.includes('nin') && C.expression.portsFrom.includes('nout'));
  assert.deepEqual(portsOf('resistor', { R: '10' }).map((p) => p.id), ['p', 'n']);
  assert.deepEqual(portsOf('resistor', { extR: true }, { portSpecs }).map((p) => p.id), ['p', 'n', 'u']);
  assert.equal(portsOf('sum', { signs: '+++' }), null, 'sem o simulador, pinos que dependem de parâmetros não são conhecidos');
  assert.deepEqual(portsOf('sum', { signs: '+++' }, { portSpecs }).map((p) => p.id), ['u1', 'u2', 'u3', 'y']);
  assert.deepEqual(portsOf('pwm', { carrier: 'triangle', n: 2 }, { portSpecs }).map((p) => p.id), ['m', 'm2', 'g', 'gn', 'g2', 'g2n']);
  assert.deepEqual(portsOf('abc2dq', {}).filter((p) => p.vector).map((p) => p.id), ['abc', 'dq']);
  assert.equal(portsOf('nothing', {}), null);
});

test('closest names and labels', () => {
  assert.equal(distance('Ron', 'Rno'), 1);
  assert.equal(distance('kitten', 'sitting'), 3);
  assert.equal(suggestComponent('resistr'), 'resistor');
  assert.equal(suggestComponent('Capacitor'), 'capacitor');
  assert.equal(suggestComponent('mosfett'), 'mosfet');
  assert.equal(suggestComponent('xyzzy'), null);
  assert.equal(suggestParam('switch', 'ron'), 'Ron');
  assert.equal(suggestParam('carrier', 'freq'), null);
  assert.equal(suggestParam('carrier', 'phse'), 'phase');
  assert.equal(suggestPort('mosfet', 'gate'), null);
  assert.equal(suggestPort('mosfet', 'D'), 'd');
  assert.equal(suggestPort('sum', 'u4', { signs: '++++' }, { portSpecs }), 'u4');
  assert.equal(closest('pw', ['pwm', 'sum']), 'pwm');
  assert.equal(paramOf('resistor', 'R').unit, 'Ω');
  assert.equal(paramOf('resistor', 'X'), null);
  assert.equal(labelOf(component('resistor'), 'pt-BR'), 'Resistor');
  assert.equal(labelOf(paramOf('resistor', 'R'), 'en'), 'Value');
  assert.equal(labelOf(component('zpk'), 'es', 'zpk'), 'zpk');
});
