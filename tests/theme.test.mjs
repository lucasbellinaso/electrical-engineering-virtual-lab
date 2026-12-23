import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=(await readFile(new URL('../assets/js/common.js',import.meta.url),'utf8')).replace(/^import .*;$/gm,'').replaceAll('export ','').replaceAll('import.meta.url',"'https://example.test/EEVL/assets/js/common.js'");
function page({saved='auto',dark=false,blocked=false}={}){
 const events={},changes={},root={dataset:{}},system={matches:dark,addEventListener(type,fn){changes[type]=fn;}};
 let stored=saved;
 const picker={value:'',addEventListener(type,fn){events['picker:'+type]=fn;}};
 const context={lessonView:null,URL,matchMedia:()=>system,document:{documentElement:root,querySelector:()=>picker},window:{addEventListener(type,fn){events[type]=fn;}},storage:{get(){return blocked?null:stored;},set(key,value){if(!blocked)stored=value;}}};
 runInNewContext(source+'\nsetupTheme();',context);
 return {root,picker,get saved(){return stored;},choose(value){picker.value=value;events['picker:change']({target:picker});},system(dark){system.matches=dark;changes.change();},otherTab(value){stored=value;events.storage({key:'eevl-theme'});}};
}
test('shared theme selector persists explicit light/dark and follows system changes only in automatic mode',()=>{
 const p=page({dark:true});assert.equal(p.root.dataset.theme,'dark');assert.equal(p.picker.value,'auto');
 p.choose('light');p.system(true);assert.equal(p.root.dataset.theme,'light');assert.equal(p.saved,'light');
 const reloaded=page({saved:p.saved,dark:true});assert.equal(reloaded.root.dataset.theme,'light');assert.equal(reloaded.picker.value,'light');
 p.choose('dark');p.system(false);assert.equal(p.root.dataset.theme,'dark');
 p.choose('auto');assert.equal(p.root.dataset.theme,'light');p.system(true);assert.equal(p.root.dataset.theme,'dark');
 p.otherTab('light');assert.equal(p.picker.value,'light');assert.equal(p.root.dataset.theme,'light');
 p.otherTab(null);assert.equal(p.picker.value,'auto');assert.equal(p.root.dataset.theme,'dark');
});
test('invalid or blocked theme storage still allows selection without persistence',()=>{
 const invalid=page({saved:'unknown'});assert.equal(invalid.picker.value,'auto');
 const p=page({blocked:true});p.choose('dark');assert.equal(p.root.dataset.theme,'dark');assert.equal(p.saved,'auto');
});
