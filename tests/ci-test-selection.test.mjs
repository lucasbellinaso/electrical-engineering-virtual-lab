import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {changedPaths, needsNgspice, testPlan, testFiles, BASELINE} from '../scripts/run-ci-tests.mjs';

test('CI limits the suite only for known documentation and stylesheet changes', () => {
  assert.equal(testPlan(['docs/API.md', 'assets/css/editor-shell.css']), 'baseline');
  assert.equal(testPlan(['README.md']), 'baseline');
  assert.equal(testPlan(['assets/js/editor/view/toolbar.js', 'docs/API.md']), 'canvas');
  for (const paths of [[], null, ['assets/js/core/matrix.js'], ['assets/js/editor/view/geometry.js'],
    ['tests/core-matrix.test.mjs'], ['docs/API.md', 'package.json'], ['.github/workflows/checks.yml'],
    ['docs/fixture.js'], ['assets/css/../unsafe.css']]) assert.equal(testPlan(paths), 'full', String(paths));
  assert.equal(testPlan(['docs/API.md'], {forceFull: true}), 'full');
  assert.ok(BASELINE.includes('tests/ci-test-selection.test.mjs'));
  const files = readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.test.mjs'));
  const canvas = testFiles('canvas', files);
  assert.ok(canvas.includes('tests/editor-interaction.test.mjs') && canvas.includes('tests/fastsim-engine.test.mjs'));
  assert.ok(!canvas.includes('tests/core-matrix.test.mjs'));
  assert.equal(testFiles('full', files).length, files.length);
});

test('ngspice runs for its consumers and CI configuration, and when the diff is unavailable', () => {
  for (const paths of [null, [], ['.github/workflows/checks.yml'], ['scripts/run-ci-tests.mjs'],
    ['tests/logic-latches.test.mjs'], ['assets/js/core/matrix.js'], ['assets/js/circuits/linear-ac.js'],
    ['assets/js/editor/domains/analog.js']]) assert.equal(needsNgspice(paths), true, String(paths));
  for (const paths of [['docs/API.md'], ['assets/css/main.css'], ['assets/js/editor/view/toolbar.js'],
    ['tests/script-security.test.mjs']]) assert.equal(needsNgspice(paths), false, String(paths));
});

test('CI falls back to all tests when git cannot provide a complete diff', () => {
  const base = 'a'.repeat(40);
  assert.equal(changedPaths(''), null);
  assert.equal(changedPaths('0'.repeat(40)), null);
  assert.equal(changedPaths(base, () => ({status: 1, stdout: ''})), null);
  assert.equal(changedPaths(base, () => ({error: new Error('git unavailable')})), null);
  const names = changedPaths(base, (cmd, args) => {
    assert.equal(cmd, 'git');
    assert.ok(args.includes('--no-renames') && args.includes('-z'));
    return {status: 0, stdout: 'assets/css/site.css\0assets/js/core/numeric.js\0'};
  });
  assert.equal(testPlan(names), 'full');
  assert.equal(testPlan(changedPaths(base, () => ({status: 0, stdout: ''}))), 'full');
});
