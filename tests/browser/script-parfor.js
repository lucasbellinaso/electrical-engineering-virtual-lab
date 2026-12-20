import { createSession } from '../../assets/js/script/exec/host.js';
const checks = [], assert = (ok, message) => { if (!ok) throw Error(message); };
const wait = async predicate => { const until=performance.now()+15000; while(!predicate()){if(performance.now()>until)throw Error('timeout');await new Promise(r=>setTimeout(r,10));} };
async function check(name, run) { try { await run(); checks.push({name,passed:true}); } catch(error) { checks.push({name,passed:false,error:error.message}); } }
function setup() {
  const messages=[], workers=[];
  const session=createSession({onMessage:message=>messages.push(message), createWorker:url=>{
    const blob=URL.createObjectURL(new Blob([`import ${JSON.stringify(url)};`],{type:'text/javascript'}));
    const worker=new Worker(blob,{type:'module'}), record={worker,terminated:false};workers.push(record);
    worker.addEventListener('message',()=>URL.revokeObjectURL(blob),{once:true});
    const terminate=worker.terminate.bind(worker);worker.terminate=()=>{URL.revokeObjectURL(blob);record.terminated=true;terminate();};return worker;
  }});
  const run=async(source,mode='debug',extra={})=>{messages.length=0;session.run(source,{mode,lang:'en',...extra});await wait(()=>messages.some(m=>m.type==='done'));return {text:messages.filter(m=>m.type==='out').map(m=>m.text).join(''),error:messages.find(m=>m.type==='error')?.error,snapshot:messages.find(m=>m.type==='snapshot')};};
  return {session,messages,workers,run};
}
for(const mode of ['debug','fast'])await check(`${mode}: explicit worker counts, defaults and per-region changes create the requested real Workers`,async()=>{
  const fixture=setup();try{
    for(const [option,count,n] of [['',2,32],[', workers = 4',4,32],[', 10',10,32],[', workers = 1',1,32],[', workers = 10',2,2],['',2,32]]){
      const before=fixture.workers.length;
      const result=await fixture.run(`y=zeros(1,${n}); parfor (i=1:${n}${option}); y(i)=i^2; end; disp(sum(y));`,mode);
      assert(!result.error,JSON.stringify(result.error));
      assert(Number(result.text.trim())===n*(n+1)*(2*n+1)/6,'wrong slices');
      assert(fixture.workers.length-before===count+(mode==='fast'?1:0),'wrong Worker count: '+option);
      assert(fixture.workers.slice(before).every(w=>w.terminated),'calculation Worker survived completion');
    }
    for(const end of [0,2]){
      const before=fixture.workers.length;
      const result=await fixture.run(`y=ones(1,2); parfor (i=1:${end}, workers=33); y(i)=i; end;`,mode);
      assert(result.error?.code==='parforFailed','invalid Worker count accepted');
      assert(fixture.workers.length-before===(mode==='fast'?1:0),'child created for invalid Worker count');
    }
  }finally{fixture.session.dispose();}
});
for(const mode of ['debug','fast'])await check(`${mode}: two real child Workers compute deterministic slices under inherited CSP`,async()=>{
  const fixture=setup();
  try{
    const source='a=1:32; y=zeros(1,32); z=zeros(32,1); parfor i=1:32; t=sin(a(i)); y(i)=t*t; z(i)=i^2; end; disp(y); disp(z);';
    const parallel=await fixture.run(source,mode), count=fixture.workers.length;
    const serial=await fixture.run(source.replace('parfor','for'),mode);
    assert(!parallel.error,JSON.stringify(parallel.error));assert(parallel.text===serial.text,'different numerical output');
    assert(count>=3,'parallel Workers not created');
    if(mode==='fast')assert(fixture.workers.slice(1,count).every(w=>w.terminated),'Fast Run Workers leaked');
  }finally{fixture.session.dispose();}
});
await check('iteration failure preserves original outputs and reports source line',async()=>{
  const fixture=setup();try{
    const result=await fixture.run('a=[1 2]; y=ones(1,3);\nparfor i=1:3\ny(i)=a(i);\nend');
    assert(result.error?.code==='parforFailed',JSON.stringify(result.error));
    assert(result.error.line===3,'wrong error line');
    assert([...result.snapshot.env.y.re].every(value=>value===1),'partial result committed');
  }finally{fixture.session.dispose();}
});
await check('Stop terminates parent and child Workers and the next run succeeds',async()=>{
  const fixture=setup();try{
    fixture.session.run('y=zeros(1,2000); parfor (i=1:2000, workers=4); t=svd(eye(150)); y(i)=sum(t); end');
    await wait(()=>fixture.workers.length>=5);await new Promise(resolve=>setTimeout(resolve,150));fixture.session.stop();
    await wait(()=>fixture.messages.some(m=>m.type==='stopped'));
    assert(fixture.workers.slice(0,5).every(w=>w.terminated),'Worker survived Stop');
    const next=await fixture.run('disp(42)');assert(!next.error&&next.text.trim()==='42','session did not recover');
  }finally{fixture.session.dispose();}
});
await check('dependent loops and side effects are rejected before child creation',async()=>{
  const fixture=setup();try{
    const result=await fixture.run('y=zeros(1,4); parfor i=1:4; y(i)=y(i-1)+1; end');
    assert(result.error?.code==='parforUnsupported','dependency accepted');assert(fixture.workers.length===1,'child launched for invalid source');
  }finally{fixture.session.dispose();}
});
for(const mode of ['debug','fast'])await check(`${mode}: independent local simulations on real Workers`,async()=>{
 const fixture=setup();try{
 const source='n=8; y=zeros(1,n); parfor (i=1:n, workers=4); y(i)=simular(i); end; disp(y);\nfunction j=simular(k)\nx=0;\nfor t=1:100\nx=advance(x,k);\nend\nif x>0\nj=x*x;\nelse\nj=0;\nend\nend\nfunction z=advance(x,k)\nz=x+0.01*(k-x);\nend';
 const p=await fixture.run(source,mode), count=fixture.workers.length;
 const s=await fixture.run(source.replace('parfor (i=1:n, workers=4)','for i=1:n'),mode);
 assert(!p.error,JSON.stringify(p.error));assert(!s.error,JSON.stringify(s.error));assert(p.text===s.text,'simulation differs');assert(count>=5,'missing calculation Workers');
 }finally{fixture.session.dispose();}
});
for(const mode of ['debug','fast'])await check(`${mode}: multiple vector and matrix simulation outputs`,async()=>{
 const fixture=setup();try{
 const source='n=4; Y=zeros(3,n); U=zeros(n,2); M=zeros(4,n); J=zeros(1,n); parfor i=1:n; [Y(:,i),U(i,:),J(i),v]=simular(i); M(:,i)=v(:); end; disp(Y); disp(U); disp(M); disp(J);\nfunction [y,u,j,m]=simular(k)\ny=[k;k+1;k+2];\nu=[2*k,3*k];\nj=k^2;\nm=[k,2*k;3*k,4*k];\nend';
 const p=await fixture.run(source,mode),s=await fixture.run(source.replace('parfor','for'),mode);
 assert(!p.error,JSON.stringify(p.error));assert(!s.error,JSON.stringify(s.error));assert(p.text===s.text,'slice result differs');
 }finally{fixture.session.dispose();}
});
for(const mode of ['debug','fast'])await check(`${mode}: batch simulation with multiple vector inputs and outputs`,async()=>{
 const fixture=setup();try{
 const source="N=8; T=20; dt=0.05;\nR=ones(T,N); D=zeros(T,N); P=zeros(2,N); X0=zeros(2,N);\nfor k=1:N\n    R(:,k)=k*ones(T,1);\n    R(11:T,k)=2*k;\n    D(6:T,k)=0.1*k;\n    P(:,k)=[1+0.1*k;0.5+0.05*k];\n    X0(:,k)=[0.1*k;-0.05*k];\nend\nY=zeros(T,N); U=zeros(T,N); X=zeros(2*T,N); J=zeros(1,N);\nparfor (i=1:N, workers=4)\n    [Y(:,i),U(:,i),states,J(i)]=simular(R(:,i),D(:,i),P(:,i),X0(:,i),dt);\n    X(:,i)=states(:);\nend\ndisp(Y); disp(U); disp(X); disp(J);\nfunction [y,u,xhist,j]=simular(r,d,p,x,dt)\n    n=length(r);\n    y=zeros(n,1); u=zeros(n,1); xhist=zeros(2,n); j=0;\n    for t=1:n\n        u(t)=p(1)*(r(t)-x(1))-p(2)*x(2);\n        x=x+dt*[x(2);u(t)+d(t)-x(1)];\n        y(t)=x(1);\n        xhist(:,t)=x;\n        j=j+dt*(r(t)-y(t))^2;\n    end\nend";
 const before=fixture.workers.length;
 const p=await fixture.run(source,mode),count=fixture.workers.length-before;
 const s=await fixture.run(source.replace('parfor (i=1:N, workers=4)','for i=1:N'),mode);
 assert(!p.error,JSON.stringify(p.error));assert(!s.error,JSON.stringify(s.error));assert(p.text===s.text,'batch trajectories differ');assert(count>=4,'missing calculation Workers');
 }finally{fixture.session.dispose();}
});
for(const mode of ['debug','fast'])await check(mode+': external functions and private helpers on real Workers',async()=>{
 const fixture=setup();try{
 const result=await fixture.run('y=zeros(1,4); parfor i=1:4; y(i)=simular(i); end; disp(sum(y));',mode,{folder:'proj',files:{'lib/simular.m':'function y=simular(x)\ny=helper(x);\nend\nfunction y=helper(x)\ny=x^2+1;\nend'}});
 assert(!result.error,JSON.stringify(result.error));assert(Number(result.text.trim())===34,'wrong result');
 }finally{fixture.session.dispose();}
});
// simulate na iteração (docs/SCRIPT-PARFOR.md, "Simulações .evlm"): o núcleo do .evlm e o simulador no próprio Worker da iteração,
// com o Worker neutralizado; o for usa o Worker do Fast Sim da página. Os números saem com 17 dígitos para comparar bit a bit.
const RC=`evlm 1
model rc
  parameters
    R = param(500, unit='ohm', min=1)
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=10)
    R1 = resistor(p=a, n=vo, R=R)
    C1 = capacitor(p=vo, n=gnd, C=1e-6)
    VM = voltmeter(p=vo, n=gnd, v=vm)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
end
`;
for(const mode of ['debug','fast'])await check(mode+': simulate inside the iteration Worker equals for, with component() descriptors as inputs',async()=>{
 const fixture=setup();try{
  const files={folder:'proj',files:{'rc.evlm':RC}};
  const source="K=[500 1000 2000 4000]; Q(1)=component('resistor'); y=zeros(1,4); n=zeros(1,4);\nparfor i=1:4\n r=simulate('rc.evlm','R',K(i));\n y(i)=r.signals.VM(end);\n n(i)=numel(r.t)+ismodel(Q(1));\nend\nfprintf('%.17g ', [y n]);";
  const before=fixture.workers.length;
  const parallel=await fixture.run(source,mode,files);
  assert(!parallel.error,JSON.stringify(parallel.error));
  assert(fixture.workers.length-before>=2+(mode==='fast'?1:0),'iteration Workers not created');
  const serial=await fixture.run(source.replace('parfor','for'),mode,files);
  assert(!serial.error,JSON.stringify(serial.error));
  assert(parallel.text===serial.text,'parfor differs from for: '+parallel.text+' | '+serial.text);
  assert(Math.abs(Number(parallel.text.trim().split(' ')[1])-6.3212)<0.05,'wrong RC value: '+parallel.text);
 }finally{fixture.session.dispose();}
});
window.__workerChecks=checks;document.getElementById('results').textContent=JSON.stringify(checks);

if(window.__csp?.length)checks.push({name:'CSP',passed:false,error:JSON.stringify(window.__csp)});
