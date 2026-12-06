// Development fixtures written for EEVL; no Xyce source/netlists are copied.
import {runCircuitAnalysis} from '../../assets/js/circuits/analysis-core.js';

export const TRANSIENT_OPTIONS = Object.freeze({method:'trap', reltol:1e-9, vntol:1e-14, abstol:1e-14, trtol:1});
const rcCurrent = f => {
  const a=2*Math.PI*f*1e-3, den=1+a*a;
  return [-a*a/(1000*den), -a/(1000*den)];
};
const cases = [
  {id:'dc-divider',kind:'op',body:'V1 in 0 DC 10\nR1 in out 1000\nR2 out 0 1000',dc:10,
    probes:['V(out)','I(V1)'],reference:()=>[5,-0.005],volts:10,loadCurrent:v=>v/1000},
  {id:'dc-current-load',kind:'op',body:'V1 in 0 DC 12\nR1 in out 3000\nR2 out 0 6000\nI1 out 0 DC 0.001',dc:12,
    probes:['V(out)','I(V1)'],reference:()=>[6,-0.002],volts:12,loadCurrent:v=>v/6000+0.001},
  {id:'ac-lowpass',kind:'ac',body:'V1 in 0 AC 1\nR1 in out 1000\nC1 out 0 1e-6',card:'.ac dec 10 1 100000',
    probes:['V(out)','I(V1)'],reference:f=>{const a=2*Math.PI*f*1e-3; return [1/(1+a*a),-a/(1+a*a),...rcCurrent(f)];}},
  {id:'ac-highpass',kind:'ac',body:'V1 in 0 AC 1\nC1 in out 1e-6\nR1 out 0 1000',card:'.ac dec 10 1 100000',
    probes:['V(out)','I(V1)'],reference:f=>{const a=2*Math.PI*f*1e-3; return [a*a/(1+a*a),a/(1+a*a),...rcCurrent(f)];}},
  {id:'tran-rc',kind:'tran',body:'V1 in 0 DC 1\nR1 in out 1000\nC1 out 0 1e-6 IC=0',dt:1e-4,stop:0.005,
    probes:['V(out)'],reference:t=>[1-Math.exp(-t/1e-3)]},
  {id:'tran-rl',kind:'tran',body:'V1 in 0 DC 1\nR1 in out 10\nL1 out 0 1e-3 IC=0',dt:1e-5,stop:0.0005,
    probes:['I(L1)'],reference:t=>[0.1*(1-Math.exp(-t/1e-4))]},
  {id:'tran-rlc',kind:'tran',body:'V1 in 0 DC 1\nR1 in mid 20\nL1 mid out 0.01 IC=0\nC1 out 0 1e-6 IC=0',dt:1e-5,stop:0.005,
    probes:['V(out)'],reference:t=>{const a=1000,w=Math.sqrt(1e8-a*a);return [1-Math.exp(-a*t)*(Math.cos(w*t)+a/w*Math.sin(w*t))];}}
];
export const LINEAR_XYCE_CASES = Object.freeze(cases.map(c=>Object.freeze({...c,
  absoluteTolerance:c.kind==='tran'?2e-6:1e-10, relativeTolerance:c.kind==='tran'?2e-5:1e-9})));

