import test from 'node:test';
import assert from 'node:assert/strict';
import { plainNumber, levelTwoEquations, energyCurves } from '../assets/js/editor/domains/fastsim-thermal-panel.js';

const P = { T1: '25', T2: '125', Vce0: '1', Vce0_2: '0.9', rce: '8e-3', rce_2: '12e-3', Vf: '1', Vf_2: '0.9', rf: '5e-3', rf_2: '8e-3', Eon: '2.5e-3', Eon_2: '3.5e-3',
  Eoff: '1.5e-3', Eoff_2: '2.2e-3', Err: '1e-3', Err_2: '1.6e-3', Vref: '600', Iref: '50', bOn: '1.4', bOff: '1', bRr: '0.5', level: 'basic' };
const get = (o) => (k) => o[k];

test('plainNumber: números com sufixo de engenharia; texto de variável não é número', () => {
  assert.equal(plainNumber('2.5e-3'), 2.5e-3); assert.equal(plainNumber('3m'), 3e-3); assert.ok(Math.abs(plainNumber('100u') - 1e-4) < 1e-15); assert.equal(plainNumber('1k'), 1000);
  assert.equal(plainNumber('Vbus'), undefined); assert.equal(plainNumber(''), undefined);
});

test('equações: com T2 mostram a interpolação com os valores; sem T2 dizem que é constante; expoentes aparecem', () => {
  const eq = levelTwoEquations('igbt', get(P)).map((l) => l.text).join('\n');
  assert.match(eq, /Vce0\(T\) = 1 \+ \(0\.9 − 1\)·\(T − 25\)\/\(125 − 25\)/);
  assert.match(eq, /Eon\(T\) = 0\.0025 \+ \(0\.0035 − 0\.0025\)/);
  assert.match(eq, /\(\|v\|\/600\)·\(\|i\|\/50\)\^b {6}b = 1\.4 \(Eon\), 1 \(Eoff\), 0\.5 \(Err\)/);
  const none = levelTwoEquations('mosfet', get({ ...P, T2: '', Ron: '10m' })).map((l) => l.text).join('\n');
  assert.match(none, /Ron = 0\.01/); assert.doesNotMatch(none, /Vce0/);
  assert.match(levelTwoEquations('igbt', get({ ...P, Vce0: 'Vsat' })).map((l) => l.text).join('\n'), /Vce0\(T\) = Vsat/);   // variable: the name
  assert.deepEqual(levelTwoEquations('resistor', get(P)), []);
});

test('curvas de energia: 3 temperaturas × 3 tensões, E proporcional a v e (i/Iref)^b, terceira temperatura extrapolada', () => {
  const d = energyCurves('Eon', get(P));
  assert.equal(d.curves.length, 9); assert.equal(d.Imax, 100); assert.equal(d.b, 1.4);
  const c = (T, v) => d.curves.find((x) => x.T === T && x.vFrac === v).points;
  // T1, 1·Vref, i = Iref (point 20 of 41, i = 50): 2.5 mJ
  assert.ok(Math.abs(c(25, 1)[20][1] - 2.5) < 1e-9);
  assert.ok(Math.abs(c(125, 1)[20][1] - 3.5) < 1e-9);
  assert.ok(Math.abs(c(175, 1)[20][1] - 4.0) < 1e-9, 'extrapolada: 3.5 + 0.5');
  assert.ok(Math.abs(c(25, 1.5)[40][1] - 1.5 * 2.5 * 2 ** 1.4) < 1e-9);
  assert.equal(energyCurves('Eon', get({ ...P, T2: '' })).curves.length, 3);   // no T2: a single temperature
  assert.equal(energyCurves('Eon', get({ ...P, Vref: 'Vbus' })), null);
  assert.equal(energyCurves('Eon', get({ ...P, T2: '25' })), null);
});

test('diodo: equações só com Vf, Ron e Err; o gráfico é só de Err; sem térmica o painel não mostra equações de comutação extras', () => {
  const D = { T1: '25', T2: '125', Vf: '0.7', Vf_2: '0.6', Ron: '10m', Ron_2: '15m', Err: '1e-4', Err_2: '1.5e-4', Vref: '400', Iref: '20', bRr: '0.8', level: 'basic', thermal: 'pin' };
  const eq = levelTwoEquations('diode', get(D)).map((l) => l.text).join('\n');
  assert.match(eq, /Vf\(T\) = 0\.7 \+ \(0\.6 − 0\.7\)/); assert.match(eq, /Ron\(T\) = 0\.01 \+ \(0\.015 − 0\.01\)/); assert.match(eq, /Err\(T\) = 0\.0001/);
  assert.doesNotMatch(eq, /Eon|Eoff|Vce0|rf\(T\)/); assert.match(eq, /b = 0\.8 \(Err\)/);
  const d = energyCurves('Err', get(D));
  assert.equal(d.b, 0.8); assert.ok(Math.abs(d.curves.find((c) => c.T === 25 && c.vFrac === 1).points[20][1] - 0.1 * 1) < 1e-9);   // 0.1 mJ at Iref (point 20 of 41 = Iref)
});
