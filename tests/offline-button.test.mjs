import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source=(await readFile(new URL('../assets/js/offline.js',import.meta.url),'utf8'))
 .replace("import {t} from './i18n.js';",'')
 .replace("import.meta.url", "'https://example.test/EEVL/assets/js/offline.js'")
 .replace('export function setupOfflineButton','function setupOfflineButton');
const dictionaries=Object.fromEntries(await Promise.all(['en','pt-BR','es'].map(async code=>[code,JSON.parse(await readFile(new URL(`../locales/${code}.json`,import.meta.url),'utf8'))])));
const download='M12 3v12m-5-5 5 5 5-5M4 17v3h16v-3',check='m5 12 4 4L19 6';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate){for(let i=0;i<20;i++){if(predicate())return;await tick();}assert.ok(predicate(),'asynchronous UI settled');}

function page({ready=false,supported=true,waiting=false,holdStatus=false,path='simulators/demo/index.html',custom=false,online=true,persist=true,integration=false,desktop=null}={}){
 const events={},buttonEvents={},registrationEvents={},attributes={},icon={setAttribute(key,value){this[key]=value;}},progress={hidden:true,textContent:''};
 const button={dataset:{},attributes,setAttribute(key,value){attributes[key]=value;},querySelector:s=>s==='path'?icon:progress,addEventListener(type,fn){buttonEvents[type]=fn;}};
 let language='en',preparePort,statusPort,persistCalls=0,updateChecks=0;const swEvents={};
 const control={ready,fail:false};
 const worker={postMessage(message,[port]){
  if(message.type==='OFFLINE_STATUS'){if(holdStatus)statusPort=port;else port.send({type:'status',ready:control.ready});}
  if(message.type==='OFFLINE_PREPARE'){preparePort=port;port.send({type:'progress',done:1,total:3});}
 }};
 // A waiting worker takes over on SKIP_WAITING, announced through controllerchange like in a browser.
 const takeover=()=>({postMessage(message){if(message.type==='SKIP_WAITING'){registration.waiting=null;swEvents.controllerchange?.();}}});
 const registration={active:worker,waiting:waiting?takeover():null,addEventListener(type,fn){registrationEvents[type]=fn;},update(){updateChecks++;return online?Promise.resolve():Promise.reject(Error('offline'));}};
 const navigator=supported?{onLine:online,serviceWorker:{ready:Promise.resolve(registration),controller:worker,addEventListener(type,fn){swEvents[type]=fn;},removeEventListener(type){delete swEvents[type];}},storage:persist?{persist(){persistCalls++;return Promise.resolve(true);}}:undefined}:{};
 const document={querySelector:()=>({insertAdjacentElement(position,element){assert.equal(position,'beforebegin');assert.equal(element,button);}}),createElement:()=>button,addEventListener(type,fn){events[type]=fn;}};
 const t=(key,values={})=>Object.entries(values).reduce((text,[name,value])=>text.replaceAll(`{${name}}`,String(value)),dictionaries[language][key]);
 const canonical=path.endsWith('/')?path+'index.html':path;
 let placed=false;
 const before={insertAdjacentElement(position,element){assert.equal(position,'beforebegin');assert.equal(element,button);placed=true;}};
 const context={URL,document,navigator,window:{caches:{}},location:{pathname:'/EEVL/'+path},t,before,console:{warn(){}},setTimeout:()=>1,clearTimeout(){},fetch:async()=>({ok:true,json:async()=>integration?({simulators:{},integrations:{demo:{path:canonical}}}):({simulators:{demo:{path:canonical}}})}),MessageChannel:class{constructor(){this.port1={close(){}};this.port2={send:data=>this.port1.onmessage({data})};}}};
 if(desktop)context.eevlDesktop=desktop;
 runInNewContext(source+(custom?'\nsetupOfflineButton({before,translate:t});':'\nsetupOfflineButton();'),context);
 if(custom)assert.equal(placed,true,'custom destination receives the button, outside the language menu');
 return {button,icon,progress,t,registration,control,async settled(){await until(()=>!button.disabled||button.dataset.state==='offlineUnsupported');},click:()=>buttonEvents.click(),language(code){language=code;events.languagechange();},get persistCalls(){return persistCalls;},get updateChecks(){return updateChecks;},update(){registration.waiting=takeover();registration.installing={state:'installed',addEventListener(type,fn){fn();}};registrationEvents.updatefound();},replyStatus(){statusPort.send({type:'status',ready:control.ready});},complete(fail=false){control.ready=!fail;preparePort.send(fail?{type:'error',message:'download failed'}:{type:'complete'});}};
}

test('EEVL Scripts uses its explicit toolbar destination and supports the directory URL and translated state after reload',async()=>{
 for(const path of ['experiments/scripts/','experiments/scripts/index.html']){
  const p=page({path,custom:true,ready:true});await p.settled();state(p,'offlineReady');
  for(const lang of ['pt-BR','en','es']){p.language(lang);assert.equal(p.button.title,p.t('offlineReady'));}
 }
});
test('FastSim, Lecture and other standalone integrations use the same button, found in the manifest integrations',async()=>{
 for(const path of ['experiments/fast-sim/','experiments/fast-sim/index.html','experiments/lecture-l2/','experiments/lecture-l2/index.html']){
  const p=page({path,custom:true,integration:true,ready:true});await p.settled();state(p,'offlineReady');
  for(const lang of ['pt-BR','en','es'])p.language(lang);
 }
 const other=page({path:'experiments/other/index.html',integration:true});assert.equal(other.button.dataset.state,undefined,'unlisted pages get no button');
});
function state(p,expected){assert.equal(p.button.dataset.state,expected);assert.equal(p.icon.d,expected==='offlineReady'||expected==='offlineDesktop'?check:download);assert.equal(p.button.attributes['aria-label'],p.button.title);}

