/**
 * Native bipolar-junction-transistor model: Ebers-Moll and a Gummel-Poon level-1 subset.
 * Implemented natively from published equations; Xyce documentation/source was consulted to verify behavior, not copied.
 *
 * Units: volts, amperes, siemens. Terminal voltages vbe = V(b)-V(e), vbc = V(b)-V(c); ic, ib are the currents entering the
 * collector and base terminals, ie = -(ic+ib) enters the emitter. NPN uses the voltages directly; PNP is the mirror device:
 * every voltage and current changes sign (vbeE = -vbe, vbcE = -vbc, i = -iE), the same parameters apply.
 *
 *   If = Is (exp(vbe/Vt) - 1)      Ir = Is (exp(vbc/Vt) - 1)
 *   ic = If - Ir (1 + 1/BR)        ib = If/BF + Ir/BR
 * (equivalently ic = Is (exp(vbe/Vt) - exp(vbc/Vt)) - Is/BR (exp(vbc/Vt) - 1)). Forward gain BF = ic/ib in forward-active operation,
 * reverse gain BR. Optional Gummel-Poon replaces the transport current If-Ir by (If-Ir)/qb, where
 * qb = (1 + sqrt(1 + 4 (If/IKF + Ir/IKR))) / (2 (1-vbc/VAF-vbe/VAR)). Zero disables each correction.
 * A junction gmin conductance is added across each junction (b-e and b-c). The netlist adapter supplies
 * intrinsic RB/RC/RE nodes; bjtBaseResistance evaluates the SPICE IRB=0 branch with analytic derivatives.
 * Temperature scaling is not modeled (Vt fixed as in the diode model). See docs/GUMMEL-POON.md for domain and limits.
 * The exponential is continued linearly beyond DIODE_MAX_EXPONENT (same rule as diode-model.js) so currents and derivatives stay finite.
 */
import {DIODE_DEFAULTS,DIODE_MAX_EXPONENT} from './diode-model.js';
import {bjtLabEval} from './transistor-lab-model.js';

export const BJT_DEFAULTS=Object.freeze({is:1e-16,bf:100,br:1,vt:DIODE_DEFAULTS.Vt,gmin:1e-12,vaf:0,var:0,ikf:0,ikr:0,nf:1,nr:1,ise:0,ne:1,isc:0,nc:1,rb:0,rc:0,re:0,irb:0});
export const BJT_MODELS=Object.freeze(['ebers-moll','gummel-poon']);
/** True when any Gummel-Poon / extra-junction / resistance parameter is active (exported for the WebAssembly Newton loop). */
export const bjtGpEffectsOn=params=>gpEffectsOn(params);
export const BJT_GP_PARAMETERS=Object.freeze(['vaf','var','ikf','ikr']);
// Same tests as BJT_GP_PARAMETERS / NF..NC / ISE..RE in sequence, written without arrays: evaluated on every device call.
const gpEffectsOn=params=>(params.vaf??0)>0||(params.var??0)>0||(params.ikf??0)>0||(params.ikr??0)>0
  ||(params.nf??1)!==1||(params.nr??1)!==1||(params.ne??1)!==1||(params.nc??1)!==1
  ||(params.ise??0)>0||(params.isc??0)>0||(params.rb??0)>0||(params.rc??0)>0||(params.re??0)>0
  ||(params.rbm!==undefined&&params.rbm!==(params.rb??0));
/** Junction bias (volts, NPN-equivalent) above which a junction is reported as "on" in the region label only (informational). */
export const BJT_REGION_THRESHOLD=0.5;

