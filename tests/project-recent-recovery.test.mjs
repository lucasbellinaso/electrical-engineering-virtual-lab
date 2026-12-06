import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {newRecoveryKey,packRecovery,unpackRecovery,listRecoveries} from '../assets/js/project-recovery.js';
import {addRecentFile,readRecentFile} from '../assets/js/project-recent.js';

test('two tabs use distinct recovery keys and older snapshots remain discoverable',async()=>{
 const previous=globalThis.crypto;Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});
 try{
  const a=newRecoveryKey('pv'),b=newRecoveryKey('pv');assert.notEqual(a,b);
  const entries=new Map([[a,packRecovery('first')],[b,packRecovery('second')],['pv','legacy']]);
  const store={list:async prefix=>[...entries].filter(([k])=>k.startsWith(prefix)).map(([key,value])=>({key,value})),read:async key=>entries.get(key)};
  const found=await listRecoveries(store,'pv');assert.deepEqual(new Set(found.map(x=>x.text)),new Set(['first','second','legacy']));
  assert.equal(unpackRecovery('legacy').updatedAt,0);entries.delete(a);assert.equal(entries.has(b),true);
 }finally{Object.defineProperty(globalThis,'crypto',{value:previous,configurable:true});}
});
test('recent file opening handles granted, renewed, denied and missing files',async()=>{
 let requestCount=0;const file={name:'x.json'};
 const handle={queryPermission:async()=> 'granted',requestPermission:async()=>{requestCount++;return 'granted';},getFile:async()=>file};
 assert.equal(await readRecentFile(handle),file);assert.equal(requestCount,0);
 handle.queryPermission=async()=> 'prompt';assert.equal(await readRecentFile(handle),file);assert.equal(requestCount,1);
 handle.requestPermission=async()=> 'denied';assert.equal(await readRecentFile(handle),null);
 handle.queryPermission=async()=> 'granted';handle.getFile=async()=>{throw Error('not found');};await assert.rejects(readRecentFile(handle),/not found/);
});
test('recent files deduplicate handles and enforce the limit',async()=>{
 let entries=[];const store={list:async()=>entries,save:async(_app,value)=>{entries=value;}};
 const handle=name=>({name,async isSameEntry(other){return this.name===other.name;}});
 for(const name of ['a','b','c','a'])await addRecentFile(store,'pv',handle(name),2);
 assert.deepEqual(entries.map(e=>e.name),['a','c']);
});
