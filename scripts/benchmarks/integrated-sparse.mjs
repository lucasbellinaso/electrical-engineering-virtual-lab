// First consumer of the public CSC API; same cases/metrics/runner as the pilot.
import {sparseSolve,createSparseFactorization} from '../../assets/js/core/sparse.js';
import {msolve} from '../../assets/js/core/matrix.js';
import {SparseMatrix} from '../../assets/vendor/spice-ts/solver/dist/solver/sparse-matrix.js';
import {toCsc} from '../../assets/vendor/spice-ts/solver/dist/solver/csc-matrix.js';
import {sparseCase,mnaCase,conditionedCase} from './cases.mjs';
import {asSparse,asDense,variedFixture,tolerances} from './spice-lu.mjs';
import {linearMetrics} from './metrics.mjs';
import {benchmark,summarize} from './runner.mjs';
import {aggregateReports} from './aggregate.mjs';
export async function compareIntegratedSparse({environment={},memory=null,yieldBetweenTrials=null}={}){
  const reports=[];
  for(const [id,raw] of [['sparse-100',sparseCase({n:100,seed:42})],['sparse-500',sparseCase({n:500,seed:42})],
    ['mna-24',mnaCase({sections:24})],['condition-1e6',conditionedCase({n:20,condition:1e6,seed:42})]]){
    let base=raw;
    if(raw.A.format!=='csc'){
      const {csc}=toCsc(asSparse(raw,SparseMatrix).A);
      base={...raw,n:csc.size,A:{format:'csc',rows:csc.size,cols:csc.size,colPtr:csc.colPtr,rowIndex:csc.rowIdx,values:csc.values},B:raw.B.map(r=>r[0]),expected:raw.expected.map(r=>r[0])};
    }
    for(const scenario of ['independent','fixed-pattern']){
      const start=performance.now(),factor=scenario==='fixed-pattern'?createSparseFactorization(base.A):null;
      const setupMs=factor?performance.now()-start:null;
      const candidates=[{id:'eevl-msolve',prepare:asDense,run:f=>msolve(f.A,f.B,{absTol:1e-18,relTol:0})},
        {id:'eevl-sparse-public',run:f=>{
          let x;if(factor){factor.refactor(f.A.values);x=factor.solve(f.B);}else x=sparseSolve(f.A,f.B);
          return Array.from(x,v=>[v]);
        }}];
      if(yieldBetweenTrials)for(const c of candidates)c.cleanup=yieldBetweenTrials;
      const report=await benchmark({id:`integrated-${id}/${scenario}`,
        metadata:{scenario,setupMs,n:base.n,seed:base.seed??null,tolerances,reference:raw.id,
          input:'Same native canonical CSC fixture for both candidates; dense conversion in EEVL prepare. Clone/value scaling included in prepare; sparse copy/validation included in run. Fixed setup includes initial factorization, once only.'},
        makeInput:({phase,index})=>variedFixture(base,index+(phase==='sample'?5:0)),candidates,
        validate:(x,f)=>{const m=linearMetrics(asDense(f),x);return {valid:m.absolute<=tolerances.absolute+tolerances.relative*m.scale&&m.backwardError<=tolerances.backwardError,metrics:m};}
      },{warmups:5,samples:30,environment,memory});
      for(const c of report.results)c.statistics.totalMs=summarize(c.trials.filter(t=>t.phase==='sample'&&t.valid).map(t=>t.prepareMs+t.runMs));
      reports.push(report);
    }
  }
  return aggregateReports(reports);
}
