import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
const cwd=resolve(process.argv[2]),temp=await mkdtemp(join(tmpdir(),'eevl-figure-test-'));
try{
 const dest=join(temp,'out');
 const {createVirtualFiles,encodeVirtualFiles}=await import('../assets/js/virtual-files.js');
 const project=createVirtualFiles();project.write('lib/setup.m','t=linspace(0,1,20);');
 const code="setup; plot(t,t.^2); title('Quadratic'); exportgraphics(gcf,'figures/curve.svg'); exportgraphics(gcf,'figures/curve.png','Resolution',300);";
 const r=spawnSync(process.execPath,['scripts/run-computational-figures.mjs',dest],{cwd,input:JSON.stringify({tool:'script-studio.run',input:{code,files:await encodeVirtualFiles(project)}}),encoding:'utf8',timeout:60000,maxBuffer:2000000,env:process.env});
 assert.equal(r.status,0,r.stderr||String(r.error));const result=JSON.parse(r.stdout);assert.equal(result.ok,true,JSON.stringify(result));
 assert.equal(result.result.files.length,2);
 const svg=await readFile(join(dest,'figures/curve.svg'),'utf8');assert.match(svg,/<svg/);assert.match(svg,/Quadratic/);
 const png=await readFile(join(dest,'figures/curve.png'));assert.equal(png.subarray(1,4).toString(),'PNG');assert.equal(png.readUInt32BE(16),2000);assert.equal(png.readUInt32BE(20),1500);
 const phys=png.indexOf('pHYs');assert.ok(phys>0);assert.equal(png.readUInt32BE(phys+4),11811);
 console.log('SVG title and PNG dimensions/DPI verified');
}finally{await rm(temp,{recursive:true,force:true});}
