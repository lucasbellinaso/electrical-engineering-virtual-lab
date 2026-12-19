// Static map of which repository files each file reaches: module imports (scripts/lib/module-graph.mjs), files and folders
// named by path literals (fixtures, examples, catalogs, pages) and, in HTML, src/href and inline scripts. It errs on the side
// of reaching too much; what it cannot see (paths built at run time) is caught by scripts/ci/audit-test-deps.mjs on main.
import {readFileSync, statSync} from 'node:fs';
import {dirname, extname, relative, resolve, sep} from 'node:path';
import {importsOf} from '../lib/module-graph.mjs';

const PARSED = new Set(['.js', '.mjs', '.html']);
// Path literals worth resolving: relative paths and paths from the repository root (top-level folders and root files).
const LITERAL = /(['"`])((?:\.{1,2}\/|\/)?(?:[\w.@-]+\/)*[\w.@-]*(?:\/|\.[A-Za-z0-9]{1,8}))\1/g;
const TEMPLATE = /`([^`]*)`/g;
const ATTRIBUTE = /\b(?:src|href)\s*=\s*["']([^"'#?]+)/g;
const INLINE_SCRIPT = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;

const posix = path => path.split(sep).join('/');

export class DependencyGraph {
  constructor(root) {
    this.root = resolve(root);
    this.direct = new Map();
    this.closures = new Map();
  }

  kind(rel) {
    try {
      const info = statSync(resolve(this.root, rel));
      return info.isDirectory() ? 'dir' : info.isFile() ? 'file' : null;
    } catch { return null; }
  }

  // Repository-relative target of a reference written in `from`, or null. Folders end with '/'.
  target(from, reference) {
    const clean = reference.split(/[?#]/)[0];
    if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.includes('\0')) return null;
    const bases = clean.startsWith('/') ? [this.root] : [dirname(resolve(this.root, from)), this.root];
    for (const base of bases) {
      const abs = resolve(base, clean.replace(/^\/+/, ''));
      if (abs !== this.root && !abs.startsWith(this.root + sep)) continue;
      const rel = posix(relative(this.root, abs));
      const kind = this.kind(rel);
      if (kind === 'file') return rel;
      if (kind === 'dir' && rel !== '' && !rel.startsWith('.git')) return `${rel}/`;
    }
    return null;
  }

  referencesIn(rel, text) {
    // Folders count only where Node code lists or reads them (tests and scripts); in browser modules a folder literal is a
    // URL prefix, and following it would tie every importer to the whole folder.
    const folders = /^(?:tests|scripts)\//.test(rel);
    const found = new Set(), add = ref => {
      const t = this.target(rel, ref);
      if (t && t !== rel && (folders || !t.endsWith('/'))) found.add(t);
    };
    if (extname(rel) === '.html') {
      for (const m of text.matchAll(ATTRIBUTE)) add(m[1]);
      for (const m of text.matchAll(INLINE_SCRIPT)) for (const ref of this.referencesIn(`${rel}#inline.js`, m[1])) found.add(ref);
      return found;
    }
    const {static: st, dynamic: dyn} = importsOf(text);
    for (const spec of [...st, ...dyn]) add(spec);
    for (const m of text.matchAll(LITERAL)) add(m[2]);
    // Template literals: the folder written before the first interpolation, e.g. `../docs/evlm/examples/${name}`.
    if (folders) for (const m of text.matchAll(TEMPLATE)) {
      const head = m[1].split('${')[0];
      if (m[1].includes('${') && head.includes('/')) add(head.slice(0, head.lastIndexOf('/') + 1));
    }
    return found;
  }

  deps(rel) {
    if (this.direct.has(rel)) return this.direct.get(rel);
    let refs = new Set();
    if (PARSED.has(extname(rel))) {
      try { refs = this.referencesIn(rel, readFileSync(resolve(this.root, rel), 'utf8')); } catch { /* unreadable: no edges */ }
    }
    this.direct.set(rel, refs);
    return refs;
  }

  // Every file and folder `rel` reaches, itself included. Folders are leaves.
  closure(rel) {
    if (this.closures.has(rel)) return this.closures.get(rel);
    const seen = new Set([rel]), stack = [rel];
    while (stack.length) {
      const next = stack.pop();
      if (next.endsWith('/')) continue;
      for (const dep of this.deps(next)) if (!seen.has(dep)) { seen.add(dep); stack.push(dep); }
    }
    this.closures.set(rel, seen);
    return seen;
  }

  // Whether a change to `path` can affect `entry`: the path is reached directly or lies inside a reached folder.
  reaches(entry, path) {
    const reached = this.closure(entry);
    if (reached.has(path)) return true;
    for (const item of reached) if (item.endsWith('/') && path.startsWith(item)) return true;
    return false;
  }

  // Whether `entry` reaches `path` through a test or script file that names it (a test reading a document or fixture),
  // ignoring references from browser modules (a help page linking to a document).
  readsFromNode(entry, path) {
    for (const item of this.closure(entry)) {
      if (!/^(?:tests|scripts)\//.test(item) || item.endsWith('/')) continue;
      for (const dep of this.deps(item)) if (dep === path || (dep.endsWith('/') && path.startsWith(dep))) return true;
    }
    return false;
  }
}
