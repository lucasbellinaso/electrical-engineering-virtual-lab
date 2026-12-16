// Static import graph of the browser modules (no bundler): which files a page pulls in, and under which URLs.
// The browser identifies a module by its full URL, query included, so the same file imported as `x.js` and as `x.js?v=1.1.183`
// is downloaded and executed twice. `moduleGraph` reports each file with every specifier it is imported by.
import {readFile} from 'node:fs/promises';
import {dirname, relative, resolve, sep} from 'node:path';

const STATIC = /(?:^|[\n;}])\s*(?:import|export)\s+(?:[^'"()]*?\s+from\s+)?(['"])([^'"\n]+)\1/g;
const DYNAMIC = /\bimport\(\s*(['"])([^'"\n]+)\1\s*\)/g;

function strip(source) {   // comments and template literals can hold text that looks like an import
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/[^\n]*/g, '$1');
}

export function importsOf(source) {
  const text = strip(source), found = {static: [], dynamic: []};
  for (const m of text.matchAll(STATIC)) found.static.push(m[2]);
  for (const m of text.matchAll(DYNAMIC)) found.dynamic.push(m[2]);
  return found;
}

/**
 * Walks the static imports from `entry` (absolute path). Returns Map<absolute file path, Map<URL-relative-to-root, Set<importer>>>.
 * Dynamic imports are not followed unless `dynamic` is true. Bare or absolute-URL specifiers are ignored.
 */
export async function moduleGraph(entry, {root, dynamic = false} = {}) {
  const files = new Map(), queue = [entry], seen = new Set([entry]);
  while (queue.length) {
    const file = queue.shift();
    let source;
    try { source = await readFile(file, 'utf8'); } catch { continue; }
    const {static: st, dynamic: dyn} = importsOf(source);
    for (const spec of dynamic ? [...st, ...dyn] : st) {
      if (!/^\.\.?\//.test(spec)) continue;
      const [path, query = ''] = spec.split('?');
      const target = resolve(dirname(file), path);
      const url = relative(root, target).split(sep).join('/') + (query ? `?${query}` : '');
      if (!files.has(target)) files.set(target, new Map());
      const urls = files.get(target);
      if (!urls.has(url)) urls.set(url, new Set());
      urls.get(url).add(relative(root, file).split(sep).join('/'));
      if (!seen.has(target)) { seen.add(target); queue.push(target); }
    }
  }
  return files;
}

/**
 * Browser modules (assets/ and experiments/, vendor excluded) imported under more than one URL anywhere in the repository.
 * Returns [{file, urls: {url: count}}]. A file reached through different URLs is downloaded and executed once per URL.
 */
export async function importUrlConflicts(root) {
  const {readdir} = await import('node:fs/promises');
  const files = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, {withFileTypes: true})) {
      if (['node_modules', '.git', 'vendor'].includes(e.name)) continue;
      const p = resolve(dir, e.name);
      if (e.isDirectory()) await walk(p); else if (/\.m?js$/.test(e.name)) files.push(p);
    }
  };
  for (const top of ['assets', 'experiments']) await walk(resolve(root, top));
  const byTarget = new Map();
  for (const file of files) {
    const {static: st, dynamic: dyn} = importsOf(await readFile(file, 'utf8'));
    for (const spec of [...st, ...dyn]) {
      if (!/^\.\.?\//.test(spec)) continue;
      const [path, query = ''] = spec.split('?');
      const target = relative(root, resolve(dirname(file), path)).split(sep).join('/');
      const urls = byTarget.get(target) ?? byTarget.set(target, new Map()).get(target);
      urls.set(query, (urls.get(query) ?? 0) + 1);
    }
  }
  return [...byTarget].filter(([, u]) => u.size > 1).map(([file, u]) => ({file, urls: Object.fromEntries(u)})).sort((a, b) => a.file.localeCompare(b.file));
}