/** Validates polarity, gains, thermal voltage and optional nonnegative DC base-charge parameters. */
export function validateBjtParams(params){
  // Checks and messages in the original order; plain reads instead of destructuring and arrays because Newton calls this per device evaluation.
  const v=params.vt,g=params.gmin,ve=params.vaf,vr=params.var,kf=params.ikf,kr=params.ikr,nf=params.nf,nr=params.nr,ne=params.ne,nc=params.nc;
  const ise=params.ise,isc=params.isc,rb=params.rb===undefined?0:params.rb,rbm=params.rbm===undefined?rb:params.rbm,rc=params.rc,re=params.re,irb=params.irb;
  const type=params.type,bjtModel=params.bjtModel;
  if(type!=='npn'&&type!=='pnp')throw new RangeError("BJT type must be 'npn' or 'pnp'");
  positive(params.is,'is');positive(params.bf,'bf');positive(params.br,'br');positive(v===undefined?BJT_DEFAULTS.vt:v,'vt');
  early(ve===undefined?0:ve,'VAF');early(vr===undefined?0:vr,'VAR');early(kf===undefined?0:kf,'IKF');early(kr===undefined?0:kr,'IKR');
  positive(nf===undefined?1:nf,'NF');positive(nr===undefined?1:nr,'NR');positive(ne===undefined?1:ne,'NE');positive(nc===undefined?1:nc,'NC');
  nonNegative(ise===undefined?0:ise,'ISE');nonNegative(isc===undefined?0:isc,'ISC');
  nonNegative(rb,'RB');nonNegative(rbm,'RBM');nonNegative(rc===undefined?0:rc,'RC');nonNegative(re===undefined?0:re,'RE');nonNegative(irb===undefined?0:irb,'IRB');
  if(rbm>rb)throw new RangeError('BJT parameter RBM must not exceed RB');
  if(bjtModel!==undefined&&bjtModel!=='laboratory'&&bjtModel!=='ebers-moll'&&bjtModel!=='gummel-poon')throw new RangeError('Unknown BJT model');
  if(bjtModel==='ebers-moll'&&gpEffectsOn({vaf:ve===undefined?0:ve,var:vr===undefined?0:vr,ikf:kf===undefined?0:kf,ikr:kr===undefined?0:kr,nf:nf===undefined?1:nf,nr:nr===undefined?1:nr,ne:ne===undefined?1:ne,nc:nc===undefined?1:nc,ise:ise===undefined?0:ise,isc:isc===undefined?0:isc,rb,rbm,rc:rc===undefined?0:rc,re:re===undefined?0:re}))throw new RangeError('Ebers-Moll does not accept active Gummel-Poon parameters');
  const gm=g===undefined?0:g;
  if(typeof gm!=='number'||!Number.isFinite(gm)||gm<0)throw new RangeError(`BJT parameter gmin must be a finite number >= 0 (received ${gm})`);
}
function positive(v,name){if(typeof v!=='number'||!Number.isFinite(v)||!(v>0))throw new RangeError(`BJT parameter ${name} must be a finite number > 0 (received ${v})`);}
function early(value,name){if(typeof value!=='number'||!Number.isFinite(value)||value<0)throw new RangeError(`BJT parameter ${name} must be finite and >= 0 (zero disables it)`);}
function nonNegative(value,name){if(typeof value!=='number'||!Number.isFinite(value)||value<0)throw new RangeError(`BJT parameter ${name} must be finite and >= 0`);}
/** Optional DC base-charge effects; zero means the Ebers-Moll limit. */
export function hasGummelPoon(params){return params.bjtModel==='gummel-poon'||(params.bjtModel===undefined&&gpEffectsOn(params));}
/** Gummel–Poon has a transient charge model, but small-signal AC is not implemented. */
export function assertBjtAnalysis(params,kind){
  if(kind!=='op'&&kind!=='dc'&&kind!=='tran'&&kind!=='charge'&&hasGummelPoon(params))throw Object.assign(new RangeError(`Gummel-Poon parameters are supported only in OP/DC and transient analysis, not ${kind}`),{code:'BJT_GP_ANALYSIS_UNSUPPORTED'});
}
function expc(x){
  if(x<=DIODE_MAX_EXPONENT){const e=Math.exp(x);return {e,em1:e-1};}
  const e0=Math.exp(DIODE_MAX_EXPONENT);return {e:e0,em1:e0*(1+x-DIODE_MAX_EXPONENT)-1};
}
function chargeDomain(ve,vc,forward,reverse,par){
  const af=par.vaf>0?1/par.vaf:0,ar=par.var>0?1/par.var:0;
  const kf=par.ikf>0?1/par.ikf:0,kr=par.ikr>0?1/par.ikr:0;
  return {af,ar,kf,kr,den:1-vc*af-ve*ar,arg:1+4*(forward*kf+reverse*kr)};
}
/** Normalized Gummel–Poon base charge and its voltage derivatives (NPN-equivalent volts). */
export function bjtGpBaseCharge(vbe,vbc,params){
  const par={...BJT_DEFAULTS,...params};validateBjtParams(par);
  return gpBaseCharge(vbe,vbc,par);
}
/** bjtGpBaseCharge for parameters already merged with BJT_DEFAULTS and validated. */
function gpBaseCharge(vbe,vbc,par){
  if(!Number.isFinite(vbe)||!Number.isFinite(vbc))throw new RangeError('BJT junction voltages must be finite');
  const sign=par.type==='pnp'?-1:1,ve=sign*vbe,vc=sign*vbc,{is,vt}=par;
  const vtf=vt*par.nf,vtr=vt*par.nr,f=expc(ve/vtf),r=expc(vc/vtr),If=is*f.em1+par.gmin*ve,Ir=is*r.em1+par.gmin*vc,gf=is*f.e/vtf+par.gmin,gr=is*r.e/vtr+par.gmin;
  const {af,ar,kf,kr,den,arg}=chargeDomain(ve,vc,If,Ir,par);
  if(!(den>0)||![den,arg].every(Number.isFinite))throw Object.assign(new RangeError('BJT Gummel-Poon base-charge domain requires finite D > 0 and q2'),{code:'BJT_GP_DOMAIN'});
  // Xyce/SPICE continuation: reverse junction currents can make q2 negative;
  // in that region use qB=q1 instead of extending the square root branch.
  const root=arg>=1?Math.sqrt(arg):1,h=arg>=1?0.5*(1+root):1,qb=h/den;
  const dhBe=arg>=1?gf*kf/root:0,dhBc=arg>=1?gr*kr/root:0;
  const dqBe=(dhBe*den+h*ar)/(den*den),dqBc=(dhBc*den+h*af)/(den*den);
  return {qb,If,Ir,gf,gr,dqBe,dqBc};
}
/** SPICE IRB=0 branch: intrinsic base spreading resistance and its voltage derivatives.
 * rb and rbm are ohms. Both voltage arguments are intrinsic junction voltages.
 */
