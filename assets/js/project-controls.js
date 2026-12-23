import {reloadConfirmed} from './ui/reload-guard.js?v=1.1.183';
import {encodeProject,decodeProject,saveProject,createProjectSaveGuard} from './project-files.js';
import {createSessionStore} from './project-sessions.js?v=1.1.136';
import {newRecoveryKey,packRecovery,listRecoveries} from './project-recovery.js';
import {createRecentStore,addRecentFile,readRecentFile} from './project-recent.js';

/** Reusable controls. The application owns validation, state capture and restoration. */
export function createProjectControls({container,application,filename,read,restore,validate,snapshot,reset,translate}){
 const root=document.createElement('section');root.className='project-controls';
 root.innerHTML='<div class="actions"><button type="button" class="button" data-project="new" data-m="projectNew"></button><button type="button" class="button" data-project="open" data-m="projectOpen"></button><button type="button" class="button" data-project="save" data-m="projectSave"></button><button type="button" class="button" data-project="saveAs" data-m="projectSaveAs"></button></div><div data-project="recentBlock" hidden><label><span data-m="projectRecent"></span><select data-project="recent"></select></label><div class="actions"><button type="button" class="button" data-project="openRecent" data-m="projectOpenRecent"></button><button type="button" class="button" data-project="removeRecent" data-m="projectRemoveRecent"></button></div></div><input type="file" accept=".json,application/json" hidden><p role="status" data-project="status"></p><div data-project="recovery" hidden><p data-m="projectRecovery"></p><label><span data-m="projectRecoverySelect"></span><select data-project="recoverySelect"></select></label><div class="actions"><button type="button" class="button" data-project="restore" data-m="projectRestore"></button><button type="button" class="button" data-project="dismiss" data-m="projectDismiss"></button></div></div><p role="status" data-project="storage"></p>';
 container.append(root);
 const el=id=>root.querySelector(`[data-project="${id}"]`),input=root.querySelector('input');
 let saved=snapshot(),handle=null,store=null,pending=true,recoveries=[],failed=false,timer=null,queue=Promise.resolve(),recentStore=null,recents=[];
 const saveGuard=createProjectSaveGuard();
 const ownKey=newRecoveryKey(application);
 const dirty=()=>snapshot()!==saved;
 const show=key=>{el('status').dataset.key=key;el('status').textContent=key?translate(key):'';};
 const enqueue=action=>{queue=queue.then(action).catch(()=>{failed=true;el('storage').textContent=translate('projectStorageError');});return queue;};
 const schedule=()=>{clearTimeout(timer);if(pending||!store||failed)return;timer=setTimeout(()=>{
  if(!dirty()){enqueue(()=>store.remove(ownKey));return;}
  try{const data=read();if(!validate(data))return;const text=encodeProject(application,data);enqueue(()=>store.write(ownKey,packRecovery(text)));}catch{/* Preserve the last valid copy while input is incomplete. */}
 },400);};
 const changed=()=>{show(dirty()?'projectUnsaved':'');schedule();};
 const confirmDiscard=()=>!dirty()||window.confirm(translate('projectDiscard'));
 const showRecent=()=>{el('recent').replaceChildren();recents.forEach((entry,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=entry.name;el('recent').append(option);});el('recentBlock').hidden=!recents.length;};
 const remember=async h=>{if(!recentStore||!h)return;try{recents=await addRecentFile(recentStore,application,h);showRecent();}catch{el('storage').textContent=translate('projectRecentStorageError');}};
 const apply=(data,fileHandle=null)=>{saveGuard.invalidate();restore(data);handle=fileHandle;saved=snapshot();show('projectOpened');schedule();};
 const load=async(file,fileHandle=null)=>{if(!file)return;try{if(file.size>2_000_000)throw Error('size');const data=decodeProject(await file.text(),application,validate);apply(data,fileHandle);await remember(fileHandle);}catch{show('projectError');}};
 el('new').addEventListener('click',()=>{if(!confirmDiscard())return;saveGuard.invalidate();reset();handle=null;saved=snapshot();show('');schedule();});
 el('open').addEventListener('click',async()=>{if(!confirmDiscard())return;
  if(typeof window.showOpenFilePicker==='function')try{const [h]=await window.showOpenFilePicker({types:[{description:'JSON',accept:{'application/json':['.json']}}],multiple:false});await load(await h.getFile(),h);}catch(e){if(e.name!=='AbortError')show('projectError');}
  else{input.value='';input.click();}
 });
 input.addEventListener('change',()=>load(input.files?.[0]));
 async function save(as){let token;try{const data=read();if(!validate(data))throw Error('invalid');const before=snapshot(),text=encodeProject(application,data);token=saveGuard.begin();const written=await saveProject(text,filename,as?null:handle);if(!saveGuard.isCurrent(token))return;handle=written;saved=before;show(dirty()?'projectUnsaved':handle?'projectSaved':'projectDownloaded');schedule();await remember(handle);}catch(e){if((token===undefined||saveGuard.isCurrent(token))&&e.name!=='AbortError')show('projectError');}}
 el('save').addEventListener('click',()=>save(false));el('saveAs').addEventListener('click',()=>save(true));
 el('openRecent').addEventListener('click',async()=>{if(!confirmDiscard())return;const item=recents[Number(el('recent').value)];if(!item)return;try{
  const file=await readRecentFile(item.handle);if(!file){show('projectRecentPermission');return;}await load(file,item.handle);
 }catch{show('projectRecentUnavailable');}});
 el('removeRecent').addEventListener('click',async()=>{const index=Number(el('recent').value);if(!recents[index])return;const updated=recents.filter((_,i)=>i!==index);try{await recentStore.save(application,updated);recents=updated;showRecent();}catch{show('projectRecentStorageError');}});
 const showRecoveries=()=>{el('recoverySelect').replaceChildren();recoveries.forEach((item,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=item.updatedAt?new Intl.DateTimeFormat(undefined,{dateStyle:'short',timeStyle:'medium'}).format(item.updatedAt)+' · '+item.key.slice(-6):translate('projectRecoveryOlder');el('recoverySelect').append(option);});el('recovery').hidden=!recoveries.length;};
 el('restore').addEventListener('click',()=>{if(!confirmDiscard())return;const selected=recoveries[Number(el('recoverySelect').value)];let data;try{data=decodeProject(selected.text,application,validate);}catch{show('projectRecoveryInvalid');return;}saveGuard.invalidate();restore(data);handle=null;saved=null;el('recovery').hidden=true;pending=false;show('projectRecovered');enqueue(()=>store.write(ownKey,packRecovery(encodeProject(application,data))));});
 el('dismiss').addEventListener('click',()=>{const selected=recoveries[Number(el('recoverySelect').value)];enqueue(()=>store.remove(selected.key)).then(()=>{recoveries=recoveries.filter(x=>x.key!==selected.key);showRecoveries();});});
 window.addEventListener('beforeunload',event=>{if(!reloadConfirmed()&&dirty()){event.preventDefault();event.returnValue='';}});
 async function initialize(){try{
  store=createSessionStore(window.indexedDB,'eevl-project-sessions:'+new URL('../../',import.meta.url).pathname);
  recoveries=await listRecoveries(store,application);showRecoveries();
  pending=false;schedule();
 }catch{pending=false;failed=true;el('storage').textContent=translate('projectStorageError');}}
 async function initializeRecent(){if(typeof window.showOpenFilePicker!=='function')return;try{recentStore=createRecentStore(window.indexedDB,'eevl-recent-files:'+new URL('../../',import.meta.url).pathname);recents=await recentStore.list(application);showRecent();}catch{recentStore=null;el('storage').textContent=translate('projectRecentStorageError');}}
 const retranslate=()=>{const key=el('status').dataset.key;if(key)show(key);if(failed)el('storage').textContent=translate('projectStorageError');};
 initialize();initializeRecent();return {changed,retranslate,root};
}
