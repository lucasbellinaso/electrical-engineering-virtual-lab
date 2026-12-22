// Fluxo por condutor (power-systems/nodal-flow.js): diagnóstico de ramo sem tensão. As comparações com EMT estão em sep-flow-canvas-abc.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {solveNodalFlow} from '../assets/js/power-systems/nodal-flow.js';

const z = (re, im = 0) => ({re, im}), one = z(1), X = z(100), Y = z(-50, 80), names = ['a', 'b', 'c'];
/** Carga Δ com potência só no ramo `k`, direto nas fontes ou atrás de uma impedância igual por fase. */
const network = (volts, k, behind, zip) => {
  const at = behind ? names.map((n) => n + '2') : names, y = z(1, -2);
  return {Sbase: 1e5, nodes: [...names, ...(behind ? at : [])].map((id) => ({id, V: 100})), fixed: new Map(names.map((n, i) => [n, volts[i]])),
    elements: behind ? names.map((n, i) => ({id: 'Z' + n, nodes: [n, at[i]], Y: [[y, z(-1, 2)], [z(-1, 2), y]], links: [[0, 1]]})) : [],
    loads: [{id: 'CP', nodes: at, parts: [0, 1, 2].map((j) => { const t = [0, 1, 2].map((i) => (i === j ? one : i === (j + 1) % 3 ? z(-1) : z(0))); return {t, u: t, m: 1, P: j === k ? 1000 : 0, Q: 0, vn: 173, zip}; })}]};
};
for (const behind of [false, true]) for (const [name, volts, k] of [['ab', [X, X, Y], 0], ['bc', [Y, X, X], 1], ['ca', [X, Y, X], 2]])
  test(`ramo ${name} sem tensão${behind ? ' atrás de impedância' : ''}: o diagnóstico traz a carga e o ramo certo`, () => {
    const r = solveNodalFlow(network(volts, k, behind)); assert.equal(r.converged, false); assert.match(r.reason, new RegExp(`phase branch ${k + 1} of load CP\\b`));
    const lin = solveNodalFlow(network(volts, k, behind, {p: [1, 0, 0], q: [1, 0, 0]})); assert.equal(lin.converged, true); lin.currents.get('CP').forEach((i) => assert.ok(Math.hypot(i.re, i.im) < 1e-9));
  });
