import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createNetwork } from '../../../assets/js/fastsim/network.js';

const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(s => s.split(',').map(Number));
if (rows.length !== 2000 || rows.some(([t], k) => Math.abs(t - k * 1e-6) > 1e-12)) throw Error('Unexpected Xcos sampling');
const T=1e-4, ton=37e-6, V=48, tau=1e-3;
// Exact continuous RL response, switching at the declared times.
function exact(t) {
  let i=0, start=0;
  for (let k=0; start < t-1e-15; k++) {
    const end=Math.min(t, (Math.floor(k/2)*T)+(k%2 ? T : ton));
    const u=k%2 ? 0 : V;
    i=u+(i-u)*Math.exp(-(end-start)/tau);
    start=end;
  }
  return i;
}
let xErr=0, peak=0;
for (const [t, i] of rows) { const ref=exact(t); xErr=Math.max(xErr,Math.abs(i-ref)); peak=Math.max(peak,Math.abs(ref)); }
console.log(`Xcos vs analytical: max=${xErr.toExponential(6)} A; peak=${peak.toFixed(9)} A`);
if (xErr > 1e-4) throw Error('Xcos fails analytical check');
for (const us of [10,5,2,1]) {
  const dt=us*1e-6, stepsPer=100/us, onSteps=Math.ceil(37/us);
  const net=createNetwork({elements:[
    {id:'V',kind:'V',a:'in',b:'0',input:0},
    {id:'R',kind:'R',a:'in',b:'n',value:1},
    {id:'L',kind:'L',a:'n',b:'0',value:1e-3},
  ]});
  const st=net.stepper(dt), x=net.x0();
  let max=0, squared=0, n=0, final=0;
  for (let k=0; k < 2000/us; k++) {
    const sample=k*us;
    // Every 10 us: same timestamps for every dt.
    if (sample % 10 === 0) {
      const delta=x[0]-rows[sample][1];
      max=Math.max(max,Math.abs(delta)); squared+=delta*delta; n++; final=delta;
    }
    st.step(x,[k%stepsPer<onSteps ? V : 0],[]);
  }
  console.log(`dt=${us} us max=${max.toExponential(6)} A rms=${Math.sqrt(squared/n).toExponential(6)} A last=${final.toExponential(6)} A`);
}

// Full FastSim model: triangular carrier valley at 18.5 us, so m > carrier
// is true on (0, 37 us) every cycle. Phase advances edges by 1 fs to
// avoid equality at sampled boundaries. Complementary switch provides freewheel.
const { runModel } = await import('../../../assets/js/fastsim/runner.js');
const C=(id,type,ports,params={})=>({id,type,ports,params});
const dir=mkdtempSync(join(tmpdir(),'eevl-xcos-')); let seq=0;
const loader=(code)=>{const f=join(dir,`m${seq++}.mjs`);writeFileSync(f,code);return import(pathToFileURL(f).href);};
process.on('exit',()=>rmSync(dir,{recursive:true,force:true}));
for (const us of [10,5,2,1]) for (const div of [0,64,256]) {
  const dt=us*1e-6;
  const components=[
    C('V','vdc',{p:'v',n:'0'},{V:48}),
    C('M','constant',{y:'m'},{value:0.37}),
    C('CR','carrier',{y:'c'},{f:10000,min:0,max:1,phase:293.4000000036}),
    C('PWM','pwm',{m:'m',c:'c',g:'g',gn:'gn'},{deadTime:0}),
    C('SH','switch',{p:'v',n:'sw',g:'g'},{Ron:1e-6,Roff:1e9}),
    C('SL','switch',{p:'sw',n:'0',g:'gn'},{Ron:1e-6,Roff:1e9}),
    C('R','resistor',{p:'sw',n:'n'},{R:1}),
    C('L','inductor',{p:'n',n:'z'},{L:1e-3}),
    C('AM','ammeter',{p:'z',n:'0',i:'i'}),
    C('PI','probe',{u:'i'},{name:'i'}),
    C('PG','probe',{u:'g'},{name:'g'}),
  ];
  const m={format:'eevl-fastsim-model',version:1,name:'pwm-rl',netlist:{components},simulation:{tStop:0.002,dt,decimation:1,switchingEvents:div>0,autoEventQuant:false,eventQuant:div?1/div:1/64}};
  const r=await runModel(m,{}, {loader});
  if (div && (!r.stats.switchingEvents || r.stats.eventDivisions !== div || r.stats.events === 0)) throw Error('Event mode not active');
  // Check sampled PWM levels against the intended pulse, including its boundaries.
  for(let k=0;k<r.t.length;k++) {
    const tick=k*us;
    const expected=tick%100 < 37 ? 1 : 0;
    if(r.signals.g[k] !== expected) throw Error(`PWM gate mismatch at ${tick} us`);
  }
  let max=0,sq=0,n=0,last=0;
  for(let k=0;k<r.t.length;k++) {
    const sample=Math.round(r.t[k]*1e6);
    if(sample>=2000 || sample%10) continue;
    if(Math.abs(r.t[k]-rows[sample][0])>1e-12) throw Error('Timestamp mismatch');
    const d=r.signals.i[k]-rows[sample][1]; max=Math.max(max,Math.abs(d));sq+=d*d;n++;last=d;
  }
  if(n !== 200) throw Error(`Expected 200 common samples, got ${n}`);
  console.log(`PWM dt=${us} us div=${div||'off'} max=${max.toExponential(6)} A rms=${Math.sqrt(sq/n).toExponential(6)} A last=${last.toExponential(6)} A events=${r.stats.events} n=${n} gate0=${r.signals.g[0]}`);
}
