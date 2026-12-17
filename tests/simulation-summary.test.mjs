import test from 'node:test';
import assert from 'node:assert/strict';
import {formatSimulationSummary, formatCompactQuantity, formatEventResolution} from '../assets/js/ui/simulation-types.js';
import {formatEngineeringQuantity, parseEngineeringQuantity} from '../assets/js/engineering-notation.js';

test('engineering prefixes stay with the unit and keep M distinct from m',()=>{
  assert.equal(formatEngineeringQuantity('1M','Hz'),'1 MHz');
  assert.equal(formatEngineeringQuantity('1meg','Hz'),'1 MHz');
  assert.equal(formatEngineeringQuantity('1m','Hz'),'1 mHz');
  assert.equal(formatEngineeringQuantity('10u','s'),'10 μs');
  assert.equal(formatEngineeringQuantity('10m','s'),'10 ms');
});

test('simulation summaries describe each mode without inventing parameter units', () => {
  assert.equal(formatSimulationSummary({type:'op'}),'OP');
  assert.equal(formatSimulationSummary({type:'ac',start:'10',end:'1M'}),'f: 10 Hz → 1 MHz');
  assert.equal(formatSimulationSummary({type:'tran',end:'0.02'}),'t ≤ 0.02 s');
  assert.equal(formatSimulationSummary({type:'tran',end:'10m'}),'t ≤ 10 ms');
  assert.equal(formatSimulationSummary({type:'tran',end:'10u'}),'t ≤ 10 μs');
  assert.equal(formatSimulationSummary({type:'tran',continuous:true}),'t = ∞');
  assert.equal(formatSimulationSummary({type:'dc',source:'V1',start:'0',stop:'5',step:'0.5',unit:'V'}),'V1: 0 V → 5 V · Δ 0.5 V');
  assert.equal(formatSimulationSummary({type:'dc',source:'gain',start:'0',stop:'10',points:'21'}),'gain: 0 → 10 · N=21');
  assert.equal(formatSimulationSummary({type:'dc',source:'',start:'',stop:'1',step:''}),'—: — → 1 · Δ —');
});

test('transient summary shows the fixed step and, when events are on, their resolution', () => {
  assert.equal(formatCompactQuantity('0.000001','s'),'1 μs');
  assert.equal(formatCompactQuantity('1e-6','s'),'1 μs');
  assert.equal(formatCompactQuantity('2.5u','s'),'2.5 μs');
  assert.equal(formatCompactQuantity('50n','s'),'50 ns');
  assert.equal(formatCompactQuantity('0.001','s'),'1 ms');
  assert.equal(formatCompactQuantity('abc','s'),'abc s');
  assert.equal(formatEventResolution({events:false,quant:1/64}),'');
  assert.equal(formatEventResolution({events:true,quant:1/64}),'dt/64');
  assert.equal(formatEventResolution({events:true,quant:0.05}),'dt/20');
  assert.equal(formatEventResolution({events:true,auto:true}),'dt/64–256');
  assert.equal(formatSimulationSummary({type:'tran',dt:'0.000001',end:'0.1'}),'t: 1 μs → 0.1 s');
  assert.equal(formatSimulationSummary({type:'tran',dt:'0.000001',end:'0.1',resolution:'dt/64'}),'t: 1 μs → 0.1 s\ndt/64');
  assert.equal(formatSimulationSummary({type:'tran',dt:'1u',continuous:true}),'t: 1 μs → ∞');
  assert.equal(formatSimulationSummary({type:'tran',end:'0.1'}),'t ≤ 0.1 s');
});

test('quantities accept only the expected unit and preserve SI prefix case', () => {
  assert.equal(parseEngineeringQuantity('1 MHz', 'Hz'), 1e6);
  assert.equal(parseEngineeringQuantity('1 mHz', 'Hz'), 1e-3);
  assert.equal(parseEngineeringQuantity('0.1 s', 's'), 0.1);
  assert.ok(Math.abs(parseEngineeringQuantity('10 us', 's') - 1e-5) < 1e-18);
  assert.ok(Math.abs(parseEngineeringQuantity('10 \u03bcs', 's') - 1e-5) < 1e-18);
  assert.throws(() => parseEngineeringQuantity('1 MHz', 's'));
  assert.equal(formatEngineeringQuantity('1 MHz', 'Hz'), '1 MHz');
  assert.equal(formatEngineeringQuantity('0.1 s', 's'), '0.1 s');
});

test('formatScientificNumber: default short scientific display', async () => {
  const {formatScientificNumber} = await import('../assets/js/engineering-notation.js');
  const cases = [[1e-5,'1e-5'],[4.7e-6,'4.7e-6'],[1e-6,'1e-6'],[2.2e7,'2.2e7'],[1e6,'1e6'],[0.001,'0.001'],[0.5,'0.5'],[100,'100'],[0,'0'],[-3.3e-9,'-3.3e-9']];
  for (const [v, text] of cases) { assert.equal(formatScientificNumber(v), text); assert.equal(Number(text), v); }
  assert.throws(() => formatScientificNumber(NaN), RangeError);
  // suffixes typed by the user still parse, case-sensitive: m = milli, M = mega
  assert.ok(Math.abs(parseEngineeringQuantity('10u') - 1e-5) < 1e-18); assert.equal(formatScientificNumber(parseEngineeringQuantity('10u')), '1e-5'); assert.equal(parseEngineeringQuantity('1n'), 1e-9);
  assert.equal(parseEngineeringQuantity('1m'), 1e-3); assert.equal(parseEngineeringQuantity('1M'), 1e6);
  assert.equal(parseEngineeringQuantity('2k'), 2e3); assert.equal(parseEngineeringQuantity('1G'), 1e9);
});
