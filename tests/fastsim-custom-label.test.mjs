import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {fastsimSymbolRenderer} from '../assets/js/editor/domains/fastsim-view.js';
const fake = {createElementNS: (_ns, tag) => ({tag, attrs:{}, children:[], setAttribute(k,v){this.attrs[k]=String(v)}, appendChild(c){this.children.push(c); return c}, set textContent(v){this.text=v}})};
const nodes = (n) => [n,...(n.children ?? []).flatMap(nodes)];
test('custom math replaces the equations in linear blocks without changing pins', () => {
 const reg=createRegistry([fastsimDomain]);
 for (const type of ['ss','tf']) {
  const d=reg.getType(type), params=Object.fromEntries(Object.entries(d.params).map(([k,v])=>[k,v.default]));
  const comp={id:'X1',type,params,position:{x:0,y:0},rotation:0,mirror:false};
  const normal=fastsimSymbolRenderer(comp,{document:fake});
  const custom=fastsimSymbolRenderer({...comp,display:{text:'$G(s)$'}},{document:fake});
  assert.equal(custom.internalDisplayText,true);
  assert.ok(nodes(custom.node).some(n=>n.attrs['data-tex']==='{G(s)}'));
  assert.ok(!nodes(custom.node).some(n=>(n.attrs['data-tex'] ?? '').includes('mathbf{x}')));
  assert.deepEqual(nodes(custom.node).filter(n=>n.attrs['data-pin']).map(n=>n.attrs['data-pin']),nodes(normal.node).filter(n=>n.attrs['data-pin']).map(n=>n.attrs['data-pin']));
 }
});
