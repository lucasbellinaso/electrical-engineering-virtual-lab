import {benchmark,markdownReport} from './runner.mjs';
import {layoutElectrical} from '../../assets/js/schematic/layout.js';
import {renderElectricalSvg} from '../../assets/js/schematic/render.js';
import {routeQuality} from './metrics.mjs';
const preview=document.querySelector('#preview');
const c=(id,type,a,b,value)=>({id,type,displayValue:value,ports:[{id:'p',net:a},{id:'n',net:b}]});
try {
  const report=await benchmark({id:'schematic-browser-smoke',
    metadata:{purpose:'Harness smoke only; not a routing quality comparison'},
    makeInput:()=>[c('V1','V','in','0','5'),c('R1','R','in','out','1k'),c('C1','C','out','0','1u')],
    candidates:['auto','astar'].map(routing=>({id:routing,
      run:cs=>renderElectricalSvg(layoutElectrical(cs,{routing})),
      async present(svg){preview.innerHTML=svg;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));},
    })),
    validate:()=>{const svg=preview.querySelector('svg');const box=svg?.getBBox();
      const labels=[...preview.querySelectorAll('text[data-label-kind]')].map(t=>{const b=t.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};});
      return {valid:!!(box?.width>0&&box?.height>0&&svg.querySelector('path')&&labels.length>0&&labels.every(b=>b.width>0&&b.height>0)),metrics:{width:box?.width??null,height:box?.height??null,labelCount:labels.length,...routeQuality({wires:[]},{labels})}};}
  },{warmups:1,samples:3,memory:()=>performance.memory ? {usedJSHeapSize:performance.memory.usedJSHeapSize,totalJSHeapSize:performance.memory.totalJSHeapSize}:null,environment:{userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency,devicePixelRatio,viewport:[innerWidth,innerHeight]}});
  document.querySelector('#report').textContent=markdownReport(report);
  window.benchmarkReport=report;
} catch(e){window.benchmarkError=String(e?.stack??e);}
