// SHA256SUMS of a release folder (D3): every file of the folder but the list and its signature, signed with the
// release's key (raw Ed25519, checkable with OpenSSL, docs/EEVL-DESKTOP-D3.md).
import {sign} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {sha256} from '../../src/package-store.mjs';
import {SUMS, SUMS_SIGNATURE} from '../../src/store.mjs';

export async function writeSums(out, key) {
  const lines = [];
  const walk = async (dir, prefix) => {
    for (const e of (await readdir(dir, {withFileTypes: true})).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(join(dir, e.name), path);
      else if (![SUMS, SUMS_SIGNATURE].includes(path)) lines.push(`${sha256(await readFile(join(dir, e.name)))}  ${path}`);
    }
  };
  await walk(out, '');
  const sums = Buffer.from(lines.join('\n') + '\n');
  await writeFile(join(out, SUMS), sums);
  await writeFile(join(out, SUMS_SIGNATURE), sign(null, sums, key));
  return lines.length;
}
