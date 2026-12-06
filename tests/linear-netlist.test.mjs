import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parseLinearNetlist,assembleParsedLinearNetlist,assembleLinearNetlist,solveLinearDC,LINEAR_NETLIST_LIMITS} from '../assets/js/circuits/linear-netlist.js';
import {PRESETS,solveNodalCircuit} from '../simulators/electrical-circuits/nodal-analysis/model.js';
const close=(a,b,tol=1e-11)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
const voltage=(r,node)=>r.nodes.find(n=>n.name===node).voltage;
function dense(A){const out=Array.from({length:A.rows},()=>Array(A.cols).fill(0));for(let j=0;j<A.cols;j++)for(let p=A.colPtr[j];p<A.colPtr[j+1];p++)out[A.rowIndex[p]][j]=A.values[p];return out;}
test('real numeric netlist: divider, suffixes, signs, KCL, source constraints and power',()=>{
  const r=solveLinearDC('divider\nV1 IN 0 DC 10\nR1 in OUT 1k ; resistor\nR2 out 0 1K\n.op\n.end');
  close(voltage(r,'in'),10);close(voltage(r,'out'),5);close(r.components[0].current,-.005);
  close(r.maxKclResidual,0);close(r.powerBalanceError,0);close(r.maxVoltageConstraintResidual,0);
  close(voltage(solveLinearDC('I1 0 a -1m\nR1 a 0 1k',{firstLineIsTitle:false}),'a'),-1);
});
test('existing nodal presets remain equivalent without migrating their dense solver',()=>{
  for(const preset of PRESETS){
    const text=['reference',...preset.components.map(c=>`${c.id} ${c.from} ${c.to} ${c.value}`),'.end'].join('\n');
    const expected=solveNodalCircuit(preset),actual=solveLinearDC(text);
    for(const {name,voltage:v} of actual.nodes)close(v,expected.nodeVoltages[Number(name)],1e-9);
    assert.ok(actual.maxKclResidual<1e-10);assert.ok(Math.abs(actual.powerBalanceError)<1e-9);
  }
});
test('upstream RLC stamps preserve C xdot + G x = b; capacitor open, inductor short at DC',()=>{
  const rc='RC\nV1 in 0 5\nR1 in out 1k\nC1 out 0 1u\n.end',s=assembleLinearNetlist(rc),r=solveLinearDC(rc);
  close(voltage(r,'out'),5);close(r.components[2].current,0);close(dense(s.C)[1][1],1e-6,1e-20);
  const rl='RL\nV1 in 0 5\nR1 in out 1k\nL1 out 0 1m\n.end',l=solveLinearDC(rl);
  close(voltage(l,'out'),0);close(l.components[2].current,.005);close(dense(l.system.C).at(-1).at(-1),-.001);
  close(l.maxKclResidual,0);close(l.powerBalanceError,0);
});
test('shared source stamp extraction preserves legacy signed-zero source RHS',()=>{
  const r=solveNodalCircuit({nodeCount:2,components:[{id:'V1',type:'V',from:1,to:0,value:-0},
    {id:'R1',type:'R',from:1,to:2,value:1000},{id:'R2',type:'R',from:2,to:0,value:1000}]});
  assert.ok(Object.is(r.matrix.b.at(-1),-0));
});
test('tokenizer continuation, case folding and SPICE numeric conventions are explicit',()=>{
  const f=parseLinearNetlist('title\nV1 a 0\n+ DC 1\nR1 a 0 1M\nC1 a 0 2µ\n.end');
  close(f.components[1].value,.001);close(f.components[2].value,2e-6,1e-20);
  close(parseLinearNetlist('R a 0 1MEG',{firstLineIsTitle:false}).components[0].value,1e6);
  assert.throws(()=>parseLinearNetlist('R a 0 1μ',{firstLineIsTitle:false}),{code:'PARSE_ERROR'});
});
test('SPICE identifiers may contain plus and minus signs',()=>{
  const parsed=parseLinearNetlist('signed identifiers\nV1 VC+ 0 1\nGVO+ OUT+ OUT- VC+ 0 1\nR1 OUT+ OUT- 1k');
  assert.ok(parsed.nodes.includes('vc+'));assert.ok(parsed.nodes.includes('out+'));assert.ok(parsed.nodes.includes('out-'));
  assert.ok(parsed.components.some(c=>c.name==='GVO+'));
});
test('unsupported SPICE commands and expressions are rejected before execution or file access',()=>{
  for(const card of ['.include model.lib','.lib file','.control','.tran 1u 1m','.ac dec 10 1 1k',
    '.model D1 D','D1 a 0 D','X1 a 0 sub','B1 a 0 V={process.exit()}',
    'E1 a 0 POLY(1) b 0 1 2','V1 a 0 PULSE(0 1 0 1n 1n 1m 2m)',
    'R1 a 0 {1+2}','R1 a 0 1,000','R1 a 0 1k temp=50'])assert.throws(()=>parseLinearNetlist('title\n'+card));
  assert.throws(()=>parseLinearNetlist('title\n.end\nR1 a 0 1k'),{code:'NETLIST_UNSUPPORTED'});
});
test('invalid, singular and resource-limited systems fail explicitly',()=>{
  for(const text of ['title','title\nR1 a a 1','title\nR1 a 0 0','title\nR1 a 0 -1',
    'title\nR1 a 0 1\nr1 a 0 2','title\n+ 1'])assert.throws(()=>parseLinearNetlist(text));
  assert.throws(()=>solveLinearDC('floating\nR1 a b 1k'),{code:'SINGULAR_MATRIX'});
  assert.throws(()=>solveLinearDC('inconsistent\nV1 a 0 1\nV2 a 0 2'),{code:'SINGULAR_MATRIX'});
  assert.throws(()=>parseLinearNetlist('x'.repeat(LINEAR_NETLIST_LIMITS.maxCharacters+1)),{code:'NETLIST_LIMIT'});
  assert.throws(()=>parseLinearNetlist(['title',...Array.from({length:1025},(_,i)=>`R${i} n${i} 0 1k`)].join('\n')),{code:'NETLIST_LIMIT'});
});
test('assembly and repeated results own all buffers',()=>{
  const text='title\nV1 a 0 1\nR1 a 0 1k',a=assembleLinearNetlist(text),b=assembleLinearNetlist(text);
  a.G.values.fill(0);a.C.values.fill(9);a.b.fill(0);
  assert.deepEqual(b,assembleLinearNetlist(text));close(voltage(solveLinearDC(text),'a'),1);
});
test('nonlinear adapters can reserve zero-valued CSC Jacobian entries',()=>{
  const parsed=parseLinearNetlist('pattern\nV1 a 0 1\nR1 a 0 1k\nE1 out 0 0 0 0\nR2 out 0 1k');
  const sys=assembleParsedLinearNetlist(parsed,{structuralEntries:[[1,0],[2,0]]});
  const at=(row,col)=>{for(let p=sys.G.colPtr[col];p<sys.G.colPtr[col+1];p++)if(sys.G.rowIndex[p]===row)return p;return -1;};
  assert.notEqual(at(1,0),-1);assert.notEqual(at(2,0),-1);
  assert.equal(sys.G.values[at(1,0)],0);
  assert.throws(()=>assembleParsedLinearNetlist(parsed,{structuralEntries:[[sys.G.rows,0]]}),{code:'PARSE_ERROR'});
});
test('DC topology rejects floating rounding artifacts and ideal loops, without restricting dynamic assembly',()=>{
  // Before preflight, LU could accept this floating island at round-off pivots.
  const floating='floating island\nR0 d 0 1\nR1 a b 1\nR2 b c 3\nR3 c a 7';
  assert.doesNotThrow(()=>assembleLinearNetlist(floating));
  assert.throws(()=>solveLinearDC(floating),{code:'SINGULAR_MATRIX'});
  assert.throws(()=>solveLinearDC('C only\nC1 a 0 1u'),{code:'SINGULAR_MATRIX'});
  assert.throws(()=>solveLinearDC('I is not a reference\nI1 0 a 1\nR1 a b 3'),{code:'SINGULAR_MATRIX'});
  for(const last of ['V3 a c 3','L3 a c 1m'])assert.throws(()=>solveLinearDC('ideal loop\nV1 a 0 1\nV2 c 0 1\n'+last),{code:'SINGULAR_MATRIX'});
});
test('MIT foundation sources and emissions remain pinned, without blocked noise/BSIM modules',async()=>{
  const root=new URL('../assets/vendor/spice-ts/solver/',import.meta.url),p=JSON.parse(await readFile(new URL('FOUNDATION.json',root),'utf8'));
  const sha=b=>createHash('sha256').update(b).digest('hex');
  assert.equal(sha(await readFile(new URL('UPSTREAM.json',root))),p.baseSha256);
  for(const f of p.files){assert.equal(sha(await readFile(new URL('source/'+f.path,root))),f.sha256);assert.equal(f.license,'MIT');}
  for(const f of p.emitted){assert.equal(sha(await readFile(new URL('dist/'+f.path,root))),f.sha256);assert.doesNotMatch(f.path,/bsim|noise|circuit\.js|index\.js/);}
});
