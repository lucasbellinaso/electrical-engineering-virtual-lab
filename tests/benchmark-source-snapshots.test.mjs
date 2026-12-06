import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
test('historical benchmark sources can be recovered exactly while development proceeds',async()=>{
  const root=new URL('../docs/validation/benchmarks/',import.meta.url),index=JSON.parse(await readFile(new URL('source-snapshots.json',root),'utf8'));
  const sha=b=>createHash('sha256').update(b).digest('hex');
  for(const record of index.records){
    const archive=await readFile(new URL(record.path,root));assert.equal(sha(archive),record.sha256);
    const snapshot=JSON.parse(gunzipSync(archive)),manifest=JSON.parse(await readFile(new URL(record.evidence,root),'utf8'));
    const expected=manifest.sources??manifest.adapterSources;assert.equal(snapshot.sources.length,expected.length);
    for(const f of expected){const archived=snapshot.sources.find(s=>s.path===f.path);assert.ok(archived);assert.equal(sha(Buffer.from(archived.base64,'base64')),f.sha256,f.path);}
  }
});
