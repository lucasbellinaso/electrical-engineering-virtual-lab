import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureSpecs,asDense,variedFixture,tolerances} from '../scripts/benchmarks/spice-lu.mjs';
import {linearMetrics} from '../scripts/benchmarks/metrics.mjs';
import {msolve} from '../assets/js/core/matrix.js';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
test('pilot adapter preserves native CSC input, orientation and known solution',()=>{
  for(const spec of fixtureSpecs()){
    const base=spec.make(),snapshot=structuredClone(base),first=variedFixture(base,0),second=variedFixture(base,1);
    assert.deepEqual(base,snapshot);
    assert.notDeepEqual(first.A,second.A);assert.deepEqual(first.expected,second.expected);
    if(base.A.format==='csc'){
      assert.deepEqual(first.A.colPtr,base.A.colPtr);assert.deepEqual(first.A.rowIndex,base.A.rowIndex);
    }
    const dense=asDense(first),metrics=linearMetrics(dense,msolve(dense.A,dense.B));
    assert.ok(metrics.absolute<=tolerances.absolute+tolerances.relative*metrics.scale);
    assert.ok(metrics.backwardError<=tolerances.backwardError);
    assert.deepEqual(base,snapshot);
  }
});
test('full suite includes all requested size/density combinations and separate conditions',()=>{
  const specs=fixtureSpecs(true);assert.equal(specs.length,24);
  for(const n of [10,50,100,250,500])for(const density of [.01,.1,1])assert.ok(specs.some(s=>s.id===`linear-n${n}-d${density}`));
  for(const k of [1,1e3,1e6])assert.ok(specs.some(s=>s.id===`conditioned-k${k}`));
});
test('upstream runtime import closure is locked and forbidden engines are absent',()=>{
  const lock=JSON.parse(readFileSync(new URL('../scripts/benchmarks/spice-source-lock.json',import.meta.url),'utf8'));
  assert.equal(lock.commit,'21159f75ea841530c8cdcaf64e5a98a844d79d47');
  const notice=readFileSync(new URL('../scripts/benchmarks/SPICE-LICENSE.txt',import.meta.url));
  assert.equal(createHash('sha256').update(notice).digest('hex'),lock.files.find(f=>f.path==='LICENSE').sha256);
  for(const f of lock.files){assert.match(f.sha256,/^[a-f0-9]{64}$/);assert.equal(f.license,'MIT');assert.doesNotMatch(f.path,/bsim4|wasm|fixture/i);}
  const paths=new Set(lock.files.map(f=>f.path));
  for(const f of lock.files.filter(f=>f.path.includes('/solver/')))for(const declaration of f.imports){
    const target=declaration.match(/from\s+['"]([^'"]+)['"]/)[1];
    const resolved=new URL(target.replace(/\.js$/,'.ts'),'https://source/'+f.path).pathname.slice(1);
    assert.ok(paths.has(resolved),`${f.path}: ${target} missing from lock`);
  }
});
test('Script Studio benchmark rejects an empty filter selection',()=>{
  const result=spawnSync(process.execPath,['scripts/bench-script-studio.mjs','__no_such_case__'],{encoding:'utf8'});
  assert.notEqual(result.status,0);assert.match(result.stderr,/Nenhum caso corresponde/);
});
