import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../service-worker.js',import.meta.url),'utf8');
function harness(){
 const handlers={},stores=new Map(),requests=[];let online=true,hang=false,claimed=false,skipped=false;const timers=[];
 const root='https://example.test/electrical-engineering-virtual-lab/';
 const normalize=k=>typeof k==='string'?k:k.url;
 const caches={async open(name){if(!stores.has(name))stores.set(name,new Map());const map=stores.get(name);return {async addAll(urls){for(const url of urls)map.set(url,new Response('shell:'+url));},async put(k,v){map.set(normalize(k),v);},async match(k){return map.get(normalize(k))?.clone();},async keys(){return [...map.keys()].map(url=>new Request(url));}};},async keys(){return [...stores.keys()];},async delete(key){return stores.delete(key);}};
 const self={location:{href:root+'service-worker.js'},clients:{async claim(){claimed=true;}},skipWaiting(){skipped=true;},addEventListener(name,fn){handlers[name]=fn;}};
 vm.runInNewContext(source,{self,caches,URL,Response,setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},fetch:async(request,options)=>{requests.push({url:normalize(request),cache:options?.cache});if(hang)return new Promise(()=>{});if(!online)throw Error('offline');return new Response('network:'+normalize(request));}});
 return {root,stores,caches,requests,offline(){online=false;},hang(on=true){hang=on;},timers,flush(){while(timers.length)timers.shift().fn();},get claimed(){return claimed;},get skipped(){return skipped;},async lifecycle(name){let pending;handlers[name]({waitUntil(p){pending=p;}});await pending;},message(data){handlers.message({data});},async request(path,mode='navigate'){let response;handlers.fetch({request:{method:'GET',url:new URL(path,root).href,mode},waitUntil(){},respondWith(p){response=p;}});return await response;}};
}
test('PWA shell supports subdirectories, installs no simulator and claims clients',async()=>{
 const h=harness();await h.lifecycle('install');assert.ok([...h.stores.values()].every(map=>[...map.keys()].every(url=>url.startsWith(h.root)&&!url.includes('/simulators/')&&!url.includes('/vendor/'))));
 await h.lifecycle('activate');assert.equal(h.claimed,true);h.message({type:'SKIP_WAITING'});assert.equal(h.skipped,true);
});
test('Only visited laboratory resources are cached; query URLs work offline',async()=>{
 const h=harness();await h.lifecycle('install');await h.lifecycle('activate');
 await h.request('simulators/control-systems/siso/index.html');await h.request('assets/vendor/plotly-2.35.2.min.js','cors');
 await h.request('assets/js/buck-pid-scale.js','cors');
 for(const path of ['assets/js/circuits/linear-netlist.js','assets/js/circuits/linear-worker.js','assets/js/workers/task-manager.js','assets/js/core/complex.js','assets/js/core/cmatrix.js','assets/js/core/numeric.js','simulators/power-systems/transmission-line/index.html','simulators/power-systems/transmission-line/locales.json'])await h.request(path,'cors');
 h.offline();assert.equal((await h.request('simulators/control-systems/siso/index.html?voltage=10')).status,200);assert.equal((await h.request('assets/vendor/plotly-2.35.2.min.js','cors')).status,200);
 assert.equal((await h.request('simulators/never-visited/index.html')).status,503);assert.equal((await h.request('index.html')).status,200);
 assert.equal((await h.request('assets/js/buck-pid-scale.js','cors')).status,200);
 for(const path of ['assets/js/circuits/linear-netlist.js','assets/js/circuits/linear-worker.js','assets/js/workers/task-manager.js','assets/js/core/complex.js','assets/js/core/cmatrix.js','assets/js/core/numeric.js','simulators/power-systems/transmission-line/index.html','simulators/power-systems/transmission-line/locales.json'])assert.equal((await h.request(path,'cors')).status,200);
 assert.equal(await h.request('../unrelated/index.html'),undefined);
});
test('Updates preserve visited laboratories, remove only EEVL caches',async()=>{
 const h=harness();const old=await h.caches.open('eevl-v0-visited');await old.put(h.root+'simulators/old.html',new Response('saved lab'));await h.caches.open('eevl-v0-shell');await h.caches.open('unrelated-project');
 await h.lifecycle('install');await h.lifecycle('activate');h.offline();assert.equal(await (await h.request('simulators/old.html')).text(),'saved lab');assert.ok(!h.stores.has('eevl-v0-shell'));assert.ok(h.stores.has('unrelated-project'));
});

