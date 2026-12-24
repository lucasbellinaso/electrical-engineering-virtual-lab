import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {DRAWING_KINDS, MAX_DRAWING_POINTS, isRasterDataURL, MAX_IMAGE_DATA_URL_LENGTH} from '../assets/js/editor/drawing.js';
import {analogDomain, buildNetlist, visualOnlyTypes} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText, parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {renderCanvasNote, noteLinkHref, noteLinkRuns} from '../assets/js/editor/view/canvas-note.js';
import {renderCanvasDrawing} from '../assets/js/editor/view/canvas-drawing.js';
import {toNetlist} from '../assets/js/fastsim/model.js';

function setup(domain) {
  const registry = createRegistry([domain]);
  const doc = createDocument({domain: domain.id, registry});
  return {doc, stack: createCommandStack(doc), registry};
}

const points = JSON.stringify([{x: 0, y: 0}, {x: -10, y: 4}, {x: -35, y: 8}]);

test('both registries expose hidden, portless graphics and validate their geometry and styles', () => {
  for (const domain of [analogDomain, fastsimDomain]) {
    const {doc, stack, registry} = setup(domain);
    const desc = registry.getType('drawing');
    assert.equal(desc.drawing, true);
    assert.equal(desc.params.points.hidden, true);
    assert.equal(desc.params.kind.hidden, true);
    assert.equal(registry.typeNames({includeHidden: false}).includes('drawing'), false);
    assert.deepEqual(desc.ports, []);
    for (const kind of DRAWING_KINDS) {
      const id = stack.addComponent({type: 'drawing', params: {kind, points}});
      assert.equal(doc.getComponent(id).params.kind, kind);
    }
    const id = doc.state.components[0].id;
    assert.throws(() => stack.setParam(id, 'points', '[]'), {code: 'invalid-param'});
    assert.throws(() => stack.setParam(id, 'points', JSON.stringify([{x: 1e20, y: 0}])), {code: 'invalid-param'});
    assert.throws(() => stack.setParam(id, 'points', JSON.stringify(Array(MAX_DRAWING_POINTS + 1).fill({x: 0, y: 0}))), {code: 'invalid-param'});
    assert.throws(() => stack.setParam(id, 'color', 'url(bad)'), {code: 'invalid-param'});
    assert.throws(() => stack.setParam(id, 'opacity', 1.5), {code: 'invalid-param'});
  }
});

test('Spice persists drawing coordinates, style, rotation and mirror as layout comments', () => {
  const {doc, stack} = setup(analogDomain);
  stack.addComponent({type: 'resistor', position: {x: 130, y: -30}});
  const withoutDrawing = buildNetlist(doc).text;
  const id = stack.addComponent({type: 'drawing', position: {x: 20, y: -30}, rotation: 90, mirror: true,
    params: {kind: 'box', points, color: '#80dfe0', fill: '#eefafa', opacity: .5, strokeWidth: 5, strokeStyle: 'dotted', behind: true}});
  assert.equal(visualOnlyTypes().some((type) => type.id === 'drawing'), false);
  assert.equal(buildNetlist(doc).text, withoutDrawing);
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, new RegExp(`^\\* @drawing ${id} 20 -30 r90 m \\S+$`, 'm'));
  const fresh = setup(analogDomain);
  assert.equal(applyNetlistText(fresh.stack, text).ok, true);
  assert.deepEqual(fresh.doc.getComponent(id), doc.getComponent(id));
  assert.equal(buildNetlist(fresh.doc, {layout: true}).text, text);
  assert.equal(applyNetlistText(fresh.stack, withoutDrawing).ok, true);
  assert.ok(fresh.doc.getComponent(id), 'text without layout keeps the diagram shape');
  assert.equal(applyNetlistText(fresh.stack, text.replace(/^\* @drawing .*\n/m, '')).ok, true);
  assert.equal(fresh.doc.getComponent(id), null);

  const malformed = text.replace(/^(\* @drawing .* )\S+$/m, '$1%ZZ');
  const parsed = parseNetlistText(malformed);
  assert.equal(parsed.ok, false);
  assert.ok(parsed.diagnostics.some((diagnostic) => diagnostic.code === 'bad-layout'));
});

