import {compareSpice} from './spice-lu.mjs';
import {collectionMarkdown} from './aggregate.mjs';
try{
  const host=window.benchmarkHost??{};
  let previous=performance.now(),clockResolutionMs=null;
  for(let i=0;i<20000;i++){const now=performance.now(),delta=now-previous;if(delta>0)clockResolutionMs=Math.min(clockResolutionMs??Infinity,delta);previous=now;}
  const collection=await compareSpice({full:new URLSearchParams(location.search).has('full'),eevlVersion:host.eevlRevision??null,
    environment:{...host,userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency,date:new Date().toISOString(),clock:'performance.now',crossOriginIsolated,clockResolutionMs},
    memory:()=>performance.memory?{usedJSHeapSize:performance.memory.usedJSHeapSize,totalJSHeapSize:performance.memory.totalJSHeapSize}:null,
    yieldBetweenTrials:()=>new Promise(r=>setTimeout(r,0)),
    onReport:async r=>{window.benchmarkProgress=r.id;document.querySelector('#report').textContent=r.id;await new Promise(r=>setTimeout(r,0));}});
  const response=await fetch('../../artifacts/spice-lu/provenance.json');if(!response.ok)throw Error('Missing build provenance');
  collection.provenance=await response.json();
  document.querySelector('#report').textContent=collectionMarkdown(collection);
  window.benchmarkReport=collection;
}catch(e){window.benchmarkError=String(e?.stack??e);}
