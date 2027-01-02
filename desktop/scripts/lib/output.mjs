// The folder a builder of EEVL Desktop writes into is emptied first, so it must be a dedicated folder: never the
// repository, one of its ancestors, or a folder with other content. Accepted: a folder that does not exist, an empty
// one, or one that holds `marker` (what this builder wrote there before). Inside the repository only artifacts/ is used.
import {readdir, rm, stat} from 'node:fs/promises';
import {isAbsolute, relative, resolve} from 'node:path';

export async function prepareOutput(out, {repo, marker}) {
  const target = resolve(out), root = resolve(repo);
  const up = relative(target, root);
  if (up === '' || (!up.startsWith('..') && !isAbsolute(up))) throw Error(`refusing to empty ${target}: it is the repository or holds it`);
  const rel = relative(root, target);
  if (!rel.startsWith('..') && !isAbsolute(rel) && rel.split(/[\\/]/)[0] !== 'artifacts') throw Error(`refusing to write into ${target}: inside the repository only artifacts/ is for built output`);
  const info = await stat(target).catch(() => null);
  if (info) {
    if (!info.isDirectory()) throw Error(`refusing to empty ${target}: it is not a folder`);
    const names = await readdir(target);
    if (names.length && !names.includes(marker)) throw Error(`refusing to empty ${target}: it has other content (no ${marker})`);
    await rm(target, {recursive: true, force: true});
  }
  return target;
}
