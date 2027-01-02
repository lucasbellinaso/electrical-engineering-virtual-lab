// Gera docs/validation/modos-exercitados.json: roda a suíte (node --test tests/*.test.mjs) com o gancho de preload.mjs
// e anota, para cada modo de componente numérico do catálogo, quais arquivos de teste montaram um modelo com ele.
// Uso: node scripts/validation/mode-trace/run.mjs [--from <pasta com os JSON do gancho>] [--concurrency N]
// Depois: node scripts/build-validation-inventory.mjs (regera docs/validation/COBERTURA-MODOS.md).
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODES_FILE, isModeParam, loadCoverage, modeUniverse, modeValue } from '../../lib/validation-inventory.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
let dir = arg('--from');
const own = !dir;
if (own) {
  dir = await mkdtemp(join(tmpdir(), 'eevl-mode-trace-'));
  const tests = (await readdir(join(root, 'tests'))).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `tests/${f}`);
  const preload = fileURLToPath(new URL('./preload.mjs', import.meta.url));
  const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${arg('--concurrency') ?? 2}`, ...tests], {
    cwd: root, stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, EEVL_MODE_TRACE_DIR: dir, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${preload}`.trim() },
  });
  if (r.status !== 0) console.warn(`Aviso: a suíte terminou com código ${r.status}; os modos dos testes que falharam podem faltar.`);
}

const cov = await loadCoverage(root);
const universe = new Set(modeUniverse(cov).map((m) => m.join('\u0000')));
const modos = {}, files = new Set();
for (const f of (await readdir(dir)).filter((x) => x.endsWith('.json')).sort()) {
  const trace = JSON.parse(await readFile(join(dir, f), 'utf8'));
  const test = [trace.parent, trace.file].find((x) => /^tests\/[^/]+\.test\.mjs$/.test(x ?? ''));
  if (!test) continue;   // script rodado fora de um teste
  files.add(test);
  for (const [t, byParam] of Object.entries(trace.types)) {
    for (const [p, values] of Object.entries(byParam)) {
      const spec = cov.catalog[t]?.params?.[p];
      if (!isModeParam(p, spec)) continue;
      for (const raw of values) {
        const v = modeValue(spec, raw);
        if (v === null || !universe.has([t, p, v].join('\u0000'))) continue;
        ((modos[t] ??= {})[p] ??= {})[v] ??= new Set();
        modos[t][p][v].add(test);
      }
    }
  }
}
// Ordem estável: catálogo e valores como no catálogo; testes em ordem alfabética.
const sorted = {};
for (const [t, p, v] of modeUniverse(cov)) { const s = modos[t]?.[p]?.[v]; if (s) ((sorted[t] ??= {})[p] ??= {})[v] = [...s].sort(); }
const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const data = new Date().toISOString().slice(0, 10);
await writeFile(join(root, MODES_FILE), `${JSON.stringify({ base, data, geradoPor: 'node scripts/validation/mode-trace/run.mjs', arquivos: files.size, modos: sorted }, null, 2)}\n`);
if (own) await rm(dir, { recursive: true, force: true });
console.log(`${MODES_FILE} gerado (${files.size} arquivos de teste com modelos).`);
