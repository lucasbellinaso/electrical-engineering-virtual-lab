// CI narrows coverage only for known presentation paths; unknown code and unavailable diffs run everything.
import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const BASELINE = Object.freeze([
  'tests/ci-test-selection.test.mjs', 'tests/preservation.test.mjs', 'tests/i18n.test.mjs',
  'tests/theme.test.mjs', 'tests/ui-icons.test.mjs', 'tests/offline-manifest.test.mjs',
  'tests/offline-button.test.mjs', 'tests/offline-worker.test.mjs', 'tests/service-worker.test.mjs',
  'tests/canvas-workspace-image.test.mjs', 'tests/canvas-workspace-save.test.mjs',
  'tests/shared-editor-boundaries.test.mjs', 'tests/simulation-summary.test.mjs',
]);
const CANVAS_UI = new Set([
  'assets/js/editor/view/toolbar.js', 'assets/js/editor/view/drawing-properties.js',
  'assets/js/ui/canvas-workspace.js', 'assets/js/ui/simulation-types.js',
]);
const NGSPICE_TESTS = new Set([
  'tests/behavioral-ac.test.mjs', 'tests/editor-delay-block.test.mjs', 'tests/laplace-dialect.test.mjs',
  'tests/laplace-source.test.mjs', 'tests/logic-latch-flipflop-blocks.test.mjs',
  'tests/logic-latches.test.mjs', 'tests/logic-smooth.test.mjs', 'tests/netlist-dialect.test.mjs',
]);

export function needsNgspice(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return true;
  return paths.some(path => path === '.github/workflows/checks.yml' || path === 'scripts/run-ci-tests.mjs'
    || NGSPICE_TESTS.has(path) || path.startsWith('assets/js/circuits/') || path.startsWith('assets/js/core/')
    || /^assets\/js\/editor\/domains\/analog/.test(path));
}

export function testPlan(paths, {forceFull = false} = {}) {
  const safe = path => typeof path === 'string' && !path.split('/').some(part => part === '..' || part === '.') &&
    /^(?:docs\/[^\0]+\.md|assets\/css\/[^\0]+\.css|README\.md|CONTRIBUTING\.md|ROADMAP\.md|ARCHITECTURE\.md)$/.test(path);
  if (forceFull || !Array.isArray(paths) || !paths.length || paths.some(path => !safe(path) && !CANVAS_UI.has(path))) return 'full';
  return paths.some(path => CANVAS_UI.has(path)) ? 'canvas' : 'baseline';
}

export function testFiles(plan, all) {
  if (plan === 'full') return all.map(f => `tests/${f}`);
  if (plan === 'canvas') return [...new Set([...BASELINE, ...all.filter(f => /^(?:editor-|fastsim-|circuit-editor-|canvas-).+\.test\.mjs$/.test(f)).map(f => `tests/${f}`)])];
  return [...BASELINE];
}

export function changedPaths(base, runGit = spawnSync) {
  if (!/^[0-9a-f]{40}$/i.test(base ?? '') || /^0+$/.test(base)) return null;
  const diff = runGit('git', ['diff', '--no-renames', '--name-only', '-z', base, 'HEAD', '--'], {cwd: root, encoding: 'utf8'});
  if (diff.error || diff.status !== 0) return null;
  return diff.stdout.split('\0').filter(Boolean);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const event = process.env.GITHUB_EVENT_NAME;
  const paths = changedPaths(process.env.EEVL_CI_BASE_SHA);
  if (process.argv.includes('--ngspice-scope')) {
    console.log(String(needsNgspice(paths)));
  } else {
    const plan = testPlan(paths, {forceFull: !['pull_request', 'push'].includes(event)});
    const all = readdirSync(resolve(root, 'tests')).filter(f => f.endsWith('.test.mjs')).sort();
    const files = testFiles(plan, all);
    console.log(`CI test plan: ${plan} (${files.length} files)${paths ? `; changed: ${paths.length}` : '; diff unavailable'}`);
    const run = spawnSync(process.execPath, ['--test', ...files], {cwd: root, stdio: 'inherit'});
    if (run.error) { console.error(run.error); process.exitCode = 1; }
    else process.exitCode = run.status ?? 1;
  }
}