export function eevlNetlist(c) {
  const card=c.kind==='op'?'.op':c.kind==='tran'?`.tran ${c.dt} ${c.stop} 0 ${c.dt/10} UIC`:c.card;
  return `${c.id}\n${c.body}\n${card}\n.end\n`;
}
export function xyceNetlist(c) {
  // Xyce TSTEP seeds the first BE step; EEVL TSTEP also forces output landings.
  // Keep physical inputs/ICs and max step equal; give Xyce an explicit small seed.
  const card=c.kind==='op'?`.dc V1 ${c.dc} ${c.dc} 1`:c.kind==='tran'?`.tran ${c.dt/1000} ${c.stop} 0 ${c.dt/10} UIC`:c.card;
  const options=c.kind==='tran'?`.options timeint method=trap reltol=1e-9 abstol=1e-14\n.options nonlin-tran reltol=1e-9 abstol=1e-14\n.options output initial_interval=${c.dt}\n`:'';
  return `${c.id}\n${c.body}\n${card}\n${options}.print ${c.kind==='op'?'dc':c.kind} format=csv precision=16 ${c.probes.join(' ')}\n.end\n`;
}
const probe = (r,p,k,complex=false) => {
  const [,type,name]=/^([VI])\(([^)]+)\)$/.exec(p);
  const field=type==='V'?(complex?r.phasors[name]:r.nodeVoltages[name]):r.branchCurrents[name];
  return complex?[field.re[k],field.im[k]]:[typeof field==='number'?field:field[k]];
};
export function runEEVL(c,options={}) {
  const result=runCircuitAnalysis({kind:c.kind,netlist:eevlNetlist(c),options:c.kind==='tran'?{...TRANSIENT_OPTIONS,...options}:c.kind==='ac'?{solver:'sparse',...options}:options}).result;
  if(result.converged===false)throw new Error(`EEVL did not converge: ${result.reason}`);
  const grid=c.kind==='op'?[0]:c.kind==='ac'?result.frequencies:Array.from(result.time);
  const rows=grid.map((x,k)=>({x,values:c.probes.flatMap(p=>probe(result,p,k,c.kind==='ac'))}));
  const residual=c.kind==='op'?result.maxKclResidual:c.kind==='ac'?Math.max(...result.residual.map((r,i)=>r/(result.residualScale[i]||1))):null;
  return {rows,residual,stats:result.stats??null,converged:result.converged??true};
}
export function parseXyceCSV(text,c) {
  const lines=text.trim().split(/\r?\n/),headers=lines.shift().split(',').map(s=>s.toUpperCase());
  const axis=c.kind==='op'?null:c.kind==='ac'?'FREQ':'TIME';
  const fields=c.probes.flatMap(p=>c.kind==='ac'?[`RE(${p})`,`IM(${p})`]:[p]).map(s=>s.toUpperCase());
  const indices=fields.map(f=>headers.indexOf(f)),xi=axis?headers.indexOf(axis):-1;
  if(indices.some(i=>i<0)||(axis&&xi<0)||!lines.length)throw new Error('Missing Xyce CSV columns/data');
  const rows=lines.map(line=>{
    const columns=line.split(',');
    if(columns.length!==headers.length||columns.some(s=>!s.trim()))throw new Error('Malformed Xyce CSV row');
    const numbers=columns.map(Number);
    if(!numbers.every(Number.isFinite))throw new Error('Nonfinite Xyce CSV data');
    return {x:axis?numbers[xi]:0,values:indices.map(i=>numbers[i])};
  });
  if(c.kind==='op'&&rows.length!==1)throw new Error('Expected one DC point');
  for(let i=1;i<rows.length;i++)if(rows[i].x<=rows[i-1].x)throw new Error('Unordered Xyce CSV grid');
  return {rows,residual:null,stats:null,converged:true};
}
export function commonRows(output,c) {
  if(c.kind!=='tran')return output.rows;
  const count=Math.round(c.stop/c.dt)+1,rows=[];
  let j=0;
  for(let i=0;i<count;i++){
    const x=i*c.dt,tol=c.dt*1e-7;
    while(j+1<output.rows.length&&output.rows[j].x<x-tol)j++;
    if(Math.abs(output.rows[j]?.x-x)>tol||!output.rows[j])throw new Error(`Missing common time point ${x}`);
    rows.push(output.rows[j]);
  }
  return rows;
}
export function validateLinearOutput(output,c) {
  const rows=commonRows(output,c),channels=c.probes.length*(c.kind==='ac'?2:1);
  const expectedCount=c.kind==='op'?1:c.kind==='ac'?51:Math.round(c.stop/c.dt)+1;
  if(rows.length!==expectedCount)throw new Error('Incomplete comparison grid');
  if(c.kind==='ac'&&rows.some((r,i)=>Math.abs(r.x-10**(i/10))>1e-9*10**(i/10)))throw new Error('Incorrect AC frequency grid');
  let maxAbsolute=0,maxNormalized=0,kcl=0;
  for(const row of output.rows){
    if(!Number.isFinite(row.x))throw new Error('Nonfinite output coordinate');
    if(row.values.length!==channels||!row.values.every(Number.isFinite))throw new Error('Invalid output shape/data');
    const expected=c.reference(row.x);
    row.values.forEach((v,j)=>{const e=Math.abs(v-expected[j]);maxAbsolute=Math.max(maxAbsolute,e);maxNormalized=Math.max(maxNormalized,e/(c.absoluteTolerance+c.relativeTolerance*Math.abs(expected[j])));});
    if(c.kind==='op')kcl=Math.max(kcl,Math.abs(row.values[1]+c.loadCurrent(row.values[0])));
  }
  const residualOK=output.residual===null||Number.isFinite(output.residual)&&output.residual<=1e-10;
  return {valid:maxNormalized<=1&&residualOK&&kcl<=1e-10,metrics:{maxAbsolute,maxNormalized,kclAmperes:c.kind==='op'?kcl:null,residual:output.residual,comparedPoints:rows.length,internalOutputPoints:output.rows.length,stats:output.stats},reason:'Analytic error, KCL, or residual exceeded fixed tolerance'};
}
