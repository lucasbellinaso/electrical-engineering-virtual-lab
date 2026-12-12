/**
 * Transient analysis with diodes, level-1 MOSFETs and Ebers-Moll BJTs: the charge-oriented MNA system
 *     f(x, t) + dQ(x)/dt = 0,    f = G x + i_nl(x) - b(t),    Q = C x + q_nl(x)
 * is integrated with backward Euler or the trapezoidal rule and a damped Newton iteration at every step (junction voltages limited as in the
 * DC solver). Written from textbook methods; no third-party simulator source was consulted.
 *
 *   backward Euler: f(x', t') + (Q(x') - Q(x)) / h = 0
 *   trapezoidal:    f(x', t') + f(x, t) + 2 (Q(x') - Q(x)) / h = 0     (f(x, t) at the previous point stands for -dQ/dt there, so no capacitor current state is kept)
 * Device charges: diode depletion + diffusion (cjo vj m tt), BJT junction depletion + diffusion (cje vje mje cjc vjc mjc tf tr), constant MOSFET
 * gate capacitances (cgs, cgd); see device-charge.js. Waveform sources (PULSE/SIN/PWL), breakpoints, IC=/UIC and the step control (local truncation
 * error by divided differences on node voltages and inductor currents) are shared with linear-transient.js; a step whose Newton iteration
 * does not converge is retried with a smaller step. No restart step-doubling after breakpoints: the first step after a breakpoint is a short
 * backward-Euler step without error estimate.
 * Newton convergence: |dx_i| <= tol_i + reltol |x_i| (tol = vntol on nodes, abstol on branches) with no junction limiting active.
 * Gummel-Poon charge and series-resistance equations are native; Xyce reference material was consulted for behavior, with no source code copied.
 */
import {switchEval,SWITCH_MIN_WIDTH} from './switch-model.js';
import {parseLinearNetlist,assembleParsedLinearNetlist} from './linear-netlist.js';
import {parseNetlist} from './nonlinear-netlist.js';
import {parseBehavioralExpression} from './behavioral-expression.js';
import {solveNonlinearDC} from './nonlinear-dc.js';
import {solveLinearTransient,forceNodeVoltages,parseTransientNetlist,normalizeTransientOptions,evalWaveform,waveformBreakpoints} from './linear-transient.js';
import {diodeEval,junctionVcrit,limitJunction,limitDiodeVoltage,validateDiodeParams,DIODE_DEFAULTS} from './diode-model.js';
import {mosfetEval,limitFetVoltage,assertFetAnalysis,validateMosfetParams,MOSFET_DEFAULTS} from './mosfet-model.js';
import {bjtGpEffectsOn,validateBjtParams,bjtEval,bjtVcrit,bjtBaseResistance,BJT_DEFAULTS,assertBjtAnalysis,hasGummelPoon,bjtBiasInDomain} from './bjt-model.js';
import {diodeCharge,bjtCharges,bjtSubstrateCharge,validateJunctionCap,FORWARD_BIAS_KNEE} from './device-charge.js';
import {createSparseFactorization,createSparseKernelSession} from '../core/sparse.js';
import {activeKernels,DIODE_FIELDS} from '../core/wasm-kernels.js';

export const NONLINEAR_TRANSIENT_DEFAULTS=Object.freeze({maxNewton:30});
const find=(G,col,row)=>{for(let p=G.colPtr[col];p<G.colPtr[col+1];p++)if(G.rowIndex[p]===row)return p;return -1;};
function matvecAdd(A,x,y){const {colPtr,rowIndex,values}=A;for(let j=0;j<x.length;j++){const xj=x[j];if(xj===0)continue;for(let p=colPtr[j];p<colPtr[j+1];p++)y[rowIndex[p]]+=values[p]*xj;}}

/** Column i of the stored solution vectors (plain loop: Float64Array.from with a callback per sample was a visible cost). */
function storedColumn(xs,i){const c=new Float64Array(xs.length);for(let k=0;k<xs.length;k++)c[k]=xs[k][i];return c;}

/**
 * Row of the WebAssembly Newton kernel (core/wasm-kernels.js `spiceNewton`) for a diode: node/stamp indices and the parameters
 * as diodeEval and limitDiodeVoltage read them. null when the diode is not a plain textbook/piecewise one with valid
 * parameters (the JavaScript path then runs the circuit, and raises its exact errors).
 */
function kernelDiodeRow(d){
  const q=d.par,simple=q.diodeModel==='simple',f=new Float64Array(DIODE_FIELDS.length),set=(name,v)=>{f[DIODE_FIELDS.indexOf(name)]=v;};
  const fin=v=>typeof v==='number'&&Number.isFinite(v);
  if(simple){
    const vz=q.vz===undefined?0:q.vz;
    if(!(fin(q.vf)&&q.vf>=0&&fin(q.ron)&&q.ron>0&&fin(q.gmin)&&q.gmin>=0&&typeof vz==='number'))return null;
    set('vf',q.vf);set('ron',q.ron);set('gmin',q.gmin);set('vz',vz);
  }else{
    try{validateDiodeParams({Is:q.Is,n:q.n,isr:q.isr,nr:q.nr,Vt:q.Vt,gmin:q.gmin,bv:q.bv,ibv:q.ibv,nbv:q.nbv});}catch{return null;}
    if(!(fin(d.nVt)&&d.nVt>0&&fin(d.vcrit)))return null;
    if(q.bv>0&&!(fin(d.nBVt)&&d.nBVt>0&&fin(d.vcritRev)))return null;
    for(const k of ['Is','n','isr','nr','Vt','gmin','bv','ibv','nbv'])set(k,q[k]);
    set('vcrit',d.vcrit);set('vcritRev',q.bv>0?d.vcritRev:0);set('nVtLimit',d.nVt);set('nBVtLimit',d.nBVt);
  }
  // junction/diffusion capacitance (diodeCharge): row of 10 values (see CAP_F64 in newton.rs); inactive (all zero) without CJO and TT
  let cap=null;
  const c=d.cap,cjo=c.cjo??0,tt=c.tt??0;
  if(cjo!==0||tt!==0){
    if(simple)return null;
    cap=kernelCapRow(cjo,c.vj??1,c.m??0.5,c.fc??FORWARD_BIAS_KNEE,tt);
    if(cap===null)return null;
  }
  return {p:d.p,n:d.n,pp:d.pp,nn:d.nn,pn:d.pn,np:d.np,simple,f,cap};
}

/**
 * Parameter row of one switch for the WebAssembly Newton loop (same layout as SW_F64 in native/kernels/src/newton.rs); everything
 * that depends only on the parameters is computed here with the expressions of switchEval(). null: unusual parameters (the
 * JavaScript path then runs the circuit).
 */
