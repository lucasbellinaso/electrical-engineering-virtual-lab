// Evaluates the candidate on the *same* current-main trial state, without
// accepting its result. Production trajectory, gates and losses stay unchanged.
import {readFileSync,writeFileSync,rmSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {refineSource} from './optimized.mjs';
const root=new URL('../../../',import.meta.url), token=randomUUID(), temporary=[];
const stepUs=Number(process.argv[3]??1),divisions=Number(process.argv[4]??256),timeTol=Number(process.argv[5]??1e-13);
if(![1,.5,.25].includes(stepUs)||![64,256,4096].includes(divisions)||!(timeTol>0&&Number.isFinite(timeTol)))throw Error('invalid configuration');
const make=(file,source)=>{
  const url=new URL(`assets/js/fastsim/research-${token}-${file}`,root);
  writeFileSync(url,source);temporary.push(url);return url;
};
const source=readFileSync(new URL('assets/js/fastsim/network.js',root),'utf8');
const candidate=refineSource(source);
const from=candidate.indexOf('    function diodeSplit(mm, sample, topology, u, start) {');
const to=candidate.indexOf('    /** Avança',from);
let shadow=source.replace('diodeSplit(mm, sample);','diodeSplit(mm, sample, t, u, start);');
shadow=shadow.replace('    const locate = !!opts.locateDiodes && ndio > 0;','    const locate = !!opts.locateDiodes && ndio > 0; const researchStats={trials:0,roots:0};');
const anchor='    function diodeSplit(mm, sample) {';
const records=[];let time=0;
globalThis.eevlResearchShadow={active:()=>time>.600 && records.length<4,capture:r=>records.push({time,...r})};
shadow=shadow.replace(anchor,candidate.slice(candidate.indexOf('    function scalarZoh('),to).replace('function diodeSplit(','function refinedSplit(')+`
    function diodeSplit(mm, sample, t, u, start) {
      let diagnostic=null;
      if(globalThis.eevlResearchShadow.active()) {
        const saved=dForce.slice();
        const snapshot={start:dt*start/nq,duration:dt*mm/nq,x:Array.from(xs),u:Array.from(u),
          sw:Array.from(swNorm),diodes:Array.from(diodeStates),names:outputs.map(o=>o.name),
          A:t.cont.A,B:t.cont.B,C:Array.from(t.C),D:Array.from(t.D),nu,nx,ny,
          guards:dioOut.map((d,k)=>({...d,on:diodeStates[k],vf:dvf[k],id:dioList[k].id})),
          y0:Array.from(y0),y1:Array.from(y1),sample:!!sample};
        try {snapshot.refinedSeconds=dt*refinedSplit(mm,sample,t,u,start)/nq;
          snapshot.forced=Array.from(dForce);
          const next=diodeStates.slice();for(let k=0;k<ndio;k++)if(dForce[k]>=0)next[k]=dForce[k];
          const effective=next.map((v,k)=>dioList[k].igbt&&swNorm[swIndexOf.get(dioList[k].id)]?0:v);
          const right=buildContinuous(swNorm,effective,segState);snapshot.rightC=right.C;snapshot.rightD=right.D;
          const disc=c2d(t.cont.A,t.cont.B,snapshot.refinedSeconds),state=new Float64Array(nx);
          for(let i=0;i<nx;i++) {let v=disc.Bd[i][nu];for(let j=0;j<nx;j++)v+=disc.Ad[i][j]*xs[j];for(let j=0;j<nu;j++)v+=disc.Bd[i][j]*u[j];state[i]=v;}
          const left=new Float64Array(ny);evalOut(t,state,u,left);snapshot.candidateBefore=Array.from(left);
          snapshot.candidateAfter=right.C.map((row,i)=>row.reduce((v,a,j)=>v+a*state[j],right.D[i].reduce((v,a,j)=>v+a*(j===nu?1:u[j]),0)));
        } catch(e) {snapshot.error=e.message;snapshot.bracket=e.bracket;}
        finally {dForce.set(saved);}
        diagnostic=snapshot;
      }
      const result=originalSplit(mm,sample);
      if(diagnostic){diagnostic.currentSeconds=dt*result/nq;globalThis.eevlResearchShadow.capture(diagnostic);}
      return result;
    }
    function originalSplit(mm, sample) {`);
const dir=mkdtempSync(join(tmpdir(),'eevl-foc-shadow-'));let seq=0;
try {
  const network=make('network.js',process.argv[6]==='accept'?candidate:shadow);
  const model=make('model.js',readFileSync(new URL('assets/js/fastsim/model.js',root),'utf8').replace("from './network.js'",`from './${network.pathname.split('/').at(-1)}'`));
  const runner=make('runner.js',readFileSync(new URL('assets/js/fastsim/runner.js',root),'utf8').replace("from './model.js'",`from './${model.pathname.split('/').at(-1)}'`).replace('const plan = compileModel(flat, resolved, { scriptHost });','const plan = compileModel(flat, resolved, { scriptHost }); globalThis.eevlResearchPlan(plan);'));
  globalThis.eevlResearchPlan=plan=>{
    plan.records=plan.records.filter(r=>r.names.some(n=>['AM1','AM2','AM3','VM1'].includes(n)));
    const original=plan.elec.net.stepper;
    plan.elec.net.stepper=(dt,opts)=>{
      const st=original(dt,{...opts,refineTimeTol:timeTol}),advance=st.stepEvents;
      if(process.argv[6]==='accept'){
        const set=st.setSubStepHook;
        let last;
        st.setSubStepHook=fn=>set((h,a,b,sw,offset)=>{
          fn?.(h,a,b,sw,offset);
          if(time>.600){
            const gates=sw.join(''),diodes=st.diodeStates.join('');
            const values=y=>['AM1.i','AM2.i','AM3.i','VM1.v'].map(n=>y[plan.elec.net.outputIndex(n)]);
            if(last && gates===last.gates && diodes!==last.diodes)
              records.push({time:time+offset,...last,next:diodes,after:values(a)});
            last={gates,diodes,before:values(b)};
          }
        },{allOutputs:true});
        st.setSubStepHook(null);
      }
      st.stepEvents=(...args)=>{const r=advance(...args);time+=args[6]??dt;return r;};return st;
    };
  };
  const {runModel}=await import(runner.href);
  const m=JSON.parse(readFileSync(new URL('experiments/fast-sim/examples/inverter-motor.json',root),'utf8'));
  m.scripts.post='';
  for(const c of m.diagram.components)if(/^Q[1-6]$/.test(c.id))c.params.Roff='1e9';
  Object.assign(m.simulation,{tStop:.602,dt:stepUs*1e-6,decimation:1000/stepUs,mechDecimation:10/stepUs,thermalDecimation:1000/stepUs,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/divisions});
  const result=await runModel(m,{}, {loader:s=>{const p=join(dir,`${seq++}.mjs`);writeFileSync(p,s);return import(pathToFileURL(p).href);}});
  writeFileSync(process.argv[2]??'/tmp/foc-shadow.json',JSON.stringify({node:process.version,stepUs,divisions,timeTol,mode:process.argv[6]??'shadow',stats:result.stats,records},null,2));
  console.log({records:records.length,failures:records.filter(r=>r.error).length});
} finally {
  for(const f of temporary)rmSync(f,{force:true});rmSync(dir,{recursive:true,force:true});
  delete globalThis.eevlResearchShadow;delete globalThis.eevlResearchPlan;
}
