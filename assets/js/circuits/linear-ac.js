// Linear AC small-signal sweep of the bounded numeric RLCVI netlist.
// Solves (G + j*omega*C) x = bAC at each frequency. G, C and the DC vector come from
// assembleParsedLinearNetlist (MNA, unknowns = non-ground node voltages, then V/L branch currents).
// Sign convention (documented, verified by tests): capacitors stamp +C on node rows; an inductor
// branch row is  V(+) - V(-) - L s I = 0, so C[branch,branch] = -L and (G + j*omega*C) keeps
// the branch row as  V(+) - V(-) - j*omega*L*I = 0, i.e. the correct impedance j*omega*L.
// Branch currents flow from the first to the second terminal through the V/L element
// (same orientation as solveLinearDC). Linear, time-invariant, steady-state sinusoidal only:
// no transient, nonlinear or operating-point-dependent small-signal models.
import {parseLinearNetlist,assembleParsedLinearNetlist} from './linear-netlist.js';
import {logspace,linspace} from '../core/numeric.js';
import {csolve} from '../core/cmatrix.js';
import {unwrap,mag2db} from '../core/analysis.js';
import {createComplexSparseFactorization} from '../core/sparse.js';

export const LINEAR_AC_LIMITS=Object.freeze({maxPoints:10000});
const RAD_TO_DEG=180/Math.PI;
function fail(code,message,extra){throw Object.assign(new Error(message),{code,...extra});}

/**
 * Frequency grid in Hz from a SPICE .ac description. dec/oct use core logspace (the same
 * grid arithmetic as Bode in the EEVL Scripts: logspace(log10 f1, log10 f2, round(n*span)+1));
 * lin uses core linspace with `points` total points as in SPICE.
 */
export function acFrequencyGrid({sweep,points,fstart,fstop},maxPoints=LINEAR_AC_LIMITS.maxPoints){
  if(!['dec','oct','lin'].includes(sweep))fail('AC_SWEEP','AC sweep must be dec, oct or lin');
  if(!Number.isSafeInteger(points)||points<1)fail('AC_SWEEP','AC points must be a positive integer');
  if(!(Number.isFinite(fstart)&&Number.isFinite(fstop)&&fstart>0&&fstop>=fstart))fail('AC_SWEEP','AC sweep requires 0 < fstart <= fstop');
  if(!Number.isSafeInteger(maxPoints)||maxPoints<1)throw new RangeError('maxPoints must be a positive integer');
  let count=points;
  if(sweep!=='lin')count=Math.round(points*(sweep==='dec'?Math.log10(fstop/fstart):Math.log2(fstop/fstart)))+1;
  if(count>maxPoints)fail('AC_LIMIT',`AC sweep needs ${count} points; maxPoints is ${maxPoints}`);
  return sweep==='lin'?linspace(fstart,fstop,count):logspace(Math.log10(fstart),Math.log10(fstop),count);
}

function acVector(system){
  const n=system.nodes.length,re=new Float64Array(n+system.branches.length),im=new Float64Array(re.length);
  const nodeIndex=new Map(system.nodes.map((name,i)=>[name,i])),branchIndex=new Map(system.branches.map((name,i)=>[name,n+i]));
  let any=false;
  for(const c of system.components){
    if(!c.ac)continue;
    any=true;const phase=c.ac.phaseDeg*Math.PI/180,pr=c.ac.mag*Math.cos(phase),pi=c.ac.mag*Math.sin(phase);
    if(c.type==='V'){re[branchIndex.get(c.name)]+=pr;im[branchIndex.get(c.name)]+=pi;}
    else{ // same orientation as stampDCCurrent: current flows from -> to through the source
      const p=nodeIndex.get(c.from),q=nodeIndex.get(c.to);
      if(p!==undefined){re[p]-=pr;im[p]-=pi;}
      if(q!==undefined){re[q]+=pr;im[q]+=pi;}
    }
  }
  if(!any)fail('AC_NO_SOURCE','No V or I source has an AC specification');
  return {re,im};
}

