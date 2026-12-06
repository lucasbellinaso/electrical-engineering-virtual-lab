import {benchmark} from './runner.mjs';
import {aggregateReports,collectionMarkdown} from './aggregate.mjs';
import {loadXyceCases} from './xyce-suite.mjs';
try{
  const reports=[];
  const query=new URLSearchParams(location.search);
  const mode=query.has('gummel-poon')?'gummel-poon':query.has('main-components')?'main-components':query.has('extended')?'extended':'linear';
  const versions=mode==='gummel-poon'?await navigator.userAgentData?.getHighEntropyValues(['fullVersionList']):undefined;
  for(const c of await loadXyceCases(mode)){
    window.benchmarkProgress=c.id;
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(c.eevlNetlist))),v=>v.toString(16).padStart(2,'0')).join('');
    const r=await benchmark({id:'xyce-'+mode+'-browser/'+c.id,metadata:{...c.metadata,eevlNetlistSHA256:hash},makeInput:()=>c,
      candidates:[{id:'eevl-editor-analysis',run:()=>c.runEEVL(),cleanup:()=>new Promise(r=>setTimeout(r,0))}],
      validate:output=>c.validate(output)},
      {warmups:5,samples:30,environment:{...window.benchmarkHost,browserVersions:versions?.fullVersionList,userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency,date:new Date().toISOString(),note:'EEVL analytic validation in browser. Xyce executes externally in the Node harness.'}});
    reports.push(r);
  }
  window.benchmarkReport=aggregateReports(reports);
  document.querySelector('#report').textContent=collectionMarkdown(window.benchmarkReport);
}catch(e){window.benchmarkError=String(e?.stack??e);}
