import test from 'node:test';
import assert from 'node:assert/strict';
import {findFunction, ensureFunction, nlssSkeleton, extraArgNames} from '../experiments/fast-sim/script-functions.js';
import {readFileSync} from 'node:fs';

test('findFunction localiza o nome em "function dx = f(...)" e ignora f dentro de outros nomes', () => {
  const t = 'function dx = ff(x,u,t)\nend\nfunction dx = f(x, u, t)\n  dx = x;\nend\n';
  const r = findFunction(t, 'f');
  assert.equal(t.slice(r.from, r.to), 'f');
  assert.equal(t.slice(r.from, r.from + 8), 'f(x, u, ');
  assert.equal(findFunction(t, 'g'), null);
});

test('esqueletos: assinatura (x,u,t) contínua, (x,u,k) discreta, argumentos extras', () => {
  assert.match(nlssSkeleton('f', 'f'), /^function dx = f\(x, u, t\)/);
  assert.match(nlssSkeleton('g', 'g'), /^function y = g\(x, u, t\)/);
  assert.match(nlssSkeleton('f', 'fd', {discrete: true}), /^function xn = fd\(x, u, k\)/);
  assert.match(nlssSkeleton('g', 'g', {args: 'par, k2'}), /^function y = g\(x, u, t, par, k2\)/);
  assert.deepEqual(extraArgNames('par; 1x ok'), ['par', 'ok']);
});

test('ensureFunction: não duplica existente; acrescenta o esqueleto e aponta para o nome', () => {
  const t = 'function dx = f(x,u,t)\n  dx = x;\nend';
  const same = ensureFunction(t, 'f', nlssSkeleton('f', 'f'));
  assert.equal(same.created, false); assert.equal(same.text, t);
  const r = ensureFunction(t, 'g', nlssSkeleton('g', 'g'));
  assert.equal(r.created, true);
  assert.equal(r.text.slice(r.from, r.to), 'g');
  assert.ok(r.text.startsWith(t + '\n\nfunction y = g('));
  assert.equal(ensureFunction(r.text, 'g', 'x').created, false);
  const empty = ensureFunction('', 'f', nlssSkeleton('f', 'f'));
  assert.ok(empty.text.startsWith('function dx = f(') && empty.text.slice(empty.from, empty.to) === 'f');
});

test('esqueletos gerados rodam no bloco nlss (contínuo e discreto, com args)', async () => {
  const {runModel} = await import('../assets/js/fastsim/runner.js');
  const {writeFileSync, mkdtempSync, rmSync} = await import('node:fs'), {tmpdir} = await import('node:os'), {join} = await import('node:path'), {pathToFileURL} = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'eevl-skel-')); let n = 0;
  const loader = (code) => { const f = join(dir, `m${n++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
  try {
    for (const discrete of [false, true]) {
      const opt = {discrete, args: 'par'};
      const functions = nlssSkeleton('f', 'f', opt) + '\n' + nlssSkeleton('g', 'g', opt);
      const m = {format: 'eevl-fastsim-model', version: 1, name: 's', constants: {}, parameters: {}, states: {}, scripts: {init: 'par = 1;', functions, post: ''},
        simulation: {tStop: 0.01, dt: 1e-3, decimation: 1},
        netlist: {components: [{id: 'C1', type: 'constant', params: {value: '0'}, ports: {y: 'u'}},
          {id: 'N1', type: 'nlss', params: {nin: 1, nout: 1, x0: '[2]', args: 'par', ...(discrete ? {domain: 'discrete', Ts: '1e-3'} : {})}, ports: {u1: 'u', y1: 'y'}},
          {id: 'P', type: 'probe', params: {name: 'y'}, ports: {u: 'y'}}]}};
      const r = await runModel(m, {}, {loader});
      assert.ok(r.signals.y.every((v) => Math.abs(v - 2) < 1e-12), `discrete=${discrete}`);   // skeleton: dx = 0 / xn = x, y = x
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('locales: rótulos e botões do nlss em pt-BR, en e es', () => {
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const l of Object.keys(loc)) for (const k of ['param.nlss.fn', 'nlss.openF', 'nlss.openG', 'script.fnCreated']) assert.ok(loc[l][k], `${l}:${k}`);
});
