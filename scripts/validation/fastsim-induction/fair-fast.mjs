import {compileModel,flattenModel} from '../../../assets/js/fastsim/model.js';
import {simulate} from '../../../assets/js/fastsim/engine.js';
import {writeFileSync} from 'node:fs';
const C=(id,type,ports,params={})=>({id,type,ports,params});
const t=performance.now();
const model={format:'eevl-fastsim-model',version:1,name:'decay',netlist:{components:[C('G','gain',{u:'x',y:'u'},{K:-100}),C('I','integrator',{u:'u',y:'x'},{x0:1}),C('P','probe',{u:'x'},{name:'x'})]},simulation:{dt:1e-4,tStop:1,decimation:1,integration:'rk4'}};
const plan=compileModel(flattenModel(model)); const a=performance.now(); const r=simulate(plan);const b=performance.now();
let csv='time,x\n';for(let i=0;i<r.t.length;i++)csv+=`${r.t[i]},${r.signals.x[i]}\n`;writeFileSync(process.argv[2],csv);let c=performance.now();
console.log(JSON.stringify({prepareMs:a-t,simulateMs:b-a,serializeMs:c-b,count:r.t.length}));
