import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {inspectorParamOrder} from '../assets/js/editor/view/inspector.js';

const dir=mkdtempSync(join(tmpdir(),'eevl-timer-model-')), loader=makeLoader(dir);
test.after(()=>rmSync(dir,{recursive:true,force:true}));
const probe=C('P','probe',{u:'y'},{name:'y'});
const run=(components,simulation={},onLog)=>runModel({format:'eevl-fastsim-model',version:1,name:'timer',netlist:{components:[...components,probe]},simulation:{tStop:8e-4,dt:1e-4,decimation:1,...simulation}}, {},{loader,onLog});
const cmd=C('U','step',{y:'u'},{t0:2e-4,before:0,after:1});
const time=(r,name='y')=>Array.from(r.times?.[name]??r.t);
const values=r=>Array.from(r.signals.y.length===1?r.signals.y[0]:r.signals.y);
const near=(a,b)=>{assert.equal(a.length,b.length);a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-12));};

test('discrete Timer runs through fixed clock, rounds duration, warns once and retains bool',async()=>{
  const logs=[];
  const r=await run([cmd,C('TM','timer',{u:'u',y:'y'},{mode:'ton',domain:'discrete',T:3e-4,Ts:2e-4})],{},x=>logs.push(x));
  near(time(r),[0,2e-4,4e-4,6e-4,8e-4]);
  assert.deepEqual(values(r),[0,0,0,1,1]);
  assert.equal(r.rates.y.Ts,2e-4);
  assert.equal(logs.filter(x=>x.includes('arredondamento de T=')).length,1);
});
test('non-grid discrete clock and inherited offset match explicit Ts',async()=>{
  const Ts=1.5e-4, offset=5e-5, T=3e-4;
  const sampled=C('A','sampler',{u:'u',y:'s'},{Ts,offset});
  const explicit=await run([cmd,sampled,C('TM','timer',{u:'s',y:'y'},{domain:'discrete',T,Ts,offset})],{switchingEvents:true});
  const inherited=await run([cmd,sampled,C('TM','timer',{u:'s',y:'y'},{domain:'discrete',T,Ts:-1})],{switchingEvents:true});
  near(time(explicit),[5e-5,2e-4,3.5e-4,5e-4,6.5e-4,8e-4]);
  assert.deepEqual(values(explicit),[0,0,0,1,1,1]);
  assert.deepEqual(values(explicit),values(inherited)); near(time(explicit),time(inherited));
});
test('continuous fallback has no sampling rate; ignored Ts expression and warning',async()=>{
  const logs=[];
  const r=await run([cmd,C('TM','timer',{u:'u',y:'y'},{mode:'ton',domain:'continuous',T:2.5e-4,Ts:'unknownUnused',offset:'unknownOffset'})],{},x=>logs.push(x));
  assert.deepEqual(values(r),[0,0,0,0,0,1,1,1,1]);
  assert.ok(!r.rates.y);
  assert.ok(logs.some(x=>x.includes('subpasso')));
});
test('discrete Timer refuses inherited continuous source and invalid widths',async()=>{
  await assert.rejects(()=>run([cmd,C('TM','timer',{u:'u',y:'y'},{domain:'discrete',T:1e-4,Ts:-1})]),/herdar/);
  await assert.rejects(()=>run([C('K','constant',{y:'u'},{value:'[1 0]'}),C('TM','timer',{u:'u',y:'y'},{T:1e-4})]),/escalar/);
});
test('Timer inspector has mode before domain',()=>{
  assert.deepEqual(inspectorParamOrder('timer',['domain','T','mode','Ts']),['mode','domain','T','Ts']);
});

