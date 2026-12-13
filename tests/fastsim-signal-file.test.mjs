import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseSignalText, signalCsv, signalTable} from '../assets/js/fastsim/signal-file.js';
import {runModel} from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fssf-'));
let seq = 0;
const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));

test('table: header skipped, comma, decimal comma and space separators; clear errors', () => {
  assert.equal(parseSignalText('t,a,b\n0,1,2\n1,3,4\n').data, '0 1 2;1 3 4');
  assert.equal(parseSignalText('﻿tempo;v\r\n0;1,5\r\n0,5;2\r\n').data, '0 1.5;0.5 2');
  assert.equal(parseSignalText('0 1\n1 2').data, '0 1;1 2');
  assert.throws(() => parseSignalText('0,1\n1,2,3'), /colunas/);
  assert.throws(() => parseSignalText('só texto'), /linhas numéricas/);
  assert.throws(() => signalTable('0 1;0 2'), /crescer/);
  assert.throws(() => signalTable('1;2', {timeColumn: 'no', Ts: 0}), /período/);
  assert.deepEqual(signalTable('1;2', {timeColumn: 'no', Ts: 0.5}).t, [0, 0.5]);
  assert.equal(signalCsv([0, 1], [{label: 'a', y: [1, 2]}, {label: 'd', y: [5], t: [0]}]), 't,a,d\n0,1,5\n1,2,5\n');
});

const run = (params, ports = {}) => runModel({
  format: 'eevl-fastsim-model', version: 1,
  netlist: {components: [
    {id: 'F', type: 'from_file', ports: {y: 'u'}, params},
    {id: 'W', type: 'to_file', ports: {u: 'u'}, params: {file: 'saida.csv'}},
    ...(ports.extra ?? []),
  ]},
  simulation: {tStop: 0.004, dt: 1e-4, decimation: 1},
}, {}, {loader});

test('from_file: linear and steps with a time column; vector output; to_file records it', async () => {
  const data = '0 0 10;0.002 2 20;0.003 2 0';
  const at = (res, i, t) => res.signals.saida[i][res.t.findIndex((x) => Math.abs(x - t) < 1e-9)];
  const pwl = await run({fileData: data, interp: 'pwl'});
  assert.ok(Math.abs(at(pwl, 0, 0.001) - 1) < 1e-9);
  assert.ok(Math.abs(at(pwl, 1, 0.0025) - 10) < 1e-9);
  assert.ok(Math.abs(at(pwl, 1, 0.004) - 0) < 1e-9, 'last sample held');
  const steps = await run({fileData: data, interp: 'steps'});
  assert.equal(at(steps, 0, 0.001), 0);
  assert.equal(at(steps, 0, 0.002), 2);
  assert.equal(at(steps, 1, 0.0025), 20);
});

test('from_file without a time column uses the sampling period; scalar with one signal', async () => {
  const res = await run({fileData: '1;3;5', timeColumn: 'no', Ts: '0.001', interp: 'pwl'});
  const k = res.t.findIndex((x) => Math.abs(x - 0.0015) < 1e-9);
  assert.ok(Math.abs(res.signals.saida[k] - 4) < 1e-9);
  await assert.rejects(run({fileData: ''}), /nenhum arquivo/);
});
