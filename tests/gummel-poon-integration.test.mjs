import test from 'node:test';
import assert from 'node:assert/strict';
import { bjtEval } from '../assets/js/circuits/bjt-model.js';
import { bjtCharges, bjtSubstrateCharge } from '../assets/js/circuits/device-charge.js';
import { smallSignalCards, solveSmallSignalAC } from '../assets/js/circuits/nonlinear-ac.js';
import { solveNonlinearDC } from '../assets/js/circuits/nonlinear-dc.js';
import { parseNetlist } from '../assets/js/circuits/nonlinear-netlist.js';
import { solveNonlinearTransient } from '../assets/js/circuits/nonlinear-transient.js';

const acCard = '.ac lin 1 1k 1k';
const transientCard = '.tran 1u 10u';
const explicitGummelPoon = 'LEVEL=1 VAF=0 VAR=0 IKF=0 IKR=0';
const inferredGummelPoon = 'VAF=45 VAR=8 IKF=2m IKR=4m';
const acOnly = { code: 'BJT_GP_ANALYSIS_UNSUPPORTED' };

function netlist(modelParameters = '', analysis = '') {
  const bias = analysis === acCard ? 'DC 0.6 AC 1' : 'DC 0.6';
  return `Common emitter
VCC vcc 0 DC 5
VB b 0 ${bias}
RC vcc c 1k
Q1 c b 0 qn
.model qn NPN(IS=1e-14 BF=100 BR=2 CJE=2p ${modelParameters})
${analysis}
.end`;
}

function sampleNode(result,node,t){const T=result.time,V=result.nodeVoltages[node];let lo=0,hi=T.length-1;while(hi-lo>1){const mid=(lo+hi)>>1;if(T[mid]<=t)lo=mid;else hi=mid;}return V[lo]+(V[hi]-V[lo])*(t-T[lo])/(T[hi]-T[lo]);}

test('the parser selects Gummel-Poon explicitly by LEVEL=1 or from an active parameter', () => {
  const cases = [
    ['', 'ebers-moll', [0, 0, 0, 0]],
    ['VAF=0 VAR=0 IKF=0 IKR=0', 'ebers-moll', [0, 0, 0, 0]],
    ['LEVEL=1', 'gummel-poon', [0, 0, 0, 0]],
    [explicitGummelPoon, 'gummel-poon', [0, 0, 0, 0]],
    ['VAF=45', 'gummel-poon', [45, 0, 0, 0]],
    ['VAR=8', 'gummel-poon', [0, 8, 0, 0]],
    ['IKF=2m', 'gummel-poon', [0, 0, 2e-3, 0]],
    ['IKR=4m', 'gummel-poon', [0, 0, 0, 4e-3]],
    [inferredGummelPoon, 'gummel-poon', [45, 8, 2e-3, 4e-3]],
  ];
  for (const [parameters, expected, values] of cases) {
    const parsed = parseNetlist(netlist(parameters));
    for (const model of [parsed.models.get('qn').bjt, parsed.bjts[0]]) {
      assert.equal(model.bjtModel, expected);
      assert.deepEqual([model.vaf, model.var, model.ikf, model.ikr], values);
    }
  }
});

test('the parser reports the model line for invalid Gummel-Poon parameters and levels', () => {
  for (const key of ['VAF', 'VAR', 'IKF', 'IKR']) {
    for (const value of ['-1', 'NaN', 'Infinity', '1e309', 'nope']) {
      assert.throws(
        () => parseNetlist(netlist(`${key}=${value}`)),
        { code: 'PARSE_ERROR', lineNumber: 6 },
        `${key}=${value}`,
      );
    }
  }
  assert.throws(() => parseNetlist(netlist('LEVEL=nope')), { code: 'PARSE_ERROR', lineNumber: 6 });
  assert.throws(() => parseNetlist(netlist('LEVEL=2')), { code: 'NETLIST_UNSUPPORTED', lineNumber: 6 });
});

test('an explicit Ebers-Moll model conflicts with each active Gummel-Poon parameter', () => {
  const [legacy] = parseNetlist(netlist()).bjts;
  for (const key of ['vaf', 'var', 'ikf', 'ikr']) {
    assert.throws(
      () => bjtEval(0.6, -1, { ...legacy, [key]: 1 }),
      { name: 'RangeError', message: /Ebers-Moll.*Gummel-Poon/ },
      key,
    );
  }
});

test('AC rejects Gummel-Poon while transient accepts its charge model', () => {
  for (const parameters of [explicitGummelPoon, inferredGummelPoon]) {
    assert.throws(() => solveSmallSignalAC(netlist(parameters, acCard)), acOnly);
    const transient = solveNonlinearTransient(netlist(parameters, transientCard));
    assert.ok(transient.converged, transient.reason);
    assert.equal(transient.devices.bjts, 1);
  }
});

test('direct small-signal cards still reject GP; BJT charge helper returns finite GP charges', () => {
  for (const parameters of [explicitGummelPoon, inferredGummelPoon]) {
    const parsed = parseNetlist(netlist(parameters));
    const op = solveNonlinearDC(parsed);
    assert.ok(op.converged, op.reason);
    const [{ vbe, vbc }] = op.bjts;
    assert.throws(() => smallSignalCards(parsed, op), acOnly);
    const charge = bjtCharges(vbe, vbc, parsed.bjts[0]);
    for (const key of ['qbe', 'qbc', 'cbe', 'cbeBc', 'cbc']) assert.ok(Number.isFinite(charge[key]), key);
  }
  assert.ok(Number.isFinite(bjtCharges(0.6, -1, { type: 'npn', is: 1e-14, bf: 100, br: 2, vaf: 45 }).qbe));
});