test('readout matches engine quantization, inherited period and unresolved expressions',async()=>{
  const {timerReadoutText}=await import('../experiments/fast-sim/inherit-ts-panel.js');
  const t=k=>k;
  assert.match(timerReadoutText('50e-6','13e-6',null,t),/^N = 4 · Tₑ = .*timer.rounded$/);
  assert.match(timerReadoutText('50e-6','-1',{Ts:13e-6},t),/^N = 4/);
  assert.equal(timerReadoutText('delayDuration','1e-5',null,t),'timer.atRun');
  assert.equal(timerReadoutText('1e-5','-1',{unknown:true},t),'timer.atRun');
  // N = ⌈T/Ts⌉: T positivo menor que Ts é um tick, nunca zero (antes: 'timer.roundedZero')
  assert.equal(timerReadoutText('1e-6','1e-5',null,t),'N = 1 · Tₑ = 0.00001 s · timer.rounded');
});
test('text and diagram roundtrip keeps timer mode, domain, T and inherited Ts',async()=>{
  const {printModelText,parseModelText,mergeTextIntoModel}=await import('../assets/js/fastsim/text-model.js');
  const {toNetlist}=await import('../assets/js/fastsim/model.js');
  const {createFastSimRegistry}=await import('../assets/js/fastsim/submodel.js');
  const m={format:'eevl-fastsim-model',version:1,name:'timer',netlist:{components:[cmd,C('A','sampler',{u:'u',y:'s'},{Ts:1e-4}),C('TM','timer',{u:'s',y:'y'},{mode:'tp',domain:'discrete',T:0.0003,Ts:-1}),probe]}};
  const text=printModelText(m), parsed=parseModelText(text);
  assert.ok(parsed.ok,JSON.stringify(parsed.errors));
  const diagram=mergeTextIntoModel(null,parsed).model;
  const c=toNetlist(diagram,createFastSimRegistry()).components.find(c=>c.id==='TM');
  assert.equal(c.params.mode,'tp');assert.equal(c.params.domain,'discrete');
  assert.equal(Number(c.params.T),0.0003);assert.equal(Number(c.params.Ts),-1);
});

test('continuous Timer retains inactive Ts and offset when imported and switched to discrete',async()=>{
  const {parseEvlmModel}=await import('../assets/js/evlm/fastsim-view.js');
  const {mergeTextIntoModel}=await import('../assets/js/fastsim/text-model.js');
  const {toNetlist}=await import('../assets/js/fastsim/model.js');
  const {timerReadoutText}=await import('../experiments/fast-sim/inherit-ts-panel.js');
  const parsed=parseEvlmModel(`evlm 1
model timer_ui
netlist
 U = step(y=u,t0=0.0001,before=0,after=1)
 A = sampler(u=u,y=s,Ts=0.000013)
 TM = timer(u=s,y=y,mode='ton',domain='continuous',T=0.00005,Ts=0.000013,offset=0.000002)
 P = probe(u=y,name='y')
end
simulation = transient(dt=0.00001,tStop=0.001,switchingEvents=true)
end
`);
  assert.ok(parsed.ok,JSON.stringify(parsed.errors));
  const model=mergeTextIntoModel(null,parsed).model;
  const timer=model.diagram.components.find(c=>c.id==='TM');
  assert.equal(Number(timer.params.Ts),13e-6);
  assert.equal(Number(timer.params.offset),2e-6);
  timer.params.domain='discrete';
  const c=toNetlist(model).components.find(c=>c.id==='TM');
  assert.match(timerReadoutText(c.params.T,c.params.Ts,null,k=>k),/^N = 4/);
  assert.equal(Number(c.params.offset),2e-6);
  timer.params.Ts='-1';
  const {estimateInheritedTs}=await import('../assets/js/fastsim/inherit-ts-estimate.js');
  const inherited=estimateInheritedTs(model).get('TM');
  assert.equal(inherited.Ts,13e-6);
  assert.match(timerReadoutText(timer.params.T,timer.params.Ts,inherited,k=>k),/^N = 4/);
});

