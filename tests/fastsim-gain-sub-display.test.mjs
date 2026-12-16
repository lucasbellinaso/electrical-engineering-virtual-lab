import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {fastsimSymbolRenderer} from '../assets/js/editor/domains/fastsim-view.js';
import {buildSubPackage} from '../assets/js/fastsim/submodel.js';
const fake = {createElementNS: (_ns, tag) => ({tag, attrs:{}, children:[], setAttribute(k,v){this.attrs[k]=String(v)}, appendChild(c){this.children.push(c); return c}, set textContent(v){this.text=v}})};
const nodes = n => [n,...(n.children ?? []).flatMap(nodes)];
const pins = r => nodes(r.node).filter(n=>n.attrs['data-pin']).map(n=>n.attrs['data-pin']);
test('gain custom text preserves symbol and ports in both styles', () => {
 const d=createRegistry([fastsimDomain]).getType('gain');
 const params=Object.fromEntries(Object.entries(d.params).map(([k,v])=>[k,v.default]));
 for (const symbolStyle of ['triangle','square']) {
  const c={id:'G1',type:'gain',params:{...params,symbolStyle},position:{x:0,y:0},rotation:0};
  const a=fastsimSymbolRenderer(c,{document:fake});
  const b=fastsimSymbolRenderer({...c,display:{text:'$K_1$'}},{document:fake});
  assert.equal(b.internalDisplayText,true);
  assert.deepEqual(pins(b),pins(a));
  assert.deepEqual(nodes(b.node).filter(n=>n.tag==='path').map(n=>n.attrs.d),nodes(a.node).filter(n=>n.tag==='path').map(n=>n.attrs.d));
  assert.ok(nodes(b.node).some(n=>n.attrs['data-tex']==='{K_1}'));
 }
});
test('submodel custom title retains port names', () => {
 buildSubPackage({LabelTest:{name:'Original',diagram:{components:[{id:'I',type:'port_in',params:{name:'input'}},{id:'O',type:'port_out',params:{name:'output'}}]}}});
 const c={type:'sub.LabelTest',params:{},position:{x:0,y:0},rotation:0};
 const a=fastsimSymbolRenderer(c,{document:fake});
 const b=fastsimSymbolRenderer({...c,display:{text:'$K_1$'}},{document:fake});
 assert.equal(b.internalDisplayText,true);
 assert.deepEqual(pins(b),pins(a));
 assert.ok(nodes(b.node).some(n=>n.attrs['data-tex']==='{K_1}'));
 assert.ok(nodes(b.node).some(n=>n.attrs['data-tex']==='\\mathrm{input}'));
});

test('submodel text grows only the instance and rejects excessive dimensions', () => {
 const pkg=buildSubPackage({FixedLabel:{diagram:{components:[
  {id:'I',type:'port_in',params:{name:'input'}},
  {id:'O',type:'port_out',params:{name:'output'}}
 ]}}});
 const d=pkg.types['sub.FixedLabel'], params={};
 const width=d.displayMaxWidth(params);
 assert.ok(width > 0);
 const fitted=d.fitDisplay(params,'long',{width:140,height:45});
 assert.ok(fitted.symbolCols > 0 && fitted.symbolRows > 0);
 assert.deepEqual(params,{});
 assert.throws(()=>d.fitDisplay(params,'too tall',{width:1,height:500}),RangeError);
 assert.throws(()=>d.fitDisplay(params,'too wide',{width:500,height:8}),RangeError);
});

test('gain fixed areas retain minimum-size text only when it fits', async () => {
 const {gainDisplayArea,fitFixedDisplayArea}=await import('../assets/js/editor/domains/fastsim-display-areas.js');
 for (const symbolStyle of ['triangle','square']) {
  const params={symbolStyle}, area=gainDisplayArea(params);
  assert.equal(fitFixedDisplayArea(params,'ok',{width:area.width,height:area.height},area),params);
  assert.throws(()=>fitFixedDisplayArea(params,'wide',{width:area.width+1,height:8},area),RangeError);
  assert.throws(()=>fitFixedDisplayArea(params,'tall',{width:8,height:area.height+1},area),RangeError);
 }
});

