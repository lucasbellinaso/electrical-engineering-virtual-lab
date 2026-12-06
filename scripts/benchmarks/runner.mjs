// Development-only, portable benchmark harness. No runtime dependencies.
export function summarize(values) {
  if (!values.length) return null;
  if (values.some(v => !Number.isFinite(v) || v < 0)) throw new RangeError('Invalid duration');
  const a = [...values].sort((x,y)=>x-y), n=a.length;
  return {median: n%2 ? a[(n-1)/2] : (a[n/2-1]+a[n/2])/2,
    p95:a[Math.ceil(.95*n)-1], min:a[0], max:a[n-1]};
}
export async function benchmark({id, metadata={}, makeInput, candidates, validate},
  {warmups=3, samples=15, clock=()=>performance.now(), environment={}, memory=null}={}) {
  if (!id || typeof makeInput!=='function' || typeof validate!=='function' ||
      !Array.isArray(candidates) || !candidates.length ||
      candidates.some(c=>!c.id || typeof c.run!=='function') ||
      new Set(candidates.map(c=>c.id)).size!==candidates.length ||
      !Number.isSafeInteger(warmups) || warmups<0 ||
      !Number.isSafeInteger(samples) || samples<1) throw new TypeError('Invalid benchmark contract');
  const results=candidates.map(c=>({id:c.id, version:c.version??null, trials:[]}));
  async function trial(c, result, phase, index) {
    const record={phase,index,prepareMs:null,runMs:null,presentMs:null,valid:false,metrics:null,error:null};
    let stage='prepare';
    const snapshot=()=>{try{return memory?.()??null;}catch{return null;}};
    record.memoryBefore=snapshot();
    try {
      let t=clock();
      const input=await makeInput({phase,index});
      const state=c.prepare ? await c.prepare(input) : input;
      record.prepareMs=clock()-t;
      stage='run'; t=clock();
      let output=c.run(state);
      if (output && typeof output.then==='function') output=await output;
      record.runMs=clock()-t;
      record.memoryAfterRun=snapshot();
      if(c.present) {
        stage='present'; t=clock(); await c.present(output,state);
        record.presentMs=clock()-t;
      }
      stage='validate';
      const check=await validate(output,input,{candidate:c.id,phase,index});
      if(typeof check?.valid!=='boolean') throw new TypeError('Validation must return valid boolean');
      record.metrics=check.metrics??null;
      record.valid=check.valid;
      if(!record.valid) record.error={stage,message:check.reason??'Validation failed'};
    } catch(e) {record.valid=false; record.error={stage,message:String(e?.message??e)};}
    finally {
      if(c.cleanup) try {await c.cleanup();} catch(e) {
        record.valid=false; record.error??={stage:'cleanup',message:String(e?.message??e)};
      }
      record.memoryAfterCleanup=snapshot();
      result.trials.push(record);
    }
  }
  for(const [phase,count] of [['warmup',warmups],['sample',samples]]) {
    for(let i=0;i<count;i++) {
      // Rotate starting candidate, reverse alternate full cycles.
      const n=candidates.length;
      for(let j=0;j<n;j++) {
        const k=(i+(Math.floor(i/n)%2 ? n-1-j:j))%n;
        await trial(candidates[k],results[k],phase,i);
      }
    }
  }
  for(const r of results) {
    const measured=r.trials.filter(t=>t.phase==='sample');
    const valid=measured.filter(t=>t.valid);
    r.failures=measured.length-valid.length;
    r.warmupFailures=r.trials.filter(t=>t.phase==='warmup'&&!t.valid).length;
    r.eligible=r.failures===0 && r.warmupFailures===0;
    r.statistics=Object.fromEntries(['prepareMs','runMs','presentMs'].map(key=>
      [key,summarize(valid.map(t=>t[key]).filter(v=>v!==null))]));
  }
  return {schema:'eevl-benchmark/1',id,metadata,environment,warmups,samples,results};
}
export function markdownReport(report) {
  const esc=s=>String(s).replaceAll('|','\\|').replace(/[\r\n]+/g,' ');
  const fmt=v=>v==null?'—':v.toFixed(4);
  const lines=['# '+esc(report.id),'','| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |',
    '|---|---:|---:|---:|---:|---|'];
  for(const r of report.results) lines.push('| '+esc(r.id)+' | '+(report.samples-r.failures)+' | '+r.failures+' ('+r.warmupFailures+') | '+fmt(r.statistics.runMs?.median)+' | '+fmt(r.statistics.runMs?.p95)+' | '+(r.eligible?'yes':'no')+' |');
  return lines.join('\n')+'\n';
}
