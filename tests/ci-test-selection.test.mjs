import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BASELINE, changedPaths, ciPlan, estimate, listTests, loadTimings, root, selectTests, shard} from '../scripts/run-ci-tests.mjs';
import {BROWSER, FULL, MODULES} from '../scripts/ci/test-map.mjs';
import {DependencyGraph} from '../scripts/ci/dependency-graph.mjs';
import {collect, gaps} from '../scripts/ci/audit-test-deps.mjs';

const graph = new DependencyGraph(root), tests = listTests(), timings = loadTimings();
const plan = (...paths) => selectTests(paths.map(path => typeof path === 'string' ? {status: 'M', path} : path), {graph, tests, timings});
const exists = path => existsSync(join(root, path));

test('documentation and stylesheet changes run the baseline; stylesheets also run the browser checks that load them', () => {
  assert.equal(plan('README.md').mode, 'selective');
  const docs = plan('docs/API.md');
  assert.equal(docs.mode, 'selective');
  assert.deepEqual(docs.files, [...BASELINE].sort());
  assert.deepEqual(docs.browser, []);
  const css = plan('assets/css/editor-shell.css');
  assert.equal(css.mode, 'selective');
  assert.ok(css.browser.includes('canvas') && css.browser.includes('scripts'));
  assert.ok(BASELINE.includes('tests/ci-test-selection.test.mjs'));
});

test('a module change runs its tests and the tests that reach the changed files, not the rest', () => {
  // The files of PR 516 (.evlm source spans): about 25 test files instead of the whole suite.
  const evlm = plan('assets/js/evlm/expand.js', 'assets/js/evlm/parser.js', {status: 'A', path: 'assets/js/evlm/source.js'},
    'docs/evlm/IR.md', 'tests/evlm-expand.test.mjs', {status: 'A', path: 'tests/evlm-source.test.mjs'});
  assert.equal(evlm.mode, 'selective');
  for (const file of ['tests/evlm-source.test.mjs', 'tests/evlm-parser.test.mjs', 'tests/evlm-expand.test.mjs', ...BASELINE]) {
    assert.ok(evlm.files.includes(file), file);
  }
  assert.ok(!evlm.files.includes('tests/fastsim-engine.test.mjs') && !evlm.files.includes('tests/script-runtime-types.test.mjs'));
  assert.ok(evlm.files.length < tests.length / 4, `${evlm.files.length} files`);
  const fastsim = plan('assets/js/fastsim/engine.js');
  assert.ok(fastsim.files.includes('tests/fastsim-engine.test.mjs'));
  assert.ok(fastsim.browser.includes('canvas'));
  // An application goes inside a lesson with its code, the style and the texts of the site.
  for (const path of ['assets/js/lecture/embedded-app.js', 'assets/js/lecture/embedded/katex.js', 'data/lecture-apps/entropy-coding.json', 'assets/js/lesson-view.js', 'experiments/lecture-l2/app-setup.js', 'scripts/check-lecture-app-setup-browser.mjs', 'locales/es.json', 'assets/css/lesson-view.css',
    'simulators/signal-processing/image-compression-dct/ui.js', 'simulators/digital-communications/adaptive-streaming/locales.json']) assert.ok(plan(path).browser.includes('lecture'), path);
  const changedTest = plan('tests/ltspice-asc-flyback.test.mjs');
  assert.ok(changedTest.files.includes('tests/ltspice-asc-flyback.test.mjs'));
});

test('shared, CI, removed, unmapped and unexpected paths run everything', () => {
  for (const paths of [['assets/js/core/matrix.js'], ['package.json'], ['.github/workflows/checks.yml'], ['scripts/ci/test-map.mjs'],
    ['scripts/run-ci-tests.mjs'], ['assets/vendor/plotly-2.35.2.min.js'], ['docs/API.md', 'assets/js/util.js'],
    [{status: 'D', path: 'assets/js/evlm/parser.js'}], [{status: 'U', path: 'assets/js/evlm/parser.js'}],
    ['unmapped-folder/data.bin'], ['assets/css/../unsafe.css'], ['./README.md'], ['/etc/passwd'], ['']]) {
    const result = plan(...paths);
    assert.equal(result.mode, 'full', JSON.stringify(paths));
    assert.deepEqual(result.files, tests);
    assert.deepEqual(result.browser, Object.keys(BROWSER));
  }
  assert.equal(selectTests(null, {graph, tests}).mode, 'full');
  assert.equal(selectTests([], {graph, tests}).mode, 'full');
  assert.equal(selectTests([{status: 'M', path: 'docs/API.md'}], {graph, tests, forceFull: true}).mode, 'full');
});

test('a selection that costs most of the suite runs the full suite instead', () => {
  const heavy = Object.fromEntries(tests.map(file => [file, file.startsWith('tests/evlm-') ? 1000 : 1]));
  const result = selectTests([{status: 'M', path: 'assets/js/evlm/parser.js'}], {graph, tests, timings: heavy});
  assert.equal(result.mode, 'full');
  assert.match(result.reasons[0], /% of the full suite time/);
});

