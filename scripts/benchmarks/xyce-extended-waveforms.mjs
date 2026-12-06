// Original MIT fixtures: exercise the real editor converters and probe insertion.
import {createRegistry,createDocument} from '../../assets/js/editor/document.js';
import {createCommandStack} from '../../assets/js/editor/commands.js';
import {analogDomain,buildNetlist,netlistLines,periodicToPulse,stepsToPoints} from '../../assets/js/editor/domains/analog.js';
import {applyNetlistText} from '../../assets/js/editor/domains/analog-sync.js';
import {meterValues,tranSignals,acSignals} from '../../assets/js/circuits/meter-signals.js';
import {runCircuitAnalysis} from '../../assets/js/circuits/analysis-core.js';
import {parseXyceCSV,commonRows as linearCommonRows,TRANSIENT_OPTIONS} from './xyce-linear.mjs';

const DT=1e-5,STOP=2e-3,PER=1e-3,DELAY=2e-4;
const options=kind=>kind==='tran'?TRANSIENT_OPTIONS:kind==='ac'?{solver:'sparse'}:{};
const withCard=(text,card)=>text.replace(/\.end\s*$/i,`${card}\n.end\n`);
const stripEnd=text=>text.replace(/\.end\s*$/i,'');
const scalar=(r,p,k,kind)=>{
  const [,type,name]=/^([VI])\(([^)]+)\)$/.exec(p);
  const f=type==='V'?(kind==='ac'?r.phasors[name]:r.nodeVoltages[name]):r.branchCurrents[name];
  if(f===undefined||f===null){if(type==='V'&&name==='0')return kind==='ac'?[0,0]:[0];throw Error(`Missing measured channel ${p}`);}
  if(kind==='ac')return [f.re[k],f.im[k]];
  return [typeof f==='number'?f:f[k]];
};
function rowsFrom(r,kind,raw){
  if(r.converged===false)throw Error(`EEVL did not converge: ${r.reason}`);
  const grid=kind==='op'?[0]:kind==='ac'?r.frequencies:r.time;
  return {rows:Array.from(grid,(x,k)=>({x,values:raw.flatMap(p=>scalar(r,p,k,kind))})),
    converged:true,residual:kind==='op'?r.maxKclResidual:kind==='ac'?Math.max(...r.residual.map((v,i)=>v/(r.residualScale[i]||1))):null,stats:r.stats??null};
}
function makeFixture({id,kind,netlist,card,raw,reference,units,absoluteTolerance,relativeTolerance=1e-8,metadata={},mapValues=v=>v,readEEVL}){
  const tran=kind==='tran',c={kind,dt:DT,stop:STOP};
  const outputCard=kind==='op'?'.dc V1 5 5 1':tran?`.tran ${DT/1000} ${STOP} 0 ${DT/10}`:card;
  const outputTimes=Array.from({length:201},(_,i)=>(i*DT).toPrecision(14)).join(',');
  const xyceOptions=tran?`.options timeint method=trap reltol=1e-9 abstol=1e-14\n.options nonlin-tran reltol=1e-9 abstol=1e-14\n.options output outputtimepoints=${outputTimes}\n`:'';
  const xyceNetlist=stripEnd(netlist)+`${outputCard}\n${xyceOptions}.print ${kind==='op'?'dc':kind} format=csv precision=16 ${raw.join(' ')}\n.end\n`;
  const eevlNetlist=withCard(netlist,tran?`.tran ${DT} ${STOP} 0 ${DT/10}`:card);
  const commonRows=out=>linearCommonRows(out,c);
  const fixture={id,kind,eevlNetlist,xyceNetlist,
    metadata:{reference:'Independent piecewise source equations or R/RC/RL circuit equations',units,
      tolerances:{absolute:absoluteTolerance,relative:relativeTolerance},
      contracts:tran?'No UIC; initial DC state; uniform output interval 10 us, stop 2 ms, common max step 1 us; Xyce OUTPUTTIMEPOINTS forces exact output landings':kind==='ac'?'51 frequencies, 1 Hz to 100 kHz, 10 points/decade':'Single operating point via Xyce one-point source sweep',...metadata},
    runEEVL:()=>{
      const r=runCircuitAnalysis({kind,netlist:eevlNetlist,options:options(kind)}).result;
      const out=readEEVL?readEEVL(r):rowsFrom(r,kind,raw);
      return {...out,rows:out.rows.map(row=>({...row,values:mapValues(row.values)}))};
    },
    parseXyceCSV:text=>{const out=parseXyceCSV(text,{kind,probes:raw});return {...out,rows:out.rows.map(row=>({...row,values:mapValues(row.values)}))};},commonRows,
    validate:output=>{
      const common=commonRows(output),count=kind==='op'?1:kind==='ac'?51:201;
      if(common.length!==count)throw Error('Incomplete waveform/probe output grid');
      if(kind==='ac'&&common.some((r,i)=>Math.abs(r.x-10**(i/10))>1e-9*10**(i/10)))throw Error('Incorrect waveform/probe AC grid');
      let maxAbsolute=0,maxNormalized=0;const channelMaximum=new Array(units.length).fill(0);
      for(const row of output.rows){
        const expected=reference(row.x);
        if(!Number.isFinite(row.x)||row.values.length!==expected.length||!row.values.every(Number.isFinite))throw Error('Invalid waveform/probe data');
        row.values.forEach((v,j)=>{const error=Math.abs(v-expected[j]);channelMaximum[j]=Math.max(channelMaximum[j],error);maxAbsolute=Math.max(maxAbsolute,error);
          maxNormalized=Math.max(maxNormalized,error/(absoluteTolerance[j]+relativeTolerance*Math.abs(expected[j])));});
      }
      const residualOK=output.residual==null||Number.isFinite(output.residual)&&output.residual<=1e-10;
      return {valid:maxNormalized<=1&&residualOK,metrics:{maxAbsolute,maxNormalized,channelMaximum,comparedPoints:common.length,internalOutputPoints:output.rows.length,residual:output.residual,stats:output.stats},reason:'Analytic waveform/probe tolerance or residual exceeded'};
    }
  };
  return Object.freeze(fixture);
}

