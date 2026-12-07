import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBehavioralExpression as parse} from '../assets/js/circuits/behavioral-expression.js';

const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const evaluate=(s,values={},options)=>parse(s,options).evaluate(name=>values[name]);

test('SPICE numeric suffixes, operators, precedence and fixed temperature',()=>{
  near(evaluate('{1k + 3 * 2^3 - TEMP}',{}, {temperatureC:25}).value,999);
  near(evaluate('2^3^2').value,512);
  near(evaluate('-2^2').value,-4);
  near(evaluate('PWR(-3,2)').value,9);
  assert.throws(()=>parse('TEMP',{parameters:{temp:25}}),/reserved/i);
  assert.throws(()=>parse('1',{temperatureC:Infinity}),/finite/i);
});

test('voltage names are case insensitive; repeated nodes and ground cancel',()=>{
  const e=parse('V(VC+, VC-) + V(vc+,0) - V(VC-,VC-)');
  assert.deepEqual(e.nodes,['vc+','vc-']);
  const result=e.evaluate(n=>({'vc+':3,'vc-':1})[n]);
  near(result.value,5);near(result.derivatives.get('vc+'),2);near(result.derivatives.get('vc-'),-1);
  assert.deepEqual([...parse('V(0)').evaluate(()=>{throw Error('ground lookup');}).derivatives],[]);
});

test('conditional evaluates only active branch and boolean operators return 0 or 1',()=>{
  const expr=parse('IF((V(A)>2 | V(B)<=0) & !0, V(A), 1/V(C))');
  const active=expr.evaluate(n=>({a:3,b:1,c:0})[n]);
  near(active.value,3);near(active.derivatives.get('a'),1);near(active.derivatives.get('c'),0);
  assert.equal(evaluate('1=1 & 2!=3 & 3>=3 & 2<4').value,1);
  assert.equal(evaluate('0 & (1/0)').value,0);
  assert.equal(evaluate('1 | (1/0)').value,1);
});

test('LIMIT differentiates active value and moving bounds',()=>{
  const f=parse('LIMIT(2*V(x), V(lo), V(hi))');
  for(const [x,lo,hi,answer,derivatives] of [[1,3,8,3,[0,1,0]],[2,1,8,4,[2,0,0]],[5,1,8,8,[0,0,1]]]){
    const r=f.evaluate(n=>({x,lo,hi})[n]);near(r.value,answer);
    for(const [i,k] of ['x','lo','hi'].entries())near(r.derivatives.get(k),derivatives[i]);
  }
  near(evaluate('LIMIT(4,5,0)').value,4);
  near(evaluate('LIMIT(6,5,0)').value,5);
  near(evaluate('LIMIT(-1,5,0)').value,0);
});

test('ABS and SGN follow SPICE values and define a zero derivative at their discontinuities',()=>{
  for(const [x,absValue,sign] of [[-2,2,-1],[0,0,0],[3,3,1]]){
    const a=parse('ABS(V(x))').evaluate(()=>x),s=parse('SGN(V(x))').evaluate(()=>x);
    near(a.value,absValue);near(a.derivatives.get('x'),Math.sign(x));
    near(s.value,sign);near(s.derivatives.get('x'),0);
  }
});

test('TABLE clamps outside its range, linearly interpolates inside, and supplies the local slope',()=>{
  const f=parse('TABLE(V(x),-1,-2,0,0,2,1)');
  for(const [x,value,slope] of [[-3,-2,0],[-1,-2,0],[-.5,-1,2],[0,0,2],[1,.5,.5],[2,1,0],[3,1,0]]){
    const r=f.evaluate(()=>x);near(r.value,value);near(r.derivatives.get('x'),slope);
  }
  assert.throws(()=>parse('TABLE(V(x),0,0,0,1)').evaluate(()=>0),/strictly increasing/i);
  assert.throws(()=>parse('TABLE(V(x),0,0,V(y),1)').evaluate(()=>0),/constants/i);
});

test('derivatives agree with central differences for multivariable expressions',()=>{
  const source='LIMIT((V(a,b)*V(c)+PWR(V(b),2))/(2+V(c)),V(lo),V(hi))';
  const f=parse(source),v={a:2.3,b:-0.7,c:1.4,lo:-10,hi:10},r=f.evaluate(n=>v[n]);
  for(const node of f.nodes){
    const h=1e-6,plus={...v,[node]:v[node]+h},minus={...v,[node]:v[node]-h};
    const numerical=(f.evaluate(n=>plus[n]).value-f.evaluate(n=>minus[n]).value)/(2*h);
    near(r.derivatives.get(node),numerical,1e-6);
  }
});

test('parameter scope is immutable and malformed or nonfinite expressions fail',()=>{
  const p={gain:2};const f=parse('gain*V(1)+TEMP',{parameters:p});p.gain=10;
  near(f.evaluate(()=>3).value,33);
  for(const text of ['', 'V()', 'V(a,b,c)', 'V(a)/0', 'other(1)', 'x+1', '1+', '1e999', 'PWR(0,-1)', '2;alert(1)']){
    assert.throws(()=>parse(text).evaluate(()=>1),undefined,text);
  }
  assert.throws(()=>parse('1',{parameters:{bad:NaN}}),/finite/i);
  assert.throws(()=>parse('V(a)').evaluate(()=>Infinity),/finite/i);
  assert.throws(()=>parse('V(a)').evaluate(null),/function/i);
  assert.throws(()=>parse('constructor(1)'),/unsupported function/i);
  near(evaluate('V(a)^0',{a:0}).derivatives.get('a'),0);
  assert.throws(()=>parse('('.repeat(200)+'1'+')'.repeat(200)),/nesting/i);
});
