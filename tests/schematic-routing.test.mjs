import test from 'node:test';
import assert from 'node:assert/strict';
import {routePair,routeNets,intersects} from '../assets/js/schematic/routing.js';
import {crossesRect,isOrthogonal} from '../assets/js/schematic/geometry.js';
import {getOrthogonalMinimumSpanningTree} from '../assets/vendor/tscircuit/schematic-trace-solver/minimum-spanning-tree.js';

test('vendored Manhattan MST',()=>{
 const pins=[{pinId:'A',x:0,y:0},{pinId:'B',x:1,y:1},{pinId:'C',x:10,y:10},{pinId:'D',x:11,y:11}];
 assert.deepEqual(getOrthogonalMinimumSpanningTree(pins),[['B','A'],['C','B'],['D','C']]);
});
test('route detours around rectangle and foreign trace',()=>{
 const rect={x:30,y:-20,width:40,height:40},blocked={x1:80,y1:-30,x2:80,y2:30};
 const ss=routePair({x:0,y:0},{x:100,y:0},[rect],[blocked]);
 assert.ok(ss?.length>=3);
 assert.ok(ss.every(s=>isOrthogonal(s)&&!crossesRect(s,rect)&&!intersects(s,blocked)));
 assert.deepEqual([ss[0].x1,ss[0].y1,ss.at(-1).x2,ss.at(-1).y2],[0,0,100,0]);
});
test('bounded failure is explicit',()=>{
 assert.equal(routePair({x:0,y:0},{x:100,y:0},[{x:30,y:-20,width:40,height:40}],[],[],{maxNodes:1}),null);
});
test('routeNets preserves nets and avoids foreign pins',()=>{
 const c=[{x:0,y:0,width:20,height:40,pins:[{x:10,y:0,net:'a'},{x:10,y:40,net:'0'}]},{x:80,y:0,width:20,height:40,pins:[{x:90,y:0,net:'a'},{x:90,y:40,net:'0'}]}];
 const result=routeNets(c);assert.deepEqual(result.failed,[]);assert.equal(result.wires.length,1);assert.equal(result.wires[0].net,'a');
});