test('FastSim project JSON preserves both notes and shapes without adding simulation blocks', () => {
  const {doc, stack, registry} = setup(fastsimDomain);
  stack.addComponent({type: 'resistor', position: {x: 140, y: 60}});
  const withoutDrawing = toNetlist({diagram: doc.toJSON()});
  const ink = stack.addComponent({type: 'drawing', position: {x: 20, y: 50}, params: {kind: 'highlight', points, opacity: .4}});
  const text = stack.addComponent({type: 'note', position: {x: 40, y: 90}, params: {text: '$x^2$', size: 24}});
  const reopened = fromJSON(JSON.stringify(doc.toJSON()), registry);
  for (const id of [ink, text]) assert.deepEqual(reopened.getComponent(id), doc.getComponent(id));
  assert.deepEqual(toNetlist({diagram: reopened.toJSON()}), withoutDrawing);
});

const raster = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6bAoAAAAASUVORK5CYII=';

test('drawing groups survive Spice and FastSim project round trips without changing simulation', () => {
  for (const domain of [analogDomain, fastsimDomain]) {
    const {doc, stack, registry} = setup(domain);
    const note = stack.addComponent({type:'note', params:{text:'Label', groupId:'group_42', behind:true}});
    const box = stack.addComponent({type:'drawing', params:{kind:'box', groupId:'group_42'}});
    const image = stack.addComponent({type:'drawing', params:{kind:'image', src:raster, groupId:'group_42'}});
    assert.throws(() => stack.setParam(note, 'groupId', 'x y'), {code:'invalid-param'});
    if (domain === analogDomain) {
      const serialized = buildNetlist(doc, {layout:true}).text;
      const reloaded = setup(domain);
      assert.equal(applyNetlistText(reloaded.stack, serialized).ok, true);
      for (const id of [note, box, image]) assert.equal(reloaded.doc.getComponent(id).params.groupId, 'group_42');
      assert.equal(reloaded.doc.getComponent(note).params.behind, true);
      assert.equal(buildNetlist(reloaded.doc).text.includes('group_42'), false);
    } else {
      const reopened = fromJSON(JSON.stringify(doc.toJSON()), registry);
      for (const id of [note, box, image]) assert.equal(reopened.getComponent(id).params.groupId, 'group_42');
      assert.deepEqual(toNetlist({diagram:reopened.toJSON()}).components, []);
    }
    const legacy = doc.toJSON();
    delete legacy.components[0].params.groupId;
    assert.equal(fromJSON(legacy, registry).getComponent(note).params.groupId, '');
  }
});

test('local raster images persist with dimensions and remain outside both simulation models', () => {
  assert.equal(isRasterDataURL(raster), true);
  for (const bad of ['https://example.com/image.png', 'data:image/svg+xml;base64,PHN2Zy8+', 'data:text/html;base64,AAAA', 'data:image/png,abc', 'data:image/png;base64,!!!!', 'data:image/png;base64,' + 'A'.repeat(MAX_IMAGE_DATA_URL_LENGTH)]) assert.equal(isRasterDataURL(bad), false);
  for (const domain of [analogDomain, fastsimDomain]) {
    const {doc, stack, registry} = setup(domain);
    const id = stack.addComponent({type:'drawing', params:{kind:'image', src:raster, width:320, height:240}});
    const reopened = fromJSON(JSON.stringify(doc.toJSON()), registry);
    assert.deepEqual(reopened.getComponent(id), doc.getComponent(id));
    assert.throws(() => stack.setParam(id, 'src', 'data:image/svg+xml;base64,PHN2Zy8+'), {code:'invalid-param'});
    assert.throws(() => stack.setParam(id, 'width', 16385), {code:'invalid-param'});
    if (domain === analogDomain) {
      assert.equal(buildNetlist(doc).text.includes(raster), false);
      const text = buildNetlist(doc, {layout:true}).text;
      const fresh = setup(domain);
      assert.equal(applyNetlistText(fresh.stack, text).ok, true);
      assert.deepEqual(fresh.doc.getComponent(id), doc.getComponent(id));
    } else assert.deepEqual(toNetlist({diagram:reopened.toJSON()}).components, []);
  }
});

