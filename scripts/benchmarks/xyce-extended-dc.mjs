// Original MIT fixtures. External simulator conventions are adapted explicitly;
// no Xyce model or regression-suite implementation is copied.
import {runCircuitAnalysis} from '../../assets/js/circuits/analysis-core.js';
import {parseXyceCSV} from './xyce-linear.mjs';

export const EQUIVALENT_XYCE_TEMPERATURE_C = 0.025852*1.6021918e-19/1.3806226e-23-273.15;
export const DC_VALIDATION_OPTIONS = Object.freeze({gmin:0,reltol:1e-10,vntol:1e-12,abstol:1e-15,maxIter:1000});
const thermalContract = Object.freeze({eevlFixedVt:0.025852,xyceElectronCharge:1.6021918e-19,xyceBoltzmann:1.3806226e-23,
  xyceTempC:EQUIVALENT_XYCE_TEMPERATURE_C,xyceTnomC:EQUIVALENT_XYCE_TEMPERATURE_C,
  source:'https://raw.githubusercontent.com/Xyce/Xyce/master/src/DeviceModelPKG/Core/N_DEV_Const.h',
  meaning:'TEMP=TNOM chosen algebraically to match EEVL fixed Vt, not calibrated from outputs; no temperature sweep equivalence claimed'});

