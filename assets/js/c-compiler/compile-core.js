// WCC runs against an isolated in-memory WASI filesystem, never the user's files.
import { WASI, File, Directory, OpenFile, PreopenDirectory, ConsoleStdout } from '../../vendor/browser-wasi-shim/index.js';
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const unbase64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
function put(root, path, data) {
  const parts = path.split('/'); let dir = root;
  for (const part of parts.slice(0, -1)) {
    if (!dir.has(part)) dir.set(part, new Directory(new Map()));
    const next = dir.get(part);
    if (!(next instanceof Directory)) throw new TypeError('Conflicting file paths');
    dir = next.contents;
  }
  dir.set(parts.at(-1), new File(data));
}
function validPath(path) {
  return typeof path === 'string' && path.length > 0 && path.length <= 240 &&
    path.split('/').every(s => /^[A-Za-z0-9_.-]+$/.test(s) && s !== '.' && s !== '..');
}
export async function compileWithWcc({files, entryPoints = [], noMain = false}, {wasmBytes, sysroot}) {
  if (!files || typeof files !== 'object' || Array.isArray(files) || !Array.isArray(entryPoints)) throw new TypeError('Invalid compilation request');
  const names = Object.keys(files), sources = names.filter(n => n.endsWith('.c'));
  if (!sources.length || names.length > 128) throw new TypeError('Provide between 1 and 128 C project files');
  if (entryPoints.some(n => typeof n !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(n))) throw new TypeError('Invalid export name');
  const work = new Map(), usr = new Map(); let size = 0;
  for (const [name, source] of Object.entries(files)) {
    if (!validPath(name) || typeof source !== 'string' || !(name.endsWith('.c') || name.endsWith('.h'))) throw new TypeError('Invalid project file');
    const bytes = encoder.encode(source); size += bytes.length;
    if (size > 2_000_000) throw new TypeError('Project files exceed 2 MB');
    put(work, name, bytes);
  }
  for (const [name, value] of Object.entries(sysroot)) {
    if (!validPath(name) || typeof value !== 'string') throw new TypeError('Invalid compiler sysroot');
    put(usr, name, unbase64(value));
  }
  const root = new PreopenDirectory('/', [['usr', new Directory(usr)], ['work', new Directory(work)], ['tmp', new Directory(new Map())]]);
  let stdout = '', stderr = '';
  const fds = [new OpenFile(new File(new Uint8Array())), new ConsoleStdout(data => { stdout += decoder.decode(data); }),
    new ConsoleStdout(data => { stderr += decoder.decode(data); }), root];
  const args = ['cc', '-I', '/work', '-o', '/work/output.wasm'];
  if (noMain) args.push('--entry-point=');
  if (entryPoints.length) args.push('-e', entryPoints.join(','));
  args.push(...sources.map(n => '/work/' + n));
  const wasi = new WASI(args, ['INCLUDE=/usr/include','LIB=/usr/lib','PWD=/','TMPDIR=/tmp'], fds, {debug:false});
  const module = await WebAssembly.compile(wasmBytes);
  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi.wasiImport });
  const exitCode = wasi.start(instance);
  const output = work.get('output.wasm');
  return { exitCode, stdout, stderr, wasm: exitCode === 0 && output instanceof File ? output.data : null };
}
