/** Classical positive-sequence electromechanical RMS simulation.
 * Algebraic network eliminated at every ODE evaluation; see docs/SEP-RMS.md. */
import { solveLoadFlow } from './load-flow.js';
import { solvePhasorNetwork } from './phasor-network.js';
import { ode45 } from '../core/ode.js';
import { msolve } from '../core/matrix.js';
import * as c from '../core/complex.js';

const positive = (v,name) => {
  if (!(Number.isFinite(v)&&v>0)) throw new RangeError('Invalid '+name);
  return v;
};
function nonnegative(v,name) {
  if (!Number.isFinite(v)||v<0) throw new RangeError('Invalid '+name);
  return v;
}
function complex(v,name) {
  if (!v||!Number.isFinite(v.re)||!Number.isFinite(v.im)) throw new RangeError('Invalid '+name);
  return c.make(v.re,v.im);
}

/** Initialize at a converged flow. Machines: one per PV bus, transient
 * reactance x in system pu; H (s), rating (machine VA/system base VA),
 * damping D (machine pu power per pu speed). PQ injections become a frozen
 * admittance at the operating point, not a constant-power load.
 */
export function simulateRms(network, { machines, fNom=60, tStop=1, maxStep=0.01,
    relTol=1e-7, absTol=1e-9, maxSteps=100000, events=[], loadFlowOptions={},
    method='ode45', step=0.005, newtonTol=1e-10, maxNewton=20 } = {}) {
  if (method!=='ode45'&&method!=='trapezoidal') throw new RangeError('Invalid RMS method: '+method);
  if (method==='trapezoidal'){positive(step,'step');positive(newtonTol,'newtonTol');
    if(!Number.isInteger(maxNewton)||maxNewton<1)throw new RangeError('Invalid maxNewton');}
  positive(fNom,'fNom');positive(tStop,'tStop');positive(maxStep,'maxStep');
  positive(relTol,'relTol');positive(absTol,'absTol');
  if (!Number.isInteger(maxSteps)||maxSteps<1||!Array.isArray(machines)||!machines.length||!Array.isArray(events))
    throw new RangeError('Invalid RMS configuration');
  const flow=solveLoadFlow(network,loadFlowOptions);
  if (!flow.converged) throw new Error('RMS initialization: load flow did not converge: '+flow.reason);
  const byId=new Map(flow.buses.map(b=>[b.id,b])), original=new Map(network.buses.map(b=>[b.id,b]));
  const buses=network.buses.map(b=>({id:b.id,shunt:complex(b.shunt??c.make(),'bus shunt')}));
  const branches=network.branches.map(b=>({...b}));
  const taken=new Set([...buses.map(b=>b.id),...branches.map(b=>b.id)]);
  const unique=key=>{let name=key;while(taken.has(name))name+='_';taken.add(name);return name;};
  const seen=new Set(), machineIds=new Set(), M=[];
  const fixed=new Map();
  for(const b of network.buses) {
    if(b.type==='slack') fixed.set(b.id,byId.get(b.id).voltage);
    if(b.type==='pq'){
      if(b.zip!==undefined) throw new RangeError('RMS ZIP not implemented; explicitly use a PQ equivalent at the operating point');
      const state=byId.get(b.id), mag=c.abs(state.voltage);
      if(mag<1e-10) throw new RangeError('Zero voltage in RMS initialization: '+b.id);
      // Power absorbed by the new shunt equals the negative of external
      // net injection. Existing shunt remains a separate physical term.
      const target=buses.find(x=>x.id===b.id);
      target.shunt=c.add(target.shunt,c.scale(c.conj(state.power),-1/(mag*mag)));
    }
  }
  const y0=[];
  for(const m of machines) {
    if(typeof m.id!=='string'||!m.id||machineIds.has(m.id)||seen.has(m.bus)||original.get(m.bus)?.type!=='pv')
      throw new RangeError('Invalid or duplicate RMS machine/bus: '+m.id);
    machineIds.add(m.id);seen.add(m.bus);
    positive(m.x,'x');positive(m.H,'H');positive(m.rating,'rating');
    const D=nonnegative(m.D??0,'D'), s=byId.get(m.bus);
    const E=c.add(s.voltage,c.mul(c.make(0,m.x),s.netInjection)), mag=positive(c.abs(E),'internal emf');
    const node=unique('@emf:'+m.id), branch=unique('@machine:'+m.id);
    buses.push({id:node,shunt:c.make()});
    branches.push({id:branch,from:node,to:m.bus,z:c.make(0,m.x)});
    y0.push(c.arg(E),0);
    M.push({...m,D,node,branch,mag,pm:s.power.re});
  }
  for(const b of network.buses) if(b.type==='pv'&&!seen.has(b.id)) throw new RangeError('PV bus without RMS machine: '+b.id);
  const physical=new Set(network.buses.map(b=>b.id)), branchIds=new Set(network.branches.map(b=>b.id));
  const originalShunt=new Map(buses.map(b=>[b.id,b.shunt]));
  const extraShunts=new Map();
  // Events refer only to original physical branches/buses or machine ids.
  const eventList=events.map((e,k)=>{
    if(!Number.isFinite(e.time)||e.time<0||e.time>tStop)throw new RangeError('Invalid event time');
    if(e.type==='branch'){
      if(!branchIds.has(e.id)||typeof e.enabled!=='boolean')throw new RangeError('Invalid branch event');
    }else if(e.type==='mechanicalPower'){
      if(!machineIds.has(e.id)||!Number.isFinite(e.value))throw new RangeError('Invalid mechanical power event');
    }else if(e.type==='shunt'){
      if(!physical.has(e.id))throw new RangeError('Invalid shunt event bus');
      complex(e.value,'shunt event');
    }else throw new RangeError('Unknown RMS event: '+e.type);
    return {...e,k};
  }).sort((a,b)=>a.time-b.time||a.k-b.k);
  const apply=e=>{
    if(e.type==='branch')branches.find(b=>b.id===e.id).enabled=e.enabled;
    else if(e.type==='mechanicalPower')M.find(m=>m.id===e.id).pm=e.value;
    else{
      extraShunts.set(e.id,complex(e.value,'shunt'));
      const b=buses.find(b=>b.id===e.id);
      b.shunt=c.add(originalShunt.get(e.id),extraShunts.get(e.id));
    }
  };
  const state=y=>{
    const voltage=new Map(fixed);
    M.forEach((m,i)=>voltage.set(m.node,c.fromPolar(m.mag,y[2*i])));
    const r=solvePhasorNetwork({buses,branches},{voltages:voltage});
    const byBranch=new Map(r.branches.map(b=>[b.id,b]));
    const gen=M.map((m,i)=>{
      const pe=byBranch.get(m.branch).fromPower.re;
      return {id:m.id,delta:y[2*i],speed:y[2*i+1],frequency:fNom*(1+y[2*i+1]),
        pe,pm:m.pm,emf:m.mag,current:byBranch.get(m.branch).fromCurrent};
    });
    return {r,gen};
  };
  const rhs=(_t,y)=>{
    const {gen}=state(y);
    return gen.flatMap((g,i)=>[2*Math.PI*fNom*g.speed,
      (g.pm-g.pe-M[i].D*M[i].rating*g.speed)/(2*M[i].H*M[i].rating)]);
  };
  const first=state(y0);
  const initialResidual=Math.max(...rhs(0,y0).map(Math.abs),
    ...first.r.buses.filter(b=>physical.has(b.id)).map(b=>c.abs(c.sub(b.voltage,byId.get(b.id).voltage))));
  if(initialResidual>Math.max(1e-7,100*(loadFlowOptions.tolerance??1e-9)))
    throw new Error('Inconsistent RMS initial state: '+initialResidual);
  const samples=[],stats={nsteps:0,nfailed:0,nfevals:0};
  if (method==='trapezoidal') stats.newtonIterations=0;
  /** Implicit trapezoidal (Tustin) over [t,end] in equal steps no longer than `step`.
   * Solves y1 = y0 + h/2 (f(y0)+f(y1)) by Newton with a finite-difference Jacobian
   * of the network-eliminated derivative. Fixed step, so the event is hit exactly. */
  const trapezoid=(t0,end,yStart,onStep)=>{
    const n=Math.max(1,Math.ceil((end-t0)/step-1e-9)), h=(end-t0)/n, N=yStart.length;
    let y=yStart.slice(),f0=rhs(t0,y);stats.nfevals++;
    for(let k=1;k<=n;k++){
      if(stats.nsteps+stats.nfailed>=maxSteps)throw new Error('RMS step budget exhausted');
      const t1=k===n?end:t0+k*h;
      let y1=y.map((v,i)=>v+h*f0[i]),f1,ok=false;
      for(let it=0;it<maxNewton;it++){
        f1=rhs(t1,y1);stats.nfevals++;
        const g=y1.map((v,i)=>v-y[i]-h/2*(f0[i]+f1[i]));
        const J=Array.from({length:N},(_,i)=>Array.from({length:N},(_,j)=>i===j?1:0));
        for(let j=0;j<N;j++){
          const d=1e-7*Math.max(1,Math.abs(y1[j])),yp=y1.slice();yp[j]+=d;
          const fp=rhs(t1,yp);stats.nfevals++;
          for(let i=0;i<N;i++)J[i][j]-=h/2*(fp[i]-f1[i])/d;
        }
        const dy=msolve(J,g.map(v=>[v])).map(r=>r[0]);
        y1=y1.map((v,i)=>v-dy[i]);stats.newtonIterations++;
        if(Math.max(...dy.map(Math.abs))<newtonTol){ok=true;break;}
      }
      if(!ok)throw new Error('RMS Newton did not converge at t='+t1);
      f0=rhs(t1,y1);stats.nfevals++;stats.nsteps++;
      y=y1;onStep(t1,y,k===n);
    }
    return y;
  };
  const record=(time,y,side)=>{
    const {r,gen}=state(y);
    samples.push({time,side,buses:r.buses.filter(b=>physical.has(b.id)).map(b=>({id:b.id,voltage:b.voltage})),
      machines:gen,branches:r.branches.filter(b=>branchIds.has(b.id))});
  };
  let t=0,y=y0,at=0;
  record(t,y,eventList[0]?.time===0?'before':'normal');
  while(t<tStop||at<eventList.length){
    while(at<eventList.length&&eventList[at].time===t){
      const start=at;
      while(at<eventList.length&&eventList[at].time===t)apply(eventList[at++]);
      if(at>start)record(t,y,'after');
    }
    if(t===tStop)break;
    const end=eventList[at]?.time??tStop;
    const budget=maxSteps-stats.nsteps-stats.nfailed;
    if(budget<1)throw new Error('RMS step budget exhausted');
    if(method==='trapezoidal'){
      y=trapezoid(t,end,y,(tt,yy,last)=>record(tt,yy,last&&eventList[at]?.time===end?'before':'normal'));
      t=end;continue;
    }
    const r=ode45(rhs,[t,end],y,{MaxStep:maxStep,RelTol:relTol,AbsTol:absTol,Refine:1,MaxSteps:budget});
    Object.keys(stats).forEach(k=>stats[k]+=r.stats[k]);
    for(let j=1;j<r.t.length;j++){
      const last=j===r.t.length-1;
      record(last?end:r.t[j],r.y[j],last&&eventList[at]?.time===end?'before':'normal');
    }
    t=end;y=r.y.at(-1);
  }
  return {initialFlow:flow,initialResidual,samples,stats};
}