// Explicit source equations, independent of periodicToPulse and evalWaveform.
function periodicReference(mode,t){
  if(t<=DELAY)return -1;
  const u=((t-DELAY)%PER+PER)%PER;
  if(mode==='triangle')return u<PER/2?-1+8*u/PER:3-8*(u-PER/2)/PER;
  if(mode==='sawtooth')return u<0.999*PER?-1+4*u/(0.999*PER):3-4*(u-0.999*PER)/(0.001*PER);
  const edge=0.001*PER;
  if(u<edge)return -1+4*u/edge;
  if(u<0.25*PER)return 3;
  if(u<0.25*PER+edge)return 3-4*(u-0.25*PER)/edge;
  return -1;
}
function stairsReference(t){
  if(t<=0.0004)return 0.2;if(t<0.00042)return 0.2+0.8*(t-0.0004)/0.00002;
  if(t<=0.0009)return 1;if(t<0.00092)return 1+2*(t-0.0009)/0.00002;
  if(t<=0.0015)return 3;if(t<0.00152)return 3-3.5*(t-0.0015)/0.00002;
  return -0.5;
}
const waveCases=[];
for(const mode of ['square','triangle','sawtooth']){
  const current=mode==='triangle',params={mode,vo:current?0.001:1,va:current?0.002:2,freq:1000,td:DELAY,duty:0.25};
  // Exercise both the public conversion and the same emitted card consumed by the editor.
  const pulse=periodicToPulse(mode,params);
  const source=netlistLines(current?'isource':'vsource',current?'I1':'V1',current?['0','a']:['a','0'],params)[0];
  waveCases.push(makeFixture({id:`wave-${mode}`,kind:'tran',netlist:`Original EEVL ${mode}\n${source}\nR1 a 0 1000\n.end\n`,
    raw:current?['V(a)']:['V(a)','I(V1)'],reference:t=>{const w=periodicReference(mode,t);return current?[w]:[w,-w/1000];},
    units:current?['V']:['V','A'],absoluteTolerance:current?[1e-8]:[1e-8,1e-11],metadata:{sourceKind:current?'current':'voltage',editorPulse:pulse,delay:DELAY,frequency:1000,duty:mode==='square'?0.25:null}}));
}
const steps=[[0.0004,1],[0.0009,3],[0.0015,-0.5]],points=stepsToPoints(0.2,steps,0.00002);
waveCases.push(makeFixture({id:'wave-stairs',kind:'tran',netlist:`Original EEVL staircase\n${netlistLines('vsource','V1',['a','0'],{mode:'steps',v0:0.2,steps,trans:0.00002})[0]}\nR1 a 0 1000\n.end\n`,raw:['V(a)','I(V1)'],
  reference:t=>{const v=stairsReference(t);return [v,-v/1000];},units:['V','A'],absoluteTolerance:[1e-8,1e-11],metadata:{sourceKind:'voltage',editorPoints:points}}));