/** Independent monotone circuit root, without the runtime diode evaluator/Newton solver. */
export function zenerReference(input,{bv,ibv,Is=1e-14,n=1,R=1000}={}) {
  const vt=n*0.025852;
  const residual=v=>(input-v)/R+Is*Math.expm1(-v/vt)-ibv*Math.exp((v-bv)/vt);
  let lo=Math.min(input,0)-1,hi=Math.max(input,0)+1;
  for(let k=0;k<160;k++){
    const mid=(lo+hi)/2;
    if(residual(mid)>0)lo=mid;else hi=mid;
  }
  const voltage=(lo+hi)/2;
  return {voltage,current:-(input-voltage)/R,
    conductance:Is/vt*Math.exp(-voltage/vt)+ibv/vt*Math.exp((voltage-bv)/vt)};
}
const grid=(start,stop,step)=>Array.from({length:Math.round((stop-start)/step)+1},(_,i)=>start+i*step);
const probe=(r,p,k)=>{
  const [,kind,name]=/^([VI])\(([^)]+)\)$/.exec(p);
  return (kind==='V'?r.nodeVoltages[name]:r.branchCurrents[name])[k];
};
function makeSweep({id,body,source,start,stop,step,axis,probes,reference,zener=false,params=null}) {
  const points=grid(start,stop,step),card=`.dc ${source} ${start} ${stop} ${step}`;
  const eevlNetlist=`${id}\n${body}\n${card}\n.end\n`;
  const xb=zener?body.replace(/\)$/,` TNOM=${EQUIVALENT_XYCE_TEMPERATURE_C})`):body;
  const xyceNetlist=`${id}\n${xb}\n${card}\n.options device gmin=0 temp=${EQUIVALENT_XYCE_TEMPERATURE_C}\n.options nonlin reltol=1e-10 abstol=1e-15\n.print dc format=csv precision=16 ${axis} ${probes.join(' ')}\n.end\n`;
  const absolute=probes.map(p=>p.startsWith('V')?(zener?1e-8:1e-10):(zener?1e-11:1e-12));
  const metadata={category:zener?'zener':'dc-sweep',units:probes.map(p=>p.startsWith('V')?'V':'A'),axisUnit:source.startsWith('V')?'V':'A',
    tolerances:{absolute,relative:1e-8,gridRelative:1e-12},reference:zener?'Independent bisection of series-R + smooth Shockley/reverse-exponential circuit equation':'Ohm law and KCL',
    source,probes,points,parameters:params,thermalContract:zener?thermalContract:null,
    modelLimits:zener?'Finite series resistance and junction drops below exponent continuation; breakdown knee/current branch compared. Xyce piecewise reverse-leakage interpolation differs from EEVL smooth additive model; not general diode-model equivalence.':null};
  function runEEVL(){
    const r=runCircuitAnalysis({kind:'dc',netlist:eevlNetlist,options:{options:DC_VALIDATION_OPTIONS}}).result;
    return {rows:Array.from(r.sweep,(x,k)=>({x,values:probes.map(p=>probe(r,p,k))})),residual:null,stats:{failed:r.failed},converged:r.converged};
  }
  function parse(text){
    const lines=text.trim().split(/\r?\n/),headers=lines.shift().split(',').map(s=>s.toUpperCase());
    const fields=[axis,...probes].map(s=>headers.indexOf(s.toUpperCase()));
    if(fields.some(i=>i<0)||!lines.length)throw new Error('Missing DC CSV columns/data');
    const rows=lines.map(line=>{
      const cells=line.split(',');
      if(cells.length!==headers.length||cells.some(s=>!s.trim()))throw new Error('Malformed DC CSV row');
      const numbers=cells.map(Number);
      if(!numbers.every(Number.isFinite))throw new Error('Nonfinite DC CSV data');
      return {x:numbers[fields[0]],values:fields.slice(1).map(i=>numbers[i])};
    });
    return {rows,residual:null,stats:null,converged:true};
  }
  const validate=output=>validateRows(output,{points,reference,absolute,relative:1e-8});
  return Object.freeze({id,kind:'dc',metadata,eevlNetlist,xyceNetlist,runEEVL,parseXyceCSV:parse,validate});
}
function validateRows(output,{points,reference,absolute,relative}){
  if(!output.converged)return {valid:false,metrics:{maxAbsolute:null,maxNormalized:null,failed:output.stats?.failed??null},reason:'DC operating point did not converge'};
  if(output.rows.length!==points.length)throw new Error('Incomplete DC/AC comparison grid');
  let maxAbsolute=0,maxNormalized=0;
  const perChannelAbsolute=absolute.map(()=>0);
  output.rows.forEach((row,k)=>{
    if(!Number.isFinite(row.x)||Math.abs(row.x-points[k])>1e-12*Math.max(1,Math.abs(points[k])))throw new Error('DC/AC grid mismatch');
    if(row.values.length!==absolute.length||!row.values.every(Number.isFinite))throw new Error('Invalid DC/AC values');
    const expected=reference(row.x);
    row.values.forEach((v,j)=>{
      const error=Math.abs(v-expected[j]);perChannelAbsolute[j]=Math.max(perChannelAbsolute[j],error);
      maxAbsolute=Math.max(maxAbsolute,error);maxNormalized=Math.max(maxNormalized,error/(absolute[j]+relative*Math.abs(expected[j])));
    });
  });
  return {valid:maxNormalized<=1,metrics:{maxAbsolute,maxNormalized,perChannelAbsolute,comparedPoints:points.length,residual:output.residual,stats:output.stats},reason:'Independent analytic/bisection tolerance exceeded'};
}
const linear=[];
for(const direction of ['ascending','descending']){
  const down=direction==='descending';
  linear.push(makeSweep({id:`sweep-voltage-${direction}`,body:'V1 in 0 DC 0\nR1 in out 1000\nR2 out 0 1000',source:'V1',
    start:down?8:-2,stop:down?-2:8,step:down?-.5:.5,axis:'V(in)',probes:['V(out)','I(V1)'],reference:x=>[x/2,-x/2000]}));
  linear.push(makeSweep({id:`sweep-current-${direction}`,body:'I1 0 out DC 0\nR1 out 0 2000',source:'I1',
    start:down?.002:-.001,stop:down?-.001:.002,step:down?-.00025:.00025,axis:'I(I1)',probes:['V(out)'],reference:x=>[2000*x]}));
}
const zeners=[];
for(const params of [{bv:5.1,ibv:.001},{bv:3.3,ibv:.005},{bv:6.8,ibv:.0001}]){
  const {bv,ibv}=params,body=`V1 in 0 DC 0\nR1 in out 1000\nD1 0 out DZ\n.model DZ D(IS=1e-14 N=1 BV=${bv} IBV=${ibv})`;
  const base={body,source:'V1',axis:'V(in)',probes:['V(out)','I(V1)'],zener:true,params,
    reference:x=>{const r=zenerReference(x,params);return [r.voltage,r.current];}};
  zeners.push(makeSweep({id:`zener-curve-bv${bv}-ibv${ibv}`,...base,start:-1,stop:12,step:.25}));
  const kneeInput=bv+1000*ibv;
  zeners.push(makeSweep({id:`zener-knee-bv${bv}-ibv${ibv}`,...base,start:kneeInput,stop:kneeInput,step:1}));
}
const params={bv:5.1,ibv:.001},bias=12,R=1000,op=zenerReference(bias,params),gain=1/(1+R*op.conductance);
const acBody='V1 in 0 DC 12 AC 1\nR1 in out 1000\nD1 0 out DZ\n.model DZ D(IS=1e-14 N=1 BV=5.1 IBV=0.001)';
const acText=`zener-small-signal\n${acBody}\n.ac lin 3 10 10000\n.end\n`;
const ac={id:'zener-small-signal',kind:'ac',
  metadata:{category:'zener',units:['V','V','A','A'],thermalContract,
    tolerances:{absolute:[1e-8,1e-10,1e-11,1e-12],relative:1e-8},reference:'Independent bisection bias and analytic derivative H=1/(1+R*di/dv)',parameters:{...params,bias,R}},
  eevlNetlist:acText,
  xyceNetlist:acText.replace('IBV=0.001)','IBV=0.001 TNOM='+EQUIVALENT_XYCE_TEMPERATURE_C+')').replace('.end',`.options device temp=${EQUIVALENT_XYCE_TEMPERATURE_C} gmin=0\n.options nonlin reltol=1e-10 abstol=1e-15\n.print ac format=csv precision=16 V(out) I(V1)\n.end`),
  runEEVL(){const r=runCircuitAnalysis({kind:'ac',netlist:acText,options:{solver:'sparse',op:DC_VALIDATION_OPTIONS}}).result;
    return {rows:r.frequencies.map((x,k)=>({x,values:[r.phasors.out.re[k],r.phasors.out.im[k],r.branchCurrents.V1.re[k],r.branchCurrents.V1.im[k]]})),
      residual:Math.max(...r.residual.map((v,k)=>v/(r.residualScale[k]||1))),stats:null,converged:true};},
  parseXyceCSV:text=>parseXyceCSV(text,{kind:'ac',probes:['V(out)','I(V1)']}),
  validate:output=>validateRows(output,{points:[10,5005,10000],reference:()=>[gain,0,-(1-gain)/R,0],absolute:[1e-8,1e-10,1e-11,1e-12],relative:1e-8})};
export const EXTENDED_DC_CASES=Object.freeze([...linear,...zeners,Object.freeze(ac)]);
