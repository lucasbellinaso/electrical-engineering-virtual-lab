import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBehavioralExpression as parse} from '../assets/js/circuits/behavioral-expression.js';
import { nearRel12 as near } from './helpers/harness.mjs';

const relNear=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol*Math.abs(b),`${a} != ${b} (relative ${tol})`);
const evaluate=(s,values={},options)=>parse(s,options).evaluate(name=>values[name]);
// Central difference of the expression value with respect to one node voltage.
const numeric=(source,values,node,h=1e-6)=>{
  const f=parse(source),valueAt=v=>f.evaluate(n=>v[n]).value;
  return (valueAt({...values,[node]:values[node]+h})-valueAt({...values,[node]:values[node]-h}))/(2*h);
};

const unary=[
  ['SQRT',Math.sqrt,[0.5,2.5,9]],
  ['SIN',Math.sin,[0.7,-2.2]],
  ['COS',Math.cos,[0.4,2.9]],
  ['TAN',Math.tan,[0.5,-1.1]],
  ['ASIN',Math.asin,[0.3,-0.8]],
  ['ACOS',Math.acos,[0.3,-0.8]],
  ['ATAN',Math.atan,[0.5,-3]],
  ['SINH',Math.sinh,[0.6,-1.5]],
  ['COSH',Math.cosh,[0.6,-1.5]],
  ['TANH',Math.tanh,[0.4,-1.2]],
  ['EXP',Math.exp,[0.5,-2]],
  ['LN',Math.log,[0.5,7]],
  ['LOG',Math.log,[0.5,7]],
  ['LOG10',Math.log10,[0.5,7]],
];

test('unary math functions return Math values for constants and voltages, case-insensitively',()=>{
  for(const [name,f,points] of unary){
    for(const x of points){
      near(evaluate(`${name}(V(x))`,{x}).value,f(x));
      near(evaluate(`${name.toLowerCase()}(${x})`).value,f(x));
    }
  }
  near(evaluate('SQRT(4)').value,2);
  near(evaluate('ASIN(1)').value,Math.PI/2);
  near(evaluate('ACOS(-1)').value,Math.PI);
  near(evaluate('SQRT(0)').value,0);
});

test('unary math derivatives agree with central differences (relative tolerance 1e-6)',()=>{
  for(const [name,,points] of unary){
    const source=`${name}(V(x))`;
    for(const x of points){
      const values={x},r=parse(source).evaluate(n=>values[n]);
      relNear(r.derivatives.get('x'),numeric(source,values,'x'),1e-6);
    }
  }
});

test('ATAN2 values and analytic partial derivatives match Math.atan2 and central differences',()=>{
  const source='ATAN2(V(y),V(x))';
  for(const [y,x] of [[1,2],[-3,0.5],[0.4,-1.7]]){
    const values={x,y},r=parse(source).evaluate(n=>values[n]);
    near(r.value,Math.atan2(y,x));
    near(r.derivatives.get('y'),x/(x*x+y*y));
    near(r.derivatives.get('x'),-y/(x*x+y*y));
    relNear(r.derivatives.get('y'),numeric(source,values,'y'));
    relNear(r.derivatives.get('x'),numeric(source,values,'x'));
  }
  near(evaluate('ATAN2(1,1)').value,Math.PI/4);
});

test('MIN and MAX select a branch, carry its derivative, and take the first argument on a tie',()=>{
  const lo=parse('MIN(V(a),V(b))').evaluate(n=>({a:1,b:2})[n]);
  near(lo.value,1);near(lo.derivatives.get('a'),1);near(lo.derivatives.get('b'),0);
  const hi=parse('MAX(V(a),V(b))').evaluate(n=>({a:1,b:2})[n]);
  near(hi.value,2);near(hi.derivatives.get('a'),0);near(hi.derivatives.get('b'),1);
  const tieMin=parse('MIN(V(a),V(b))').evaluate(()=>1);
  near(tieMin.value,1);near(tieMin.derivatives.get('a'),1);near(tieMin.derivatives.get('b'),0);
  const tieMax=parse('MAX(V(a),V(b))').evaluate(()=>1);
  near(tieMax.value,1);near(tieMax.derivatives.get('a'),1);near(tieMax.derivatives.get('b'),0);
  near(evaluate('MIN(-2,3)').value,-2);
  near(evaluate('MAX(-2,3)').value,3);
});

test('composed expression derivatives agree with central differences across several nodes',()=>{
  const source='ATAN2(V(y),V(x)) + MIN(V(a),V(b))*SQRT(V(a)) - COSH(V(x)/3) + LN(V(b))/LOG10(V(y)*V(y)+10)';
  const values={a:0.8,b:1.9,x:1.2,y:-0.6},f=parse(source),r=f.evaluate(n=>values[n]);
  assert.deepEqual([...f.nodes].sort(),['a','b','x','y']);
  for(const node of f.nodes)relNear(r.derivatives.get(node),numeric(source,values,node),1e-6);
});

