/**
 * Native MOSFET level-1 (Shichman-Hodges) large-signal model, from the textbook square-law equations.
 * Written from first principles; no third-party simulator source was consulted.
 *
 * Units: volts, amperes, siemens, metres. Terminal voltages vgs = V(g)-V(s), vds = V(d)-V(s); id flows drain -> source.
 * beta = KP W / L. NMOS (n) uses vgs, vds directly; PMOS (p) is the mirror device: every voltage and the current change sign
 * (vgsE = -vgs, vdsE = -vds, id = -idE) and the threshold of the mirrored device is -VTO. This is the SPICE convention: PMOS VTO is
 * written negative (VTO=-1), NMOS positive for enhancement mode.
 *
 * Forward (vdsE >= 0), vov = vgsE - vth:
 *   cutoff     vov <= 0         id = 0
 *   triode     vdsE < vov       id = beta (vov vdsE - vdsE^2/2)(1 + lambda vdsE)
 *   saturation vdsE >= vov      id = beta/2 vov^2 (1 + lambda vdsE)
 * The factor (1 + lambda vds) is also kept in the triode region, so id and its first derivatives are continuous at vds = vov.
 * Reverse (vdsE < 0): source and drain swap; id(vgs,vds) = -F(vgs - vds, -vds) with F the forward law (the device is symmetric).
 * A minimum drain-source conductance gmin is added to id and gds. No body effect (GAMMA), no capacitances, no mobility reduction.
 */
import {fetLabEval} from './transistor-lab-model.js';
export const MOSFET_DEFAULTS=Object.freeze({vto:0,kp:2e-5,lambda:0,w:1e-4,l:1e-4,gmin:1e-12});

export function assertFetAnalysis(params,kind){
  if(params.fetModel==='laboratory'&&!['op','dc','ac','tran'].includes(kind))throw Object.assign(new RangeError(`Unsupported laboratory FET analysis: ${kind}`),{code:'FET_LAB_ANALYSIS_UNSUPPORTED'});
}

/** Throws RangeError unless parameters are finite with kp,w,l > 0 and lambda,gmin >= 0 (vto any real). */
export function validateMosfetParams({type,vto,kp,lambda,w,l,gmin=0}){
  if(type!=='n'&&type!=='p')throw new RangeError("MOSFET type must be 'n' or 'p'");
  const fin=(v,name)=>{if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError(`MOSFET parameter ${name} must be a finite number (received ${v})`);};
  const pos=(v,name)=>{fin(v,name);if(!(v>0))throw new RangeError(`MOSFET parameter ${name} must be > 0 (received ${v})`);};
  const nonneg=(v,name)=>{fin(v,name);if(v<0)throw new RangeError(`MOSFET parameter ${name} must be >= 0 (received ${v})`);};
  fin(vto,'vto');pos(kp,'kp');pos(w,'w');pos(l,'l');nonneg(lambda,'lambda');nonneg(gmin,'gmin');
}

function forward(vgs,vds,vth,beta,lambda){
  const vov=vgs-vth;
  if(!(vov>0))return {id:0,gm:0,gds:0,region:'cutoff'};
  const clm=1+lambda*vds;
  if(vds<vov){
    const core=vov*vds-vds*vds/2;
    return {id:beta*core*clm,gm:beta*vds*clm,gds:beta*(vov-vds)*clm+beta*core*lambda,region:'triode'};
  }
  return {id:beta/2*vov*vov*clm,gm:beta*vov*clm,gds:beta/2*vov*vov*lambda,region:'saturation'};
}

/**
 * Drain current id and small-signal gm = did/dvgs, gds = did/dvds at (vgs, vds).
 * @param {{type:'n'|'p',vto?:number,kp?:number,lambda?:number,w?:number,l?:number,gmin?:number}} params
 * @returns {{id:number,gm:number,gds:number,region:'cutoff'|'triode'|'saturation',reversed:boolean}}
 */
export function mosfetEval(vgs,vds,params){
  const par={...MOSFET_DEFAULTS,...params};validateMosfetParams(par);
  if(typeof vgs!=='number'||!Number.isFinite(vgs))throw new RangeError(`MOSFET vgs must be finite (received ${vgs})`);
  if(typeof vds!=='number'||!Number.isFinite(vds))throw new RangeError(`MOSFET vds must be finite (received ${vds})`);
  if(par.fetModel==='laboratory'){
    const r=fetLabEval(vgs,vds,{type:par.type,threshold:par.labThreshold,k:par.labK});
    return {...r,id:r.id+par.gmin*vds,gds:r.gds+par.gmin,reversed:false};
  }
  const p=par.type==='p'?-1:1,vth=p*par.vto,beta=par.kp*par.w/par.l,vgsE=p*vgs,vdsE=p*vds;
  let id,gm,gds,region,reversed=false;
  if(vdsE>=0)({id,gm,gds,region}=forward(vgsE,vdsE,vth,beta,par.lambda));
  else{
    const f=forward(vgsE-vdsE,-vdsE,vth,beta,par.lambda);
    id=-f.id;gm=-f.gm;gds=f.gm+f.gds;region=f.region;reversed=true;
  }
  return {id:p*id+par.gmin*vds,gm,gds:gds+par.gmin,region,reversed};
}

/**
 * Step limiting of a proposed terminal voltage during Newton iteration: the change is bounded to
 * max(2 V, half the old magnitude), which keeps the square-law iteration from jumping across regions in one step.
 * @returns {{v:number,limited:boolean}}
 */
export function limitFetVoltage(vNew,vOld){
  for(const [name,v] of [['vNew',vNew],['vOld',vOld]])if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError(`limitFetVoltage: ${name} must be finite (received ${v})`);
  const bound=Math.max(2,Math.abs(vOld)/2),d=vNew-vOld;
  if(Math.abs(d)<=bound)return {v:vNew,limited:false};
  return {v:vOld+Math.sign(d)*bound,limited:true};
}
