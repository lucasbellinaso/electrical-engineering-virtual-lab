/**
 * Native junction-diode model (textbook Shockley equation) and Newton step limiter.
 * Written from first principles; no third-party simulator source was consulted.
 *
 * Units: volts, amperes, siemens. Sign: v = V(anode) - V(cathode); i flows anode -> cathode.
 *
 * Shockley model with a parallel minimum conductance:
 *   i(v) = Is (exp(v / (n Vt)) - 1) + gmin v
 *   g(v) = di/dv = (Is / (n Vt)) exp(v / (n Vt)) + gmin
 * To keep i and g finite, with x = v/(n Vt) and X = DIODE_MAX_EXPONENT, for x > X the exponential
 * is replaced by its first-order Taylor continuation at X:
 *   exp(x) -> exp(X) (1 + x - X),
 * so i and g are continuous at x = X (C1 in i). The continuation is linear in v (constant g).
 *
 * Optional reverse breakdown (Zener), enabled by BV > 0 (volts, positive; BV = 0 means none):
 *   i(v) += -IBV exp(-(v + BV) / (n Vt))      (same linear continuation beyond the exponent X)
 * so the reverse current at v = -BV is about -IBV (SPICE meaning of BV/IBV; IBV defaults to 1 mA) and the term is negligible
 * (e^-200 scale) near v = 0. It is smooth everywhere, so Newton needs no branch on the sign of v.
 */
export const DIODE_DEFAULTS=Object.freeze({Is:1e-14,n:1,isr:0,nr:2,Vt:0.025852,gmin:1e-12,bv:0,ibv:1e-3,nbv:1});
/** Largest exponent argument evaluated with exp(); beyond it the model is linear. */
export const DIODE_MAX_EXPONENT=80;

/** Throws RangeError unless Is, n, Vt are finite and > 0 and gmin is finite and >= 0. */
export function validateDiodeParams({Is,n,isr=0,nr=2,Vt,gmin=0,bv=0,ibv=1e-3,nbv=1}){
  const pos=(v,name)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<=0)throw new RangeError(`Diode parameter ${name} must be a finite number > 0 (received ${v})`);};
  pos(Is,'Is');pos(n,'n');pos(Vt,'Vt');
  if(typeof isr!=='number'||!Number.isFinite(isr)||isr<0)throw new RangeError(`Diode parameter ISR must be a finite number >= 0 (received ${isr})`);
  pos(nr,'NR');
  if(typeof gmin!=='number'||!Number.isFinite(gmin)||gmin<0)throw new RangeError(`Diode parameter gmin must be a finite number >= 0 (received ${gmin})`);
  if(typeof bv!=='number'||!Number.isFinite(bv)||bv<0)throw new RangeError(`Diode parameter BV must be a finite number >= 0 (received ${bv})`);
  pos(ibv,'IBV');pos(nbv,'NBV');
}

