import {createVirtualFiles,decodeVirtualFiles,encodeVirtualFiles} from '../../assets/js/virtual-files.js';
import {readFolder,writeFolder} from './folder-files.js';
import {virtualRunFiles,createScriptFileOutputs} from '../../assets/js/script/exec/virtual-file-adapter.js';
import {createSession} from '../../assets/js/script/exec/host.js';
import {DEFAULT_PARAMETERS} from '../../simulators/control-systems/mrac-design/model.js';
export {DEFAULT_PARAMETERS};
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
function fields(v, allowed) { if (!object(v) || Object.keys(v).some(k=>!allowed.includes(k))) throw Error('Invalid input fields'); }
function workerRun(url, input, signal) { return new Promise((resolve,reject)=>{ const w=new Worker(url,{type:'module'}); let timer; const abort=()=>finish(Error('Cancelled')); function finish(error,result){clearTimeout(timer);signal?.removeEventListener('abort',abort);w.terminate();error?reject(error):resolve(result);} timer=setTimeout(()=>finish(Error('Execution timeout')),30000);w.onmessage=e=>e.data.error?finish(Error(JSON.stringify(e.data.error))):finish(null,e.data.result);w.onerror=()=>finish(Error('Worker failed'));signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();else w.postMessage(input); }); }
async function script(input,signal,onFile,folder){
 fields(input,['code','files','fileEncoding','folder']);if(input.folder!==undefined&&typeof input.folder!=='boolean')throw Error('Invalid folder');if(input.folder&&!folder)throw Error('No project folder selected: choose one on the AI Connection page first');if(input.fileEncoding!==undefined&&!['base64','utf8'].includes(input.fileEncoding))throw Error('Invalid fileEncoding');if(typeof input.code!=='string'||input.code.length>65536)throw Error('Invalid code');
 let inputStore=input.files===undefined?createVirtualFiles():await decodeVirtualFiles(input.files),folderInfo=null;
 if(input.folder){   // folder files first; files sent inline win on equal names
  const fromFolder=await readFolder(folder);folderInfo={name:folder.name,read:fromFolder.read,skipped:fromFolder.skipped};
  for(const {filename} of inputStore.list())fromFolder.store.write(filename,inputStore.read(filename).bytes,{mime:inputStore.read(filename).mime,overwrite:true});
  inputStore=fromFolder.store;
 }
 const out=createScriptFileOutputs();
 if(signal?.aborted)throw Error('Cancelled');
 return new Promise((resolve,reject)=>{
  let session,timer,consoleText='',errors=[],truncated=false,settled=false,queue=Promise.resolve(),fileBytes=0;
  const abort=()=>finish(Error('Cancelled'));
  function finish(error,result){if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);session?.dispose();error?reject(error):resolve(result);}
  session=createSession({onMessage:m=>{
    if(settled)return;
    if(m.type==='out'){consoleText+=String(m.text??'');if(consoleText.length>200000){consoleText=consoleText.slice(-200000);truncated=true;}if(m.dropped)truncated=true;}
    else if(m.type==='clc'){consoleText='';truncated=false;}
    else if(m.type==='error')errors.push(m.error);
    else if(m.type==='files-out'){
      queue=queue.then(()=>out.accept(m));queue.catch(e=>finish(e));
    }
    else if(m.type==='fig-export'){
      queue=queue.then(async()=>{
        out.accept(m);
        const {renderExportRequest}=await import('../../assets/js/ui/figures/figures.js?v=1.1.183');
        for(const request of m.requests){
          if(settled)throw Error('Cancelled');
          const blob=await renderExportRequest(request);
          if(blob.size>20*1024*1024||fileBytes+blob.size>40*1024*1024)throw Error('Figure export size limit exceeded');
          fileBytes+=blob.size;
          if(settled)throw Error('Cancelled');
          await out.acceptFigure(request,blob);
        }
      });queue.catch(e=>finish(e));
    }
    else if(m.type==='done'){queue.then(async()=>{
      const ok=!!m.stats?.ok;const result={ok,console:consoleText,truncated,errors:await withHelpHints(errors),stats:m.stats,files:ok?out.store.list():[]};
      if(ok&&folderInfo){folderInfo.written=await writeFolder(folder,out.store);result.folder=folderInfo;}
      if(ok){if(!folderInfo)result.fileBundle=await encodeVirtualFiles(out.store,{text:input.fileEncoding==='utf8'});if(onFile)for(const meta of result.files){if(settled)throw Error('Cancelled');await onFile(meta,new Blob([out.store.read(meta.filename).bytes],{type:meta.mime}));}}
      finish(null,result);
    }).catch(e=>finish(e));}
    else if(m.type==='stopped')finish(Error('Stopped'));
  }});
  timer=setTimeout(()=>finish(Error('Execution or export timeout')),30000);
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();else try{session.run(input.code,{mode:'fast',format:'long',lang:'en',virtualFiles:virtualRunFiles(inputStore)});}catch(e){finish(e);}
 });
}
// Function-related errors point to the help tool, so an agent that guessed a MATLAB signature can look up the EEVL one in the same channel.
const HELP_ERROR_CODES=new Set(['tooManyInputs','tooFewInputs','tooManyOutputs','undefinedFunction']);
export async function withHelpHints(errors){
  if(!errors.some(e=>HELP_ERROR_CODES.has(e?.code)))return errors;
  const core=await import('../scripts/help-core.js');
  return errors.map(e=>{
    if(!HELP_ERROR_CODES.has(e?.code))return e;
    const name=e.params?.name??/'([A-Za-z_]\w*)'/.exec(String(e.message??''))?.[1];
    return name&&core.helpEntry(name)?{...e,help:{tool:'script-studio.help',input:{name}}}:e;
  });
}
async function help(input){
  fields(input,['name','lang']);const name=input.name;
  if(typeof name!=='string'||!/^[A-Za-z_][A-Za-z0-9_.]{0,63}$/.test(name))throw Error('Invalid name');
  const lang=input.lang??'en';if(!['en','pt-BR','es'].includes(lang))throw Error('Invalid lang');
  const core=await import('../scripts/help-core.js');await core.loadHelpLang(lang);
  const entry=core.helpEntry(name,lang);
  if(!entry){const suggestions=core.suggestNames(name);return {found:false,name,suggestions,text:core.formatNotFound(name,lang==='en'?{notFound:"'{name}' is not an EEVL Scripts function.",didYouMean:'Did you mean: {names}?'}:undefined)};}
  const labels=lang==='en'?{forms:'Usage forms:',see:'See also:',alias:'{alias} is another name for {name}.',others:'Other names:'}:undefined;
  const {doc,aliases,related,minIn,maxIn,maxOut,example,forms}=entry;
  return {found:true,name:entry.name,aliases,doc,minIn,maxIn,maxOut,example,forms:forms.map(({call,text})=>({call,text})),related,text:core.formatHelpText(entry,labels)};
}
async function mrac(input,signal){fields(input,['parameters','maxPoints']);const params=input.parameters??{};fields(params,Object.keys(DEFAULT_PARAMETERS));for(const [k,v] of Object.entries(params)){const d=DEFAULT_PARAMETERS[k];if(Array.isArray(d)?(!Array.isArray(v)||v.length>8||!v.every(Number.isFinite)):typeof v!==typeof d)throw Error('Invalid parameter: '+k);}const max=input.maxPoints??200;if(!Number.isInteger(max)||max<2||max>2000)throw Error('Invalid maxPoints');const result=await workerRun(new URL('../../simulators/control-systems/mrac-design/worker.js',import.meta.url),{...DEFAULT_PARAMETERS,...params},signal);const n=result.time.length, count=Math.min(n,max),indices=Array.from({length:count},(_,i)=>Math.round(i*(n-1)/(count-1)));const sample=a=>indices.map(i=>a[i]);return {N:result.N,ts:result.ts,plant:result.plant,model:result.model,indices,time:sample(result.time),r:sample(result.r),series:result.series.map(group=>group.map(sample)),seriesNames:[['theta1','theta2','thetay','thetar'],['y','ym'],['e1'],['u'],['p11','p22','p33','p44'],['w1','w2'],['normtheta','M0','2M0'],['m'],['E1']]};}
// .evlm tools (assets/js/evlm/tools.js): the FastSim's compiler, runner (its Worker) and check evaluator, as the page uses them.
function fastSimRun(model,params,signal){return new Promise((resolve,reject)=>{const w=new Worker(new URL('../../assets/js/fastsim/sim-worker.js',import.meta.url),{type:'module'});let timer;const abort=()=>finish(Error('Cancelled'));function finish(error,result){clearTimeout(timer);signal?.removeEventListener('abort',abort);w.terminate();error?reject(error):resolve(result);}timer=setTimeout(()=>finish(Error('Simulation timeout (60 s)')),60000);w.onmessage=e=>{const m=e.data??{};if(m.type==='result')finish(null,m);else if(m.type==='error')finish(Error(m.message??'simulation failed'));};w.onerror=()=>finish(Error('Worker failed'));signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();else w.postMessage({type:'run',model,params});});}
async function evlm(tool,input,signal){const {evlmTool}=await import('../../assets/js/evlm/tools.js');let compiler=null;try{return await evlmTool(tool,input,{run:(m,p)=>fastSimRun(m,p,signal),compileC:async job=>{const {createCCompiler}=await import('../../assets/js/c-compiler/index.js');return (compiler??=createCCompiler()).compile(job);}});}finally{compiler?.dispose();}}
export async function runRequest(request,{signal,onFile,folder}={}){let tool;try{fields(request,['tool','input']);tool=request.tool;const input=request.input??{};if(signal?.aborted)throw Error('Cancelled');let result;if(tool==='script-studio.run')result=await script(input,signal,onFile,folder);else if(tool==='script-studio.help')result=await help(input);else if(tool==='mrac-design.simulate')result=await mrac(input,signal);else if(tool==='fastsim.sep.run')result=await workerRun(new URL('../../assets/js/fastsim/sep-worker.js',import.meta.url),input,signal);else if(/^evlm\.(catalog|validate|simulate)$/.test(tool))result=await evlm(tool,input,signal);else throw Error('Unknown tool');return {protocol:'eevl-tools/1',tool,ok:result.ok!==false,result};}catch(e){return {protocol:'eevl-tools/1',tool:typeof tool==='string'?tool:null,ok:false,error:String(e.message??e)};}}
