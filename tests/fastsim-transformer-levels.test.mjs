import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {unreferencedRegions} from '../assets/js/fastsim/reference.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createRegistry, createDocument, fromJSON, paramActiveByWhen} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {transformerWindingPath} from '../assets/js/editor/transformer-symbol.js';
import {C, makeLoader} from './helpers/harness.mjs';
const dir = mkdtempSync(join(tmpdir(), 'eevl-transformer-levels-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const run = (components, sim = {}) => runModel({format: 'eevl-fastsim-model', version: 1, netlist: {components}, simulation: {dt: 1e-5, tStop: 0.02, decimation: 1, ...sim}}, {}, {loader});
const circuit = (params, secondaryGround = '0') => [
  C('VS', 'vsine', {p: 'v', n: '0'}, {Vpk: 100, f: 50}),
  C('R1', 'resistor', {p: 'v', n: 'p'}, {R: 5}),
  C('TR', 'transformer', {p1: 'p', p2: '0', s1: 's', s2: secondaryGround}, params),
  C('RL', 'resistor', {p: 's', n: secondaryGround}, {R: 10}),
  C('VM', 'voltmeter', {p: 's', n: secondaryGround, v: 'vo'}),
];
const peak = (a) => Math.max(...a.map(Math.abs));
test('level 1 ignores magnetizing, leakage and losses: analytic 1:2 loaded divider', async () => {
  const r = await run(circuit({level: 'ideal', n1: 1, n2: 2, lm: 0.001, rpar: 0.01, ll1: 1, ll2: 1, r1: 100, r2: 100}));
  const err = Math.max(...r.t.map((t, i) => Math.abs(r.signals.VM[i] - (200 / 3) * Math.sin(2 * Math.PI * 50 * t))));
  assert.ok(err < 1e-8, `max error ${err}`);
});
test('level 2: winding impedances and magnetizing branch agree with a complex equivalent circuit', async () => {
  const p = {level: 'equivalent', n1: 1, n2: 2, lm: 0.1, rpar: 1e5, ll1: 0.001, ll2: 0.002, r1: 1, r2: 0.5};
  const r = await run(circuit(p), {tStop: 0.4});
  // Independent phasor: Zm = jwLm || Rpar; primary sees Zm || (RL+R2+jwLl2)/4.
  const mul = ([a,b],[c,d]) => [a*c-b*d,a*d+b*c], inv = ([a,b]) => [a/(a*a+b*b),-b/(a*a+b*b)];
  const add = ([a,b],[c,d]) => [a+c,b+d], scale = (z,k) => z.map((v)=>v*k);
  const w = 2*Math.PI*50, zl = [10.5,w*0.002], ym = [1e-5,-1/(w*0.1)], zpar = inv(add(ym,scale(inv(zl),4)));
  const transfer = mul(mul(zpar,inv(add([6,w*0.001],zpar))),scale(inv(zl),20));
  const expected = 100*Math.hypot(...transfer), measured = peak(r.signals.VM.slice(-2000));
  assert.ok(Math.abs(measured-expected)/expected < 0.002, `${measured} vs ${expected}`);
});
test('level 3: k=0 decouples, k=1 exact coupling, invalid parameters rejected', async () => {
  const off = await run(circuit({level: 'coupled', L1: 0.1, L2: 0.4, k: 0}));
  assert.ok(peak(off.signals.VM) < 1e-12);
  const perfect = await run(circuit({level: 'coupled', L1: 0.1, L2: 0.4, k: 1}));
  assert.ok(peak(perfect.signals.VM) > 60);
  for (const extra of [{k: 1.01}, {L1: 0}, {r2: -1}]) await assert.rejects(run(circuit({level: 'coupled', ...extra})), /L1|r2/);
});
test('floating secondary is caught despite primary GND, magnetic coupling and differential voltmeter', async () => {
  await assert.rejects(run(circuit({level: 'ideal'}, 'return')), (e) => e.code === 'FASTSIM_MISSING_REFERENCE' && e.regions.some((r) => r.elements.includes('TR_X2') && r.nodes.includes('s')));
  const referenced = circuit({level: 'ideal'}, 'return');
  referenced.push(C('REF', 'resistor', {p: 'return', n: '0'}, {R: 1e8}));
  const r = await run(referenced); assert.ok(peak(r.signals.VM) > 60);
});
test('reference graph separates every winding and disconnected island; current source is not a reference', () => {
  const regions = unreferencedRegions([{id:'XF',kind:'XF',a:'p',b:'0',sa:'s',sb:'r'}, {id:'load',kind:'R',a:'s',b:'r'}, {id:'I',kind:'I',a:'x',b:'0'}, {id:'other',kind:'R',a:'u',b:'v'}]);
  assert.equal(regions.length,3);
  assert.ok(regions.some((r)=>r.nodes.includes('x')));
});
test('inspector: levels, safe Rpar, linked k/M, same ports and wire connections', () => {
  const d = fastsimDomain.types.transformer;
  assert.equal(d.params.rpar.default, '1e8');
  assert.deepEqual(d.levels.map((l)=>l.id), ['ideal','equivalent','coupled']);
  assert.equal(paramActiveByWhen(d,{level:'ideal'},'lm'),false);
  assert.equal(paramActiveByWhen(d,{level:'coupled'},'L1'),true);
  const p = {L1:'1',L2:'4',k:'0.5',mut:'1'};
  assert.equal(Number(d.derive(p,'k').set.mut),1);
  assert.equal(Number(d.derive({...p,mut:'0.6'},'mut').set.k),0.3);
  const registry = createRegistry([fastsimDomain]), doc = createDocument({domain:'fastsim',registry}), cs = createCommandStack(doc);
  const a = cs.addComponent({type:'transformer',position:{x:100,y:100}});
  const b = cs.addComponent({type:'resistor',position:{x:200,y:100}});
  cs.addWire({from:{componentId:a,portId:'s1'},to:{componentId:b,portId:'p'}});
  const before = structuredClone(doc.state.wires), ports = doc.ports(a);
  for (const value of ['ideal','equivalent','coupled']) { cs.setParam(a,'level',value); assert.deepEqual(doc.state.wires,before); assert.deepEqual(doc.ports(a),ports); }
  assert.equal((transformerWindingPath({x:0,y:10},{x:0,y:50}).match(/a3.5/g)??[]).length,4);
});

test('saved diagrams without the new level fields open with contacts and explicit rpar preserved', () => {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({domain:'fastsim',registry}), cs = createCommandStack(doc);
  const t = cs.addComponent({type:'transformer',position:{x:100,y:100},params:{rpar:'0.01'}});
  const s = doc.toJSON(), p = s.components.find((c)=>c.id===t).params;
  for (const key of ['level','L1','L2','k','mut']) delete p[key];
  const restored = fromJSON(s,registry);
  assert.equal(restored.getComponent(t).params.rpar,'0.01');
  assert.equal(restored.getComponent(t).params.level,'equivalent');
  assert.deepEqual(restored.ports(t),doc.ports(t));
});

// Perfect coupling (k = 1): the magnetizing branch must be L1 whatever the residual `lm` of another level holds.
// Reference (docs/validation/fastsim-componentes.md §1): L1 = 10 mH, L2 = 40 mH, 1 V DC, 100 Ω load, r = 0.
// i_m(t) = V t / L1 = 0.1 A at 1 ms; V2 = sqrt(L2/L1) V = 2 V; primary current = i_m + (V2/RL)·sqrt(L2/L1) = 0.1 + 0.04 A.
const k1Circuit = (extra) => [
  C('V1', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('AM', 'ammeter', {p: 'a', n: 'p', i: 'ip'}),
  C('TR', 'transformer', {p1: 'p', p2: '0', s1: 's', s2: '0'}, {level: 'coupled', L1: 0.01, L2: 0.04, k: 1, r1: 0, r2: 0, ...extra}),
  C('RL', 'resistor', {p: 's', n: '0'}, {R: 100}), C('VM', 'voltmeter', {p: 's', n: '0', v: 'vo'}),
];
test('level 3, k = 1: magnetizing current follows L1, independent of the residual lm of other levels', async () => {
  for (const lm of [undefined, 0, 0.01, 0.1, 5]) {
    const r = await run(k1Circuit(lm === undefined ? {} : {lm}), {dt: 1e-6, tStop: 1e-3});
    const i = r.t.findIndex((t) => t >= 1e-3 - 1e-12);
    const ip = r.signals.AM[i], vo = r.signals.VM[i];
    assert.ok(Math.abs(vo - 2) < 1e-6, `lm=${lm}: Vsec ${vo}`);
    assert.ok(Math.abs(ip - 0.14) / 0.14 < 1e-3, `lm=${lm}: Ip ${ip} (esperado 0.14 A)`);
  }
});
test('level 3, k < 1: agrees with two mutually coupled inductors M = k·sqrt(L1·L2) loaded by a resistor', async () => {
  for (const k of [0, 0.9, 0.999]) {
    const tr = await run([C('V1', 'vsine', {p: 'a', n: '0'}, {Vpk: 10, f: 50}), C('TR', 'transformer', {p1: 'a', p2: '0', s1: 's', s2: '0'}, {level: 'coupled', L1: 0.1, L2: 0.4, k, r1: 0, r2: 0}), C('RL', 'resistor', {p: 's', n: '0'}, {R: 20}), C('VM', 'voltmeter', {p: 's', n: '0', v: 'vo'})], {dt: 1e-5, tStop: 0.04});
    const ci = await run([C('V1', 'vsine', {p: 'a', n: '0'}, {Vpk: 10, f: 50}), C('CI', 'cinductor', {a1: 'a', b1: '0', a2: 's', b2: '0'}, {L1: 0.1, L2: 0.4, k}), C('RL', 'resistor', {p: 's', n: '0'}, {R: 20}), C('VM', 'voltmeter', {p: 's', n: '0', v: 'vo'})], {dt: 1e-5, tStop: 0.04});
    const err = Math.max(...tr.signals.VM.map((v, i) => Math.abs(v - ci.signals.VM[i])));
    assert.ok(err < 1e-9, `k=${k}: ${err}`);
  }
});
