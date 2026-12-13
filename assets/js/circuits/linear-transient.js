/**
 * Linear transient analysis (R, C, L, V, I) on the MNA system  G x + C x' = b(t).
 * Native implementation from textbook methods only (backward Euler, trapezoidal rule, divided-difference
 * local-truncation-error control); no upstream ngspice-derived transient code is used (see REUSE-AUDIT.md).
 *
 * Cards (superset of the linear DC parser, which is unchanged):
 *   .tran <tstep> <tstop> [tstart [tmax]] [UIC]
 *   V/I sources: [DC] x | PULSE(v1 v2 td tr tf pw per) | SIN(vo va [freq td theta phase]) | PWL(t1 v1 t2 v2 ...)
 *   C/L: optional IC=<value> (initial voltage / current); honoured only with UIC.
 * Implementation of the parser is a rewrite pass: waveform sources become `DC w(0)` cards, IC= is removed and
 * .tran becomes a comment (line numbers preserved), then parseLinearNetlist/assembleLinearNetlist do the rest.
 */
import {parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {recordingStride} from '../core/recording.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {translateMicroSign} from '../../vendor/spice-ts/solver/dist/parser/micro-sign.js';
import {parseLinearNetlist,assembleLinearNetlist,solveLinearDC,LINEAR_NETLIST_LIMITS} from './linear-netlist.js';
import {createSparseFactorization} from '../core/sparse.js';
import {parseNetlist as parseNonlinearNetlist} from './nonlinear-netlist.js';

function fail(code,message,lineNumber){throw Object.assign(new Error(message),{code,...(lineNumber===undefined?{}:{lineNumber})});}
function num(tok,what,line){
  let v;try{v=parseNumber(tok);}catch{fail('PARSE_ERROR',`Invalid number "${tok}" for ${what}`,line);}
  if(!Number.isFinite(v))fail('PARSE_ERROR',`Nonfinite value for ${what}`,line);
  return v;
}

/* ---------------- .tran ---------------- */
/** Column i of the stored solution vectors (plain loop: Float64Array.from with a callback per sample was a visible cost). */
function storedColumn(xs,i){const c=new Float64Array(xs.length);for(let k=0;k<xs.length;k++)c[k]=xs[k][i];return c;}

export function validateTran(t,line){
  if(!t||typeof t!=='object')throw new TypeError('tran must be an object');
  const r={tstep:t.tstep,tstop:t.tstop,tstart:t.tstart??0,tmax:t.tmax??0,uic:Boolean(t.uic)};
  for(const k of ['tstep','tstop','tstart','tmax'])if(typeof r[k]!=='number'||!Number.isFinite(r[k]))fail('PARSE_ERROR',`.tran: ${k} must be a finite number`,line);
  if(!(r.tstep>0))fail('PARSE_ERROR','.tran: tstep must be > 0',line);
  if(!(r.tstop>0))fail('PARSE_ERROR','.tran: tstop must be > 0',line);
  if(r.tstart<0)fail('PARSE_ERROR','.tran: tstart must be >= 0',line);
  if(r.tstart>=r.tstop)fail('PARSE_ERROR','.tran: tstart must be < tstop',line);
  if(r.tmax<0)fail('PARSE_ERROR','.tran: tmax must be >= 0 (0 = default)',line);
  return r;
}
function parseTranCard(card,line){
  const tok=card.trim().split(/\s+/).slice(1);let uic=false;
  if(tok.length&&/^uic$/i.test(tok.at(-1))){uic=true;tok.pop();}
  if(tok.length<2||tok.length>4)fail('PARSE_ERROR','Expected .tran <tstep> <tstop> [tstart [tmax]] [UIC]',line);
  const names=['tstep','tstop','tstart','tmax'],v={};
  tok.forEach((s,i)=>{v[names[i]]=num(s,'.tran '+names[i],line);});
  return validateTran({...v,uic},line);
}

/* ---------------- waveforms ---------------- */
function buildWaveform(kind,args,line,tran,name){
  const a=args.map((s,i)=>num(s,`${kind}(${name}) argument ${i+1}`,line)),K=kind.toUpperCase(),d=(i,def)=>a.length>i?a[i]:def;
  if(K==='PULSE'){
    if(a.length<2||a.length>7)fail('PARSE_ERROR','PULSE needs 2 to 7 arguments: PULSE(v1 v2 [td tr tf pw per])',line);
    const w={kind:'PULSE',v1:a[0],v2:a[1],td:d(2,0),tr:d(3,tran.tstep),tf:d(4,tran.tstep),pw:d(5,tran.tstop),per:d(6,tran.tstop),periodGiven:a.length>=7};
    if(w.td<0)fail('PARSE_ERROR','PULSE: td must be >= 0',line);
    if(w.tr<0||w.tf<0)fail('PARSE_ERROR','PULSE: tr and tf must be >= 0',line);
    if(w.pw<0)fail('PARSE_ERROR','PULSE: pw must be >= 0',line);
    if(!(w.per>0))fail('PARSE_ERROR','PULSE: per must be > 0',line);
    if(w.tr===0)w.tr=tran.tstep;if(w.tf===0)w.tf=tran.tstep;   // SPICE rule: zero edge time -> tstep
    if(w.periodGiven&&w.per<(w.tr+w.pw+w.tf)*(1-1e-12))fail('PARSE_ERROR','PULSE: per must be >= tr+pw+tf',line);
    return w;
  }
  if(K==='SIN'){
    if(a.length<2||a.length>6)fail('PARSE_ERROR','SIN needs 2 to 6 arguments: SIN(vo va [freq [td [theta [phase]]]])',line);
    const w={kind:'SIN',vo:a[0],va:a[1],freq:d(2,0),td:d(3,0),theta:d(4,0),phase:d(5,0)};
    if(w.freq<0)fail('PARSE_ERROR','SIN: freq must be >= 0 (0 = 1/tstop)',line);
    if(w.freq===0)w.freq=1/tran.tstop;
    if(w.td<0)fail('PARSE_ERROR','SIN: td must be >= 0',line);
    if(w.theta<0)fail('PARSE_ERROR','SIN: theta (damping) must be >= 0',line);
    return w;
  }
  if(a.length<2||a.length%2)fail('PARSE_ERROR','PWL needs an even number (>= 2) of arguments: PWL(t1 v1 t2 v2 ...)',line);
  const t=[],v=[];
  for(let i=0;i<a.length;i+=2){
    if(a[i]<0)fail('PARSE_ERROR','PWL: times must be >= 0',line);
    if(i&&!(a[i]>t[t.length-1]))fail('PARSE_ERROR','PWL: times must be strictly increasing',line);
    t.push(a[i]);v.push(a[i+1]);
  }
  return {kind:'PWL',t,v};
}
/** Value of a waveform spec at time t (SPICE default rules, see LINEAR-SPICE.md). */
export function evalWaveform(w,t){
  if(w.kind==='PULSE'){
    let u=t-w.td;if(u<0)return w.v1;
    if(w.per>0)u-=Math.floor(u/w.per)*w.per;
    if(u<w.tr)return w.v1+(w.v2-w.v1)*u/w.tr;
    if(u<w.tr+w.pw)return w.v2;
    if(u<w.tr+w.pw+w.tf)return w.v2+(w.v1-w.v2)*(u-w.tr-w.pw)/w.tf;
    return w.v1;
  }
  if(w.kind==='SIN'){
    const u=Math.max(0,t-w.td);
    return w.vo+w.va*Math.exp(-u*w.theta)*Math.sin(2*Math.PI*w.freq*u+w.phase*Math.PI/180);
  }
  const T=w.t,V=w.v;if(t<=T[0])return V[0];if(t>=T.at(-1))return V.at(-1);
  let lo=0,hi=T.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(T[m]<=t)lo=m;else hi=m;}
  return V[lo]+(V[hi]-V[lo])*(t-T[lo])/(T[hi]-T[lo]);
}
/** Slope-discontinuity times in (0,tstop]; null if more than `limit` would be generated. */
export function waveformBreakpoints(w,tstop,limit=1e6){
  const out=[],add=t=>{if(t>0&&t<=tstop)out.push(t);return out.length<=limit;};
  if(w.kind==='PULSE'){
    for(let k=0;w.td+k*w.per<=tstop;k++){
      const b=w.td+k*w.per;
      for(const o of [0,w.tr,w.tr+w.pw,w.tr+w.pw+w.tf])if(!add(b+o))return null;
      if(!(w.per<Infinity))break;
    }
  }else if(w.kind==='SIN'){if(!add(w.td))return null;}
  else for(const t of w.t)if(!add(t))return null;
  return out;
}

