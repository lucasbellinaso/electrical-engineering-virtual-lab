import {readFileSync} from 'node:fs';
const load=p=>readFileSync(p,'utf8').trim().split('\n').map(s=>s.split(',').map(Number));
const A=load(process.argv[2]), B=load(process.argv[3]);
if(A.length!==B.length||A.length!==10001)throw Error(`Length mismatch ${A.length} ${B.length}`);
for(let k=0;k<A.length;k++)if(A[k].length!==5||B[k].length!==5||Math.abs(A[k][0]-1e-4*k)>1e-10||Math.abs(A[k][0]-B[k][0])>1e-10||A[k].some(x=>!Number.isFinite(x))||B[k].some(x=>!Number.isFinite(x)))throw Error(`Bad row ${k}`);
for(const [name,start,end] of [['total',0,1],['start',0,0.25],['preload',0.4,0.6],['loaded',0.8,1]]){
 const rows=A.map((a,k)=>[a,B[k]]).filter(([a])=>a[0]>=start-1e-12&&a[0]<=end+1e-12);
 const metrics=col=>{let max=0,sum=0;for(const [a,b] of rows){let d=a[col]-b[col];max=Math.max(max,Math.abs(d));sum+=d*d}return {max,rms:Math.sqrt(sum/rows.length)}};
 const w=metrics(1),i=metrics(2); let isum=0,imax=0; for(const [a,b] of rows)for(let j=2;j<=4;j++){const e=a[j]-b[j];isum+=e*e;imax=Math.max(imax,Math.abs(e));} const irms=Math.sqrt(isum/(3*rows.length)); const wf=rows.at(-1)[0][1],wr=rows.at(-1)[1][1];
 console.log(`${name} n=${rows.length} speed max=${w.max.toFixed(5)} rms=${w.rms.toFixed(5)} rad/s phase-a max=${i.max.toFixed(5)} rms=${i.rms.toFixed(5)} A all-phase max=${imax.toFixed(5)} rms=${irms.toFixed(5)} A final_w_fast=${wf.toFixed(5)} ref=${wr.toFixed(5)} rad/s`);
}
