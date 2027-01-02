import test from 'node:test';
import assert from 'node:assert/strict';
import {timerConfig, timerState, timerAdvance, timerPreview} from '../assets/js/fastsim/timer.js';

const create = (mode, domain = 'continuous', T = 3, extra = {}) =>
  timerState(timerConfig({mode, domain, T, Ts: 1, ...extra}, 'TM1'));
const sequence = (s, commands) => commands.map((u, t) => timerAdvance(s, t, u, undefined, t));

for (const domain of ['continuous', 'discrete']) {
  test(`${domain}: TON counts intervals, rejects pulses and cancels on expiry`, () => {
    assert.deepEqual(sequence(create('ton', domain), [0,1,1,0,1,1,1,0,1,1,1,1,0]),
      [0,0,0,0,0,0,0,0,0,0,0,1,0]);
    assert.deepEqual(sequence(create('ton', domain), [1,1,1,1]), [0,0,0,1]);
  });
  test(`${domain}: TOF starts high, cancels and rearms, including tie`, () => {
    assert.deepEqual(sequence(create('tof', domain), [1,0,0,0,1,0,0,0,0,1]),
      [1,1,1,1,1,1,1,1,0,1]);
  });
  test(`${domain}: TP observes initial command, ignores retrigger and expiry tie`, () => {
    assert.deepEqual(sequence(create('tp', domain), [1,0,1,0,0,1,0,1,1,0,0]),
      [0,0,1,1,1,0,0,1,1,1,0]);
  });
  test(`${domain}: zero duration, NaN and nonzero logic`, () => {
    for (const mode of ['ton','tof']) {
      assert.deepEqual(sequence(create(mode, domain, 0), [0,-2,NaN,0.2,0]), [0,1,0,1,0]);
    }
    assert.deepEqual(sequence(create('tp', domain, 0), [0,1,0,1]), [0,0,0,0]);
  });
  test(`${domain}: initial state contract and preview does not mutate`, () => {
    for (const mode of ['ton','tof','tp']) {
      const s = create(mode, domain);
      const before = {...s};
      timerPreview(s, 0, 1, 0);
      assert.deepEqual(s, before);
    }
    assert.throws(() => timerAdvance(create('ton', domain, 3, {y0:1}), 0, 0, undefined, 0), /y0/);
    assert.deepEqual(sequence(create('ton', domain, 3, {y0:1}), [1,1,0]), [1,1,0]);
    assert.deepEqual(sequence(create('tof', domain, 3, {y0:1}), [0,0,0,0]), [1,1,1,0]);
    assert.throws(() => create('tp', domain, 3, {y0:1}), /y0/);
  });
}

test('continuous: deadlines and short pulses are observable inside a grid interval; no stale deadline', () => {
  const s = create('tp', 'continuous', 50e-6);
  const transitions = [], emit = (t,y) => transitions.push([t,y]);
  timerAdvance(s, 0, 0, emit);
  timerAdvance(s, 2e-6, 1, emit);
  timerAdvance(s, 3e-6, 0, emit);
  timerAdvance(s, 65e-6, 0, emit);
  assert.equal(transitions.length, 2);
  assert.deepEqual(transitions.map(x=>x[1]), [1,0]);
  assert.ok(Math.abs(transitions[1][0]-52e-6) < 1e-18);
  assert.equal(s.due, Infinity);
  const ton = create('ton','continuous',50e-6);
  timerAdvance(ton,0,1);
  timerAdvance(ton,13e-6,0);
  assert.equal(ton.due,Infinity);
  assert.equal(timerAdvance(ton,65e-6,0),0);
});

test('discrete: nonzero offset, duplicate tick and unrelated preview do not consume intervals', () => {
  const s = create('ton','discrete',3);
  assert.equal(timerAdvance(s,0.25,1,undefined,0),0);
  assert.equal(timerAdvance(s,0.25,1,undefined,0),0);
  assert.equal(s.remaining,3);
  assert.equal(timerPreview(s,1.25,1,1),0);
  assert.equal(s.remaining,3);
  assert.equal(timerAdvance(s,1.25,1,undefined,1),0);
  assert.equal(timerAdvance(s,2.25,1,undefined,2),0);
  assert.equal(timerAdvance(s,3.25,1,undefined,3),1);
  assert.throws(()=>timerAdvance(s,3.25,0,undefined,3),/simultâneos/);
});

