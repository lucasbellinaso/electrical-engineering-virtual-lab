// CI test plan. Pull requests run the tests and browser checks that their diff can affect (scripts/ci/test-map.mjs and the
// import graph); shared or CI files, unmapped or removed paths, an unavailable diff and very wide selections run everything.
// Main, the weekly run and manual runs are always complete, split into groups balanced by the recorded run time of each file.
//   node scripts/run-ci-tests.mjs plan   writes the plan (GitHub outputs and step summary)
//   node scripts/run-ci-tests.mjs run    runs the files in EEVL_CI_FILES (one group of the plan)
//   node scripts/run-ci-tests.mjs all    runs every test file (same as npm test, with the default concurrency)
import {spawnSync} from 'node:child_process';
import {appendFileSync, mkdirSync, readFileSync, readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {DependencyGraph} from './ci/dependency-graph.mjs';
import {BASELINE, BROWSER, FULL, FULL_SHARDS, FULL_SHARE, MODULES, NO_TESTS, SPLIT_SECONDS} from './ci/test-map.mjs';

export {BASELINE};
export const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const TIMINGS_SEED = 'scripts/ci/test-timings.json';
export const TIMINGS_RECORDED = 'artifacts/ci/test-timings.json';
const TEST_FILE = /^tests\/[\w.-]+\.test\.mjs$/;

const matches = (entry, path) => entry.endsWith('/') ? path.startsWith(entry) : path === entry;
const safePath = path => typeof path === 'string' && path.length > 0 && !path.startsWith('/') &&
  !path.split('/').some(part => part === '..' || part === '.' || part === '') && !path.includes('\0');

// Changed files between `base` and HEAD as [{status, path}], or null when git cannot give a complete diff.
export function changedPaths(base, runGit = spawnSync) {
  if (!/^[0-9a-f]{40}$/i.test(base ?? '') || /^0+$/.test(base)) return null;
  const diff = runGit('git', ['diff', '--no-renames', '--name-status', '-z', base, 'HEAD', '--'], {cwd: root, encoding: 'utf8'});
  if (diff.error || diff.status !== 0) return null;
  const parts = diff.stdout.split('\0').filter(Boolean);
  if (parts.length % 2) return null;
  const changes = [];
  for (let i = 0; i < parts.length; i += 2) changes.push({status: parts[i], path: parts[i + 1]});
  return changes;
}

export function listTests(dir = root) {
  return readdirSync(resolve(dir, 'tests')).filter(f => f.endsWith('.test.mjs')).sort().map(f => `tests/${f}`);
}

// Seconds per test file: the seed in the repository, overridden by the times recorded on main (restored from the cache).
export function loadTimings(dir = root) {
  const timings = {};
  for (const file of [TIMINGS_SEED, TIMINGS_RECORDED]) {
    try { Object.assign(timings, JSON.parse(readFileSync(resolve(dir, file), 'utf8'))); } catch { /* absent: keep the rest */ }
  }
  return timings;
}

export function estimate(files, timings) {
  const known = Object.values(timings).filter(Number.isFinite).sort((a, b) => a - b);
  const fallback = known.length ? known[known.length >> 1] : 1;
  return files.reduce((sum, file) => sum + (Number.isFinite(timings[file]) ? timings[file] : fallback), 0);
}

// Longest files first, each to the lightest group; ties broken by name so the plan is reproducible.
export function shard(files, timings, count) {
  const groups = Array.from({length: Math.max(1, Math.min(count, files.length))}, () => ({files: [], seconds: 0}));
  const ordered = [...files].sort((a, b) => estimate([b], timings) - estimate([a], timings) || a.localeCompare(b));
  for (const file of ordered) {
    const lightest = groups.reduce((best, g) => g.seconds < best.seconds ? g : best);
    lightest.files.push(file);
    lightest.seconds += estimate([file], timings);
  }
  return groups.map(g => ({files: g.files.sort(), seconds: Math.round(g.seconds)}));
}

/**
 * Plan for a list of changes ([{status, path}] or null). Returns {mode: 'full'|'selective', reasons, files, browser}.
 * `graph` is a DependencyGraph, `tests` the test files, `timings` seconds per file.
 */
export function selectTests(changes, {graph, tests, timings = {}, forceFull = false}) {
  const reasons = [];
  const full = reason => ({mode: 'full', reasons: [reason], files: [...tests], browser: Object.keys(BROWSER)});
  if (forceFull) return full('complete run (main, weekly or manual)');
  if (!Array.isArray(changes) || !changes.length) return full('diff unavailable or empty');
  const files = new Set(BASELINE.filter(file => tests.includes(file))), browser = new Set();
  for (const {status, path} of changes) {
    if (!safePath(path)) return full(`unexpected path ${JSON.stringify(path)}`);
    if (!/^[AMT]$/.test(status)) return full(`${status === 'D' ? 'removed' : `status ${status}`}: ${path}`);
    if (FULL.some(entry => matches(entry, path))) return full(`shared or CI file: ${path}`);
    // Documents and stylesheets reach many pages through links; only tests that read them need to run.
    const document = NO_TESTS.some(pattern => pattern.test(path)), reaches = document ? 'readsFromNode' : 'reaches';
    let claimed = document;
    if (TEST_FILE.test(path) && tests.includes(path)) { files.add(path); claimed = true; }
    for (const test of tests) if (graph[reaches](test, path)) { files.add(test); claimed = true; }
    for (const module of Object.values(MODULES)) {
      if (!module.paths.some(entry => path.startsWith(entry))) continue;
      claimed = true;
      for (const test of tests) if (module.tests?.test(test.slice('tests/'.length))) files.add(test);
      for (const group of module.browser ?? []) browser.add(group);
    }
    for (const [name, group] of Object.entries(BROWSER)) {
      const entries = [...group.pages, ...group.scripts];
      if (entries.some(entry => matches(entry, path) || (!document && graph.reaches(entry, path))) || group.paths.some(entry => path.startsWith(entry))) {
        browser.add(name); claimed = true;
      }
    }
    if (!claimed) return full(`no module or test is mapped to ${path}`);
  }
  const selected = [...files].sort(), share = estimate(selected, timings) / Math.max(1e-9, estimate(tests, timings));
  if (share > FULL_SHARE) return full(`selection needs ${Math.round(share * 100)}% of the full suite time`);
  reasons.push(`${changes.length} changed file(s)`);
  return {mode: 'selective', reasons, files: selected, browser: [...browser].sort()};
}

export function ciPlan({event, base, dir = root, runGit = spawnSync} = {}) {
  const tests = listTests(dir), timings = loadTimings(dir);
  const forceFull = event !== 'pull_request';
  const plan = selectTests(forceFull ? null : changedPaths(base, runGit), {graph: new DependencyGraph(dir), tests, timings, forceFull});
  const count = plan.mode === 'full' ? FULL_SHARDS : estimate(plan.files, timings) > SPLIT_SECONDS ? 2 : 1;
  return {...plan, audit: forceFull, shards: shard(plan.files, timings, count)};
}

function writePlan(plan) {
  const matrix = plan.shards.map((s, i) => ({shard: `${i + 1} of ${plan.shards.length}`, files: s.files.join(' ')}));
  const outputs = [`mode=${plan.mode}`, `audit=${plan.audit}`, `shards=${JSON.stringify(matrix)}`, `browser=${JSON.stringify(plan.browser)}`];
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join('\n')}\n`);
  const summary = [`### Test plan: ${plan.mode}`, '', ...plan.reasons.map(r => `- ${r}`),
    `- Node test files: ${plan.files.length}, in ${plan.shards.length} group(s) of about ${plan.shards.map(s => `${s.seconds} s`).join(', ')} (summed file time)`,
    `- Browser checks: ${plan.browser.length ? plan.browser.join(', ') : 'none'}`, ''];
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
  console.log(summary.join('\n'));
  if (plan.mode === 'selective') console.log(plan.files.join('\n'));
}

