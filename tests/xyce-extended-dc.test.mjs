import test from 'node:test';
import assert from 'node:assert/strict';
import {EXTENDED_DC_CASES as cases,EQUIVALENT_XYCE_TEMPERATURE_C,DC_VALIDATION_OPTIONS,zenerReference} from '../scripts/benchmarks/xyce-extended-dc.mjs';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {diodeEval} from '../assets/js/circuits/diode-model.js';

for(const c of cases)test(`extended DC fixture: ${c.id} satisfies independent reference`,()=>{
  const output=c.runEEVL(),result=c.validate(output);
  assert.equal(result.valid,true,JSON.stringify(result));
  assert.ok(result.metrics.maxNormalized<=1);
});
test('thermal-voltage adapter is a documented constants conversion, with equal TEMP and TNOM',()=>{
  const temperature=EQUIVALENT_XYCE_TEMPERATURE_C;
  assert.ok(Math.abs((temperature+273.15)*1.3806226e-23/1.6021918e-19-0.025852)<1e-16);
  for(const c of cases.filter(c=>c.metadata.category==='zener')){
    assert.ok(c.xyceNetlist.includes(`TNOM=${temperature}`));
    assert.ok(c.xyceNetlist.includes(`temp=${temperature}`));
    assert.ok(!c.eevlNetlist.includes('TNOM'));
  }
});
test('ascending and descending sweeps represent the same operating points',()=>{
  for(const family of ['voltage','current']){
    const up=cases.find(c=>c.id===`sweep-${family}-ascending`).runEEVL().rows;
    const down=cases.find(c=>c.id===`sweep-${family}-descending`).runEEVL().rows.toReversed();
    assert.equal(up.length,down.length);
    up.forEach((r,i)=>{assert.ok(Math.abs(r.x-down[i].x)<1e-12);r.values.forEach((v,j)=>assert.ok(Math.abs(v-down[i].values[j])<1e-12));});
  }
});
test('DC CSV accepts descending coordinates and rejects missing, reordered, duplicate and nonfinite points',()=>{
  const c=cases.find(c=>c.id==='sweep-voltage-descending'),out=c.runEEVL();
  const csv='V(IN),V(OUT),I(V1)\n'+out.rows.map(r=>[r.x,...r.values].join(',')).join('\n');
  assert.equal(c.validate(c.parseXyceCSV(csv)).valid,true);
  assert.throws(()=>c.parseXyceCSV('V(IN),V(OUT)\n1,0.5'),/Missing/);
  assert.throws(()=>c.parseXyceCSV('V(IN),V(OUT),I(V1)\n1,,0'),/Malformed/);
  assert.throws(()=>c.parseXyceCSV('V(IN),V(OUT),I(V1)\n1,NaN,0'),/Nonfinite/);
  assert.throws(()=>c.validate({...out,rows:out.rows.slice(1)}),/Incomplete/);
  const duplicate=structuredClone(out);duplicate.rows[1]=duplicate.rows[0];
  assert.throws(()=>c.validate(duplicate),/grid mismatch/);
});
test('invalid sweep direction, zero step, excessive points and missing source fail explicitly',()=>{
  const c=cases[0];
  for(const card of ['.dc V1 0 1 0','.dc V1 0 1 -1','.dc V1 0 10001 1','.dc V9 0 1 1']){
    assert.throws(()=>runCircuitAnalysis({kind:'dc',netlist:c.eevlNetlist.replace(/^\.dc.*$/m,card)}),error=>/^DC_SWEEP_/.test(error.code));
  }
});
test('nonconvergent DC points remain explicit NaN values and are never accepted as valid',()=>{
  const c=cases.find(c=>c.id==='zener-curve-bv5.1-ibv0.001');
  const r=runCircuitAnalysis({kind:'dc',netlist:c.eevlNetlist,options:{options:{...DC_VALIDATION_OPTIONS,maxIter:1}}}).result;
  assert.equal(r.converged,false);assert.ok(r.failed.length>0);
  for(const k of r.failed)assert.ok(Number.isNaN(r.nodeVoltages.out[k]));
  assert.equal(c.validate({converged:false,rows:[],stats:{failed:r.failed}}).valid,false);
});
test('bisection knee and small-signal derivative follow independent circuit identities',()=>{
  for(const p of [{bv:3.3,ibv:.005},{bv:5.1,ibv:.001},{bv:6.8,ibv:.0001}]){
    const knee=zenerReference(p.bv+1000*p.ibv,p);
    assert.ok(Math.abs(knee.voltage-p.bv)<1e-10);
    assert.ok(Math.abs(knee.current+p.ibv)<1e-12);
    const h=1e-3,r=zenerReference(12,p),gain=1/(1+1000*r.conductance);
    const numerical=(zenerReference(12+h,p).voltage-zenerReference(12-h,p).voltage)/(2*h);
    assert.ok(Math.abs(gain-numerical)<1e-7*gain);
  }
});
test('low reverse-bias leakage is a known model difference, not claimed full SPICE equivalence',()=>{
  const v=-0.1,Is=1e-14,vt=.025852;
  const smooth=diodeEval(v,{Is,bv:5.1,ibv:.001,gmin:0}).i;
  const piecewiseLeakage=-Is*(1+(3*vt/(Math.E*v))**3);
  assert.ok(Math.abs(smooth-piecewiseLeakage)/Math.abs(smooth)>0.002);
  for(const c of cases.filter(c=>c.kind==='dc'&&c.metadata.category==='zener'))assert.match(c.metadata.modelLimits,/not general diode-model equivalence/);
});
