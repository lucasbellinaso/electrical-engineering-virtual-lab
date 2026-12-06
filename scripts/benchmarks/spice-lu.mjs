// Portable adapters only. All numerical algorithms remain in their source modules.
import {msolve} from '../../assets/js/core/matrix.js';
import {linearCase,conditionedCase,sparseCase,mnaCase} from './cases.mjs';
import {linearMetrics} from './metrics.mjs';
import {benchmark,summarize} from './runner.mjs';
import {aggregateReports} from './aggregate.mjs';

export const upstreamCommit='21159f75ea841530c8cdcaf64e5a98a844d79d47';
export const tolerances={absolute:1e-8,relative:1e-7,backwardError:1e-12};
export function fixtureSpecs(full=false){
  const specs=[];
  for(const n of full?[10,50,100,250,500]:[10,50])for(const density of full?[.01,.1,1]:[.1,1])
    specs.push({id:`linear-n${n}-d${density}`,make:()=>linearCase({n,density,seed:42})});
  for(const condition of [1,1e3,1e6])specs.push({id:`conditioned-k${condition}`,make:()=>conditionedCase({n:20,condition,seed:42})});
  for(const n of full?[10,100,500]:[50])specs.push({id:`sparse-n${n}`,make:()=>sparseCase({n,seed:42})});
  for(const sections of full?[4,24,124]:[4])specs.push({id:`mna-s${sections}`,make:()=>mnaCase({sections})});
  return specs;
}
export function asDense(f){
  if(f.A.format!=='csc')return {A:f.A,B:f.B,expected:f.expected,complex:false};
  const A=Array.from({length:f.n},()=>Array(f.n).fill(0));
  for(let j=0;j<f.n;j++)for(let p=f.A.colPtr[j];p<f.A.colPtr[j+1];p++)A[f.A.rowIndex[p]][j]=f.A.values[p];
  return {A,B:f.B.map(v=>[v]),expected:f.expected.map(v=>[v]),complex:false};
}
export function asSparse(f,SparseMatrix){
  const n=f.A.format==='csc'?f.n:f.A.length,A=new SparseMatrix(n);
  if(f.A.format==='csc'){
    for(let j=0;j<n;j++)for(let p=f.A.colPtr[j];p<f.A.colPtr[j+1];p++)A.add(f.A.rowIndex[p],j,f.A.values[p]);
  }else for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(f.A[i][j]!==0)A.add(i,j,f.A[i][j]);
  return {A,b:Float64Array.from(f.B,v=>Array.isArray(v)?v[0]:v)};
}
export function variedFixture(base,index){
  const f=structuredClone(base),scale=1+(index+1)*.001;
  if(f.A.format==='csc'){
    f.A.values=f.A.values.map(v=>v*scale);f.B=f.B.map(v=>v*scale);
  }else{f.A=f.A.map(r=>r.map(v=>v*scale));f.B=f.B.map(r=>r.map(v=>v*scale));}
  return f;
}
export async function loadSpice(){
  const dir=new URL('../../artifacts/spice-lu/dist/',import.meta.url);
  const [a,b,c,d]=await Promise.all(['solver/lu-solver.js','solver/sparse-matrix.js','solver/csc-matrix.js','solver/sparse-solver.js'].map(p=>import(new URL(p,dir).href)));
  return {...a,...b,...c,...d};
}
export async function compareSpice({full=false,warmups=5,samples=30,environment={},memory=null,eevlVersion=null,onReport=()=>{},yieldBetweenTrials=null}={}){
  const api=await loadSpice(),reports=[];
  const clock=()=>performance.now();
  for(const spec of fixtureSpecs(full)){
    const base=spec.make();
    for(const scenario of ['independent','fixed-pattern']){
      // Fixed-pattern analysis occurs exactly once, before trials. Values change
      // on EVERY trial, including the warmup/sample boundary; no cached solve.
      let fixed=null,setup=null;
      if(scenario==='fixed-pattern'){
        let t=clock();const sparse=asSparse(base,api.SparseMatrix),{csc,scatter}=api.toCsc(sparse.A);
        const conversionMs=clock()-t,solver=api.createSparseSolver();t=clock();solver.analyzePattern(csc);
        setup={conversionMs,analysisMs:clock()-t};fixed={csc,scatter,solver};
      }
      const candidates=[{id:'eevl-msolve',version:eevlVersion,
        prepare:f=>asDense(f),run:f=>({X:msolve(f.A,f.B,{absTol:1e-18,relTol:0}),stages:null})}];
      if(scenario==='independent')candidates.push({id:'spice-solveLU',version:upstreamCommit,
        prepare:f=>asSparse(f,api.SparseMatrix),run:({A,b})=>({X:Array.from(api.solveLU(A,b),v=>[v]),stages:null})});
      candidates.push({id:scenario==='independent'?'spice-phases':'spice-fixed-pattern',version:upstreamCommit,
        prepare:f=>{
          const start=clock(),sparse=asSparse(f,api.SparseMatrix);
          if(fixed){api.updateCscValues(fixed.csc,sparse.A,fixed.scatter);return {...fixed,b:sparse.b,conversionMs:clock()-start};}
          const {csc}=api.toCsc(sparse.A);return {csc,b:sparse.b,solver:api.createSparseSolver(),conversionMs:clock()-start};
        },run:s=>{
          const stages={conversionMs:s.conversionMs,analysisMs:null};let t;
          if(!fixed){t=clock();s.solver.analyzePattern(s.csc);stages.analysisMs=clock()-t;}
          t=clock();s.solver.factorize(s.csc);stages.factorizationMs=clock()-t;
          t=clock();const x=s.solver.solve(s.b);stages.solveMs=clock()-t;
          return {X:Array.from(x,v=>[v]),stages};
        }});
      // Browser responsiveness/CDP polling, outside every measured interval.
      if(yieldBetweenTrials)for(const candidate of candidates)candidate.cleanup=yieldBetweenTrials;
      const dense=asDense(base),nnz=dense.A.reduce((s,r)=>s+r.filter(v=>v!==0).length,0);
      const report=await benchmark({id:`${spec.id}/${scenario}`,
        metadata:{fixture:spec.id,caseVersion:base.id,scenario,n:dense.A.length,nnz,actualDensity:nnz/dense.A.length**2,
          parameters:Object.fromEntries(Object.entries(base).filter(([k])=>!['A','B','expected'].includes(k))),
          seed:base.seed??null,tolerances,pivotPolicy:{eevl:'max pivot <= 1e-18 rejected',spice:'max pivot < 1e-18 rejected; preferred pivot threshold 0.1'},
          reference:base.id==='mna-resistive-v1'?'Analytic resistive ladder voltage and source current':'Known manufactured solution; linear/conditioned RHS uses EEVL mmul; sparse RHS uses independent three-point stencil',
          fixedSetup:setup,values:'A and B multiplied by 1+0.001*(globalTrialIndex+1); same X and pattern',
          timing:'prepare includes clone, value scaling and adapters; run includes output conversion; phase timers exclude output conversion; msolve and solveLU expose no internal phase timers'},
        makeInput:({phase,index})=>variedFixture(base,index+(phase==='sample'?warmups:0)),candidates,
        validate:(out,input)=>{
          const m=linearMetrics(asDense(input),out.X);
          const valid=m.absolute<=tolerances.absolute+tolerances.relative*m.scale&&m.backwardError!==null&&m.backwardError<=tolerances.backwardError;
          return {valid,metrics:{...m,stages:out.stages},reason:'Forward or backward error exceeds declared tolerance'};
        }
      },{warmups,samples,environment,memory});
      // Aggregate actual paired totals, never add medians from distinct samples.
      for(const r of report.results){
        const valid=r.trials.filter(t=>t.phase==='sample'&&t.valid);
        r.statistics.totalMs=summarize(valid.map(t=>t.prepareMs+t.runMs));
        r.stageStatistics=Object.fromEntries(['conversionMs','analysisMs','factorizationMs','solveMs'].map(k=>[k,summarize(valid.map(t=>t.metrics.stages?.[k]).filter(v=>v!=null))]));
      }
      reports.push(report);await onReport(report);
    }
  }
  return aggregateReports(reports);
}
