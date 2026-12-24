/** Pure FastSim SEP region adapter. Layout/editor and EVLM serialization are
 * intentionally outside this module. See docs/SEP-REGION-ADAPTER.md. */
import * as c from '../core/complex.js';
import { cscale } from '../core/cmatrix.js';
import { threePhaseBase, voltageBases, impedanceBaseFactor } from '../power-systems/per-unit.js';
import { solvePhasorNetwork } from '../power-systems/phasor-network.js';
import { solveLoadFlow } from '../power-systems/load-flow.js';
import { simulateRms } from '../power-systems/rms-simulation.js';
import { solveThreePhaseNetwork } from '../power-systems/three-phase.js';
import { solveThreePhaseFlow } from '../power-systems/three-phase-flow.js';

const id=x=>{if(typeof x!=='string'||!x.length)throw new TypeError('Invalid SEP id');return x;};
function positive(x,name){if(!Number.isFinite(x)||x<=0)throw new RangeError('Invalid '+name);return x;}
function scalar(x,name){if(!Number.isFinite(x))throw new RangeError('Invalid '+name);return x;}
function complex(x,name){if(!x||!Number.isFinite(x.re)||!Number.isFinite(x.im))throw new TypeError('Invalid '+name);return c.make(x.re,x.im);}
function factor(q,b,kind){
  if(!q||typeof q!=='object')throw new TypeError('Missing quantity '+kind);
  if(q.unit==='pu'){
    if(q.base===undefined)return 1;
    if(kind==='z')return impedanceBaseFactor(q.base,b);
    if(kind==='y')return 1/impedanceBaseFactor(q.base,b);
    throw new RangeError('Equipment base only supported for impedance/admittance');
  }
  if(q.base!==undefined)throw new RangeError('Equipment base only allowed with pu');
  if(kind==='z'&&q.unit==='ohm')return 1/b.Z;
  if(kind==='y'&&q.unit==='S')return b.Z;
  if(kind==='voltage'&&q.unit==='Vphase')return 1/b.Vphase;
  if(kind==='voltage'&&q.unit==='Vline')return 1/b.V;
  if(kind==='current'&&q.unit==='A')return 1/b.I;
  if(kind==='p'&&q.unit==='W'||kind==='q'&&q.unit==='var')return 1/b.S;
  throw new RangeError('Invalid unit '+q.unit+' for '+kind);
}
function amount(q,b,kind,shape='complex'){
  if(shape==='vector'&&kind==='voltage'&&q?.unit==='Vline')throw new RangeError('ABC/012 voltage vectors use Vphase or pu');
  const f=factor(q,b,kind),v=q.value;
  if(shape==='scalar')return scalar(scalar(v,kind)*f,kind+' normalized');
  const scale=x=>c.scale(complex(x,kind),f);
  if(shape==='complex')return scale(v);
  if(shape==='reals'&&Array.isArray(v)&&v.length===3)return v.map(x=>scalar(scalar(x,kind)*f,kind+' normalized'));
  if(shape==='vector'&&Array.isArray(v)&&v.length===3)return v.map(scale);
  if(shape==='matrix'&&Array.isArray(v)&&v.length===3&&v.every(r=>Array.isArray(r)&&r.length===3))
    return cscale(v.map(r=>r.map(x=>complex(x,kind))),f);
  throw new TypeError('Invalid '+shape+' for '+kind);
}
/** Load of a flow: SI or pu quantities to the canonical pu of its bus; three-phase P, Q in positive sequence, per phase in ABC/012. */
function loadToPu(l,b,positiveSequence){
  if(!l||typeof l!=='object')throw new TypeError('Invalid load');
  if(positiveSequence){
    if(l.conn!==undefined||l.zn!==undefined||Array.isArray(l.p?.value))throw new RangeError('Per-phase loads require the abc or 012 representation: '+l.id);
    const o={p:amount(l.p,b,'p','scalar'),q:amount(l.q,b,'q','scalar')};
    if(l.id!==undefined)o.id=l.id;
    if(l.zip!==undefined)o.zip=l.zip;
    if(l.law!==undefined)o.law=m=>{const r=l.law(m*b.V);return {p:r.P/b.S,q:r.Q/b.S,dp:r.dP*b.V/b.S,dq:r.dQ*b.V/b.S};};   // P, Q (W, var) da tensão de linha (V) e as derivadas
    if(l.V0!==undefined)o.v0=amount(l.V0,b,'voltage','scalar');
    return o;
  }
  const out={conn:l.conn,p:amount(l.p,b,'p','reals'),q:amount(l.q,b,'q','reals')};
  if(l.id!==undefined)out.id=l.id;
  if(l.zip!==undefined)out.zip=l.zip;
  if(l.V0!==undefined)out.v0=amount(l.V0,b,'voltage','scalar');
  if(l.zn!==undefined)out.zn=l.zn===null?null:amount(l.zn,b,'z');
  return out;
}
/** Build nominal voltage zones (including open nominal lines) and propagate
 * voltage bases from bus anchors through transformer nameplate ratios. */
