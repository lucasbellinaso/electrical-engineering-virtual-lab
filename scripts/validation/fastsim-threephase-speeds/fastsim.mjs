import {runModel} from '../../../assets/js/fastsim/runner.js';
import {writeFileSync} from 'node:fs';
const C=(id,type,ports,params={})=>({id,type,ports,params});
const out=process.argv[2],dt=Number(process.argv[3]||2)*1e-6,duration=0.005;if(!out||!(dt>0)||Math.abs(Math.round(duration/dt)*dt-duration)>1e-14)throw Error('output path and step in µs dividing 5 ms required');
const speeds={standstill:0,reverse:-152.36724369910496,high:300};
const caseName=process.env.EEVL_CASE||'standstill';if(!(caseName in speeds))throw Error('unknown EEVL_CASE');
const phases=[{p:'a',m:-.5},{p:'b',m:-.05},{p:'c',m:.5}];
const ports={m:'ma',m2:'mb',m3:'mc',g:'ga',gn:'gna',g2:'gb',g2n:'gnb',g3:'gc',g3n:'gnc'};
const comp=[C('V','vdc',{p:'bus',n:'0'},{V:100}),...phases.map(({p,m})=>C('M'+p,'constant',{y:'m'+p},{value:m})),C('PWM','pwm',ports,{n:3,carrier:'triangle',f:1e4,min:-1,max:1,phase:90,deadTime:1e-6})];
for(const {p} of phases){comp.push(C('H'+p,'igbt',{c:'bus',e:'leg'+p,g:'g'+p},{Ron:.01,Roff:1e9,Vf:.7,thermal:'none'}),C('L'+p,'igbt',{c:'leg'+p,e:'0',g:'gn'+p},{Ron:.01,Roff:1e9,Vf:.7,thermal:'none'}),C('A'+p,'ammeter',{p:'leg'+p,n:'motor'+p},{output:true}),C('Vm'+p,'voltmeter',{p:'leg'+p,n:'0',v:'v'+p},{output:true}));}
comp.push(C('M','induction_motor',{a:'motora',b:'motorb',c:'motorc',shaft:'shaft'},{Rs:1.405,Rr:1.395,Ls:.005839,Lr:.005839,Lm:.1722,p:2,J:.0131,B:.003,w0:speeds[caseName]}));
const model={format:'eevl-fastsim-model',version:1,name:'motor-inverter-validation',netlist:{components:comp},simulation:{dt,tStop:duration,decimation:1,mechDecimation:1,thermalDecimation:1,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/256,analysisPeriod:.0001}};
const loader=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
let r=await runModel(model,{}, {loader});let cols=['Aa','Ab','Ac','Vma','Vmb','Vmc','M.Te','M.w'];
if(!r.stats.switchingEvents||r.stats.eventDivisions!==256||r.stats.events<1)throw Error('unexpected event statistics '+JSON.stringify(r.stats));
console.log(JSON.stringify({stats:r.stats,last:cols.map(k=>[k,r.signals[k]?.at(-1)])}));
let rows=['time,ia,ib,ic,va,vb,vc,torque,wm'];for(let i=0;i<r.t.length;i++)rows.push([r.t[i],...cols.map(k=>r.signals[k][i])].join(','));writeFileSync(out+'-samples.csv',rows.join('\n'));
let gates={};for(const {p} of phases)for(const s of ['H','L']){let k='analysis_'+s+p+'_switch';gates[s+p]={time:Array.from(r.times[k]),state:Array.from(r.signals[k])};}writeFileSync(out+'-gates.json',JSON.stringify(gates));