test('continuous timer event cuts switch a physical load for a pulse shorter than dt',async()=>{
  const start=21e-6,T=5e-6,period=1e-4, logs=[];
  const r=await run([
    C('G','ground',{p:'0'}),
    C('V','vdc',{p:'a',n:'0'},{V:1}),
    C('S','switch',{p:'a',n:'b',g:'y'},{Ron:1e-6,Roff:1e9,analysisSwitch:true}),
    C('R','resistor',{p:'b',n:'0'},{R:10}),
    C('VM','voltmeter',{p:'b',n:'0',v:'v'},{analysisMean:true,analysisPeriod:period}),
    C('U','step',{y:'u'},{t0:start,before:0,after:1}),
    C('TM','timer',{u:'u',y:'y'},{mode:'tp',domain:'continuous',T}),
  ],{switchingEvents:true,tStop:period,dt:period},x=>logs.push(x));
  assert.equal(r.stats.timerCuts,2);
  assert.ok(!logs.some(x=>x.includes('subpasso não localizado')));
  const mean=r.signals.analysis_VM_mean;
  assert.ok(Math.abs(mean[0]-T/period)<1e-6,JSON.stringify(mean));

});
test('continuous traceable cascade cuts exactly at two delays and ignores canceled TON deadline',async()=>{
  const start=21e-6,T=5e-6;
  const r=await run([
    C('U','step',{y:'u'},{t0:start,before:0,after:1}),
    C('A','timer',{u:'u',y:'a'},{mode:'ton',T}),
    C('B','timer',{u:'a',y:'y'},{mode:'ton',T}),
  ],{switchingEvents:true,tStop:1e-4,dt:1e-4});
  assert.equal(r.stats.timerCuts,3);
  assert.deepEqual(values(r),[0,1]);
  const r2=await run([
    C('U','step',{y:'u'},{t0:start,before:0,after:1}),
    C('Z','step',{y:'z'},{t0:start+T,before:1,after:0}),
    C('AND','logic',{u1:'u',u2:'z',y:'a'},{op:'and'}),
    C('TM','timer',{u:'a',y:'y'},{mode:'ton',T}),
  ],{switchingEvents:true,tStop:1e-4,dt:1e-4});
  assert.equal(r2.stats.timerCuts,2);
  assert.deepEqual(values(r2),[0,0]);
});

test('continuous substeps preserve the aligned discrete Timer clock',async()=>{
  const r=await run([
    C('U','step',{y:'u'},{t0:21e-6,before:0,after:1}),
    C('A','timer',{u:'u',y:'a'},{mode:'tp',T:5e-6}),
    C('PA','probe',{u:'a'},{name:'a'}),
    C('B','timer',{u:'u',y:'y'},{mode:'ton',domain:'discrete',Ts:1e-4,T:2e-4}),
  ],{switchingEvents:true,tStop:4e-4,dt:1e-4});
  assert.equal(r.stats.timerCuts,2);
  near(time(r),[0,1e-4,2e-4,3e-4,4e-4]);
  assert.deepEqual(values(r),[0,0,0,1,1]);
});

for (const physicalCoupling of ['explicit','predictive']) for (const decimation of [1, 2]) {
  test('short TP preserves heat and torque impulse in '+physicalCoupling+' coupling, slow clock '+decimation,async()=>{
    const start=21e-6,T=5e-6,dt=1e-4;
    const r=await run([
      C('U','step',{y:'u'},{t0:start,before:0,after:1}),
      C('TM','timer',{u:'u',y:'y'},{mode:'tp',T}),
      C('HS','heat_source',{p:'a',n:'0',u:'y'},{gain:2}),
      C('CT','thermal_capacitor',{p:'a'},{C:4,T0:0}),
      C('TS','temp_sensor',{p:'a',T:'temp'}),
      C('TQ','torque_source',{p:'0',n:'w',u:'y'},{gain:3}),
      C('J','inertia',{p:'w'},{J:2}),
      C('SP','speed_sensor',{p:'w',w:'speed'}),
    ],{switchingEvents:true,physicalCoupling,tStop:2*dt,dt,mechDecimation:decimation,thermalDecimation:decimation});
    assert.equal(r.stats.timerCuts,2);
    assert.ok(Math.abs(r.signals.TS.at(-1)-2*T/4)<1e-12, 'heat '+r.signals.TS.at(-1));
    assert.ok(Math.abs(r.signals.SP.at(-1)-3*T/2)<1e-12, 'speed '+r.signals.SP.at(-1));
  });
}

