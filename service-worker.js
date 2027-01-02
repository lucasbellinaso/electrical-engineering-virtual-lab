/* VERSION is stamped automatically from the content of every cached resource (scripts/update-sw-version.mjs, run by the Stamp service worker version workflow on push to main): do not edit it by hand. Paths are scope-relative. */
const VERSION='eevl-93573ff4a321';
const SHELL=VERSION+'-shell', VISITED=VERSION+'-visited';
// Immutable, independently versioned compiler assets survive ordinary site upgrades.
const C_COMPILER_CACHE='eevl-c-compiler-v1';
const root=new URL('./',self.location.href);
const urls=[
 './','index.html','about.html','contribute.html','papers.html','desktop.html','manifest.json',
 'assets/css/main.css','assets/js/app.js','assets/js/catalog.js','assets/js/papers.js','assets/js/papers-core.js','assets/js/offline.js','assets/js/common.js','assets/js/i18n.js','assets/js/lesson-view.js','assets/css/lesson-view.css','assets/js/document.js','assets/js/desktop-page.js','assets/js/desktop-links.js','assets/js/simulator-authors.js','assets/js/lab.js','assets/js/legacy-i18n.js',
 'assets/js/legacy-runtime.js','assets/js/legacy-locales/siso.js','assets/js/legacy-locales/power.js','assets/js/legacy-locales/opamp-pid.js','assets/js/legacy-locales/fet-lab.js','assets/js/legacy-locales/bjt-amp.js','assets/js/legacy-locales/bjt-lab.js','assets/js/legacy-locales/fet-amp.js',
 'data/config.json','data/desktop.json','data/categories.json','data/papers.json','data/simulators.json','data/people.json','data/citation.json','data/offline-manifest.json','locales/en.json','locales/pt-BR.json','locales/es.json',
 'assets/branding/logo-icon.svg','assets/branding/favicon.svg','assets/icons/icon-192.png','assets/icons/icon-512.png','assets/images/minimum-search.svg','assets/images/photovoltaic.svg','assets/images/dft-spectrum.svg','assets/images/transmission-line.svg','assets/images/digital-modulation.svg','assets/images/adc-sampling-quantization.svg',
 'assets/images/control-lab.svg','assets/images/siso.svg','assets/images/buck.svg','assets/images/buck-step.svg','assets/images/dab.svg','assets/images/opamp.svg','assets/images/nodal-analysis.svg','assets/images/rc-rl.svg','assets/images/rlc.svg','assets/images/nodal-analysis-ac.svg','assets/images/magnetostatics.svg','assets/images/electrostatics.svg','assets/images/mrac-design.svg','assets/images/script-studio.svg','assets/images/ai-connection.svg','assets/images/fet-lab.svg','assets/images/bjt-amp.svg','assets/images/bjt-lab.svg','assets/images/fet-amp.svg','assets/images/fast-sim.webp'
].map(p=>new URL(p,root).href);
self.addEventListener('install',event=>{event.waitUntil(caches.open(SHELL).then(cache=>cache.addAll(urls)));});
self.addEventListener('message',event=>{
 if(event.data?.type==='SKIP_WAITING'){self.skipWaiting();return;}
 if(!['OFFLINE_STATUS','OFFLINE_PREPARE'].includes(event.data?.type)||!event.ports[0])return;
 const port=event.ports[0];event.waitUntil((async()=>{
  try{
   const shell=await caches.open(SHELL),cache=await caches.open(VISITED),manifestUrl=new URL('data/offline-manifest.json',root);
   const manifestResponse=(await shell.match(manifestUrl))||(await cache.match(manifestUrl));
   if(!manifestResponse)throw Error('manifest unavailable');
   const manifest=await manifestResponse.json(),id=event.data.id;
   const entry=typeof id==='string'?(Object.hasOwn(manifest.simulators,id)?manifest.simulators[id]:Object.hasOwn(manifest.integrations??{},id)?manifest.integrations[id]:null):null;
   if(!entry)throw Error('unknown simulator');
   const paths=entry.files;
   if(!Array.isArray(paths)||!paths.length)throw Error('empty manifest');
   const resources=paths.map(path=>{
    if(typeof path!=='string'||path.startsWith('/')||path.includes('..')||/^[a-z]+:/i.test(path))throw Error('invalid dependency');
    const url=new URL(path,root);if(url.origin!==root.origin||!url.pathname.startsWith(root.pathname))throw Error('invalid dependency');return url.href;
   });
   const marker=new URL('__offline_ready__/'+encodeURIComponent(id),root).href;
   if(event.data.type==='OFFLINE_STATUS'){
    const record=await cache.match(marker),metadata=record?await record.json():null;
    let ready=metadata?.version===VERSION;
    if(ready)for(const resource of resources)if(!await cache.match(resource)){ready=false;break;}
    port.postMessage({type:'status',ready});return;
   }
   const temporary='eevl-offline-tmp-'+crypto.randomUUID(),download=await caches.open(temporary);
   try{
    let done=0;
    for(const resource of resources){const response=await fetch(resource,{cache:'no-cache'});if(!response.ok)throw Error('download failed');await download.put(resource,response);port.postMessage({type:'progress',done:++done,total:resources.length});}
    await cache.delete(marker);
    for(const resource of resources){const response=await download.match(resource);if(!response)throw Error('incomplete download');await cache.put(resource,response);}
    for(const resource of resources)if(!await cache.match(resource))throw Error('incomplete cache');
    await cache.put(marker,new Response(JSON.stringify({version:VERSION}),{headers:{'Content-Type':'application/json'}}));
   }finally{await caches.delete(temporary);}
   port.postMessage({type:'complete'});
  }catch(error){port.postMessage({type:'error',message:String(error?.message||error)});}
 })());
});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{
 // Preserve already visited labs across an upgrade, refreshing them online on next use.
 const current=await caches.open(VISITED);
 for(const key of await caches.keys()) {
   if(key.startsWith('eevl-') && key.endsWith('-visited') && key!==VISITED) {
     const old=await caches.open(key);for(const request of await old.keys()){const response=await old.match(request);if(response)await current.put(request,response);}
   }
 }
 await Promise.all((await caches.keys()).filter(k=>k.startsWith('eevl-')&&![SHELL,VISITED,C_COMPILER_CACHE].includes(k)).map(k=>caches.delete(k)));
 await self.clients.claim();
})());});
// Network first, but a dead connection (Wi-Fi without internet, DNS stalled) must not leave the page loading forever:
// after WAIT ms a saved copy is used, and for the next 30 s saved copies are used at once. With no saved copy the
// request keeps waiting for the network. The network response still refreshes the saved copy when it arrives.
const WAIT=2500;let down=0;
function networkFirst(event,key,store,saved){
 // Deliver the network response independently of Cache Storage. Cold startup can
 // request hundreds of modules; waiting for cache writes (or a cache lookup)
 // before serving each response couples the application's boot to disk I/O.
 const network=fetch(event.request,{cache:'no-cache'}).then(response=>{
  down=0;return response;
 },error=>{down=Date.now()+30000;throw error;});
 const refresh=network.then(async response=>{
  if(response.ok){try{const copy=response.clone();await (await caches.open(store)).put(key.href,copy);}catch{}}
 });
 event.waitUntil(refresh.catch(()=>{}));
 const fallback=(async()=>{
  let copy;try{copy=await saved();}catch{}
  if(!copy)return network.catch(()=>offline());
  return Promise.race([network.catch(()=>copy),new Promise(resolve=>setTimeout(()=>resolve(copy),Date.now()<down?0:WAIT))]);
 })();
 // A responsive network also wins if Cache Storage is slow or never answers.
 return Promise.race([network.catch(()=>fallback),fallback]);
}
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==root.origin||!url.pathname.startsWith(root.pathname))return;
 const path=url.pathname.slice(root.pathname.length), key=new URL(url); key.search=''; key.hash='';
 if(/^experiments\/(scripts|fast-sim|circuit-editor)\/examples\/[a-z0-9-]+\/$/.test(path)||path==='experiments/scripts/'||path==='experiments/script-studio/'||path==='experiments/ai-connection/'||path==='experiments/fast-sim/'||path==='experiments/lecture-l2/')key.pathname+='index.html';
 const isLab=path.startsWith('simulators/')||path.startsWith('templates/')||path.startsWith('experiments/scripts/')||path.startsWith('experiments/script-studio/')||path.startsWith('experiments/ai-connection/')||path.startsWith('experiments/fast-sim/')||path.startsWith('experiments/circuit-editor/')||path.startsWith('experiments/lecture-l2/')||path.startsWith('experiments/lecture-l1/')||path.startsWith('assets/js/lecture/')||path.startsWith('data/lecture-apps/')||path.startsWith('assets/js/fastsim/')||path.startsWith('assets/js/editor/')||path.startsWith('assets/js/schematic/')||path.startsWith('assets/js/ui/')||path==='assets/css/editor-shell.css'||path.startsWith('assets/vendor/')||path.startsWith('assets/js/core/')||path.startsWith('assets/js/circuits/')||path.startsWith('assets/js/workers/')||path.startsWith('assets/js/c-compiler/')||path.startsWith('assets/js/script/')||path.startsWith('assets/js/presenter/')||path.startsWith('assets/presenter/')||path.startsWith('assets/js/annotations/')||path==='assets/css/annotations.css'||path.startsWith('assets/css/presenter/')||path==='assets/js/size-picker.js'||path==='assets/css/size-picker.css'||path==='assets/js/buck-pid-scale.js';
 if(path.startsWith('assets/vendor/wcc/1/')) {
   event.respondWith((async()=>{
    const cache=await caches.open(C_COMPILER_CACHE);
    const saved=await cache.match(key.href)||(await (await caches.open(VISITED)).match(key.href));
    if(saved)return saved;
    const response=await fetch(request);
    if(response.ok)try{await cache.put(key.href,response.clone());}catch{}
    return response;
   })());
 } else if(urls.includes(key.href)) {
   // Network first so edits to pages, scripts, data and translations show up without clearing caches;
   // the saved copy is used when offline or when the connection does not answer.
   event.respondWith(networkFirst(event,key,SHELL,async()=>(await (await caches.open(SHELL)).match(key.href))||(await (await caches.open(VISITED)).match(key.href))));
 } else if(isLab) {
   // Cache only resources actually requested by an opened simulator, never the full catalog.
   event.respondWith(networkFirst(event,key,VISITED,async()=>(await caches.open(VISITED)).match(key.href)));
 } else event.respondWith(fetch(request).catch(async()=>{const cache=await caches.open(VISITED);return (await cache.match(key.href))||offline();}));
});
function offline(){return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>EEVL · Offline</title><h1>Offline</h1><p lang="en">This resource has not been saved yet. Connect and open it once.</p><p lang="pt-BR">Este recurso ainda não foi armazenado. Conecte-se e abra-o uma vez.</p><p lang="es">Este recurso todavía no se ha guardado. Conéctate y ábrelo una vez.</p><a href="'+new URL('index.html',root).href+'">EEVL · Catalog / Catálogo</a></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8'}});}
