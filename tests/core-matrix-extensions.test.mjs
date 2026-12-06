import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ones,diag,reshape,svd,svdvals,rank,pinv,mmul,transpose,expm} from '../assets/js/core/matrix.js';

const ref=JSON.parse(await readFile(new URL('./fixtures/core-extensions-python.json',import.meta.url),'utf8'));
function near(a,b,tol=1e-11){assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);}
function matrixNear(A,B,tol=1e-11){assert.equal(A.length,B.length);for(let i=0;i<A.length;i++){assert.equal(A[i].length,B[i].length);for(let j=0;j<A[i].length;j++)near(A[i][j],B[i][j],tol);}}
function reconstruct({U,s,Vh}){const US=U.map(row=>row.map((v,k)=>v*s[k]));return mmul(US,Vh);}

test('matrix constructors match NumPy ones, diag and row-major reshape',()=>{
  assert.deepEqual(ones(2,3),ref.constructors.ones);
  assert.deepEqual(diag([2,-1,4],1),ref.constructors.diag_matrix);
  assert.deepEqual(diag([[1,2,3],[4,5,6],[7,8,9]],-1),ref.constructors.diag_vector);
  assert.deepEqual(reshape([1,2,3,4,5,6],3,2),ref.constructors.reshape);
  assert.deepEqual(reshape([[1,2,3],[4,5,6]],2,3),[[1,2,3],[4,5,6]]);
  assert.deepEqual(reshape([new Float64Array([1,2]),new Float64Array([3,4])],1,4),[[1,2,3,4]]);
  assert.deepEqual(diag([new Float64Array([1,2]),new Float64Array([3,4])]),[1,4]);
  assert.throws(()=>ones(-1,2),RangeError);assert.throws(()=>reshape([1,2],2,2),RangeError);
});

test('reduced real SVD, singular values, rank and pseudoinverse match NumPy/SciPy',()=>{
  for(const {A,s,pinv:P,rank:r} of ref.matrices){
    const d=svd(A);matrixNear(reconstruct(d),A,2e-11);
    assert.equal(d.s.length,Math.min(A.length,A[0].length));
    d.s.forEach((v,i)=>near(v,s[i],2e-11));
    assert.deepEqual(svdvals(A),d.s);assert.equal(rank(A),r);matrixNear(pinv(A),P,2e-10);
    const Aplus=pinv(A);
    matrixNear(mmul(mmul(A,Aplus),A),A,3e-10);
    matrixNear(mmul(mmul(Aplus,A),Aplus),Aplus,3e-10);
  }
});

test('Float64Array inputs and scaled SVD stay stable at large magnitudes',()=>{
  const A=[new Float64Array([3e200,0]),new Float64Array([0,4e200])];
  const d=svd(A);assert.deepEqual(d.s,[4e200,3e200]);
  assert.equal(rank(A),2);matrixNear(pinv(A).map(row=>row.map(x=>x*1e200)),[[1/3,0],[0,1/4]],2e-14);
  matrixNear(reconstruct(d).map(row=>row.map(x=>x/1e200)),[[3,0],[0,4]],2e-14);
  assert.deepEqual(reshape(new Float64Array([1,2,3,4]),2,2),[[1,2],[3,4]]);
  assert.deepEqual(diag(new Float64Array([2,3])),[[2,0],[0,3]]);
  assert.deepEqual(svd([[],[]]),{U:[[],[]],s:[],Vh:[]});
});

test('rank and pinv use a strict absolute singular-value cutoff',()=>{
  const A=[[2,0,0],[0,1e-4,0],[0,0,1e-8]];
  assert.equal(rank(A,1e-4),1); // singular values equal to tol are discarded
  assert.equal(rank(A,1e-5),2);
  matrixNear(pinv(A,1e-4),[[0.5,0,0],[0,0,0],[0,0,0]],1e-12);
  matrixNear(pinv(A,1e-5),[[0.5,0,0],[0,1e4,0],[0,0,0]],1e-12);
  assert.equal(rank([[0,0],[0,0]]),0);
  assert.deepEqual(pinv([[0,0],[0,0]]),[[0,0],[0,0]]);
  assert.equal(rank([]),0);
  assert.deepEqual(pinv([]),[]);
});

