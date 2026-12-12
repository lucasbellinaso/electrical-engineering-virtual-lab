/** Real square canonical CSC algebra. Algorithms: pinned MIT spice-ts; see API.md. */
import {createSparseSolver} from '../../vendor/spice-ts/solver/dist/solver/sparse-solver.js';
import {ComplexSparseSolver} from '../../vendor/spice-ts/solver/dist/solver/complex-sparse-solver.js';
import {SingularMatrixError} from '../../vendor/spice-ts/solver/dist/errors.js';
import {activeKernels} from './wasm-kernels.js';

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

/**
 * Analyze once, factor immediately; own the pattern and values, never user buffers.
 * With the WebAssembly kernels active (core/wasm-kernels.js, docs/WASM-KERNELS.md), refactorization with the previous
 * pivots and the triangular solves run there on a mirror of the vendor factors; any refactorization the pivots no
 * longer allow, and every full factorization, stays in the vendor JavaScript. Factors, solutions, errors and
 * statistics are the same as without the kernels.
 */
/** Smallest order that uses the WebAssembly mirror: below it the copies cost more than the kernel saves. */
export const SPARSE_WASM_MIN=64;
export function createSparseFactorization(A){
  const csc=matrix(A);let solver=createSparseSolver();
  solver.analyzePattern(csc);
  let ready=false;
  const kern=csc.size>=SPARSE_WASM_MIN?activeKernels():null,mirror=kern?kern.sparseLU():null;
  // Mirror state: `mirrored` = WebAssembly holds the factors of the last successful factorization. The counters
  // reproduce the vendor's (numeric factorizations, those that reused the pivots), which never sees WebAssembly work.
  let mirrored=false,last=null,numeric=0,reuse=0;
  const sameAsLast=values=>{
    if(last===null)return false;
    for(let p=0;p<values.length;p++){const v=values[p];if(v!==last[p]||(v===0&&1/v!==1/last[p]))return false;}
    return true;
  };
  function refactor(values){
    // Invalid input does not affect the last factors; a numeric failure does.
    vector(values,csc.values.length,'values');
    ready=false;csc.values.set(values);
    if(mirror===null){
      try{solver.factorize(csc);ready=true;}
      catch(error){
        // A failed vendor factorization can retain an earlier input cache.
        // Reset the solver so recovery cannot skip restoring valid factors.
        solver=createSparseSolver();solver.analyzePattern(csc);throw error;
      }
      return;
    }
    if(mirrored&&sameAsLast(csc.values)){ready=true;return;}   // the vendor keeps bit-identical inputs' factors too
    if(mirrored&&mirror.refactor(csc.values)){numeric++;reuse++;last.set(csc.values);ready=true;return;}
    // Here the vendor's state is that of a run without WebAssembly unless the mirror just failed to reuse the pivots;
    // then the vendor's own reuse attempt fails the same way and a run without WebAssembly factorizes in full.
    const mirrorFailed=mirrored,n0=solver.numericFactorizations,r0=solver.pivotReuseFactorizations;
    mirrored=false;
    try{solver.factorize(csc);}
    catch(error){solver=createSparseSolver();solver.analyzePattern(csc);last=null;numeric=0;reuse=0;throw error;}
    if(mirrorFailed)numeric++;
    else{numeric+=solver.numericFactorizations-n0;reuse+=solver.pivotReuseFactorizations-r0;}
    // Pivot reuse is available only after the vendor recorded its pivots on these structure arrays.
    if(solver.pivotsColPtr===csc.colPtr){mirror.load(solver,csc.colPtr);mirrored=true;}
    if(last===null)last=new Float64Array(csc.values.length);
    last.set(csc.values);ready=true;
  }
  refactor(csc.values);
  return Object.freeze({
    refactor,
    solve(b){
      if(!ready)throw new Error('No valid numeric factorization; refactor before solving');
      const result=Float64Array.from(vector(b,csc.size,'b'));
      if(mirrored){
        const col=mirror.solve(result,result);
        if(col>=0)throw SingularMatrixError.atPivot(col);
      }
      // Vendor solve writes into RHS. Only this private copy is passed to it.
      else solver.solve(result);
      for(let i=0;i<result.length;i++)if(!Number.isFinite(result[i]))throw new RangeError('Nonfinite sparse solution');
      return result;
    },
    get statistics(){
      if(mirror!==null)return Object.freeze({numericFactorizations:numeric,pivotReuseFactorizations:reuse});
      return Object.freeze({numericFactorizations:solver.numericFactorizations,pivotReuseFactorizations:solver.pivotReuseFactorizations});
    }
  });
}

/**
 * Sessão para o laço de Newton em WebAssembly (core/wasm-kernels.js `spiceNewton`, docs/WASM-KERNELS.md): o vendor fatora
 * em JavaScript só quando preciso (primeira vez, ou pivôs que deixaram de valer) e carrega os fatores no espelho; o
 * restante (refatoração com os mesmos pivôs e soluções) roda no módulo. null sem os kernels. `sync(values)` lança como o
 * vendor (SingularMatrixError); depois de uma falha a próxima sincronização recomeça da análise do padrão.
 */
export function createSparseKernelSession(A){
  const kern=activeKernels();
  if(!kern)return null;
  const csc=matrix(A),mirror=kern.sparseLU();
  let solver=null;
  return {
    mirror,size:csc.size,nnz:csc.values.length,colPtr:csc.colPtr,
    sync(values){
      vector(values,csc.values.length,'values');
      csc.values.set(values);
      if(solver===null){solver=createSparseSolver();solver.analyzePattern(csc);}
      try{solver.factorize(csc);}catch(error){solver=null;throw error;}
      mirror.load(solver,csc.colPtr);
    },
    dispose(){mirror.dispose();}
  };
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
