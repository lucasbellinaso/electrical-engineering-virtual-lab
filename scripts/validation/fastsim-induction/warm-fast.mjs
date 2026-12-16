import {compileModel,flattenModel} from '../../../assets/js/fastsim/model.js';
import {simulate} from '../../../assets/js/fastsim/engine.js';
import {writeFileSync} from 'node:fs';
const C=(id,type,ports,params={})=>({id,type,ports,params});
const model={format:'eevl-fastsim-model',version:1,name:'decay',netlist:{components:[C('G','gain',{u:'x',y:'u'},{K:-100}),C('I','integrator',{u:'u',y:'x'},{x0:1}),C('P','probe',{u:'x'},{name:'x'})]},simulation:{dt:1e-4,tStop:1,decimation:1,integration:'rk4'}};
const prep=performance.now();const plan=compileModel(flattenModel(model));const prepMs=performance.now()-prep;
const timings=[];for(let i=0;i<61;i++) {const start=performance.now();const r=simulate(plan);const simEnd=performance.now();let csv='time,x\n';for(let j=0;j<r.t.length;j++)csv+=`${r.t[j]},${r.signals.x[j]}\n`;writeFileSync(process.argv[2],csv);const end=performance.now();if(i>=20)timings.push({sim:simEnd-start,export:end-simEnd,total:end-start});}
const median=(a)=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];console.log(JSON.stringify({prepMs,simulateMs:median(timings.map(x=>x.sim)),csvMs:median(timings.map(x=>x.export)),totalMs:median(timings.map(x=>x.total)),runs:timings.length,warmups:20}));
