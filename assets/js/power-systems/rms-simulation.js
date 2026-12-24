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
    method='ode45', step=0.005, newtonTol=1e-10, maxNewton=20, controllers=[], zipVmin=0.7, relays=[], relayDt=0.005, svcs=[], oltcs=[], oltcDt=0.1, inverters=[] } = {}) {
  if(!Array.isArray(svcs))throw new RangeError('Invalid RMS static compensators');
  if(!Array.isArray(inverters))throw new RangeError('Invalid RMS inverters');
  if(!Array.isArray(oltcs))throw new RangeError('Invalid RMS tap changers');positive(oltcDt,'oltcDt');
  if(!Array.isArray(relays))throw new RangeError('Invalid RMS relays');positive(relayDt,'relayDt');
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
  const seen=new Set(), machineIds=new Set(), M=[], physical0=new Set(network.buses.map(b=>b.id));
  const invBus=new Set(inverters.filter(q=>q?.kind!=='meter').map(q=>q?.bus));
  const fixed=new Map(), zips=[], loadY=new Map(), shed=new Map();   // loadY: admittance of the frozen PQ load of a bus; shed: shunt removed by load-shedding relays
  for(const b of network.buses) {
    // a machine on the slack bus is the reference of the initial flow only: in the dynamics it is free (no infinite bus)
    if(b.type==='slack'&&!machines.some(m=>m?.bus===b.id)) fixed.set(b.id,byId.get(b.id).voltage);
    if(b.type==='pq'&&invBus.has(b.id)){continue;}   // a controlled shunt source: its current is a commanded injection, not a frozen load
    if(b.type==='pq'){
      const state=byId.get(b.id), mag=c.abs(state.voltage);
      if(mag<1e-10) throw new RangeError('Zero voltage in RMS initialization: '+b.id);
      if(b.zip!==undefined){
        // ZIP load: the admittance follows the bus voltage during the run (zipShunt). Below zipVmin·V0 every part behaves as constant impedance.
        const v0=b.v0??1;
        if(!(v0>0)||!Array.isArray(b.zip?.p)||!Array.isArray(b.zip?.q))throw new RangeError('Invalid ZIP load: '+b.id);
        // the load flow has no floor: a start below it would give the dynamics a different load than the flow solved (an artificial transient)
        if(mag/v0<zipVmin)throw new RangeError('RMS ZIP load starts below zipVmin·V0 ('+(mag/v0).toFixed(4)+' < '+zipVmin+'): '+b.id+'; lower zipVmin or fix the operating point');
        const fk=b.freq??{kp:0,kq:0};
        if(!Number.isFinite(fk.kp)||!Number.isFinite(fk.kq))throw new RangeError('Invalid load frequency coefficients: '+b.id);
        zips.push({id:b.id,p:b.p,q:b.q,zp:b.zip.p,zq:b.zip.q,v0,vmin:zipVmin,mag,k:1,kp:fk.kp,kq:fk.kq,fp:1,fq:1});
        continue;
      }
      // Power absorbed by the new shunt equals the negative of external
      // net injection. Existing shunt remains a separate physical term.
      const target=buses.find(x=>x.id===b.id);
      const yLoad=c.scale(c.conj(state.power),-1/(mag*mag));
      target.shunt=c.add(target.shunt,yLoad);loadY.set(b.id,yLoad);
    }
  }
  const y0=[];
  for(const m of machines) {
    if(typeof m.id!=='string'||!m.id||machineIds.has(m.id)||seen.has(m.bus)||!['pv','slack'].includes(original.get(m.bus)?.type))
      throw new RangeError('Invalid or duplicate RMS machine/bus: '+m.id);
    machineIds.add(m.id);seen.add(m.bus);
    positive(m.x,'x');positive(m.H,'H');positive(m.rating,'rating');
    if(m.Tdo!==undefined)positive(m.Tdo,'Tdo');
    const D=nonnegative(m.D??0,'D'), s=byId.get(m.bus);
    if(m.kind==='induction'){
      // Induction motor, third order (stator transients neglected): emf E' behind Rs + jX' with dE'/dt = −jωs·s·E' − (E' − j(X−X')·I)/T0' and
      // 2H·dω/dt = Te − Tl, ω = 1 − s. Te = −Pe (air-gap power at synchronous speed, pu); the load torque Tl = −pm + D·(s0 − s) keeps the start in balance.
      positive(m.X,'X');positive(m.T0,'T0');nonnegative(m.r??0,'r');
      if(!(m.X>m.x))throw new RangeError('Invalid induction reactances: '+m.id);
      const Iin=c.scale(s.netInjection,-1),E=c.add(s.voltage,c.mul(c.make(m.r??0,m.x),s.netInjection));
      // steady state of the emf equation gives the slip; it must be real, else the flow and the model disagree (core loss Rc, for instance)
      const w=c.div(c.add(c.scale(E,-1),c.mul(c.make(0,m.X-m.x),Iin)),c.mul(c.make(0,2*Math.PI*fNom*m.T0),E));
      if(Math.abs(w.im)>1e-6*Math.max(1,Math.abs(w.re)))throw new RangeError('Induction machine does not match the load flow (slip not real): '+m.id);
      const node=unique('@emf:'+m.id), branch=unique('@machine:'+m.id);
      buses.push({id:node,shunt:c.make()});
      branches.push({id:branch,from:node,to:m.bus,z:c.make(m.r??0,m.x)});
      const pe0=c.mul(E,c.conj(s.netInjection)).re;
      M.push({...m,D,node,branch,mag:c.abs(E),pm:pe0,s0:w.re,off:y0.length,dyn:false,induction:true});
      y0.push(E.re,E.im,w.re);continue;
    }
    // Third-order (transient) model of the field-controlled synchronous machine, used when Xd, Xq and Tdo are given (docs/SEP-RMS-ANATEM.md §8): the network sees the
    // emf E_F behind X'd = x, E_F = e^{jδ}·(E'q − j(Xq − X'd)·Iq), with δ the angle of the q axis (the emf behind Xq), and
    //   Tdo·dE'q/dt = Efd − E'q − (Xd − X'd)·Idm      (Idm: demagnetizing d-axis current, positive for a lagging current out of the machine)
    // Efd at the start is E'q + (Xd − X'd)·Idm from the load flow. `model: 'classic'` keeps the constant-flux model (one reactance x, dE/dt = (Efd − E)/Tdo).
    const tr=m.Tdo!==undefined&&m.Xd!==undefined&&m.model!=='classic';
    if(tr){
      positive(m.Xd,'Xd');positive(m.Xq??m.x,'Xq');
      if(!(m.Xd>m.x))throw new RangeError('Invalid machine reactances (Xd must exceed X\'d): '+m.id);
      const Xq=m.Xq??m.x,I=s.netInjection,Eqv=c.add(s.voltage,c.mul(c.make(0,Xq),I)),d0=c.arg(Eqv),Ir=c.mul(I,c.fromPolar(1,-d0));
      const idm=-Ir.im,Epq=c.abs(Eqv)-(Xq-m.x)*idm,efd0=Epq+(m.Xd-m.x)*idm;
      positive(Epq,'transient emf');
      const node=unique('@emf:'+m.id), branch=unique('@machine:'+m.id);
      buses.push({id:node,shunt:c.make()});
      branches.push({id:branch,from:node,to:m.bus,z:c.make(0,m.x)});
      M.push({...m,D,node,branch,mag:Epq,pm:s.power.re,off:y0.length,dyn:true,tr:true,xq:Xq,xd:m.Xd,efd0,iqg:Ir.re,salient:Math.abs(Xq-m.x)>1e-12});
      y0.push(d0,0,Epq);continue;
    }
    const E=c.add(s.voltage,c.mul(c.make(0,m.x),s.netInjection)), mag=positive(c.abs(E),'internal emf');
    const node=unique('@emf:'+m.id), branch=unique('@machine:'+m.id);
    buses.push({id:node,shunt:c.make()});
    branches.push({id:branch,from:node,to:m.bus,z:c.make(0,m.x)});
    M.push({...m,D,node,branch,mag,pm:s.power.re,off:y0.length,dyn:m.Tdo!==undefined});
    y0.push(c.arg(E),0);if(m.Tdo!==undefined)y0.push(mag);
  }
  for(const b of network.buses) if(b.type==='pv'&&!seen.has(b.id)) throw new RangeError('PV bus without RMS machine: '+b.id);
  const physical=physical0, branchIds=new Set(network.branches.map(b=>b.id));
  // Controlled shunt sources (docs/SEP-RMS-INVERTER.md): a Norton pair at a bus, a commanded current Is (complex, pu, network frame, held between controller samples) with a
  // parallel admittance Y. kind 'current': {y?} (default 0); kind 'voltage': {z} series impedance, Is = E/z and Y = 1/z with E the commanded emf. The terminal current
  // injected into the network is Is − Y·V. The start is the load-flow injection at the bus (Is0 = I0 + Y·V0, or E0 = V0 + z·I0).
  // Several controlled sources may share a bus: each starts with its `share` of the bus flow injection (a complex or real fraction of the CURRENT, default 1/n; with S = V·conj(I) a source starting at power S_k takes conj(S_k/ΣS); the shares of a bus add to 1),
  // the network sees the sum of their Norton injections and admittances, and the measures (current, power) stay per source.
  const perBus=new Map();for(const q of inverters)if(q&&q.kind!=='meter')perBus.set(q.bus,[...(perBus.get(q.bus)??[]),q]);
  const shareOf=new Map();
  for(const [bus,list] of perBus){
    const sh=list.map(q=>q.share===undefined?c.make(1/list.length,0):complex(q.share,'inverter share')),sum=sh.reduce((a,b)=>c.add(a,b),c.make());
    if(c.abs(c.sub(sum,c.make(1,0)))>1e-6)throw new RangeError('Inverter shares on bus '+bus+' must add to 1');
    list.forEach((q,i)=>shareOf.set(q,sh[i]));
  }
  const invIds=new Set(),INV=inverters.map(q=>{
    if(!q||typeof q.id!=='string'||!q.id||invIds.has(q.id)||machineIds.has(q.id)||!['current','voltage','meter'].includes(q.kind)||!physical0.has(q.bus)||(q.kind!=='meter'&&original.get(q.bus)?.type!=='pq'))throw new RangeError('Invalid or duplicate inverter: '+q?.id);
    invIds.add(q.id);
    const s0=byId.get(q.bus),V0=s0.voltage,I0=q.kind==='meter'?s0.netInjection:c.mul(s0.netInjection,shareOf.get(q));
    if(q.kind==='meter')return {id:q.id,bus:q.bus,kind:'meter',y:c.make(),cmd:c.make(),cmd0:c.make(),V0,I0:c.make()};   // only reads the bus phasor
    let y;
    if(q.kind==='voltage'){const z=complex(q.z,'inverter z');if(!(c.abs(z)>0))throw new RangeError('Invalid inverter impedance: '+q.id);y=c.div(c.make(1,0),z);}
    else y=q.y===undefined?c.make():complex(q.y,'inverter y');
    const bus=buses.find(b=>b.id===q.bus);bus.shunt=c.add(bus.shunt,y);
    const cmd=q.kind==='voltage'?c.mul(c.add(V0,c.mul(c.div(c.make(1,0),y),I0)),y):c.add(I0,c.mul(y,V0));
    return {id:q.id,bus:q.bus,kind:q.kind,y,cmd,cmd0:cmd,V0,I0};
  });
  const originalShunt=new Map(buses.map(b=>[b.id,b.shunt]));
  // Static var compensators (docs/SEP-RMS-ANATEM.md): a controlled susceptance B at a bus (pu on the system base, + = capacitive), first-order lag towards the voltage-control
  // law  Bref = (Vref − V)/droop · (bmax if positive, |bmin| if negative), clamped to [bmin, bmax]. Vref is the bus voltage of the load flow, so the start is at rest with B = 0.
  const svcIds=new Set(),SV=svcs.map(q=>{
    if(!q||typeof q.id!=='string'||!q.id||svcIds.has(q.id)||!physical.has(q.bus)||!byId.get(q.bus))throw new RangeError('Invalid or duplicate static compensator: '+q?.id);
    svcIds.add(q.id);
    nonnegative(q.bmax,'bmax');nonnegative(q.bmin===undefined?0:-q.bmin,'bmin');positive(q.droop??0.05,'droop');positive(q.T??0.05,'T');
    const v0=c.abs(byId.get(q.bus).voltage);
    return {id:q.id,bus:q.bus,bmax:q.bmax,bmin:q.bmin??0,droop:q.droop??0.05,T:q.T??0.05,vref:v0,off:y0.length,b:0,_i:y0.push(0)};
  });
  const svcB=new Map();
  // On-load tap changers (docs/SEP-RMS-ANATEM.md): {id, branch, bus, vref?, deadband, step, nmin, nmax, delay, tapDelay}. The tap moves the turns of the regulated (`to`) side by n·step:
  // a = a0/(1 + n·step) on the branch (tap a on the from side), so n > 0 raises the regulated voltage. While |V − vref| leaves the dead band the first move comes after `delay`,
  // each next one after `tapDelay`, always one step towards vref and within [nmin, nmax]; checked every oltcDt on the state of that instant.
  const oltcIds=new Set(),OL=oltcs.map(q=>{
    const br=branches.find(b=>b.id===q?.branch);
    if(!q||typeof q.id!=='string'||!q.id||oltcIds.has(q.id)||!br||!physical.has(q.bus)||br.to!==q.bus)throw new RangeError('Invalid or duplicate tap changer: '+q?.id);
    oltcIds.add(q.id);
    const nmin=q.nmin??-8,nmax=q.nmax??8;
    if(!Number.isInteger(nmin)||!Number.isInteger(nmax)||nmin>0||nmax<0||nmin===nmax)throw new RangeError('Invalid tap range: '+q.id);
    const step=positive(q.step??0.0125,'tap step'),db=nonnegative(q.deadband??0.01,'tap deadband');
    if(db<step/2)throw new RangeError('Tap dead band below half a step would hunt: '+q.id);
    const v0=c.abs(byId.get(q.bus).voltage);
    return {id:q.id,branch:q.branch,bus:q.bus,vref:positive(q.vref??v0,'tap vref'),db,step,nmin,nmax,delay:nonnegative(q.delay??30,'tap delay'),tapDelay:nonnegative(q.tapDelay??5,'tap delay'),a0:br.tap??c.make(1,0),n:0,since:null,moves:0,dir:0};
  });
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
  // Protection relays (docs/SEP-RMS-ANATEM.md): conditions checked every relayDt on the state of that instant; a condition that holds for `delay` seconds in a row fires once.
  //   {id, kind:'trip', machine, quantity:'voltage'|'frequency', below?, above?, delay}   opens the machine branch (values in pu: terminal voltage, f/fNom)
  //   {id, kind:'shed', machines?, below?, above?, delay, buses:[…], fraction}             removes `fraction` of the load of each bus when the inertia-weighted mean f/fNom crosses
  const relayIds=new Set(),R=relays.map(r=>{
    if(!r||typeof r.id!=='string'||!r.id||relayIds.has(r.id))throw new RangeError('Invalid or duplicate RMS relay');
    relayIds.add(r.id);
    const hasLimit=Number.isFinite(r.below)||Number.isFinite(r.above);
    if(!hasLimit||(r.below!==undefined&&!Number.isFinite(r.below))||(r.above!==undefined&&!Number.isFinite(r.above)))throw new RangeError('RMS relay needs below or above: '+r.id);
    nonnegative(r.delay??0,'relay delay');
    if(r.kind==='trip'){
      if(!machineIds.has(r.machine))throw new RangeError('Relay machine not found: '+r.id);
      if(!['voltage','frequency'].includes(r.quantity))throw new RangeError('Invalid relay quantity: '+r.id);
    }else if(r.kind==='shed'){
      const ms=r.machines??[...machineIds];
      if(!Array.isArray(ms)||!ms.length||ms.some(id=>!machineIds.has(id)))throw new RangeError('Relay machines not found: '+r.id);
      if(!Array.isArray(r.buses)||!r.buses.length||r.buses.some(id=>!loadY.has(id)&&!zips.some(z=>z.id===id)))throw new RangeError('Relay load bus without a load: '+r.id);
      if(!(r.fraction>0&&r.fraction<=1))throw new RangeError('Invalid relay fraction: '+r.id);
    }else throw new RangeError('Unknown RMS relay kind: '+r.id);
    return {...r,...(r.kind==='shed'?{machines:r.machines??[...machineIds]}:{}),delay:r.delay??0,since:null,fired:false};
  });
  const relayEvents=R.length?Array.from({length:Math.floor(tStop/relayDt+1e-9)},(_,j)=>({type:'relay',time:Math.min(tStop,(j+1)*relayDt)})):[];
  for(const q of relayEvents){const tol=1e-6*relayDt,hit=instants.find(x=>Math.abs(x-q.time)<=tol);if(hit!==undefined)q.time=hit;}
  const oltcEvents=OL.length?Array.from({length:Math.floor(tStop/oltcDt+1e-9)},(_,j)=>({type:'oltc',time:Math.min(tStop,(j+1)*oltcDt)})):[];
  for(const q of oltcEvents){const tol=1e-6*oltcDt,hit=instants.find(x=>Math.abs(x-q.time)<=tol);if(hit!==undefined)q.time=hit;}
  const eventList=[...events,...breaks,...ticks,...relayEvents,...oltcEvents].map((e,k)=>{
    if(!Number.isFinite(e.time)||e.time<0||e.time>tStop)throw new RangeError('Invalid event time');
    if(e.type==='branch'){
      if(!branchIds.has(e.id)||typeof e.enabled!=='boolean')throw new RangeError('Invalid branch event');
    }else if(e.type==='mechanicalPower'){
      if(!machineIds.has(e.id)||!Number.isFinite(e.value))throw new RangeError('Invalid mechanical power event');
    }else if(e.type==='mark'||e.type==='tick'||e.type==='relay'||e.type==='oltc'){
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
    else if(e.type==='relay')return relayCheck(e.time);
    else if(e.type==='oltc')return oltcCheck(e.time);
    else if(e.type==='tick'){
      const ctl=C.find(q=>q.src===e.src),st=state(y);
      e.src.tick(e.time,ctl.measOf(st.gen,e.time,st.inv));
      // commanded injections of the controlled shunt sources (complex pu, network frame): held until the next sample
      const out=e.src.inject?.();
      if(out)for(const [id,v] of Object.entries(out)){const o=INV.find(q=>q.id===id);if(!o||!Number.isFinite(v?.re)||!Number.isFinite(v?.im))throw new RangeError('Invalid inverter command: '+id);o.cmd=c.make(v.re,v.im);}
    }
    else{
      extraShunts.set(e.id,complex(e.value,'shunt'));
      const b=buses.find(b=>b.id===e.id);
      refreshShunt(e.id);
    }
  };
  const refreshShunt=id=>{const b=buses.find(q=>q.id===id);b.shunt=c.add(c.add(c.add(originalShunt.get(id),extraShunts.get(id)??c.make()),shed.get(id)??c.make()),svcB.get(id)??c.make());};
  /** Evaluates the relays at time t; returns true when one fired (the caller records the jump). */
  const relayCheck=t=>{
    const {gen}=state(y);let fired=false;
    for(const r of R){
      if(r.fired)continue;
      let v;
      if(r.kind==='trip'){const g=gen[M.findIndex(m=>m.id===r.machine)];v=r.quantity==='voltage'?g.vt:1+g.speed;}
      else{let hw=0,fw=0;for(const id of r.machines){const i=M.findIndex(m=>m.id===id);hw+=M[i].H*M[i].rating;fw+=M[i].H*M[i].rating*(1+gen[i].speed);}v=fw/hw;}
      const hit=(r.below!==undefined&&v<r.below)||(r.above!==undefined&&v>r.above);
      if(!hit){r.since=null;continue;}
      r.since??=t;
      if(t-r.since+1e-12<r.delay)continue;
      r.fired=true;fired=true;firedRelays.push({id:r.id,time:t,kind:r.kind,value:v});
      if(r.kind==='trip'){const m=M.find(q=>q.id===r.machine);branches.find(b=>b.id===m.branch).enabled=false;m.tripped=true;}
      else for(const id of r.buses){
        const z=zips.find(q=>q.id===id);
        if(z)z.k=Math.max(0,z.k-r.fraction);
        else{shed.set(id,c.add(shed.get(id)??c.make(),c.scale(loadY.get(id),-r.fraction)));refreshShunt(id);}
      }
    }
    return fired;
  };
  const firedRelays=[];
  /** Evaluates the tap changers at time t; returns true when one moved (the caller records the jump). */
  const oltcCheck=t=>{
    if(!OL.length)return false;
    const {r}=state(y);let moved=false;
    for(const o of OL){
      const v=c.abs(r.buses.find(b=>b.id===o.bus).voltage),dir=v<o.vref-o.db?1:v>o.vref+o.db?-1:0;
      if(dir===0||o.n+dir<o.nmin||o.n+dir>o.nmax){o.since=null;o.moves=0;o.dir=0;continue;}
      if(dir!==o.dir){o.since=null;o.moves=0;o.dir=dir;}
      o.since??=t;
      if(t-o.since+1e-9<(o.moves===0?o.delay:o.tapDelay))continue;
      o.n+=dir;o.moves++;o.since=t;moved=true;
      branches.find(b=>b.id===o.branch).tap=c.scale(o.a0,1/(1+o.n*o.step));
      tapMoves.push({id:o.id,time:t,n:o.n,value:v});
    }
    return moved;
  };
  const tapMoves=[];
  /** ZIP law of a bus (injection P, Q in pu, negative = load) at voltage magnitude m, and the shunt admittance that draws it. */
  const zipPower=(z,m)=>{
    const low=m/z.v0<z.vmin,u=low?z.vmin:m/z.v0,f=low?(m/z.v0/z.vmin)**2:1;
    return {p:z.fp*z.k*f*z.p*(z.zp[0]*u*u+z.zp[1]*u+z.zp[2]),q:z.fq*z.k*f*z.q*(z.zq[0]*u*u+z.zq[1]*u+z.zq[2])};
  };
  const zipShunt=(z,m)=>{
    // Y = −conj(S)/m²; below the floor S ∝ m², so Y is constant (no division by a small m)
    const low=m/z.v0<z.vmin,{p,q}=zipPower(z,m),den=m*m;
    if(!low)return c.make(-p/den,q/den);
    const u=z.vmin,P=z.fp*z.k*z.p*(z.zp[0]*u*u+z.zp[1]*u+z.zp[2]),Q=z.fq*z.k*z.q*(z.zq[0]*u*u+z.zq[1]*u+z.zq[2]),d=(u*z.v0)**2;
    return c.make(-P/d,Q/d);
  };
  const solveNetwork=(voltage)=>{
    const injections=new Map();for(const o of INV)if(o.kind!=='meter')injections.set(o.bus,c.add(injections.get(o.bus)??c.make(),o.cmd));
    if(!zips.length)return solvePhasorNetwork({buses,branches},{voltages:voltage,injections});
    const byZip=new Map(zips.map(z=>[z.id,z]));
    for(let it=0;it<80;it++){
      const r=solvePhasorNetwork({buses:buses.map(b=>byZip.has(b.id)?{...b,shunt:c.add(b.shunt,zipShunt(byZip.get(b.id),byZip.get(b.id).mag))}:b),branches},{voltages:voltage,injections});
      let d=0;
      for(const z of zips){const m=c.abs(r.buses.find(q=>q.id===z.id).voltage);d=Math.max(d,Math.abs(m-z.mag)/z.v0);z.mag=m;}
      if(d<1e-13)return r;
    }
    throw new Error('RMS ZIP load voltage did not converge');
  };
  /** System frequency (pu of nominal) as the inertia-weighted mean of the machines' rotor frequencies: the load power follows it through 1 + k·(f − 1). */
  const systemFrequency=y=>{let hw=0,fw=0;for(const m of M){const w=m.H*m.rating,sp=m.induction?-y[m.off+2]:y[m.off+1];hw+=w;fw+=w*(1+sp);}return fw/hw;};
  const state=y=>{
    if(zips.some(z=>z.kp||z.kq)){const f=systemFrequency(y);for(const z of zips){z.fp=1+z.kp*(f-1);z.fq=1+z.kq*(f-1);}}
    for(const q of SV){q.b=y[q.off];svcB.set(q.bus,c.make(0,q.b));refreshShunt(q.bus);}
    const voltage=new Map(fixed);
    M.forEach(m=>{if(!m.tr)voltage.set(m.node,m.induction?c.make(y[m.off],y[m.off+1]):c.fromPolar(m.dyn?y[m.off+2]:m.mag,y[m.off]));});
    // transient-model machines: the emf depends on the q-axis current it produces (salience), so the network is solved with the current fed back until it repeats;
    // the map is affine for a linear network, so one Aitken step per cycle is exact and the loop ends in a few solves
    const trs=M.filter(m=>m.tr),sal=trs.filter(m=>m.salient);
    const setEmf=(guess)=>{for(const m of trs)voltage.set(m.node,c.mul(c.fromPolar(1,y[m.off]),c.make(y[m.off+2],-(m.xq-m.x)*(guess?.get(m)??0))));};
    const iqOf=(m,rr)=>{const b=rr.branches.find(q=>q.id===m.branch);return b?c.mul(b.fromCurrent,c.fromPolar(1,-y[m.off])).re:0;};   // 0 when a relay has opened the machine
    let r;
    if(!sal.length){setEmf(null);r=solveNetwork(voltage);}
    else{
      let x0=new Map(sal.map(m=>[m,m.iqg])),done=false;
      for(let cycle=0;cycle<40&&!done;cycle++){
        setEmf(x0);const r1=solveNetwork(voltage),x1=new Map(sal.map(m=>[m,iqOf(m,r1)]));
        setEmf(x1);const r2=solveNetwork(voltage),x2=new Map(sal.map(m=>[m,iqOf(m,r2)]));
        let d=0;for(const m of sal)d=Math.max(d,Math.abs(x2.get(m)-x1.get(m)));
        if(d<1e-13){r=r2;for(const m of sal)m.iqg=x2.get(m);done=true;break;}
        const nx=new Map();
        for(const m of sal){const a=x0.get(m),b=x1.get(m),e=x2.get(m),den=e-2*b+a;nx.set(m,Math.abs(den)>1e-14?a-(b-a)*(b-a)/den:e);}
        x0=nx;
      }
      if(!done)throw new Error('RMS salient machine current did not converge');
    }
    const byBranch=new Map(r.branches.map(b=>[b.id,b]));
    const byNode=new Map(r.buses.map(b=>[b.id,b]));
    const gen=M.map(m=>{
      const mb=byBranch.get(m.branch), pe=mb?mb.fromPower.re:0, speed=m.induction?-y[m.off+2]:y[m.off+1];
      const meas={delta:m.induction?Math.atan2(y[m.off+1],y[m.off]):y[m.off],speed,frequency:fNom*(1+speed),pe,
        emf:m.induction?Math.hypot(y[m.off],y[m.off+1]):m.dyn?y[m.off+2]:m.mag,vt:c.abs(byNode.get(m.bus).voltage)};
      const cur=mb?mb.fromCurrent:c.make(),idm=m.tr?-c.mul(cur,c.fromPolar(1,-y[m.off])).im:0;
      return {id:m.id,delta:meas.delta,speed,frequency:meas.frequency,
        pe,pm:m.pm,emf:meas.emf,current:cur,vt:meas.vt,...(m.tr?{idm,eq:meas.emf+(m.xd-m.x)*idm}:{})};
    });
    const svc=SV.map(q=>({id:q.id,b:q.b,v:c.abs(byNode.get(q.bus).voltage)}));
    const inv=INV.map(o=>{const V=byNode.get(o.bus).voltage,I=c.sub(o.cmd,c.mul(o.y,V));return {id:o.id,bus:o.bus,V,I,S:c.mul(V,c.conj(I)),cmd:o.cmd,y:o.y};});
    return {r,gen,svc,inv};
  };
  // Controllers: states appended after the machine states; derivative and outputs
  // are evaluated together with the machine equations so that implicit methods
  // solve network, machines and control at once.
  const C=[];
  const ctlIds=new Set();
  const nMachineStates=y0.length;
  const st0=state(y0),gen0=st0.gen;
  for(const k of controllers){
    if(!k||typeof k.id!=='string'||!k.id||ctlIds.has(k.id))throw new RangeError('Invalid or duplicate RMS controller');
    ctlIds.add(k.id);
    if(k.type==='system'){   // one controller for several machines: init(meas)->x0|null, derive(t,x,meas)->{dx,efd:{id:v},pm:{id:v}}; meas is keyed by machine id
      if(typeof k.derive!=='function'||typeof k.init!=='function'||!Array.isArray(k.machines))throw new RangeError('System controller needs machines, init and derive: '+k.id);
      const ms=k.machines.map(id=>{const i=M.findIndex(m=>m.id===id);if(i<0)throw new RangeError('Controller machine not found: '+k.id+' / '+id);if(M[i].induction)throw new RangeError('RMS controllers do not apply to an induction machine: '+id);return i;});
      const invIdsOf=Array.isArray(k.inverters)?k.inverters:[];
      for(const id of invIdsOf)if(!INV.some(o=>o.id===id))throw new RangeError('Controller inverter not found: '+k.id+' / '+id);
      const measOf=(gen,t,inv=[])=>Object.fromEntries([...ms.map(i=>[M[i].id,{...gen[i],pm:M[i].pm,efd:gen[i].eq??gen[i].emf,time:t}]),...inv.filter(q=>invIdsOf.includes(q.id)).map(q=>[q.id,{...q,time:t}])]);
      const x0=k.init(measOf(gen0,0,st0.inv));
      if(!Array.isArray(x0)||!x0.every(Number.isFinite))throw new RangeError('System controller initialization failed: '+k.id);
      const ctl={id:k.id,system:true,off:y0.length,n:x0.length,type:'system',ms,src:k,measOf:(g,t,inv)=>measOf(g,t,inv)};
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
    if(M[mi].induction)throw new RangeError('RMS controllers do not apply to an induction machine: '+k.machine);
    const m=M[mi], g0=gen0[mi], ctl={id:k.id,m,off:y0.length,type:k.type};
    if(k.type==='avr'){
      if(!Number.isFinite(k.Ka))throw new RangeError('AVR needs Ka: '+k.id);
      if(!m.dyn)throw new RangeError('AVR requires machine Tdo: '+k.id);
      if(m.efdCtl)throw new RangeError('Machine already has a field controller: '+m.id);
      m.efdCtl=ctl;positive(k.Ta??0.05,'Ta');
      Object.assign(ctl,{Ka:k.Ka,Ta:k.Ta??0.05,vref:k.vref??g0.vt,efd0:g0.eq??g0.emf,
        lo:k.efdMin??-Infinity,hi:k.efdMax??Infinity,n:1});
      ctl.derive=(_t,x,g)=>({dx:[(ctl.efd0+ctl.Ka*(ctl.vref-g.vt)-x[0])/ctl.Ta],efd:Math.min(ctl.hi,Math.max(ctl.lo,x[0]))});
      y0.push(g0.eq??g0.emf);
    }else if(k.type==='governor'){
      if(m.pmCtl)throw new RangeError('Machine already has a speed controller: '+m.id);
      m.pmCtl=ctl;positive(k.R,'R');positive(k.Tg??0.2,'Tg');
      Object.assign(ctl,{R:k.R,Tg:k.Tg??0.2,n:1});
      ctl.derive=(_t,x,g)=>({dx:[(m.pm-m.rating/ctl.R*g.speed-x[0])/ctl.Tg],pm:x[0]});
      y0.push(m.pm);
    }else if(k.type==='custom'){
      if(typeof k.derive!=='function'||typeof k.init!=='function')throw new RangeError('Custom controller needs init and derive: '+k.id);
      const x0=k.init({...g0,pm:m.pm,efd:g0.eq??g0.emf,time:0});
      if(!Array.isArray(x0)||!x0.every(Number.isFinite))throw new RangeError('Invalid controller initial state: '+k.id);
      ctl.n=x0.length;ctl.custom=k;
      ctl.derive=(t,x,g)=>{
        const o=k.derive(t,x,{...g,pm:m.pm,efd:g.eq??g.emf,time:t});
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
    const {gen,svc}=state(y),out=new Map(),dyC=[];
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
      if(m.induction){
        const sl=y[m.off+2],E=c.make(y[m.off],y[m.off+1]),Iin=c.scale(g.current,-1),w=2*Math.PI*fNom*sl,T0=m.T0;
        // dE/dt = −jωs·s·E − (E − j(X−X')·Iin)/T0
        const k=c.mul(c.make(0,m.X-m.x),Iin),dE=c.sub(c.scale(c.mul(c.make(0,-w),E),1),c.scale(c.sub(E,k),1/T0));
        dyM.push(dE.re,dE.im,-(-g.pe-(-pm+m.D*m.rating*(m.s0-sl)))/(2*m.H*m.rating));
        return;
      }
      dyM.push(2*Math.PI*fNom*g.speed,(pm-g.pe-m.D*m.rating*g.speed)/(2*m.H*m.rating));
      if(m.dyn){const ef=m.efdCtl&&out.get(m.efdCtl)?.efdBy[m.id];m.efdNow=ef??(m.tr?m.efd0:m.mag);dyM.push((m.efdNow-g.emf-(m.tr?(m.xd-m.x)*g.idm:0))/m.Tdo);}
    });
    const dySv=SV.map((q,i)=>{
      const e=(q.vref-svc[i].v)/q.droop,ref=Math.min(q.bmax,Math.max(q.bmin,e>=0?e*q.bmax:e*-q.bmin));
      return (ref-q.b)/q.T;
    });
    return [...dyM,...dySv,...dyC];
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
    const {r,gen,inv}=state(y);const r0inv=()=>inv.map(q=>({id:q.id,V:q.V,I:q.I,S:q.S,cmd:q.cmd}));
    const keep=leftAt;leftAt=side==='before'?time:NaN;rhs(time,y);leftAt=keep; // refreshes the actual mechanical power and field voltage of this state
    gen.forEach((g,i)=>{g.pmMech=M[i].pmNow;if(M[i].dyn)g.efd=M[i].efdNow;});
    samples.push({time,side,buses:r.buses.filter(b=>physical.has(b.id)).map(b=>({id:b.id,voltage:b.voltage})),
      controllers:C.map(k=>({id:k.id,machine:k.m?.id??null,states:y.slice(k.off,k.off+k.n)})),
      machines:gen,branches:r.branches.filter(b=>branchIds.has(b.id)),
      svcs:SV.map(q=>{const v=c.abs(r.buses.find(b=>b.id===q.bus).voltage);return {id:q.id,b:q.b,q:q.b*v*v};}),
      oltcs:OL.map(q=>({id:q.id,n:q.n,ratio:1+q.n*q.step})),
      inverters:r0inv(),
      loads:zips.map(z=>{const m=c.abs(r.buses.find(q=>q.id===z.id).voltage),w=zipPower(z,m);return {bus:z.id,p:-w.p,q:-w.q};})});
  };
  let t=0,y=y0,at=0;
  const loudAt=(time)=>{for(let i=at;i<eventList.length&&eventList[i].time===time;i++)if(eventList[i].type!=='tick'&&eventList[i].type!=='relay'&&eventList[i].type!=='oltc')return true;return false;};
  record(t,y,loudAt(0)?'before':'normal');
  while(t<tStop||at<eventList.length){
    while(at<eventList.length&&eventList[at].time===t){
      let loud=false;
      while(at<eventList.length&&eventList[at].time===t){const e=eventList[at++];const r=apply(e);if(e.type!=='tick'&&e.type!=='relay'&&e.type!=='oltc'||r===true)loud=true;}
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
  return {initialFlow:flow,initialResidual,samples,stats,relays:firedRelays,taps:tapMoves};
}
