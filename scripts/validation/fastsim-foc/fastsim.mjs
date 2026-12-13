import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os'; import {join} from 'node:path'; import {pathToFileURL} from 'node:url';
import {runModel} from '../../../assets/js/fastsim/runner.js';
const us = Number(process.argv[3] ?? 10);
if (!process.argv[2] || ![1, 2, 5, 10].includes(us)) throw Error('Usage: node fastsim.mjs OUTPUT.csv [1|2|5|10]');
const d=mkdtempSync(join(tmpdir(),'eevl-foc-'));let seq=0;
const loader=(s)=>{const f=join(d,`${seq++}.mjs`);writeFileSync(f,s);return import(pathToFileURL(f).href)};
try {
const m=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json'));
m.scripts.post='';Object.assign(m.simulation,{tStop:1,dt:1e-6*us,decimation:100/us,mechDecimation:10/us,thermalDecimation:1000/us,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/256});
const r=await runModel(m,{}, {loader});
if(!r.stats.switchingEvents||r.stats.eventDivisions!==256)throw Error('event mode inactive');
writeFileSync(process.argv[2],Array.from(r.t,(t,k)=>[t,r.signals.SPS1[k],r.signals.AM1[k],r.signals.AM2[k],r.signals.AM3[k]].join(',')).join('\n'));
console.log(JSON.stringify(r.stats));
} finally {rmSync(d,{recursive:true,force:true});}
