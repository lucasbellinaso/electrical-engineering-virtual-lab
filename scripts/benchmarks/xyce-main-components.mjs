// Additional fixtures for the devices and editor features merged to main.
// Xyce remains an external validation tool; no Xyce implementation is copied.
import {runCircuitAnalysis} from '../../assets/js/circuits/analysis-core.js';
import {parseNetlistText,applyNetlistText} from '../../assets/js/editor/domains/analog-sync.js';
import {buildNetlist,analogDomain} from '../../assets/js/editor/domains/analog.js';
import {createRegistry,createDocument} from '../../assets/js/editor/document.js';
import {createCommandStack} from '../../assets/js/editor/commands.js';
import {EQUIVALENT_XYCE_TEMPERATURE_C} from './xyce-extended-dc.mjs';

const VT=0.025852, T=EQUIVALENT_XYCE_TEMPERATURE_C;
const TRANSFORMER=`transformer-transient\nV1 p 0 SIN(0 1 1k)\nR0 p a 1\nL1 a 0 1\nL2 s 0 4\nK1 L1 L2 0.9999\nR2 s 0 1k\n`;
const DIVIDER=`subckt-divider\nV1 in 0 DC 10\nX1 in out div\nR3 out 0 1k\n.subckt div a b\nR1 a mid 1k\nR2 mid b 1k\n.ends\n`;

