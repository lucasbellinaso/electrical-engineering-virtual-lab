import test from 'node:test';
import assert from 'node:assert/strict';
import {createVirtualFiles} from '../assets/js/virtual-files.js';
import {encodeStoredZip,decodeStoredZip,fileManifest,verifyExternalFiles} from '../assets/js/file-transport.js';
test('STORE ZIP roundtrip with PNG, arbitrary binary, empty and unicode names',async()=>{
 const s=createVirtualFiles();s.write('fig/pixel.png',Uint8Array.from([137,80,78,71,13,10,26,10]));s.write('dados/medição.csv','1,2\n',{mime:'application/custom'});s.write('empty','');s.write('binary.bin',Uint8Array.from({length:256},(_,i)=>i));
 const zip=encodeStoredZip(s);const result=await verifyExternalFiles(decodeStoredZip(zip),await fileManifest(s));
 for(const {filename} of s.list())assert.deepEqual(result.read(filename),s.read(filename));
 const bad=zip.slice();bad[30+'binary.bin'.length]^=1;assert.throws(()=>decodeStoredZip(bad));
 const manifest=await fileManifest(s);manifest.files[0].sha256='0'.repeat(64);await assert.rejects(verifyExternalFiles(result,manifest));
 assert.equal(decodeStoredZip(encodeStoredZip(createVirtualFiles())).count,0);
});