function kernelSwitchRow(w){
  const q=w.par,fin=v=>typeof v==='number'&&Number.isFinite(v),f=new Float64Array(12);
  if(!(fin(q.ron)&&q.ron>0&&fin(q.roff)&&q.roff>0))return null;
  f[4]=1/q.roff;
  if(q.vSwitch){
    const {von,voff}=q.vSwitch,d=von-voff;
    if(!(fin(von)&&fin(voff)&&fin(d)&&d!==0))return null;
    const lr=Math.log(q.ron/q.roff);
    f[0]=1;f[5]=voff;f[6]=d;f[7]=1/q.ron;f[8]=0.5*(Math.log(q.ron)+Math.log(q.roff));f[9]=0.75*lr;f[10]=0.25*lr;f[11]=lr;
  }else{
    if(!(fin(q.vt)&&fin(q.vh)))return null;
    f[1]=q.vt;f[2]=Math.max(q.vh,SWITCH_MIN_WIDTH);f[3]=Math.log(q.roff/q.ron);
  }
  if(!f.every(Number.isFinite))return null;
  return {i:[w.p,w.n,w.cp,w.cn,w.pp,w.pn,w.np,w.nn,w.pcp,w.pcn,w.ncp,w.ncn],f};
}

/** MOSFET row for the WebAssembly Newton loop (FET_I32/FET_F64 in newton.rs); null: laboratory model or invalid parameters (JavaScript path). */
function kernelFetRow(m){
  if(m.par.fetModel==='laboratory')return null;
  try{validateMosfetParams({...MOSFET_DEFAULTS,...m.par});}catch{return null;}
  const par={...MOSFET_DEFAULTS,...m.par},p=par.type==='p'?-1:1,f=Float64Array.of(p,p*par.vto,par.kp*par.w/par.l,par.lambda,par.gmin);
  if(!f.every(Number.isFinite))return null;
  return {i:[m.d,m.g,m.s,m.dd,m.dg,m.ds,m.sd,m.sg,m.ss],f};
}

/** Capacitance row (CAP_F64 in newton.rs) of a junction: depletion (cj0, vj, m, fc) plus transit time tt; null for invalid values. */
function kernelCapRow(cj0,vj,m,fc,tt){
  const fin=v=>typeof v==='number'&&Number.isFinite(v);
  if(!(fin(cj0)&&cj0>=0&&fin(vj)&&vj>0&&fin(m)&&m>0&&m<1&&fin(fc)&&fc>0&&fc<1&&fin(tt)))return null;
  const cap=new Float64Array(10);
  cap[0]=1;cap[1]=cj0;cap[2]=vj;cap[3]=m;cap[4]=1-m;cap[5]=fc*vj;
  cap[6]=vj/(1-m)*(1-Math.pow(1-fc,1-m));cap[7]=Math.pow(1-fc,1+m);cap[8]=1-fc*(1+m);cap[9]=tt;
  return cap.every(Number.isFinite)?cap:null;
}

/**
 * BJT row for the WebAssembly Newton loop (BJT_I32 / BJT_F64 in newton.rs); null: laboratory model, charge storage that the kernel
 * does not model (Gummel-Poon with charges, substrate capacitance), finite IRB or invalid parameters (JavaScript path).
 */
function kernelBjtRow(q,k,caps){
  if(q.par.bjtModel==='laboratory')return null;
  const par={...BJT_DEFAULTS,...q.par},gp=hasGummelPoon(q.par),gpOn=bjtGpEffectsOn(par);
  try{validateBjtParams(par);}catch{return null;}
  if(q.rbPos&&par.irb!==0)return null;
  const cc=q.cap,cje=cc.cje??0,cjc=cc.cjc??0,tf=cc.tf??0,tr=cc.tr??0,cjs=cc.cjs??0;
  if(cjs>0)return null;
  let be=new Float64Array(10),bc=new Float64Array(10),qidx=-1;
  if(gp){if(cje!==0||cjc!==0||tf!==0||tr!==0)return null;}
  else{
    try{validateJunctionCap({cj0:cje,vj:cc.vje??0.75,m:cc.mje??0.33});validateJunctionCap({cj0:cjc,vj:cc.vjc??0.75,m:cc.mjc??0.33});}catch{return null;}
    if(cje!==0||tf!==0){be=kernelCapRow(cje,cc.vje??0.75,cc.mje??0.33,FORWARD_BIAS_KNEE,tf);if(be===null)return null;}
    if(cjc!==0||tr!==0){bc=kernelCapRow(cjc,cc.vjc??0.75,cc.mjc??0.33,FORWARD_BIAS_KNEE,tr);if(bc===null)return null;}
    if(be[0]||bc[0]){qidx=caps.findIndex(cp=>cp.src.kind==='be'&&cp.src.k===k);if(qidx<0)return null;}
  }
  const rbm=par.rbm??par.rb;
  const f=Float64Array.of(q.sign,par.is,par.bf,par.br,par.vt,par.gmin,par.nf,par.nr,par.ne,par.nc,par.ise,par.isc,par.vaf,par.var,par.ikf,par.ikr,par.rb,rbm,q.vcrit,...be,...bc);
  if(!f.every(Number.isFinite)||q.sign!==(par.type==='pnp'?-1:1)||par.vt!==0.025852)return null;
  const i=[q.c,q.b,q.e,q.bx,...q.pos.flat(),...(q.rbPos?q.rbPos.flat():Array(8).fill(-1)),gp?1:0,gpOn?1:0,q.rbPos?1:0,par.rb===rbm?1:0,qidx];
  return {i,f};
}

/**
 * Transient of any supported netlist: circuits without diodes/MOSFETs/BJTs go to solveLinearTransient unchanged.
 * @param {string|object} input netlist text (with a .tran card or options.tran)
 * @param {object} [options] linear-transient options plus {maxNewton?:number, gmin?:number, dc?:object (solveNonlinearDC options of the initial operating point; default reltol 1e-9, vntol 1e-9, abstol 1e-14)}
 */