function output(r,probes,kind){
  const xs=kind==='tran'?r.time:kind==='ac'?r.frequencies:[0];
  const rows=Array.from(xs,(x,k)=>({x,values:probes.map(p=>{
    const m=/^([VI])\(([^)]+)\)$/.exec(p),field=m[1]==='V'?r.nodeVoltages[m[2]]:r.branchCurrents[m[2]];
    return typeof field==='number'?field:field[k];
  })}));
  return {rows,converged:r.converged!==false,residual:r.maxKclResidual??null,stats:r.stats??null};
}
function parse(text,kind,probes){
  const [head,...lines]=text.trim().split(/\r?\n/),headers=head.split(',').map(s=>s.trim().toUpperCase());
  const axis=kind==='tran'?'TIME':null,fields=[...(axis?[axis]:[]),...probes].map(s=>headers.indexOf(s.toUpperCase()));
  if(!lines.length||fields.includes(-1))throw new Error('Missing Xyce columns/data');
  return {rows:lines.map(line=>{const cells=line.split(',');if(cells.length!==headers.length)throw new Error('Malformed Xyce CSV');const n=cells.map(Number);if(!n.every(Number.isFinite))throw new Error('Nonfinite Xyce output');return {x:axis?n[fields[0]]:0,values:probes.map((_,i)=>n[fields[(axis?1:0)+i]])};}),converged:true,residual:null,stats:null};
}
function interp(rows,x,j){
  let lo=0,hi=rows.length-1;while(lo+1<hi){const m=(lo+hi)>>1;if(rows[m].x<=x)lo=m;else hi=m;}
  if(x<=rows[0].x)return rows[0].values[j];if(x>=rows.at(-1).x)return rows.at(-1).values[j];
  const a=rows[lo],b=rows[hi],q=(x-a.x)/(b.x-a.x);return a.values[j]+q*(b.values[j]-a.values[j]);
}
const grid=Array.from({length:501},(_,i)=>i*1e-5);
function commonGrid(o,probes,dt,stop){return Array.from({length:Math.round(stop/dt)+1},(_,i)=>{const x=i*dt;return {x,values:probes.map((_,j)=>interp(o.rows,x,j))};});}
function commonTransformerRows(o){return commonGrid(o,transformerProbes,1e-5,5e-3);}
function errorCheck(o,c){
  if(!o.converged||!o.rows.length)return {valid:false,reason:'No converged output'};
  if(c.id==='transformer-transient'){
    const rows=commonTransformerRows(o),peak=v=>Math.max(...rows.slice(250).map(r=>Math.abs(r.values[v]))),ratio=peak(1)/peak(0);
    return {valid:Number.isFinite(ratio)&&Math.abs(ratio-2)<0.05,metrics:{points:rows.length,secondaryToPrimaryPeakRatio:ratio,maxNormalizedError:Math.abs(ratio-2)/0.05},reason:'Transformer ratio outside 2 ± 0.05'};
  }
  if(c.id.startsWith('bjt-common-emitter-transient')){
    const rows=c.commonRows(o),ref=bjtReference(),tol=[1e-8,1e-6,1e-9];
    if(rows.length!==501||Math.abs(rows.at(-1).x-5e-3)>1e-12||!rows.every(r=>r.values.length===3&&r.values.every(Number.isFinite)))return {valid:false,reason:'Incomplete or nonfinite BJT transient'};
    const maxNormalizedError=Math.max(...rows[0].values.map((v,j)=>Math.abs(v-ref[j])/tol[j]));
    return {valid:maxNormalizedError<=1,metrics:{points:rows.length,initialOperatingPointMaxNormalizedError:maxNormalizedError},reason:'Initial BJT operating point differs from independent load-line reference'};
  }
  let max=0;
  for(const row of o.rows){const ref=c.reference(row.x);row.values.forEach((v,j)=>max=Math.max(max,Math.abs(v-ref[j])/(c.absolute[j]+c.relative*Math.abs(ref[j]))));}
  return {valid:max<=1,metrics:{comparedPoints:o.rows.length,maxNormalizedError:max},reason:'Analytic reference tolerance exceeded'};
}
function fixedCase({id,kind='op',body,xyceBody=body,probes,reference,absolute,parameters={},category,sweepSource,sweepValue}){
  const eevlNetlist=`${id}\n${body}\n${kind==='op'?'.op':'.dc V1 0 0 1'}\n.end\n`;
  const xyceNetlist=`${id}\n${xyceBody}\n.dc ${sweepSource} ${sweepValue} ${sweepValue} 1\n.options device gmin=0 temp=${T}\n.options nonlin reltol=1e-10 abstol=1e-15\n.print dc format=csv precision=16 ${probes.join(' ')}\n.end\n`;
  const c={id,kind,probes,absolute,relative:1e-8,reference,metadata:{category,probes,parameters,reference:'Independent closed-form circuit equations',tolerances:{absolute,relative:1e-8}},eevlNetlist,xyceNetlist,
    runEEVL(){const r=runCircuitAnalysis({kind:'op',netlist:eevlNetlist,options:{gmin:0,reltol:1e-10,vntol:1e-12,abstol:1e-15,maxIter:1000}}).result;return output(r,probes,'op');},
    parseXyceCSV:text=>parse(text,'op',probes),validate(o){return errorCheck(o,c);}};
  return Object.freeze(c);
}
const swBody=(vc)=>`V1 a 0 5\nV2 c 0 ${vc}\nS1 a b c 0 sw1\nR1 b 0 1k\n.model sw1 SW(VT=2.5 VH=0.1 RON=1 ROFF=1e6)`;
const swXyce=vc=>`V1 a 0 5\nV2 c 0 ${vc}\nS1 a b c 0 swx\nR1 b 0 1k\n.model swx VSWITCH(RON=1 ROFF=1e6 VON=2.6 VOFF=2.4)`;
const switchCase=vc=>fixedCase({id:`switch-${vc===0?'off':'on'}`,body:swBody(vc),xyceBody:swXyce(vc),probes:['V(b)','I(V1)'],category:'controlled-switch',parameters:{ron:1,roff:1e6,controlVoltage:vc},absolute:[1e-8,1e-11],sweepSource:'V2',sweepValue:vc,reference:()=>vc===0?[5*1000/1001000,-5/1001000]:[5*1000/1001,-5/1001]});

