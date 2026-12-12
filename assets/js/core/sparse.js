/** Real square canonical CSC algebra. Algorithms: pinned MIT spice-ts; see API.md. */
import {createSparseSolver} from '../../vendor/spice-ts/solver/dist/solver/sparse-solver.js';
import {ComplexSparseSolver} from '../../vendor/spice-ts/solver/dist/solver/complex-sparse-solver.js';

function vector(value,length,name,integer=false){
  if(!Array.isArray(value)&&!(value instanceof Float64Array)&&!(value instanceof Int32Array))
    throw new TypeError(`${name} must be an array, Float64Array or Int32Array`);
  if(value.length!==length)throw new RangeError(`${name}: incompatible length`);
  for(let i=0;i<length;i++)if(typeof value[i]!=='number'||!Number.isFinite(value[i])||(integer&&!Number.isInteger(value[i])))
    throw new TypeError(`${name}[${i}] must be a finite ${integer?'integer':'number'}`);
  return value;
}
function matrix(input){
  if(!input||input.format!=='csc')throw new TypeError('Expected canonical CSC matrix');
  const n=input.rows;
  if(!Number.isSafeInteger(n)||n<1||n>2147483646||input.cols!==n)throw new RangeError('Expected nonempty square CSC matrix');
  const colPtr=vector(input.colPtr,n+1,'colPtr',true),nnz=colPtr[n];
  if(colPtr[0]!==0||nnz<0||nnz>2147483647)throw new RangeError('Invalid CSC pointers');
  const rowIdx=vector(input.rowIndex,nnz,'rowIndex',true),values=vector(input.values,nnz,'values');
  for(let j=0;j<n;j++){
    if(colPtr[j]<0||colPtr[j]>colPtr[j+1]||colPtr[j+1]>nnz)throw new RangeError('Invalid CSC pointers');
    let previous=-1;
    for(let p=colPtr[j];p<colPtr[j+1];p++){
      if(rowIdx[p]<=previous||rowIdx[p]>=n)throw new RangeError('CSC rows must be in range, sorted and unique in each column');
      previous=rowIdx[p];
    }
  }
  return {size:n,colPtr:Int32Array.from(colPtr),rowIdx:Int32Array.from(rowIdx),values:Float64Array.from(values)};
}

/** Analyze once, factor immediately; own the pattern and values, never user buffers. */
export function createSparseFactorization(A){
  const csc=matrix(A);let solver=createSparseSolver();
  solver.analyzePattern(csc);
  let ready=false;
  function refactor(values){
    // Invalid input does not affect the last factors; a numeric failure does.
    vector(values,csc.values.length,'values');
    ready=false;csc.values.set(values);
    try{solver.factorize(csc);ready=true;}
    catch(error){
      // A failed vendor factorization can retain an earlier input cache.
      // Reset the solver so recovery cannot skip restoring valid factors.
      solver=createSparseSolver();solver.analyzePattern(csc);throw error;
    }
  }
  refactor(csc.values);
  return Object.freeze({
    refactor,
    solve(b){
      if(!ready)throw new Error('No valid numeric factorization; refactor before solving');
      const result=Float64Array.from(vector(b,csc.size,'b'));
      // Vendor solve writes into RHS. Only this private copy is passed to it.
      solver.solve(result);
      for(let i=0;i<result.length;i++)if(!Number.isFinite(result[i]))throw new RangeError('Nonfinite sparse solution');
      return result;
    },
    get statistics(){return Object.freeze({numericFactorizations:solver.numericFactorizations,pivotReuseFactorizations:solver.pivotReuseFactorizations});}
  });
}

/** Solve A*x=b with fresh structural analysis and numeric factorization. */
export function sparseSolve(A,b){
  vector(b,A?.rows,'b');
  return createSparseFactorization(A).solve(b);
}

/**
 * Complex sparse LU of A(omega) = G + j*omega*C for real canonical CSC G and C that share ONE
 * sparsity pattern (same colPtr and rowIndex; explicit zeros are structure). Pattern analysis and
 * ordering run once; refactor(omega) refactors numerically for each new omega (pivot reuse is
 * attempted by the vendor kernel). Pivot threshold behavior follows the vendored MIT kernel.
 * Singular systems throw the vendor SingularMatrixError (code 'SINGULAR_MATRIX'). Inputs are
 * copied; the factorization of an invalid refactor request keeps the last valid factors, a numeric
 * failure invalidates them until the next successful refactor.
 */
export function createComplexSparseFactorization(G,C,omega=1){
  const g=matrix(G),c=matrix(C);
  if(g.size!==c.size||g.colPtr.some((v,i)=>v!==c.colPtr[i])||g.rowIdx.some((v,i)=>v!==c.rowIdx[i]))
    throw new RangeError('G and C must be square with the same size and identical CSC pattern');
  const check=w=>{if(typeof w!=='number'||!Number.isFinite(w))throw new TypeError('omega must be a finite number');return w;};
  const fresh=()=>{const s=new ComplexSparseSolver();s.analyzePattern(g,c);return s;};
  let solver=fresh(),ready=false;
  function refactor(w){
    check(w);ready=false;
    try{solver.factorize(g,c,w);ready=true;}
    catch(error){solver=fresh();throw error;}
  }
  refactor(omega);
  return Object.freeze({
    refactor,
    /** Solve A x = bRe + j*bIm; returns new {re,im} Float64Arrays. */
    solve(bRe,bIm){
      if(!ready)throw new Error('No valid numeric factorization; refactor before solving');
      const re=Float64Array.from(vector(bRe,g.size,'bRe')),im=Float64Array.from(vector(bIm,g.size,'bIm'));
      const [xr,xi]=solver.solve(re,im);
      if(xr.some(v=>!Number.isFinite(v))||xi.some(v=>!Number.isFinite(v)))throw new RangeError('Nonfinite complex sparse solution');
      return {re:xr,im:xi};
    },
    get statistics(){return Object.freeze({numericFactorizations:solver.numericFactorizations,pivotReuseFactorizations:solver.pivotReuseFactorizations});}
  });
}

/** One-shot complex solve of (Re + j*Im) x = bRe + j*bIm; Re and Im share one CSC pattern. */
export function complexSparseSolve(Re,Im,bRe,bIm){
  return createComplexSparseFactorization(Re,Im,1).solve(bRe,bIm);
}
