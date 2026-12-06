import test from 'node:test';
import assert from 'node:assert/strict';
import {linearCase,nonlinearCase,decayCase,diagramCase} from '../scripts/benchmarks/cases.mjs';
import {linearMetrics,diagramMetrics,matrixError} from '../scripts/benchmarks/metrics.mjs';
import {msolve} from '../assets/js/core/matrix.js';
import {csolve} from '../assets/js/core/cmatrix.js';
test('seeded real and complex systems with multiple RHS',()=>{
  for(const complex of [false,true]){
    const options={n:8,rhs:3,seed:42,density:.4,scaleRatio:100,complex};
    const f=linearCase(options);assert.deepEqual(f,linearCase(options));
    const x=(complex?csolve:msolve)(f.A,f.B);
    const m=linearMetrics(f,x);assert.ok(m.absolute<1e-10);assert.ok(m.backwardError<1e-12);
  }
});
test('analytic cases and zero-reference error',()=>{
  const f=nonlinearCase();assert.ok(f.residual(f.expected).every(x=>Math.abs(x)<1e-14));
  const d=decayCase();assert.deepEqual(d.exact(0),d.y0);
  assert.equal(matrixError([[1]],[[0]]).relative,null);
  assert.throws(()=>linearCase({n:0}));
});
test('diagram generator and independent connectivity metrics',()=>{
  assert.deepEqual(diagramCase({kind:'mesh'}),diagramCase({kind:'mesh'}));
  const input=[{id:'a',ports:[{id:'p',net:'n'}]},{id:'b',ports:[{id:'p',net:'n'}]}];
  const components=[{id:'a',x:0,y:0,width:1,height:1,pins:[{id:'p',net:'n',x:1,y:0}]},{id:'b',x:3,y:0,width:1,height:1,pins:[{id:'p',net:'n',x:3,y:0}]}];
  const layout={components,wires:[{net:'n',segments:[{x1:1,y1:0,x2:3,y2:0}]}]};
  assert.equal(diagramMetrics(input,layout).topologyValid,true);
  assert.equal(diagramMetrics(input,layout).length,2);
  assert.equal(diagramMetrics(input,{components,wires:[]}).disconnectedNets,1);
});

import {conditionedCase,sparseCase} from '../scripts/benchmarks/cases.mjs';
import {cond} from '../assets/js/core/matrix.js';
test('prescribed condition and native sparse storage',()=>{
  const f=conditionedCase({n:5,condition:100,seed:7});
  assert.ok(Math.abs(cond(f.A)/100-1)<1e-6);
  const s=sparseCase({n:1000});
  assert.equal(s.A.values.length,2998);
  assert.equal(s.A.colPtr.at(-1),2998);
  for(let i=0;i<s.n;i++)assert.ok(Math.abs(s.B[i]-(4*s.expected[i]-(s.expected[i-1]??0)-(s.expected[i+1]??0)))<1e-12);
});

import {mnaCase,multiportCase} from '../scripts/benchmarks/cases.mjs';
import {routeQuality} from '../scripts/benchmarks/metrics.mjs';
import {aggregateReports,collectionMarkdown} from '../scripts/benchmarks/aggregate.mjs';
test('analytic MNA and generic multiport fixtures',()=>{
  const f=mnaCase();assert.ok(linearMetrics(f,msolve(f.A,f.B)).absolute<1e-10);
  assert.equal(multiportCase().components[0].ports.length,3);
});
test('route quality and report collection',()=>{
  const layout={wires:[{net:'n',segments:[{x1:0,y1:0,x2:4,y2:0},{x1:4,y1:0,x2:4,y2:4}]}]};
  assert.deepEqual(routeQuality(layout,{obstacles:[{x:1,y:-1,width:2,height:2}],labels:[{x:0,y:0,width:2,height:2},{x:1,y:1,width:2,height:2}]}),{perpendicularMeetings:1,obstacleCrossings:1,labelOverlaps:1});
  const r={schema:'eevl-benchmark/1',id:'case',environment:{node:'test'},samples:1,results:[]};
  const c=aggregateReports([r,[r]]);assert.equal(c.summary.reports,2);assert.match(collectionMarkdown(c),/Run 2/);
  assert.throws(()=>aggregateReports([{}]));
});

import {readFileSync} from 'node:fs';
import {diodeCase,rcCase} from '../scripts/benchmarks/cases.mjs';
import {scipyRootCases,octaveDiscretizationCases} from '../scripts/benchmarks/references.mjs';
test('diode and RC analytic references',()=>{
  const d=diodeCase();assert.ok(Math.abs(d.residual(d.expected)[0])<1e-12);
  const rc=rcCase();assert.ok(rc.exact(0)[0]===0);assert.ok(Math.abs(rc.exact(rc.tau)[0]-5*(1-Math.exp(-1)))<1e-12);
});
test('reuse independent SciPy and Octave fixtures',()=>{
  const read=name=>JSON.parse(readFileSync(new URL('./fixtures/'+name,import.meta.url),'utf8'));
  const roots=scipyRootCases(read('core-solvers.json'));assert.equal(roots.length,3);
  for(const c of roots)assert.ok(c.residual(c.expected).every(v=>Math.abs(v)<1e-10));
  const ds=octaveDiscretizationCases(read('discretization-octave.json'));assert.ok(ds.length>0);assert.equal(ds[0].expected.dend[0],1);
});
