// Trusted local adapter. Browser execution reuses AI Connection and EEVL Scripts' exact renderers.
// Invoke only inside an isolated environment without external network access.
import http from 'node:http';
import {spawn} from 'node:child_process';
import {readFile,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {resolve,extname,dirname,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {decodeVirtualFiles} from '../assets/js/virtual-files.js';
import {MAX_FILE_REQUEST_BYTES} from '../assets/js/file-transport.js';
const root=resolve(import.meta.dirname,'..');
const tool='script-studio.run';
let server,chrome,profile,ws,deadline;
const envelope=(ok,payload)=>({protocol:'eevl-tools/1',tool,ok,...payload});
let output;
try {
 const dest=process.argv[2];if(!dest)throw Error('Specify a new output directory');
 let size=0;const chunks=[];for await(const chunk of process.stdin){size+=chunk.length;if(size>MAX_FILE_REQUEST_BYTES)throw Error('Request too large');chunks.push(chunk);}
 const request=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));if(request.tool!==tool)throw Error('Invalid tool');
 const out=resolve(dest);await mkdir(out);
 const allowed=new Set(JSON.parse(await readFile(resolve(root,'runtime-manifest.json'),'utf8')).files);
 const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'};
 server=http.createServer(async(req,res)=>{
   try{const path=decodeURIComponent(new URL(req.url,'http://local').pathname).slice(1);
     if(!allowed.has(path)){res.writeHead(404).end();return;}
     res.writeHead(200,{'content-type':types[extname(path)]||'application/octet-stream','cache-control':'no-store'}).end(await readFile(resolve(root,path)));
   }catch{res.writeHead(404).end();}
 });
 await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok);});
 const origin='http://127.0.0.1:'+server.address().port;
 profile=await mkdtemp(resolve(tmpdir(),'eevl-render-'));
 const bin=process.env.CHROME||'/usr/bin/chromium';
 chrome=spawn(bin,['--headless=new','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--disable-extensions','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,...(process.env.EEVL_CHROME_NO_SANDBOX==='1'?['--no-sandbox']:[]),'about:blank'],{stdio:['ignore','ignore','pipe']});
 let spawnError=null,chromeExit=null,chromeStderr='';chrome.on('error',e=>spawnError=e);
 chrome.on('exit',(code,signal)=>{chromeExit=String(code??signal);});
 chrome.stderr.on('data',chunk=>{chromeStderr=(chromeStderr+chunk.toString()).slice(-4000);});
 let debugPort;for(let i=0;i<200;i++){if(spawnError)throw spawnError;if(chromeExit!==null)throw Error('Chromium exited ('+chromeExit+'): '+chromeStderr);try{debugPort=(await readFile(resolve(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];if(debugPort)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 if(!debugPort)throw Error('Chromium did not start: '+chromeStderr);
 const targets=await (await fetch('http://127.0.0.1:'+debugPort+'/json/list')).json();
 ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
 await new Promise((ok,bad)=>{ws.onopen=ok;ws.onerror=()=>bad(Error('DevTools unavailable'));});
 let id=0;const pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}};
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
 deadline=setTimeout(()=>{for(const p of pending.values())p.reject(Error('Browser deadline exceeded'));chrome.kill('SIGKILL');},45000);
 await cdp('Network.enable');
 await cdp('Page.enable');
 await cdp('Page.navigate',{url:origin+'/experiments/ai-connection/render-exports.html'});
 const evaluate=async(expression)=>{const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
 for(let i=0;i<100;i++){if(await evaluate('typeof window.renderEEVL === "function"'))break;if(i===99)throw Error('Renderer failed to load');await new Promise(r=>setTimeout(r,100));}
 const result=await evaluate('window.renderEEVL('+JSON.stringify(request)+')');
 const store=await decodeVirtualFiles({protocol:'eevl-files/1',files:result.files.map(({base64,...meta})=>({...meta,content:base64}))});
 for(const file of store.list()){
   const parts=file.filename.split('/');
   const target=resolve(out,...parts);if(!target.startsWith(out+sep))throw Error('Invalid output path');
   const bytes=store.read(file.filename).bytes;
   await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes,{flag:'wx'});
 }
 output=result.envelope;
}catch(e){output=envelope(false,{error:String(e.message??e)});}
finally{clearTimeout(deadline);ws?.close();chrome?.kill('SIGKILL');server?.close();if(profile)await rm(profile,{recursive:true,force:true}).catch(()=>{});}
process.stdout.write(JSON.stringify(output)+'\n');
