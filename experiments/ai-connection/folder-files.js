// Project-folder transport: the person picks a folder once; scripts read it with readmatrix/fopen and their output files are
// written back to it, so no file content has to pass through the conversation. Works on any FileSystemDirectoryHandle.
import {createVirtualFiles,validateFilePath} from '../../assets/js/virtual-files.js';
import {listDirectory,writeDirectoryFile} from '../../assets/js/project-directory.js?v=1.1.183';

const SKIP_DIRS = new Set(['.git', 'node_modules', '.vscode', '.idea']);
export const FOLDER_LIMITS = Object.freeze({maxDepth: 4, maxEntries: 2000});

/** Reads the folder into a virtual store. Files over the store limits or with names the store rejects are listed in `skipped`. */
export async function readFolder(root, {maxDepth = FOLDER_LIMITS.maxDepth, maxEntries = FOLDER_LIMITS.maxEntries} = {}) {
  const store = createVirtualFiles(), read = [], skipped = [];
  let seen = 0;
  async function walk(dir, prefix, depth) {
    for (const entry of await listDirectory(dir, prefix)) {
      if (++seen > maxEntries) throw new Error('Project folder has too many entries');
      if (entry.kind === 'directory') {
        if (depth >= maxDepth || SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) { skipped.push(entry.path + '/'); continue; }
        await walk(entry.handle, entry.path, depth + 1); continue;
      }
      try {
        validateFilePath(entry.path);
        const file = await entry.handle.getFile();
        store.write(entry.path, new Uint8Array(await file.arrayBuffer()));
        read.push(entry.path);
      } catch { skipped.push(entry.path); }
    }
  }
  await walk(root, '', 0);
  return {store, read, skipped};
}

/** Writes every file of `store` (the script's outputs) into the folder; returns [{filename,size}]. */
export async function writeFolder(root, store) {
  const written = [];
  for (const {filename, size} of store.list()) {
    await writeDirectoryFile(root, filename, store.read(filename).bytes);
    written.push({filename, size});
  }
  return written;
}
