import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
const runner=resolve('assets/js/fastsim/runner.js'), engine=runner.replace('runner.js','engine.js');
const token=randomUUID(), ep=runner.replace('runner.js',`energy-engine-${token}.js`), rp=runner.replace('runner.js',`energy-runner-${token}.js`);
const replace=(s,a,b)=>{if(!s.includes(a))throw Error('Instrumentation anchor missing: '+a);return s.replace(a,b)};
const source=readFileSync(engine,'utf8'), rs=readFileSync(runner,'utf8');
let es=replace(source,'    st.e = E.net.stepper',`    E.net.addProbe({id:'energy.dc',type:'i',element:'V1'});
    for(let k=1;k<=3;k++) E.net.addProbe({id:'energy.l'+k,type:'i',element:'AM'+k});
    globalThis.energyNames(E.net.outputNames);
    st.e = E.net.stepper`);
es=replace(es,'    if (integrateLoss) lossHook(h, y0, y1, switches);','    globalThis.energySegment(h,y0,y1,c.t+offset);\n    if (integrateLoss) lossHook(h, y0, y1, switches,c.t+offset);');
es=replace(es,'const lossHook = (h, y0, y1, swn) => {','const lossHook = (h, y0, y1, swn, time) => {');
es=replace(es,'      const q = igbts[g], qq = q.q,','      const q = igbts[g], previousEnergy=q.e, qq = q.q,');
es=replace(es,'      q.gPrev = gt; q.iEnd = i1; q.vEnd = v1;','      globalThis.energyLoss(time, 0.5 * (a.igbt + a.diode + b.igbt + b.diode) * h, q.e-previousEnergy);\n      q.gPrev = gt; q.iEnd = i1; q.vEnd = v1;');
es=replace(es,'}, {allOutputs: !!analysis});','}, {allOutputs: true});');
const model=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));model.scripts.post='';
const loader=s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const results=[];
try{
 writeFileSync(ep,es);writeFileSync(rp,replace(rs,"'./engine.js'",`'./${ep.split('/').at(-1)}'`));
 const {runModel}=await import(pathToFileURL(rp));
 for(const us of [1,0.5])for(const mode of ['off','fast','precise']){
  let ix,acc,seconds=0,count=0,last=0;
  globalThis.energyNames=names=>{
   ix=Object.fromEntries(names.map((n,i)=>[n,i]));
   for(const n of ['energy.dc',...Array.from({length:3},(_,i)=>'energy.l'+(i+1)),...Array.from({length:6},(_,i)=>'Q'+(i+1)+'.i'),...Array.from({length:6},(_,i)=>'Q'+(i+1)+'.v')])if(!(n in ix))throw Error('Missing '+n);
  };
  acc={dc:0,bridge:0,devices:0,conduction_estimate:0,switching_estimate:0};
  // Exact integral of the product of two linearly interpolated endpoint signals.
  globalThis.energyLoss=(t,conduction,total)=>{if(t>=0.6-1e-12){acc.conduction_estimate+=conduction;acc.switching_estimate+=total-conduction;}};
  const prod=(a,b,c,d,h)=>h*(2*a*c+a*d+b*c+2*b*d)/6;
  globalThis.energySegment=(h,a,b,t)=>{
   if(t < 0.6-1e-12)return;
   const at=n=>[a[ix[n]],b[ix[n]]];
   const mul=(n,m)=>prod(...at(n),...at(m),h);
   acc.dc+=-600*h*(a[ix['energy.dc']]+b[ix['energy.dc']])/2;
   for(let k=1;k<=6;k++)acc.devices+=mul('Q'+k+'.v','Q'+k+'.i');
   // Lower device collector-emitter voltage equals phase pole voltage.
   for(let k=1;k<=3;k++)acc.bridge+=mul('Q'+(2*k)+'.v','energy.l'+k);
   seconds+=h;count++;last=t+h;
  };
  const m=structuredClone(model);
  for(const q of m.diagram.components.filter(c=>c.type==="igbt")) q.params.Roff="1e9";
  Object.assign(m.simulation,{tStop:0.62,dt:us*1e-6,decimation:100/us,mechDecimation:10/us,thermalDecimation:1000/us,physicalCoupling:'predictive',switchingEvents:true,diodeLocalization:mode,autoEventQuant:false,eventQuant:1/256,analysisPeriod:0});
  const out=await runModel(m,{}, {loader});
  if(Math.abs(seconds-0.02)>1e-9)throw Error('Segment coverage '+seconds);
  const residual=acc.dc-acc.bridge-acc.devices;
  const row={dt_us:us,mode,seconds,segments:count,diodeSplits:out.stats.diodeSplits,dc_J:acc.dc,ac_pole_J:acc.bridge,device_terminal_J:acc.devices,conduction_estimate_J:acc.conduction_estimate,switching_estimate_J:acc.switching_estimate,residual_J:residual,relative_residual:residual/Math.max(Math.abs(acc.dc),1e-12)};
  results.push(row);console.log(JSON.stringify(row));
 }
 writeFileSync('scripts/validation/fastsim-diode-merged/energy-results.json',JSON.stringify({node:process.version,results},null,2)+'\n');
}finally{rmSync(ep,{force:true});rmSync(rp,{force:true});delete globalThis.energyNames;delete globalThis.energySegment;delete globalThis.energyLoss;}