test('SVD family rejects malformed, non-finite and invalid cutoff inputs',()=>{
  for(const fn of [svd,svdvals,rank,pinv]){
    assert.throws(()=>fn([[1,2],[3]]),RangeError);
    assert.throws(()=>fn([[1,Infinity]]),RangeError);
  }
  for(const tol of [-1,Infinity,NaN]){
    assert.throws(()=>rank([[1]],tol),RangeError);
    assert.throws(()=>pinv([[1]],tol),RangeError);
  }
});

test('rank and pinv use NumPy rank and SciPy pinv singular-value cutoffs',()=>{
  const A=[[1,0],[0,1e-16]];
  // Default relative cutoff is max(shape) * machine epsilon * largest singular value.
  assert.equal(rank(A),1);
  matrixNear(pinv(A),[[1,0],[0,0]]);
  // An explicit tol is an absolute singular-value cutoff and values equal to it are dropped.
  assert.equal(rank(A,1e-16),1);
  matrixNear(pinv(A,1e-16),[[1,0],[0,0]]);
  assert.equal(rank(A,5e-17),2);
  matrixNear(pinv(A,5e-17),[[1,0],[0,1e16]],2e-15);
  assert.throws(()=>rank(A,-1),RangeError);
  assert.throws(()=>pinv(A,Infinity),RangeError);
});

function orthErr(Q){const G=mmul(transpose(Q),Q);let e=0;G.forEach((r,i)=>r.forEach((x,j)=>{e=Math.max(e,Math.abs(x-(i===j?1:0)));}));return e;}
function lcg(seed){let s=seed;return()=>{s=(s*1664525+1013904223)>>>0;return s/2**32-0.5;};}

test('svd: U and V stay orthonormal for rank-deficient, zero, tall, wide and ill-conditioned matrices',()=>{
  const rnd=lcg(7),R=(m,n)=>Array.from({length:m},()=>Array.from({length:n},rnd));
  const hilb=n=>Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>1/(i+j+1)));
  const cases=[
    [[1,2,3],[2,4,6],[3,6,9]],[[0,0],[0,0],[0,0]],[[0,0,0],[0,0,0]],[[1,1],[1,1+1e-12]],hilb(8),
    mmul(R(4,2),R(2,4)),mmul(R(5,1),R(1,3)),mmul(R(3,2),R(2,6)),R(8,3),R(3,8),[[1,0,0],[0,1e-20,0],[0,0,0]],
  ];
  // random low-rank matrices of several scales (this sweep exposed non-orthogonal U/V before the fix)
  for(let t=0;t<300;t++){
    const m=1+Math.floor(rnd()*9+4.5),n=1+Math.floor(rnd()*9+4.5),r=Math.max(1,Math.floor((rnd()+.5)*Math.min(m,n)));
    const sc=Math.pow(10,Math.floor(rnd()*40));
    cases.push(mmul(R(m,r),R(r,n)).map(row=>row.map(v=>v*sc)));
  }
  for(const A of cases){
    const d=svd(A),mx=Math.max(1e-300,...A.flat().map(Math.abs));
    assert.ok(orthErr(d.U)<=1e-13,`U not orthonormal: ${orthErr(d.U)}`);
    assert.ok(orthErr(transpose(d.Vh))<=1e-13,`V not orthonormal: ${orthErr(transpose(d.Vh))}`);
    const E=reconstruct(d);A.forEach((row,i)=>row.forEach((x,j)=>assert.ok(Math.abs(E[i][j]-x)<=1e-13*mx)));
  }
});

test('svd: singular values of the Octave-checked matrices',()=>{
  const near2=(a,b,t)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
  const s=svd([[1,2,3,4],[2,4,6,8],[1,0,1,0]]).s;
  near2(s[0],12.26941647407638,1e-13);near2(s[1],1.208891800643509,1e-14);near2(s[2],0,1e-14);
  const t=svd([[1,1],[1,1+1e-12]]).s;near2(t[0],2.000000000000500,1e-14);near2(t[1],5.000744480906574e-13,1e-18);
});

test('expm terminates for a 1-norm above 9e307 (previously an infinite loop) and keeps the usual result otherwise',()=>{
  const E=expm([[1.7976931348623157e308,1e-300],[0,-0.5]]);
  assert.equal(E.length,2);
  assert.ok(E.flat().some(x=>Number.isNaN(x)||!Number.isFinite(x)),'overflowing exponential must not be a finite value'); // Octave: NaN matrix
  assert.throws(()=>expm([[Infinity,0],[0,1]]),RangeError);
  assert.throws(()=>expm([[NaN]]),RangeError);
  near(expm([[1]])[0][0],Math.E,1e-14);
});
