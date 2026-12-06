import test from 'node:test';
import assert from 'node:assert/strict';
import { rotatePoint, isOrthogonal, crossesRect } from '../assets/js/schematic/geometry.js';
import { indexNets } from '../assets/js/schematic/connectivity.js';

test('rotate and reject invalid coordinates', () => {
  const p = rotatePoint({x:2,y:1},90,{x:1,y:1});
  assert.ok(Math.abs(p.x-1)<1e-12 && Math.abs(p.y-2)<1e-12);
  assert.throws(()=>rotatePoint({x:NaN,y:1},90),TypeError);
});
test('orthogonal obstacles distinguish edge and interior', () => {
  const r={x:1,y:1,width:2,height:2};
  assert.equal(crossesRect({x1:0,y1:2,x2:4,y2:2},r),true);
  assert.equal(crossesRect({x1:0,y1:1,x2:4,y2:1},r),false);
  assert.equal(crossesRect({x1:2,y1:4,x2:2,y2:0},r),true);
  assert.equal(isOrthogonal({x1:0,y1:0,x2:1,y2:1}),false);
});
test('net membership is independent of position; duplicate ids rejected', () => {
  const c=[{id:'R1',ports:[{id:'p',net:'a'},{id:'n',net:'0'}]},
           {id:'R2',ports:[{id:'p',net:'a'},{id:'n',net:'b'}]}];
  assert.deepEqual(indexNets(c).get('a'),[{componentId:'R1',portId:'p'},{componentId:'R2',portId:'p'}]);
  assert.throws(()=>indexNets([c[0],c[0]]),TypeError);
});
