import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import { runScript } from './helpers/run-script.mjs';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { executeParforTask } from '../assets/js/script/exec/parfor-task.js';
import { prepareParfor, mergeParfor, PARFOR_LIMITS } from '../assets/js/script/exec/parfor-data.js';
import { validateGenerated } from '../assets/js/script/translate/validate.js';
const rt = { ...runtime, ...support };
const loadCode = code => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const parfor = async (text, bounds, inputs, outputs, workers) => {
  const { count, plan, widths } = prepareParfor(text, bounds, inputs, outputs, workers);
  if (!count) return outputs;
  const values = await executeParforTask({ text, start: bounds[0], end: bounds[2], inputs, widths }, rt, loadCode);
  return mergeParfor(outputs, bounds, values, plan);
};
for (const mode of ['debug', 'fast']) {
  test(`parfor ${mode}: worker count accepts named and positional expressions without assigning a variable`, async () => {
    for (const option of ['workers = k+1', 'k+1']) {
      let requested;
      const result = await runScript(`k=3; workers=99; y=zeros(1,5); parfor (i=1:5, ${option}); y(i)=i^2; end`, {
        mode, parfor: (...args) => { requested = args[4]; return parfor(...args); },
      });
      assert.equal(result.ok, true, JSON.stringify(result.error));
      assert.equal(requested, 4); assert.equal(result.env.workers, 99);
      assert.deepEqual([...result.env.y.re], [1,4,9,16,25]);
    }
    const result = await runScript('y=zeros(1,2); parfor (i=1:2, workers=1); y(i)=i; end', {mode, parfor});
    assert.equal(result.ok,true); assert.equal(Object.hasOwn(result.env,'workers'),false);
  });
  test(`parfor ${mode}: invalid worker counts fail even for an empty region and preserve outputs`, async () => {
    for (const count of ['0','-1','1.5','33','Inf','NaN','true','[2 4]',"'4'"]) {
      for (const end of [0,2]) {
        const result = await runScript(`y=ones(1,2); parfor (i=1:${end}, workers=${count}); y(i)=i; end`,{mode,parfor});
        assert.equal(result.ok,false,count); assert.equal(result.error.code,'parforFailed',count);
        assert.deepEqual([...result.env.y.re],[1,1]);
      }
    }
  });
  test(`parfor ${mode}: broadcast, local temporaries, multiple real slices and deterministic results`, async () => {
    const source = 'n=8; a=1:8; y=zeros(1,n); z=zeros(n,1); i=99; t=123; parfor i=1:n; t=sin(a(i)); y(i)=t*t; z(i)=i^2; end; disp(y); disp(z);';
    const parallel = await runScript(source, { mode, parfor });
    const serial = await runScript(source.replace('parfor', 'for'), { mode });
    assert.equal(parallel.ok, true, JSON.stringify(parallel.error)); assert.equal(parallel.text, serial.text);
    assert.deepEqual(parallel.env.y.re, serial.env.y.re); assert.deepEqual(parallel.env.z.re, serial.env.z.re);
    assert.equal(parallel.env.i, 99); assert.equal(parallel.env.t, 123);
  });
  test(`parfor ${mode}: empty range preserves outputs and does not schedule Workers`, async () => {
    const result = await runScript('y=ones(1,3); parfor i=1:0; y(i)=i; end', { mode, parfor });
    assert.equal(result.ok, true); assert.deepEqual([...result.env.y.re], [1, 1, 1]);
  });
  test(`parfor ${mode}: failed iteration leaves all original slices unchanged`, async () => {
    const result = await runScript('a=[1 2]; y=ones(1,3); z=ones(1,3);\nparfor i=1:3\ny(i)=i;\nz(i)=a(i);\nend', { mode, parfor });
    assert.equal(result.ok, false); assert.equal(result.error.code, 'parforFailed');
    assert.deepEqual([...result.env.y.re], [1,1,1]); assert.deepEqual([...result.env.z.re], [1,1,1]);
    assert.equal(result.error.line, 4);
  });
  test(`parfor ${mode}: runtime interval, preallocation and transport limits are enforced`, async () => {
    for (const source of ['y=zeros(1,3); parfor i=1:2:3; y(i)=i; end', 'y=zeros(1,2); parfor i=1:3; y(i)=i; end',
      `y=zeros(1,3); parfor i=1:${PARFOR_LIMITS.iterations+1}; y(i)=i; end`, 'y=zeros(2,2); parfor i=1:4; y(i)=i; end']) {
      const result = await runScript(source, { mode, parfor }); assert.equal(result.error?.code, 'parforFailed', source);
    }
  });
}
test('dependence analysis rejects unsafe or unimplemented loop forms before execution in both modes', () => {
  for (const body of ['y(i)=y(i-1)+1;', 's=s+i;', 'y(i+1)=i;', 'y(i)=rand();', 'disp(i);', 'plot(i);',
    "y(i)=readmatrix('x.csv');", 'if i>1; y(i)=i; end', 'for j=1:2; y(i)=j; end', 't=t+1; y(i)=t;',
    'y(i)=feval(@sin,i);', 'break;', 'return;']) {
    for (const mode of ['debug','fast']) {
      const result = translate(`y=zeros(1,4); s=0; parfor i=1:4; ${body} end`, { mode });
      assert.equal(result.ok, false, body); assert.equal(result.errors[0].code, 'parforUnsupported', body);
    }
  }
  assert.equal(translate('for j=1:2; parfor i=1:2; y(i)=i; end; end').ok, false);
});

