// Desenho da região (plano 4.3): unifilar por padrão, independente da representação e da análise; e a paleta sensível à análise
// (os dispositivos de chaveamento da eletrônica de potência só na região EMT).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createRegionTools, viewForRegion} from '../assets/js/editor/view/region-interaction.js';
import {normalizeRegion, compatibility, compatibleVariants, REGION_DEFAULTS, SEP_TRANSIENT_ONLY, REGION_ANALYSES} from '../assets/js/editor/regions.js';
import {regionFromComponent, componentFromRegion} from '../assets/js/editor/region-component.js';

const reg = createRegistry([fastsimDomain]);
const raw = (o = {}) => ({id: 'SEP1', rect: {x: 0, y: 0, w: 480, h: 320}, ...o});

test('o Desenho padrão é unifilar, com qualquer representação; um valor inválido é recusado com diagnóstico', () => {
  assert.equal(REGION_DEFAULTS.drawing, 'uni');
  for (const representation of ['positive', 'single', 'abc', '012']) assert.equal(normalizeRegion(raw({mode: 'steady', representation})).region.drawing, 'uni', representation);
  assert.equal(normalizeRegion(raw({drawing: 'conv'})).region.drawing, 'conv');
  const bad = normalizeRegion(raw({drawing: 'xyz'}));
  assert.equal(bad.region.drawing, 'uni'); assert.ok(bad.diagnostics.some((d) => d.code === 'region-drawing-invalid'));
});

test('componente da região: o Desenho vai e volta; a região recém-criada nasce unifilar e os componentes nascem no perfil uni', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  st.addComponent({type: 'sep_region', id: 'SEP1', position: {x: 0, y: 0}, params: {width: 600, height: 400}});
  assert.equal(doc.getComponent('SEP1').params.drawing, 'uni');
  const tools = createRegionTools(doc, st), IN = {x: 100, y: 100};
  assert.equal(tools.insertParams('transformer3ph', IN).view, 'uni'); assert.deepEqual(tools.insertParams('switch', IN), {view: 'uni', poles: '3', symbolStyle: 'timed', opening: 'zero'});
  assert.equal(tools.insertTypeFor('resistor', IN), 'resistor3ph');
  st.setParam('SEP1', 'drawing', 'conv');
  assert.deepEqual(tools.insertParams('transformer3ph', IN), {}); assert.equal(tools.insertTypeFor('resistor', IN), 'resistor');
  const out = regionFromComponent(doc.getComponent('SEP1')), r = out.region ?? out;
  assert.equal(r.drawing, 'conv'); assert.equal(componentFromRegion(r).params.drawing, 'conv'); assert.equal(viewForRegion(r), 'conv');
});

test('paleta: diodo, MOSFET, IGBT e tiristor só na região EMT; chave e transformador seguem a análise do catálogo', () => {
  for (const analysis of Object.values(REGION_ANALYSES).flat()) {
    const region = {id: 'R', analysis, representation: 'positive', mode: 'steady'};
    for (const t of SEP_TRANSIENT_ONLY) assert.equal(compatibility(t, region).ok, analysis === 'transient', `${t} em ${analysis}`);
    assert.equal(compatibility('transformer3ph', region).ok, true, `transformador em ${analysis}`);
  }
  assert.equal(compatibility('mosfet', null).ok, true, 'fora de região nada muda');
});

test('inserir um MOSFET numa região de fluxo de potência é recusado e desfeito, como o cinza da paleta anuncia', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  st.addComponent({type: 'sep_region', id: 'SEP1', position: {x: 0, y: 0}, params: {width: 600, height: 400}});
  const tools = createRegionTools(doc, st), n = doc.state.components.length;
  assert.throws(() => st.transaction('inserir', (s) => { const id = s.addComponent({type: 'mosfet', position: {x: 100, y: 100}}); tools.assertInserted('mosfet', tools.assignOnInsert(s, id, {x: 100, y: 100})); }), (e) => e.code === 'analysis-incompatible');
  assert.equal(doc.state.components.length, n);
  assert.deepEqual(compatibleVariantsOf('mosfet'), []);
  function compatibleVariantsOf(t) { return compatibleVariants(t, normalizeRegion(raw()).region); }
});

test('na região de fluxo, o que é de SEP fica habilitado e o que não é de SEP fica cinza (classificação da paleta)', () => {
  const region = {id: 'R', analysis: 'power-flow', representation: 'positive', mode: 'steady'};
  const on = ['resistor', 'inductor', 'capacitor', 'transformer3ph', 'vsine3p', 'voltmeter', 'ammeter', 'power_meter', 'induction_motor', 'pmsm', 'cpl_ac3', 'capacitor3ph', 'resistor3ph', 'gain', 'sum', 'constant', 'inertia', 'thermal_resistor', 'switch', 'switch_nc'];
  const off = ['transformer', 'vcontrolled', 'icontrolled', 'vdc', 'idc', 'opamp', 'diode', 'igbt', 'mosfet', 'thyristor', 'dc_machine', 'pwm', 'carrier', 'deadtime', 'switch_spdt', 'cpl_dc', 'cpl_ac1', 'vsine', 'vsine3pc', 'isine', 'isine3p'];
  for (const t of on) assert.equal(compatibility(t, region).ok, true, `${t} deve estar habilitado`);
  for (const t of off) assert.equal(compatibility(t, region).ok, false, `${t} deve estar cinza`);
  const emt = {id: 'R', analysis: 'transient', representation: 'abc', mode: 'emt'};
  for (const t of [...SEP_TRANSIENT_ONLY, 'transformer3ph', 'switch']) assert.equal(compatibility(t, emt).ok, true, `${t} em EMT`);
});
