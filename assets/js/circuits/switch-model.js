// Voltage-controlled switch (SPICE `S<name> n+ n- nc+ nc- <model>`, `.model <model> SW(VT=.. VH=.. RON=.. ROFF=..)`).
// Smooth, memoryless model so that the Newton solvers (DC, transient, small-signal AC) see a differentiable device:
//   vc = V(nc+) - V(nc-), s = (1 + tanh((vc - VT) / w)) / 2, g = (1/ROFF) (ROFF/RON)^s   (log-interpolated conductance, ROFF at s = 0, RON at s = 1)
//   i = g (V(n+) - V(n-)) flows n+ -> n-;   di/dv = g,  di/dvc = (dg/dvc) (V(n+) - V(n-)),  dg/dvc = g ln(ROFF/RON) (1 - tanh^2) / (2 w)
// The transition width w is VH when VH > 0 (in SPICE VH is the hysteresis half-width; this model has no memory, so it is read as the
// half-width of the switching region instead) and SWITCH_MIN_WIDTH otherwise. Written from the equations above.
export const SWITCH_DEFAULTS=Object.freeze({vt:0,vh:0,ron:1,roff:1e6});
export const SWITCH_MIN_WIDTH=1e-3;
export const SWITCH_MODEL_PARAMS=Object.freeze(['VT','VH','RON','ROFF']);
export function validateSwitchParams(p){
  for(const k of ['vt','vh','ron','roff'])if(!Number.isFinite(p[k]))throw new RangeError(`Switch parameter ${k.toUpperCase()} must be a finite number`);
  if(!(p.ron>0&&p.roff>0))throw new RangeError('Switch parameters RON and ROFF must be > 0');
  if(!(p.vh>=0))throw new RangeError('Switch parameter VH must be >= 0');
  return p;
}
/** Conductance, its derivative with respect to the control voltage and the state s in [0,1] at control voltage vc. */
export function switchEval(vc,{vt,vh,ron,roff,vSwitch}){
  if(vSwitch){
    const {von,voff}=vSwitch,d=von-voff,s=(vc-voff)/d;
    if(s>1)return {g:1/ron,dg:0,s:1};
    if(s<=0)return {g:1/roff,dg:0,s:0};
    const u=2*s-1,lr=Math.log(ron/roff),r=Math.exp(0.5*(Math.log(ron)+Math.log(roff))+0.75*lr*u-0.25*lr*u*u*u),g=1/r;
    return {g,dg:-g*1.5*lr*(1-u*u)/d,s};
  }
  const w=Math.max(vh,SWITCH_MIN_WIDTH),th=Math.tanh((vc-vt)/w),s=0.5*(1+th),lnr=Math.log(roff/ron);
  const g=(1/roff)*Math.exp(lnr*s);
  return {g,dg:g*lnr*0.5*(1-th*th)/w,s};
}