test('worker option syntax rejects unknown, duplicate and missing options and options on for', () => {
  for(const header of ['parfor (i=1:2, threads=4)','parfor (i=1:2, workers=2, workers=4)', 'parfor (i=1:2, workers=)', 'for (i=1:2, workers=4)']) {
    assert.equal(translate(`y=zeros(1,2); ${header}; y(i)=i; end`).ok,false,header);
  }
});

test('executor balances every iteration across requested lanes and validates counts at the host boundary', async () => {
  const { createParforExecutor } = await import('../assets/js/script/exec/parfor-executor.js');
  let created=0;
  const chunks=[];
  class WorkerStub extends EventTarget {
    postMessage(message) {
      chunks.push([message.start,message.end]);
      setTimeout(()=>this.dispatchEvent(Object.assign(new Event('message'),{data:{type:'parfor-task-result',id:message.id,values:Float64Array.from({length:message.end-message.start+1},(_,i)=>message.start+i)}})),message.start%3);
    }
    terminate() {}
  }
  const executor=createParforExecutor({createWorker:()=>{created++;return new WorkerStub();}});
  const text=JSON.stringify({index:'i',inputs:[],outputs:['y'],body:'y(i)=i;',line:1,bodyLine:1});
  try {
    for(const workers of [undefined,4,10,1,32,undefined]) {
      const before=created;chunks.length=0;
      const values=await executor.run({text,bounds:[2,1,34],inputs:[],workers});
      assert.equal(created-before,workers??2);
      assert.deepEqual([...values],Array.from({length:33},(_,i)=>i+2));
      const lengths=chunks.map(([start,end])=>end-start+1);
      assert.ok(Math.max(...lengths)-Math.min(...lengths)<=1);
    }
    const before=created;
    await executor.run({text,bounds:[1,1,0],inputs:[],workers:32});
    assert.equal(created,before);
    for(const workers of [0,33,NaN,'4',true])await assert.rejects(executor.run({text,bounds:[1,1,2],inputs:[],workers}));
    assert.equal(created,before);
  }finally{executor.dispose();}
  await assert.rejects(executor.run({text,bounds:[1,1,2],inputs:[]}));
});

test('worker count expressions participate in editor name diagnostics',async()=>{
  const {analyze}=await import('../assets/js/script/translate/diagnostics.js');
  const diagnostics=analyze('k=4; y=zeros(1,2); parfor (i=1:2, workers=k); y(i)=i; end');
  assert.ok(!diagnostics.some(d=>d.code==='unusedVariable'&&d.params.name==='k'));
  assert.ok(!diagnostics.some(d=>d.code==='undefinedBeforeUse'&&d.params.name==='workers'));
  assert.ok(analyze('y=zeros(1,2); parfor (i=1:2, workers=missing); y(i)=i; end').some(d=>d.code==='undefinedBeforeUse'));
});
test('child revalidates source and cannot execute side effects from a forged plan', async () => {
  const text = JSON.stringify({ index:'i',inputs:[],outputs:['y'],line:1,bodyLine:2,body:'y(i)=rand();' });
  await assert.rejects(executeParforTask({ text,start:1,end:1,inputs:[] },rt,loadCode));
});
test('generated-code validator still rejects asynchronous capability access', () => {
  for (const code of ['export async function main(rt,env,io){ await fetch("x"); }', 'export async function main(rt,env,io){ await io.write("x"); }', 'export async function* main(rt,env,io){}']) {
    assert.equal(validateGenerated(code,{mode:'fast'}).ok,false);
  }
});

