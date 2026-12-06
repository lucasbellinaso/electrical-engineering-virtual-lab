import test from 'node:test';
import assert from 'node:assert/strict';
import {toolPreferences, normalizeDocument} from '../experiments/script-studio/presenter-annotations-core.js';
import {validAction, validItems} from '../experiments/script-studio/presenter-core.js';
test('independent tool colors and text size survive serialization with validated defaults', () => {
  const p = toolPreferences({tool:'pen',colors:{pen:'#000000',text:'#ffffff',highlight:'#f472b6'},textSize:44});
  assert.equal(p.ink,'#000000');
  assert.equal(toolPreferences({...p,tool:'text'}).ink,'#ffffff');
  assert.equal(toolPreferences({...p,tool:'highlight'}).ink,'#f472b6');
  assert.deepEqual(toolPreferences(JSON.parse(JSON.stringify(p))),p);
  assert.equal(toolPreferences({textSize:100,colors:{pen:'red'}}).textSize,24);
  assert.equal(toolPreferences({colors:{pen:'red'}}).colors.pen,'#ef4444');
});
test('text size and black/white annotations are preserved and invalid sizes rejected', () => {
  for (const color of ['#000000','#ffffff']) for (const size of [24,32,44]) {
    const item = {type:'text',color,size,points:[{x:.2,y:.3}],text:'Texto'};
    assert.deepEqual(normalizeDocument([item]),[item]);
    assert.equal(validItems([item]),true);
    assert.equal(validAction({type:'text-size',size}),true);
    assert.equal(validAction({type:'color',tool:'text',color}),true);
  }
  assert.equal(validItems([{type:'text',color:'#000000',size:100,points:[{x:.2,y:.3}],text:'Texto'}]),false);
  assert.equal(validAction({type:'text-size',size:100}),false);
  assert.equal(validAction({type:'color',tool:'run',color:'#000000'}),false);
});
