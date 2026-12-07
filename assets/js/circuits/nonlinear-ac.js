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
 * The linear netlist is the parsed linearText of the nonlinear netlist without the placeholder cards (R__*, G__*), plus the cards above
 * (names G__ss_*, C__ss_*, reserved prefix). A netlist without nonlinear devices is passed unchanged to solveLinearAC.
 */
import {parseNetlist} from './nonlinear-netlist.js';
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

/** Linear netlist text equivalent at the operating point, or null when the circuit has no nonlinear device. */
export function linearizeNetlist(text,{op,opOptions={},firstLineIsTitle=true}={}){
  const parsed=parseNetlist(text,{firstLineIsTitle});
  if(parsed.behavioralSources.length)fail('NETLIST_UNSUPPORTED','Small-signal AC linearization of behavioral E/G sources is not implemented');
  const softRecovery=parsed.diodes.find(d=>d.vp>0);
  if(softRecovery)fail('NETLIST_UNSUPPORTED',`Diode ${softRecovery.name} uses VP=${softRecovery.vp}; soft reverse recovery is not implemented in small-signal AC`,{lineNumber:softRecovery.lineNumber});
  for(const q of parsed.bjts)assertBjtAnalysis(q,'ac');
  for(const m of parsed.mosfets)assertFetAnalysis(m,'ac');
  if(!parsed.diodes.length&&!parsed.mosfets.length&&!parsed.bjts.length&&!parsed.switches.length)return null;
  const result=op??solveNonlinearDC(parsed,{...opOptions,firstLineIsTitle});
  if(!result.converged)fail('AC_OP_NOT_CONVERGED',`The operating point did not converge (${result.reason}); small-signal AC needs a converged bias point`);
  const {cards,devices}=smallSignalCards(parsed,result,opOptions.gmin??DIODE_DEFAULTS.gmin);
  const lines=parsed.linearText.split('\n').filter(l=>!/^\s*[rg]__/i.test(l));
  let at=lines.length;
  for(let i=firstLineIsTitle?1:0;i<lines.length;i++)if(/^\.end$/i.test(lines[i].replace(/;.*$/,'').trim())){at=i;break;}
  lines.splice(at,0,...cards);
  return {text:lines.join('\n'),op:result,devices,parsed};
}

/**
 * AC analysis of any supported netlist: linear circuits go straight to solveLinearAC, circuits with diodes/MOSFETs/BJTs are linearised
 * at the DC operating point first. options = solveLinearAC options plus {op:{...solveNonlinearDC options}}.
 * @returns {object} solveLinearAC result; with devices also {operatingPoint:{nodeVoltages,diodes,mosfets,bjts,iterations}, smallSignal:object[]}
 */
export function solveSmallSignalAC(text,options={}){
  const {op:opOptions={},...acOptions}=options;
  if(typeof text!=='string')throw new TypeError('Expected netlist text');
  const lin=linearizeNetlist(text,{opOptions});
  if(!lin)return solveLinearAC(text,acOptions);
  const r=solveLinearAC(lin.text,acOptions);
  const o=lin.op;
  return {...r,operatingPoint:{nodeVoltages:o.nodeVoltages,diodes:o.diodes,mosfets:o.mosfets,bjts:o.bjts,switches:o.switches,iterations:o.iterations},smallSignal:lin.devices};
}
