import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read = p => readFile(new URL('../'+p, import.meta.url),'utf8');
test('editor apps use shared shell and figures without sibling imports',async()=>{for(const app of ['fast-sim','circuit-editor']){const src=await read('experiments/'+app+'/app.js');assert.doesNotMatch(src,/from ['"]\.\.\/(?:circuit-editor|script-studio)\//);assert.match(src,/assets\/js\/ui\/figures\/figures\.js/);assert.match(src,/assets\/js\/ui\/editor-shell\.js/);const html=await read('experiments/'+app+'/index.html');assert.match(html,/assets\/css\/editor-shell\.css/);}});
