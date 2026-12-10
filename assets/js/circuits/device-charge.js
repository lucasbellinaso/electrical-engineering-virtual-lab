/**
 * Charge (capacitance) models of the nonlinear devices, from the textbook equations; used by the small-signal AC and the nonlinear
 * transient analyses. Implemented natively from published equations; Xyce documentation/source was consulted to verify behavior, not copied.
 *
 * Junction depletion charge (zero-bias capacitance cj0, built-in potential vj, grading coefficient m, forward-bias knee FC = 0.5):
 *   v < FC vj :  q = cj0 vj/(1-m) (1 - (1 - v/vj)^(1-m)),             c = cj0 / (1 - v/vj)^m
 *   v >= FC vj:  c is continued linearly in v (so c and q stay finite and C0-continuous at the knee):
 *                c = cj0/F2 (F3 + m v/vj),  q = cj0 F1 + cj0/F2 (F3 (v - FC vj) + m/(2 vj) (v^2 - (FC vj)^2))
 *                F1 = vj/(1-m) (1 - (1-FC)^(1-m)), F2 = (1-FC)^(1+m), F3 = 1 - FC (1+m)
 * Diffusion charge (transit time tt): q = tt i, c = tt g with i, g the junction DC current and conductance.
 * MOSFET gate capacitances are constant (cgs gate-source, cgd gate-drain, farads). q(v) integrates c(v) from v = 0 (q(0) = 0).
 */
import {diodeEval,DIODE_DEFAULTS} from './diode-model.js';
import {bjtJunctionCurrents,bjtGpBaseCharge,hasGummelPoon,assertBjtAnalysis} from './bjt-model.js';
export const FORWARD_BIAS_KNEE=0.5;

/** Throws RangeError unless cj0 >= 0, vj > 0 and 0 < m < 1 (all finite). */
export function validateJunctionCap({cj0=0,vj=1,m=0.5}){
  const fin=(v,n)=>{if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError(`Junction capacitance parameter ${n} must be a finite number (received ${v})`);};
  fin(cj0,'cj0');fin(vj,'vj');fin(m,'m');
  if(cj0<0)throw new RangeError(`Junction capacitance parameter cj0 must be >= 0 (received ${cj0})`);
  if(!(vj>0))throw new RangeError(`Junction capacitance parameter vj must be > 0 (received ${vj})`);
  if(!(m>0&&m<1))throw new RangeError(`Junction capacitance parameter m must be in (0, 1) (received ${m})`);
}

/** Depletion charge and capacitance of a junction at voltage v (volts, positive = forward). */
export function depletion(v,{cj0=0,vj=1,m=0.5,fc=FORWARD_BIAS_KNEE}){
  if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError(`Junction voltage must be finite (received ${v})`);
  validateJunctionCap({cj0,vj,m});
  if(!(Number.isFinite(fc)&&fc>0&&fc<1))throw new RangeError(`Junction forward-bias coefficient FC must be in (0, 1) (received ${fc})`);
  if(cj0===0)return {q:0,c:0};
  const knee=fc*vj;
  if(v<knee){const r=1-v/vj;return {q:cj0*vj/(1-m)*(1-Math.pow(r,1-m)),c:cj0/Math.pow(r,m)};}
  const F1=vj/(1-m)*(1-Math.pow(1-fc,1-m)),F2=Math.pow(1-fc,1+m),F3=1-fc*(1+m);
  return {q:cj0*F1+cj0/F2*(F3*(v-knee)+m/(2*vj)*(v*v-knee*knee)),c:cj0/F2*(F3+m*v/vj)};
}

/** BJT collector-substrate depletion law (SPICE level 1), continued from zero bias on the forward side. */
export function bjtSubstrateCharge(v,{cj0=0,vj=0.75,m=0.33}){
  if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError(`Substrate junction voltage must be finite (received ${v})`);
  validateJunctionCap({cj0,vj,m});
  if(v<0)return depletion(v,{cj0,vj,m});
  return {q:cj0*v*(1+m*v/(2*vj)),c:cj0*(1+m*v/vj)};
}

/** Diode charge q(v) = depletion + tt i(v) and its derivative c(v) (gmin excluded from the diffusion term). */
export function diodeCharge(v,{Is=DIODE_DEFAULTS.Is,n=DIODE_DEFAULTS.n,isr=0,nr=DIODE_DEFAULTS.nr,cjo=0,vj=1,m=0.5,fc=FORWARD_BIAS_KNEE,tt=0}={}){
  const dep=depletion(v,{cj0:cjo,vj,m,fc}),e=diodeEval(v,{Is,n,isr,nr,gmin:0});
  return {q:dep.q+tt*e.i,c:dep.c+tt*e.g};
}
/**
 * BJT base-emitter and base-collector charges (actual-sign: dq/dv > 0 for both polarities) and their small-signal derivatives.
 * Ebers–Moll: q_be = s [depletion(s vbe) + tf If], q_bc = s [depletion(s vbc) + tr Ir].
 * Gummel–Poon: q_be = s [depletion(s vbe) + tf If/qb], q_bc = s [depletion(s vbc) + tr Ir]; q_be also depends on vbc through qb.
 */
export function bjtCharges(vbe,vbc,params){
  assertBjtAnalysis(params,'charge');
  const {type,is,bf,br,cje=0,vje=0.75,mje=0.33,cjc=0,vjc=0.75,mjc=0.33,tf=0,tr=0}=params;
  const s=type==='pnp'?-1:1,j=bjtJunctionCurrents(s*vbe,s*vbc,{is,bf,br,nf:params.nf??1,nr:params.nr??1}),de=depletion(s*vbe,{cj0:cje,vj:vje,m:mje}),dc=depletion(s*vbc,{cj0:cjc,vj:vjc,m:mjc});
  if(hasGummelPoon(params)){
    const vbeN=s*vbe,gp=bjtGpBaseCharge(vbe,vbc,params);
    // SPICE GP uses the base-charge modulation only for forward VBE; below
    // zero, diffusion charge remains TF*IF and has no VBC cross derivative.
    const modulated=vbeN>0,qb2=gp.qb*gp.qb;
    const dqbeBe=modulated?tf*(gp.gf/gp.qb-gp.If*gp.dqBe/qb2):tf*gp.gf;
    const dqbeBc=modulated?-tf*gp.If*gp.dqBc/qb2:0;
    return {qbe:s*(de.q+tf*gp.If/(modulated?gp.qb:1)),cbe:de.c+dqbeBe,cbeBc:dqbeBc,qbc:s*(dc.q+tr*gp.Ir),cbc:dc.c+tr*gp.gr};
  }
  return {qbe:s*(de.q+tf*j.If),cbe:de.c+tf*j.gf,cbeBc:0,qbc:s*(dc.q+tr*j.Ir),cbc:dc.c+tr*j.gr};
}
