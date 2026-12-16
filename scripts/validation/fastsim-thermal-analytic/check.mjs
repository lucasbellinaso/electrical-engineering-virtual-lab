import {runModel} from '../../../assets/js/fastsim/runner.js';
const C=(id,type,ports,params={})=>({id,type,ports,params});
const h=Number(process.argv[2]??0.1);if(!(h>0)||Math.abs(Math.round(500/h)*h-500)>1e-10)throw Error('step must divide 500 s');
const model={format:'eevl-fastsim-model',version:1,name:'heatsink-analytic',netlist:{components:[
 C('P','constant',{y:'heat'},{value:100}), C('Q','heat_source',{p:'sink',n:'0',u:'heat'},{gain:1}),
 C('HS','heatsink',{p:'sink'},{Rth:.1,Cth:500,Tamb:40}),C('TM','temp_sensor',{p:'sink',T:'temp'},{output:true})]},simulation:{dt:h,tStop:500,decimation:1,thermalDecimation:1,mechDecimation:1,physicalCoupling:'predictive'}};
const loader=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const r=await runModel(model,{}, {loader});
const y=r.signals.TM;if(!y||y.length!==Math.round(500/h)+1)throw Error('missing temperature samples');
let maxError=0,at=0,lossEnergy=0,maxResidual=0;
for(let i=0;i<y.length;i++){
 const t=r.t[i],expected=40+10*(-Math.expm1(-t/50));
 if(!Number.isFinite(y[i])||Math.abs(t-i*h)>1e-9)throw Error(`invalid sample ${i}`);
 const error=Math.abs(y[i]-expected);if(error>maxError){maxError=error;at=t;}
 if(i)lossEnergy+=h*((y[i-1]-40)+(y[i]-40))/(2*.1);
 maxResidual=Math.max(maxResidual,Math.abs(100*t-lossEnergy-500*(y[i]-40)));
}
if(maxError>1e-6||maxResidual>0.1)throw Error(`limits exceeded: temperature=${maxError}, energy=${maxResidual}`);
console.log(JSON.stringify({step_s:h,samples:y.length,maxError_C:maxError,at_s:at,maxEnergyResidual_J:maxResidual,final_C:y.at(-1),input_J:50000,stored_J:500*(y.at(-1)-40),ambient_J:lossEnergy}));