test('Gummel-Poon transient charge Jacobian matches finite differences on both VBE branches', () => {
  for (const type of ['npn', 'pnp']) {
    const p = { type, is: 1e-14, bf: 100, br: 2, bjtModel: 'gummel-poon', vaf: 45, var: 8, ikf: 2e-3, ikr: 4e-3, tf: 2e-9, tr: 3e-9 };
    const sign = type === 'pnp' ? -1 : 1;
    for (const vbeN of [-0.1, 0.65]) {
      const vbe = sign * vbeN, vbc = sign * -0.25, h = 1e-7, r = bjtCharges(vbe, vbc, p);
      const be = bjtCharges(vbe + h, vbc, p), bm = bjtCharges(vbe - h, vbc, p);
      const ce = bjtCharges(vbe, vbc + h, p), cm = bjtCharges(vbe, vbc - h, p);
      assert.ok(Math.abs((be.qbe - bm.qbe) / (2 * h) - r.cbe) < 2e-5);
      assert.ok(Math.abs((ce.qbe - cm.qbe) / (2 * h) - r.cbeBc) < 2e-5);
      assert.ok(Math.abs((ce.qbc - cm.qbc) / (2 * h) - r.cbc) < 2e-5);
    }
  }
});

test('the parser retains four-terminal BJT substrate capacitance parameters', () => {
  const parsed = parseNetlist(`four-terminal GP BJT\nV1 c 0 0\nQ1 c b e s qn\n.model qn NPN(LEVEL=1 CJS=2p VJS=0.7 MJS=0.4 TF=2n)\n.end`);
  assert.equal(parsed.bjts[0].substrate, 's');
  assert.equal(parsed.bjts[0].cjs, 2e-12);
  assert.equal(parsed.bjts[0].tf, 2e-9);
});

test('BJT area scales currents, capacitances and series resistances per instance without changing the shared model',()=>{
  const parsed=parseNetlist(`area\nVCC vcc 0 5\nVB b 0 0.65\nRC vcc c 1k\nQ1 c b 0 s qn 5\n.model qn NPN(IS=5e-18 BF=100 RB=100 RC=50 RE=10 CJE=2p CJC=1p CJS=3p TF=2n)\n.end`);
  const [q]=parsed.bjts,model=parsed.models.get('qn').bjt;
  assert.equal(q.area,5);assert.ok(Math.abs(q.is-2.5e-17)<1e-30);assert.equal(q.rb,20);assert.equal(q.rc,10);assert.equal(q.re,2);
  assert.ok(Math.abs(q.cje-10e-12)<1e-24);assert.ok(Math.abs(q.cjc-5e-12)<1e-24);assert.ok(Math.abs(q.cjs-15e-12)<1e-24);assert.equal(q.tf,2e-9);
  assert.equal(model.is,5e-18);assert.equal(model.rb,100);assert.equal(model.cje,2e-12);
  assert.throws(()=>parseNetlist(`area\nQ1 c b 0 qn 0\n.model qn NPN()\n.end`),{code:'PARSE_ERROR',lineNumber:2});
});

test('BJT area two matches two identical area-one devices in DC and capacitive transient',()=>{
  const dc=area=>`area\nVCC vcc 0 5\nVB b 0 PULSE(0.55 0.75 1u 20n 20n 2u 5u)\nRC vcc c 1k\nQ1 c b 0 qn${area===1?'':' '+area}\n${area===1?'Q2 c b 0 qn\n':''}.model qn NPN(IS=1e-14 BF=100 BR=2 RB=120 RC=40 RE=8 CJE=2p CJC=1p TF=1n)\n.tran 10n 5u\n.end`;
  for(const method of ['trap','be']){
    const a=solveNonlinearTransient(dc(2),{method,hmax:20e-9}),b=solveNonlinearTransient(dc(1),{method,hmax:20e-9});
    assert.ok(a.converged&&b.converged,`${method}: ${a.reason}/${b.reason}`);
    for(const t of [0.5e-6,1.5e-6,2.5e-6,4.5e-6])assert.ok(Math.abs(sampleNode(a,'c',t)-sampleNode(b,'c',t))<2e-5,`${method} @${t}`);
  }
});

test('BJT substrate charge follows the forward continuation and its derivative',()=>{
 const p={cj0:2.5e-12,vj:0.2636,m:0.1262},h=1e-7;
 for(const v of [-1,0,0.3,35]){
  const q=bjtSubstrateCharge(v,p),plus=bjtSubstrateCharge(v+h,p),minus=bjtSubstrateCharge(v-h,p);
  assert.ok(Math.abs((plus.q-minus.q)/(2*h)-q.c)<1e-5*Math.max(1e-12,Math.abs(q.c)));
 }
});

test('legacy Ebers-Moll still supports small-signal AC and transient analysis', () => {
  const ac = solveSmallSignalAC(netlist('', acCard));
  assert.equal(ac.smallSignal[0].type, 'bjt');
  assert.ok(ac.smallSignal[0].cbe > 0);
  assert.ok(Number.isFinite(ac.magnitude.c[0]) && ac.magnitude.c[0] > 0);

  const transient = solveNonlinearTransient(netlist('', transientCard));
  assert.ok(transient.converged, transient.reason);
  assert.equal(transient.devices.bjts, 1);
  const collector = transient.nodeVoltages.c.at(-1);
  assert.ok(Math.abs(collector - ac.operatingPoint.nodeVoltages.c) < 1e-6);
});
