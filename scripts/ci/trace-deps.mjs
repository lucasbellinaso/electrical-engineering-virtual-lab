// Loaded with --import in every Node process of a traced test run (main only; scripts/run-ci-tests.mjs sets NODE_OPTIONS).
// Records which repository files each test file loads, reads or lists, and how long it ran, for audit-test-deps.mjs.
// Processes started by a test inherit its name through EEVL_CI_TRACE_OWNER; the test runner itself records nothing.
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import module from 'node:module';
import {relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {threadId} from 'node:worker_threads';

const dir = process.env.EEVL_CI_TRACE_DIR;
const root = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const posix = path => path.split(sep).join('/');
const testOf = arg => {
  if (!arg) return null;
  const rel = posix(relative(root, resolve(arg)));
  return /^tests\/[\w.-]+\.test\.mjs$/.test(rel) ? rel : null;
};

let owner = process.env.EEVL_CI_TRACE_OWNER;
let self = false;
if (dir && !owner && process.env.NODE_TEST_CONTEXT && testOf(process.argv[1])) {
  owner = process.env.EEVL_CI_TRACE_OWNER = testOf(process.argv[1]);
  self = true;
}

if (dir && owner) {
  const started = performance.now(), reads = new Set(), lists = new Set();
  const record = (set, target) => {
    try {
      const abs = target instanceof URL ? fileURLToPath(target)
        : typeof target === 'string' ? (target.startsWith('file:') ? fileURLToPath(target) : resolve(target)) : null;
      if (abs && abs.startsWith(root + sep)) set.add(posix(relative(root, abs)));
    } catch { /* not a path */ }
  };
  const wrap = (object, names, set) => {
    for (const name of names) {
      const original = object[name];
      if (typeof original !== 'function') continue;
      object[name] = function traced(target, ...rest) { record(set, target); return original.call(this, target, ...rest); };
    }
  };
  wrap(fs, ['readFileSync', 'readFile', 'createReadStream'], reads);
  wrap(fs.promises, ['readFile'], reads);
  wrap(fs, ['readdirSync', 'readdir', 'opendirSync', 'opendir'], lists);
  wrap(fs.promises, ['readdir', 'opendir'], lists);
  module.syncBuiltinESMExports();
  const hooks = typeof module.registerHooks === 'function';
  if (hooks) {
    module.registerHooks({
      resolve(specifier, context, next) {
        const result = next(specifier, context);
        if (result?.url?.startsWith('file:')) record(reads, result.url);
        return result;
      },
    });
  }
  process.on('exit', () => {
    const entry = {owner, self, modules: hooks, seconds: self ? (performance.now() - started) / 1000 : null,
      reads: [...reads].sort(), lists: [...lists].sort()};
    // Unique name: the groups run on different machines, where process ids repeat, and their traces are merged.
    try { fs.writeFileSync(resolve(dir, `${process.pid}-${threadId}-${randomUUID()}.json`), JSON.stringify(entry)); } catch { /* best effort */ }
  });
}
