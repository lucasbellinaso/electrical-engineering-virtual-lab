import {t} from './i18n.js';
const root=new URL('../../',import.meta.url);
const downloadIcon='M12 3v12m-5-5 5 5 5-5M4 17v3h16v-3',checkIcon='m5 12 4 4L19 6';

/** Add offline preparation beside a supplied control (the language selector by default). */
export function setupOfflineButton({before=document.querySelector('#language'),translate=t}={}){
 let path=decodeURIComponent(location.pathname.slice(root.pathname.length));
 if(path.endsWith('/'))path+='index.html';
 if((!path.startsWith('simulators/')&&path!=='experiments/scripts/index.html'&&path!=='experiments/fast-sim/index.html'&&path!=='experiments/ai-connection/index.html'&&path!=='experiments/lecture-l2/index.html')||!path.endsWith('/index.html'))return;
 if(!before)return;
 const button=document.createElement('button');button.type='button';button.disabled=true;button.className='offline-button';button.setAttribute('aria-live','polite');
 button.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path/></svg><span class="offline-progress" aria-hidden="true" hidden></span>';
 const icon=button.querySelector('path'),progressText=button.querySelector('.offline-progress');
 before.insertAdjacentElement('beforebegin',button);
 let state='offlineDownload',busy=false,registration=null,simulatorId=null,progress=null;
 const describe=text=>{button.title=text;button.setAttribute('aria-label',text);};
 const label=()=>{
  button.dataset.state=state;button.setAttribute('aria-busy',String(state==='offlinePreparing'));
  icon.setAttribute('d',state==='offlineReady'||state==='offlineDesktop'?checkIcon:downloadIcon);
  progressText.hidden=state!=='offlinePreparing'||!progress;
  progressText.textContent=progress?`${progress.done}/${progress.total}`:'';
  describe(progress&&state==='offlinePreparing'?translate('offlineProgress',progress):translate(state));
 };
 // An update can arrive while a status/preparation reply from the old worker is pending.
 const setState=next=>{state=next==='offlineReady'&&registration?.waiting&&navigator.serviceWorker.controller?'offlineNeedsUpdate':next;progress=null;label();};
 document.addEventListener('languagechange',label);label();
 // EEVL Desktop serves the application from a package installed on the disk (desktop/): it is offline by itself, without a worker.
 if(globalThis.eevlDesktop?.installed===true){button.disabled=true;setState('offlineDesktop');desktopChatButton(button);return;}
 if(!('serviceWorker' in navigator)||!('caches' in window)){button.disabled=true;setState('offlineUnsupported');return;}
 const request=(type,onProgress)=>new Promise((resolve,reject)=>{
  const worker=registration?.active||navigator.serviceWorker.controller;if(!worker)return reject(Error('worker unavailable'));
  const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();reject(Error('timeout'));},type==='OFFLINE_STATUS'?10000:180000);
  channel.port1.onmessage=event=>{const msg=event.data;if(msg.type==='progress'){onProgress?.(msg);return;}clearTimeout(timer);channel.port1.close();if(msg.type==='error')reject(Error(msg.message));else resolve(msg);};
  worker.postMessage({type,id:simulatorId},[channel.port2]);
 });
 const start=async()=>{
  try{
   const response=await fetch(new URL('data/offline-manifest.json',root));if(!response.ok)throw Error('manifest');
   const data=await response.json();// Catalogue simulators and standalone integrations (AI Connection, Lecture) share one id space.
   const entries={...data.integrations,...data.simulators};simulatorId=Object.keys(entries).find(id=>entries[id].path===path);
   if(!simulatorId){button.disabled=true;setState('offlineUnsupported');return;}
   registration=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('worker timeout')),15000))]);
   const announceUpdate=()=>{if(registration.waiting&&navigator.serviceWorker.controller)setState('offlineNeedsUpdate');};
   registration.addEventListener('updatefound',()=>{const worker=registration.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='installed')announceUpdate();});});
   // A new version can only be discovered with a connection; offline the check fails silently and the button is unchanged.
   if(navigator.onLine!==false)Promise.resolve(registration.update?.()).catch(()=>{});
   announceUpdate();if(registration.waiting&&navigator.serviceWorker.controller)return;
   const status=await request('OFFLINE_STATUS');if(!busy)setState(status.ready?'offlineReady':registration.waiting&&navigator.serviceWorker.controller?'offlineNeedsUpdate':'offlineDownload');
  }catch(error){console.warn('Offline status:',error);setState(registration?.waiting?'offlineNeedsUpdate':'offlineError');}
 };
 // Ask the browser not to evict saved labs under storage pressure (one origin-wide grant covers every app; best effort, never blocks).
 const keepStorage=()=>{try{Promise.resolve(navigator.storage?.persist?.()).catch(()=>{});}catch{}};
 // Let the waiting worker take over, then the download below fetches the new version.
 const activate=()=>new Promise((resolve,reject)=>{
  const waiting=registration.waiting,timer=setTimeout(()=>{navigator.serviceWorker.removeEventListener('controllerchange',done);reject(Error('activation timeout'));},15000);
  function done(){clearTimeout(timer);navigator.serviceWorker.removeEventListener('controllerchange',done);resolve();}
  navigator.serviceWorker.addEventListener('controllerchange',done);waiting.postMessage({type:'SKIP_WAITING'});
 });
 button.addEventListener('click',async()=>{
  if(busy)return;busy=true;button.disabled=true;setState('offlinePreparing');keepStorage();
  try{
   if(!registration||!simulatorId)await start();
   if(!registration||!simulatorId)throw Error('worker unavailable');
   if(registration.waiting)await activate();
   await request('OFFLINE_PREPARE',message=>{progress={done:message.done,total:message.total};label();});
   setState('offlineReady');
  }catch(error){console.warn('Offline preparation:',error);setState(registration?.waiting?'offlineNeedsUpdate':'offlineError');}
  finally{busy=false;button.disabled=false;}
 });
 start().finally(()=>{if(!busy&&state!=='offlineUnsupported')button.disabled=false;});
}

// EEVL Desktop (D8): the AI chat opens beside the window (desktop/src/chat). Its own words, since each application has
// its own dictionary; the language of the page decides.
const chatLabels={en:'AI chat (Ctrl+Shift+Space)','pt':'Chat de IA (Ctrl+Shift+Espaço)',es:'Chat de IA (Ctrl+Mayús+Espacio)'};
function desktopChatButton(after){
 if(typeof globalThis.eevlDesktop?.chat?.toggle!=='function')return null;
 const chat=document.createElement('button');chat.type='button';chat.className='offline-button desktop-chat-button';
 chat.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg>';
 const name=()=>{const lang=(document.documentElement.lang||'en').toLowerCase();const text=chatLabels[lang.startsWith('pt')?'pt':lang.startsWith('es')?'es':'en'];chat.title=text;chat.setAttribute('aria-label',text);};
 name();document.addEventListener('languagechange',name);
 chat.addEventListener('click',()=>globalThis.eevlDesktop.chat.toggle());
 after.insertAdjacentElement('afterend',chat);
 return chat;
}