// N = ⌈T/Ts⌉ (docs/FAST-SIM.md, linha do `timer`): 3,85 → 4, 3,23 → 4 (era 3 com o arredondamento ao mais próximo), 4,5 → 5, exato fica,
// T positivo menor que Ts vira 1 tick (era 0); razões decimais com ruído binário (0,3/0,1, 30000/0,3) não sobem um tick.
test('quantization: up (ceil), exact, decimal noise is not a fraction, positive T never rounds to zero', () => {
  for (const [T,Ts,N,rounded] of [[50e-6,13e-6,4,true],[42e-6,13e-6,4,true],[31e-6,10e-6,4,true],
    [45e-6,10e-6,5,true],[50e-6,10e-6,5,false],[0.3,0.1,3,false],[30000,0.3,100000,false],[1e-10,1,1,true],[0,1,0,false]]) {
    const c=timerConfig({domain:'discrete',T,Ts},'TM');
    assert.equal(c.N,N);
    assert.equal(c.effectiveT,N*Ts);
    assert.equal(c.rounded,rounded);
    assert.equal(Boolean(c.warning),rounded);
    if(rounded) for(const v of ['TM','T=','Ts=',`N=${N}`,'T efetivo=']) assert.ok(c.warning.includes(v));
  }
  assert.deepEqual(sequence(create('tp','discrete',0.1),[0,1,0,0]),[0,1,0,0]);   // T = 0,1·Ts: pulso de um tick (não some)
  assert.deepEqual(sequence(create('tp','discrete',0),[0,1,0]),[0,0,0]);           // T = 0: sem pulso
});

test('duration validation, safe count, constant state size and restart', () => {
  for (const T of [-1,NaN,Infinity]) assert.throws(()=>create('ton','continuous',T),/T deve/);
  for (const Ts of [0,-1,NaN,Infinity]) assert.throws(()=>create('ton','discrete',1,{Ts}),/Ts efetivo/);
  assert.throws(()=>create('ton','discrete',Number.MAX_SAFE_INTEGER+1),/representável/);
  const short = create('ton','discrete',1);
  const long = create('ton','discrete',1e12);
  assert.deepEqual(Object.keys(short),Object.keys(long));
  timerAdvance(long,0,1,undefined,0);
  assert.equal(long.remaining,1e12);
  timerAdvance(long,1,0,undefined,1);
  assert.equal(long.remaining,0);
  assert.equal(timerState(long.config).started,false);
});

test('boolean command, scalar-only input, and expiry simultaneous within floating-point tolerance', () => {
  assert.deepEqual(sequence(create('ton','discrete',0),[false,true,false]),[0,1,0]);
  const s=create('ton','continuous',0.1);
  timerAdvance(s,0.2,true);
  assert.equal(timerAdvance(s,0.3,false),0);
  assert.throws(()=>timerAdvance(s,0.4,[1,0]),/escalar/);
  const tp=create('tp','continuous',0.1);
  const changes=[];
  timerAdvance(tp,0,false);
  timerAdvance(tp,0.1,true,(t,y)=>changes.push([t,y]));
  timerAdvance(tp,0.2,false,(t,y)=>changes.push([t,y]));
  assert.deepEqual(changes,[[0.1,1],[0.2,0]]);
});

test('continuous: expiration before a later edge emits both transitions, exact tie cancels', () => {
  const s=create('ton','continuous',0.05), changes=[];
  const emit=(t,y)=>changes.push([t,y]);
  timerAdvance(s,0,1,emit);
  timerAdvance(s,0.06,0,emit);
  assert.deepEqual(changes,[[0.05,1],[0.06,0]]);
  const c=create('ton','continuous',0.05);
  const canceled=[];
  timerAdvance(c,0,1);
  timerAdvance(c,0.05,0,(t,y)=>canceled.push([t,y]));
  assert.deepEqual(canceled,[]);
});

