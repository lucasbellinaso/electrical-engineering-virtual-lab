import {compileModel,flattenModel} from '../../../assets/js/fastsim/model.js';
import {simulate} from '../../../assets/js/fastsim/engine.js';
import {writeFileSync} from 'node:fs';
const C=(id,type,ports,params={})=>({id,type,ports,params});
for(const method of ['tustin','euler','predictive','heun','rk4','rosenbrock']){
 const model={format:'eevl-fastsim-model',version:1,name:'integrator',netlist:{components:[C('S','sine',{y:'u'},{amp:1,f:50,phase:90,offset:0,startTime:0,beforeStart:'initial'}),C('I','integrator',{u:'u',y:'x'},{x0:0}),C('P','probe',{u:'x'},{name:'x'})]},simulation:{dt:1e-4,tStop:1,decimation:1,integration:method}};
 const plan=compileModel(flattenModel(model));
 for(let i=0;i<3;i++)simulate(plan);
 const durations=[];let result;for(let i=0;i<11;i++){let t=performance.now();result=simulate(plan);durations.push(performance.now()-t)}
 durations.sort((a,b)=>a-b);const s=result.signals.x;writeFileSync((process.argv[2] || '/tmp/eevl-methods')+'/'+method+'.csv','time,x\n'+Array.from(result.t,(t,i)=>`${t},${s[i]}`).join('\n'));
 console.log(JSON.stringify({method,medianMs:durations[5],min:durations[0],max:durations.at(-1),samples:result.t.length,warnings:plan.warnings,used:plan.blocks.map(x=>[x.id,x.p?.method])}));
}
