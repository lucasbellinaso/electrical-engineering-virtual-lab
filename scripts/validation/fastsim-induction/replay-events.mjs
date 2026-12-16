import {readFileSync,writeFileSync,createWriteStream} from 'node:fs';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runModel} from '../../../assets/js/fastsim/runner.js';
const dir=process.argv[2]; if(!dir) throw Error('usage: node replay.mjs OUTPUT_DIRECTORY [dt in microseconds]');
const h=Number(process.argv[3]||2)*1e-6; const enableEvents=process.argv[4]==='on';
const m=JSON.parse(readFileSync(resolve('experiments/fast-sim/examples/inverter-motor.json'),'utf8'));
m.scripts.post=''; Object.assign(m.simulation,{tStop:0.065,dt:h,decimation:1,physicalCoupling:'predictive',switchingEvents:enableEvents,autoEventQuant:false,eventQuant:1/256,mechDecimation:Math.round(10e-6/h),thermalDecimation:Math.round(1e-3/h)});
const vm=m.diagram.components.find(c=>c.id==='VM1');vm.params.output=true;
m.diagram.components.push({...structuredClone(vm),id:'VM2',position:{x:1880,y:440}});
m.diagram.wires.push({id:'W_replay_1',from:{componentId:'VM2',portId:'p'},to:{junctionId:'J4'},vertices:[{x:1900,y:420},{x:1900,y:680}]},{id:'W_replay_2',from:{componentId:'VM2',portId:'n'},to:{junctionId:'J5'},vertices:[{x:1900,y:520},{x:1900,y:1000}]});
const loader=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const {t,signals,stats}=await runModel(m,{}, {loader});

const names=['VM1','VM2','AM1','AM2','AM3','M1.Te','SPS1'];
for(const n of names) if(!signals[n]||signals[n].length!==t.length)throw Error('missing '+n);
const out=createWriteStream(resolve(dir,'fastsim.csv'));out.write('time,va,vb,ia,ib,ic,torque,wm\n');
for(let i=0;i<t.length;i++) { const row=[t[i],...names.map(n=>signals[n][i])].join(',')+'\n'; if(!out.write(row))await once(out,'drain'); }
out.end();await once(out,'finish'); console.log(JSON.stringify({samples:t.length,dt:h,enableEvents,stats,final:names.map(n=>[n,signals[n].at(-1)])}));

