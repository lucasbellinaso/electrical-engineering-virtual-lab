import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import { conflictingFile } from '../assets/js/script/translate/protected-names.js';
import { linkExternalFiles } from '../assets/js/script/translate/external-files.js';
test('protected filenames and data names',()=>{assert.equal(conflictingFile('sin.m'),true);assert.equal(conflictingFile('plot.evls'),true);assert.equal(conflictingFile('sin.csv'),false);});
for(const mode of ['debug','fast']) {
 test(mode+' protects native names',()=>{assert.equal(translate('sin=3;', {mode}).errors[0].code,'protectedName');assert.ok(translate('i=3;', {mode}).ok);});
 test(mode+' links external script and function',()=>{const result=translate('setup\ny=twice(x);',{mode,externalFiles:{'setup.m':'x=3;','twice.m':'function y=twice(x)\ny=2*x;\nend'}});assert.ok(result.ok,JSON.stringify(result.errors));});
}
test('script cycle rejected',()=>assert.throws(()=>linkExternalFiles('a',{'a.m':'b','b.m':'a'})));

test('subdirectory functions and duplicate source names',()=>{
  assert.ok(translate('x=twice(2);',{externalFiles:{'sub/twice.m':'function y=twice(x)\ny=2*x;\nend'}}).ok);
  assert.equal(translate('x=twice(2);',{externalFiles:{'sub/twice.m':'','twice.evls':''}}).ok,false);
});

import { runScript } from './helpers/run-script.mjs';
for(const mode of ['debug','fast']){
  test(mode+' executes external scripts in loops and functions in caller scope',async()=>{
    const result=await runScript('x=0;\nfor k=1:3\n if k>1\n  increment;\n end\nend\ny=compute(10);',{mode,externalFiles:{'sub/increment.m':'x=x+1;','compute.m':'function y=compute(x)\nincrement;\ny=x;\nend'}});
    assert.equal(result.error,null,JSON.stringify(result.error));
    assert.equal(result.env.x,2);
    assert.equal(result.env.y,11);
  });
  test(mode+' protects uncalled external function names',()=>{
    const t=translate('compute=3;',{mode,externalFiles:{'compute.m':'function y=compute(x)\ny=x;\nend'}});
    assert.equal(t.errors[0].code,'protectedName');
  });
}

import {mapSourceBreakpoints,sourceLocation} from '../assets/js/source-map.js';
test('source provenance preserves original lines for nested and repeated scripts',()=>{
 const t=translate('x=0;\ninc;\ninc;\ny=x;',{externalFiles:{'sub/inc.m':'x=x+1;\nx=x+2;'}});
 assert.ok(t.ok,JSON.stringify(t.errors));
 const locations=t.executableLines.map(n=>sourceLocation(t.sourceLines,n));
 assert.equal(locations.filter(x=>x?.file==='sub/inc.m'&&x.line===1).length,2);
 assert.ok(locations.some(x=>x?.file===''&&x.line===4));
 assert.equal(mapSourceBreakpoints(t.sourceLines,t.executableLines,[{file:'sub/inc.m',line:1}]).length,2);
});

test('breakpoint updates resolve only within the requested source file',async()=>{
 const {resolveSourceBreakpoints}=await import('../assets/js/source-map.js');
 const lines=[null,{file:'',line:1},{file:'sub/f.m',line:2},{file:'sub/f.m',line:4},{file:'',line:5},{file:'sub/f.m',line:2}];
 const requests=[1,{file:'sub/f.m',line:1},{file:'sub/f.m',line:5}];
 assert.deepEqual(resolveSourceBreakpoints(lines,[1,2,3,4,5],requests),[
  {file:'',line:1,resolved:1,generated:[1]},
  {file:'sub/f.m',line:1,resolved:2,generated:[2,5]},
  {file:'sub/f.m',line:5,resolved:null,generated:[]}
 ]);
 assert.deepEqual(mapSourceBreakpoints(null,[1,2],[1,{file:'sub/f.m',line:2}]),[1]);
});

for(const mode of ['debug','fast']){
 test(mode+' private helpers with identical names remain isolated',async()=>{
  const files={
   'first.m':'function y=first(x)\ny=helper(x);\nend\nfunction y=helper(x)\ny=x+1;\nend',
   'sub/second.m':'function y=second(x)\nh=@helper;\ny=h(x);\nend\nfunction y=helper(x)\ny=2*x;\nend'
  };
  const result=await runScript('a=first(3);\nb=second(3);',{mode,externalFiles:files});
  assert.equal(result.error,null,JSON.stringify(result.error));
  assert.equal(result.env.a,4);assert.equal(result.env.b,6);
  const hidden=await runScript('a=first(3);\nb=helper(3);',{mode,externalFiles:files});
  assert.notEqual(hidden.error,null);
 });
 test(mode+' private helper names cannot bind variables in their file',()=>{
  const t=translate('a=first(3);',{mode,externalFiles:{'first.m':'function y=first(x)\nhelper=2;\ny=x;\nend\nfunction y=helper(x)\ny=x;\nend'}});
  assert.equal(t.errors[0].code,'protectedName');
 });
}

for(const mode of ['debug','fast']){
 test(mode+' external script return exits only the called script even in nested loops',async()=>{
  const result=await runScript('x=0;\nfor k=1:2\n setup;\n x=x+10;\nend',{mode,externalFiles:{'setup.m':'for j=1:3\n x=x+1;\n return;\nend\nx=999;'}});
  assert.equal(result.error,null,JSON.stringify(result.error));assert.equal(result.env.x,22);
 });
 test(mode+' repeated scripts share their own private helpers without name conflicts',async()=>{
  const result=await runScript('x=0;\nsetup;\nsetup;\nother;\ny=x;',{mode,externalFiles:{
    'setup.m':'x=helper(x);\nfunction y=helper(x)\ny=x+1;\nend',
    'other.m':'x=helper(x);\nfunction y=helper(x)\ny=x*3;\nend'
  }});
  assert.equal(result.error,null,JSON.stringify(result.error));assert.equal(result.env.y,6);
 });
}

for(const mode of ['debug','fast'])test(mode+' protects all predefined constants except i and j',()=>{
 for(const name of ['pi','π','eps','Inf','NaN','inf','nan','true','false','ans','nargin','nargout']){
  for(const source of [name+'=2;', 'function y=f('+name+')\ny=2;\nend', 'for '+name+'=1:2\nend']){
   const t=translate(source,{mode});assert.equal(t.ok,false,source);
  }
 }
 assert.ok(translate('i=2;j=3;disp(i+j);',{mode}).ok);
 assert.ok(translate('2+3;disp(ans);',{mode}).ok);
});

for(const mode of ['debug','fast'])test(mode+' rejects functions named after protected implicit arguments',()=>{
 for(const name of ['nargin','nargout','ans'])assert.equal(translate('function y='+name+'(x)\ny=x;\nend',{mode}).ok,false);
});