function runFiles(list) {
  const tests = new Set(listTests());
  const files = list.split(/\s+/).filter(Boolean);
  const bad = files.filter(file => !TEST_FILE.test(file) || !tests.has(file));
  if (!files.length || bad.length) { console.error(`Invalid test files: ${bad.join(' ') || '(none given)'}`); return 1; }
  const env = {...process.env};
  if (env.EEVL_CI_TRACE_DIR) {   // main: record what each test file reads, for the dependency audit and the timings
    env.EEVL_CI_TRACE_DIR = resolve(root, env.EEVL_CI_TRACE_DIR);
    mkdirSync(env.EEVL_CI_TRACE_DIR, {recursive: true});
    env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(resolve(root, 'scripts/ci/trace-deps.mjs')).href}`.trim();
  }
  console.log(`Running ${files.length} test file(s)`);
  const run = spawnSync(process.execPath, ['--test', ...files], {cwd: root, stdio: 'inherit', env});
  if (run.error) { console.error(run.error); return 1; }
  return run.status ?? 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === 'plan') writePlan(ciPlan({event: process.env.GITHUB_EVENT_NAME, base: process.env.EEVL_CI_BASE_SHA}));
  else if (command === 'run') process.exitCode = runFiles(process.env.EEVL_CI_FILES ?? '');
  else if (command === 'all') process.exitCode = runFiles(listTests().join(' '));
  else { console.error('usage: node scripts/run-ci-tests.mjs plan|run|all'); process.exitCode = 2; }
}
