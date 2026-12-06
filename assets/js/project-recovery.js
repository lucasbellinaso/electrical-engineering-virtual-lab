/** A fresh key per page prevents tabs from overwriting each other's snapshots. */
export function newRecoveryKey(application){return `${application}:session:${crypto.randomUUID()}`;}
export function packRecovery(text){return JSON.stringify({text,updatedAt:Date.now()});}
export function unpackRecovery(value){
 try{const parsed=JSON.parse(value);if(typeof parsed?.text==='string'&&Number.isFinite(parsed.updatedAt))return parsed;}catch{}
 return {text:value,updatedAt:0};
}
export async function listRecoveries(store,application){
 const records=await store.list(`${application}:session:`),legacy=await store.read(application);
 if(legacy!==undefined)records.push({key:application,value:legacy});
 return records.map(({key,value})=>({key,...unpackRecovery(value)})).sort((a,b)=>b.updatedAt-a.updatedAt);
}
