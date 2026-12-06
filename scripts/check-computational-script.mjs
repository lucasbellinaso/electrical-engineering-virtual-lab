import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const cwd=resolve(process.argv[2]);
function run(code,files){
 const r=spawnSync(process.execPath,['--permission','--allow-fs-read=.','--disallow-code-generation-from-strings','--max-old-space-size=512','scripts/run-computational-script.mjs'],{cwd,input:JSON.stringify({tool:'script-studio.run',input:{code,...(files?{files}:{})}}),encoding:'utf8',timeout:30000,maxBuffer:2000000,env:{}});
 assert.equal(r.status,0,r.stderr||String(r.error));return JSON.parse(r.stdout);
}
const m=run('A = [1 2; 3 4];\ndisp(A*A);');
assert.equal(m.ok,true,JSON.stringify(m));assert.deepEqual(m.result.console.trim().split(/\s+/).map(Number),[7,10,15,22]);
const s=run('disp(sum(1:10));');assert.equal(s.ok,true,JSON.stringify(s));assert.equal(Number(s.result.console.trim()),55);
const c=run('disp(eig([2 0; 0 3]));');assert.equal(c.ok,true,JSON.stringify(c));assert.deepEqual(c.result.console.trim().split(/\s+/).map(Number).sort((a,b)=>a-b),[2,3]);
assert.equal(run('A = ;').ok,false);
assert.equal(run('disp(process);').ok,false);
console.log(JSON.stringify({matrix:m.result.console,sum:s.result.console,eigenvalues:c.result.console}));

const {createVirtualFiles,encodeVirtualFiles,decodeVirtualFiles}=await import('../assets/js/virtual-files.js');
const files=createVirtualFiles();files.write('dados/input.csv','1,2\n3,4\n');
const response=run("A=readmatrix('dados/input.csv'); writematrix(2*A,'out/result.csv');",await encodeVirtualFiles(files));
assert.equal(response.ok,true,JSON.stringify(response));const out=await decodeVirtualFiles(response.result.fileBundle);assert.equal(out.readText('out/result.csv'),'2,4\n6,8\n');
const bad=await encodeVirtualFiles(files);bad.files[0].sha256='0'.repeat(64);assert.equal(run('disp(1);',bad).ok,false);

const fig=run("t=linspace(0,10,100); plot(t,sin(t)); title('Headless sine'); xlabel('t (s)'); ylabel('Amplitude'); exportgraphics(gcf,'figures/sine.svg');");
assert.equal(fig.ok,true,JSON.stringify(fig));const svg=(await decodeVirtualFiles(fig.result.fileBundle)).readText('figures/sine.svg');
assert.match(svg,/<svg /);assert.match(svg,/Headless sine/);assert.match(svg,/<path d="M/);assert.match(svg,/t \(s\)/);
assert.equal(run("plot([1 2],[3 4]); exportgraphics(gcf,'a.png');").ok,false);

const project=createVirtualFiles();
project.write('lib/setup.m','x=3;\nreturn;\nx=99;');
project.write('lib/twice.m','function y=twice(x)\ny=helper(x);\nend\nfunction y=helper(x)\ny=2*x;\nend');
const linked=run('setup; disp(twice(x));',await encodeVirtualFiles(project));
assert.equal(linked.ok,true,JSON.stringify(linked));assert.equal(Number(linked.result.console.trim()),6);
project.write('other/twice.evls','function y=twice(x)\ny=x;\nend');
assert.equal(run('disp(twice(2));',await encodeVirtualFiles(project)).ok,false);
