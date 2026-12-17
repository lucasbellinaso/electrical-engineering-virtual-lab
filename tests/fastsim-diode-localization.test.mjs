import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetwork} from '../assets/js/fastsim/network.js';
function fixture(kind, count = 1, stagger = false) {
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
function run(createNetwork, {kind='off',dt=2e-6,divisions=256,timeTol=1e-13,magScale=1,count=1,stagger=false,steps=8,source=false,maxIter=80}={}) {
  const net=createNetwork(fixture(kind,count,stagger)), x=net.x0(), u=Array(count).fill(kind==='off'?-10:10);
  const st=net.stepper(dt,{locateDiodes:true,preciseDiodes:true,tauQuant:1/divisions,diodeTolI:1e-12*magScale,diodeTolV:1e-9*magScale,refineTimeTol:timeTol,refineMaxIter:maxIter});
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
const roots={off:Math.log1p(.02*2.01/11)*1e-3/2.01,on:-Math.log1p(-1/(10/(1+10/1e9)))*1e-6/(.1+1e-9)};
for(const kind of ['on','off']) test(`precise ${kind}: convergence and simultaneous diodes`,()=>{
  for(const dt of [4e-6,1e-6]) for(const divisions of [64,4096]) {
    const r=run(createNetwork,{kind,dt,divisions,count:3});
    assert.equal(r.events.length,1);
    assert.ok(Math.abs(r.events[0].time-roots[kind])<1e-13);
    assert.deepEqual(r.events[0].new,Array(3).fill(kind==='on'?1:0));
    assert.ok(r.rows.every(x=>x.end>x.start));
  }
});
test('precise preserves distinct events and rejects exhausted trials',()=>{
  for(const kind of ['on','off']) assert.equal(run(createNetwork,{kind,count:3,stagger:true}).events.length,3);
  const net=createNetwork(fixture('off')),x=net.x0(),old=x.slice(),u=[-10],st=net.stepper(4e-6,{locateDiodes:true,preciseDiodes:true,refineMaxIter:1});
  st.diodeStates[0]=1;
  let hooks=0;st.setSubStepHook(()=>hooks++);
  assert.throws(()=>st.step(x,u,[]),{code:'DIODE_REFINEMENT_FAILED'});
  assert.deepEqual(x,old);assert.deepEqual(u,[-10]);assert.equal(st.diodeStates[0],1);assert.equal(hooks,0);
});
test('precise crossing at step boundary or starting at zero terminates',()=>{
  for(const factor of [1,1-1e-12,1+1e-12]) {
    const r=run(createNetwork,{kind:'off',dt:roots.off*factor});
    assert.equal(r.events.length,1);assert.ok(Math.abs(r.events[0].time-roots.off)<1e-13);
  }
  const net=createNetwork(fixture('off')),x=net.x0(),st=net.stepper(1e-6,{locateDiodes:true,preciseDiodes:true});
  x[0]=0;st.diodeStates[0]=1;st.step(x,[-10],[]);
  assert.equal(st.diodeStates[0],0);assert.ok(x.every(Number.isFinite));
});
test('precise groups opposite transitions and a commanded boundary',()=>{
  const off=fixture('off'),on=fixture('on');
  const rate=(.1+1e-9)/1e-6,eq=10/(1+10/1e9);
  for(const e of on.elements) {
    e.id+='x';if(e.a!=='0')e.a+='x';if(e.b!=='0')e.b+='x';
    if(e.input!==undefined)e.input=1;
    if(e.kind==='C')e.v0=eq+(1-eq)*Math.exp(rate*roots.off);
  }
  const net=createNetwork({elements:[...off.elements,...on.elements,{id:'S',kind:'SW',a:'sx',b:'0',ron:1e3,roff:1e9}]}),x=net.x0();
  const st=net.stepper(4e-6,{locateDiodes:true,preciseDiodes:true,tauQuant:1/4096});st.diodeStates[0]=1;
  st.stepEvents(x,[-10,10],[0],[{tau:roots.off,source:true},{tau:4e-6,switchIndex:0,newState:1}]);
  assert.deepEqual(Array.from(st.diodeStates),[0,1]);assert.ok(x.every(Number.isFinite));
});

test('precise recovers seven FOC extinctions without accepting an excessive residual', async () => {
  const {readFileSync} = await import('node:fs');
  const fixture = new URL('./fixtures/fastsim-diode-foc.json', import.meta.url);
  const {spec, cases} = JSON.parse(readFileSync(fixture, 'utf8'));
  assert.equal(cases.length, 7);
  for (const c of cases) {
    for (const e of spec.elements) if (e.kind === 'IGBTD') e.roff = c.roff;
    const net = createNetwork(spec), x = Float64Array.from(c.x);
    const st = net.stepper(c.dt, {locateDiodes:true, preciseDiodes:true, tauQuant:1/256});
    st.diodeStates.set(c.diodes);
    const index = net.diodeIds.indexOf(c.id), current = net.outputIndex(c.id + '.i');
    let end = 0, previous = null, crossings = 0;
    st.setSubStepHook((h, y0, y1, sw, offset) => {
      assert.ok(h > 0 && Math.abs(offset - end) < 1e-20);
      const on = st.diodeStates[index];
      if (previous && previous.on !== on) {
        assert.equal(on, 0);
        assert.ok(previous.i >= 0 && previous.i <= 1e-12);
        assert.ok(Math.abs(offset - c.referenceSeconds) <= 1e-13);
        crossings++;
      }
      end = offset + h;
      previous = {on, i:y1[current]};
    }, {allOutputs:true});
    st.stepEvents(x, c.u, c.sw, [], undefined, undefined, c.duration);
    assert.equal(crossings, 1);
    assert.equal(st.diodeStates[index], 0);
    assert.ok(x.every(Number.isFinite));
    assert.ok(Math.abs(end - c.duration) < 1e-20);
    assert.ok(st.stats().recoverySplits <= 8);
  }
});

test('DAB: recover MQ6/MQ7 within one PWM tick, no lost time or duplicate hooks', async () => {
  const {readFileSync} = await import('node:fs');
  const fixture = new URL('./fixtures/fastsim-dab-extinction.json', import.meta.url);
  const c = JSON.parse(readFileSync(fixture,'utf8'));
  const net = createNetwork(c.spec), st = net.stepper(c.dt,c.opts);
  st.diodeStates.set(c.diodes);
  const ids = ['MQ6','MQ7'];
  // Independent ZOH propagation with 60 decimal digits, topology before extinction.
  const roots = [1.492832751706403145e-10, 1.492832752133046372e-10];
  const states = ids.map(id => net.diodeIds.indexOf(id));
  const currents = ids.map(id => net.outputIndex(id+'.i'));
  const changes = [0,0];
  let end = 0, previous;
  st.setSubStepHook((h, y0, y1, sw, offset) => {
    assert.ok(h > 0 && Math.abs(offset-end) < 1e-23);
    const on = states.map(i => st.diodeStates[i]);
    for (let k=0;k<2;k++) {
      if (!previous || on[k] === previous.on[k]) continue;
      assert.equal(on[k],0);
      assert.ok(offset < c.dt*c.opts.tauQuant);
      assert.ok(Math.abs(offset-roots[k]) <= 1e-13);
      assert.ok(Math.abs(previous.i[k]) <= 1e-12);
      changes[k]++;
    }
    previous = {on, i:currents.map(i => y1[i])};
    end = offset+h;
  }, {allOutputs:true});
  const x = Float64Array.from(c.x);
  st.stepEvents(x,c.u,c.sw,[],undefined,undefined,c.duration);
  assert.ok(Math.abs(end-c.duration) < 1e-23);
  assert.deepEqual(changes,[1,1]);
  assert.ok(x.every(Number.isFinite));
  assert.ok(st.stats().recoverySplits <= 8);
});