test('domain errors throw RangeError with a message naming the function, not NaN',()=>{
  const cases=[
    ['SQRT(V(x))',{x:-1},/sqrt argument must be >= 0/],
    ['SQRT(-1)',{},/sqrt argument/],
    ['SQRT(V(x))',{x:0},/sqrt derivative is undefined at 0/],
    ['LN(V(x))',{x:0},/ln argument must be > 0/],
    ['LN(0)',{},/ln argument/],
    ['LOG10(V(x))',{x:-2},/log10 argument must be > 0/],
    ['ASIN(V(x))',{x:1.5},/asin argument must be in \[-1, 1\]/],
    ['ACOS(V(x))',{x:-1.0000001},/acos argument must be in \[-1, 1\]/],
    ['ASIN(V(x))',{x:1},/asin derivative is undefined at 1/],
    ['ACOS(V(x))',{x:-1},/acos derivative is undefined at -1/],
    ['ATAN2(0,0)',{},/atan2\(0,0\) is undefined/],
    ['ATAN2(V(y),V(x))',{x:0,y:0},/atan2\(0,0\) is undefined/],
    ['EXP(1000)',{},/Expression result must be finite/],
    ['SINH(V(x))',{x:1000},/finite/],
    ['COSH(1000)',{},/finite/],
  ];
  for(const [text,values,message] of cases)
    assert.throws(()=>evaluate(text,values),{name:'RangeError',message},text);
  // Constant arguments need no derivative, so the boundary value itself is valid.
  near(evaluate('ASIN(1)').value,Math.PI/2);
});

test('arity and unsupported names are syntax errors that name the function',()=>{
  for(const [text,message] of [
    ['SQRT()',/sqrt expects 1 arguments/],
    ['SQRT(1,2)',/sqrt expects 1 arguments/],
    ['ATAN2(1)',/atan2 expects 2 arguments/],
    ['MIN(1,2,3)',/min expects 2 arguments/],
    ['MAX(1)',/max expects 2 arguments/],
    ['ASINH(1)',/unsupported function asinh/i],
    ['MIN',/unknown parameter min/i],
  ])assert.throws(()=>parse(text),{name:'SyntaxError',message},text);
});

test('soft limits match the LTspice exponential shoulder and derivatives',()=>{
  for(const name of ['uplim','dnlim']){
    const expression=`${name}(V(x),V(y),V(z))`;
    for(const x of [-2,-1,-0.75,0,0.75,1,2]){
      const values={x,y:0,z:1},actual=evaluate(expression,values);
      const delta=name==='uplim'?-x:x;
      const expected=delta>=1?x:(name==='uplim'?-1:1)*Math.exp(delta-1);
      near(actual.value,expected);
      for(const node of ['x','y','z'])near(actual.derivatives.get(node),numeric(expression,values,node),2e-6);
    }
    assert.throws(()=>evaluate(`${name}(0,0,-1)`),/width must be nonnegative/);
    assert.throws(()=>evaluate(`${name}(V(x),0,V(z))`,{x:1,z:0}),/zero transition width must be independent/);
    assert.throws(()=>evaluate(`${name}(V(x),0,V(z)*V(z))`,{x:1,z:0}),/zero transition width must be independent/);
    for(const x of [-1,0,1]){
      const hard=evaluate(`${name}(V(x),0,0)`,{x});
      near(hard.value,name==='uplim'?Math.min(x,0):Math.max(x,0));
      if(x!==0)near(hard.derivatives.get('x'),name==='uplim'?+(x<0):+(x>0));
    }
    const small=evaluate(`${name}(V(x),0,1e-300)`,{x:name==='uplim'?1:-1});
    assert.ok(Number.isFinite(small.value));assert.ok(Number.isFinite(small.derivatives.get('x')));
  }
});

test('TABLE dynamic ordinates interpolate their DC derivatives and freeze in AC',()=>{
  const expression='table(V(x),0,V(y),1,2*V(y),2,3*V(y))',f=parse(expression);
  for(const [x,want,slope] of [[-1,2,0],[0.25,2.5,2],[1.5,5,2],[3,6,0]]){
    const at=n=>({x,y:2})[n],dc=f.evaluate(at),ac=f.evaluateSmallSignal(at);
    near(dc.value,want);near(dc.derivatives.get('x'),slope);near(dc.derivatives.get('y'),want/2);
    near(ac.value,want);near(ac.derivatives.get('x'),slope);near(ac.derivatives.get('y'),0);
    for(const node of ['x','y'])near(dc.derivatives.get(node),numeric(expression,{x,y:2},node),2e-6);
  }
  assert.throws(()=>evaluate('table(0,V(x),1,1,2)',{x:0}),/breakpoints must be constants/);
});
