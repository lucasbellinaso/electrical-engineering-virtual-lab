import test from 'node:test';
import assert from 'node:assert/strict';
import {saveCanvasProject} from '../assets/js/ui/canvas-workspace.js';

function tabs() {
  return {activeId:1,activeName:'Original',revision:0,generation:0,fileHandle:null,cleaned:0,
    setFileHandle(handle){this.fileHandle=handle;},setActiveName(name){this.activeName=name;},markClean(){this.cleaned++;}};
}

test('Save as keeps newer edits dirty while the write is pending', async () => {
  const projectTabs=tabs(); let release, start;
  const started=new Promise((resolve)=>{start=resolve;});
  const handle={name:'Chosen.json',async createWritable(){return {async write(){start();await new Promise((resolve)=>{release=resolve;});},async close(){},async abort(){}};}};
  globalThis.window={showSaveFilePicker:async()=>handle};
  try {
    const saving=saveCanvasProject({text:'{}',extension:'json',mime:'application/json',projectTabs,getLang:()=> 'en',asNew:true});
    await started; projectTabs.revision++; release();
    assert.equal(await saving,false); assert.equal(projectTabs.fileHandle,handle); assert.equal(projectTabs.activeName,'Chosen'); assert.equal(projectTabs.cleaned,0);
  } finally {delete globalThis.window;}
});

test('a completed save cannot attach its handle to a newly opened project in the same tab', async () => {
  const projectTabs=tabs(); let release,start;
  const started=new Promise(resolve=>{start=resolve;});
  const oldHandle={name:'Original.json',async createWritable(){return {async write(){start();await new Promise(resolve=>{release=resolve;});},async close(){},async abort(){}};}};
  const newHandle={name:'Original.json'};
  globalThis.window={showSaveFilePicker:async()=>oldHandle};
  try {
    const saving=saveCanvasProject({text:'{}',extension:'json',mime:'application/json',projectTabs,getLang:()=> 'en',asNew:true});
    await started;projectTabs.generation++;projectTabs.fileHandle=newHandle;release();
    assert.equal(await saving,false);assert.equal(projectTabs.fileHandle,newHandle);assert.equal(projectTabs.cleaned,0);
  } finally {delete globalThis.window;}
});

test('cancelling Save as preserves the existing tab and file handle', async () => {
  const projectTabs=tabs(); const existing={name:'Original.json'}; projectTabs.fileHandle=existing;
  globalThis.window={showSaveFilePicker:async()=>{throw Object.assign(new Error('cancelled'),{name:'AbortError'});}};
  try {
    assert.equal(await saveCanvasProject({text:'{}',extension:'json',mime:'application/json',projectTabs,getLang:()=> 'en',asNew:true}),false);
    assert.equal(projectTabs.fileHandle,existing);assert.equal(projectTabs.activeName,'Original');assert.equal(projectTabs.cleaned,0);
  } finally {delete globalThis.window;}
});

test('the text can depend on the name of the file actually written, and the picker gets the given types', async () => {
  const projectTabs=tabs(); let written='', options=null;
  const handle={name:'Chosen.json',async createWritable(){return {async write(t){written=t;},async close(){},async abort(){}};}};
  globalThis.window={showSaveFilePicker:async(o)=>{options=o;return handle;}};
  const types=[{description:'EVLM',accept:{'text/plain':['.evlm']}},{description:'JSON',accept:{'application/json':['.json']}}];
  try {
    const ok=await saveCanvasProject({text:(name)=>`saved as ${name}`,extension:'evlm',mime:'text/plain',types,projectTabs,getLang:()=> 'en',asNew:true});
    assert.equal(ok,true); assert.equal(written,'saved as Chosen.json'); assert.deepEqual(options.types,types); assert.equal(options.suggestedName,'Original.evlm');
    assert.equal(projectTabs.activeName,'Chosen');
  } finally {delete globalThis.window;}
});