for (const mode of ['tof','tp']) test('discrete '+mode+' at several ticks per base step and coincident second clock',async()=>{
  const dt=0.125, Ts=dt/4, T=2*Ts;
  const r=await run([
    C('U','step',{y:'u'},{t0:Ts,before:mode==='tof'?1:0,after:mode==='tof'?0:1}),
    C('TM','timer',{u:'u',y:'y'},{mode,domain:'discrete',T,Ts}),
    C('A','sampler',{u:'y',y:'a'},{Ts:3*Ts}),
    C('PA','probe',{u:'a'},{name:'a'}),
  ],{switchingEvents:true,dt,tStop:2*dt});
  near(time(r),Array.from({length:9},(_,k)=>k*Ts));
  assert.deepEqual(values(r),mode==='tof'?[1,1,1,0,0,0,0,0,0]:[0,1,1,0,0,0,0,0,0]);
  near(time(r,'a'),[0,3*Ts,6*Ts]);
  assert.deepEqual(Array.from(r.signals.a),mode==='tof'?[1,0,0]:[0,0,0]);
});

test('continuous TON cancels at a coincident source edge, expiry and foreign tick',async()=>{
  const dt=0.125,Ts=dt/4;
  const r=await run([
    C('U','step',{y:'u'},{t0:Ts,before:0,after:1}),
    C('Z','step',{y:'z'},{t0:2*Ts,before:1,after:0}),
    C('AND','logic',{u1:'u',u2:'z',y:'a'},{op:'and'}),
    C('TM','timer',{u:'a',y:'q'},{mode:'ton',T:Ts}),
    C('S','sampler',{u:'q',y:'y'},{Ts:2*Ts}),
  ],{switchingEvents:true,dt,tStop:2*dt});
  near(time(r),[0,2*Ts,4*Ts,6*Ts,8*Ts]);
  assert.deepEqual(values(r),[0,0,0,0,0]);
});

test('explicit physical coupling without actual cuts preserves legacy mechanical and thermal samples',async()=>{
  const comps=[
    C('U','ramp',{y:'u'},{slope:1}),
    C('K','constant',{y:'q'},{value:0}),
    C('TM','timer',{u:'q',y:'y'},{mode:'ton',T:1}),
    C('HS','heat_source',{p:'a',n:'0',u:'u'},{gain:2}),
    C('CT','thermal_capacitor',{p:'a'},{C:4,T0:0}),
    C('TS','temp_sensor',{p:'a',T:'temp'}),
    C('TQ','torque_source',{p:'0',n:'w',u:'u'},{gain:3}),
    C('J','inertia',{p:'w'},{J:2}),
    C('SP','speed_sensor',{p:'w',w:'speed'}),
  ];
  const sim={dt:0.125,tStop:1,mechDecimation:2,thermalDecimation:4};
  const old=await run(comps,sim), events=await run(comps,{...sim,switchingEvents:true});
  assert.equal(events.stats.timerCuts,0);
  assert.deepEqual(events.signals.TS,old.signals.TS);
  assert.deepEqual(events.signals.SP,old.signals.SP);
});

test('continuous TP drives a closed-loop RK4 integrator without stage mutation',async()=>{
  const start=21e-6,T=5e-6,dt=1e-4;
  const r=await run([
    C('U','step',{y:'u'},{t0:start,before:0,after:1}),
    C('TM','timer',{u:'u',y:'pulse'},{mode:'tp',T}),
    C('G','gain',{u:'y',y:'neg'},{K:-1}),
    C('A','sum',{u1:'pulse',u2:'neg',y:'e'},{signs:'++'}),
    C('I','integrator',{u:'e',y:'y'},{x0:0}),
  ],{switchingEvents:true,integration:'rk4',tStop:2*dt,dt});
  assert.equal(r.stats.timerCuts,2);
  const exact=-Math.expm1(-T)*Math.exp(-(2*dt-start-T));
  assert.ok(Math.abs(values(r).at(-1)-exact)<1e-12);
});

