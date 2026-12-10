import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {bjtLabEval, fetLabEval} from '../assets/js/circuits/transistor-lab-model.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import {assertBjtAnalysis} from '../assets/js/circuits/bjt-model.js';
import {assertFetAnalysis} from '../assets/js/circuits/mosfet-model.js';
import {solveSmallSignalAC} from '../assets/js/circuits/nonlinear-ac.js';
import {solveNonlinearTransient} from '../assets/js/circuits/nonlinear-transient.js';
import {createRegistry,createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain,buildNetlist} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';

test('FET laboratory square law and mirrored p channel', () => {
  const k = 10 / 36 / 1000;
  const a = fetLabEval(5, 1, {k});
  assert.ok(Math.abs(a.id - 5 * k) < 1e-15);
  assert.equal(a.region, 'ohm');
  assert.ok(Math.abs(fetLabEval(5, 5, {k}).id - 9 * k) < 1e-15);
  assert.equal(fetLabEval(5, -1, {k}).id, 0);
  assert.equal(fetLabEval(-5, -1, {type: 'p', k}).id, -a.id);
});

test('BJT laboratory terminal conservation and analytic derivatives', () => {
  for (const type of ['npn', 'pnp']) for (const [vbe, vbc] of [[0.65, -3], [0.68, 0.1]]) {
    const p = type === 'npn' ? 1 : -1, x = p * vbe, y = p * vbc, h = 1e-7;
    const e = bjtLabEval(x, y, {type}), xp = bjtLabEval(x + h, y, {type}), xm = bjtLabEval(x - h, y, {type}), yp = bjtLabEval(x, y + h, {type}), ym = bjtLabEval(x, y - h, {type});
    assert.ok(Math.abs(e.ic + e.ib + e.ie) < 1e-18);
    for (const [actual, numerical] of [[e.dIcDvbe, (xp.ic - xm.ic) / (2 * h)], [e.dIcDvbc, (yp.ic - ym.ic) / (2 * h)], [e.dIbDvbe, (xp.ib - xm.ib) / (2 * h)], [e.dIbDvbc, (yp.ib - ym.ib) / (2 * h)]])
      assert.ok(Math.abs(actual - numerical) < 1e-8 * Math.max(1, Math.abs(numerical)));
  }
  assert.throws(() => bjtLabEval(0, 0, {temperature: -274}), RangeError);
});

test('BJT equations match the laboratory definition at 25 °C', () => {
  const vbe = 0.64, vbc = -2, vt = 8.617e-5 * 298.15;
  const forward = 5e-15 * (Math.exp(vbe / vt) - 1), reverse = 5e-15 * (Math.exp(vbc / vt) - 1);
  const leakage = 5e-9 * Math.min(1, Math.max(0, 1 - Math.exp(vbc / vt)));
  const expectedIc = (forward - reverse) * (1 - vbc / 80) - reverse + leakage;
  const expectedIb = forward / 100 + reverse - leakage;
  const result = bjtLabEval(vbe, vbc);
  assert.ok(Math.abs(result.ic - expectedIc) < 1e-17);
  assert.ok(Math.abs(result.ib - expectedIb) < 1e-17);
});