test('EEVL Scripts directory and index URLs share a cache entry; versioned modules work offline without precaching the EEVL Scripts',async()=>{
 const h=harness();await h.lifecycle('install');await h.lifecycle('activate');
 assert.ok([...h.stores.values()].every(map=>[...map.keys()].every(url=>!url.includes('/experiments/scripts/'))));
 assert.ok([...h.stores.values()].every(map=>[...map.keys()].every(url=>!url.includes('/assets/js/presenter/'))));
 for(const path of ['experiments/scripts/index.html','experiments/scripts/app.js?v=1.1.63','experiments/scripts/locales.json?v=1.1.63','assets/js/script/exec/runtime-worker.js','assets/js/presenter/manager.js?v=1.1.83','assets/js/presenter/channel.js','assets/js/presenter/screens.js','assets/js/annotations/view.js?v=1.1.87','assets/js/annotations/session.js','assets/css/annotations.css'])await h.request(path);
 h.offline();
 for(const path of ['experiments/scripts/','experiments/scripts/index.html','experiments/scripts/app.js?v=other','experiments/scripts/locales.json?v=other','assets/js/script/exec/runtime-worker.js','assets/js/presenter/manager.js?v=other','assets/js/presenter/channel.js','assets/js/presenter/screens.js','assets/js/annotations/view.js?v=1.1.87','assets/js/annotations/session.js','assets/css/annotations.css'])assert.equal((await h.request(path)).status,200,path);
});

test('Shell files are served network-first and fall back to the saved copy offline',async()=>{
 const h=harness();await h.lifecycle('install');await h.lifecycle('activate');
 assert.equal(await (await h.request('data/simulators.json','cors')).text(),'network:'+h.root+'data/simulators.json');
 assert.equal(await (await h.request('index.html')).text(),'network:'+h.root+'index.html');
 h.offline();
 assert.equal(await (await h.request('data/simulators.json','cors')).text(),'network:'+h.root+'data/simulators.json');
 assert.equal((await h.request('index.html')).status,200);
});

test('Updated laboratory requests revalidate HTTP cache while versioned URLs remain available offline',async()=>{
 const h=harness();await h.lifecycle('install');await h.lifecycle('activate');
 const lab='simulators/control-systems/buck-pid/app.html?scale=accumulated-2';
 await h.request(lab);assert.equal(h.requests.at(-1).cache,'no-cache');
 await h.request('assets/js/buck-pid-scale.js','cors');assert.equal(h.requests.at(-1).cache,'no-cache');
 h.offline();assert.equal((await h.request(lab)).status,200);assert.equal((await h.request('simulators/control-systems/buck-pid/app.html')).status,200);
});

test('All official translations and shared modules are available offline in a subdirectory',async()=>{
 const h=harness();await h.lifecycle('install');await h.lifecycle('activate');h.offline();
 for(const path of ['locales/en.json','locales/pt-BR.json','locales/es.json','assets/js/i18n.js','assets/js/common.js','assets/js/legacy-i18n.js','assets/js/legacy-runtime.js','assets/js/legacy-locales/siso.js','assets/js/legacy-locales/power.js','assets/js/legacy-locales/opamp-pid.js','assets/js/legacy-locales/fet-lab.js','assets/js/legacy-locales/bjt-amp.js','assets/js/legacy-locales/bjt-lab.js','assets/js/legacy-locales/fet-amp.js']){
  const response=await h.request(path,'cors');assert.equal(response.status,200);assert.match(await response.text(),/shell:/);
 }
 const missing=await h.request('simulators/not-visited/index.html');const html=await missing.text();assert.equal(missing.status,503);assert.match(html,/lang="es"/);assert.match(html,/todavía no se ha guardado/);
});

test('A connection that never answers falls back to the saved copy instead of loading forever',async()=>{
 const h=harness();await h.lifecycle('install');await h.lifecycle('activate');
 const lab='simulators/control-systems/siso/index.html';
 await h.request(lab);await h.request('experiments/scripts/app.js');
 h.hang();
 const pending=h.request(lab);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.timers.at(-1).ms,2500,'bounded wait before using the saved copy');h.flush();
 assert.equal(await (await pending).text(),'network:'+h.root+lab);
 // Connection already known to be down: later requests use the saved copy without waiting 2.5 s again.
 h.hang(false);h.offline();await h.request('index.html');h.hang();
 const quick=h.request('experiments/scripts/app.js');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.timers.at(-1).ms,0);h.flush();assert.equal((await quick).status,200);
 // Never saved: keep waiting for the network, no premature 503.
 const unsaved=h.request('simulators/never-visited/index.html');await new Promise(resolve=>setImmediate(resolve));h.flush();
 const settled=await Promise.race([unsaved.then(()=>'done'),new Promise(resolve=>setImmediate(()=>resolve('waiting')))]);assert.equal(settled,'waiting');
});

test('compiler assets are downloaded once and survive ordinary upgrades',async()=>{
 const h=harness();await h.lifecycle('install');await h.lifecycle('activate');
 const path='assets/vendor/wcc/1/cc.wasm';
 await h.request(path,'cors');assert.equal(h.requests.filter(r=>r.url.endsWith(path)).length,1);
 await h.request(path,'cors');assert.equal(h.requests.filter(r=>r.url.endsWith(path)).length,1);
 await h.lifecycle('activate');h.offline();assert.equal((await h.request(path,'cors')).status,200);
 assert.equal(h.requests.filter(r=>r.url.endsWith(path)).length,1);
});
