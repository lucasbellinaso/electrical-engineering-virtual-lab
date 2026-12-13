import test from 'node:test';
import assert from 'node:assert/strict';
import {evalWaveform, solveLinearTransient} from '../assets/js/circuits/linear-transient.js';

const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-11,`${actual} != ${expected}`);
const wave=(phase,td)=>({kind:'SIN',vo:1,va:2,freq:10,td,theta:0,phase});

test('SIN: convenção de fase nos limites de td e no início',()=>{
  for(const phase of [0,90,-90]){
    const w=wave(phase,0.1), epsilon=1e-9;
    near(evalWaveform(w,0),1);
    near(evalWaveform(w,w.td-epsilon),1);
    near(evalWaveform(w,w.td),1);
    near(evalWaveform(w,w.td+epsilon),1+2*Math.sin(2*Math.PI*10*epsilon+phase*Math.PI/180));
    near(evalWaveform(wave(phase,0),0),1);
    near(evalWaveform(wave(phase,0),epsilon),1+2*Math.sin(2*Math.PI*10*epsilon+phase*Math.PI/180));
  }
});

test('SIN: transiente usa a mesma convenção com e sem UIC',()=>{
  for(const phase of [0,90,-90]) for(const td of [0,0.1]) for(const uic of [false,true]){
    const net=`phase\nV1 n 0 SIN(1 2 10 ${td} 0 ${phase})\nR1 n 0 1k\n.tran 0.001 0.12 0 0.001${uic?' UIC':''}\n.end`;
    const result=solveLinearTransient(net);
    assert.equal(result.converged,true,result.reason);
    near(result.time[0],0); near(result.nodeVoltages.n[0],1);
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
    near(result.nodeVoltages.n[0],1);
    near(result.nodeVoltages.out[0],uic?0:1);
  }
});
