import {compileModel,flattenModel} from '../../../assets/js/fastsim/model.js';
import {simulate} from '../../../assets/js/fastsim/engine.js';
import {writeFileSync} from 'node:fs';
const C=(id,type,ports,params={})=>({id,type,ports,params});
const model={format:'eevl-fastsim-model',version:1,name:'decay',netlist:{components:[C('G','gain',{u:'x',y:'u'},{K:-100}),C('I','integrator',{u:'u',y:'x'},{x0:1}),C('P','probe',{u:'x'},{name:'x'})]},simulation:{dt:1e-4,tStop:1,decimation:1,integration:'rk4'}};
const prep=performance.now();const plan=compileModel(flattenModel(model));const prepMs=performance.now()-prep;
const timings=[];let r;for(let i=0;i<61;i++){let t=performance.now();r=simulate(plan);let e=performance.now();if(i>=20)timings.push(e-t)}
timings.sort((x,y)=>x-y);let max=0,sq=0;for(let i=0;i<r.t.length;i++){let e=r.signals.x[i]-Math.exp(-100*r.t[i]);max=Math.max(max,Math.abs(e));sq+=e*e}console.log(JSON.stringify({prepMs,medianMs:timings[20],maxError:max,rmsError:Math.sqrt(sq/r.t.length),runs:41,warmups:20,count:r.t.length}));
