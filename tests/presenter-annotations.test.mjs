import test from 'node:test';
import assert from 'node:assert/strict';
import { COLORS, normalizeDocument, createAnnotationState } from '../experiments/script-studio/presenter-annotations-core.js';
import {validAction, validItems} from '../experiments/script-studio/presenter-core.js';

const shape = {type:'line', color:COLORS[0], points:[{x:0,y:1},{x:.5,y:.25}]};
test('circles use two validated endpoints and survive shared undo',()=>{
  const circle={...shape,type:'circle'};
  assert.equal(validItems([circle]),true);
  assert.equal(validItems([{...circle,points:[]}]),false);
  const state=createAnnotationState();state.add(circle);state.clear();state.undo();assert.deepEqual(state.get(),[circle]);
});
test('validates documents and returns independent copies', () => {
  const invalid = [{...shape, points:[{x:NaN,y:0},{x:1,y:0}]}, {...shape,color:'url(javascript:bad)'}, {...shape,points:[{x:2,y:0}]}, {type:'text',color:COLORS[0],points:[{x:0,y:0}],text:'  '}];
  assert.deepEqual(normalizeDocument([shape,...invalid]), [shape]);
  const state = createAnnotationState([shape]); const copy = state.get(); copy[0].points[0].x = .4; assert.equal(state.get()[0].points[0].x,0);
});
test('undo restores additions and clears; replacement resets history', () => {
  const state = createAnnotationState(); assert.equal(state.add(shape),true); assert.equal(state.clear(),true); assert.deepEqual(state.get(),[]); assert.equal(state.undo(),true); assert.deepEqual(state.get(),[shape]); assert.equal(state.undo(),true); assert.deepEqual(state.get(),[]); assert.equal(state.undo(),false);
  state.add(shape); state.replace([shape]); assert.equal(state.undo(),false); assert.equal(state.add({type:'bad'}),false);
});
test('text remains data and requires a valid position', () => {
  const text = {type:'text', color:COLORS[1], points:[{x:.5,y:.5}], text:'<script>alert(1)</script>'};
  assert.deepEqual(normalizeDocument([text]),[text]);
  assert.deepEqual(normalizeDocument([{...text,points:[]},{...text,text:'x'.repeat(2001)}]),[]);
});

test('eraser removes one complete annotation, preserves order and supports undo', () => {
  const items = ['pen','highlight','line','arrow','box','circle','text'].map(type => ({...shape,type,points:type==='text'?[{x:.2,y:.3}]:shape.points,...(type==='text'?{text:'Aula',size:32}:{})}));
  for (let i=0;i<items.length;i++) {
    const state=createAnnotationState(items);
    assert.equal(state.remove(i),true);
    assert.deepEqual(state.get(),items.filter((_,n)=>n!==i));
    assert.equal(state.undo(),true);assert.deepEqual(state.get(),items);
    for (const invalid of [-1,items.length,NaN,1.5,'0']) assert.equal(state.remove(invalid),false);
    assert.equal(state.undo(),false);
  }
  assert.equal(validAction({type:'tool',tool:'eraser'}),true);
  assert.equal(validItems([{...shape,type:'eraser'}]),false);
  assert.deepEqual(normalizeDocument([{...shape,type:'eraser'}]),[]);
});