function bjtReference(){
  const is=1e-16,bf=50,rb=240e3,rc=2.2e3,vcc=12;
  let lo=0,hi=1.5;for(let i=0;i<160;i++){const b=(lo+hi)/2,ib=is*Math.expm1(b/VT)/bf,drive=(vcc-b)/rb;if(drive>ib)lo=b;else hi=b;}
  const b=(lo+hi)/2,ib=(vcc-b)/rb,ic=bf*ib;return [b,vcc-rc*ic,-(ib+ic)];
}
function makeSubckt(){
  const parsed=parseNetlistText(`${DIVIDER}.end\n`,{keepNodeNames:true});
  if(!parsed.ok)throw new Error('Subcircuit fixture failed to parse: '+JSON.stringify(parsed.diagnostics));
  const registry=createRegistry([analogDomain]),doc=createDocument({domain:'analog',registry}),stack=createCommandStack(doc);
  const applied=applyNetlistText(stack,`${DIVIDER}.end\n`,{keepNodeNames:true});if(!applied.ok)throw new Error('Subcircuit fixture failed to apply');
  const flat=buildNetlist(doc).text.replace(/\.end\s*$/i,'');
  const eevlNetlist=`${flat}\n.op\n.end\n`;
  const xyceNetlist=`${DIVIDER}.dc V1 10 10 1\n.print dc format=csv precision=16 V(out) I(V1)\n.end\n`;
  const probes=['V(out)','I(V1)'];
  return Object.freeze({id:'subckt-divider',kind:'op',probes,absolute:[1e-10,1e-12],relative:1e-9,
    metadata:{category:'subckt-expansion',probes,parameters:{R1:1000,R2:1000,R3:1000,Vin:10},reference:'Independent resistor-divider calculation; EEVL receives editor-flattened cards while Xyce receives hierarchical .SUBCKT'},eevlNetlist,xyceNetlist,
    runEEVL(){const r=runCircuitAnalysis({kind:'op',netlist:eevlNetlist,options:{gmin:0,reltol:1e-10,vntol:1e-12,abstol:1e-15}}).result;return output(r,probes,'op');},parseXyceCSV:text=>parse(text,'op',probes),
  validate(o){const ref=[10/3,-1/300];let n=0;for(const row of o.rows)row.values.forEach((v,j)=>n=Math.max(n,Math.abs(v-ref[j])/(this.absolute[j]+this.relative*Math.abs(ref[j]))));return {valid:o.converged&&n<=1,metrics:{comparedPoints:o.rows.length,maxNormalizedError:n},reason:'Divider reference tolerance exceeded'};}});
}

const transformerProbes=['V(a)','V(s)'];
const transformerEEVL=`${TRANSFORMER}.tran 10u 5m\n.end\n`;
const transformerXyce=`${TRANSFORMER}.tran 10n 5m 0 10u\n.options output initial_interval=10u\n.print tran format=csv precision=16 V(a) V(s)\n.end\n`;
const transformer=Object.freeze({id:'transformer-transient',kind:'tran',probes:transformerProbes,metadata:{category:'coupled-inductors',probes:transformerProbes,parameters:{L1:1,L2:4,k:0.9999,R0:1,R2:1000,frequency:1000,duration:0.005,outputStep:1e-5},reference:'Faraday/inductor turns ratio: peak secondary-to-primary voltage ratio 2 ± 0.05; EEVL is an additional cross-check'},eevlNetlist:transformerEEVL,xyceNetlist:transformerXyce,
  runEEVL(){const r=runCircuitAnalysis({kind:'tran',netlist:transformerEEVL}).result;return output(r,transformerProbes,'tran');},
  parseXyceCSV:text=>parse(text,'tran',transformerProbes),commonRows:commonTransformerRows,validate:o=>errorCheck(o,transformer)});

const bjtTransientProbes=['V(b)','V(c)','I(VCC)'];
const bjtTransientCore=`bjt-common-emitter-transient\nVCC vcc 0 DC 12\nVin drive 0 SIN(0 1m 1k)\nRS drive input 1k\nCIN input b 10u\nRC vcc c 2.2k\nRB vcc b 240k\nQ1 c b 0 QN\n.model QN NPN(IS=1e-16 BF=50 BR=1 CJE=0 CJC=0 TF=0 TR=0)\n`;
const bjtTransientEEVL=`${bjtTransientCore}.tran 10u 5m\n.end\n`;
const bjtTransientXyceCore=bjtTransientCore.replace('.model QN NPN(IS=1e-16 BF=50 BR=1 CJE=0 CJC=0 TF=0 TR=0)',`.model QN NPN(IS=1e-16 BF=50 BR=1 VAF=1e99 VAR=1e99 IKF=0 IKR=0 NF=1 NR=1 NKF=0.5 ISE=0 ISC=0 RB=0 RC=0 RE=0 CJE=0 CJC=0 CJS=0 TF=0 TR=0 TNOM=${T})`);
const bjtTransientXyce=`${bjtTransientXyceCore}.tran 10n 5m 0 10u\n.options nonlin reltol=1e-10 abstol=1e-15\n.options timeint method=trap reltol=1e-5 abstol=1e-12\n.options nonlin-tran reltol=1e-5 abstol=1e-12\n.options output initial_interval=10u\n.options device gmin=0 temp=${T}\n.print tran format=csv precision=16 ${bjtTransientProbes.join(' ')}\n.end\n`;
const bjtTransient=Object.freeze({id:'bjt-common-emitter-transient',kind:'tran',probes:bjtTransientProbes,
  metadata:{category:'bjt-common-emitter-transient',probes:bjtTransientProbes,units:['V','V','A'],parameters:{topology:'fixed-bias common emitter',vcc:12,RB:240e3,RC:2200,RS:1000,CIN:10e-6,inputPeak:1e-3,inputFrequency:1000,IS:1e-16,BF:50,BR:1,capacitances:0,duration:5e-3,outputInterval:1e-5},reference:'Independent bisection of the initial DC load-line; transient cross-check between equivalent Ebers–Moll transport models',modelLimits:'No GP Early/high-injection terms; CJE/CJC/TF/TR set to zero so this validates the externally coupled transient with the same static Ebers–Moll transport model, not intrinsic BJT charge dynamics.',tolerances:{initialOperatingPoint:[1e-8,1e-6,1e-9],similarityIndexPerProbe:'normalized by each channel peak amplitude'}},
  eevlNetlist:bjtTransientEEVL,xyceNetlist:bjtTransientXyce,
  runEEVL(){const r=runCircuitAnalysis({kind:'tran',netlist:bjtTransientEEVL,options:{method:'trap',reltol:1e-5,vntol:1e-9,abstol:1e-12,hmax:1e-5}}).result;return output(r,bjtTransientProbes,'tran');},
  parseXyceCSV:text=>parse(text,'tran',bjtTransientProbes),commonRows:o=>commonGrid(o,bjtTransientProbes,1e-5,5e-3),
  validate:o=>errorCheck(o,bjtTransient)});

