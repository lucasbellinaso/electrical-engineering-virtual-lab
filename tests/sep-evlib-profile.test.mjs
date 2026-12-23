// O perfil SEP declarado vai e volta pelo bloco de componente de biblioteca (.evlib): componentFromModel -> readComponent -> placeComponent.
import test from 'node:test';
import assert from 'node:assert/strict';
import {componentFromModel, readComponent, placeComponent} from '../assets/js/fastsim/component-library.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {checkSepProfile} from '../assets/js/editor/sep-profile.js';

const piece = (id, type, params, ports = {}) => ({id, type, params, ports, position: {x: 0, y: 0}});
const mk = (sep) => ({name: 't', netlist: {components: [piece('G', 'ground', {}, {p: 'gnd'}), piece('X', 'sub.cel', {}, {p: 'gnd', n: 'gnd'})]}, submodels: {cel: {netlist: {components: [piece('R1', 'resistor', {R: '1'}, {p: 'p', n: 'n'}), piece('P1', 'port', {name: 'p', portKind: 'e'}, {p: 'p'}), piece('P2', 'port', {name: 'n', portKind: 'e'}, {p: 'n'})]}, external: {ports: [{id: 'p', kind: 'e'}, {id: 'n', kind: 'e'}], symbol: {}}, ...(sep ? {sep} : {})}}});
const SEP = {analyses: ['power-flow', 'steady-state'], representations: ['abc']};

test('o bloco de biblioteca leva o perfil SEP e o lê de volta', () => {
  const text = componentFromModel(mk(SEP), 'cel', {name: 'cel'});
  assert.match(text, /sep = sep_profile\(analyses='power-flow steady-state', representations='abc'\)/);
  const c = readComponent(text);
  assert.equal(c.ok, true, JSON.stringify(c.problems));
  assert.deepEqual(c.submodels.cel.sep, SEP);
  const placed = placeComponent({}, c);
  assert.deepEqual(placed.submodels[placed.key].sep, SEP, 'a cópia no circuito mantém a declaração');
  assert.equal(checkSepProfile(placed.submodels[placed.key], placed.submodels).ok, true, 'a cópia chega conferível: o resistor vale por fase (abc)');
  const wrong = readComponent(componentFromModel(mk({analyses: ['power-flow'], representations: ['positive']}), 'cel', {name: 'cel'}));
  assert.equal(checkSepProfile(wrong.submodels.cel, wrong.submodels).ok, false, 'em sequência positiva o resistor monofásico continua recusado depois da ida e volta');
});
test('sem declaração o bloco não ganha linha de perfil, e uma versão com outro perfil é outra versão', () => {
  assert.doesNotMatch(componentFromModel(mk(null), 'cel', {name: 'cel'}), /sep_profile/);
  const a = readComponent(componentFromModel(mk(null), 'cel', {name: 'cel'})), b = readComponent(componentFromModel(mk(SEP), 'cel', {name: 'cel'}));
  assert.notEqual(a.sha256, b.sha256);
  const first = placeComponent({}, a), second = placeComponent(first.submodels, b);
  assert.notEqual(second.key, first.key, 'a mesma peça com outro perfil convive com a anterior');
});
test('o texto do circuito com o perfil de um submodelo imprime e relê o mesmo perfil', async () => {
  const {evlmView} = await import('../assets/js/evlm/fastsim-view.js');
  const {text} = printEvlmModel(mk(SEP));
  assert.match(text, /sep_profile\(/);
  const v = evlmView(text);
  assert.deepEqual(v.model.submodels.cel.sep, SEP, 'o texto impresso, compilado de novo, devolve o mesmo perfil');
  assert.equal(evlmView(printEvlmModel(mk(null)).text).model.submodels.cel.sep, undefined, 'sem declaração continua sem perfil');
});
