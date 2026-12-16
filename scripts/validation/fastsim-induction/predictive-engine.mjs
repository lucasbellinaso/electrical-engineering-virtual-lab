import {compileModel,flattenModel} from '../../../assets/js/fastsim/model.js';
import {simulate} from '../../../assets/js/fastsim/engine.js';
import {createNetwork} from '../../../assets/js/fastsim/network.js';
const dt=Number(process.argv[2]||10)*1e-6,mode=process.argv[3]||'predictive';
const C=(id,type,ports,params={})=>({id,type,ports,params});
const model={format:'eevl-fastsim-model',version:1,name:'motor',netlist:{components:[
 C('V','vsine3',{a:'a',b:'b',c:'c',n:'0'},{Vll:380,f:50,phase:90,startTime:0,beforeStart:'initial'}),
 ...['a','b','c'].map((x,i)=>C('A'+i,'ammeter',{p:x,n:'m'+x},{output:true})),
 C('M','induction_motor',{a:'ma',b:'mb',c:'mc',shaft:'shaft'},{Rs:1.405,Rr:1.395,Ls:.005839,Lr:.005839,Lm:.1722,p:2,J:.0131,B:0})
]},simulation:{dt,tStop:.065,decimation:1,mechDecimation:1,thermalDecimation:1,physicalCoupling:mode,switchingEvents:false}};
const plan=compileModel(flattenModel(model));

const net=createNetwork({domain:'mechanical',elements:[{id:'omega',kind:'V',a:'shaft',b:'0',input:0}],probes:[{id:'M.w',type:'v',a:'shaft',b:'0'}]});
plan.mech={net,inputs:[{kind:'dc',value:2*Math.PI*50*.97/2}],sensors:[],motors:[{wOut:net.outputIndex('M.w')}]};
for (let i=0;i<3;i++) simulate(plan);
const samples=[]; let r;
for (let i=0;i<11;i++) { const start=performance.now(); r=simulate(plan); samples.push(performance.now()-start); }
samples.sort((a,b)=>a-b); console.error(JSON.stringify({mode,dt,medianMs:samples[5],minMs:samples[0],maxMs:samples[10],runs:11,warmups:3})); console.error(JSON.stringify({keys:Object.keys(r.signals),stats:r.stats,omega:r.signals["M.w"].at(-1),torque:r.signals["M.Te"].at(-1)}));
const names=['A0','A1','A2'];let rows=['time,ia,ib,ic'];for(let i=0;i<r.t.length;i++)rows.push([r.t[i],...names.map(n=>r.signals[n][i])].join(','));console.log(rows.join('\n'));