// Independent residual max|(G + j*omega*C)x - b| and its scale ||A||_1*||x||_inf + ||b||_inf.
function residual(G,C,omega,b,xr,xi){
  const n=G.rows,rr=Float64Array.from(b.re),ri=Float64Array.from(b.im);let xmax=0,bmax=0;
  for(let i=0;i<n;i++){xmax=Math.max(xmax,Math.hypot(xr[i],xi[i]));bmax=Math.max(bmax,Math.hypot(b.re[i],b.im[i]));}
  let a1=0;
  for(let j=0;j<n;j++){
    let colSum=0;
    for(let p=G.colPtr[j];p<G.colPtr[j+1];p++){
      const i=G.rowIndex[p],g=G.values[p],c=C.values[p]*omega;// G and C share one pattern
      rr[i]-=g*xr[j]-c*xi[j];ri[i]-=g*xi[j]+c*xr[j];colSum+=Math.hypot(g,c);
    }
    a1=Math.max(a1,colSum);
  }
  let r=0;for(let i=0;i<n;i++)r=Math.max(r,Math.hypot(rr[i],ri[i]));
  return {residual:r,scale:a1*xmax+bmax};
}

/** Assembly with extra real, frequency-independent G entries (small-signal stamps that no linear card expresses, e.g. the row of a
 * behavioral E source with several sensed nodes). stamp = {row:{node}|{branch}, col:{node}, value}; names are case-insensitive,
 * ground ('0') entries are dropped. Unknown names fail with INTERNAL_STAMP. */
function assembleWithStamps(circuit,stamps){
  if(!Array.isArray(stamps))throw new TypeError('extraStamps must be an array');
  const first=assembleParsedLinearNetlist(circuit),N=first.nodes.length;
  const nodes=new Map(first.nodes.map((n,i)=>[String(n).toLowerCase(),i])),branches=new Map(first.branches.map((n,i)=>[String(n).toLowerCase(),N+i]));
  const at=(ref,what)=>{
    if(ref?.node!==undefined){const n=String(ref.node).toLowerCase();if(n==='0')return -1;if(nodes.has(n))return nodes.get(n);}
    else if(what==='row'&&ref?.branch!==undefined&&branches.has(String(ref.branch).toLowerCase()))return branches.get(String(ref.branch).toLowerCase());
    fail('INTERNAL_STAMP',`Small-signal stamp ${what} ${JSON.stringify(ref)} is not a node${what==='row'?' or branch':''} of the circuit`);
  };
  const entries=stamps.map(s=>{
    if(typeof s?.value!=='number'||!Number.isFinite(s.value))fail('INTERNAL_STAMP','Small-signal stamp value must be finite');
    return [at(s.row,'row'),at(s.col,'col'),s.value];
  }).filter(([r,c])=>r>=0&&c>=0);
  const system=assembleParsedLinearNetlist(circuit,{structuralEntries:entries.map(([r,c])=>[r,c])}),G=system.G;
  for(const [r,c,v] of entries){
    let k=-1;for(let p=G.colPtr[c];p<G.colPtr[c+1];p++)if(G.rowIndex[p]===r){k=p;break;}
    G.values[k]+=v;
  }
  return system;
}

/**
 * @param {string|{nodes:string[],components:object[],ac?:object}} textOrParsed SPICE text or parseLinearNetlist output
 * @param {{frequencies?:number[],sweep?:{sweep:string,points:number,fstart:number,fstop:number},maxPoints?:number,solver?:'dense'|'sparse',
 *   extraStamps?:{row:{node?:string,branch?:string},col:{node:string},value:number}[]}} [options]
 *   frequency source priority: frequencies, sweep, the netlist's .ac card; otherwise AC_NO_SWEEP. extraStamps (optional, used by
 *   nonlinear-ac.js for behavioral E sources) adds real entries to G; without it the assembly is exactly the usual one.
 */