test('square gain grows with wires and undo restores the original document', async () => {
 const {createDocument}=await import('../assets/js/editor/document.js');
 const {createCommandStack}=await import('../assets/js/editor/commands.js');
 const doc=createDocument({domain:'fastsim',registry:createRegistry([fastsimDomain])});
 const cs=createCommandStack(doc);
 const a=cs.addComponent({type:'gain',params:{symbolStyle:'square'},position:{x:0,y:0}});
 const b=cs.addComponent({type:'gain',position:{x:400,y:0}});
 cs.addWire({from:{componentId:a,portId:'y'},to:{componentId:b,portId:'u'}});
 const before=doc.toJSON(), pin=doc.ports(a).find(p=>p.id==='y').position;
 cs.setDisplay(a,{text:'long label'},{width:140,height:30});
 assert.ok(doc.ports(a).find(p=>p.id==='y').position.x > pin.x);
 assert.ok(doc.nets().some(n=>n.ports.some(p=>p.componentId===a&&p.portId==='y')&&n.ports.some(p=>p.componentId===b&&p.portId==='u')));
 cs.undo();
 assert.deepEqual(doc.toJSON(),before);
});
test('triangle remains fixed and square rejects excessive dimensions', async () => {
 const {fitGainDisplay}=await import('../assets/js/editor/domains/fastsim-display-areas.js');
 assert.throws(()=>fitGainDisplay({symbolStyle:'triangle'},'long',{width:23,height:8}),RangeError);
 assert.throws(()=>fitGainDisplay({symbolStyle:'square'},'long',{width:369,height:241}),RangeError);
});

test('expanded square gain draws its full body and terminal leads', () => {
 const c={type:'gain',params:{symbolStyle:'square',cols:9,rows:3,K:'2'},display:{text:'$K_1$'},position:{x:0,y:0},rotation:0};
 const r=fastsimSymbolRenderer(c,{document:fake});
 assert.equal(r.bbox.w,180);
 assert.equal(r.bbox.h,60);
 assert.ok(nodes(r.node).some(n=>n.tag==='rect' && n.attrs.width==='160' && n.attrs.height==='60'));
 assert.ok(nodes(r.node).some(n=>n.attrs['data-pin']==='y' && n.attrs.cx==='180' && n.attrs.cy==='30'));
});

test('submodel resize follows wires for one instance and undo leaves siblings unchanged', async () => {
 const {createFastsimRegistry}=await import('../assets/js/fastsim/submodel.js');
 const {createDocument}=await import('../assets/js/editor/document.js');
 const {createCommandStack}=await import('../assets/js/editor/commands.js');
 const subs={Cell:{parameters:{symbolCols:{value:42}},diagram:{components:[
  {id:'I',type:'port_in',params:{name:'input'}},
  {id:'O',type:'port_out',params:{name:'output'}}
 ]}}};
 const registry=createFastsimRegistry(subs);
 const doc=createDocument({domain:'fastsim',registry}), cs=createCommandStack(doc);
 const a=cs.addComponent({type:'sub.Cell',position:{x:0,y:0}});
 const sibling=cs.addComponent({type:'sub.Cell',position:{x:0,y:200}});
 const sink=cs.addComponent({type:'gain',position:{x:400,y:0}});
 cs.addWire({from:{componentId:a,portId:'output'},to:{componentId:sink,portId:'u'}});
 const before=doc.toJSON(), other=doc.ports(sibling), old=doc.ports(a).find(p=>p.id==='output').position;
 cs.setDisplay(a,{text:'long label'},{width:140,height:45});
 assert.ok(doc.ports(a).find(p=>p.id==='output').position.x>old.x);
 assert.deepEqual(doc.ports(sibling),other);
 assert.equal(doc.getComponent(a).params.symbolCols,'42');
 assert.ok(doc.nets().some(n=>n.ports.some(p=>p.componentId===a&&p.portId==='output')&&n.ports.some(p=>p.componentId===sink&&p.portId==='u')));
 cs.undo();
 assert.deepEqual(doc.toJSON(),before);
});
