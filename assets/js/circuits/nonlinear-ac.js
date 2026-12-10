/**
 * Small-signal AC of circuits with diodes, MOSFETs and BJTs: the operating point is solved first (solveNonlinearDC), every device is
 * replaced by its linearisation at that point and the resulting LINEAR netlist goes through solveLinearAC.
 * Written from the textbook small-signal equations; no third-party simulator source was consulted.
 *
 *   diode  (a -> k):  conductance g = di/dv (+ depletion/diffusion capacitance cj(v) + tt g across a-k)
 *   MOSFET (d g s):   id = gm vgs + gds vds  ->  G d s g s gm, G d s d s gds; constant cgs (g-s) and cgd (g-d)
 *   BJT    (c b e):   ic = a vbe + b vbc,  ib = c vbe + d vbc  (vbe = Vb-Ve, vbc = Vb-Vc, partials of bjtEval) ->
 *                     G c e b e a, G c e b c b, G b e b e c, G b e b c d;
 *                     capacitances b-e: cje(vbe) + tf gf, b-c: cjc(vbc) + tr gr (gf, gr = diffusion conductances)
 *   behavioral E/G VALUE={f}: analytic ∂f/∂V(k) of the expression at the operating point (behavioralSmallSignal below); a source that
 *                     is not differentiable there (branch boundary) is refused with AC_BEHAVIORAL_NONDIFFERENTIABLE
 * The linear netlist is the parsed linearText of the nonlinear netlist without the placeholder cards (R__*, G__*), plus the cards above
 * (names G__ss_*, C__ss_*, reserved prefix) and, for behavioral E sources, extra G entries passed to solveLinearAC (extraStamps).
 * A netlist without nonlinear devices or behavioral sources is passed unchanged to solveLinearAC.
 */
import {parseNetlist} from './nonlinear-netlist.js';
import {parseBehavioralExpression} from './behavioral-expression.js';
import {solveNonlinearDC} from './nonlinear-dc.js';
import {solveLinearAC} from './linear-ac.js';
import {bjtEval,BJT_DEFAULTS,assertBjtAnalysis} from './bjt-model.js';
import {assertFetAnalysis} from './mosfet-model.js';
import {depletion} from './device-charge.js';
import {DIODE_DEFAULTS} from './diode-model.js';
import {switchEval} from './switch-model.js';

function fail(code,message,extra){throw Object.assign(new Error(message),{code,...extra});}
const num=v=>String(v);