test('note style round trips through Spice and old JSON receives auto width and system font', () => {
  const {doc, stack, registry} = setup(analogDomain);
  const id = stack.addComponent({type:'note', mirror:true, params:{text:'A note $x^2$', width:120, fontFamily:'Georgia',bold:true,italic:true,underline:true,align:'justify'}});
  const text = buildNetlist(doc, {layout:true}).text;
  const fresh = setup(analogDomain);
  assert.equal(applyNetlistText(fresh.stack,text).ok,true);
  assert.deepEqual(fresh.doc.getComponent(id),doc.getComponent(id));
  const legacy = doc.toJSON();
  delete legacy.components[0].params.width; delete legacy.components[0].params.fontFamily;
  const old = fromJSON(legacy,registry).getComponent(id);
  assert.equal(old.params.width,0); assert.equal(old.params.fontFamily,'system-ui');
  assert.throws(() => stack.setParam(id,'fontFamily','url(https://example.com)'),{code:'invalid-param'});
});

function drawingDOM() {
  const doc = {createElement: () => ({getContext: () => null})};
  doc.createElementNS = (namespace, name) => ({name, ownerDocument:doc, children:[], attrs:{}, style:{},
    setAttribute(k,v) { this.attrs[k] = String(v); }, toggleAttribute() {},
    append(...nodes) {this.children.push(...nodes);}, replaceChildren(...nodes) {this.children=nodes;}});
  return doc;
}

test('arrow tips are independent, filled markers use stroke color, and box corners are bounded', () => {
  const doc = drawingDOM();
  const defaults = Object.fromEntries(Object.entries(analogDomain.types.drawing.params).map(([key, spec]) => [key, spec.default]));
  const group = doc.createElementNS('', 'g');
  const params = {...defaults, kind:'arrow', color:'#112233', arrowStart:'dot', arrowEnd:'closed'};
  renderCanvasDrawing(group, {params}, doc);
  assert.equal(group.children.length, 3);
  assert.equal(group.children[1].name, 'circle');
  assert.equal(group.children[1].attrs['data-arrow-tip'], 'start');
  assert.equal(group.children[1].attrs.fill, '#112233');
  assert.match(group.children[2].attrs.d, / Z$/);
  assert.equal(group.children[2].attrs.fill, '#112233');
  const box = doc.createElementNS('', 'g');
  renderCanvasDrawing(box, {params:{...defaults, kind:'box', points:'[{"x":0,"y":0},{"x":40,"y":20}]'}}, doc);
  assert.equal(box.children[0].attrs.rx, '8');
  const small = doc.createElementNS('', 'g');
  renderCanvasDrawing(small, {params:{...defaults, kind:'box', points:'[{"x":0,"y":0},{"x":6,"y":4}]'}}, doc);
  assert.equal(small.children[0].attrs.rx, '2');
});

test('note renderer wraps plain Unicode text and preserves explicit line breaks and font', () => {
  const doc = drawingDOM(), group = doc.createElementNS('', 'g');
  const rendered = renderCanvasNote(group, {params:{text:'abcdefghij\n??????????', size:16, width:56, fontFamily:'Georgia', color:'#112233'}}, doc);
  assert.equal(rendered.bbox.w,56);
  assert.equal(rendered.bbox.h,86); // two source lines, two wrapped rows each, 20px high + padding
  assert.equal(group.style.color,'#112233');
  const text = group.children[1].children;
  assert.equal(text.map((node) => node.textContent).join(''),'abcdefghij??????????');
  assert.ok(text.every((node) => node.style.fontFamily.startsWith('"Georgia"')));
});