test('shared evaluators reproduce the preserved laboratory implementations', () => {
  const b = readFileSync(new URL('../simulators/analog-electronics/bjt-lab/app.html', import.meta.url), 'utf8');
  const start = b.indexOf('/* ---------- Física (Ebers-Moll, forma de transporte) ---------- */'), end = b.indexOf('/* ---------- Geometria');
  const clamp = b.match(/^const clamp=.*$/m)?.[0];
  assert.ok(start > 0 && end > start && clamp);
  const lab = runInNewContext(`${clamp}\n${b.slice(start, end)}\n({phys,em})`, {Math});
  for (const temperature of [-20, 25, 100]) for (const beta of [40, 100, 300]) for (const vbe of [0.1, 0.6, 0.8]) for (const vbc of [-10, -1, 0.1]) {
    const expected = lab.em(vbe, vbc, lab.phys(temperature), beta), actual = bjtLabEval(vbe, vbc, {temperature, beta});
    for (const field of ['ic', 'ib']) assert.ok(Math.abs(actual[field] - expected[field]) <= 1e-12 * Math.max(1e-15, Math.abs(expected[field])));
  }
  const f = readFileSync(new URL('../simulators/analog-electronics/fet-lab/app.html', import.meta.url), 'utf8');
  const a = f.indexOf('/* ---------- Dispositivos ---------- */'), z = f.indexOf('/* ---------- Estado ---------- */');
  assert.ok(a > 0 && z > a);
  const fet = runInNewContext(`${f.slice(a, z)}\n({DEV, ID, Kof})`, {Math});
  for (const d of Object.values(fet.DEV)) for (const vgs of [-7, -2, 0, 3, 8]) for (const vds of [-1, 0, 1, 10]) {
    const actual = fetLabEval(vgs, vds, {threshold: d.VT ?? d.VP, k: fet.Kof(d) / 1000}).id * 1000;
    assert.ok(Math.abs(actual - fet.ID(d, vgs, vds)) < 1e-11);
  }
});

test('DC solver evaluates the laboratory BJT with supplied temperature and parameters', () => {
  const nl = parseNetlist('Laboratory BJT\nV1 b 0 DC 0.65\nV2 c 0 DC 5\nQ1 c b 0 qn\n.model qn NPN(EEVLLAB=1 LABTEMP=40 LABVA=60 LABICBO=2e-9 IS=5e-15 BF=100 BR=1)\n.end');
  assert.equal(nl.bjts[0].bjtModel, 'laboratory');
  const result = solveNonlinearDC(nl, {gmin: 1e-12});
  assert.ok(result.converged);
  const expected = bjtLabEval(0.65, -4.35, {is0: 5e-15, beta: 100, br: 1, temperature: 40, va: 60, icbo0: 2e-9});
  assert.ok(Math.abs(result.bjts[0].ic - expected.ic) < 1e-10);
  assert.ok(Math.abs(result.bjts[0].ib - expected.ib) < 1e-10);
  assert.doesNotThrow(() => assertBjtAnalysis(nl.bjts[0], 'ac'));
  assert.throws(() => parseNetlist('Bad\nQ1 c b 0 q\n.model q NPN(LABTEMP=40)\n.end'), /require EEVLLAB/);
});

test('DC solver evaluates the laboratory FET and validates model parameters', () => {
  const nl = parseNetlist('Laboratory FET\nV1 g 0 DC 5\nV2 d 0 DC 1\nM1 d g 0 0 mn\n.model mn NMOS(EEVLLAB=1 LABVT=2 LABK=0.000277777777777778)\n.end');
  assert.equal(nl.mosfets[0].fetModel, 'laboratory');
  const result = solveNonlinearDC(nl, {gmin: 1e-12});
  assert.ok(result.converged);
  const expected = fetLabEval(5, 1);
  assert.ok(Math.abs(result.mosfets[0].id - expected.id) < 1e-10);
  assert.doesNotThrow(() => assertFetAnalysis(nl.mosfets[0], 'ac'));
  assert.throws(() => parseNetlist('Bad\nM1 d g 0 0 mn\n.model mn NMOS(LABVT=2)\n.end'), /require EEVLLAB/);
  assert.throws(() => parseNetlist('Bad\nM1 d g 0 0 mn\n.model mn NMOS(EEVLLAB=1 LABVT=2 LABK=1m KP=2m)\n.end'), /cannot be combined/);
});