export function compileSepRegion(region){
  const {mode,representation='positive',fNom,Sbase,buses,branches}=region;
  id(region.id);positive(fNom,'fNom');positive(Sbase,'Sbase');
  if(!['linear','flow','rms'].includes(mode)||!['positive','abc','012'].includes(representation))
    throw new RangeError('Unsupported SEP mode/representation (EMT not implemented)');
  if(mode==='rms'&&representation!=='positive')throw new RangeError('RMS currently requires positive sequence');
  if(!Array.isArray(buses)||!buses.length||!Array.isArray(branches))throw new TypeError('Invalid SEP network');
  const ids=buses.map(b=>id(b.id)),parent=new Map(ids.map(k=>[k,k]));
  if(parent.size!==ids.length)throw new RangeError('Duplicate bus');
  const find=k=>{
    if(!parent.has(k))throw new RangeError('Unknown bus: '+k);
    let root=k;while(parent.get(root)!==root)root=parent.get(root);
    while(parent.get(k)!==k){const next=parent.get(k);parent.set(k,root);k=next;}
    return root;
  };
  const connect=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent.set(a<b?b:a,a<b?a:b);};
  const branchIds=new Set();
  for(const b of branches){
    id(b.id);find(b.from);find(b.to);
    if(branchIds.has(b.id)||b.from===b.to)throw new RangeError('Invalid branch: '+b.id);
    branchIds.add(b.id);
    if(b.kind==='line')connect(b.from,b.to);
    else if(b.kind!=='transformer')throw new RangeError('Unknown SEP branch kind: '+b.kind);
  }
  const zones=[...new Set(ids.map(find))].sort();
  const links=branches.filter(b=>b.kind==='transformer').map(b=>({
    from:find(b.from),to:find(b.to),ratio:positive(b.VnomTo,'VnomTo')/positive(b.VnomFrom,'VnomFrom')
  }));
  const bases=voltageBases(zones,links,buses.filter(b=>b.Vbase!==undefined).map(b=>({zone:find(b.id),V:b.Vbase})));
  const busBase=new Map(ids.map(k=>[k,threePhaseBase(Sbase,bases.get(find(k)))]));
  const shape=representation==='positive'?'complex':'vector',mshape=representation==='positive'?'complex':'matrix';
  const voltages=new Map(),injections=new Map();
  const compiledBuses=buses.map(b=>{
    const base=busBase.get(b.id),out={id:b.id};
    const spec=mode==='linear'?(b.linear??b):(b.flow??b);
    if(b.shunt!==undefined)out.shunt=amount(b.shunt,base,'y',mshape);
    if(mode==='linear'){
      if(spec.voltage!==undefined)voltages.set(b.id,amount(spec.voltage,base,'voltage',shape));
      if(spec.injection!==undefined)injections.set(b.id,amount(spec.injection,base,'current',shape));
    }else{
      if(spec.injection!==undefined)throw new RangeError('Current injection not supported in flow/RMS: '+b.id);
      out.type=spec.type;
      if(spec.loads!==undefined&&!Array.isArray(spec.loads))throw new TypeError('Invalid loads: '+b.id);
      if(mode==='rms'&&spec.loads!==undefined)throw new RangeError('RMS takes one PQ injection per bus, not a list of loads: '+b.id);
      if(representation==='positive'&&spec.loads!==undefined)out.loads=spec.loads.map(l=>loadToPu(l,base,true));
      if(spec.type==='slack')out.voltage=amount(spec.voltage,base,'voltage',shape);
      if(representation!=='positive'){
        if(!['slack','pq'].includes(spec.type))throw new RangeError('ABC/012 flow supports slack and pq buses only: '+b.id);
        for(const k of ['p','q','zip'])if(spec[k]!==undefined)throw new RangeError('ABC/012 flow takes per-phase loads, not '+k+': '+b.id);
        out.loads=(spec.loads??[]).map(l=>loadToPu(l,base,false));
      }else if(spec.type!=='slack'){
        out.p=amount(spec.p,base,'p','scalar');
        if(spec.initial!==undefined)out.initial=amount(spec.initial,base,'voltage');
        if(spec.type==='pq'){
          out.q=amount(spec.q,base,'q','scalar');
          if(spec.zip!==undefined){out.zip=spec.zip;if(spec.V0!==undefined)out.v0=amount(spec.V0,base,'voltage','scalar');}
          if(spec.freq!==undefined)out.freq=spec.freq;   // RMS: load power follows the system frequency, factor 1 + k·(f/fNom − 1)
        }else if(spec.type==='pv'){
          out.vm=amount(spec.vm,base,'voltage','scalar');
          if(spec.qMin!==undefined)out.qMin=amount(spec.qMin,base,'q','scalar');
          if(spec.qMax!==undefined)out.qMax=amount(spec.qMax,base,'q','scalar');
        }else throw new RangeError('Unknown bus type: '+b.id);
      }
    }
    return out;
  });
  const compiledBranches=branches.map(b=>{
    const base=busBase.get(b.to),out={id:b.id,from:b.from,to:b.to,z:amount(b.z,base,'z',mshape)};
    if(b.yShunt!==undefined)out.yShunt=amount(b.yShunt,base,'y',mshape);
    if(b.enabled!==undefined)out.enabled=b.enabled;
    // Nominal ratios are absorbed in propagated bases. Tap is already the
    // dimensionless residual off-nominal ratio, not the nameplate ratio.
    if(b.tap!==undefined)out.tap=b.tap;
    return out;
  });
  return { network:{buses:compiledBuses,branches:compiledBranches,representation},
    voltages,injections,metadata:{id:region.id,mode,representation,fNom,Sbase,
      zones:zones.map(zone=>({id:zone,Vbase:bases.get(zone),buses:ids.filter(k=>find(k)===zone)})),
      buses:ids.map(k=>({id:k,zone:find(k),...busBase.get(k)}))} };
}
/** Dispatch a self-contained region. All solver outputs remain in pu; metadata
 * returns bases. RMS-specific machines/events/options are canonical system pu. */
export function runSepRegion(region,options={}){
  const {network,voltages,injections,metadata}=compileSepRegion(region);
  let result;
  if(metadata.mode==='flow')result=metadata.representation==='positive'?solveLoadFlow(network,options):solveThreePhaseFlow(network,options);
  else if(metadata.mode==='rms')result=simulateRms(network,{...options,fNom:metadata.fNom});
  else if(metadata.representation==='positive')result=solvePhasorNetwork(network,{...options,voltages,injections});
  else result=solveThreePhaseNetwork(network,{...options,voltages,injections});
  return {metadata,result};
}
