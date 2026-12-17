import {runModel} from '../../../assets/js/fastsim/runner.js';
const C=(id,type,ports,params={})=>({id,type,ports,params});
const components=[
 C('I1','idc',{p:'0',n:'n1'},{I:20}), C('G','constant',{y:'g'},{value:1}),
 C('Q','mosfet',{d:'n1',s:'0',g:'g',j:'tj'},{Ron:0.05,Roff:1e7,Vf:0.8,rf:0.005,Eon:0,Eoff:0,Err:0,Vref:1,Iref:1,Rth_jc:1,Cth_j:0.02,Tj0:25,alphaR:0.01,Tref:25}),
 C('Amb','ambient',{p:'tj'},{T:25}), C('VM','voltmeter',{p:'n1',n:'0',v:'v'}), C('G0','ground',{p:'0'})];
async function run(mode,dec,events){return runModel({format:'eevl-fastsim-model',version:1,name:'thermal',netlist:{components},simulation:{dt:1e-4,tStop:.04,decimation:1,thermalDecimation:dec,physicalCoupling:mode,switchingEvents:events}},{},{loader:s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'))});}
for(const events of [false,true]){
 const ref=await run('predictive',1,events),held=await run('explicit',20,events),pred=await run('predictive',20,events);
 function metric(x,name,stride){let max=0,sum=0,n=0;for(let i=0;i<x.t.length;i+=stride){const e=x.signals[name][i]-ref.signals[name][i];max=Math.max(max,Math.abs(e));sum+=e*e;n++;}return {max,rms:Math.sqrt(sum/n),n};}
 console.log(JSON.stringify({events,ref_interval_us:100,comparison_interval_us:2000,held_voltage:metric(held,'VM',1),pred_voltage:metric(pred,'VM',1),held_temperature_ticks:metric(held,'Q.Tj',20),pred_temperature_ticks:metric(pred,'Q.Tj',20)}));
}
