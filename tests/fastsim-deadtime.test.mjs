import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BLOCKS} from '../assets/js/fastsim/blocks.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {FASTSIM_CATEGORIES, getSpec} from '../assets/js/editor/domains/fastsim.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'fastsim-pairs-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive:true, force:true}));

test('logic palette, compatible PWM default and invalid timing parameters', () => {
  assert.ok(FASTSIM_CATEGORIES.find(c => c.id === 'logic').types.includes('deadtime'));
  for (const type of ['deadtime', 'pwm']) {
    const spec = getSpec(type, {});
    assert.equal(spec.params.timingMode.default, 'dead');
    assert.deepEqual(spec.params.timingMode.options, ['dead','overlap']);
    for (const p of [{deadTime:-1}, {deadTime:Infinity}, {timingMode:'other'}])
      assert.throws(() => BLOCKS[type].init(p, {id:'X', outW:[1,1], dt:1}));
  }
});

for (const timingMode of ['dead', 'overlap']) {
  const overlap = timingMode === 'overlap';
  test(timingMode + ': vector commands, dry evaluation, reversal and zero delay', () => {
    const block = BLOCKS.deadtime, c = {id:'X', outW:[2,2], dt:1};
    const s = block.init({timingMode, deadTime:2}, c);
    const out = [[],[]], both = overlap ? [[1,1],[1,1]] : [[0,0],[0,0]];
    const put = (t, u, dry=false) => block.output(s, [u], out, {...c, t, dry});
    put(0,[0,1]);
    assert.deepEqual(out, [[0,1],[1,0]]);
    put(1,[1,0],true);
    assert.deepEqual([...s.raw], [0,1]);
    put(2,[1,0]);
    assert.deepEqual(out, both);
    put(3,[0,1]);
    put(4,[0,1]);
    assert.deepEqual(out, both);
    put(5,[0,1]);
    assert.deepEqual(out, [[0,1],[1,0]]);
    const zero = block.init({timingMode, deadTime:0}, c);
    for (const u of [[1,1],[0,1],[1,0]]) {
      block.output(zero,[u],out,{...c,t:0});
      assert.deepEqual(out, [u, u.map(x => 1-x)]);
    }
  });

  test(timingMode + ': both PWM edges in one step, including an exact deadline tie', () => {
    const c = {id:'X', t:0, dt:1, outW:[1,1]};
    const events = td => {
      const s = BLOCKS.pwm.init({timingMode,deadTime:td},c);
      const samples = [0, 1, 0].map((x,k) => ({tau:k/2, ins:[[x],[0.5]]}));
      BLOCKS.pwm.output(s,samples[0].ins,[[],[]],c);
      const rows = [];
      BLOCKS.pwm.events(s,samples,c,(p,i,t,v) => rows.push([p,t,v]));
      return rows;
    };
    const p = +!overlap, v = +overlap;
    assert.deepEqual(events(0.125), [[p,.25,v],[1-p,.375,1-v],[1-p,.75,v],[p,.875,1-v]]);
    assert.deepEqual(events(.5), [[p,.25,v]]);
    assert.deepEqual(events(.6), [[p,.25,v]]);
  });

  for (const standalone of [true,false]) test(timingMode + ': electrical edges between ticks, ' + (standalone ? 'SR + deadtime' : 'internal PWM'), async () => {
    const T = 1e-5, td = T * .037, timing = {timingMode,deadTime:td};
    const components = [
      C('G','ground',{p:'0'}), C('V','vdc',{p:'in',n:'0'},{V:1}),
      C('A','constant',{y:'a'},{value:0.25}), C('B','constant',{y:'b'},{value:0.75}),
      C('P','probe',{u:'g'},{name:'command'}),
    ];
    for (const x of ['g','gn']) components.push(
      C('S'+x,'switch',{p:'in',n:x+'o',g:x},{Ron:1e-6,Roff:1e9}),
      C('R'+x,'resistor',{p:x+'o',n:'0'},{R:10}),
      C('VM'+x,'voltmeter',{p:x+'o',n:'0',v:'vm'+x},{analysisMean:true,analysisPeriod:String(T)}));
    if (standalone) components.push(
      C('Saw','carrier',{y:'ramp'},{f:1/T,min:0,max:1,duty:1}),
      C('Set','compare',{a:'ramp',b:'a',y:'s'},{op:'>='}),
      C('Reset','compare',{a:'ramp',b:'b',y:'r'},{op:'>='}),
      C('L','latch',{s:'s',r:'r',q:'q',qn:'qn'},{priority:'reset'}),
      C('DT','deadtime',{u:'q',g:'g',gn:'gn'},timing));
    else components.push(C('PWM','pwm',{m:'a',m2:'b',g:'g',gn:'gn',g2:'g2',g2n:'g2n'},
      {n:2,carrier:'sawtooth',f:1/T,min:0,max:1,...timing}));
    const {signals} = await runModel({format:'eevl-fastsim-model',version:1,name:'pair',netlist:{components},
      simulation:{tStop:8*T,dt:T/17,switchingEvents:true,eventQuant:1/256}}, {}, {loader});
    const means = Object.entries(signals).filter(([k]) => k.endsWith('_mean'));
    assert.equal(means.length,2);
    for (const [name,values] of means) {
      const duty = standalone ? .5 : name.includes('VMgn') ? .75 : .25;
      for (const v of values.slice(-4)) assert.ok(Math.abs(v - duty - (overlap ? td : -td)/T) < .0005, name+' '+v);
    }
  });
}