test('all declaration checks complete before committing any output', async () => {
 for(const mode of ['debug','fast']) {
  const result=await runScript('real y=ones(1,2); int z=zeros(1,2); parfor i=1:2; y(i)=i*2; z(i)=1.5; end',{mode,parfor});
  assert.equal(result.ok,false); assert.deepEqual([...result.env.y.re],[1,1]);
 }
});
test('numeric-only adapter reports unavailable execution explicitly in the requested language',async()=>{
 for(const lang of ['pt-BR','en','es']) {
  const result=await runScript('y=zeros(1,2); parfor i=1:2; y(i)=i; end',{mode:'fast',lang});
  assert.equal(result.error.code,'parforFailed');assert.ok(!result.error.message.includes('undefined'));
 }
});

test('asynchronous fast completion preserves rejection even for non-Error values',async()=>{
 const {Conductor}=await import('../assets/js/script/exec/conductor.js');const messages=[];const conductor=new Conductor({post:m=>messages.push(m)});
 await conductor.runFast(()=>Promise.reject(null));assert.equal(messages.find(m=>m.type==='done').stats.ok,false);assert.equal(messages.find(m=>m.type==='error').error.code,'internalError');
});

test('formatter indents parfor as a block without changing its code',async()=>{
 const {formatIndentation}=await import('../assets/js/script/format.js');
 const result=formatIndentation('y=zeros(1,4);\nparfor i=1:4\ny(i)=i;\nend');
 assert.equal(result.ok,true);assert.match(result.text,/\n +y\(i\)=i;/);
});

for(const mode of ['debug','fast'])test(`parfor ${mode}: independent local simulations and transitive functions match serial`,async()=>{
 const source='n=8; y=zeros(1,n); parfor (i=1:n, workers=4); y(i)=simulate(i); end; disp(y);\nfunction j=simulate(k)\nx=0;\nfor t=1:100\nx=advance(x,k);\nend\nif x>0\nj=x*x;\nelse\nj=0;\nend\nend\nfunction z=advance(x,k)\nz=x+0.01*(k-x);\nend';
 const parallel=await runScript(source,{mode,parfor}), serial=await runScript(source.replace('parfor (i=1:n, workers=4)','for i=1:n'),{mode});
 assert.equal(parallel.ok,true,JSON.stringify(parallel.error));assert.equal(serial.ok,true,JSON.stringify(serial.error));assert.deepEqual(parallel.env.y.re,serial.env.y.re);
});
test('local simulation call graph rejects effects, recursion and nested parfor',()=>{
 for(const body of ['z=rand();','disp(k); z=k;','z=k','z=f(k);','z=missing(k);','z=readmatrix(1);','parfor i=1:2; z(i)=i; end']) {
  const source='y=zeros(1,2); parfor i=1:2; y(i)=f(i); end;\nfunction z=f(k)\n'+body+'\nend';
  assert.equal(translate(source).ok,false,body);
 }
});
test('forged dependency source is rejected by child validation',async()=>{
 const text=JSON.stringify({index:'i',inputs:[],outputs:['y'],line:1,bodyLine:2,body:'y(i)=f(i);',functions:[{name:'f',source:'function z=f(k)\nz=rand();\nend',line:4}]});
 await assert.rejects(executeParforTask({text,start:1,end:1,inputs:[]},rt,loadCode));
});

for(const mode of ['debug','fast'])test(`parfor ${mode}: vector slices, matrix results flattened and multiple outputs`,async()=>{
 const source='n=4; Y=zeros(3,n); U=zeros(n,2); M=zeros(4,n); J=zeros(1,n); parfor i=1:n; [Y(:,i),U(i,:),J(i),v]=simulate(i); M(:,i)=v(:); end; disp(Y); disp(U); disp(M); disp(J);\nfunction [y,u,j,m]=simulate(k)\ny=[k;k+1;k+2];\nu=[2*k,3*k];\nj=k^2;\nm=[k,2*k;3*k,4*k];\nend';
 const p=await runScript(source,{mode,parfor}),s=await runScript(source.replace('parfor','for'),{mode});
 assert.equal(p.ok,true,JSON.stringify(p.error));assert.equal(s.ok,true,JSON.stringify(s.error));
 for(const name of ['Y','U','M','J'])assert.deepEqual(p.env[name].re,s.env[name].re,name);
});
test('slice shape failure preserves all outputs',async()=>{
 const p=await runScript('Y=ones(3,2); J=ones(1,2); parfor i=1:2; J(i)=i; Y(:,i)=[i;i]; end',{mode:'fast',parfor});
 assert.equal(p.ok,false);assert.deepEqual([...p.env.Y.re],[1,1,1,1,1,1]);assert.deepEqual([...p.env.J.re],[1,1]);
});