export function bjtBaseResistance(vbe,vbc,params){
  const par={...BJT_DEFAULTS,...params};validateBjtParams(par);
  if(par.irb!==0)throw Object.assign(new RangeError('Finite IRB base-resistance law is not implemented'),{code:'BJT_IRB_UNSUPPORTED'});
  const rbm=par.rbm??par.rb;
  if(par.rb===rbm)return {r:par.rb,dRdVbe:0,dRdVbc:0};
  const {qb,dqBe,dqBc}=gpBaseCharge(vbe,vbc,par),delta=par.rb-rbm;
  const sign=par.type==='pnp'?-1:1,r=rbm+delta/qb,dRdVbe=-sign*delta*dqBe/(qb*qb),dRdVbc=-sign*delta*dqBc/(qb*qb);
  if(!(r>0)||![r,dRdVbe,dRdVbc].every(Number.isFinite))throw Object.assign(new RangeError('BJT base resistance is outside its finite positive domain'),{code:'BJT_GP_DOMAIN'});
  return {r,dRdVbe,dRdVbc};
}
/** Domain predicate for validated model parameters, used by Newton damping. */
export function bjtBiasInDomain(vbe,vbc,params){
  if(!Number.isFinite(vbe)||!Number.isFinite(vbc))return false;
  if(!gpEffectsOn(params))return true;
  const p=params.type==='pnp'?-1:1,ve=p*vbe,vc=p*vbc,vt=params.vt??BJT_DEFAULTS.vt;
  const gmin=params.gmin??BJT_DEFAULTS.gmin,{den,arg}=chargeDomain(ve,vc,params.is*expc(ve/(vt*(params.nf??1))).em1+gmin*ve,params.is*expc(vc/(vt*(params.nr??1))).em1+gmin*vc,params);
  return den>0&&Number.isFinite(den)&&Number.isFinite(arg);
}

/**
 * Terminal currents and the 2x2 Jacobian of (ic, ib) with respect to (vbe, vbc) at (vbe, vbc).
 * @param {{type:'npn'|'pnp',is?:number,bf?:number,br?:number,vt?:number,gmin?:number,bjtModel?:string,vaf?:number,var?:number,ikf?:number,ikr?:number}} params
 * @returns {{ic:number,ib:number,ie:number,dIcDvbe:number,dIcDvbc:number,dIbDvbe:number,dIbDvbc:number,gm:number,region:string}}
 */