const registry=createRegistry([analogDomain]),probeDetails=new Map();
function probeFixture({id,kind,baseline,components,card,reference,units,absoluteTolerance}){
  const doc=createDocument({domain:'analog',registry}),cs=createCommandStack(doc);
  const parsed=applyNetlistText(cs,baseline,{keepNodeNames:true});
  if(!parsed.ok)throw Error('Probe fixture failed to import');
  for(const name of components)for(const param of ['measureV','measureI'])cs.setParam(name,param,true);
  const plain=buildNetlist(doc,{analysis:kind}).text,built=buildNetlist(doc,{probes:true,analysis:kind});
  if(built.diagnostics.some(d=>d.severity==='error'))throw Error('Probe fixture failed to export');
  const probes=built.probes,raw=[];
  for(const p of probes)for(const signal of p.kind==='amp'?[`I(${p.source})`]:[p.plus,p.minus].filter(n=>n!=='0').map(n=>`V(${n})`))if(!raw.includes(signal))raw.push(signal);
  const index=signal=>raw.indexOf(signal),complex=kind==='ac';
  const mapValues=values=>probes.flatMap(p=>{
    if(p.kind==='amp'){const j=index(`I(${p.source})`);return complex?[values[2*j],values[2*j+1]]:[values[j]];}
    const get=(node,part=0)=>node==='0'?0:values[(complex?2:1)*index(`V(${node})`)+part];
    return complex?[get(p.plus)-get(p.minus),get(p.plus,1)-get(p.minus,1)]:[get(p.plus)-get(p.minus)];
  });
  const fixture=makeFixture({id,kind,netlist:built.text,card,raw,reference,units,absoluteTolerance,relativeTolerance:kind==='tran'?2e-5:1e-8,mapValues,
    metadata:{probeIds:probes.map(p=>p.id),probeContracts:'Actual buildNetlist(probes:true); differential voltage is reconstructed from raw node phasors; inserted zero-volt source current enters first component terminal'},
    readEEVL:r=>{
      // meter-signals is exercised in the companion deterministic tests. Raw solver
      // values remain canonical here, allowing identical Xyce reconstruction.
      return rowsFrom(r,kind,raw);
    }});
  probeDetails.set(id,{probes,baselineNetlist:withCard(plain,kind==='tran'?`.tran ${DT} ${STOP} 0 ${DT/10}`:card),mapValues,raw});
  return fixture;
}
const probeCases=[
  probeFixture({id:'probe-op-resistor-reversed',kind:'op',baseline:'Original EEVL reversed resistor\nV1 a 0 DC 5\nR1 b a 1000\nR2 b 0 1000\n.end\n',components:['R1'],card:'.op',reference:()=>[-2.5,-0.0025],units:['V','A'],absoluteTolerance:[1e-10,1e-12]}),
  probeFixture({id:'probe-ac-rc',kind:'ac',baseline:'Original EEVL probed RC\nV1 a 0 DC 0 AC 1\nR1 a b 1000\nC1 b 0 1e-6\n.end\n',components:['R1','C1'],card:'.ac dec 10 1 100000',
    reference:f=>{const a=2*Math.PI*f*1e-3,d=1+a*a,vr=[a*a/d,a/d],vc=[1/d,-a/d];return [...vr,...vr.map(v=>v/1000),...vc,...vr.map(v=>v/1000)];},
    units:['V','V','A','A','V','V','A','A'],absoluteTolerance:[1e-10,1e-10,1e-12,1e-12,1e-10,1e-10,1e-12,1e-12]}),
  probeFixture({id:'probe-tran-rl',kind:'tran',baseline:'Original EEVL probed RL\nV1 a 0 PWL(0 0 0.0001 1 0.002 1)\nR1 a b 10\nL1 b 0 0.001\n.end\n',components:['R1','L1'],
    reference:t=>{const tau=1e-4,ramp=1e-4,v=t<ramp?t/ramp:1;
      const i=t<=ramp?0.1*(t/ramp-tau/ramp*(1-Math.exp(-t/tau))):0.1*(1-tau/ramp*(1-Math.exp(-ramp/tau))*Math.exp(-(t-ramp)/tau));
      return [10*i,i,v-10*i,i];},units:['V','A','V','A'],absoluteTolerance:[2e-6,2e-8,2e-6,2e-8]})
];
export const EXTENDED_WAVEFORM_CASES=Object.freeze([...waveCases,...probeCases]);
export function waveformFixture(id){return EXTENDED_WAVEFORM_CASES.find(c=>c.id===id);}
export function probeFixtureDetails(id){return probeDetails.get(id);}
export function runProbeResults(fixture){
  const details=probeDetails.get(fixture.id);if(!details)throw Error('Not a probe fixture');
  const result=runCircuitAnalysis({kind:fixture.kind,netlist:fixture.eevlNetlist,options:options(fixture.kind)}).result;
  const baseline=runCircuitAnalysis({kind:fixture.kind,netlist:details.baselineNetlist,options:options(fixture.kind)}).result;
  return {result,baseline,probes:details.probes,meters:fixture.kind==='op'?meterValues(result,details.probes):fixture.kind==='ac'?
    {volt:acSignals(result,details.probes,'volt'),amp:acSignals(result,details.probes,'amp')}:
    {volt:tranSignals(result,details.probes,'volt'),amp:tranSignals(result,details.probes,'amp')}};
}