test('continuous scope streams Timer ticks correctly through buffer wrap and abort',async()=>{
  const dt=0.125,Ts=dt/4,chunks=[],ctrl={aborted:false};
  const components=[
    C('U','step',{y:'u'},{t0:Ts,before:0,after:1}),
    C('TM','timer',{u:'u',y:'y'},{mode:'tp',domain:'discrete',T:2*Ts,Ts}),
    probe,
  ];
  await assert.rejects(runModel({format:'eevl-fastsim-model',version:1,name:'timer-live',netlist:{components},simulation:{dt,tStop:1,decimation:1,switchingEvents:true}}, {},{
    loader,continuous:true,chunkMs:0,chunkSignals:['y'],signal:ctrl,
    onChunk:c=>{chunks.push(c);if(chunks.length>12)ctrl.aborted=true;},
  }),/interrompida/);
  const t=chunks.flatMap(c=>Array.from(c.times.y??[])), y=chunks.flatMap(c=>Array.from(c.signals.y??[]));
  assert.ok(t.length>2048,t.length);
  assert.equal(t.length,y.length);
  t.forEach((v,i)=>{assert.equal(v,i*Ts);assert.equal(y[i],i===1||i===2?1:0);});
});

test('cached continuous deadline survives idle grid and foreign clock steps before a cascade',async()=>{
  const dt=0.125,Ts=dt/4, start=17*Ts, T=3*Ts/2;
  const r=await run([
    C('U','step',{y:'u'},{t0:start,before:0,after:1}),
    C('A','timer',{u:'u',y:'a'},{mode:'ton',T}),
    C('B','timer',{u:'a',y:'b'},{mode:'ton',T}),
    C('S','sampler',{u:'b',y:'y'},{Ts}),
  ],{switchingEvents:true,dt,tStop:8*dt});
  near(time(r),Array.from({length:33},(_,i)=>i*Ts));
  assert.deepEqual(values(r),Array.from({length:33},(_,i)=>i>=20?1:0));
  assert.equal(r.stats.timerCuts,1); // first deadline is between ticks; second coincides
});

for (const thermalInput of ['ramp','speed']) test('independent TP cuts do not change explicit torque/heat sampling: '+thermalInput,async()=>{
  const dt=0.125, sim={dt,tStop:1,switchingEvents:true,physicalCoupling:'explicit',mechDecimation:2,thermalDecimation:4};
  const plant=[
    C('U','ramp',{y:'ramp'},{slope:1}),
    C('TQ','torque_source',{p:'0',n:'w',u:'ramp'},{gain:3}),
    C('J','inertia',{p:'w'},{J:2}),
    C('SP','speed_sensor',{p:'w',w:'speed'}),
    C('HS','heat_source',{p:'a',n:'0',u:thermalInput},{gain:2}),
    C('CT','thermal_capacitor',{p:'a'},{C:4,T0:0}),
    C('TS','temp_sensor',{p:'a',T:'temp'}),
  ];
  const baseline=await run([...plant,C('K','constant',{y:'y'},{value:0})],sim);
  // Both cuts are in the grid interval which closes the mechanical window.
  const cuts=await run([...plant,C('S','step',{y:'u'},{t0:dt*1.25,before:0,after:1}),
    C('TM','timer',{u:'u',y:'y'},{mode:'tp',T:dt/8})],sim);
  assert.equal(cuts.stats.timerCuts,2);
  assert.deepEqual(cuts.signals.SP,baseline.signals.SP);
  assert.deepEqual(cuts.signals.TS,baseline.signals.TS);
});

