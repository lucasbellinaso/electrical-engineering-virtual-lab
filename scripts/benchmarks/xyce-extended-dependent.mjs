// Original MIT test circuits. No Xyce source, model or netlist is incorporated.
import {runEEVL,parseXyceCSV,commonRows,eevlNetlist,xyceNetlist} from './xyce-linear.mjs';

const probes=['V(e)','V(g)','V(f)','V(h)','I(Vs)','I(E1)','I(H1)'];
const knots=[[0,0],[0.0005,1],[0.001,-1],[0.002,2]];
// Direct integration of tau*y' + y = u for each affine PWL interval.
// This is a closed-form reference, independent of the MNA and time integrators.
function rampReference(t,tau=0.001){
  let y=0,u=0;
  for(let i=1;i<knots.length;i++){
    const [start,a]=knots[i-1],[end,b]=knots[i];
    const h=Math.max(0,Math.min(t,end)-start),m=(b-a)/(end-start),e=Math.exp(-h/tau);
    if(t<start)break;
    y=y*e+a*(1-e)+m*(h-tau*(1-e));u=a+m*h;
    if(t<=end)return {u,y};
  }
  if(t>knots.at(-1)[0]){const h=t-knots.at(-1)[0],e=Math.exp(-h/tau);y=y*e+u*(1-e);}
  return {u,y};
}
function sourceRows(u,filtered=u,reverse=false){
  const sign=reverse?-1:1;
  return [-2*u,-3*filtered,4*sign*u,-2*sign*u,sign*u/1000,u/250,sign*u/250];
}
function acReference(f){
  const a=2*Math.PI*f*0.001,phi=37*Math.PI/180;
  const ur=1.3*Math.cos(phi),ui=1.3*Math.sin(phi),den=1+a*a;
  const fr=(ur+a*ui)/den,fi=(ui-a*ur)/den;
  const real=sourceRows(ur,fr),imag=sourceRows(ui,fi);
  return real.flatMap((v,i)=>[v,imag[i]]);
}
const definitions=[
  {id:'dependent-op-signed',kind:'op',dc:2,source:'DC 2',reference:()=>sourceRows(2)},
  {id:'dependent-op-reversed-controller',kind:'op',dc:2,source:'DC 2',reverse:true,reference:()=>sourceRows(2,2,true)},
  {id:'dependent-ac-complex',kind:'ac',source:'DC 0 AC 1.3 37',card:'.ac dec 10 1 100000',dynamic:true,reference:acReference},
  {id:'dependent-tran-pwl',kind:'tran',source:'PWL(0 0 0.0005 1 0.001 -1 0.002 2)',dt:1e-5,stop:0.002,dynamic:true,
    reference:t=>{const {u,y}=rampReference(t);return sourceRows(u,y);}}
];

export const EXTENDED_DEPENDENT_CASES=Object.freeze(definitions.map(def=>{
  const body=`V1 in 0 ${def.source}\nVs ${def.reverse?'ctrl in':'in ctrl'} DC 0\nRctrl ctrl 0 1000\nE1 e 0 ctrl 0 -2\nRe e 0 500\nG1 g 0 ctrl 0 0.003\nRg g 0 1000\n${def.dynamic?'Cg g 0 1e-6\n':''}F1 f 0 Vs -4\nRf f 0 1000\nH1 h 0 Vs -2000\nRh h 0 500`;
  const c={...def,body,probes,absoluteTolerance:def.kind==='tran'?2e-6:1e-10,relativeTolerance:def.kind==='tran'?2e-5:1e-9};
  // OUTPUTTIMEPOINTS are integration breakpoints in Xyce (no CSV interpolation).
  // INITIAL_INTERVAL alone can return a slightly displaced first point on PWL.
  const externalNetlist=c.kind==='tran'?xyceNetlist(c).replace(
    `.options output initial_interval=${c.dt}`,
    `.options output outputtimepoints=${Array.from({length:Math.round(c.stop/c.dt)+1},(_,i)=>i*c.dt).join(',')}`):xyceNetlist(c);
  function validate(output){
    const rows=commonRows(output,c),expectedCount=c.kind==='op'?1:c.kind==='ac'?51:Math.round(c.stop/c.dt)+1;
    if(rows.length!==expectedCount)throw new Error('Incomplete dependent-source comparison grid');
    if(c.kind==='ac'&&rows.some((r,i)=>Math.abs(r.x-10**(i/10))>1e-9*10**(i/10)))throw new Error('Incorrect dependent-source AC grid');
    let maxAbsolute=0,maxNormalized=0,maxKcl=0;
    for(const row of output.rows){
      const expected=c.reference(row.x);
      if(!Number.isFinite(row.x)||row.values.length!==expected.length||!row.values.every(Number.isFinite))throw new Error('Invalid dependent-source output');
      for(let j=0;j<expected.length;j++){
        const e=Math.abs(row.values[j]-expected[j]);maxAbsolute=Math.max(maxAbsolute,e);
        maxNormalized=Math.max(maxNormalized,e/(c.absoluteTolerance+c.relativeTolerance*Math.abs(expected[j])));
      }
      for(let part=0;part<(c.kind==='ac'?2:1);part++){
        const at=i=>row.values[i*(c.kind==='ac'?2:1)+part];
        // Loads at ideal voltage-source outputs draw Ve/500 and Vh/500.
        maxKcl=Math.max(maxKcl,Math.abs(at(5)+at(0)/500),Math.abs(at(6)+at(3)/500));
      }
    }
    const residualOK=output.residual===null||Number.isFinite(output.residual)&&output.residual<=1e-10;
    return {valid:maxNormalized<=1&&maxKcl<=1e-10&&residualOK,
      metrics:{maxAbsolute,maxNormalized,kclAmperes:maxKcl,residual:output.residual,comparedPoints:rows.length,internalOutputPoints:output.rows.length,stats:output.stats},
      reason:'Dependent-source analytic error, load KCL or MNA residual exceeded fixed tolerance'};
  }
  return Object.freeze({id:c.id,kind:c.kind,
    metadata:{family:'dependent-sources',devices:['E: VCVS','G: VCCS','F: CCCS','H: CCVS'],
      reference:'E=-2*u; G=-3*u/(1+s*0.001) when Cg present; F=4*sign*u; H=-2*sign*u; I(Vs)=sign*u/1000. Affine PWL response integrated in closed form.',
      units:['V','V','V','V','A','A','A'],probes,tolerances:{absolute:c.absoluteTolerance,relative:c.relativeTolerance,kclAmperes:1e-10,residual:1e-10},
      contracts:'Source current first terminal to second. Paired OP changes only Vs orientation; PWL drive crosses positive and negative values. AC drive 1.3 V at 37 degrees. Transient uses zero initial states and identical PWL knots; Xyce uses small TSTEP seed as in the linear pilot and OUTPUTTIMEPOINTS to land on the common grid without interpolation.'},
    eevlNetlist:eevlNetlist(c),xyceNetlist:externalNetlist,runEEVL:()=>runEEVL(c),parseXyceCSV:text=>parseXyceCSV(text,c),validate,
    commonRows:output=>commonRows(output,c)});
}));