test('laboratory transistor AC uses the derivatives at the operating point', () => {
  const bjt='BJT AC\nV1 b 0 DC 0.65 AC 1\nV2 c 0 DC 5\nQ1 c b 0 qn\n.model qn NPN(EEVLLAB=1 LABTEMP=40 LABVA=60 LABICBO=2n IS=5f BF=100 BR=1)\n.ac lin 1 1k 1k\n.end';
  const br=solveSmallSignalAC(bjt), be=bjtLabEval(0.65,-4.35,{is0:5e-15,beta:100,br:1,temperature:40,va:60,icbo0:2e-9});
  const bs=br.smallSignal.find(x=>x.type==='bjt');
  assert.ok(Math.abs(bs.gm-be.dIcDvbe)<1e-10);
  const fet='FET AC\nV1 g 0 DC 5 AC 1\nV2 d 0 DC 1\nM1 d g 0 0 mn\n.model mn NMOS(EEVLLAB=1 LABVT=2 LABK=0.000277777777777778)\n.ac lin 1 1k 1k\n.end';
  const fr=solveSmallSignalAC(fet), fe=fetLabEval(5,1), fm=fr.smallSignal.find(x=>x.type==='mosfet');
  assert.ok(Math.abs(fm.gm-fe.gm)<1e-10);
  assert.ok(Math.abs(fm.gds-fe.gds)<1e-10);
});

test('laboratory BJT and FET transient preserve a constant operating point', () => {
  for (const [part,model] of [['Q1 d g 0 qn','.model qn NPN(EEVLLAB=1 IS=5f BF=100 BR=1)'],['M1 d g 0 0 mn','.model mn NMOS(EEVLLAB=1 LABVT=2 LABK=0.000277777777777778)']]) {
    const gate=part[0]==='Q'?0.65:5;
    const text=`transient\nV1 g 0 DC ${gate}\nV2 d 0 DC 1\n${part}\n${model}\n.tran 1u 5u\n.end`;
    const r=solveNonlinearTransient(text,{fixedStep:true,hmax:1e-6});
    assert.ok(r.converged,r.reason);
    assert.ok(Math.abs(r.nodeVoltages.g.at(-1)-gate)<1e-8);
    assert.ok(Math.abs(r.nodeVoltages.d.at(-1)-1)<1e-8);
  }
});

test('laboratory transistor transient approaches the corresponding final DC solution after a step', () => {
  for (const [part,model,lo,hi] of [
    ['Q1 d g 0 qn','.model qn NPN(EEVLLAB=1 IS=5f BF=100 BR=1)',0.55,0.65],
    ['M1 d g 0 0 mn','.model mn NMOS(EEVLLAB=1 LABVT=2 LABK=0.000277777777777778)',2,3]
  ]) {
    const shared=`VDD vdd 0 DC 5\nR1 vdd d 1k\nC1 d 0 1n\n${part}\n${model}`;
    const transient=solveNonlinearTransient(`step\nV1 g 0 PULSE(${lo} ${hi} 1u 10n 10n 20u 40u)\n${shared}\n.tran 50n 12u\n.end`,{hmax:50e-9});
    const dc=solveNonlinearDC(`final\nV1 g 0 DC ${hi}\n${shared}\n.end`);
    assert.ok(transient.converged,transient.reason);
    assert.ok(dc.converged,dc.reason);
    assert.ok(Math.abs(transient.nodeVoltages.d.at(-1)-dc.nodeVoltages.d)<0.01);
    assert.ok(Math.abs(transient.nodeVoltages.d[0]-transient.nodeVoltages.d.at(-1))>0.05);
  }
});

test('laboratory FET selection and inactive level-1 parameters survive editor netlist conversion', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain:'analog',registry}), cs=createCommandStack(doc);
  const id=cs.addComponent({type:'n_channel_e_mosfet_transistor',position:{x:0,y:0},params:{vto:3,kp:0.002,modelLevel:'fet-laboratory',labvt:1.5,labk:0.0004}});
  const text=buildNetlist(doc,{layout:true}).text;
  assert.match(text,/EEVLLAB=1/);
  const other=createDocument({domain:'analog',registry}), stack=createCommandStack(other), parsed=applyNetlistText(stack,text);
  assert.ok(parsed.ok,JSON.stringify(parsed.diagnostics));
  const actual=other.getComponent(id).params, expected=doc.getComponent(id).params;
  assert.ok(Math.abs(actual.labk-expected.labk)<1e-18);
  assert.deepEqual({...actual,labk:expected.labk},expected);
});