export function bjtEval(vbe,vbc,params){
  const par={...BJT_DEFAULTS,...params};validateBjtParams(par);
  if(typeof vbe!=='number'||!Number.isFinite(vbe))throw new RangeError(`BJT vbe must be finite (received ${vbe})`);
  if(typeof vbc!=='number'||!Number.isFinite(vbc))throw new RangeError(`BJT vbc must be finite (received ${vbc})`);
  if(par.bjtModel==='laboratory'){
    const r=bjtLabEval(vbe,vbc,{type:par.type,is0:par.is,beta:par.bf,br:par.br,temperature:par.labTemperature??25,va:par.labVa??80,icbo0:par.labIcbo??5e-9});
    const g=par.gmin, ic=r.ic-g*vbc, ib=r.ib+g*(vbe+vbc), s=par.type==='pnp'?-1:1, ve=s*vbe,vc=s*vbc,on=BJT_REGION_THRESHOLD;
    return {...r,ic,ib,ie:-ic-ib,dIcDvbc:r.dIcDvbc-g,dIbDvbe:r.dIbDvbe+g,dIbDvbc:r.dIbDvbc+g,gm:r.dIcDvbe,region:ve>on?(vc>on?'saturation':'forward-active'):(vc>on?'reverse-active':'cutoff')};
  }
  const p=par.type==='pnp'?-1:1,ve=p*vbe,vc=p*vbc,{is,bf,br,vt,gmin}=par;
  const vtf=vt*par.nf,vtr=vt*par.nr,f=expc(ve/vtf),r=expc(vc/vtr),If=is*f.em1,Ir=is*r.em1,gf=is*f.e/vtf,gr=is*r.e/vtr;
  const ef=expc(ve/(vt*par.ne)),er=expc(vc/(vt*par.nc)),Ise=par.ise*ef.em1,Isc=par.isc*er.em1,gse=par.ise*ef.e/(vt*par.ne),gsc=par.isc*er.e/(vt*par.nc);
  const ic=If-Ir*(1+1/br)-gmin*vc,ib=If/bf+Ir/br+Ise+Isc+gmin*ve+gmin*vc;
  const dIcDvbe=gf,dIcDvbc=-gr*(1+1/br)-gmin,dIbDvbe=gf/bf+gse+gmin,dIbDvbc=gr/br+gsc+gmin;
  const on=BJT_REGION_THRESHOLD,region=ve>on?(vc>on?'saturation':'forward-active'):(vc>on?'reverse-active':'cutoff');
  if(gpEffectsOn(par)){
    // GP uses the complete junction currents (including solver gmin) in qb,
    // transport, reverse gain, and base-current terms, as in SPICE level 1.
    const base=gpBaseCharge(vbe,vbc,par),inverseQ=1/base.qb;
    const dInverseBe=-base.dqBe/(base.qb*base.qb),dInverseBc=-base.dqBc/(base.qb*base.qb);
    const transport=base.If-base.Ir,collector=transport*inverseQ-base.Ir/br,baseCurrent=base.If/bf+base.Ir/br+Ise+Isc;
    const dCollectorBe=base.gf*inverseQ+transport*dInverseBe,dCollectorBc=-base.gr*inverseQ+transport*dInverseBc-base.gr/br;
    const dBaseBe=base.gf/bf+gse,dBaseBc=base.gr/br+gsc;
    if(![collector,dCollectorBe,dCollectorBc,baseCurrent,dBaseBe,dBaseBc].every(Number.isFinite))throw Object.assign(new RangeError('Nonfinite BJT Gummel-Poon result'),{code:'NONFINITE_RESULT'});
    return {ic:p*collector,ib:p*baseCurrent,ie:-p*(collector+baseCurrent)+0,dIcDvbe:dCollectorBe,dIcDvbc:dCollectorBc,dIbDvbe:dBaseBe,dIbDvbc:dBaseBc,gm:dCollectorBe,region};
  }
  return {ic:p*ic,ib:p*ib,ie:-p*(ic+ib)+0,dIcDvbe,dIcDvbc,dIbDvbe,dIbDvbc,gm:dIcDvbe,region};
}

/** Critical junction voltage (NPN-equivalent) for step limiting, as the diode: Vt ln(Vt / (sqrt(2) Is)). */
export function bjtVcrit(is,vt=BJT_DEFAULTS.vt){return vt*Math.log(vt/(Math.SQRT2*is));}

/** Transport currents If, Ir and their conductances gf = dIf/dvbe, gr = dIr/dvbc of an NPN-equivalent device (no gmin). */
export function bjtJunctionCurrents(vbe,vbc,{is,bf,br,vt=BJT_DEFAULTS.vt,nf=1,nr=1}){
  validateBjtParams({type:'npn',is,bf,br,vt});
  for(const [name,v] of [['vbe',vbe],['vbc',vbc]])if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError(`BJT ${name} must be finite (received ${v})`);
  const f=expc(vbe/(vt*nf)),r=expc(vbc/(vt*nr));
  return {If:is*f.em1,Ir:is*r.em1,gf:is*f.e/(vt*nf),gr:is*r.e/(vt*nr)};
}
