import test from 'node:test';
import assert from 'node:assert/strict';
import {exampleURL, requestedExample} from '../assets/js/ui/example-links.js';
import {execFileSync} from 'node:child_process';

test('every catalog entry has a current static link', () => {
  execFileSync(process.execPath, ['scripts/build-example-links.mjs', '--check']);
});

test('links keep the deployment prefix and omit local parameters and hashes', () => {
  for (const prefix of ['/', '/electrical-engineering-virtual-lab/']) {
    const base = 'https://example.org' + prefix + 'experiments/fast-sim/';
    for (const page of [base, base + 'index.html?test=1&example=old#editor']) {
      const link = exampleURL(page, 'dab-battery');
      assert.equal(link, base + 'examples/dab-battery/');
      assert.equal(requestedExample(new URL('../../index.html?example=dab-battery', link), [{id:'dab-battery'}]), 'dab-battery');
    }
  }
});

test('arbitrary IDs and paths never become fetch targets', () => {
  const page = 'https://example.org/';
  for (const id of ['', '../x', '//example.org', 'a?b', 'x#y']) assert.throws(() => exampleURL(page, id));
  for (const id of ['', 'unknown', '../x', 'https://example.org']) {
    assert.equal(requestedExample(page + '?example=' + encodeURIComponent(id), [{id:'known'}]), null);
  }
});