/** @returns {{cards:string[],devices:object[]}} linear cards and per-device small-signal data at the operating point */
export function smallSignalCards(parsed,op,gmin=DIODE_DEFAULTS.gmin){
  for(const q of parsed.bjts)assertBjtAnalysis(q,'ac');
  for(const m of parsed.mosfets)assertFetAnalysis(m,'ac');
  const cards=[],devices=[];
  const g=(name,a,b,ca,cb,val)=>{if(val!==0&&Number.isFinite(val))cards.push(`G__ss_${name} ${a} ${b} ${ca} ${cb} ${num(val)}`);};
  const cap=(name,a,b,val)=>{if(val>0&&Number.isFinite(val))cards.push(`C__ss_${name} ${a} ${b} ${num(val)}`);};
  const opDiode=new Map(op.diodes.map(d=>[d.name,d])),opFet=new Map(op.mosfets.map(d=>[d.name,d])),opBjt=new Map(op.bjts.map(d=>[d.name,d]));
  for(const d of parsed.diodes){
    const o=opDiode.get(d.name),dep=depletion(o.v,{cj0:d.cjo,vj:d.vj,m:d.m,fc:d.fc}),gd=Math.max(o.g-gmin,0),c=dep.c+d.tt*gd;
    g(`${d.name}`,d.anode,d.cathode,d.anode,d.cathode,o.g);cap(`${d.name}`,d.anode,d.cathode,c);
    devices.push({name:d.name,type:'diode',g:o.g,c});
  }
  for(const m of parsed.mosfets){
    const o=opFet.get(m.name);
    g(`${m.name}_gm`,m.drain,m.source,m.gate,m.source,o.gm);g(`${m.name}_gds`,m.drain,m.source,m.drain,m.source,o.gds);
    cap(`${m.name}_gs`,m.gate,m.source,m.cgs);cap(`${m.name}_gd`,m.gate,m.drain,m.cgd);
    devices.push({name:m.name,type:'mosfet',gm:o.gm,gds:o.gds,cgs:m.cgs,cgd:m.cgd});
  }
  const opSw=new Map((op.switches??[]).map(d=>[d.name,d]));
  for(const w of parsed.switches??[]){   // i = g(vc) v  ->  di = g dv + (dg/dvc) v0 dvc
    const o=opSw.get(w.name),e=switchEval(o.vc,w),gc=e.dg*o.v;
    g(`${w.name}_g`,w.p,w.n,w.p,w.n,e.g);g(`${w.name}_c`,w.p,w.n,w.cp,w.cn,gc);
    devices.push({name:w.name,type:'switch',g:e.g,gc,state:e.s});
  }
  for(const q of parsed.bjts){
    const o=opBjt.get(q.name),p=q.type==='pnp'?-1:1,e=bjtEval(o.vbe,o.vbc,{type:q.type,is:q.is,bf:q.bf,br:q.br,bjtModel:q.bjtModel,labTemperature:q.labTemperature,labVa:q.labVa,labIcbo:q.labIcbo,gmin});
    const gf=e.dIcDvbe,gr=Math.max((-e.dIcDvbc-gmin)/(1+1/q.br),0);
    const cbe=depletion(p*o.vbe,{cj0:q.cje,vj:q.vje,m:q.mje}).c+q.tf*gf,cbc=depletion(p*o.vbc,{cj0:q.cjc,vj:q.vjc,m:q.mjc}).c+q.tr*gr;
    const c=q.collector,b=q.base,em=q.emitter;
    g(`${q.name}_a`,c,em,b,em,e.dIcDvbe);g(`${q.name}_b`,c,em,b,c,e.dIcDvbc);g(`${q.name}_c`,b,em,b,em,e.dIbDvbe);g(`${q.name}_d`,b,em,b,c,e.dIbDvbc);
    cap(`${q.name}_be`,b,em,cbe);cap(`${q.name}_bc`,b,c,cbc);
    devices.push({name:q.name,type:'bjt',gm:e.gm,gpi:e.dIbDvbe,go:Math.max(-e.dIcDvbc-gmin,0),cbe,cbc});
  }
  return {cards,devices};
}

/** Tolerances of the "on a boundary" test of behavioral expressions at the operating point (see behavioralSmallSignal). */
export const BEHAVIORAL_AC_DEFAULTS=Object.freeze({reltol:1e-9,abstol:1e-12});
const fmt=v=>Number.isFinite(v)?String(Number(v.toPrecision(12))):String(v);
/** Short English description of a boundary reported by evaluateSmallSignal (operators and function names as written). */
export function describeBoundary(b){
  const o=b.origin;
  if(['>','<','>=','<=','=','==','!='].includes(o))return `comparison ${fmt(b.value)} ${o} ${fmt(b.threshold)} is on its threshold`;
  if(['if','&','|','!'].includes(o))return `${o==='if'?'IF':o} condition ${fmt(b.value)} is at 0`;
  if(o==='min'||o==='max')return `${o.toUpperCase()} arguments ${fmt(b.value)} and ${fmt(b.threshold)} are tied`;
  if(o==='limit')return `LIMIT selects between tied values ${fmt(b.value)} and ${fmt(b.threshold)} (at a bound)`;
  if(o==='table')return `TABLE input ${fmt(b.value)} is at the breakpoint ${fmt(b.threshold)}`;
  if(o==='atan2')return `ATAN2 is on its branch cut (y=${fmt(b.value)}, x=${fmt(b.other)})`;
  return `${o.toUpperCase()} argument ${fmt(b.value)} is at 0`;
}