// Physical switch observer sees the true subintervals even when the ordinary
// recorded signal only has samples at the base-grid boundaries.
const switchedTimer=async(sources,params={},sim={})=>{
  const dt=sim.dt??1e-4,logs=[];
  const r=await run([
    C('G','ground',{p:'0'}),
    C('V','vdc',{p:'a',n:'0'},{V:1}),
    C('S','switch',{p:'a',n:'b',g:'y'},{Ron:1e-6,Roff:1e9,analysisSwitch:true}),
    C('R','resistor',{p:'b',n:'0'},{R:10}),
    C('VM','voltmeter',{p:'b',n:'0',v:'v'},{analysisMean:true,analysisPeriod:dt}),
    ...sources,C('TM','timer',{u:'u',y:'y'},{mode:'tp',T:5e-6,...params}),
  ],{switchingEvents:true,tStop:dt,dt,...sim},x=>logs.push(x));
  assert.ok(!logs.some(x=>x.includes('subpasso não localizado')),logs.join('\n'));
  return r;
};
test('ramp comparator uses the right limit at a strict crossing',async()=>{
  const r=await switchedTimer([
    C('U','ramp',{y:'r'},{slope:1}),
    C('K','constant',{y:'k'},{value:21e-6}),
    C('CMP','compare',{a:'r',b:'k',y:'u'},{op:'>'}),
  ]);
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-0.05)<1e-6);
  near(time(r,'analysis_S_switch'),[0,21e-6,26e-6]);
});
test('a representable crossing near zero is not swallowed by the later ramp scale',async()=>{
  const start=1e-20,T=5e-6;
  const r=await switchedTimer([
    C('U','ramp',{y:'r'},{slope:1e9}),
    C('K','constant',{y:'k'},{value:1e-11}),
    C('CMP','compare',{a:'r',b:'k',y:'u'},{op:'>'}),
  ],{T});
  const times=time(r,'analysis_S_switch');
  assert.equal(times.length,3,JSON.stringify(times));
  assert.ok(Math.abs(times[1]/start-1)<1e-12,JSON.stringify(times));
  assert.ok(Math.abs((times[2]-times[1])/T-1)<1e-12,JSON.stringify(times));
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-T/1e-4)<1e-6);
});
test('tiny signal scale preserves a real rising edge and never invents a startup pulse',async()=>{
  for(const threshold of [1e-31,-1e-31]){
    const r=await switchedTimer([
      C('U','ramp',{y:'r'},{slope:1e-11}),
      C('K','constant',{y:'k'},{value:threshold}),
      C('CMP','compare',{a:'r',b:'k',y:'u'},{op:'>'}),
    ]);
    const times=time(r,'analysis_S_switch');
    if(threshold>0){
      assert.equal(times.length,3,JSON.stringify(times));
      assert.ok(Math.abs(times[1]/1e-20-1)<1e-12,JSON.stringify(times));
      assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-0.05)<1e-6);
    } else {
      assert.deepEqual(times,[0]);
      assert.ok(Math.abs(r.signals.analysis_VM_mean[0])<1e-6);
    }
  }
});
test('sine crossing close to zero resolves to time precision rather than a fixed bisection count',async()=>{
  const w=2*Math.PI*1e4, threshold=1e-15, start=Math.asin(threshold)/w;
  const r=await switchedTimer([
    C('U','sine',{y:'r'},{amp:1,f:1e4,phase:0,offset:0}),
    C('K','constant',{y:'k'},{value:threshold}),
    C('CMP','compare',{a:'r',b:'k',y:'u'},{op:'>'}),
  ]);
  const times=time(r,'analysis_S_switch');
  assert.equal(times.length,3,JSON.stringify(times));
  assert.ok(Math.abs(times[1]/start-1)<1e-12,JSON.stringify(times));
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-0.05)<1e-6);
});
test('PWM with triangular carrier and dead time drives a short TP',async()=>{
  const r=await switchedTimer([
    C('K','constant',{y:'m'},{value:0.5}),
    C('C','carrier',{y:'c'},{f:1e4,min:0,max:1,duty:0.5}),
    C('PWM','pwm',{m:'m',c:'c',g:'u',gn:'gn'},{deadTime:2e-6}),
  ]);
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-0.05)<1e-6,JSON.stringify(r.signals.analysis_VM_mean));
  near(time(r,'analysis_S_switch'),[0,77e-6,82e-6]);
});
test('sine versus held threshold localizes a rising edge by bisection',async()=>{
  const r=await switchedTimer([
    C('U','sine',{y:'s'},{amp:1,f:1e4,phase:0,offset:0}),
    C('K','constant',{y:'k'},{value:0.5}),
    C('CMP','compare',{a:'s',b:'k',y:'u'},{op:'>'}),
  ]);
  near(time(r,'analysis_S_switch'),[0,1e-4/12,1e-4/12+5e-6]);
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-0.05)<1e-6);
});
test('ideal periodic pulse commands a TP inside a large base step',async()=>{
  const r=await switchedTimer([
    C('U','pulse',{y:'u'},{timing:'freq',v1:0,v2:1,td:21e-6,f:1e4,duty:0.05}),
  ],{T:2e-6});
  near(time(r,'analysis_S_switch'),[0,21e-6,23e-6]);
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-0.02)<1e-6);
});

