import {performance} from 'node:perf_hooks';
import {writeFileSync} from 'node:fs';
import {createNetwork} from '../../../assets/js/fastsim/network.js';
import {fixture} from './cases.mjs';
import {loadVariant} from './variant.mjs';
const refined=(await loadVariant()).createNetwork;
const v2=(await (await import('./optimized.mjs')).loadVariant()).createNetwork;
const setups={};
for(const kind of ['linear','inactive','switching','variable']) for(const [variant,create] of [['current',createNetwork],['bracket',refined],['optimized',v2]]) {
  const spec=fixture('on');
  if(kind==='linear') spec.elements=spec.elements.filter(e=>e.kind!=='D');
  const net=create(spec),st=net.stepper(1e-6,{locateDiodes:true,tauQuant:1/256}),x=net.x0(),u=[-10];
  let steps=0;
  setups[kind+variant]=()=>{
    const t=performance.now();
    for(let i=0;i<10000;i++) {u[0]=kind==='variable'?(Math.floor(steps/10)%2?10+Math.sin(steps*.097):-10):kind==='switching'?(Math.floor(steps++/10)%2?10:-10):-10;if(kind==='variable') steps++;st.step(x,u,[]);}
    return {ms:performance.now()-t,stats:st.stats(),x:Array.from(x)};
  };
}
// Same persistent stepper/cache, 30k warmup steps, interleaved paired samples.
for(let i=0;i<3;i++) for(const f of Object.values(setups)) f();
const results={};
for(let i=0;i<11;i++) for(const kind of ['linear','inactive','switching','variable'])
for(const v of (i%2?['optimized','bracket','current']:['current','bracket','optimized'])) {
  const key=kind+v;(results[key]??=[]).push(setups[key]());
}
for(const [key,runs] of Object.entries(results)) {
  const times=runs.map(r=>r.ms).sort((a,b)=>a-b);
  console.log(key,{median:times[5],p95:times[10]});
}
writeFileSync(process.argv[2]??'/tmp/diode-performance.json',JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,warmupSteps:30000,stepsPerSample:10000,results},null,2));
