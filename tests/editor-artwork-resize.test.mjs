import test from 'node:test';
import assert from 'node:assert/strict';
import {artworkHandles, resizeArtworkParams} from '../assets/js/editor/view/artwork-resize.js';
import {snapAnnotationAngle} from '../assets/js/annotations/geometry.js';

test('arrow angle lock covers all eight directions and endpoint resizing', () => {
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4 + .12;
    const p = snapAnnotationAngle({x:5,y:7}, {x:5+100*Math.cos(angle), y:7+100*Math.sin(angle)});
    assert.ok(Math.abs(p.x-5-100*Math.cos(i*Math.PI/4)) < 1e-10);
    assert.ok(Math.abs(p.y-7-100*Math.sin(i*Math.PI/4)) < 1e-10);
  }
  const component = {params:{kind:'arrow', points:'[{"x":0,"y":0},{"x":40,"y":40}]'}};
  const locked = JSON.parse(resizeArtworkParams(component, {}, 'point-1', {x:100,y:80}, true).points);
  assert.ok(Math.abs(locked[1].x - locked[1].y) < 1e-10);
  const line = {...component, params:{...component.params, kind:'line'}};
  const constrainedLine = JSON.parse(resizeArtworkParams(line, {}, 'point-1', {x:100,y:80}, true).points);
  assert.ok(Math.abs(constrainedLine[1].x - constrainedLine[1].y) < 1e-10);
  const box = {params:{kind:'box', points:'[{"x":0,"y":0},{"x":40,"y":20}]'}};
  const square = JSON.parse(resizeArtworkParams(box, {}, 'se', {x:100,y:60}, true).points);
  assert.ok(Math.abs(square[1].x-square[0].x-(square[1].y-square[0].y)) < 1e-10);
});
const box={x:0,y:0,w:200,h:100};
test('image handles resize with aspect ratio and opposite corner fixed; Shift permits independent axes',()=>{
 const c={params:{kind:'image',x:10,y:20,width:200,height:100}};
 assert.equal(artworkHandles(c,box).length,8);
 assert.deepEqual(resizeArtworkParams(c,box,'se',{x:410,y:120}),{x:10,y:20,width:400,height:200});
 assert.deepEqual(resizeArtworkParams(c,box,'nw',{x:-190,y:-180}),{x:-390,y:-180,width:600,height:300});
 assert.deepEqual(resizeArtworkParams(c,box,'se',{x:410,y:120},true),{x:10,y:20,width:400,height:100});
});
test('line endpoint edits retain the other endpoint; box resizing scales all local points',()=>{
 const c={params:{kind:'line',points:JSON.stringify([{x:10,y:20},{x:100,y:200}])}};
 assert.equal(artworkHandles(c,box).length,2);
 assert.deepEqual(JSON.parse(resizeArtworkParams(c,box,'point-0',{x:0,y:0}).points),[{x:0,y:0},{x:100,y:200}]);
 const rect={params:{kind:'box',points:'[{"x":0,"y":0},{"x":100,"y":50}]'}};
 assert.deepEqual(JSON.parse(resizeArtworkParams(rect,box,'se',{x:200,y:150}).points),[{x:0,y:0},{x:200,y:150}]);
});
test('text handles change wrapping width without changing its font size or source',()=>{
 const c={type:'note',params:{text:'one two three',size:16,width:100}};
 assert.deepEqual(artworkHandles(c,box).map(h=>h.handle),['w','e']);
 assert.deepEqual(resizeArtworkParams(c,box,'e',{x:50,y:90}),{width:50});
 assert.deepEqual(resizeArtworkParams(c,box,'e',{x:-50,y:0}),{width:24});
});

test('circle handles use rendered square bounds and every resize preserves circular aspect', () => {
  const c = {params: {kind: 'circle', points: '[{"x":100,"y":80},{"x":0,"y":20}]'}};
  const handles = artworkHandles(c, box);
  assert.deepEqual(handles.find(h => h.handle === 'se'), {handle: 'se', x: 60, y: 80});
  assert.deepEqual(handles.find(h => h.handle === 'n'), {handle: 'n', x: 30, y: 20});
  // A corner keeps the opposite corner fixed; the dominant drag dimension controls diameter.
  assert.deepEqual(JSON.parse(resizeArtworkParams(c, box, 'se', {x: 120, y: 90}).points), [{x: 0, y: 20}, {x: 120, y: 140}]);
  // An edge keeps the opposite edge and expands symmetrically on the other axis.
  assert.deepEqual(JSON.parse(resizeArtworkParams(c, box, 'e', {x: 100, y: 50}, true).points), [{x: 0, y: 0}, {x: 100, y: 100}]);
  for (const h of handles) {
    const patch = resizeArtworkParams(c, box, h.handle, {x: h.x + 17, y: h.y + 11}, true);
    const [a,b] = JSON.parse(patch.points);
    assert.equal(b.x-a.x, b.y-a.y);
    assert.ok(b.x-a.x > 0);
  }
});
