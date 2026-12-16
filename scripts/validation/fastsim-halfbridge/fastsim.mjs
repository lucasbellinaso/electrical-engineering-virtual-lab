import {createNetwork} from '../../../assets/js/fastsim/network.js';
import {writeFileSync} from 'node:fs';
const out=process.argv[2]||'/tmp/halfbridge';const h=Number(process.argv[3]||1)*1e-6,N=Math.round(100e-6/h);
if(!Number.isFinite(h)||h<=0||Math.abs(N*h-100e-6)>1e-15)throw Error('step must divide 100 µs');
const events=[{t:20.37e-6,id:'H',v:0},{t:21.37e-6,id:'L',v:1},{t:70.37e-6,id:'L',v:0},{t:71.37e-6,id:'H',v:1}];
function assertEdges(a){if(a.length!==4||a.some((e,i)=>e[1]!==[0,0,0,1][i]||e[2]!==[0,1,0,0][i]||Math.abs(e[0]-events[i].t)>h/512+1e-14))throw Error('bad gate events: '+JSON.stringify(a));}
for(const initial of [2,-2]){
 const net=createNetwork({elements:[{id:'Vbus',kind:'V',a:'bus',b:'0',input:0},{id:'Vmid',kind:'V',a:'mid',b:'0',input:1},
 {id:'H',kind:'IGBTD',a:'bus',b:'leg',ron:.01,roff:1e9,vf:.7}, {id:'L',kind:'IGBTD',a:'leg',b:'0',ron:.01,roff:1e9,vf:.7},
 {id:'R',kind:'R',a:'leg',b:'node',value:1},{id:'Load',kind:'L',a:'node',b:'mid',value:.01,i0:initial,rpar:1e12}]});
 for(const [id,type,a,b] of [['v','v','leg','0']])net.addProbe({id,type,a,b});
 for(const id of ['H','L','Load'])net.addProbe({id,type:'i',element:id});
 const ix=Object.fromEntries(['v','H','L','Load'].map(x=>[x,net.outputIndex(x)]));const st=net.stepper(h,{tauQuant:1/256,locateDiodes:true}),x=net.x0(),y=new Float64Array(net.ny),g=[1,0],seg=[],edges=[];let base=0;
 st.setSubStepHook((duration,y0,y1,sw,off)=>{seg.push([base+off,duration,...sw,y0[ix.v],y1[ix.v],y0[ix.H],y1[ix.H],y0[ix.L],y1[ix.L],y0[ix.Load],y1[ix.Load]].join(','));},{allOutputs:true});
 st.setSwitchHook((off,sw)=>{let t=base+off;if(t>1e-15)edges.push([t,...sw]);});
 st.output(x,[100,50],y);let rows=['time,v,i,iH,iL,gH,gL', [0,y[ix.v],x[0],y[ix.H],y[ix.L],...g].join(',')];
 for(let k=0;k<N;k++){
  base=k*h;const ev=events.filter(e=>e.t>base+1e-14&&e.t<=base+h+1e-14).map(e=>({tau:e.t-base,switchIndex:net.switchIds.indexOf(e.id),newState:e.v}));
  st.stepEvents(x,[100,50],g,ev,y);for(const e of ev)g[e.switchIndex]=e.newState;
  rows.push([(k+1)*h,y[ix.v],x[0],y[ix.H],y[ix.L],...g].join(','));
 }
 writeFileSync(`${out}-${initial}.csv`,rows.join('\n'));writeFileSync(`${out}-${initial}-segments.csv`,'time,duration,gH,gL,vStart,vEnd,iHStart,iHEnd,iLStart,iLEnd,iStart,iEnd\n'+seg.join('\n'));
 const transitions=edges.filter((x,i)=>i===0||x[1]!==edges[i-1][1]||x[2]!==edges[i-1][2]).slice(1);
 assertEdges(transitions);writeFileSync(`${out}-${initial}-gates.json`,JSON.stringify(transitions));console.log(JSON.stringify({initial,finalCurrent:x[0],events:transitions,stats:st.stats()}));
}