/**
 * Small-signal model of the behavioral E/G VALUE={f(v)} sources at a converged operating point. f and its node derivatives
 * g_k = ∂f/∂V(k) come from the same AST as Newton, evaluated at the operating-point node voltages:
 *   G (current f from n+ to n- through the source):  i = Σ g_k v_k  ->  cards `G__ss_<name>_b<i> n+ n- k 0 g_k`
 *   E (branch row V(n+) - V(n-) = f):   v(n+) - v(n-) - Σ g_k v_k = 0  ->  extra G entries (row = branch of E, column k) = -g_k,
 *     added to the zero-gain card `E<name> n+ n- 0 0 0` the parser left in the linear text (the branch current keeps its name).
 * A source whose expression is not differentiable at the point (a branch boundary whose two sides give different values or
 * derivatives: comparison/logic threshold, IF condition at 0, LIMIT/MIN/MAX tie, ABS/SGN/PWR at 0, TABLE breakpoint with a
 * slope change, ATAN2 branch cut) has no small-signal AC: Error code AC_BEHAVIORAL_NONDIFFERENTIABLE (no number is returned).
 * "On a boundary": |distance to the threshold| <= abstol + reltol*scale (BEHAVIORAL_AC_DEFAULTS, options.behavioral).
 * @returns {{cards:string[],stamps:object[],sources:object[]}}
 */
export function behavioralSmallSignal(parsed,op,options={}){
  const tol={...BEHAVIORAL_AC_DEFAULTS,...options};
  const volts=new Map(Object.entries(op.nodeVoltages??{}).map(([n,v])=>[n.toLowerCase(),v]));
  const cards=[],stamps=[],sources=[];
  for(const s of parsed.behavioralSources??[]){
    const voltages=Object.fromEntries(s.nodes.map(n=>[n,volts.get(n)??0]));
    const r=parseBehavioralExpression(s.expression).evaluateSmallSignal(n=>volts.get(n)??0,{reltol:tol.reltol,abstol:tol.abstol});
    if(!r.differentiable){
      const at=Object.entries(voltages).map(([n,v])=>`V(${n})=${fmt(v)}`).join(', ');
      const why=r.truncated?`more than ${r.evaluations} branch combinations to check`:r.conflict.boundaries.map(describeBoundary).join('; ');
      const side=r.truncated?'':r.conflict.error?`; on the other side the expression is undefined (${r.conflict.error})`:`; the two sides give different ${Math.abs(r.conflict.value-r.value)>tol.abstol+tol.reltol*Math.max(Math.abs(r.value),Math.abs(r.conflict.value))?'values':'derivatives'}`;
      fail('AC_BEHAVIORAL_NONDIFFERENTIABLE',`Behavioral source ${s.name} (line ${s.lineNumber}, VALUE={${s.expression}}) has no small-signal AC at the operating point: ${why}${side}${at?` (${at}, output ${fmt(r.value)})`:''}. The output is not differentiable there; move the operating point off the threshold.`,
        {lineNumber:s.lineNumber,source:s.name,expression:s.expression,value:r.value,voltages,boundaries:r.conflict?.boundaries??r.boundaries,truncated:r.truncated,
          details:{source:s.name,lineNumber:s.lineNumber,expression:s.expression,value:r.value,voltages,boundaries:(r.conflict?.boundaries??r.boundaries).map(b=>({origin:b.origin,value:b.value,threshold:b.threshold,nodes:[...b.nodes]}))}});
    }
    const gains=Object.fromEntries([...r.derivatives].filter(([n])=>n!=='0'));
    let i=0;
    for(const [node,g] of Object.entries(gains)){
      if(g===0)continue;
      if(s.type==='G')cards.push(`G__ss_${s.name}_b${i++} ${s.p} ${s.n} ${node} 0 ${num(g)}`);
      else stamps.push({row:{branch:s.name},col:{node},value:-g});
    }
    sources.push({name:s.name,type:'behavioral',sourceType:s.type,lineNumber:s.lineNumber,value:r.value,gains,
      ...(r.onBoundary?{maskedBoundaries:r.boundaries.map(b=>({...b,nodes:[...b.nodes]}))}:{}),
      ...(r.nearest?{nearestDecision:{origin:r.nearest.origin,value:r.nearest.value,threshold:r.nearest.threshold,distance:r.nearest.distance}}:{})});
  }
  return {cards,stamps,sources};
}