const batchSimulationSource = "N=8; T=20; dt=0.05;\nR=ones(T,N); D=zeros(T,N); P=zeros(2,N); X0=zeros(2,N);\nfor k=1:N\n    R(:,k)=k*ones(T,1);\n    R(11:T,k)=2*k;\n    D(6:T,k)=0.1*k;\n    P(:,k)=[1+0.1*k;0.5+0.05*k];\n    X0(:,k)=[0.1*k;-0.05*k];\nend\nY=zeros(T,N); U=zeros(T,N); X=zeros(2*T,N); J=zeros(1,N);\nparfor (i=1:N, workers=4)\n    [Y(:,i),U(:,i),states,J(i)]=simulate(R(:,i),D(:,i),P(:,i),X0(:,i),dt);\n    X(:,i)=states(:);\nend\ndisp(Y); disp(U); disp(X); disp(J);\nfunction [y,u,xhist,j]=simulate(r,d,p,x,dt)\n    n=length(r);\n    y=zeros(n,1); u=zeros(n,1); xhist=zeros(2,n); j=0;\n    for t=1:n\n        u(t)=p(1)*(r(t)-x(1))-p(2)*x(2);\n        x=x+dt*[x(2);u(t)+d(t)-x(1)];\n        y(t)=x(1);\n        xhist(:,t)=x;\n        j=j+dt*(r(t)-y(t))^2;\n    end\nend";
for(const mode of ['debug','fast'])test(`parfor ${mode}: batch trajectories with independent references, disturbances, parameters and initial states`,async()=>{
 const p=await runScript(batchSimulationSource,{mode,parfor}),s=await runScript(batchSimulationSource.replace('parfor (i=1:N, workers=4)','for i=1:N'),{mode});
 assert.equal(p.ok,true,JSON.stringify(p.error));assert.equal(s.ok,true,JSON.stringify(s.error));
 for(const name of ['R','D','P','X0','Y','U','X','J'])assert.deepEqual(p.env[name].re,s.env[name].re,name);
 const {Y,U,X,J}=p.env;
 assert.deepEqual([Y.rows,Y.cols,U.rows,U.cols,X.rows,X.cols],[20,8,20,8,40,8]);
 for(let k=1;k<=8;k++){
  const u=(1+0.1*k)*(k-0.1*k)-(0.5+0.05*k)*(-0.05*k);
  assert.ok(Math.abs(U.re[(k-1)*20]-u)<1e-12);
  assert.ok(Math.abs(Y.re[(k-1)*20]-(0.1*k-0.05*0.05*k))<1e-12);
  assert.equal(X.re[(k-1)*40],Y.re[(k-1)*20]);
  assert.ok(Number.isFinite(J.re[k-1]));
 }
});

for(const mode of ['debug','fast'])test('parfor '+mode+': external transitive private helper functions',async()=>{
 const externalFiles={'lib/simulate.m':'function y=simulate(x)\ny=helper(x);\nend\nfunction y=helper(x)\ny=x^2+1;\nend'};
 const source='y=zeros(1,4); parfor i=1:4; y(i)=simulate(i); end';
 const p=await runScript(source,{mode,parfor,externalFiles}),s=await runScript(source.replace('parfor','for'),{mode,externalFiles});
 assert.equal(p.ok,true,JSON.stringify(p.error));assert.equal(s.ok,true,JSON.stringify(s.error));assert.deepEqual([...p.env.y.re],[2,5,10,17]);assert.deepEqual(p.env.y.re,s.env.y.re);
});
test('parallel child plans reject linked script control-flow markers explicitly',()=>{
 const source='y=zeros(1,2); parfor i=1:2; y(i)=simulate(i); end';
 const externalFiles={'simulate.m':'function y=simulate(x)\nsetup;\ny=x;\nend','setup.m':'x=x+1;\nreturn;'};
 assert.equal(translate(source,{externalFiles}).errors[0].code,'parforUnsupported');
});