const bjtCapacitiveEEVL=bjtTransientEEVL.replace('CJE=0 CJC=0 TF=0 TR=0','CJE=2p CJC=1p TF=0.1n TR=5n');
const bjtCapacitiveXyce=bjtTransientXyce.replace('CJE=0 CJC=0 CJS=0 TF=0 TR=0','CJE=2p CJC=1p CJS=0 TF=0.1n TR=5n').replace('.tran 10n 5m 0 10u','.tran 10u 5m 0 10u');
const bjtCapacitiveTransient=Object.freeze({...bjtTransient,
  id:'bjt-common-emitter-transient-capacitive',
  metadata:{...bjtTransient.metadata,category:'bjt-common-emitter-transient-capacitive',parameters:{...bjtTransient.metadata.parameters,capacitances:{CJE:2e-12,CJC:1e-12},transitTimes:{TF:1e-10,TR:5e-9}},reference:'Independent bisection of the initial DC load-line; transient trajectory compared with Xyce',modelLimits:'Intrinsic junction and diffusion charges are active. EEVL uses Ebers–Moll charge equations; Xyce uses Gummel–Poon charge equations with Early/high-injection effects disabled. This cross-check validates this parameter set and circuit, not general equivalence of charge models.'},
  eevlNetlist:bjtCapacitiveEEVL,xyceNetlist:bjtCapacitiveXyce,
  runEEVL(){const r=runCircuitAnalysis({kind:'tran',netlist:bjtCapacitiveEEVL,options:{method:'trap',reltol:1e-5,vntol:1e-9,abstol:1e-12,hmax:1e-5}}).result;return output(r,bjtTransientProbes,'tran');},
  validate:o=>errorCheck(o,bjtCapacitiveTransient)});

const bjtBody='VCC vcc 0 DC 12\nRC vcc c 2.2k\nRB vcc b 240k\nQ1 c b 0 QN';
const bjt= fixedCase({id:'bjt-common-emitter-bias',body:`${bjtBody}\n.model QN NPN(LEVEL=1 IS=1e-16 BF=50 BR=1 VAF=1e99 VAR=1e99 IKF=0 IKR=0)`,
  xyceBody:`${bjtBody}\n.model QN NPN(LEVEL=1 IS=1e-16 BF=50 BR=1 VAF=1e99 VAR=1e99 IKF=0 IKR=0 NF=1 NR=1 NKF=0.5 ISE=0 ISC=0 RB=0 RC=0 RE=0 CJE=0 CJC=0 CJS=0 TF=0 TR=0 TNOM=${T})`,
  probes:['V(b)','V(c)','I(VCC)'],category:'bjt-fixed-bias-amplifier',parameters:{topology:'fixed-bias common emitter',vcc:12,RB:240e3,RC:2200,IS:1e-16,BF:50,BR:1,level:1},absolute:[1e-9,1e-8,1e-12],sweepSource:'VCC',sweepValue:12,reference:bjtReference});

export const MAIN_COMPONENT_XYCE_CASES=Object.freeze([transformer,switchCase(0),switchCase(5),makeSubckt(),bjt,bjtTransient,bjtCapacitiveTransient]);
