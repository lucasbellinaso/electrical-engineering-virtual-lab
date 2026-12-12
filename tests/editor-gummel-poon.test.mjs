import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {createDocument, createRegistry, fromJSON} from '../assets/js/editor/document.js';
import {analogDomain, buildNetlist, netlistLines} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {analogParamActive} from '../assets/js/editor/domains/analog-view.js';

const registry = createRegistry([analogDomain]);
const npn = 'npn_bipolar_transistor';
const pnp = 'pnp_bipolar_transistor';
const gpFields = ['vaf', 'var', 'ikf', 'ikr'];
const chargeFields = ['cje', 'vje', 'mje', 'cjc', 'vjc', 'mjc', 'cjs', 'vjs', 'mjs', 'tf', 'tr'];
const locales = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));

function openText(text) {
  const doc = createDocument({domain: 'analog', registry});
  const stack = createCommandStack(doc);
  const result = applyNetlistText(stack, text);
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  return {doc, stack};
}

const card = (kind, params) => ['BJT test', 'V1 c 0 DC 5', 'V2 b 0 DC 0.6', 'Q1 c b 0 q', `.model q ${kind}(${params})`, '.end'].join('\n');
const modelLine = (text) => text.split('\n').find((line) => line.startsWith('.model'));

test('laboratory BJT model survives netlist conversion with its parameters', () => {
  const {doc} = openText(card('NPN', 'EEVLLAB=1 LABTEMP=40 LABVA=60 LABICBO=2n IS=5f BF=100 BR=1'));
  const q = doc.getComponent('Q1');
  assert.equal(q.params.bjtModel, 'laboratory');
  assert.equal(q.params.labtemp, 40);
  assert.equal(q.params.labva, 60);
  assert.equal(q.params.labicbo, 2e-9);
  const generated = buildNetlist(doc, {layout:true}).text;
  assert.match(generated, /EEVLLAB=1/);
  const again = openText(generated).doc.getComponent('Q1');
  assert.deepEqual(again.params, q.params);
  const parsed = parseNetlist(generated);
  assert.equal(parsed.bjts[0].bjtModel, 'laboratory');
  assert.equal(parsed.bjts[0].labTemperature, 40);
});

test('NPN and PNP share an inspector selector with a legacy Ebers–Moll default', () => {
  const doc = createDocument({domain: 'analog', registry});
  const stack = createCommandStack(doc);
  const sourceType = registry.getType('vsource').params.mode.type;
  for (const [index, type] of [npn, pnp].entries()) {
    const kind = index === 0 ? 'NPN' : 'PNP';
    const id = `Q${index + 1}`;
    const schema = registry.getType(type).params.bjtModel;
    assert.equal(schema.type, sourceType);
    assert.deepEqual(schema.options, ['ebers-moll', 'gummel-poon', 'laboratory', 'folder-bjt']);
    stack.addComponent({type, position: {x: 100 * index, y: 0}});
    const component = doc.getComponent(id);
    assert.equal(component.params.bjtModel, 'ebers-moll');
    assert.equal(netlistLines(type, id, ['c', 'b', '0'])[1], `.model ${id}_m ${kind}(IS=10f BF=100 BR=1)`);
    for (const model of schema.options) {
      const draft = {...component, params: {...component.params, bjtModel: model}};
      const local = model !== 'folder-bjt';   // a model of the folder: the file holds the values, the local fields are hidden
      for (const field of ['is', 'bf', 'br']) assert.equal(analogParamActive(draft, field), local, field);
      for (const field of gpFields) assert.equal(analogParamActive(draft, field), model === 'gummel-poon', field);
      for (const field of chargeFields) assert.equal(analogParamActive(draft, field), local && model !== 'laboratory', field);
    }
  }
  const oldJson = doc.toJSON();
  for (const component of oldJson.components) {
    for (const field of ['bjtModel', ...gpFields]) delete component.params[field];
  }
  assert.deepEqual(fromJSON(oldJson, registry).toJSON(), doc.toJSON());

  for (const [language, label] of Object.entries({'pt-BR': 'Nível de modelagem', en: 'Modeling level', es: 'Nivel de modelado'})) {
    assert.equal(locales[language]['param.bjtModel'], label);
    assert.equal(locales[language]['opt.ebers-moll'], 'Ebers–Moll');
    assert.equal(locales[language]['opt.gummel-poon'], 'Gummel–Poon');
  }
});

test('switching BJT models keeps model-specific parameters and transient charges in circuit files', () => {
  const {doc, stack} = openText(card('NPN', 'CJE=2p TF=4n'));
  stack.setParam('Q1', 'bjtModel', 'gummel-poon');
  stack.setParam('Q1', 'vaf', 50);
  stack.setParam('Q1', 'ikf', 0.002);

  for (const model of ['gummel-poon', 'ebers-moll', 'gummel-poon']) {
    stack.setParam('Q1', 'bjtModel', model);
    const gp = model === 'gummel-poon';
    const text = buildNetlist(doc, {layout: true}).text;
    const line = modelLine(text);
    assert.equal(line.includes('LEVEL=1'), gp);
    assert.equal(line.includes('VAF=50'), gp);
    assert.equal(line.includes('IKF=2m'), gp);
    assert.equal(line.includes('CJE=2p'), true);
    assert.equal(line.includes('TF=4n'), true);
    assert.match(text, gp ? /LEVEL=1 .*VAF=50 .*IKF=2m .*CJE=2p .*TF=4n/ : /\* @params Q1 vaf=50 ikf=2m/);

    const expected = doc.getComponent('Q1').params;
    assert.equal(expected.bjtModel, model);
    assert.equal(expected.vaf, 50);
    assert.equal(expected.cje, 2e-12);
    assert.deepEqual(fromJSON(JSON.stringify(doc.toJSON()), registry).getComponent('Q1').params, expected);
    assert.deepEqual(openText(text).doc.getComponent('Q1').params, expected);
  }
});

test('BJT cards with explicit LEVEL=1 or active GP fields keep the selected model through netlist round trips', () => {
  for (const [kind, type] of [['NPN', npn], ['PNP', pnp]]) {
    for (const fields of ['LEVEL=1 VAF=0 VAR=0 IKF=0 IKR=0', 'VAF=50 VAR=20 IKF=2m IKR=4m']) {
      const {doc} = openText(card(kind, fields));
      const expected = doc.getComponent('Q1');
      assert.equal(expected.type, type);
      assert.equal(expected.params.bjtModel, 'gummel-poon');
      const text = buildNetlist(doc).text;
      assert.match(modelLine(text), new RegExp(`^\\.model Q1_m ${kind}\\(LEVEL=1 `));
      const [parsed] = parseNetlist(text).bjts;
      assert.equal(parsed.bjtModel, expected.params.bjtModel);
      for (const field of gpFields) assert.equal(parsed[field], expected.params[field], field);
      assert.deepEqual(openText(text).doc.getComponent('Q1').params, expected.params);
    }
    assert.equal(openText(card(kind, 'VAF=0 IKF=0')).doc.getComponent('Q1').params.bjtModel, 'ebers-moll');
  }
});