/** Bound the total list before sorting. Spreading long arrays into push exceeds
 * the argument limit on otherwise valid high-frequency waveforms. */
export function transientBreakpoints(sources,tstop,maxSteps,tolT){
  const points=[],limit=Math.min(maxSteps,1e6);
  let bpOverflow=false;
  for(const s of sources){
    const b=waveformBreakpoints(s.wave,tstop,limit-points.length);
    if(b===null){bpOverflow=true;break;}
    for(const t of b)points.push(t);
  }
  points.sort((a,b)=>a-b);
  return {hard:points.filter((t,i)=>i===0||t-points[i-1]>tolT),bpOverflow};
}

/* ---------------- netlist rewrite ---------------- */
const WAVE=/\b(pulse|sin|pwl)\s*\(([^()]*)\)/i;
/**
 * `nonlinear:true` keeps D/M/Q cards and .model lines in the rewritten text and validates it with the nonlinear parser (nonlinear-transient.js).
 * @returns {{tran:object,linearText:string,uicText:string,sources:object[],ics:{[name:string]:{type:'C'|'L',value:number}},
 *   firstLineIsTitle:boolean}}
 */
export function parseTransientNetlist(text,{firstLineIsTitle=true,tran,nonlinear=false}={}){
  const validate=(t)=>nonlinear?parseNonlinearNetlist(t,{firstLineIsTitle}):parseLinearNetlist(t,{firstLineIsTitle});   // nonlinear: D/M/Q cards and .model lines stay in the text
  if(typeof text!=='string'||typeof firstLineIsTitle!=='boolean')throw new TypeError('Expected netlist text and boolean firstLineIsTitle');
  if(text.length>LINEAR_NETLIST_LIMITS.maxCharacters)fail('NETLIST_LIMIT','Netlist character limit exceeded');
  text=translateMicroSign(text,firstLineIsTitle);
  const lines=text.split('\n'),out=lines.slice(),uic=lines.slice(),ics={},pending=[];
  const clean=i=>{let l=lines[i];const c=endOfLineCommentStart(l);if(c>=0)l=l.slice(0,c);return l.trim();};
  let ended=false,tranCard=null;
  for(let i=firstLineIsTitle?1:0;i<lines.length;i++){
    const line=clean(i);
    if(!line||line[0]==='*'||line[0]===';'||line[0]==='+')continue;
    if(/^\.end$/i.test(line)){ended=true;continue;}
    if(ended)continue;   // the linear parser reports cards after .end
    const first=line[0].toUpperCase();
    if(!(first==='.'||'CLVI'.includes(first)))continue;
    let card=line;const start=i,cont=[];
    while(i+1<lines.length&&clean(i+1).startsWith('+')){i++;cont.push(i);card+=' '+clean(i).slice(1);}
    const blank=()=>{for(const k of cont){out[k]='*';uic[k]='*';}};
    const lineNumber=start+1;
    if(first==='.'){
      if(!/^\.tran(\s|$)/i.test(card))continue;
      if(tranCard)fail('PARSE_ERROR','Duplicate .tran card',lineNumber);
      tranCard=parseTranCard(card,lineNumber);out[start]='*';uic[start]='*';blank();continue;
    }
    const norm=card.replace(/\s*=\s*/g,'=');
    const m=/^(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/.exec(norm);
    if(!m)continue;   // malformed: left to the linear parser
    const [,name,n1,n2,rest]=m;
    if(first==='C'||first==='L'){
      const toks=rest.split(/\s+/).filter(Boolean),ic=toks.filter(s=>/^ic=/i.test(s));
      if(!ic.length&&toks.length<=1){   // plain card: only the UIC variant must be derived
        uic[start]=first==='C'?`V__${name} ${n1} ${n2} DC 0`:`I__${name} ${n1} ${n2} DC 0`;
        for(const k of cont)uic[k]='*';
        ics[name]={type:first,value:0,explicit:false};continue;
      }
      if(ic.length>1)fail('PARSE_ERROR','Duplicate IC=',lineNumber);
      if(toks.length!==2||!ic.length||!/^ic=/i.test(toks[1]))fail('PARSE_ERROR','Expected <name> n1 n2 <value> [IC=<value>]',lineNumber);
      const value=num(ic[0].slice(3),'IC',lineNumber);
      out[start]=`${name} ${n1} ${n2} ${toks[0]}`;blank();
      uic[start]=first==='C'?`V__${name} ${n1} ${n2} DC ${value}`:`I__${name} ${n1} ${n2} DC ${value}`;
      ics[name]={type:first,value,explicit:true};continue;
    }
    if(/\bic=/i.test(norm))fail('NETLIST_UNSUPPORTED','IC= is only supported on C and L cards',lineNumber);
    const w=WAVE.exec(rest);
    if(!w){
      if(/\b(pulse|sin|pwl)\b/i.test(rest))fail('PARSE_ERROR','Expected PULSE(...), SIN(...) or PWL(...) with parentheses',lineNumber);
      continue;   // plain DC source: unchanged
    }
    const remaining=rest.replace(w[0],' ').trim().split(/\s+/).filter(Boolean);
    let dc=null;
    if(remaining.length===1)dc=num(remaining[0],'DC value',lineNumber);
    else if(remaining.length===2&&/^dc$/i.test(remaining[0]))dc=num(remaining[1],'DC value',lineNumber);
    else if(remaining.length)fail('NETLIST_UNSUPPORTED','Unsupported source specification (only DC and one PULSE/SIN/PWL)',lineNumber);
    pending.push({name,n1:n1.toLowerCase(),n2:n2.toLowerCase(),type:first,kind:w[1],args:w[2].split(/[\s,]+/).filter(Boolean),dc,start,cont,lineNumber});
  }
  const tr=tran?validateTran(tran,undefined):tranCard;
  if(!tr){validate(out.join('\n'));fail('PARSE_ERROR','Missing .tran card (or tran option)');}   // linear errors (with line numbers) take precedence
  // A one-pole E source has an internal capacitor. The UIC text rewrite does
  // not expose that internal state, so do not silently initialize it at DC.
  const logical=out.slice(firstLineIsTitle?1:0).join('\n').replace(/\n\s*\+\s*/g,' ');
  if(tr.uic && /^\s*E\S+\s+[^;\n]*\bGBW\s*=/im.test(logical))
    fail('NETLIST_UNSUPPORTED','UIC initialization of an op amp with GBW is not implemented');
  const sources=pending.map(p=>{
    const wave=buildWaveform(p.kind,p.args,p.lineNumber,tr,p.name),v0=evalWaveform(wave,0);
    const card=`${p.name} ${p.n1} ${p.n2} DC ${String(v0)}`;
    out[p.start]=card;uic[p.start]=card;for(const k of p.cont){out[k]='*';uic[k]='*';}
    return {name:p.name,type:p.type,from:p.n1,to:p.n2,wave,dc:p.dc,lineNumber:p.lineNumber};
  });
  // validate now so that every error carries a line number
  const linearText=out.join('\n');validate(linearText);
  return {tran:tr,linearText,uicText:uic.join('\n'),sources,ics,firstLineIsTitle};
}

/* ---------------- solver ---------------- */
/**
 * `.ic v(node)=volts`: netlist text whose DC solution holds those nodes at the given voltages (an ideal source node-to-ground per node,
 * named V__ic<k>, added before .end). Used for the t = 0 operating point only; the transient circuit itself is unchanged.
 * Throws {code:'IC_NODE'} for a node that is not in the circuit.
 */
export function forceNodeVoltages(text,nodes,{firstLineIsTitle=true}={}){
  const entries=Object.entries(nodes??{});if(!entries.length)return text;
  const known=new Set(assembleLinearNetlist(text,{firstLineIsTitle}).nodes.map(n=>String(n).toLowerCase()));
  const cards=entries.map(([n,v],k)=>{
    const name=String(n).toLowerCase();
    if(name==='0'||!known.has(name))throw Object.assign(new Error(`.ic: node "${n}" is not in the circuit (or is ground)`),{code:'IC_NODE'});
    return `V__ic${k} ${n} 0 DC ${v}`;
  });
  const lines=text.replace(/\r\n?/g,'\n').split('\n');let end=-1;
  for(let i=lines.length-1;i>=0;i--)if(/^\s*\.end\s*$/i.test(lines[i])){end=i;break;}
  if(end<0)end=lines.length&&lines[lines.length-1]===''?lines.length-1:lines.length;
  lines.splice(end,0,...cards);return lines.join('\n');
}
export const LINEAR_TRANSIENT_DEFAULTS=Object.freeze({method:'trap',reltol:1e-3,abstol:1e-12,vntol:1e-6,trtol:7,maxSteps:1e6,fixedStep:false});
/**
 * Store filter of the transient result: with options.tsave > 0 only the first point and then one in every
 * recordingStride(tsave, tstep) points of the tstep grid (which the solver always lands on) are recorded.
 * The integration itself does not change. tsave = 0 records every accepted point.
 */
export function transientRecorder(tsave,tstep,tolT){
  if(!(tsave>0))return ()=>true;
  const stride=recordingStride(tsave,tstep);let first=true,origin;
  return t=>{
    const n=Math.round(t/tstep),onGrid=Math.abs(t-n*tstep)<=tolT;
    if(first){first=false;if(onGrid)origin=n;return true;}
    if(!onGrid)return false;
    origin??=n;
    return (n-origin)%stride===0;
  };
}
export function normalizeTransientOptions(o){
  if(o===null||typeof o!=='object')throw new TypeError('options must be an object');
  const r={...LINEAR_TRANSIENT_DEFAULTS,...o};
  if(r.method!=='trap'&&r.method!=='be')throw new RangeError("options.method must be 'trap' or 'be'");
  for(const k of ['reltol','abstol','vntol','trtol'])if(typeof r[k]!=='number'||!(r[k]>0)||!Number.isFinite(r[k]))throw new RangeError(`options.${k} must be a finite number > 0`);
  if(!Number.isInteger(r.maxSteps)&&!(Number.isFinite(r.maxSteps)&&r.maxSteps>=1))throw new RangeError('options.maxSteps must be an integer >= 1');
  if(r.tsave!==undefined&&!(typeof r.tsave==='number'&&r.tsave>=0&&Number.isFinite(r.tsave)))throw new RangeError('options.tsave must be a finite number >= 0');
  for(const k of ['hmin','hmax'])if(r[k]!==undefined&&(typeof r[k]!=='number'||!(r[k]>0)||!Number.isFinite(r[k])))throw new RangeError(`options.${k} must be a finite number > 0`);
  r.fixedStep=Boolean(r.fixedStep);return r;
}
function matvecAdd(A,x,y,scale=1){   // y += scale*A*x (CSC)
  const {colPtr,rowIndex,values}=A;
  for(let j=0;j<x.length;j++){const xj=x[j]*scale;if(xj===0)continue;for(let p=colPtr[j];p<colPtr[j+1];p++)y[rowIndex[p]]+=values[p]*xj;}
}

/**
 * @param {string|object} input netlist text or parseTransientNetlist() result
 * @param {{method?:'trap'|'be',reltol?:number,abstol?:number,vntol?:number,trtol?:number,hmin?:number,hmax?:number,
 *   maxSteps?:number,fixedStep?:boolean,tran?:object,firstLineIsTitle?:boolean}} [options]
 * @returns {{converged:boolean,reason:string,method:string,tran:object,initial:string,time:number[],nodes:string[],
 *   nodeVoltages:object,branchCurrents:object,x:Float64Array,breakpoints:number[],stats:{accepted:number,rejected:number,factorizations:number,restarts:number}}}
 */
export function solveLinearTransient(input,options={}){
  const opt=normalizeTransientOptions(options);
  const parsed=typeof input==='string'?parseTransientNetlist(input,{firstLineIsTitle:options.firstLineIsTitle??true,tran:options.tran}):input;
  if(!parsed||typeof parsed.linearText!=='string'||!parsed.tran)throw new TypeError('Expected netlist text or parseTransientNetlist() result');
  const {tran}=parsed,{tstep,tstop,tstart,uic}=tran,fit=parsed.firstLineIsTitle;
  const hmax=opt.hmax??Math.min(tran.tmax>0?tran.tmax:Infinity,(tstop-tstart)/50),hmin=opt.hmin??1e-12*tstop;
  if(hmin>hmax)throw new RangeError('options.hmin must be <= hmax');
  const sys=assembleLinearNetlist(parsed.linearText,{firstLineIsTitle:fit});
  const N=sys.nodes.length,size=N+sys.branches.length,nodeIdx=new Map(sys.nodes.map((n,i)=>[n,i])),brIdx=new Map(sys.branches.map((n,i)=>[n,N+i]));
  const {G,C}=sys;

  // initial state
  let x0,initial;
  const forced=Object.keys(options.initialNodes??{}).length>0;
  if(!uic&&!forced){x0=Float64Array.from(solveLinearDC(parsed.linearText,{firstLineIsTitle:fit}).system.solution);initial='dc-op';}
  else{
    const u=solveLinearDC(forceNodeVoltages(uic?parsed.uicText:parsed.linearText,options.initialNodes,{firstLineIsTitle:fit}),{firstLineIsTitle:fit}),v=new Map(u.nodes.map(n=>[n.name,n.voltage])),cur=new Map(u.components.map(c=>[c.name,c.current]));
    x0=new Float64Array(size);for(const [n,i] of nodeIdx)x0[i]=v.get(n);
    for(const [n,i] of brIdx)x0[i]=uic&&parsed.ics[n]?parsed.ics[n].value:cur.get(n);
    initial=uic?'uic':'dc-op';
  }
  // time-varying right-hand side b(t)=b0+sum (w_s(t)-w_s(0)) e_s
  const gi=n=>n==='0'?-1:nodeIdx.get(n);
  const srcs=parsed.sources.map(s=>{
    const e=[];if(s.type==='V')e.push([brIdx.get(s.name),1]);
    else{const p=gi(s.from),q=gi(s.to);if(p>=0)e.push([p,-1]);if(q>=0)e.push([q,1]);}
    return {wave:s.wave,e,w0:evalWaveform(s.wave,0)};
  });
  const bAt=t=>{const b=Float64Array.from(sys.b);for(const s of srcs){const d=evalWaveform(s.wave,t)-s.w0;if(d!==0)for(const [i,c] of s.e)b[i]+=c*d;}return b;};

  // breakpoints
  const tolT=Math.max(hmin,1e-9*tstep);
  const {hard,bpOverflow}=transientBreakpoints(srcs,tstop,opt.maxSteps,tolT);
  let hSin=Infinity;for(const s of srcs)if(s.wave.kind==='SIN')hSin=Math.min(hSin,1/(20*s.wave.freq));

  const stats={accepted:0,rejected:0,factorizations:0,restarts:0};
  const time=[],xs=[];
  const base={converged:false,reason:'',method:opt.method,tran,initial,breakpoints:hard.slice(),stats};
  const finish=(converged,reason,x)=>{
    const nodeVoltages={'0':new Float64Array(time.length)},branchCurrents={};
    sys.nodes.forEach((n,i)=>{nodeVoltages[n]=storedColumn(xs,i);});
    sys.branches.forEach((n,i)=>{branchCurrents[n]=storedColumn(xs,N+i);});
    return {...base,converged,reason,time,nodes:sys.nodes.slice(),nodeVoltages,branchCurrents,x};
  };
  if(bpOverflow)return finish(false,'max-steps',x0);

  // factorisation of G + alpha C (pattern fixed; refactor only when alpha changes)
  const Gv=G.values,Cv=C.values,vals=new Float64Array(Gv.length);
  const hStart=Math.min(hmax,tstep)/10;
  let fact,alphaC=NaN;
  const ensure=a=>{
    if(Number.isFinite(alphaC)&&Math.abs(a-alphaC)<=1e-10*alphaC)return alphaC;
    for(let k=0;k<vals.length;k++)vals[k]=Gv[k]+a*Cv[k];
    if(!fact)fact=createSparseFactorization({...G,values:Float64Array.from(vals)});else fact.refactor(vals);
    stats.factorizations++;alphaC=a;return a;
  };
  const solveStep=(kind,a,xn,Gxn,bn,bNew)=>{
    ensure(a);const rhs=Float64Array.from(bNew);
    const gx=Gxn??prod(G,xn);
    // Solve for the increment, not the full state. This is algebraically the
    // same BE/TR equation, but avoids subtracting large C*x/h history terms
    // when ideal zero-volt current probes add redundant algebraic nodes.
    for(let i=0;i<size;i++)rhs[i]+=kind==='trap'?bn[i]-2*gx[i]:-gx[i];
    const dx=fact.solve(rhs);
    return Float64Array.from(xn,(v,i)=>v+dx[i]);
  };
  const prod=(M,x)=>{const y=new Float64Array(size);matvecAdd(M,x,y);return y;};

  // Control the physical storage variables of the DAE. Ideal current probes
  // add algebraic nodes, not states; their roundoff must not collapse LTE.
  const lte=[];
  for(const c of sys.components){
    if(c.type==='C')lte.push({p:nodeIdx.get(c.from)??-1,n:nodeIdx.get(c.to)??-1,tol:opt.vntol,weight:c.value});
    if(c.type==='L')lte.push({p:brIdx.get(c.name),n:-1,tol:opt.abstol,weight:-c.value});
  }
  const stateValue=(x,s)=>(s.p<0?0:x[s.p])-(s.n<0?0:x[s.n]);
  const solutionErrorNorm=(error,xNew,xOld)=>{
    let m=0;
    const include=(e,a,b,tol)=>{const ratio=Math.abs(e)/(opt.trtol*(opt.reltol*Math.max(Math.abs(a),Math.abs(b))+tol));if(!(ratio<=m))m=Number.isNaN(ratio)?Infinity:ratio;};
    for(let j=0;j<N;j++)include(error[j],xNew[j],xOld[j],opt.vntol);
    for(const s of lte)include(stateValue(error,s),stateValue(xNew,s),stateValue(xOld,s),s.tol);
    return m;
  };
  const errNorm=(est,xNew,xOld)=>{
    if(!lte.length)return 0;
    // Project storage LTE through the same MNA matrix. Algebraic outputs still
    // constrain the step, but no temporal differences of their roundoff enter
    // the estimate: (G + alpha*C)e = alpha*C*estimatedStorageError.
    const rhs=new Float64Array(size);let storageNorm=0;
    for(const s of lte){
      const value=est(s),q=alphaC*s.weight*value;if(!Number.isFinite(q))return Infinity;
      if(s.p>=0)rhs[s.p]+=q;if(s.n>=0)rhs[s.n]-=q;
      // Also retain the raw storage estimate, including capacitors whose
      // voltage is prescribed by an ideal source (zero projected voltage).
      const ratio=Math.abs(value)/(opt.trtol*(opt.reltol*Math.max(Math.abs(stateValue(xNew,s)),Math.abs(stateValue(xOld,s)))+s.tol));
      storageNorm=Math.max(storageNorm,ratio);
    }
    return Math.max(storageNorm,solutionErrorNorm(fact.solve(rhs),xNew,xOld));
  };

  let t=0,x=x0,hctrl=hStart,hi=0,hist=[{t,x}],m=1,Gx,bn;
  const recorded=transientRecorder(opt.tsave,tstep,tolT);
  const store=()=>{if(t>=tstart-tolT&&recorded(t)){time.push(t);xs.push(Float64Array.from(x));}};
  store();
  let attempts=0;
  try{
    Gx=prod(G,x);bn=bAt(0);
    while(t<tstop-tolT){
      if(++attempts>opt.maxSteps)return finish(false,'max-steps',x);
      while(hi<hard.length&&hard[hi]<=t+tolT)hi++;
      let nextHard=hi<hard.length?hard[hi]:Infinity,nextGrid=(Math.floor(t/tstep+1e-9)+1)*tstep;
      if(Math.abs(nextGrid-nextHard)<=tolT)nextGrid=nextHard;
      let target=Math.min(nextHard,nextGrid,tstop);
      if(tstart>t+tolT&&tstart<target-tolT)target=tstart;
      const isHard=target===nextHard,dist=target-t;
      let h,landing=false;
      if(opt.fixedStep){h=dist;landing=true;}
      else{
        const ht=Math.min(hctrl,hmax,hSin);
        if(dist<=1.1*ht+tolT){h=dist;landing=true;}else if(dist<2*ht){h=dist/2;}else h=ht;
      }
      if(h<hmin&&!landing)return finish(false,'timestep-too-small',x);
      const tNew=landing?target:t+h,kind=(opt.method==='be'||m===1)?'be':'trap',bNew=bAt(tNew);
      let xNew,err=0,order=kind==='be'?1:2,haveEst=false;
      if(kind==='be'&&m===1&&!opt.fixedStep){
        // restart step: backward Euler with step doubling (error estimate); trap mode also Richardson-extrapolates
        const xa=solveStep('be',1/h,x,Gx,bn,bNew);
        const hm=h/2,tm=t+hm,bm=bAt(tm),xm=solveStep('be',1/hm,x,Gx,bn,bm);
        const xb=solveStep('be',1/hm,xm,null,bm,bNew);
        if(opt.method==='trap'){xNew=new Float64Array(size);for(let i=0;i<size;i++)xNew[i]=2*xb[i]-xa[i];}else xNew=xb;
        // Step doubling already compares complete MNA solutions; unlike DD
        // storage estimates it must not be projected a second time.
        err=solutionErrorNorm(Float64Array.from(xa,(v,i)=>v-xb[i]),xNew,x);haveEst=true;order=1;
      }else{
        xNew=solveStep(kind,kind==='be'?1/h:2/h,x,Gx,bn,bNew);
        if(!opt.fixedStep){
          if(kind==='be'&&m>=2){   // LTE = h^2 * DD2
            const [p1,p2]=[hist.at(-1),hist.at(-2)];
            err=errNorm(s=>{const f01=(stateValue(xNew,s)-stateValue(p1.x,s))/(tNew-p1.t),f12=(stateValue(p1.x,s)-stateValue(p2.x,s))/(p1.t-p2.t);return h*h*(f01-f12)/(tNew-p2.t);},xNew,x);haveEst=true;
          }else if(kind==='trap'&&m>=3){   // LTE = h^3/2 * DD3
            const p1=hist.at(-1),p2=hist.at(-2),p3=hist.at(-3);
            err=errNorm(s=>{
              const f01=(stateValue(xNew,s)-stateValue(p1.x,s))/(tNew-p1.t),f12=(stateValue(p1.x,s)-stateValue(p2.x,s))/(p1.t-p2.t),f23=(stateValue(p2.x,s)-stateValue(p3.x,s))/(p2.t-p3.t);
              const g0=(f01-f12)/(tNew-p2.t),g1=(f12-f23)/(p1.t-p3.t);
              return 0.5*h*h*h*(g0-g1)/(tNew-p3.t);},xNew,x);haveEst=true;
          }
        }
      }
      if(!xNew.every(Number.isFinite))return finish(false,'non-finite',x);
      if(haveEst&&err>1){
        stats.rejected++;
        const f=Number.isFinite(err)?Math.max(0.1,0.9*Math.pow(err,-1/(order+1))):0.1;
        hctrl=Math.min(hctrl,h)*Math.min(f,0.9);
        if(hctrl<hmin)return finish(false,'timestep-too-small',x);
        continue;
      }
      // accept
      stats.accepted++;
      if(!opt.fixedStep){
        let f=haveEst?Math.min(2,0.9*Math.pow(Math.max(err,1e-12),-1/(order+1))):2;
        if(h<hctrl){hctrl=f>=1?Math.max(hctrl,h*f):Math.min(hctrl,h*f);}
        else if(!(f>=0.85&&f<1.3))hctrl=h*f;
        hctrl=Math.min(hctrl,hmax);
      }
      t=landing?target:tNew;x=xNew;
      hist.push({t,x});if(hist.length>3)hist.shift();m++;
      store();
      if(landing&&isHard&&hi<hard.length&&Math.abs(hard[hi]-t)<=tolT){
        hi++;hist=[{t,x}];m=1;stats.restarts++;hctrl=hStart;
      }
      Gx=prod(G,x);bn=bNew;
    }
  }catch(error){
    if(error&&/singular|nonfinite|non-finite|pivot/i.test(error.message))return finish(false,/nonfinite|non-finite/i.test(error.message)?'non-finite':'singular',x);
    throw error;
  }
  return finish(true,'converged',x);
}
