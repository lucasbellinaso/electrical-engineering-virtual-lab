import {compileModel,flattenModel} from '../../../assets/js/fastsim/model.js';
import {simulate} from '../../../assets/js/fastsim/engine.js';
import {writeFileSync} from 'node:fs';
const C=(id,type,ports,params={})=>({id,type,ports,params});
const dt=2e-6;
const phases=[{p:'a',m:-.7},{p:'b',m:-.3},{p:'c',m:.7}];
const ports={m:'ma',m2:'mb',m3:'mc',g:'ga',gn:'gna',g2:'gb',g2n:'gnb',g3:'gc',g3n:'gnc'};
const comp=[C('V','vdc',{p:'bus',n:'0'},{V:100}),...phases.map(({p,m})=>C('M'+p,'constant',{y:'m'+p},{value:m})),C('PWM','pwm',ports,{n:3,carrier:'triangle',f:1e4,min:-1,max:1,phase:90,deadTime:1e-6})];
for(const {p} of phases){comp.push(C('H'+p,'igbt',{c:'bus',e:'leg'+p,g:'g'+p},{Ron:.01,Roff:1e9,Vf:.7,thermal:'none'}),C('L'+p,'igbt',{c:'leg'+p,e:'0',g:'gn'+p},{Ron:.01,Roff:1e9,Vf:.7,thermal:'none'}),C('A'+p,'ammeter',{p:'leg'+p,n:'motor'+p},{output:true}),C('Vm'+p,'voltmeter',{p:'leg'+p,n:'0',v:'v'+p},{output:true}));}
comp.push(C('M','induction_motor',{a:'motora',b:'motorb',c:'motorc',shaft:'shaft'},{Rs:1.405,Rr:1.395,Ls:.005839,Lr:.005839,Lm:.1722,p:2,J:.0131,B:.003,w0:152.36724369910496}));
const model={format:'eevl-fastsim-model',version:1,name:'motor-inverter-validation',netlist:{components:comp},simulation:{dt,tStop:.001,decimation:1,mechDecimation:1,thermalDecimation:1,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/256,analysisPeriod:0}};
const cols=['Aa','Ab','Ac','Vma','Vmb','Vmc','M.Te','M.w'];
const prep=performance.now();const plan=compileModel(flattenModel(model));
// Match the eight exported signals collected by the FMU.
plan.records=plan.records.filter(r=>r.names.some(n=>cols.includes(n)));const prepMs=performance.now()-prep;
const times=[];let r;for(let i=0;i<61;i++){let t=performance.now();r=simulate(plan);let delta=performance.now()-t;if(i>=20)times.push(delta)}times.sort((a,b)=>a-b);
if(r.t.length!==501||r.stats.events!==120)throw Error('unexpected sample count or event count');
console.log(JSON.stringify({prepMs,medianMs:times[20],minMs:times[0],maxMs:times[40],samples:r.t.length,events:r.stats.events}));
let rows=['time,ia,ib,ic,va,vb,vc,torque,wm'];for(let i=0;i<r.t.length;i++)rows.push([r.t[i],...cols.map(k=>r.signals[k][i])].join(','));if(!process.argv[2])throw Error('expected output CSV');writeFileSync(process.argv[2],rows.join('\n'));