test('git diff is parsed with its status; an incomplete diff gives no list', () => {
  const base = 'a'.repeat(40);
  assert.equal(changedPaths(''), null);
  assert.equal(changedPaths('0'.repeat(40)), null);
  assert.equal(changedPaths(base, () => ({status: 1, stdout: ''})), null);
  assert.equal(changedPaths(base, () => ({error: new Error('git unavailable')})), null);
  assert.equal(changedPaths(base, () => ({status: 0, stdout: 'M\0'})), null);
  const names = changedPaths(base, (cmd, args) => {
    assert.equal(cmd, 'git');
    assert.ok(args.includes('--no-renames') && args.includes('--name-status') && args.includes('-z'));
    return {status: 0, stdout: 'M\0assets/css/site.css\0D\0assets/js/evlm/old.js\0'};
  });
  assert.deepEqual(names, [{status: 'M', path: 'assets/css/site.css'}, {status: 'D', path: 'assets/js/evlm/old.js'}]);
  assert.equal(selectTests(names, {graph, tests}).mode, 'full');
});

test('groups cover every file once and are balanced by the recorded times', () => {
  const groups = shard(tests, timings, 4);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups.flatMap(g => g.files).sort(), tests);
  const longest = Math.max(...tests.map(file => estimate([file], timings)));
  const ideal = Math.max(longest, estimate(tests, timings) / 4);
  for (const g of groups) assert.ok(g.seconds <= ideal + longest, `${g.seconds} s`);
  assert.deepEqual(shard(tests, timings, 4), groups, 'reproducible');
  assert.deepEqual(shard(['tests/a.test.mjs'], {}, 4).map(g => g.files), [['tests/a.test.mjs']]);
});

test('main, weekly and manual runs are complete, in groups, with the dependency audit', () => {
  for (const event of ['push', 'schedule', 'workflow_dispatch', undefined]) {
    const result = ciPlan({event});
    assert.equal(result.mode, 'full');
    assert.equal(result.audit, true);
    assert.equal(result.shards.length, 4);
    assert.deepEqual(result.shards.flatMap(s => s.files).sort(), tests);
  }
  const pr = ciPlan({event: 'pull_request', base: 'b'.repeat(40), runGit: () => ({status: 0, stdout: 'M\0docs/API.md\0'})});
  assert.equal(pr.mode, 'selective');
  assert.equal(pr.audit, false);
  assert.equal(pr.shards.length, 1);
});

test('the map names files that exist, and checks.yml has a job for every browser group', () => {
  for (const file of BASELINE) assert.ok(exists(file), file);
  for (const entry of FULL) assert.ok(exists(entry), entry);
  const all = [];
  const walk = dir => { for (const e of readdirSync(join(root, dir), {withFileTypes: true})) { if (e.name === '.git' || e.name === 'node_modules') continue; const p = dir ? `${dir}/${e.name}` : e.name; if (e.isDirectory()) walk(p); else all.push(p); } };
  walk('');
  for (const [name, module] of Object.entries(MODULES)) {
    for (const prefix of module.paths) assert.ok(all.some(file => file.startsWith(prefix)), `${name}: ${prefix}`);
    assert.ok(tests.some(file => module.tests.test(file.slice('tests/'.length))), `${name}: tests`);
  }
  const workflow = readFileSync(join(root, '.github/workflows/checks.yml'), 'utf8');
  for (const [name, group] of Object.entries(BROWSER)) {
    for (const file of [...group.pages, ...group.scripts]) assert.ok(exists(file), `${name}: ${file}`);
    assert.ok(workflow.includes(`contains(fromJSON(needs.plan.outputs.browser), '${name}')`), `checks.yml job for ${name}`);
    assert.match(workflow, new RegExp(`needs: \\[plan, .*\\bbrowser-${name}\\b`), `the result of checks.yml waits for ${name}`);
  }
});

test('the audit reports files whose change would not select the test that used them', () => {
  const byTest = new Map([
    ['tests/evlm-parser.test.mjs', {reads: new Set(['assets/js/evlm/parser.js', 'assets/js/fastsim/engine.js', 'artifacts/x.json']),
      lists: new Set(['docs/evlm/examples'])}],
    ['tests/i18n.test.mjs', {reads: new Set(['assets/js/fastsim/engine.js']), lists: new Set()}],   // baseline: always runs
  ]);
  assert.deepEqual(gaps(byTest, {graph, tests, timings}),
    [{test: 'tests/evlm-parser.test.mjs', path: 'assets/js/fastsim/engine.js', kind: 'read'}]);
  const dir = mkdtempSync(join(tmpdir(), 'eevl-trace-'));
  try {
    writeFileSync(join(dir, '1-0.json'), JSON.stringify({owner: 'tests/evlm-parser.test.mjs', self: true, modules: true, seconds: 1.234,
      reads: ['assets/js/evlm/parser.js'], lists: []}));
    writeFileSync(join(dir, '2-0.json'), JSON.stringify({owner: 'tests/evlm-parser.test.mjs', self: false, modules: true, seconds: null,
      reads: ['docs/evlm/README.md'], lists: ['docs/evlm/examples']}));
    writeFileSync(join(dir, 'broken.json'), '{');
    const traced = collect(dir);
    assert.equal(traced.modules, true);
    assert.deepEqual(traced.seconds, {'tests/evlm-parser.test.mjs': 1.2});
    assert.deepEqual([...traced.byTest.get('tests/evlm-parser.test.mjs').reads].sort(), ['assets/js/evlm/parser.js', 'docs/evlm/README.md']);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