/** Linear netlist text equivalent at the operating point, or null when the circuit has no nonlinear device or behavioral source.
 * With behavioral E sources `stamps` (extra G entries, see behavioralSmallSignal) completes `text`; pass both to solveLinearAC. */
export function linearizeNetlist(text,{op,opOptions={},behavioral={},firstLineIsTitle=true}={}){
  const parsed=parseNetlist(text,{firstLineIsTitle});
  const softRecovery=parsed.diodes.find(d=>d.vp>0);
  if(softRecovery)fail('NETLIST_UNSUPPORTED',`Diode ${softRecovery.name} uses VP=${softRecovery.vp}; soft reverse recovery is not implemented in small-signal AC`,{lineNumber:softRecovery.lineNumber});
  for(const q of parsed.bjts)assertBjtAnalysis(q,'ac');
  for(const m of parsed.mosfets)assertFetAnalysis(m,'ac');
  if(!parsed.diodes.length&&!parsed.mosfets.length&&!parsed.bjts.length&&!parsed.switches.length&&!parsed.behavioralSources.length)return null;
  const result=op??solveNonlinearDC(parsed,{...opOptions,firstLineIsTitle});
  if(!result.converged)fail('AC_OP_NOT_CONVERGED',`The operating point did not converge (${result.reason}); small-signal AC needs a converged bias point`);
  const {cards,devices}=smallSignalCards(parsed,result,opOptions.gmin??DIODE_DEFAULTS.gmin);
  const beh=parsed.behavioralSources.length?behavioralSmallSignal(parsed,result,behavioral):{cards:[],stamps:[],sources:[]};
  const lines=parsed.linearText.split('\n').filter(l=>!/^\s*[rg]__/i.test(l));
  let at=lines.length;
  for(let i=firstLineIsTitle?1:0;i<lines.length;i++)if(/^\.end$/i.test(lines[i].replace(/;.*$/,'').trim())){at=i;break;}
  lines.splice(at,0,...cards,...beh.cards);
  return {text:lines.join('\n'),op:result,devices:[...devices,...beh.sources],stamps:beh.stamps,parsed};
}

/**
 * AC analysis of any supported netlist: linear circuits go straight to solveLinearAC, circuits with diodes/MOSFETs/BJTs are linearised
 * at the DC operating point first. options = solveLinearAC options plus {op:{...solveNonlinearDC options}}.
 * @returns {object} solveLinearAC result; with devices also {operatingPoint:{nodeVoltages,diodes,mosfets,bjts,iterations}, smallSignal:object[]}
 */
export function solveSmallSignalAC(text,options={}){
  const {op:opOptions={},behavioral={},...acOptions}=options;
  if(typeof text!=='string')throw new TypeError('Expected netlist text');
  const lin=linearizeNetlist(text,{opOptions,behavioral});
  if(!lin)return solveLinearAC(text,acOptions);
  const r=solveLinearAC(lin.text,lin.stamps.length?{...acOptions,extraStamps:lin.stamps}:acOptions);
  const o=lin.op;
  return {...r,operatingPoint:{nodeVoltages:o.nodeVoltages,diodes:o.diodes,mosfets:o.mosfets,bjts:o.bjts,switches:o.switches,
    ...(o.behavioralSources?.length?{behavioralSources:o.behavioralSources}:{}),iterations:o.iterations},smallSignal:lin.devices};
}
