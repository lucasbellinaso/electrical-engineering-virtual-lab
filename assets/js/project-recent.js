/** File handles are stored locally; browsers may revoke permission between sessions. */
export function createRecentStore(indexedDB,name='eevl-recent-files'){
 if(!indexedDB)throw Error('IndexedDB unavailable');let opening;
 function db(){if(!opening)opening=new Promise((resolve,reject)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>r.result.createObjectStore('recent');r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('blocked'));r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};}).catch(e=>{opening=null;throw e;});return opening;}
 async function run(mode,fn){const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction('recent',mode),r=fn(tx.objectStore('recent'));tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error??r.error??Error('transaction aborted'));tx.onerror=()=>{};});}
 return {async list(application){return (await run('readonly',s=>s.get(application)))??[];},async save(application,entries){await run('readwrite',s=>s.put(entries,application));}};
}
export async function addRecentFile(store,application,handle,limit=10){
 const list=await store.list(application),kept=[];
 for(const entry of list){let same=false;try{same=await handle.isSameEntry(entry.handle);}catch{/* An inaccessible old entry remains removable. */}if(!same)kept.push(entry);}
 const entries=[{name:handle.name,handle},...kept].slice(0,limit);await store.save(application,entries);return entries;
}
/** Call from a user action: browsers can require activation for permission prompts. */
export async function readRecentFile(handle){
 let permission=await handle.queryPermission({mode:'read'});
 if(permission!=='granted')permission=await handle.requestPermission({mode:'read'});
 if(permission!=='granted')return null;
 return handle.getFile();
}
