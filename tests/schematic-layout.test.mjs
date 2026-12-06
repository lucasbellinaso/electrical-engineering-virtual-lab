import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutElectrical} from '../assets/js/schematic/layout.js';
import {renderElectricalSvg} from '../assets/js/schematic/render.js';
const component=(id,type,a,b,displayValue='')=>({id,type,displayValue,ports:[{id:'p',net:a},{id:'n',net:b}]});
test('RC layout retains logical terminals and orthogonal wires',()=>{
  const circuit=[component('V1','V','in','0','5'),component('R1','R','in','out','1k'),component('C1','C','out','0','1u')];
  const before=JSON.stringify(circuit);
  const l=layoutElectrical(circuit);
  assert.equal(l.components.length,3);
  assert.equal(JSON.stringify(circuit),before);
  for(const c of circuit)assert.deepEqual(l.components.find(p=>p.id===c.id).pins.map(p=>[p.id,p.net]),c.ports.map(p=>[p.id,p.net]));
  assert.ok(l.wires.every(w=>w.segments.every(s=>s.x1===s.x2||s.y1===s.y2)));
  assert.ok(!l.warnings.some(w=>w.kind==='disconnected-drawing'));
});
test('reject unsupported devices instead of silently losing terminals',()=>{
  assert.throws(()=>layoutElectrical([component('M1','M','a','b')]),TypeError);
});
test('render empty schematic and reject known ambiguous geometry',()=>{
  assert.match(renderElectricalSvg(layoutElectrical([])),/^<svg /);
  assert.throws(()=>renderElectricalSvg({components:[],wires:[],warnings:[{kind:'body-crossing'}]}),/requires review/);
});

test('RC circuit renders in both routing modes',()=>{
 const c=[component('V1','V','in','0','5'),component('R1','R','in','out','1k'),component('C1','C','out','0','1u')];
 for(const routing of ['auto','astar']){
  const l=layoutElectrical(c,{routing});
  assert.deepEqual(l.warnings,[]);
  if(routing==='astar')assert.equal(l.routingUsed,'astar');
  const svg=renderElectricalSvg(l);
  assert.match(svg,/<path /);assert.match(svg,/R1 1k/);assert.match(svg,/C1 1u/);
  assert.ok(!svg.includes('NaN'));
 }
});
test('escaped labels in populated schematic',()=>{
 const l=layoutElectrical([component('R<&','R','a','0','1k')]);
 assert.match(renderElectricalSvg(l),/R&lt;&amp;/);
});