test('discrete: reference by last edge and pulse start, across many deterministic input sequences', () => {
  let seed=123456;
  const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>31;};
  for(const N of [0,1,2,3,17,100]) {
    const cmds=Array.from({length:500},next);
    for(const mode of ['ton','tof','tp']) {
      let edge=0, start=-Infinity;
      const expected=cmds.map((u,k)=>{
        if(k>0 && u!==cmds[k-1]) edge=k;
        if(mode==='ton') return +(u && k-edge>=N);
        if(mode==='tof') return +(u || (!u && edge>0 && k-edge<N));
        if(k>0 && u && !cmds[k-1] && k>start+N) start=k;
        return +(k<start+N);
      });
      assert.deepEqual(sequence(create(mode,'discrete',N),cmds),expected,`${mode} N=${N}`);
    }
  }
});

test('review P2: distinct integer ticks are not coalesced at large absolute times', () => {
  const s=create('ton','discrete',0.003,{Ts:0.001});
  const start=1e12, t=k=>start+k*0.001;
  assert.deepEqual(Array.from({length:7},(_,k)=>timerAdvance(s,t(k),1,undefined,k)),[0,0,0,1,1,1,1]);
  const alt=create('ton','discrete',0.003,{Ts:0.001});
  assert.deepEqual(Array.from({length:7},(_,k)=>timerAdvance(alt,t(k),k%2,undefined,k)),[0,0,0,0,0,0,0]);
  const d=create('ton','discrete',0.003,{Ts:0.001});
  timerAdvance(d,t(0),1,undefined,100);
  timerAdvance(d,t(0),1,undefined,100); // mesmo índice, sem decrementar
  assert.equal(d.remaining,3);
  assert.throws(()=>timerAdvance(d,t(0),0,undefined,100),/simultâneos/);
  assert.throws(()=>timerAdvance(d,t(0),1,undefined,101),/resolução insuficiente/);
  assert.throws(()=>timerAdvance(d,t(2),1,undefined,102),/consecutivos/);
  assert.throws(()=>timerAdvance(d,t(1),1),/índice inteiro/);
  timerPreview(d,t(1),1,101);
  assert.equal(d.remaining,3);
  timerAdvance(d,t(1),1,undefined,101);
  assert.equal(d.remaining,2);
});

test('review P3: large representable fractions round up exactly and warn', () => {
  const base=1e14;
  for (const fraction of [0,0.015625,0.125,0.375,0.484375,0.5,0.515625,0.625,0.875,0.984375]) {
    const T=base+fraction, c=timerConfig({domain:'discrete',T,Ts:1});
    assert.equal(c.N,Math.ceil(T),String(T));
    assert.equal(c.rounded,fraction!==0,String(T));
    assert.equal(Boolean(c.warning),fraction!==0,String(T));
  }
  const c=timerConfig({domain:'discrete',T:Number.MAX_SAFE_INTEGER,Ts:1});
  assert.equal(c.N,Number.MAX_SAFE_INTEGER);
  assert.equal(c.rounded,false);
  // The exact quotient of the two binary inputs decides, not the Float64 division: here the division
  // rounds to exactly half, the exact fractional part is 2 / 4.0625 = 32/65, and the count goes up.
  const n=1e14, Ts=4.0625, T=406250000000002;
  assert.equal(T/Ts,n+0.5);
  const frac=timerConfig({domain:'discrete',T,Ts});
  assert.equal(frac.N,n+1);
  assert.equal(frac.rounded,true);
  // And here the Float64 division gives an integer while the exact quotient is m + 1/3: still one tick more.
  const Ts3=3, T3=2**54+12, m=6004799503160665;   // 3m + 1 = 2^54 + 12
  assert.equal(T3/Ts3,m);
  assert.equal(timerConfig({domain:'discrete',T:T3,Ts:Ts3}).N,m+1);
});