test('multiple PWM periods within one grid step do not lose or double edges',async()=>{
  const dt=1e-4,T=1e-6;
  const r=await switchedTimer([
    C('K','constant',{y:'m'},{value:0.5}),
    C('C','carrier',{y:'c'},{f:1e5,min:0,max:1,duty:1}),
    C('PWM','pwm',{m:'m',c:'c',g:'u',gn:'gn'},{deadTime:0}),
    // The same owned PWM also drives another independently observed switch.
    C('S2','switch',{p:'a',n:'b2',g:'u'},{Ron:1e-6,Roff:1e9,analysisSwitch:true}),
    C('R2','resistor',{p:'b2',n:'0'},{R:10}),
  ],{T},{dt});
  const want=[0];
  for(let k=1;k<10;k++)want.push(k*1e-5,k*1e-5+T);
  near(time(r,'analysis_S_switch'),want);
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-9*T/dt)<1e-6);
  const pwmTimes=[0];
  for(let k=0;k<10;k++){pwmTimes.push(k*1e-5+5e-6);if(k<9)pwmTimes.push((k+1)*1e-5);}
  near(time(r,'analysis_S2_switch'),pwmTimes);
});
test('unpredictable feedback comparator retains explicit fallback warning',async()=>{
  const logs=[];
  const r=await run([
    C('U','constant',{y:'u'},{value:1}),
    C('I','integrator',{u:'u',y:'x'},{x0:0}),
    C('K','constant',{y:'k'},{value:0.000021}),
    C('CMP','compare',{a:'x',b:'k',y:'cmd'},{op:'>'}),
    C('TM','timer',{u:'cmd',y:'y'},{mode:'tp',T:0.000005}),
  ],{switchingEvents:true,dt:1e-4,tStop:3e-4},x=>logs.push(x));
  assert.ok(logs.some(x=>x.includes('origem não rastreável')));
  assert.equal(r.stats.timerCuts,undefined);
});

test('sine-modulated PWM with a triangular carrier preserves the true rising edge',async()=>{
  const dt=1e-4, T=5e-6;
  const r=await switchedTimer([
    C('U','sine',{y:'m'},{amp:0.25,offset:0.5,f:1000,phase:0}),
    C('C','carrier',{y:'c'},{f:1/dt,min:0,max:1,duty:0.5}),
    C('PWM','pwm',{m:'m',c:'c',g:'u',gn:'gn'},{deadTime:0}),
  ],{T},{dt});
  // Independent scalar reference on the falling half of the carrier.
  let lo=dt/2, hi=dt;
  for(let k=0;k<60;k++){const m=(lo+hi)/2;if(0.5+0.25*Math.sin(2*Math.PI*1000*m)>2*(1-m/dt))hi=m;else lo=m;}
  near(time(r,'analysis_S_switch'),[0,hi,hi+T]);
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-T/dt)<1e-6);
});

test('PWM with internal carrier is expanded and traced through the same Timer agenda',async()=>{
  const r=await switchedTimer([
    C('K','constant',{y:'m'},{value:0.5}),
    C('PWM','pwm',{m:'m',g:'u',gn:'gn'},{carrier:'triangle',f:1e4,min:0,max:1,deadTime:2e-6}),
  ]);
  near(time(r,'analysis_S_switch'),[0,77e-6,82e-6]);
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0]-0.05)<1e-6);
});
