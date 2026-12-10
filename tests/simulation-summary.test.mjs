import test from 'node:test';
import assert from 'node:assert/strict';
import {formatSimulationSummary} from '../assets/js/ui/simulation-types.js';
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