/** Fast check equivalent to validateDiodeParams (undefined optional fields take its defaults); true when it would not throw. */
function diodeParamsValid(Is,n,isr,nr,Vt,gmin,bv,ibv,nbv){
  const p=v=>typeof v==='number'&&v>0&&v<Infinity,z=v=>typeof v==='number'&&v>=0&&v<Infinity;
  return p(Is)&&p(n)&&p(Vt)&&(isr===undefined||z(isr))&&(nr===undefined||p(nr))&&(gmin===undefined||z(gmin))&&(bv===undefined||z(bv))&&(ibv===undefined||p(ibv))&&(nbv===undefined||p(nbv));
}
/** Current i(v) and small-signal conductance g(v)=di/dv. Throws RangeError for invalid parameters or non-finite v. */
export function diodeEval(v,params={}){
  if(params.diodeModel==='simple'){
    const {vf,ron,gmin=0,vz=0}=params;
    if(!Number.isFinite(v)||!Number.isFinite(vf)||vf<0||!Number.isFinite(ron)||ron<=0||!Number.isFinite(gmin)||gmin<0)throw new RangeError('Invalid piecewise diode parameters');
    const on=v>vf,zen=vz>0&&v<-vz;   // reverse breakdown (Zener): the same slope 1/RON beyond -VZ
    return {i:(on?(v-vf)/ron:zen?(v+vz)/ron:0)+gmin*v,g:(on||zen?1/ron:0)+gmin};
  }
  // Same values as {...DIODE_DEFAULTS,...params} (own properties override the defaults), read without building an object;
  // the parameters are checked inline and validateDiodeParams runs only to throw its exact error (it was most of the cost).
  const D=DIODE_DEFAULTS,own=(k)=>Object.prototype.hasOwnProperty.call(params,k);
  const Is=own('Is')?params.Is:D.Is,n=own('n')?params.n:D.n,isr=own('isr')?params.isr:D.isr,nr=own('nr')?params.nr:D.nr,
    Vt=own('Vt')?params.Vt:D.Vt,gmin=own('gmin')?params.gmin:D.gmin,bv=own('bv')?params.bv:D.bv,ibv=own('ibv')?params.ibv:D.ibv,nbv=own('nbv')?params.nbv:D.nbv;
  if(!diodeParamsValid(Is,n,isr,nr,Vt,gmin,bv,ibv,nbv))validateDiodeParams({Is,n,isr,nr,Vt,gmin,bv,ibv,nbv});
  if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError(`Diode voltage must be finite (received ${v})`);
  const nVt=n*Vt,x=v/nVt;let e,expm1;
  if(x<=DIODE_MAX_EXPONENT){e=Math.exp(x);expm1=e-1;}
  else{const e0=Math.exp(DIODE_MAX_EXPONENT);e=e0;expm1=e0*(1+x-DIODE_MAX_EXPONENT)-1;}
  let i=Is*expm1+gmin*v,g=Is*e/nVt+gmin;
  if(isr>0){
    const nRvt=nr*Vt,z=v/nRvt;let er,em1;
    if(z<=DIODE_MAX_EXPONENT){er=Math.exp(z);em1=er-1;}
    else{const e0=Math.exp(DIODE_MAX_EXPONENT);er=e0;em1=e0*(1+z-DIODE_MAX_EXPONENT)-1;}
    i+=isr*em1;g+=isr*er/nRvt;
  }
  if(bv>0){
    const nBVt=nbv*Vt,y=-(v+bv)/nBVt;let er,dr;   // PSPICE NBV: reverse-breakdown ideality factor
    if(y<=DIODE_MAX_EXPONENT){er=Math.exp(y);dr=er;}
    else{const e0=Math.exp(DIODE_MAX_EXPONENT);er=e0*(1+y-DIODE_MAX_EXPONENT);dr=e0;}
    i-=ibv*er;g+=ibv*dr/nBVt;
  }
  return {i,g};
}
/** Newton step limiter of a diode junction voltage: the forward exponential (Vcrit) and, with BV > 0, the reverse breakdown exponential (same rule mirrored). */
export function limitDiodeVoltage(vNew,vOld,{nVt,nBVt=nVt,vcrit,bv=0,vcritRev}){
  const f=limitJunction(vNew,vOld,nVt,vcrit);
  if(f.limited||!(bv>0))return f;
  const r=limitJunction(-vNew-bv,-vOld-bv,nBVt,vcritRev);
  return r.limited?{v:-r.v-bv,limited:true}:f;
}

/**
 * Critical junction voltage Vcrit = n Vt ln(n Vt / (sqrt(2) Is)): the voltage at which the
 * curvature radius of i(v) equals its slope-intercept scale, above which Newton steps on the
 * exponential overshoot (Nagel, SPICE2, ERL-M520, 1975).
 */
export function junctionVcrit(Is,n,Vt){
  validateDiodeParams({Is,n,Vt});
  return n*Vt*Math.log(n*Vt/(Math.SQRT2*Is));
}

/**
 * Logarithmic step limiting of a proposed junction voltage (concept: Nagel 1975).
 * With d = vNew - vOld and a = |d| / nVt: if vNew > vcrit and a > 2, the step is compressed to
 *   |d'| = nVt (2 + ln(a - 1)),
 * which equals |d| at a = 2 (continuous) and grows only logarithmically. For d > 0 the result is
 * kept >= vcrit so the map is nondecreasing in vNew; otherwise vNew is returned unchanged.
 * @returns {{v:number,limited:boolean}} limited is true when v !== vNew.
 */
export function limitJunction(vNew,vOld,nVt,vcrit){
  for(const [name,val] of [['vNew',vNew],['vOld',vOld],['nVt',nVt],['vcrit',vcrit]])
    if(typeof val!=='number'||!Number.isFinite(val))throw new RangeError(`limitJunction: ${name} must be finite (received ${val})`);
  if(nVt<=0)throw new RangeError('limitJunction: nVt must be > 0');
  const d=vNew-vOld,a=Math.abs(d)/nVt;
  if(!(vNew>vcrit)||!(a>2))return {v:vNew,limited:false};
  const mag=nVt*(2+Math.log(a-1));
  let v=d>0?vOld+mag:vOld-mag;
  if(d>0)v=Math.max(v,vcrit);
  v=Math.min(v,vNew>vOld?vNew:v);
  return {v,limited:v!==vNew};
}
