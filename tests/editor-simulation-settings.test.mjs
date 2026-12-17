import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSettings, settingsToForm, sameSettings, SIM_DEFAULTS, SIM_TYPES} from '../experiments/circuit-editor/simulation.js';
import {analysisLines} from '../assets/js/editor/domains/analog-sync.js';

test('transient form: total time with SPICE suffixes, automatic step = total/500, optional fields only when set', () => {
  const r = parseSettings('tran', {tstop: '10m', tstep: '', tstart: '0', tmax: '0', uic: false});
  assert.equal(r.ok, true);
  assert.ok(sameSettings(r.value, {tstep: 10e-3 / 500, tstop: 10e-3}), JSON.stringify(r.value));
  const full = parseSettings('tran', {tstop: '5m', tstep: '10u', tstart: '1m', tmax: '20u', uic: true});
  assert.ok(sameSettings(full.value, {tstep: 10e-6, tstop: 5e-3, tstart: 1e-3, tmax: 20e-6, uic: true}), JSON.stringify(full.value));
  assert.match(analysisLines({tran: full.value})[0], /^\.tran 10u 5m 1m 20u uic$/i);
});

test('simulation form uses engineering case while generated cards retain SPICE units',()=>{
  const ac=parseSettings('ac',{sweep:'dec',points:'20',fstart:'1m',fstop:'1M'});
  assert.equal(ac.ok,true);assert.equal(ac.value.fstart,1e-3);assert.equal(ac.value.fstop,1e6);
  assert.equal(settingsToForm('ac',ac.value).fstop,'1e6');
  assert.match(analysisLines({ac:ac.value})[0],/1meg/i);
  const tran=parseSettings('tran',{tstop:'10m',tstep:'10u',tstart:'0',tmax:'0'});
  assert.equal(settingsToForm('tran',tran.value).tstep,'1e-5');
});
test('transient form: errors are per field', () => {
  assert.deepEqual(parseSettings('tran', {tstop: 'abc'}).errors, {tstop: 'number'});
  assert.deepEqual(parseSettings('tran', {tstop: '0'}).errors, {tstop: 'positive'});
  assert.deepEqual(parseSettings('tran', {tstop: '1m', tstep: '-1u'}).errors, {tstep: 'positive'});
  assert.deepEqual(parseSettings('tran', {tstop: '1m', tstart: '2m'}).errors, {tstart: 'start'});
  assert.deepEqual(parseSettings('tran', {tstop: '', tstep: ''}).errors, {tstop: 'number'});
});
test('AC form: sweep, points and frequencies', () => {
  assert.ok(sameSettings(parseSettings('ac', {sweep: 'dec', points: '20', fstart: '10', fstop: '1meg'}).value, {sweep: 'dec', points: 20, fstart: 10, fstop: 1e6}));
  assert.deepEqual(parseSettings('ac', {sweep: 'lin', points: '5', fstart: '1k', fstop: '1k'}).ok, true);
  assert.deepEqual(parseSettings('ac', {sweep: 'x', points: '20', fstart: '10', fstop: '100'}).errors, {sweep: 'sweep'});
  assert.deepEqual(parseSettings('ac', {sweep: 'dec', points: '1.5', fstart: '10', fstop: '100'}).errors, {points: 'integer'});
  assert.deepEqual(parseSettings('ac', {sweep: 'dec', points: '0', fstart: '10', fstop: '100'}).errors, {points: 'integer'});
  assert.deepEqual(parseSettings('ac', {sweep: 'dec', points: '10', fstart: '0', fstop: '100'}).errors, {fstart: 'positive'});
  assert.deepEqual(parseSettings('ac', {sweep: 'dec', points: '10', fstart: '1k', fstop: '10'}).errors, {fstop: 'order'});
});
test('dc sweep settings: source required, step sign and size checked, round trip', () => {
  assert.deepEqual(parseSettings('dc', SIM_DEFAULTS.dc).errors, {source: 'dcsource'});
  const f = {source: 'V1', start: '0', stop: '5', step: '0.5'}, v = parseSettings('dc', f);
  assert.equal(v.ok, true); assert.deepEqual(v.value, {source: 'V1', start: 0, stop: 5, step: 0.5});
  assert.ok(sameSettings(parseSettings('dc', settingsToForm('dc', v.value)).value, v.value));
  assert.deepEqual(parseSettings('dc', {...f, step: '0'}).errors, {step: 'dcstep'});
  assert.deepEqual(parseSettings('dc', {...f, step: '-1'}).errors, {step: 'dcstep'});
  assert.deepEqual(parseSettings('dc', {...f, stop: '1meg', step: '1'}).errors, {step: 'dcstep'});
  assert.deepEqual(parseSettings('dc', {...f, start: 'x'}).errors, {start: 'number'});
  assert.deepEqual(parseSettings('dc', {...f, start: '5', stop: '0', step: '-1'}).value, {source: 'V1', start: 5, stop: 0, step: -1});
});
test('form <-> stored card round trip and defaults', () => {
  for (const kind of ['ac', 'tran']) {
    const v = parseSettings(kind, SIM_DEFAULTS[kind]);
    assert.equal(v.ok, true, kind);
    const back = parseSettings(kind, settingsToForm(kind, v.value));
    assert.ok(sameSettings(back.value, v.value), kind);
  }
  assert.deepEqual([...SIM_TYPES], ['op', 'dc', 'ac', 'tran']);
  assert.deepEqual(parseSettings('op', {}), {ok: true, value: true});
});


test('simulation fields accept their units and reject incompatible units', () => {
  const ac = parseSettings('ac', {sweep:'dec', points:'20', fstart:'1 kHz', fstop:'1 MHz'});
  assert.equal(ac.value.fstart, 1000);
  assert.equal(ac.value.fstop, 1e6);
  const tran = parseSettings('tran', {tstop:'0.1 s', tstep:'10 us'});
  assert.ok(sameSettings(tran.value, {tstop:0.1, tstep:1e-5}));
  assert.equal(parseSettings('tran', {tstop:'1 MHz'}).errors.tstop, 'number');
});
