import test from 'node:test';
import assert from 'node:assert/strict';
import {netlistLines} from '../assets/js/editor/domains/analog.js';
import {evalWaveform, parseTransientNetlist, solveLinearTransient} from '../assets/js/circuits/linear-transient.js';
import {solveNonlinearTransient} from '../assets/js/circuits/nonlinear-transient.js';

const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-11,`${actual} != ${expected}`);
const wave=(phase,td)=>({kind:'SIN',vo:1,va:2,freq:10,td,theta:0,phase});

test('SIN: convenção de fase nos limites de td e no início',()=>{
  for(const phase of [0,90,-90]){
    const w=wave(phase,0.1), epsilon=1e-9;
    const initial=1+2*Math.sin(phase*Math.PI/180);
    near(evalWaveform(w,0),initial);
    near(evalWaveform(w,w.td-epsilon),initial);
    near(evalWaveform(w,w.td),initial);
    near(evalWaveform(w,w.td+epsilon),1+2*Math.sin(2*Math.PI*10*epsilon+phase*Math.PI/180));
    near(evalWaveform(wave(phase,0),0),initial);
    near(evalWaveform(wave(phase,0),epsilon),1+2*Math.sin(2*Math.PI*10*epsilon+phase*Math.PI/180));
  }
});

test('SIN: transiente usa a mesma convenção com e sem UIC',()=>{
  for(const phase of [0,90,-90]) for(const td of [0,0.1]) for(const uic of [false,true]){
    const net=`phase\nV1 n 0 SIN(1 2 10 ${td} 0 ${phase})\nR1 n 0 1k\n.tran 0.001 0.12 0 0.001${uic?' UIC':''}\n.end`;
    const result=solveLinearTransient(net);
    assert.equal(result.converged,true,result.reason);
    near(result.time[0],0); near(result.nodeVoltages.n[0],1+2*Math.sin(phase*Math.PI/180));
    if(td) assert.ok(result.time.includes(td),'td deve ser um breakpoint');
    let before=false,after=false;
    result.time.forEach((t,i)=>{
      near(result.nodeVoltages.n[i],evalWaveform(wave(phase,td),t));
      if(t<td)before=true;
      if(t>td)after=true;
    });
    assert.ok(after); if(td)assert.ok(before);
  }
});

test('SIN: estado inicial do capacitor acompanha UIC e ponto de operação',()=>{
  for(const phase of [0,90,-90]) for(const td of [0,0.1]) for(const uic of [false,true]){
    const net=`phase RC\nV1 n 0 SIN(1 2 10 ${td} 0 ${phase})\nR1 n out 1k\nC1 out 0 1u IC=0\n.tran 0.001 0.12 0 0.001${uic?' UIC':''}\n.end`;
    const result=solveLinearTransient(net);
    assert.equal(result.converged,true,result.reason);
    const initial=1+2*Math.sin(phase*Math.PI/180);
    near(result.nodeVoltages.n[0],initial);
    near(result.nodeVoltages.out[0],uic?0:initial);
  }
});


test('SIN em fonte de corrente e no transiente não linear',()=>{
  for(const solve of [solveLinearTransient,solveNonlinearTransient]) for(const phase of [0,90,-90]) for(const uic of [false,true]){
    const net=`phase current\nI1 n 0 SIN(0.001 0.002 10 0.1 0 ${phase})\nR1 n 0 1k\n.tran 0.001 0.12 0 0.001${uic?' UIC':''}\n.end`;
    const result=solve(net);
    assert.equal(result.converged,true,result.reason);
    const w={...wave(phase,0.1),vo:0.001,va:0.002};
    result.time.forEach((t,i)=>near(result.nodeVoltages.n[i],-1000*evalWaveform(w,t)));
  }
});

test('SIN inicializa o ponto de operação não linear com diodo, inclusive em UIC',()=>{
  for(const phase of [0,90,-90]) for(const uic of [false,true]){
    const net=`phase diode\nV1 n 0 SIN(1 2 10 0.1 0 ${phase})\nR1 n out 1k\nD1 out 0 diode\n.model diode D(IS=1e-12)\n.tran 0.001 0.12 0 0.001${uic?' UIC':''}\n.end`;
    const result=solveNonlinearTransient(net);
    assert.equal(result.converged,true,result.reason);
    near(result.nodeVoltages.n[0],1+2*Math.sin(phase*Math.PI/180));
    result.time.forEach((t,i)=>near(result.nodeVoltages.n[i],evalWaveform(wave(phase,0.1),t)));
  }
});

test('editor Spice: ponto de operação e início do transitório usam a mesma fase de V e I', () => {
  for (const [type, name] of [['vsource', 'V1'], ['isource', 'I1']]) {
    for (const [phase, expected] of [[-90, -1], [0, 1], [90, 3]]) {
      const params = {mode: 'sin', vo: 1, va: 2, freq: 10, td: 0.1, theta: 2, phase};
      const card = analysis => netlistLines(type, name, ['n', '0'], params, {analysis})[0];
      assert.equal(card('op'), `${name} n 0 DC ${expected}`);
      const net = `SIN\n${card('tran')}\nR1 n 0 1k\n.tran 1m 120m\n.end`;
      const {wave} = parseTransientNetlist(net).sources[0];
      near(evalWaveform(wave, 0), expected);
      near(evalWaveform(wave, wave.td), expected);
    }
  }
});
