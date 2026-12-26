// `role=` de um parâmetro de escolha (docs/COMPONENTES-PERSONALIZADOS.md, 4.3 e C2): como o Inspetor mostra as opções, e o que a linguagem confere.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {validateEvlm} from '../assets/js/evlm/run.js';
import {paramControl} from '../assets/js/fastsim/param-window.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';

/** Um submodelo `v` com o parâmetro `line` e a netlist `net`; a instância X no modelo de cima. */
const T = (line, net = "R1 = resistor(p=p, n=n, R=1)", extra = '') => `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = v(p=a, n=gnd)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n
model v\nports\np = electrical()\nn = electrical()\nend\nparameters\n${line}\nend\n${extra}netlist\n${net}\nend\nend\nend\n`;
const codes = (text) => validateEvlm(text, {lang: 'pt-BR'}).problems.filter((p) => p.code === 'E124');

test('role chega ao modelo, à janela de parâmetros e volta igual ao texto', () => {
  const text = T("kind = param('a', choices=['a', 'b'], role='topology')\nlev = param('m', choices=['m', 'c'], role='level')\nst = param('x', choices=['x', 'y'], role='symbol')");
  const doc = createEvlmDocument(text), p = doc.view.model.submodels.v.parameters;
  assert.equal(p.kind.role, 'topology'); assert.equal(p.lev.role, 'level'); assert.equal(p.st.role, 'symbol');
  assert.deepEqual(codes(text), []);
  assert.equal(paramControl(p.kind).pictures, true); assert.equal(paramControl(p.st).pictures, true);
  assert.equal(paramControl(p.lev).segmented, true); assert.equal(paramControl(p.lev).pictures, undefined);
  assert.equal(paramControl({value: 'a', choices: ['a', 'b']}).pictures, undefined);   // sem role: a lista de sempre
  const printed = printEvlmModel(doc.view.model).text;
  assert.match(printed, /kind = param\('a', choices=\['a', 'b'\], role='topology'\)/);
  assert.match(printed, /lev = param\('m', choices=\['m', 'c'\], role='level'\)/);
  // o esquema do editor guarda o modo de mostrar
  const reg = createFastSimRegistry(doc.view.model.submodels), d = reg.getType(doc.view.model.diagram.components.find((c) => c.id === 'X').type);
  assert.equal(d.params.kind.pictures, true); assert.equal(d.params.lev.segmented, true);
});

test('role desconhecido, role sem choices: E124', () => {
  const bad = codes(T("kind = param('a', choices=['a', 'b'], role='forma')"));
  assert.equal(bad.length, 1); assert.match(bad[0].message, /role=forma não existe/);
  const none = codes(T("R0 = param(1, role='topology')", 'R1 = resistor(p=p, n=n, R=R0)'));
  assert.equal(none.length, 1); assert.match(none[0].message, /não tem choices/);
});

test("role='symbol' que muda o circuito: E124, direto, por constante, por variants ou estrutural", () => {
  const sym = "st = param('1', choices=['1', '2'], role='symbol')";
  assert.deepEqual(codes(T(sym)), []);   // só o desenho: certo
  assert.match(codes(T(sym, 'R1 = resistor(p=p, n=n, R=st)'))[0]?.message ?? '', /netlist: st/);
  assert.match(codes(T(sym, 'R1 = resistor(p=p, n=n, R=k)', 'constants\nk = const(2*st)\nend\n'))[0]?.message ?? '', /netlist: k/);
  const vt = T(sym, "R1 = resistor(p=p, n=n, R=1)").replace("netlist\nR1 = resistor(p=p, n=n, R=1)\nend\nend\nend", "variants st\ncase '1'\nnetlist\nR1 = resistor(p=p, n=n, R=1)\nend\ncase '2'\nnetlist\nR1 = resistor(p=p, n=n, R=2)\nend\nend\nend\nend");
  assert.match(codes(vt)[0]?.message ?? '', /variants st/);
  assert.match(codes(T("st = param(1, choices=[1, 2], role='symbol', structural=true)"))[0]?.message ?? '', /structural=true/);
  // topology pode mudar o circuito
  assert.deepEqual(codes(T("st = param('1', choices=['1', '2'], role='topology')", 'R1 = resistor(p=p, n=n, R=st)')), []);
});

test("role='symbol' numa porta que entra e sai (when=) ou muda de tamanho, direto ou por constante: E124; com topology, nada", () => {
  const port = (line, extra = '', role = 'symbol') => T(`kind = param('a', choices=['a', 'b'], role='${role}')`, 'R1 = resistor(p=p, n=n, R=1)', extra).replace('n = electrical()\nend', `n = electrical()\n${line}\nend`);
  assert.match(codes(port("o = electrical(when=kind == 'b')"))[0]?.message ?? '', /ports: o/);
  assert.match(codes(port("o = electrical(when=big)", "constants\nbig = const(strcmp(kind, 'b'))\nend\n"))[0]?.message ?? '', /ports: o/);
  assert.deepEqual(codes(port("o = electrical(when=kind == 'b')", '', 'topology')), []);
  // size= (um barramento de n condutores): mudar o tamanho de uma porta também muda o circuito
  const sized = (role) => T(`n0 = param(1, choices=[1, 3], role='${role}')`, 'R1 = resistor(p=p, n=n, R=1)').replace('n = electrical()\nend', 'n = electrical()\nb = electrical(size=n0)\nend');
  assert.match(codes(sized('symbol'))[0]?.message ?? '', /ports: b/);
  assert.deepEqual(codes(sized('topology')), []);
});

test('mais de oito opções: a lista, também para level', () => {
  const many = Array.from({length: 9}, (_, i) => `o${i}`);
  for (const role of ['level', 'topology', 'symbol']) {
    const c = paramControl({value: 'o0', choices: many, role});
    assert.deepEqual([c.type, c.segmented, c.pictures], ['enum', undefined, undefined], role);
    assert.equal(paramControl({value: 'o0', choices: many.slice(0, 8), role})[role === 'level' ? 'segmented' : 'pictures'], true, role);
  }
});
