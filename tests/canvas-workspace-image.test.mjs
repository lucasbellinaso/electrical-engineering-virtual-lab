import test from 'node:test';
import assert from 'node:assert/strict';
import {insertCanvasImage} from '../assets/js/ui/canvas-workspace.js';

test('image insertion validates files and does not insert after its tab changes', async () => {
  let finishDecode, calls=0, current=true;
  const previousReader=globalThis.FileReader, previousImage=globalThis.Image;
  globalThis.FileReader=class {readAsDataURL(){this.result='data:image/png;base64,AAAA';this.onload();}};
  globalThis.Image=class {naturalWidth=800;naturalHeight=400;decode(){return new Promise(resolve=>{finishDecode=resolve;});}};
  const view={addImage(){calls++;return 'image';}};
  try {
    await assert.rejects(insertCanvasImage(view,{size:1,type:'image/svg+xml'},'en'));
    await assert.rejects(insertCanvasImage(view,{size:11*1024*1024,type:'image/png'},'en'));
    const pending=insertCanvasImage(view,{size:100,type:'image/png'},'en',{center:true,isCurrent:()=>current});
    await Promise.resolve();current=false;finishDecode();
    assert.equal(await pending,false);assert.equal(calls,0);
  } finally {globalThis.FileReader=previousReader;globalThis.Image=previousImage;}
});
