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
    method='ode45', step=0.005, newtonTol=1e-10, maxNewton=20, controllers=[], zipVmin=0.7 } = {}) {
  if (!Array.isArray(controllers)) throw new RangeError('Invalid RMS controllers');
  if(!(zipVmin>0&&zipVmin<=1))throw new RangeError('Invalid zipVmin');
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
  const fixed=new Map(), zips=[];
  for(const b of network.buses) {
    if(b.type==='slack') fixed.set(b.id,byId.get(b.id).voltage);
    if(b.type==='pq'){
      const state=byId.get(b.id), mag=c.abs(state.voltage);
      if(mag<1e-10) throw new RangeError('Zero voltage in RMS initialization: '+b.id);
      if(b.zip!==undefined){
        // ZIP load: the admittance follows the bus voltage during the run (zipShunt). Below zipVmin·V0 every part behaves as constant impedance.
        const v0=b.v0??1;
        if(!(v0>0)||!Array.isArray(b.zip?.p)||!Array.isArray(b.zip?.q))throw new RangeError('Invalid ZIP load: '+b.id);
        // the load flow has no floor: a start below it would give the dynamics a different load than the flow solved (an artificial transient)
        if(mag/v0<zipVmin)throw new RangeError('RMS ZIP load starts below zipVmin·V0 ('+(mag/v0).toFixed(4)+' < '+zipVmin+'): '+b.id+'; lower zipVmin or fix the operating point');
        zips.push({id:b.id,p:b.p,q:b.q,zp:b.zip.p,zq:b.zip.q,v0,vmin:zipVmin,mag});
        continue;
      }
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
    if(m.Tdo!==undefined)positive(m.Tdo,'Tdo');
    const D=nonnegative(m.D??0,'D'), s=byId.get(m.bus);
    const E=c.add(s.voltage,c.mul(c.make(0,m.x),s.netInjection)), mag=positive(c.abs(E),'internal emf');
    const node=unique('@emf:'+m.id), branch=unique('@machine:'+m.id);
    buses.push({id:node,shunt:c.make()});
    branches.push({id:branch,from:node,to:m.bus,z:c.make(0,m.x)});
    M.push({...m,D,node,branch,mag,pm:s.power.re,off:y0.length,dyn:m.Tdo!==undefined});
    y0.push(c.arg(E),0);if(m.Tdo!==undefined)y0.push(mag);
  }
  for(const b of network.buses) if(b.type==='pv'&&!seen.has(b.id)) throw new RangeError('PV bus without RMS machine: '+b.id);
  const physical=new Set(network.buses.map(b=>b.id)), branchIds=new Set(network.branches.map(b=>b.id));
  const originalShunt=new Map(buses.map(b=>[b.id,b.shunt]));
  const extraShunts=new Map();
  // Events refer only to original physical branches/buses or machine ids.
  // Controllers may declare `breaks`: instants where their output jumps (a step block). They are integration breaks without a network change,
  // so the jump is not anticipated by the implicit rule or by the last stage of ode45 (the derivative at the end of the interval is the left limit).
  const breaks=controllers.flatMap(k=>Array.isArray(k?.breaks)?k.breaks:[]).filter(q=>Number.isFinite(q)&&q>0&&q<=tStop).map(time=>({type:'mark',time}));
  // Sampled controllers (`dt` and `tick`): a tick at every multiple of dt, applied after the network events of the same instant. Silent: no extra samples.
  const ticks=controllers.flatMap(k=>k?.type==='system'&&k.dt>0?Array.from({length:Math.floor(tStop/k.dt+1e-9)},(_,j)=>({type:'tick',time:Math.min(tStop,(j+1)*k.dt),src:k})):[]);
  // A tick that falls within rounding of another event (j*dt against a typed 0.27 s, or tStop) takes that instant, so the network change is applied first and
  // the pair is never split into two instants a rounding error apart.
  const instants=[...events,...breaks].map(e=>e.time).filter(Number.isFinite).concat(tStop);
  for(const q of ticks){const tol=1e-6*q.src.dt,hit=instants.find(x=>Math.abs(x-q.time)<=tol);if(hit!==undefined)q.time=hit;}
  const eventList=[...events,...breaks,...ticks].map((e,k)=>{
    if(!Number.isFinite(e.time)||e.time<0||e.time>tStop)throw new RangeError('Invalid event time');
    if(e.type==='branch'){
      if(!branchIds.has(e.id)||typeof e.enabled!=='boolean')throw new RangeError('Invalid branch event');
    }else if(e.type==='mechanicalPower'){
      if(!machineIds.has(e.id)||!Number.isFinite(e.value))throw new RangeError('Invalid mechanical power event');
    }else if(e.type==='mark'||e.type==='tick'){
      // integration break only (a tick also samples its controller)
    }else if(e.type==='shunt'){
      if(!physical.has(e.id))throw new RangeError('Invalid shunt event bus');
      complex(e.value,'shunt event');
    }else throw new RangeError('Unknown RMS event: '+e.type);
    return {...e,k};
  }).sort((a,b)=>a.time-b.time||a.k-b.k);
  const apply=e=>{
    if(e.type==='branch')branches.find(b=>b.id===e.id).enabled=e.enabled;
    else if(e.type==='mechanicalPower')M.find(m=>m.id===e.id).pm=e.value;
    else if(e.type==='mark'){}
    else if(e.type==='tick'){const ctl=C.find(q=>q.src===e.src),ms=ctl.ms,gen=state(y).gen;e.src.tick(e.time,Object.fromEntries(ms.map(i=>[M[i].id,{...gen[i],pm:M[i].pm,efd:gen[i].emf,time:e.time}])));}
    else{
      extraShunts.set(e.id,complex(e.value,'shunt'));
      const b=buses.find(b=>b.id===e.id);
      b.shunt=c.add(originalShunt.get(e.id),extraShunts.get(e.id));
    }
  };
  /** ZIP law of a bus (injection P, Q in pu, negative = load) at voltage magnitude m, and the shunt admittance that draws it. */
  const zipPower=(z,m)=>{
    const low=m/z.v0<z.vmin,u=low?z.vmin:m/z.v0,f=low?(m/z.v0/z.vmin)**2:1;
    return {p:f*z.p*(z.zp[0]*u*u+z.zp[1]*u+z.zp[2]),q:f*z.q*(z.zq[0]*u*u+z.zq[1]*u+z.zq[2])};
  };
  const zipShunt=(z,m)=>{
    // Y = −conj(S)/m²; below the floor S ∝ m², so Y is constant (no division by a small m)
    const low=m/z.v0<z.vmin,{p,q}=zipPower(z,m),den=m*m;
    if(!low)return c.make(-p/den,q/den);
    const u=z.vmin,P=z.p*(z.zp[0]*u*u+z.zp[1]*u+z.zp[2]),Q=z.q*(z.zq[0]*u*u+z.zq[1]*u+z.zq[2]),d=(u*z.v0)**2;
    return c.make(-P/d,Q/d);
  };
  const solveNetwork=(voltage)=>{
    if(!zips.length)return solvePhasorNetwork({buses,branches},{voltages:voltage});
    const byZip=new Map(zips.map(z=>[z.id,z]));
    for(let it=0;it<80;it++){
      const r=solvePhasorNetwork({buses:buses.map(b=>byZip.has(b.id)?{...b,shunt:c.add(b.shunt,zipShunt(byZip.get(b.id),byZip.get(b.id).mag))}:b),branches},{voltages:voltage});
      let d=0;
      for(const z of zips){const m=c.abs(r.buses.find(q=>q.id===z.id).voltage);d=Math.max(d,Math.abs(m-z.mag)/z.v0);z.mag=m;}
      if(d<1e-13)return r;
    }
    throw new Error('RMS ZIP load voltage did not converge');
  };
  const state=y=>{
    const voltage=new Map(fixed);
    M.forEach(m=>voltage.set(m.node,c.fromPolar(m.dyn?y[m.off+2]:m.mag,y[m.off])));
    const r=solveNetwork(voltage);
    const byBranch=new Map(r.branches.map(b=>[b.id,b]));
    const byNode=new Map(r.buses.map(b=>[b.id,b]));
    const gen=M.map(m=>{
      const pe=byBranch.get(m.branch).fromPower.re, speed=y[m.off+1];
      const meas={delta:y[m.off],speed,frequency:fNom*(1+speed),pe,
        emf:m.dyn?y[m.off+2]:m.mag,vt:c.abs(byNode.get(m.bus).voltage)};
      return {id:m.id,delta:meas.delta,speed,frequency:meas.frequency,
        pe,pm:m.pm,emf:meas.emf,current:byBranch.get(m.branch).fromCurrent,vt:meas.vt};
    });
    return {r,gen};
  };
  // Controllers: states appended after the machine states; derivative and outputs
  // are evaluated together with the machine equations so that implicit methods
  // solve network, machines and control at once.
  const C=[];
  const ctlIds=new Set();
  const nMachineStates=y0.length;
  const gen0=state(y0).gen;
  for(const k of controllers){
    if(!k||typeof k.id!=='string'||!k.id||ctlIds.has(k.id))throw new RangeError('Invalid or duplicate RMS controller');
    ctlIds.add(k.id);
    if(k.type==='system'){   // one controller for several machines: init(meas)->x0|null, derive(t,x,meas)->{dx,efd:{id:v},pm:{id:v}}; meas is keyed by machine id
      if(typeof k.derive!=='function'||typeof k.init!=='function'||!Array.isArray(k.machines))throw new RangeError('System controller needs machines, init and derive: '+k.id);
      const ms=k.machines.map(id=>{const i=M.findIndex(m=>m.id===id);if(i<0)throw new RangeError('Controller machine not found: '+k.id+' / '+id);return i;});
      const measOf=(gen,t)=>Object.fromEntries(ms.map(i=>[M[i].id,{...gen[i],pm:M[i].pm,efd:gen[i].emf,time:t}]));
      const x0=k.init(measOf(gen0,0));
      if(!Array.isArray(x0)||!x0.every(Number.isFinite))throw new RangeError('System controller initialization failed: '+k.id);
      const ctl={id:k.id,system:true,off:y0.length,n:x0.length,type:'system',ms,src:k};
      ctl.derive=(t,x,gen)=>{
        const o=k.derive(t,x,measOf(gen,t));
        if(!o||!Array.isArray(o.dx)||o.dx.length!==x.length||!o.dx.every(Number.isFinite))throw new RangeError('Invalid controller derivative: '+k.id);
        for(const [key,slot] of [['efd','efdCtl'],['pm','pmCtl']])for(const [id,v] of Object.entries(o[key]??{})){
          const m=M.find(q=>q.id===id);
          if(!m||!Number.isFinite(v)||!ms.includes(M.indexOf(m)))throw new RangeError('Invalid controller output: '+k.id+' / '+id);
          if(key==='efd'&&!m.dyn)throw new RangeError('Controller efd needs machine Tdo: '+k.id);
          if(m[slot]&&m[slot]!==ctl)throw new RangeError('Machine already has a '+key+' controller: '+m.id);
          m[slot]=ctl;
        }
        return {dx:o.dx,efdBy:o.efd??{},pmBy:o.pm??{}};
      };
      y0.push(...x0);
      ctl.derive(0,x0,gen0); // registers the machines it commands
      C.push(ctl);continue;
    }
    const mi=M.findIndex(m=>m.id===k.machine);
    if(mi<0)throw new RangeError('Controller machine not found: '+k.id);
    const m=M[mi], g0=gen0[mi], ctl={id:k.id,m,off:y0.length,type:k.type};
    if(k.type==='avr'){
      if(!Number.isFinite(k.Ka))throw new RangeError('AVR needs Ka: '+k.id);
      if(!m.dyn)throw new RangeError('AVR requires machine Tdo: '+k.id);
      if(m.efdCtl)throw new RangeError('Machine already has a field controller: '+m.id);
      m.efdCtl=ctl;positive(k.Ta??0.05,'Ta');
      Object.assign(ctl,{Ka:k.Ka,Ta:k.Ta??0.05,vref:k.vref??g0.vt,efd0:g0.emf,
        lo:k.efdMin??-Infinity,hi:k.efdMax??Infinity,n:1});
      ctl.derive=(_t,x,g)=>({dx:[(ctl.efd0+ctl.Ka*(ctl.vref-g.vt)-x[0])/ctl.Ta],efd:Math.min(ctl.hi,Math.max(ctl.lo,x[0]))});
      y0.push(g0.emf);
    }else if(k.type==='governor'){
      if(m.pmCtl)throw new RangeError('Machine already has a speed controller: '+m.id);
      m.pmCtl=ctl;positive(k.R,'R');positive(k.Tg??0.2,'Tg');
      Object.assign(ctl,{R:k.R,Tg:k.Tg??0.2,n:1});
      ctl.derive=(_t,x,g)=>({dx:[(m.pm-m.rating/ctl.R*g.speed-x[0])/ctl.Tg],pm:x[0]});
      y0.push(m.pm);
    }else if(k.type==='custom'){
      if(typeof k.derive!=='function'||typeof k.init!=='function')throw new RangeError('Custom controller needs init and derive: '+k.id);
      const x0=k.init({...g0,pm:m.pm,efd:g0.emf,time:0});
      if(!Array.isArray(x0)||!x0.every(Number.isFinite))throw new RangeError('Invalid controller initial state: '+k.id);
      ctl.n=x0.length;ctl.custom=k;
      ctl.derive=(t,x,g)=>{
        const o=k.derive(t,x,{...g,pm:m.pm,efd:g.emf,time:t});
        if(!o||!Array.isArray(o.dx)||o.dx.length!==x.length||!o.dx.every(Number.isFinite))throw new RangeError('Invalid controller derivative: '+k.id);
        for(const out of ['efd','pm'])if(o[out]!==undefined){
          if(!Number.isFinite(o[out]))throw new RangeError('Invalid controller output: '+k.id);
          if(out==='efd'&&!m.dyn)throw new RangeError('Controller efd needs machine Tdo: '+k.id);
          const slot=out==='efd'?'efdCtl':'pmCtl';
          if(m[slot]&&m[slot]!==ctl)throw new RangeError('Machine already has a '+out+' controller: '+m.id);
          m[slot]=ctl;
        }
        return o;
      };
      y0.push(...x0);
    }else throw new RangeError('Unknown RMS controller type: '+k.type);
    C.push(ctl);
  }
  const rhsFull=(t,y)=>{
    const {gen}=state(y),out=new Map(),dyC=[];
    for(const ctl of C){
      const x=y.slice(ctl.off,ctl.off+ctl.n);
      let o=ctl.derive(t,x,ctl.system?gen:gen[M.indexOf(ctl.m)]);
      if(!ctl.system)o={dx:o.dx,efdBy:o.efd===undefined?{}:{[ctl.m.id]:o.efd},pmBy:o.pm===undefined?{}:{[ctl.m.id]:o.pm}};
      out.set(ctl,o);dyC.push(...o.dx);
    }
    const dyM=[];
    M.forEach((m,i)=>{
      const g=gen[i],pmOut=m.pmCtl&&out.get(m.pmCtl)?.pmBy[m.id],pm=pmOut??m.pm;
      m.pmNow=pm;
      dyM.push(2*Math.PI*fNom*g.speed,(pm-g.pe-m.D*m.rating*g.speed)/(2*m.H*m.rating));
      if(m.dyn){const ef=m.efdCtl&&out.get(m.efdCtl)?.efdBy[m.id];m.efdNow=ef??m.mag;dyM.push((m.efdNow-g.emf)/m.Tdo);}
    });
    return [...dyM,...dyC];
  };
  // `leftAt`: the interval being integrated ends at this instant, so derivatives there are left limits (controller jumps belong to the next interval)
  let leftAt=NaN;
  const rhs=(t,y)=>rhsFull(t===leftAt?t-Math.max(1,Math.abs(t))*1e-11:t,y);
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
    const keep=leftAt;leftAt=side==='before'?time:NaN;rhs(time,y);leftAt=keep; // refreshes the actual mechanical power and field voltage of this state
    gen.forEach((g,i)=>{g.pmMech=M[i].pmNow;if(M[i].dyn)g.efd=M[i].efdNow;});
    samples.push({time,side,buses:r.buses.filter(b=>physical.has(b.id)).map(b=>({id:b.id,voltage:b.voltage})),
      controllers:C.map(k=>({id:k.id,machine:k.m?.id??null,states:y.slice(k.off,k.off+k.n)})),
      machines:gen,branches:r.branches.filter(b=>branchIds.has(b.id)),
      loads:zips.map(z=>{const m=c.abs(r.buses.find(q=>q.id===z.id).voltage),w=zipPower(z,m);return {bus:z.id,p:-w.p,q:-w.q};})});
  };
  let t=0,y=y0,at=0;
  const loudAt=(time)=>{for(let i=at;i<eventList.length&&eventList[i].time===time;i++)if(eventList[i].type!=='tick')return true;return false;};
  record(t,y,loudAt(0)?'before':'normal');
  while(t<tStop||at<eventList.length){
    while(at<eventList.length&&eventList[at].time===t){
      let loud=false;
      while(at<eventList.length&&eventList[at].time===t){const e=eventList[at++];apply(e);if(e.type!=='tick')loud=true;}
      if(loud)record(t,y,'after');
    }
    if(t===tStop)break;
    const end=eventList[at]?.time??tStop;
    const budget=maxSteps-stats.nsteps-stats.nfailed;
    if(budget<1)throw new Error('RMS step budget exhausted');
    leftAt=end;
    if(method==='trapezoidal'){
      y=trapezoid(t,end,y,(tt,yy,last)=>record(tt,yy,last&&loudAt(end)?'before':'normal'));
      t=end;continue;
    }
    const r=ode45(rhs,[t,end],y,{MaxStep:maxStep,RelTol:relTol,AbsTol:absTol,Refine:1,MaxSteps:budget});
    Object.keys(stats).forEach(k=>stats[k]+=r.stats[k]);
    for(let j=1;j<r.t.length;j++){
      const last=j===r.t.length-1;
      record(last?end:r.t[j],r.y[j],last&&loudAt(end)?'before':'normal');
    }
    t=end;y=r.y.at(-1);
  }
  return {initialFlow:flow,initialResidual,samples,stats};
}
