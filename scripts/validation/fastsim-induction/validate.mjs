import { createNetwork } from '../../../assets/js/fastsim/network.js';
import { createInductionMotor } from '../../../assets/js/fastsim/devices.js';

const Rs=1.405, Rr=1.395, Ls=.005839, Lr=.005839, Lm=.1722, p=2;
const ws=2*Math.PI*50, V=380/Math.sqrt(3), Vpk=V*Math.SQRT2;
// Independent sinusoidal steady-state per-phase equivalent circuit, RMS phasors.
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const mul=(a,b)=>[a[0]*b[0]-a[1]*b[1],a[0]*b[1]+a[1]*b[0]];
const div=(a,b)=>{let d=b[0]**2+b[1]**2;return [(a[0]*b[0]+a[1]*b[1])/d,(a[1]*b[0]-a[0]*b[1])/d]};
function reference(s){
  const zs=[Rs,ws*Ls], zm=[0,ws*Lm], zr=[Rr/s,ws*Lr];
  const zp=div(mul(zm,zr),add(zm,zr));
  const is=div([V,0],add(zs,zp));
  const ir=div(mul(is,zp),zr);
  return {irms:Math.hypot(...is), torque:3*(ir[0]**2+ir[1]**2)*(Rr/s)/(ws/p)};
}
function simulate(s,dt){
  const m=createInductionMotor({Rs,Rr,Ls,Lr,Lm,p});
  const net=createNetwork({elements:[...['a','b','c'].map((ph,k)=>({id:`V${ph}`,kind:'V',a:ph,b:'0',input:k})),...m.electricalElements('M',{a:'a',b:'b',c:'c'},3)]});
  for(const ph of 'abc')net.addProbe({id:`i${ph}`,type:'i',element:`M_L${ph}`});
  const ii=['ia','ib','ic'].map(n=>net.outputIndex(n)), st=net.stepper(dt), x=net.x0(), y=new Float64Array(net.ny), S=m.initialState(), u=new Float64Array(6);
  const wm=ws*(1-s)/p, steps=Math.round(2/dt), start=Math.round(1.8/dt); let sum=0,sumI2=0,n=0;
  for(let k=0;k<steps;k++){
    const t=k*dt;for(let j=0;j<3;j++)u[j]=Vpk*Math.cos(ws*t-j*2*Math.PI/3);
    u.set(m.emf(S,wm),3);st.step(x,u,[],y);const i=ii.map(j=>y[j]);
    if(k>=start){sum+=m.torque(S,i);sumI2+=(i[0]**2+i[1]**2+i[2]**2)/3;n++}
    m.stepFlux(S,i,wm,dt);
  }
  return {torque:sum/n,irms:Math.sqrt(sumI2/n),samples:n};
}
for(const s of [.01,.03,.05])for(const dt of [1e-5,5e-6]){
  const ref=reference(s), actual=simulate(s,dt);
  console.log(JSON.stringify({s,dt,ref,actual,torqueErrorPct:100*(actual.torque-ref.torque)/ref.torque,currentErrorPct:100*(actual.irms-ref.irms)/ref.irms}));
}