export function solveNonlinearTransient(input,options={}){
  if(typeof input!=='string'&&!(input&&typeof input.linearText==='string'&&input.tran))throw new TypeError('Expected netlist text or parseTransientNetlist() result');
  const {maxNewton=NONLINEAR_TRANSIENT_DEFAULTS.maxNewton,gmin=DIODE_DEFAULTS.gmin,dc={},...linearOptions}=options;
  if(!Number.isInteger(maxNewton)||maxNewton<2)throw new RangeError('options.maxNewton must be an integer >= 2');
  const opt=normalizeTransientOptions(linearOptions),fit=linearOptions.firstLineIsTitle??true;
  const parsed=typeof input==='string'?parseTransientNetlist(input,{firstLineIsTitle:fit,tran:linearOptions.tran,nonlinear:true}):input;
  const forcedText=t=>forceNodeVoltages(t,linearOptions.initialNodes,{firstLineIsTitle:parsed.firstLineIsTitle});   // .ic: nodes held in the t = 0 operating point
  const nlDc=parseNetlist(forcedText(parsed.linearText),{firstLineIsTitle:parsed.firstLineIsTitle});   // DC placeholders only (initial operating point)
  const nl=parseNetlist(parsed.linearText,{firstLineIsTitle:parsed.firstLineIsTitle,capacitivePattern:true});
  const softRecovery=nl.diodes.find(d=>d.vp>0);
  if(softRecovery)throw Object.assign(new Error(`Diode ${softRecovery.name} uses VP=${softRecovery.vp}; soft reverse recovery is not implemented in transient analysis`),{code:'NETLIST_UNSUPPORTED',lineNumber:softRecovery.lineNumber});
  for(const q of nl.bjts)assertBjtAnalysis(q,'tran');
  for(const m of nl.mosfets)assertFetAnalysis(m,'tran');
  if(!nl.diodes.length&&!nl.mosfets.length&&!nl.bjts.length&&!nl.switches.length&&!nl.behavioralSources.length)return solveLinearTransient(typeof input==='string'?input:parsed,linearOptions);

  const {tran}=parsed,{tstep,tstop,tstart,uic}=tran;
  const hmax=opt.hmax??Math.min(tran.tmax>0?tran.tmax:Infinity,(tstop-tstart)/50),hmin=opt.hmin??1e-12*tstop;
  if(hmin>hmax)throw new RangeError('options.hmin must be <= hmax');
  const linear=parseLinearNetlist(nl.linearText,{firstLineIsTitle:parsed.firstLineIsTitle});
  const preN=linear.nodes.length,preNodes=new Map(linear.nodes.map((n,i)=>[n.toLowerCase(),i])),branches=linear.components.filter(c=>['V','L','E','H'].includes(c.type)).map(c=>c.name),preBranches=new Map(branches.map((n,i)=>[n.toLowerCase(),i])),structuralEntries=[];
  const behaviorals=(nl.behavioralSources??[]).map(source=>{
    const ast=parseBehavioralExpression(source.expression),p=preNodes.get(source.p)??-1,n=preNodes.get(source.n)??-1,row=source.type==='E'?preN+preBranches.get(source.name.toLowerCase()):-1;
    for(const node of ast.nodes){const col=preNodes.get(node);if(col===undefined)continue;if(source.type==='E')structuralEntries.push([row,col]);else{if(p>=0)structuralEntries.push([p,col]);if(n>=0)structuralEntries.push([n,col]);}}
    return {...source,ast,p,n,row};
  });
  const sys=assembleParsedLinearNetlist(linear,{structuralEntries});
  const N=sys.nodes.length,size=N+sys.branches.length,nodeIdx=new Map(sys.nodes.map((n,i)=>[n.toLowerCase(),i])),brIdx=new Map(sys.branches.map((n,i)=>[n,N+i]));
  const {G,C}=sys,idx=name=>nodeIdx.get(String(name).toLowerCase())??-1;
  const at=(row,col)=>row>=0&&col>=0?find(G,col,row):-1;

  /* ---- devices: remove the placeholder stamps from the linear base values, keep the stamp positions ---- */
  const base=Float64Array.from(G.values);
  const subtract=(row,col,v)=>{if(row>=0&&col>=0){const k=find(G,col,row);if(k>=0)base[k]-=v;}};
  const stampRes=(a,b)=>{subtract(a,a,1);subtract(b,b,1);subtract(a,b,-1);subtract(b,a,-1);};
  const diodes=nl.diodes.map(d=>{
    const p=idx(d.anode),n=idx(d.cathode);stampRes(p,n);
    return {name:d.name,p,n,par:{diodeModel:d.diodeModel,vf:d.vf,ron:d.ron,vz:d.vz,Is:d.Is,n:d.n,isr:d.isr??0,nr:d.nr??DIODE_DEFAULTS.nr,Vt:DIODE_DEFAULTS.Vt,gmin,bv:d.bv??0,ibv:d.ibv??DIODE_DEFAULTS.ibv,nbv:d.nbv??DIODE_DEFAULTS.nbv},cap:{Is:d.Is,n:d.n,isr:d.isr??0,nr:d.nr??DIODE_DEFAULTS.nr,cjo:d.cjo,vj:d.vj,m:d.m,fc:d.fc,tt:d.tt},nVt:d.n*DIODE_DEFAULTS.Vt,nBVt:(d.nbv??DIODE_DEFAULTS.nbv)*DIODE_DEFAULTS.Vt,vcrit:junctionVcrit(d.Is,d.n,DIODE_DEFAULTS.Vt),bv:d.bv??0,vcritRev:(d.bv??0)>0?junctionVcrit(d.ibv??DIODE_DEFAULTS.ibv,d.nbv??DIODE_DEFAULTS.nbv,DIODE_DEFAULTS.Vt):undefined,
      pp:at(p,p),nn:at(n,n),pn:at(p,n),np:at(n,p)};
  });
  const fets=nl.mosfets.map(m=>{
    const d=idx(m.drain),g=idx(m.gate),s=idx(m.source),bk=idx(m.bulk);
    stampRes(d,s);subtract(d,g,1);subtract(d,s,-1);subtract(s,g,-1);subtract(s,s,1);
    if(m.placeholders.bulk)stampRes(bk,s);
    if(m.placeholders.gs)stampRes(g,s);if(m.placeholders.gd)stampRes(g,d);
    return {name:m.name,d,g,s,par:{type:m.type,vto:m.vto,kp:m.kp,lambda:m.lambda,w:m.w,l:m.l,fetModel:m.fetModel,labThreshold:m.labThreshold,labK:m.labK,gmin},cgs:m.cgs,cgd:m.cgd,
      dd:at(d,d),dg:at(d,g),ds:at(d,s),sd:at(s,d),sg:at(s,g),ss:at(s,s)};
  });
  const bjts=nl.bjts.map(q=>{
    const c=idx(q.collector),b=idx(q.base),e=idx(q.emitter),s=idx(q.substrate??q.collector),bx=idx(q.externalBase??q.base);
    for(const [a,b2] of [[b,e],[b,c],[c,e]])if(a!==b2)stampRes(a,b2);
    if(q.cjs>0&&q.placeholders.cs&&c!==s)stampRes(c,s);
    if(q.placeholders.rb){
      stampRes(bx,b);
      for(const ctl of [c,e]){subtract(bx,b,1);subtract(bx,ctl,-1);subtract(b,b,-1);subtract(b,ctl,1);}
    }
    const nodes=[c,b,e];
    const par={type:q.type,is:q.is,bf:q.bf,br:q.br,bjtModel:q.bjtModel,labTemperature:q.labTemperature,labVa:q.labVa,labIcbo:q.labIcbo,vaf:q.vaf??0,var:q.var??0,ikf:q.ikf??0,ikr:q.ikr??0,nf:q.nf??1,nr:q.nr??1,ise:q.ise??0,ne:q.ne??1,isc:q.isc??0,nc:q.nc??1,rb:q.rb??0,rbm:q.rbm??q.rb??0,irb:q.irb??0,gmin};
    return {name:q.name,c,b,e,s,bx,par,cap:{...par,cje:q.cje,vje:q.vje,mje:q.mje,cjc:q.cjc,vjc:q.vjc,mjc:q.mjc,cjs:q.cjs??0,vjs:q.vjs??0.75,mjs:q.mjs??0.33,tf:q.tf,tr:q.tr},
      vcrit:bjtVcrit(q.is,BJT_DEFAULTS.vt*(q.nf??1)),sign:q.type==='pnp'?-1:1,pos:nodes.map(r=>nodes.map(col=>at(r,col))),rbPos:q.placeholders.rb?[bx,b].map(r=>[bx,b,c,e].map(col=>at(r,col))):null};
  });
  const switches=nl.switches.map(w=>{
    const p=idx(w.p),n=idx(w.n),cp=idx(w.cp),cn=idx(w.cn);
    stampRes(p,n);subtract(p,cp,1);subtract(p,cn,-1);subtract(n,cp,-1);subtract(n,cn,1);
    return {name:w.name,p,n,cp,cn,par:{...w},pp:at(p,p),pn:at(p,n),np:at(n,p),nn:at(n,n),pcp:at(p,cp),pcn:at(p,cn),ncp:at(n,cp),ncn:at(n,cn)};
  });
  const behavioralDevices=behaviorals.map(source=>({...source,p:source.p<0?-1:idx(sys.nodes[source.p]),n:source.n<0?-1:idx(sys.nodes[source.n])}));
  const volt=(x,i)=>i<0?0:x[i];
  const behaviorState=x=>behavioralDevices.map(source=>({source,...source.ast.evaluate(name=>{const i=idx(name);return volt(x,i);})}));
  const gpTerminalCharge=(q,vbe,vbc)=>{
    const e=bjtCharges(vbe,vbc,q.cap),{qbe,qbc,cbe,cbeBc,cbc}=e;
    // Terminal order is collector, base, emitter. The row/column sums are zero,
    // so the charge Jacobian conserves charge and is invariant to common-mode voltage.
    return {
      charge:[-qbc,qbe+qbc,-qbe],
      jacobian:[
        [cbc,-cbc,0],
        [-cbeBc-cbc,cbe+cbeBc+cbc,-cbe],
        [cbeBc,-cbe-cbeBc,cbe],
      ],
    };
  };

  /* ---- device capacitor elements: (a,b) nodes, charge q(v) and capacitance c(v) of the voltage v = V(a) - V(b) ---- */
  const caps=[];
  const gpBjts=[];
  diodes.forEach((d,k)=>caps.push({a:d.p,b:d.n,eval:v=>diodeCharge(v,d.cap),src:{kind:'d',k}}));
  fets.forEach((f,k)=>{
    if(f.cgs>0)caps.push({a:f.g,b:f.s,eval:v=>({q:f.cgs*v,c:f.cgs}),cval:f.cgs,src:{kind:'x'}});
    if(f.cgd>0)caps.push({a:f.g,b:f.d,eval:v=>({q:f.cgd*v,c:f.cgd}),cval:f.cgd,src:{kind:'x'}});
  });
  bjts.forEach((q,k)=>{
    if(q.par.bjtModel==='laboratory')return; // laboratory model has no charge storage
    if(hasGummelPoon(q.par))gpBjts.push(q);
    else{
      caps.push({a:q.b,b:q.e,eval:v=>{const r=bjtCharges(v,0,q.cap);return {q:r.qbe,c:r.cbe};},src:{kind:'be',k}});
      caps.push({a:q.b,b:q.c,eval:v=>{const r=bjtCharges(0,v,q.cap);return {q:r.qbc,c:r.cbc};},src:{kind:'bc',k}});
    }
    if(q.cap.cjs>0)caps.push({a:q.c,b:q.s,eval:v=>{const sign=q.sign,r=bjtSubstrateCharge(sign*v,{cj0:q.cap.cjs,vj:q.cap.vjs,m:q.cap.mjs});return {q:sign*r.q,c:r.c};},src:{kind:'x'}});
  });
  // the pattern positions of a capacitor stamp (a,b) live in G (placeholders cover every device node pair); capacitors between two device
  // nodes always find them: diode a-k, MOSFET g-s / g-d (G__ placeholder), BJT b-e / b-c.
  for(const cp of caps){cp.aa=at(cp.a,cp.a);cp.bb=at(cp.b,cp.b);cp.ab=at(cp.a,cp.b);cp.ba=at(cp.b,cp.a);}

  // initial state
  let x0,initial;
  // tighter than the DC default (reltol 1e-3 stops Newton early): the transient must start from a true equilibrium, otherwise it drifts
  const dcOpt={reltol:1e-9,vntol:1e-9,abstol:1e-14,...dc,firstLineIsTitle:parsed.firstLineIsTitle};
  const initialOp=text=>{
    let r,strictError;
    try{r=solveNonlinearDC(text,{...dcOpt,gmin,nodeset:linearOptions.nodeset});}
    catch(err){if(err.code!=='BJT_GP_DOMAIN')throw err;strictError=err;}
    // Behavioral macros can have several valid DC branches. If Newton from
    // zero converges to none, use the existing source/gmin homotopy before
    // reporting the transient as unsupported.
    if(!r?.converged&&nl.behavioralSources.length&&!Object.hasOwn(dc,'sourceStepping')){
      const retry=solveNonlinearDC(text,{...dcOpt,gminStepping:true,sourceStepping:true,gmin,nodeset:linearOptions.nodeset});
      if(retry.converged)r=retry;
    }
    // Large GP circuits with intrinsic series nodes can stall the strict dx test at the
    // sparse factorization noise floor. Retry only when the caller did not set tolerances,
    // and accept the relaxed step test only with a small unscaled MNA residual.
    if(!r?.converged&&nl.bjts.some(q=>q.rb>0||q.rc>0||q.re>0)&&!['reltol','vntol','abstol'].some(k=>Object.hasOwn(dc,k))){
      const retry=solveNonlinearDC(text,{...dcOpt,reltol:1e-5,vntol:1e-6,abstol:1e-12,gminStepping:true,sourceStepping:true,gmin,nodeset:linearOptions.nodeset});
      if(retry.converged&&retry.maxKclResidual<=1e-9&&retry.maxVoltageConstraintResidual<=1e-9)r=retry;
    }
    if(!r&&strictError)throw strictError;
    return r;
  };
  if(!uic){
    const r=initialOp(nlDc);
    if(!r.converged)throw Object.assign(new Error(`The initial operating point did not converge (${r.reason}); use UIC or fix the bias`),{code:'TRAN_OP_NOT_CONVERGED'});
    x0=new Float64Array(size);for(const [n,i] of nodeIdx)x0[i]=r.nodeVoltages[n];for(const [n,i] of brIdx)x0[i]=r.branchCurrents[n];initial='dc-op';
  }else{
    const u=initialOp(forcedText(parsed.uicText));
    if(!u.converged)throw Object.assign(new Error(`The UIC operating point did not converge (${u.reason})`),{code:'TRAN_OP_NOT_CONVERGED'});
    x0=new Float64Array(size);for(const [n,i] of nodeIdx)x0[i]=u.nodeVoltages[n];
    for(const [n,i] of brIdx)x0[i]=parsed.ics[n]?parsed.ics[n].value:u.branchCurrents[n];
    initial='uic';
  }

  // time-varying right-hand side
  const gi=n=>n==='0'?-1:nodeIdx.get(String(n).toLowerCase());
  const srcs=parsed.sources.map(s=>{
    const e=[];if(s.type==='V')e.push([brIdx.get(s.name),1]);
    else{const p=gi(s.from),q=gi(s.to);if(p>=0)e.push([p,-1]);if(q>=0)e.push([q,1]);}
    return {wave:s.wave,e,w0:evalWaveform(s.wave,0)};
  });
  const bAt=t=>{const b=Float64Array.from(sys.b);for(const s of srcs){const d=evalWaveform(s.wave,t)-s.w0;if(d!==0)for(const [i,c] of s.e)b[i]+=c*d;}return b;};
  let hard=[];const maxBp=Math.min(opt.maxSteps,1e6);let bpOverflow=false;
  for(const s of srcs){const b=waveformBreakpoints(s.wave,tstop,maxBp);if(b===null){bpOverflow=true;break;}hard.push(...b);if(hard.length>maxBp){bpOverflow=true;break;}}
  const tolT=Math.max(hmin,1e-9*tstep);
  hard.sort((a,b)=>a-b);hard=hard.filter((t,i)=>i===0||t-hard[i-1]>tolT);
  let hSin=Infinity;for(const s of srcs)if(s.wave.kind==='SIN')hSin=Math.min(hSin,1/(20*s.wave.freq));

  const stats={accepted:0,rejected:0,factorizations:0,restarts:0,newtonIterations:0,newtonFailures:0};
  const time=[],xs=[];
  const baseResult={converged:false,reason:'',method:opt.method,tran,initial,breakpoints:hard.slice(),stats,devices:{diodes:diodes.length,mosfets:fets.length,bjts:bjts.length,switches:switches.length}};
  const finish=(converged,reason,x)=>{
    const nodeVoltages={'0':new Float64Array(time.length)},branchCurrents={};
    sys.nodes.forEach((n,i)=>{nodeVoltages[n]=storedColumn(xs,i);});
    sys.branches.forEach((n,i)=>{branchCurrents[n]=storedColumn(xs,N+i);});
    return {...baseResult,converged,reason,time,nodes:sys.nodes.slice(),nodeVoltages,branchCurrents,x};
  };
  if(bpOverflow)return finish(false,'max-steps',x0);

  /* ---- device state evaluation at a solution vector ---- */
  const junctions=x=>{
    const vs=new Float64Array(diodes.length),fs=new Float64Array(2*fets.length),bs=new Float64Array(2*bjts.length);
    for(let k=0;k<diodes.length;k++){const d=diodes[k];vs[k]=volt(x,d.p)-volt(x,d.n);}
    for(let k=0;k<fets.length;k++){const f=fets[k];fs[2*k]=volt(x,f.g)-volt(x,f.s);fs[2*k+1]=volt(x,f.d)-volt(x,f.s);}
    for(let k=0;k<bjts.length;k++){const q=bjts[k];bs[2*k]=volt(x,q.b)-volt(x,q.e);bs[2*k+1]=volt(x,q.b)-volt(x,q.c);}
    return {vs,fs,bs};
  };
  // limited junction voltages of the next Newton iterate (reused by every iteration of every step)
  const vsn=new Float64Array(diodes.length),fsn=new Float64Array(2*fets.length),bsn=new Float64Array(2*bjts.length);
  /** static nonlinear node currents at x (KCL contributions of the devices) */
  const staticCurrents=x=>{
    const f=new Float64Array(size);
    for(const d of diodes){const i=diodeEval(volt(x,d.p)-volt(x,d.n),d.par).i;if(d.p>=0)f[d.p]+=i;if(d.n>=0)f[d.n]-=i;}
    for(const m of fets){const e=mosfetEval(volt(x,m.g)-volt(x,m.s),volt(x,m.d)-volt(x,m.s),m.par);if(m.d>=0)f[m.d]+=e.id;if(m.s>=0)f[m.s]-=e.id;}
    for(const q of bjts){const vbe=volt(x,q.b)-volt(x,q.e),vbc=volt(x,q.b)-volt(x,q.c),e=bjtEval(vbe,vbc,q.par);if(q.c>=0)f[q.c]+=e.ic;if(q.b>=0)f[q.b]+=e.ib;if(q.e>=0)f[q.e]+=e.ie;
      if(q.rbPos){const i=(volt(x,q.bx)-volt(x,q.b))/bjtBaseResistance(vbe,vbc,q.par).r;if(q.bx>=0)f[q.bx]+=i;if(q.b>=0)f[q.b]-=i;}}
    for(const w of switches){const i=switchEval(volt(x,w.cp)-volt(x,w.cn),w.par).g*(volt(x,w.p)-volt(x,w.n));if(w.p>=0)f[w.p]+=i;if(w.n>=0)f[w.n]-=i;}
    for(const {source,value} of behaviorState(x)){if(source.type==='G'){if(source.p>=0)f[source.p]+=value;if(source.n>=0)f[source.n]-=value;}else f[source.row]-=value;}
    return f;
  };
  const capCharges=x=>caps.map(cp=>cp.eval(volt(x,cp.a)-volt(x,cp.b)).q);
  const gpChargeStates=x=>gpBjts.map(q=>gpTerminalCharge(q,volt(x,q.b)-volt(x,q.e),volt(x,q.b)-volt(x,q.c)));

  /* ---- floating groups: nodes with no conducting path (R, L, V, ... but not diodes, transistors or capacitors) to ground. Behind devices that are off
     (a bridge rectifier fed by a floating source) their common-mode voltage is fixed only by GMIN across the junctions (1e-12 S): Newton then
     scatters between solutions and cannot converge. A shunt to ground on those nodes only (options.gshunt, 1 GOhm by default) fixes it
     without touching the circuits that have a ground path. ---- */
  const floatingNodes=new Uint8Array(N);
  {
    const gshunt=options.gshunt??1e-9;
    if(gshunt>0){
      const {colPtr,rowIndex}=G,parent=Int32Array.from({length:size},(_,i)=>i),sum=new Float64Array(size),big=new Float64Array(size);
      const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
      for(let j=0;j<size;j++)for(let q=colPtr[j];q<colPtr[j+1];q++){
        const i=rowIndex[q],v=base[q];if(v===0)continue;
        if(i!==j)parent[root(i)]=root(j);
        if(j<N)sum[i]+=v;
        big[i]=Math.max(big[i],Math.abs(v));
      }
      const grounded=new Uint8Array(size);
      for(let i=0;i<size;i++)if(Math.abs(sum[i])>1e-6*big[i])grounded[root(i)]=1;   // a row that does not sum to zero is tied to ground
      for(let i=0;i<N;i++){
        if(grounded[root(i)]||big[i]===0)continue;
        const k=at(i,i);if(k>=0){base[k]+=gshunt;floatingNodes[i]=1;}
      }
    }
  }

  const vals=new Float64Array(base.length),Cv=C.values;
  let fact=null;   // initialize after the full behavioral Jacobian has been stamped
  const prodC=x=>{const y=new Float64Array(size);matvecAdd(C,x,y);return y;};
  const prodG=x=>{const y=new Float64Array(size);matvecAdd({...G,values:base},x,y);return y;};

  /* ---- WebAssembly Newton loop (docs/WASM-KERNELS.md, phase 5a): circuits with only linear elements and diodes without device
     capacitances. Everything else, a bail-out of the kernel (non-finite values, which JavaScript reports as errors) and the
     full factorizations run in JavaScript; results are identical to the JavaScript loop. ---- */
  let kernel;   // undefined: not decided yet; null: this circuit runs in JavaScript
  const openKernel=()=>{
    if(!activeKernels()||behavioralDevices.length)return null;
    const rows=[];
    for(const d of diodes){const r=kernelDiodeRow(d);if(r===null)return null;rows.push(r);}
    const fetRows=[],fetCaps=[];
    for(const m of fets){
      const r=kernelFetRow(m);if(r===null)return null;fetRows.push(r);
    }
    for(const cp of caps)if(cp.src.kind==='x'){   // without BJTs these are the gate capacitances (constant q = c v)
      if(!(typeof cp.cval==='number'&&Number.isFinite(cp.cval)))return null;
      fetCaps.push({i:[cp.a,cp.b,cp.aa,cp.bb,cp.ab,cp.ba],c:cp.cval});
    }
    const bjtRows=[];
    for(let k=0;k<bjts.length;k++){const r=kernelBjtRow(bjts[k],k,caps);if(r===null)return null;bjtRows.push(r);}
    const sws=[];
    for(const w of switches){const r=kernelSwitchRow(w);if(r===null)return null;sws.push(r);}
    const session=createSparseKernelSession({...G,values:base});
    if(session===null)return null;
    try{
      const newton=activeKernels().spiceNewton({n:size,nodes:N,nnz:base.length,maxNewton,base,cv:C.values,diodes:rows,switches:sws,fets:fetRows,fetCaps,bjts:bjtRows,nq:caps.length,vntol:opt.vntol,abstol:opt.abstol,reltol:opt.reltol,mirror:session.mirror,sync:v=>session.sync(v)});
      return {step:newton.step,dispose(){newton.dispose();session.dispose();}};
    }catch{session.dispose();return null;}
  };
  function newtonStep(st,tNew,h,kind,bNew){
    if(kernel===undefined)kernel=openKernel();
    if(kernel!==null){
      const r=kernel.step({x:st.x,Cx:st.Cx,b:st.b,bNew,Gx:st.Gx,fnl:st.fnl,alpha:kind==='be'?1/h:2/h,trap:kind==='trap',q:st.q});
      if(r.status!=='bailout'){
        stats.newtonIterations+=r.iterations;stats.factorizations+=r.factorizations;
        if(r.status==='converged')return {ok:true,x:r.x};
        if(r.status==='newton')return {ok:false,reason:'newton'};
        return {ok:false,reason:/nonfinite|non-finite/i.test(r.error.message)?'non-finite':'singular'};
      }
    }
    return newtonStepJs(st,tNew,h,kind,bNew);
  }

  /** One implicit step from state `st` to time tNew with step h; returns {ok,x,reason}. */
  function newtonStepJs(st,tNew,h,kind,bNew){
    const alpha=kind==='be'?1/h:2/h;
    let x=Float64Array.from(st.x);
    const lim=junctions(x),vs=lim.vs,fs=lim.fs,bs=lim.bs;
    const rhs=new Float64Array(size),constBase=new Float64Array(size);
    // terms that do not depend on the iterate: b(t'), alpha C x_n, and for trap b_n - G x_n - i_nl(x_n)
    for(let i=0;i<size;i++)constBase[i]=bNew[i]+alpha*st.Cx[i];
    if(kind==='trap')for(let i=0;i<size;i++)constBase[i]+=st.b[i]-st.Gx[i]-st.fnl[i];
    for(let iter=1;iter<=maxNewton;iter++){
      stats.newtonIterations++;
      vals.set(base);for(let k=0;k<vals.length;k++)vals[k]+=alpha*Cv[k];
      rhs.set(constBase);
      diodes.forEach((d,k)=>{
        const e=diodeEval(vs[k],d.par),ieq=e.i-e.g*vs[k];
        if(d.pp>=0)vals[d.pp]+=e.g;if(d.nn>=0)vals[d.nn]+=e.g;if(d.pn>=0)vals[d.pn]-=e.g;if(d.np>=0)vals[d.np]-=e.g;
        if(d.p>=0)rhs[d.p]-=ieq;if(d.n>=0)rhs[d.n]+=ieq;
      });
      fets.forEach((f,k)=>{
        const e=mosfetEval(fs[2*k],fs[2*k+1],f.par),ieq=e.id-e.gm*fs[2*k]-e.gds*fs[2*k+1],gs=e.gm+e.gds;
        if(f.dd>=0)vals[f.dd]+=e.gds;if(f.dg>=0)vals[f.dg]+=e.gm;if(f.ds>=0)vals[f.ds]-=gs;
        if(f.sd>=0)vals[f.sd]-=e.gds;if(f.sg>=0)vals[f.sg]-=e.gm;if(f.ss>=0)vals[f.ss]+=gs;
        if(f.d>=0)rhs[f.d]-=ieq;if(f.s>=0)rhs[f.s]+=ieq;
      });
      switches.forEach(w=>{   // switch: i = g(vc) v linearised at the previous iterate (no limiting: the conductance is a smooth function of the control voltage)
        const v0=volt(x,w.p)-volt(x,w.n),vc0=volt(x,w.cp)-volt(x,w.cn),e=switchEval(vc0,w.par),gc=e.dg*v0,ieq=-gc*vc0;
        if(w.pp>=0)vals[w.pp]+=e.g;if(w.pn>=0)vals[w.pn]-=e.g;if(w.np>=0)vals[w.np]-=e.g;if(w.nn>=0)vals[w.nn]+=e.g;
        if(w.pcp>=0)vals[w.pcp]+=gc;if(w.pcn>=0)vals[w.pcn]-=gc;if(w.ncp>=0)vals[w.ncp]-=gc;if(w.ncn>=0)vals[w.ncn]+=gc;
        if(w.p>=0)rhs[w.p]-=ieq;if(w.n>=0)rhs[w.n]+=ieq;
      });
      for(const {source,value,derivatives} of behaviorState(x)){
        let jv=0;for(const [node,g] of derivatives){const col=idx(node);if(col>=0)jv+=g*x[col];}
        if(source.type==='G'){
          const ieq=value-jv;
          for(const [node,g] of derivatives){const col=idx(node);if(col<0)continue;const a=source.p>=0?at(source.p,col):-1,b2=source.n>=0?at(source.n,col):-1;if(a>=0)vals[a]+=g;if(b2>=0)vals[b2]-=g;}
          if(source.p>=0)rhs[source.p]-=ieq;if(source.n>=0)rhs[source.n]+=ieq;
        }else{
          for(const [node,g] of derivatives){const col=idx(node),a=col>=0?at(source.row,col):-1;if(a>=0)vals[a]-=g;}
          rhs[source.row]+=value-jv;
        }
      }
      bjts.forEach((q,k)=>{
        const vbe=bs[2*k],vbc=bs[2*k+1],e=bjtEval(vbe,vbc,q.par);
        const I=[e.ic,e.ib,e.ie],dBe=[e.dIcDvbe,e.dIbDvbe,-(e.dIcDvbe+e.dIbDvbe)],dBc=[e.dIcDvbc,e.dIbDvbc,-(e.dIcDvbc+e.dIbDvbc)],nodes=[q.c,q.b,q.e];
        for(let r=0;r<3;r++){
          const ieq=I[r]-dBe[r]*vbe-dBc[r]*vbc,row=q.pos[r];
          if(row[0]>=0)vals[row[0]]+=-dBc[r];if(row[1]>=0)vals[row[1]]+=dBe[r]+dBc[r];if(row[2]>=0)vals[row[2]]+=-dBe[r];
          if(nodes[r]>=0)rhs[nodes[r]]-=ieq;
        }
        if(q.rbPos){
          const u=volt(x,q.bx)-volt(x,q.b),{r,dRdVbe,dRdVbc}=bjtBaseResistance(vbe,vbc,q.par),i=u/r,g=1/r,a=-u*dRdVbe/(r*r),b2=-u*dRdVbc/(r*r);
          const deriv=[g,-g+a+b2,-b2,-a],ieq=i-g*u-a*vbe-b2*vbc;
          for(let row=0;row<2;row++){
            for(let col=0;col<4;col++)if(q.rbPos[row][col]>=0)vals[q.rbPos[row][col]]+=(row===0?1:-1)*deriv[col];
            const node=row===0?q.bx:q.b;if(node>=0)rhs[node]-=(row===0?1:-1)*ieq;
          }
        }
      });
      gpBjts.forEach((q,k)=>{
        const vbe=bs[2*bjts.indexOf(q)],vbc=bs[2*bjts.indexOf(q)+1],e=gpTerminalCharge(q,vbe,vbc),nodes=[q.c,q.b,q.e],v=[0,vbc,vbc-vbe];
        for(let r=0;r<3;r++){
          const row=q.pos[r];let jv=0;
          for(let c=0;c<3;c++){
            const jac=e.jacobian[r][c];jv+=jac*v[c];
            if(row[c]>=0)vals[row[c]]+=alpha*jac;
          }
          if(nodes[r]>=0)rhs[nodes[r]]-=alpha*(e.charge[r]-jv-st.qgp[k].charge[r]);
        }
      });
      // device capacitors linearised at the (limited) junction voltages of this iteration; MOSFET gate capacitances at the iterate
      caps.forEach((cp,j)=>{
        let v0;
        if(cp.src.kind==='d')v0=vs[cp.src.k];else if(cp.src.kind==='be')v0=bs[2*cp.src.k];else if(cp.src.kind==='bc')v0=bs[2*cp.src.k+1];else v0=volt(x,cp.a)-volt(x,cp.b);
        const e=cp.eval(v0),g=alpha*e.c,k0=alpha*(e.q-e.c*v0-st.q[j]);
        if(cp.aa>=0)vals[cp.aa]+=g;if(cp.bb>=0)vals[cp.bb]+=g;if(cp.ab>=0)vals[cp.ab]-=g;if(cp.ba>=0)vals[cp.ba]-=g;
        if(cp.a>=0)rhs[cp.a]-=k0;if(cp.b>=0)rhs[cp.b]+=k0;
      });
      let xn;
      try{if(fact)fact.refactor(vals);else fact=createSparseFactorization({...G,values:vals});stats.factorizations++;xn=fact.solve(rhs);}
      catch(err){return {ok:false,reason:/nonfinite|non-finite/i.test(err.message)?'non-finite':'singular'};}
      let limited=false,ok=iter>1,maxDx=0;
      for(let k=0;k<diodes.length;k++){
        const d=diodes[k],v=volt(xn,d.p)-volt(xn,d.n);
        if(d.par.diodeModel==='simple'){vsn[k]=v;continue;}
        const r=limitDiodeVoltage(v,vs[k],d);vsn[k]=r.v;if(r.limited)limited=true;
      }
      fets.forEach((f,k)=>{
        const a=limitFetVoltage(volt(xn,f.g)-volt(xn,f.s),fs[2*k]),b2=limitFetVoltage(volt(xn,f.d)-volt(xn,f.s),fs[2*k+1]);
        fsn[2*k]=a.v;fsn[2*k+1]=b2.v;if(a.limited||b2.limited)limited=true;
      });
      bjts.forEach((q,k)=>{
        const p=q.sign,a=limitJunction(p*(volt(xn,q.b)-volt(xn,q.e)),p*bs[2*k],BJT_DEFAULTS.vt,q.vcrit),b2=limitJunction(p*(volt(xn,q.b)-volt(xn,q.c)),p*bs[2*k+1],BJT_DEFAULTS.vt,q.vcrit);
        let be=a.v,bc=b2.v;
        if(hasGummelPoon(q.par)&&!bjtBiasInDomain(p*be,p*bc,q.par)){
          let factor=1;
          for(let j=0;j<60&&!bjtBiasInDomain(p*be,p*bc,q.par);j++){
            factor*=0.5;be=bs[2*k]+factor*(a.v-bs[2*k]);bc=bs[2*k+1]+factor*(b2.v-bs[2*k+1]);
          }
          if(!bjtBiasInDomain(p*be,p*bc,q.par))throw Object.assign(new RangeError('BJT Newton could not retain the Gummel-Poon charge domain'),{code:'BJT_GP_DOMAIN'});
          limited=true;
        }
        bsn[2*k]=p*be;bsn[2*k+1]=p*bc;if(a.limited||b2.limited)limited=true;
      });
      for(let i=0;i<size;i++){
        const dx=Math.abs(xn[i]-x[i]);maxDx=Math.max(maxDx,dx);
        if(!(dx<=(i<N?opt.vntol:opt.abstol)+opt.reltol*Math.abs(xn[i])))ok=false;
      }
      x=xn;vs.set(vsn);fs.set(fsn);bs.set(bsn);
      if(!Number.isFinite(maxDx))return {ok:false,reason:'non-finite'};
      if(ok&&!limited)return {ok:true,x};
    }
    return {ok:false,reason:'newton'};
  }

  // LTE columns: node voltages and inductor currents
  const lte=[],lteTol=[];
  // A node of a floating group (shunted above) without a storage element is not controlled: when it is poorly determined (the common mode of a
  // floating source behind diodes that are off) its tiny Newton scatter is not a time-integration error and would shrink the step to nothing.
  // Every other node is controlled as before.
  const dynamic=new Uint8Array(N);
  {const {colPtr,rowIndex,values}=C;for(let j=0;j<colPtr.length-1;j++)for(let p=colPtr[j];p<colPtr[j+1];p++)if(values[p]!==0&&rowIndex[p]<N)dynamic[rowIndex[p]]=1;}
  for(const cp of caps){
    if(cp.src.kind==='d'){const q=diodes[cp.src.k].cap;if(!(q.cjo>0||q.tt>0))continue;}   // a diode without junction capacitance or transit time stores nothing
    if(cp.a>=0&&cp.a<N)dynamic[cp.a]=1;if(cp.b>=0&&cp.b<N)dynamic[cp.b]=1;
  }
  for(let i=0;i<N;i++){if(/^__eevl_.+_junction$/.test(sys.nodes[i])||(floatingNodes[i]&&!dynamic[i]))continue;lte.push(i);lteTol.push(opt.vntol);}
  for(const c of sys.components)if(c.type==='L'){lte.push(brIdx.get(c.name));lteTol.push(opt.abstol);}
  const errNorm=(est,xNew,xOld)=>{let m=0;for(let k=0;k<lte.length;k++){const j=lte[k],e=Math.abs(est(j))/(opt.trtol*(opt.reltol*Math.max(Math.abs(xNew[j]),Math.abs(xOld[j]))+lteTol[k]));if(!(e<=m))m=Number.isNaN(e)?Infinity:e;}return m;};

  const hStart=Math.min(hmax,tstep)/10;
  let t=0,x=x0,hctrl=hStart,hi=0,hist=[{t,x}],m=1;
  let st={x,Cx:prodC(x),Gx:prodG(x),b:bAt(0),fnl:staticCurrents(x),q:capCharges(x),qgp:gpChargeStates(x)};
  const store=()=>{if(t>=tstart-tolT){time.push(t);xs.push(Float64Array.from(x));}};
  store();
  let attempts=0;
  try{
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
      const r=newtonStep(st,tNew,h,kind,bNew);
      if(!r.ok){
        if(r.reason==='non-finite')return finish(false,'non-finite',x);
        stats.newtonFailures++;stats.rejected++;
        hctrl=Math.min(hctrl,h)/4;
        if(opt.fixedStep||hctrl<hmin)return finish(false,r.reason==='newton'?'newton-failed':r.reason,x);
        continue;
      }
      const xNew=r.x;
      let err=0,haveEst=false;
      if(!opt.fixedStep){
        if(kind==='be'&&m>=2){
          const [p1,p2]=[hist.at(-1),hist.at(-2)];
          err=errNorm(j=>{const f01=(xNew[j]-p1.x[j])/(tNew-p1.t),f12=(p1.x[j]-p2.x[j])/(p1.t-p2.t);return h*h*(f01-f12)/(tNew-p2.t);},xNew,x);haveEst=true;
        }else if(kind==='trap'&&m>=3){
          const p1=hist.at(-1),p2=hist.at(-2),p3=hist.at(-3);
          err=errNorm(j=>{
            const f01=(xNew[j]-p1.x[j])/(tNew-p1.t),f12=(p1.x[j]-p2.x[j])/(p1.t-p2.t),f23=(p2.x[j]-p3.x[j])/(p2.t-p3.t);
            const g0=(f01-f12)/(tNew-p2.t),g1=(f12-f23)/(p1.t-p3.t);
            return 0.5*h*h*h*(g0-g1)/(tNew-p3.t);},xNew,x);haveEst=true;
        }
      }
      const order=kind==='be'?1:2;
      if(haveEst&&err>1){
        stats.rejected++;
        const f=Number.isFinite(err)?Math.max(0.1,0.9*Math.pow(err,-1/(order+1))):0.1;
        hctrl=Math.min(hctrl,h)*Math.min(f,0.9);
        if(hctrl<hmin)return finish(false,'timestep-too-small',x);
        continue;
      }
      stats.accepted++;
      if(!opt.fixedStep){
        const f=haveEst?Math.min(2,0.9*Math.pow(Math.max(err,1e-12),-1/(order+1))):2;
        if(h<hctrl){hctrl=f>=1?Math.max(hctrl,h*f):Math.min(hctrl,h*f);}
        else if(!(f>=0.85&&f<1.3))hctrl=h*f;
        hctrl=Math.min(hctrl,hmax);
      }
      const qNew=capCharges(xNew),qNewGp=gpChargeStates(xNew);
      t=landing?target:tNew;x=xNew;
      hist.push({t,x});if(hist.length>3)hist.shift();m++;
      store();
      if(landing&&isHard&&hi<hard.length&&Math.abs(hard[hi]-t)<=tolT){hi++;hist=[{t,x}];m=1;stats.restarts++;hctrl=hStart;}
      st={x,Cx:prodC(x),Gx:prodG(x),b:bNew,fnl:staticCurrents(x),q:qNew,qgp:qNewGp};
    }
  }catch(error){
    if(error&&/singular|nonfinite|non-finite|pivot/i.test(error.message))return finish(false,/nonfinite|non-finite/i.test(error.message)?'non-finite':'singular',x);
    throw error;
  }finally{if(kernel)kernel.dispose();}
  return finish(true,'converged',x);
}
