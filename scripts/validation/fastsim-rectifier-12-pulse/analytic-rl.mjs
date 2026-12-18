// Ideal forward-gated SCR + series RL: exact conducting solution, blocked current approximated by zero.
import { createNetwork } from '../../../assets/js/fastsim/network.js';
const V=100, f=50, w=2*Math.PI*f, R=10, L=0.01, Ron=0.01, Roff=1e9, Vf=1, Ih=0.01;
const r=R+Ron, lambda=r/L, den=r*r+(w*L)**2;
const on=Math.asin(Vf/V)/w;
const particular=t=>V*r/den*Math.sin(w*t)-V*w*L/den*Math.cos(w*t)-Vf/r;
const current=t=>particular(t)-particular(on)*Math.exp(-lambda*(t-on));
let lo=0.01,hi=0.015;
for(let n=0;n<80;n++){const mid=(lo+hi)/2;if(current(mid)>0)lo=mid;else hi=mid;}
const off=(lo+hi)/2, period=1/f;
const cases=[];
for(const dt of [2e-6,1e-6]) {
 const net=createNetwork({elements:[{id:'V',kind:'V',a:'a',b:'0',input:0},{id:'T',kind:'THY',a:'a',b:'b',ron:Ron,roff:Roff,vf:Vf,ih:Ih},{id:'R',kind:'R',a:'b',b:'c',value:R},{id:'L',kind:'L',a:'c',b:'0',value:L,i0:0}]});
 const st=net.stepper(dt,{locateDiodes:true,preciseDiodes:true,tauQuant:1/64}), x=net.x0(), u=[0], y=new Float64Array(net.ny), idx=net.outputIndex('T.i');let sum2=0,max=0,count=0;
 for(let k=0;k<Math.round(0.06/dt);k++){
  const base=k*dt;st.stepEvents(x,u,[1],[],y,t=>{u[0]=V*Math.sin(w*(base+t));});
  const phase=(base+dt)%period, exact=phase>=on&&phase<=off?current(phase):0, err=y[idx]-exact;
  sum2+=err*err;max=Math.max(max,Math.abs(err));count++;
 }
 cases.push({dt_s:dt,samples:count,rms_A:Math.sqrt(sum2/count),max_abs_A:max});
}
console.log(JSON.stringify({case:'single SCR, series RL, gate always asserted',parameters:{V_peak_V:V,frequency_Hz:f,R_ohm:R,L_H:L,Ron_ohm:Ron,Roff_ohm:Roff,Vf_V:Vf,Ih_A:Ih},reference:{turn_on_s:on,turn_off_s:off,blocked_current:'approximated as zero; the finite Roff is neglected in the analytical reference'},cases},null,2));
