// Loaded with NODE_OPTIONS=--import=<this file> and EEVL_MODE_TRACE_DIR=<dir>.
// Records every (component type, parameter, value) of the components a model is built from, as the editor and the
// catalog write them (model.js normComp, before the engine's own aliases and normalization),
// and writes one JSON file per process, keyed by the test file that ran.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const dir = process.env.EEVL_MODE_TRACE_DIR;
if (dir) {
  const file = relative(process.cwd(), process.argv[1] ?? 'unknown');
  // A test file run by node --test passes its name to the processes it spawns (validation scripts),
  // so what those scripts run is credited to the test that ran them too.
  if (process.env.NODE_TEST_CONTEXT && /\.test\.mjs$/.test(file)) process.env.EEVL_MODE_TRACE_PARENT = file;
  const parent = process.env.EEVL_MODE_TRACE_PARENT && process.env.EEVL_MODE_TRACE_PARENT !== file ? process.env.EEVL_MODE_TRACE_PARENT : undefined;
  const seen = new Map();   // type -> Map(param -> Set(value as text))
  // A parameter left out of a component takes the catalog default: record that value too.
  let catalog = {};
  try { catalog = JSON.parse(readFileSync(new URL('../../../docs/evlm/catalog.json', import.meta.url), 'utf8')).components ?? {}; } catch { /* trace explicit values only */ }
  globalThis.__eevlModeTrace = (...components) => {
    for (const c of components.flat()) {
      if (!c || typeof c.type !== 'string') continue;
      let byParam = seen.get(c.type);
      if (!byParam) seen.set(c.type, (byParam = new Map()));
      byParam.set('', byParam.get('') ?? new Set());   // the type itself ran, even with no explicit param
      const params = { ...c.params };
      for (const [k, spec] of Object.entries(catalog[c.type]?.params ?? {})) if (!(k in params) && 'default' in spec) params[k] = spec.default;
      for (const [k, v] of Object.entries(params)) {
        if (v === null || typeof v === 'object') continue;
        let vals = byParam.get(k);
        if (!vals) byParam.set(k, (vals = new Set()));
        vals.add(String(v));
      }
    }
  };
  process.on('exit', () => {
    if (!seen.size) return;
    const out = {};
    for (const [t, byParam] of seen) out[t] = Object.fromEntries([...byParam].map(([k, s]) => [k, [...s].sort()]));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${process.pid}.json`), JSON.stringify({ file, ...(parent ? { parent } : {}), types: out }));
  });
}
