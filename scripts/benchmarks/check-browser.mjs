import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdtemp,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {collectionMarkdown} from './aggregate.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const spice=process.argv.includes('--spice'),full=process.argv.includes('--full');
const xyceModes=['linear','extended','gummel-poon','main-components'].filter(mode=>process.argv.includes('--xyce-'+mode));
if(xyceModes.length>1)throw new Error('Choose one Xyce suite');
const [xyce]=xyceModes;
const out=resolve(process.argv.slice(2).find(a=>!a.startsWith('--'))??(xyce==='gummel-poon'?'artifacts/xyce-gummel-poon-browser':'artifacts/benchmark'));
const temp=await mkdtemp(join(tmpdir(),'eevl-bench-'));
const server=createServer(async(req,res)=>{
  try{
    const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    if(!path.startsWith(resolve(root)+sep))throw Error('path');
    const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.svg':'image/svg+xml'};
    // Development harness only: permit finer performance.now resolution.
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    res.setHeader('Content-Type',mime[extname(path)]??'application/octet-stream');
    res.end(await readFile(path));
  }catch{res.writeHead(404);res.end();}
});
let chrome,ws;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
  await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
  const args=['--headless','--disable-gpu','--disable-dev-shm-usage','--enable-precise-memory-info','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--disable-background-networking','--no-default-browser-check','--no-first-run','--remote-debugging-port=0','--user-data-dir='+temp,'--window-size=1200,800'];
  if(process.env.EEVL_CHROME_NO_SANDBOX==='1')args.push('--no-sandbox');
  chrome=spawn(process.env.CHROME||'google-chrome',args,{stdio:'ignore',windowsHide:true});
  let launchError;chrome.on('error',e=>{launchError=e;});
  let port;
  for(let i=0;i<100&&!port;i++){if(launchError)throw launchError;try{port=(await readFile(join(temp,'DevToolsActivePort'),'utf8')).split('\n')[0];}catch{await sleep(100);}}
  assert.ok(port,'Chromium debugging port unavailable');
  const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
  let seq=0;const pending=new Map();
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
  function call(method,params={}){return new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error(method+' timeout'));},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});}
  await call('Page.enable');
  await call('Page.bringToFront');
  if(spice||xyce==='gummel-poon'){
    const host={os:os.platform(),release:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length,totalMemory:os.totalmem(),eevlRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()};
    if(xyce==='gummel-poon')host.browser=await call('Browser.getVersion');
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'window.benchmarkHost='+JSON.stringify(host)});
  }
  const xyceQuery=xyce&&xyce!=='linear'?'?'+xyce+'=1':'';
  await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/scripts/benchmarks/'+(xyce?'xyce-linear-browser.html'+xyceQuery:spice?'spice-browser.html'+(full?'?full=1':''):'browser.html')});
  let report,progress;
  for(let i=0;i<(spice||xyce?6000:150)&&!report;i++){
    const x=await call('Runtime.evaluate',{expression:'({report:window.benchmarkReport,error:window.benchmarkError,progress:window.benchmarkProgress})',returnByValue:true});
    if(x.result.value?.error)throw Error(x.result.value.error);
    if(x.result.value?.progress&&x.result.value.progress!==progress){progress=x.result.value.progress;console.log(progress);}
    report=x.result.value?.report;if(!report)await sleep(100);
  }
  assert.ok(report,'Browser benchmark did not finish');
  await mkdir(out,{recursive:true});
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  if(xyce){
    await writeFile(join(out,'report.md'),collectionMarkdown(report));
    const {loadXyceCases}=await import('./xyce-suite.mjs');
    assert.equal(report.summary.reports,(await loadXyceCases(xyce)).length);
    assert.equal(report.summary.ineligible,0);
    assert.ok(report.reports.every(r=>r.results.length===1&&r.results[0].eligible&&r.results[0].trials.length===35));
  }else if(spice){
    await writeFile(join(out,'report.md'),collectionMarkdown(report));
    assert.equal(report.summary.reports,full?48:18);
    assert.equal(report.summary.ineligible,0);
    assert.ok(report.reports.every(r=>r.results.every(c=>c.eligible&&c.trials.length===35)));
  }else{
    assert.equal(report.results.length,2);
    assert.ok(report.results.every(r=>r.eligible&&r.trials.length===4));
    assert.ok(report.results.every(r=>r.trials.every(t=>t.metrics.labelCount>0)));
  }
  const shot=await call('Page.captureScreenshot',{format:'png'});
  await writeFile(join(out,'preview.png'),Buffer.from(shot.data,'base64'));
  console.log('Chromium benchmark '+(spice?'comparison':'smoke')+' passed; report and preview saved');
}finally{
  ws?.close();
  if(chrome&&chrome.exitCode===null&&chrome.pid){const exited=new Promise(r=>chrome.once('exit',r));chrome.kill();await Promise.race([exited,sleep(3000)]);}
  server.closeAllConnections();await new Promise(r=>server.close(r));
  assert.equal(dirname(resolve(temp)),resolve(tmpdir()));
  assert.ok(basename(temp).startsWith('eevl-bench-'),'Unexpected temporary directory');
  await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
