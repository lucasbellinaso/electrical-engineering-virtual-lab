export function fixture(kind, count = 1, stagger = false) {
  const elements = [];
  for (let k=0;k<count;k++) {
    const n = s=>s+k;
    elements.push({id:n('V'),kind:'V',a:n('s'),b:'0',input:k});
    elements.push({id:n('R'),kind:'R',a:n('s'),b:n('r'),value:kind==='off'?2:10});
    if (kind==='off') {
      elements.push({id:n('L'),kind:'L',a:n('r'),b:n('d'),value:1e-3,i0:.02*(stagger?1+k*.2:1)});
      elements.push({id:n('D'),kind:'D',a:n('d'),b:'0',ron:.01,roff:1e9,vf:1});
    } else {
      elements.push({id:n('C'),kind:'C',a:n('r'),b:'0',value:1e-6,v0:stagger?k*.1:0});
      elements.push({id:n('D'),kind:'D',a:n('r'),b:'0',ron:.01,roff:1e9,vf:1});
    }
  }
  return {elements};
}
export function run(createNetwork, {kind='off',dt=2e-6,divisions=256,timeTol=1e-13,magScale=1,count=1,stagger=false,steps=8,source=false,maxIter=80}={}) {
  const net=createNetwork(fixture(kind,count,stagger)), x=net.x0(), u=Array(count).fill(kind==='off'?-10:10);
  const st=net.stepper(dt,{locateDiodes:true,tauQuant:1/divisions,diodeTolI:1e-12*magScale,diodeTolV:1e-9*magScale,refineTimeTol:timeTol,refineMaxIter:maxIter});
  if(kind==='off') st.diodeStates.fill(1);
  const rows=[], events=[]; let base=0, previous=null;
  const observe=(time,y,ds)=>{
    if(previous && ds.some((d,k)=>d!==previous.ds[k])) events.push({time,before:previous.y,after:Array.from(y),old:previous.ds,new:Array.from(ds)});
    previous={y:Array.from(y),ds:Array.from(ds)};
  };
  st.setSubStepHook((h,y0,y1,sw,offset)=>{
    const ds=Array.from(st.diodeStates);
    observe(base+offset,y0,ds);
    previous={y:Array.from(y1),ds};
    rows.push({start:base+offset,end:base+offset+h,ds,y0:Array.from(y0),y1:Array.from(y1)});
  },{allOutputs:true});
  const y=new Float64Array(net.ny);
  for(let i=0;i<steps;i++) {
    base=i*dt;
    const sample=source?(t)=>{for(let k=0;k<count;k++) u[k]=10+2*Math.sin(2*Math.PI*2e4*(base+t));}:undefined;
    st.stepEvents(x,u,[],[],y,sample);
    st.project(x,u,y);
    observe((i+1)*dt,y,Array.from(st.diodeStates));
  }
  return {events,rows,x:Array.from(x),outputs:net.outputNames,stats:st.stats()};
}
