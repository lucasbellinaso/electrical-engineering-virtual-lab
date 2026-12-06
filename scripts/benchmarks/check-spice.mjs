// Deterministic integration gates; requires the prepared, hash-verified upstream.
import assert from 'node:assert/strict';
import {loadSpice,asSparse,asDense,variedFixture,fixtureSpecs,tolerances} from './spice-lu.mjs';
import {linearMetrics} from './metrics.mjs';
import {msolve} from '../../assets/js/core/matrix.js';
const api=await loadSpice();let checks=0;
for(const spec of fixtureSpecs()){
  const base=spec.make(),before=structuredClone(base),original=asSparse(base,api.SparseMatrix);
  const {csc,scatter}=api.toCsc(original.A),solver=api.createSparseSolver();solver.analyzePattern(csc);
  for(let i=0;i<35;i++){
    const f=variedFixture(base,i),{A,b}=asSparse(f,api.SparseMatrix),rhs=b.slice();
    api.updateCscValues(csc,A,scatter);solver.factorize(csc);
    assert.equal(solver.numericFactorizations,i+1,'Every changed-values trial must perform numeric factorization');
    const x=solver.solve(b);assert.equal(x,b,'upstream in-place RHS contract changed');
    assert.notDeepEqual(b,rhs,'RHS should contain the solution, not original forcing');
    const independent=api.solveLU(A,rhs.slice());assert.deepEqual(rhs,asSparse(f,api.SparseMatrix).b);
    for(const output of [x,independent]){
      const m=linearMetrics(asDense(f),Array.from(output,v=>[v]));
      assert.ok(m.absolute<=tolerances.absolute+tolerances.relative*m.scale);
      assert.ok(m.backwardError<=tolerances.backwardError);checks++;
    }
  }
  assert.deepEqual(base,before);
}
const pivot=new api.SparseMatrix(2);pivot.set(0,1,1);pivot.set(1,0,1);
assert.deepEqual(Array.from(api.solveLU(pivot,new Float64Array([2,3]))),[3,2]);checks++;
assert.throws(()=>api.solveLU(new api.SparseMatrix(2),new Float64Array([1,2])));checks++;
assert.throws(()=>api.solveLU(pivot,new Float64Array([1])));checks++;
const boundary=new api.SparseMatrix(1);boundary.set(0,0,1e-18);
assert.deepEqual(Array.from(api.solveLU(boundary,new Float64Array([1e-18]))),[1]);
assert.throws(()=>msolve([[1e-18]],[[1e-18]],{absTol:1e-18,relTol:0}));checks+=2;
console.log(`${checks} deterministic spice-ts adapter/solver checks passed`);