export function solveLinearAC(textOrParsed,{frequencies,sweep,maxPoints=LINEAR_AC_LIMITS.maxPoints,solver='dense',extraStamps}={}){
  if(!['dense','sparse'].includes(solver))throw new TypeError("solver must be 'dense' or 'sparse'");
  if(!Number.isSafeInteger(maxPoints)||maxPoints<1)throw new RangeError('maxPoints must be a positive integer');
  const circuit=typeof textOrParsed==='string'?parseLinearNetlist(textOrParsed):textOrParsed;
  if(!circuit||!Array.isArray(circuit.nodes)||!Array.isArray(circuit.components))throw new TypeError('Expected netlist text or parsed linear netlist');
  let freq;
  if(frequencies!==undefined){
    if(!Array.isArray(frequencies)&&!(frequencies instanceof Float64Array))throw new TypeError('frequencies must be an array of Hz');
    if(frequencies.length<1)fail('AC_SWEEP','frequencies must not be empty');
    if(frequencies.length>maxPoints)fail('AC_LIMIT',`AC sweep needs ${frequencies.length} points; maxPoints is ${maxPoints}`);
    freq=Array.from(frequencies);
    if(!freq.every(f=>typeof f==='number'&&Number.isFinite(f)&&f>0))fail('AC_SWEEP','Frequencies must be finite and > 0 Hz');
  }else{
    const card=sweep??circuit.ac;
    if(!card)fail('AC_NO_SWEEP','No frequencies: pass frequencies, sweep or a .ac card');
    freq=acFrequencyGrid(card,maxPoints);
  }
  const system=extraStamps?.length?assembleWithStamps(circuit,extraStamps):assembleParsedLinearNetlist(circuit),b=acVector(system),n=system.G.rows,{G,C}=system;
  if(G.colPtr.some((v,i)=>v!==C.colPtr[i])||G.rowIndex.some((v,i)=>v!==C.rowIndex[i]))fail('INTERNAL_PATTERN','G and C must share one sparsity pattern');
  const omega=freq.map(f=>2*Math.PI*f),X=[],R=[],S=[];
  let sparse;
  for(let k=0;k<freq.length;k++){
    const w=omega[k];let xr,xi;
    try{
      if(solver==='sparse'){
        if(sparse)sparse.refactor(w);else sparse=createComplexSparseFactorization(G,C,w); // pattern analyzed once per sweep
        ({re:xr,im:xi}=sparse.solve(b.re,b.im));
      }else{
        const A=Array.from({length:n},()=>Array.from({length:n},()=>({re:0,im:0})));
        for(let j=0;j<n;j++)for(let p=G.colPtr[j];p<G.colPtr[j+1];p++){A[G.rowIndex[p]][j].re+=G.values[p];A[G.rowIndex[p]][j].im+=w*C.values[p];}
        const sol=csolve(A,Array.from({length:n},(_,i)=>[{re:b.re[i],im:b.im[i]}]));
        xr=Float64Array.from(sol,row=>row[0].re);xi=Float64Array.from(sol,row=>row[0].im);
      }
    }catch(error){
      if(error?.code==='SINGULAR_MATRIX'||/singular|zero pivot/i.test(error?.message??''))
        fail('SINGULAR_MATRIX',`Singular AC matrix at f=${freq[k]} Hz (${error.message})`,{frequency:freq[k],cause:error});
      throw error;
    }
    if(![...xr,...xi].every(Number.isFinite))fail('NONFINITE_RESULT',`Nonfinite AC solution at f=${freq[k]} Hz`,{frequency:freq[k]});
    const r=residual(G,C,w,b,xr,xi);X.push([xr,xi]);R.push(r.residual);S.push(r.scale);
  }
  const series=i=>{
    const re=X.map(x=>x[0][i]),im=X.map(x=>x[1][i]),magnitude=re.map((v,k)=>Math.hypot(v,im[k]));
    return {re,im,magnitude,magnitudeDb:mag2db(magnitude),phaseDeg:unwrap(re.map((v,k)=>Math.atan2(im[k],v))).map(p=>p*RAD_TO_DEG)};
  };
  const phasors={},magnitude={},magnitudeDb={},phaseDeg={},branchCurrents={};
  system.nodes.forEach((name,i)=>{const s=series(i);phasors[name]={re:s.re,im:s.im};magnitude[name]=s.magnitude;magnitudeDb[name]=s.magnitudeDb;phaseDeg[name]=s.phaseDeg;});
  system.branches.forEach((name,i)=>{const s=series(system.nodes.length+i);branchCurrents[name]={re:s.re,im:s.im,magnitude:s.magnitude,phaseDeg:s.phaseDeg};});
  return {solver,frequencies:freq,omega,nodes:system.nodes,phasors,magnitude,magnitudeDb,phaseDeg,branchCurrents,residual:R,residualScale:S};
}
