// Dependency audit of a traced full run (main): every repository file a test loaded, read or listed must select that test
// when it changes in a pull request. A gap means the import graph or scripts/ci/test-map.mjs misses a consumer; the job fails
// and names the file, so the map is fixed before a pull request can skip that test. Also writes the measured time of each
// test file, which the next plans use to balance the groups.
//   node scripts/ci/audit-test-deps.mjs TRACE_DIR [TIMINGS_OUT]
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {DependencyGraph} from './dependency-graph.mjs';
import {BASELINE} from './test-map.mjs';
import {listTests, loadTimings, root, selectTests} from '../run-ci-tests.mjs';

const IGNORED = /^(?:artifacts|node_modules|\.git)\//;
const PROBE = '__eevl_ci_probe__';

export function collect(dir) {
  const byTest = new Map(), seconds = {};
  let modules = true;
  for (const name of readdirSync(dir).filter(n => n.endsWith('.json'))) {
    let entry;
    try { entry = JSON.parse(readFileSync(resolve(dir, name), 'utf8')); } catch { continue; }
    if (typeof entry?.owner !== 'string') continue;
    const item = byTest.get(entry.owner) ?? byTest.set(entry.owner, {reads: new Set(), lists: new Set()}).get(entry.owner);
    for (const path of entry.reads ?? []) item.reads.add(path);
    for (const path of entry.lists ?? []) item.lists.add(path);
    if (entry.self) {
      modules &&= entry.modules === true;
      if (Number.isFinite(entry.seconds)) seconds[entry.owner] = Math.round(entry.seconds * 10) / 10;
    }
  }
  return {byTest, seconds, modules};
}

// [{test, path, kind}] for files whose change would not select the test that used them.
export function gaps(byTest, {dir = root, graph = new DependencyGraph(dir), tests = listTests(dir), timings = loadTimings(dir)} = {}) {
  const cache = new Map(), found = [];
  const selects = (path, test) => {
    if (!cache.has(path)) cache.set(path, selectTests([{status: 'M', path}], {graph, tests, timings}));
    const plan = cache.get(path);
    return plan.mode === 'full' || plan.files.includes(test);
  };
  for (const [test, {reads, lists}] of [...byTest].sort(([a], [b]) => a.localeCompare(b))) {
    if (BASELINE.includes(test) || !tests.includes(test)) continue;
    for (const path of reads) {
      if (path === test || IGNORED.test(path) || !existsSync(resolve(dir, path))) continue;
      if (!selects(path, test)) found.push({test, path, kind: 'read'});
    }
    for (const folder of lists) {
      if (IGNORED.test(`${folder}/`) || !existsSync(resolve(dir, folder))) continue;
      const probe = `${folder ? `${folder}/` : ''}${PROBE}`;
      if (!selects(probe, test)) found.push({test, path: `${folder}/`, kind: 'listed'});
    }
  }
  return found;
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const [traceDir, timingsOut] = process.argv.slice(2);
  if (!traceDir || !existsSync(traceDir)) { console.error('usage: node scripts/ci/audit-test-deps.mjs TRACE_DIR [TIMINGS_OUT]'); process.exit(2); }
  const {byTest, seconds, modules} = collect(traceDir);
  const tests = listTests();
  const missing = tests.filter(test => !byTest.has(test));
  if (timingsOut) {
    mkdirSync(dirname(resolve(timingsOut)), {recursive: true});
    writeFileSync(timingsOut, `${JSON.stringify(Object.fromEntries(Object.entries(seconds).sort()), null, 1)}\n`);
  }
  const found = gaps(byTest, {tests});
  console.log(`Traced ${byTest.size} of ${tests.length} test files; ${Object.keys(seconds).length} timed.`);
  let failed = false;
  if (!modules) { console.error('Module loads were not traced (module.registerHooks unavailable): the audit is incomplete.'); failed = true; }
  if (missing.length) { console.error(`Not traced: ${missing.join(', ')}`); failed = true; }
  if (found.length) {
    console.error(`${found.length} dependency gap(s): a change to these files would not select the test that used them.`);
    console.error('Add the consumer to scripts/ci/test-map.mjs (module tests or paths) or make the reference visible to the graph.');
    for (const {test, path, kind} of found) console.error(`  ${test} ${kind} ${path}`);
    failed = true;
  }
  if (!failed) console.log('No dependency gaps.');
  process.exitCode = failed ? 1 : 0;
}