test('text formatting aligns rows and adds a vector underline', () => {
  const doc = drawingDOM(), group = doc.createElementNS('', 'g');
  renderCanvasNote(group, {params:{text:'a b c d e', size:10, width:44, fontFamily:'Georgia', bold:true, italic:true, underline:true, align:'justify'}}, doc);
  const rows = group.children[1].children;
  const words = rows.filter((node) => node.name === 'text');
  assert.ok(words.length > 2);
  assert.ok(words.every((node) => node.attrs['font-weight'] === 'bold' && node.attrs['font-style'] === 'italic'));
  assert.ok(rows.some((node) => node.name === 'line' && node.attrs.stroke === 'currentColor'));
  const right = doc.createElementNS('', 'g');
  renderCanvasNote(right, {params:{text:'abc', size:10, width:100, align:'right'}}, doc);
  assert.ok(Number(right.children[1].children[0].attrs.x) > 4);
});

test('image renderer uses embedded raster only and reports its local bounds without stroke padding', () => {
  const doc = drawingDOM(), group = doc.createElementNS('', 'g');
  const component = {params:{kind:'image',src:raster,x:-20,y:10,width:300,height:150,opacity:.5}};
  const rendered = renderCanvasDrawing(group, component, doc);
  assert.deepEqual(rendered.bbox,{x:-20,y:10,w:300,h:150});
  assert.equal(group.children[0].name,'image');
  assert.equal(group.children[0].attrs.href,raster);
  const unsafe = doc.createElementNS('', 'g');
  renderCanvasDrawing(unsafe,{params:{...component.params,src:'https://example.com/image.png'}},doc);
  assert.equal(unsafe.children.length,0);
});

test('a link in a note, [text](https://…), is drawn as its underlined text inside an <a> that opens a new tab with no access back', () => {
  const doc = drawingDOM(), group = doc.createElementNS('', 'g');
  renderCanvasNote(group, {params:{text:'Veja o [datasheet](https://exemplo.com/ds.pdf) e $x^2$\n[mau](javascript:alert(1)) [relativo](ds.pdf)', size:12, width:0}}, doc);
  const content = group.children[1].children, links = content.filter((n) => n.name === 'a');
  assert.equal(links.length, 1, 'only http and https addresses become links');
  assert.equal(links[0].attrs.href, 'https://exemplo.com/ds.pdf');
  assert.equal(links[0].attrs.target, '_blank');
  assert.equal(links[0].attrs.rel, 'noopener noreferrer');
  const [hit, label] = links[0].children; assert.equal(links[0].children.length, 2);
  assert.equal(hit.name, 'rect', 'the place to press, larger than the letters'); assert.ok(Number(hit.attrs.height) > 12 && Number(hit.attrs.width) > 0); assert.equal(hit.attrs.fill, 'none');
  assert.equal(label.textContent, 'datasheet'); assert.equal(label.attrs['text-decoration'], 'underline');
  const plain = content.filter((n) => n.name === 'text').map((n) => n.textContent).join('');
  assert.ok(plain.includes('[mau](javascript:alert(1))') && plain.includes('[relativo](ds.pdf)'), 'anything else stays as written');
  assert.ok(!plain.includes('https://'), 'the address itself is not drawn');
});

test('note links: only web addresses, and the label wraps like the rest of the text', () => {
  assert.equal(noteLinkHref('https://a.org/x?y=1'), 'https://a.org/x?y=1');
  assert.equal(noteLinkHref('http://a.org'), 'http://a.org/');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ds.pdf', '//a.org']) assert.equal(noteLinkHref(bad), null, bad);
  assert.deepEqual(noteLinkRuns('a [b](https://x.org) c'), [{text: 'a '}, {text: 'b', href: 'https://x.org/'}, {text: ' c'}]);
  assert.deepEqual(noteLinkRuns('sem link'), [{text: 'sem link'}]);
  const doc = drawingDOM(), group = doc.createElementNS('', 'g');
  renderCanvasNote(group, {params:{text:'[um rótulo bem comprido](https://x.org)', size:10, width:40}}, doc);
  const rows = group.children[1].children.filter((n) => n.name === 'a');
  assert.ok(rows.length > 1, 'the label wraps over rows, each piece a link');
  assert.ok(rows.every((a) => a.attrs.href === 'https://x.org/'));
});