test('shared offline control: download, visible progress, check, reload and retry after error',async()=>{
 const p=page();await p.settled();state(p,'offlineDownload');assert.equal(p.button.title,p.t('offlineDownload'));
 const preparing=p.click();state(p,'offlinePreparing');assert.equal(p.button.disabled,true);assert.equal(p.button.attributes['aria-busy'],'true');
 assert.equal(p.progress.hidden,false);assert.equal(p.progress.textContent,'1/3');assert.equal(p.button.title,p.t('offlineProgress',{done:1,total:3}));
 for(const language of ['pt-BR','es','en']){p.language(language);assert.equal(p.button.title,p.t('offlineProgress',{done:1,total:3}));}
 p.complete();await preparing;state(p,'offlineReady');assert.equal(p.progress.hidden,true);assert.equal(p.button.attributes['aria-busy'],'false');assert.equal(p.button.disabled,false);
 const reloaded=page({ready:p.control.ready});await reloaded.settled();state(reloaded,'offlineReady');
 const failing=p.click();state(p,'offlinePreparing');p.complete(true);await failing;state(p,'offlineError');assert.equal(p.button.disabled,false);
 const retry=p.click();state(p,'offlinePreparing');p.complete();await retry;state(p,'offlineReady');
});

test('unsupported and pending update stay unconfirmed; late old-worker replies cannot restore check',async()=>{
 const unsupported=page({supported:false});state(unsupported,'offlineUnsupported');assert.equal(unsupported.button.disabled,true);
 const waiting=page({ready:true,waiting:true});await waiting.settled();state(waiting,'offlineNeedsUpdate');
 const pending=page({ready:true,holdStatus:true});await tick();pending.update();pending.replyStatus();await pending.settled();state(pending,'offlineNeedsUpdate');
 const p=page({ready:true});await p.settled();state(p,'offlineReady');const preparing=p.click();p.update();p.complete();await preparing;state(p,'offlineNeedsUpdate');
 const currentVersion=page({ready:false});await currentVersion.settled();state(currentVersion,'offlineDownload');const currentPrep=currentVersion.click();currentVersion.complete();await currentPrep;state(currentVersion,'offlineReady');
});

test('shared visual rules use filled gray, green/white check and red with visible focus in both themes',async()=>{
 const css=await readFile(new URL('../assets/css/main.css',import.meta.url),'utf8');
 const rule=selector=>css.slice(css.indexOf(selector+'{')+selector.length+1).split('}')[0];
 assert.match(rule('.offline-button'),/background:#64727c/);assert.match(rule('.offline-button'),/color:#fff/);
 assert.match(rule('.offline-button[data-state=offlineReady]'),/background:#1b7f48/);assert.match(rule('.offline-button[data-state=offlineReady]'),/color:#fff/);
 assert.match(rule('.offline-button[data-state=offlineError]'),/background:#ba3535/);
 assert.match(css,/button:focus-visible[^}]+outline:3px solid var\(--blue\)/);
 assert.doesNotMatch(rule('.offline-button:disabled'),/opacity/);
});

test('update available: yellow button, click installs the new version, downloads it and turns green',async()=>{
 const p=page({ready:true,waiting:true});await p.settled();state(p,'offlineNeedsUpdate');
 const updating=p.click();state(p,'offlinePreparing');assert.equal(p.button.disabled,true);
 await until(()=>p.progress.textContent==='1/3');p.complete();await updating;state(p,'offlineReady');assert.equal(p.button.disabled,false);
 const later=page({ready:true,holdStatus:true});await tick();later.update();later.replyStatus();await later.settled();state(later,'offlineNeedsUpdate');
});

test('new version is checked only with a connection; offline the button stays unchanged and silent',async()=>{
 const online=page({ready:true});await online.settled();assert.equal(online.updateChecks,1);state(online,'offlineReady');
 const offline=page({ready:true,online:false});await offline.settled();assert.equal(offline.updateChecks,0);state(offline,'offlineReady');
 const rejected=page({ready:true});await rejected.settled();state(rejected,'offlineReady');
});

test('download asks for persistent storage once per click and tolerates browsers without it',async()=>{
 const p=page();await p.settled();assert.equal(p.persistCalls,0,'no prompt before the user acts');
 const preparing=p.click();p.complete();await preparing;state(p,'offlineReady');assert.equal(p.persistCalls,1);
 const bare=page({persist:false});await bare.settled();const saving=bare.click();bare.complete();await saving;state(bare,'offlineReady');
});

test('shared visual rules show amber for a pending update',async()=>{
 const css=await readFile(new URL('../assets/css/main.css',import.meta.url),'utf8');
 const rule=css.slice(css.indexOf('.offline-button[data-state=offlineNeedsUpdate]{')).split('}')[0];
 assert.match(rule,/background:#f2b705/);assert.match(rule,/color:#1d2328/);
});

test('EEVL Desktop: the installed package is offline by itself, without a worker or a download',async()=>{
 const p=page({ready:false,desktop:{host:'electron',installed:true}});
 state(p,'offlineDesktop');assert.equal(p.button.disabled,true);assert.equal(p.icon.d,check);
 for(const code of ['en','pt-BR','es']){p.language(code);assert.equal(p.button.title,dictionaries[code].offlineDesktop);}
 // Only the flag of the desktop host counts: any other object keeps the web behaviour.
 const web=page({ready:true,desktop:{host:'electron',installed:'yes'}});await web.settled();state(web,'offlineReady');
});
