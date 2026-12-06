import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {layoutElectrical} from '../assets/js/schematic/layout.js';
import {renderElectricalSvg} from '../assets/js/schematic/render.js';

const c=(id,type,a,b,value)=>({id,type,displayValue:value,ports:[{id:'p',net:a},{id:'n',net:b}]});
const examples=[
 ['rc-auto',[c('V1','V','in','0','5'),c('R1','R','in','out','1k'),c('C1','C','out','0','1u')],'auto'],
 ['rc-astar',[c('V1','V','in','0','5'),c('R1','R','in','out','1k'),c('C1','C','out','0','1u')],'astar'],
 ['resistor',[c('R1','R','a','0','10k')],'auto']
];
const temp=await mkdtemp(join(tmpdir(),'eevl-schematic-'));
try{
 const fragments=examples.map(([id,cs,routing])=>'<section id="'+id+'">'+renderElectricalSvg(layoutElectrical(cs,{routing}))+'</section>');
 const file=join(temp,'test.html'),png=join(temp,'schematics.png');
 await writeFile(file,'<!doctype html><meta charset="utf-8"><style>body{background:white;color:black}section{display:inline-block;width:30%;vertical-align:top}svg{width:100%;height:300px}</style>'+fragments.join('')+
 '<script>const clearLabels=s=>{const labels=[...s.querySelectorAll("text[data-label-kind]")].map(t=>t.getBBox());const overlaps=(a,b)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;const v=s.viewBox.baseVal;return labels.every((a,i)=>a.x>=v.x&&a.y>=v.y&&a.x+a.width<=v.x+v.width&&a.y+a.height<=v.y+v.height&&labels.slice(i+1).every(b=>!overlaps(a,b)));};const ss=[...document.querySelectorAll("svg")];const ok=ss.length===3&&ss.every(s=>s.getBBox().width>0&&s.getBBox().height>0&&s.querySelector("path")&&s.getBoundingClientRect().width>0&&clearLabels(s));document.body.dataset.result=ok?"ok":"fail";</script>');
 const chrome=process.env.CHROME||'google-chrome';
 const args=['--headless','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--user-data-dir='+join(temp,'profile')];
 if(process.env.EEVL_CHROME_NO_SANDBOX==='1')args.push('--no-sandbox');
 const url=pathToFileURL(file).href;
 const dom=spawnSync(chrome,[...args,'--dump-dom',url],{encoding:'utf8',timeout:30000});
 assert.equal(dom.status,0,dom.stderr||String(dom.error));assert.match(dom.stdout,/data-result="ok"/);
 const shot=spawnSync(chrome,[...args,'--window-size=1200,400','--screenshot='+png,url],{encoding:'utf8',timeout:30000});
 assert.equal(shot.status,0,shot.stderr||String(shot.error));
 const bytes=await readFile(png);assert.equal(bytes.subarray(1,4).toString(),'PNG');assert.ok(bytes.length>2000);
 if(process.argv[2])await writeFile(process.argv[2],bytes);
 console.log('Three schematic SVGs rendered in Chromium; PNG captured');
}finally{await rm(temp,{recursive:true,force:true});}
