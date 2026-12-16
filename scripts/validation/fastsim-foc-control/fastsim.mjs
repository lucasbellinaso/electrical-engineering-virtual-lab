import {readFileSync,writeFileSync} from 'node:fs';
import {compileScript,loadModule,createScriptContext,bindFunction} from '../../../assets/js/script/exec/function-module.js';
const m=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));
const p=Object.fromEntries(Object.entries(m.parameters).map(([k,v])=>[k,v.value]));
const {Rs,Rr,Lls,Llr,Lm,Lf,Rf,np,J,id_nom,Imax,fsw}=p,Lrr=Llr+Lm,kr=Lm/Lrr,Leq=Lls+Lm-Lm*Lm/Lrr+Lf,Req=Rs+kr*kr*Rr+Rf,Ts=1/fsw,psir=Lm*id_nom,wci=2*Math.PI*fsw/20,KT=1.5*np*kr*psir,Kpw=J*(wci/10)/KT;
const K=Float64Array.from([Ts,Leq*wci,Req*wci,Kpw,Kpw*(wci/10)/4,Req,Leq,Rr/Lrr,Lm,kr,np,Imax,psir,12,10/Lm]);
const src=compileScript(m.scripts.functions,{exportFunctions:['foc'],name:'foc-validation'});
const loader=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const mod=await loadModule(src.code,{loader}),foc=bindFunction(mod,createScriptContext(),'foc',{nargin:8,nargout:6});
let rows=['n,ia,ib,ic,wm,wref,vdc,ma,mb,mc,id,iq,idref,iqref,psi,wsl'];
for(let n=0;n<4000;n++){
 const angle=n<1000?0:2*Math.PI*n/173,amp=n<1000?12:n<2000?12:n<3000?18:5;
 const ia=amp*Math.cos(angle),ib=amp*Math.cos(angle-2*Math.PI/3),ic=amp*Math.cos(angle+2*Math.PI/3),wm=n<1000?0:n<2000?50:n<3000?120:20,wref=n<1000?0:n<2000?300:n<3000?-180:20,vdc=n<1000?600:n<2000?60:600;
 const [ma,mb,mc,dq,rf,fl]=foc([ia,ib,ic,wm,wref,vdc,n*Ts,K]);
 rows.push([n,ia,ib,ic,wm,wref,vdc,ma,mb,mc,...dq,...rf,...fl].join(','));
}
writeFileSync(process.argv[2],rows.join('\n'));
