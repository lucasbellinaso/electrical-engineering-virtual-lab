// Analytic projections, not a reproduction of FastSim's two-stage transform.
import { BLOCKS } from '../../../assets/js/fastsim/blocks.js';
const pi=Math.PI, angles=[-2.1,-pi/2,0,pi/6,pi/2,2.8], vectors=[[1,0,0],[0,1,0],[0,0,1],[1,-.5,-.5],[1.2,-.4,.7],[-.8,.3,1.7]];
const configs=[];for(const scaling of ['amplitude','power'])for(const zeroseq of ['yes','no'])for(const refaxis of ['d','q'])for(const qaxis of ['lead','lag'])configs.push({scaling,zeroseq,refaxis,qaxis});
let max=0,count=0,worst=null;
function call(type,p,x,theta) {const b=BLOCKS[type],state=b.init(p),n=type.endsWith('abc')?3:p.zeroseq==='yes'?3:2,y=new Float64Array(n);b.output(state,[Float64Array.from(x),Float64Array.of(theta)],[y]);return Array.from(y);}
function check(got,expected,label){for(let i=0;i<expected.length;i++){let e=Math.abs(got[i]-expected[i]);count++;if(e>max){max=e;worst=label;}if(!Number.isFinite(e)||e>1e-12)throw Error(`${label} ${i} error ${e}`);}}
for(const p of configs)for(const theta of angles)for(const x of vectors){
 const power=p.scaling==='power', k=power?Math.sqrt(2/3):2/3, z=(x[0]+x[1]+x[2])*(power?1/Math.sqrt(3):1/3), N=p.zeroseq==='yes'?3:2;
 const qShift=p.qaxis==='lag'?-pi/2:pi/2, d=p.refaxis==='q'?theta-qShift:theta,q=d+qShift;
 // Direct projection of the three stationary phase axes on each requested axis.
 const projection=angle=>k*x.reduce((sum,v,i)=>sum+v*Math.cos(angle-2*pi*i/3),0);
 const ab=[projection(0),projection(pi/2),z].slice(0,N),dq=[projection(d),projection(q),z].slice(0,N);
 const abc=p.zeroseq==='yes'?x:x.map(v=>v-(x[0]+x[1]+x[2])/3);
 const label=JSON.stringify({p,theta,x});
 check(call('abc2ab',p,x,theta),ab,'abc2ab '+label);
 check(call('abc2dq',p,x,theta),dq,'abc2dq '+label);
 check(call('ab2abc',p,ab,theta),abc,'ab2abc '+label);
 check(call('dq2abc',p,dq,theta),abc,'dq2abc '+label);
 check(call('ab2dq',p,ab,theta),dq,'ab2dq '+label);
 check(call('dq2ab',p,dq,theta),ab,'dq2ab '+label);
 if(power&&p.zeroseq==='yes')check([ab.reduce((a,b)=>a+b*b,0)],[x.reduce((a,b)=>a+b*b,0)],'power '+label);
}
console.log(JSON.stringify({configs:configs.length,angles:angles.length,vectors:vectors.length,scalarChecks:count,maxAbsoluteError:max,worst},null,2));
