// Real page, service worker and Cache Storage; an isolated browser profile is supplied by the runner.
import assert from 'node:assert/strict';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function runPreferencesChecks({cdp,base}){
 const results=[];
 const ev=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
 const wait=async(expression,ms=20000)=>{const start=Date.now();while(Date.now()-start<ms){try{if(await ev(expression))return;}catch{}await sleep(100);}throw Error('timeout: '+expression);};
 const test=async(name,fn)=>{try{await fn();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',detail:error.message});}};
 const ready="document.body?.dataset.ready==='1' && !!document.querySelector('#cm-host')?.shadowRoot?.querySelector('.cm-content') && !!document.querySelector('.offline-button')";
 const reload=async()=>{await ev("document.body.dataset.ready='0';true");await cdp('Page.reload');await wait(ready);};
 const choose=async value=>ev(`(()=>{const s=document.getElementById('theme');s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}));return document.documentElement.dataset.theme;})()`);
 const offlineState=state=>wait(`document.querySelector('.offline-button')?.dataset.state===${JSON.stringify(state)} && !document.querySelector('.offline-button').disabled`,120000);
 try{
  await cdp('Network.enable');await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:"window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.effectiveDirective));"});
  await cdp('Page.navigate',{url:base+'/experiments/script-studio/index.html'});
  await wait("navigator.serviceWorker.controller && "+ready);
  // The first activation reloads via the shared PWA handler; verify a stable document afterwards.
  await reload();await offlineState('offlineDownload');
  await test('computador: offline visível entre Apresentador e Configurações, fora do menu, alvo 44 px',async()=>{
   const r=await ev(`(()=>{const p=document.getElementById('presenter-btn'),o=document.querySelector('.offline-button'),s=document.querySelector('.s-prefs');const a=p.getBoundingClientRect(),b=o.getBoundingClientRect(),c=s.getBoundingClientRect();return [p.nextElementSibling===o,o.nextElementSibling===s,!document.getElementById('settings-pop').contains(o),a.right<=b.x,b.right<=c.x,b.width>=44,b.height>=44];})()`);assert.ok(r.every(Boolean),JSON.stringify(r));
  });
  await test('Configurações: tema Claro/Escuro/Automático; foco e Esc preservados',async()=>{
   await ev("document.getElementById('settings-btn').click();true");
   assert.equal(await ev("document.activeElement.id"),'language');
   assert.deepEqual(await ev("[...document.querySelector('#theme').options].map(o=>o.value)"),['light','dark','auto']);
   assert.equal(await ev("document.getElementById('theme').closest('#settings-pop').getAttribute('role')"),'dialog');
   await ev("document.getElementById('theme').focus();true");
   await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
   assert.equal(await ev("document.activeElement.id"),'settings-btn');
  });
  await test('tema compartilhado: troca imediata, reload, automático acompanha sistema e seleção explícita prevalece',async()=>{
   assert.equal(await choose('dark'),'dark');await reload();assert.equal(await ev("document.getElementById('theme').value"),'dark');assert.equal(await ev("document.documentElement.dataset.theme"),'dark');
   assert.equal(await choose('light'),'light');await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});assert.equal(await ev("document.documentElement.dataset.theme"),'light');
   assert.equal(await choose('auto'),'dark');await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});await wait("document.documentElement.dataset.theme==='light'");
  });
  await test('idiomas: tema e rótulo offline traduzidos sem mover o botão para Configurações',async()=>{
   for(const lang of ['en','es','pt-BR']){
    await ev(`(()=>{const l=document.getElementById('language');l.value='${lang}';l.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    const actual=await ev("document.querySelector('.offline-button').getAttribute('aria-label')");
    assert.ok(actual&&!actual.startsWith('offline'),actual);assert.equal(actual,await ev("document.querySelector('.offline-button').title"));
    assert.equal(await ev("document.getElementById('theme').options.length"),3);
   }
  });
  await test('offline: prepara recursos reais, check verde após reload sem rede; execução e ajuda sob demanda',async()=>{
   await ev("document.querySelector('.offline-button').click();true");await offlineState('offlineReady');
   assert.deepEqual(await ev("(()=>{const b=document.querySelector('.offline-button'),s=getComputedStyle(b);return [s.backgroundColor,s.color,b.querySelector('path').getAttribute('d')];})()"),['rgb(27, 127, 72)','rgb(255, 255, 255)','m5 12 4 4L19 6']);
   // Also stop server responses: DevTools offline alone may leave service-worker fetches online.
   await ev("fetch('/__studio-test-network?offline=1',{cache:'no-store'}).then(r=>r.ok)");
   await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});await reload();await offlineState('offlineReady');
   await ev("(()=>{document.getElementById('cmd').value='offline_probe = 6*7; disp(offline_probe)';document.getElementById('cmd-run').click();})()");
   try{await wait("document.getElementById('console').textContent.includes('42')");}catch(error){throw Error(error.message+'; console: '+await ev("document.getElementById('console').textContent")+'; state: '+await ev("document.getElementById('cmd').disabled"));}
   for(const path of ['help.html','help-content/i18n/docs-es.js','./'])assert.equal(await ev(`fetch(${JSON.stringify(path)}).then(r=>r.status)`),200,path);
  });
  await cdp('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await ev("fetch('/__studio-test-network?offline=0',{cache:'no-store'}).then(r=>r.ok)");
  await test('celular: offline continua antes de Configurações e tema dentro do menu; sem erros CSP',async()=>{
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(150);
   assert.equal(await ev("document.querySelector('.offline-button').nextElementSibling.classList.contains('s-prefs')"),true);
   assert.ok(await ev("document.getElementById('theme').closest('#settings-pop')!==null"));
   assert.deepEqual(await ev('window.__csp'),[]);
  });
 }finally{
  await cdp('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await cdp('Emulation.setEmulatedMedia',{features:[]});
 }
 return results;
}
