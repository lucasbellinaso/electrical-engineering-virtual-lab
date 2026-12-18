#!/usr/bin/env node
// Standalone CLI for a manufacturer's black-box Fast Sim controller: compiles their C sources with
// the project's own WCC compiler, then (by default) hardens the result with Binaryen. The C source
// is only ever read from local files and is never written anywhere by this tool; only the .wasm it
// prints a path to is meant to be shared, for import into the Fast Sim black-box controller block.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createHash } from 'node:crypto';
import { compileBlackBox } from './compile.mjs';
import { obfuscate, OBFUSCATION_LEVELS } from './obfuscate.mjs';

// The Fast Sim black-box controller contract (assets/js/fastsim/simple-c.js:simpleCExports): three
// exported functions and the module's memory. See this directory's README.md for the full contract.
const EEVL_EXPORTS = Object.freeze(['__eevl_inputs', '__eevl_outputs', '__eevl_step']);

function parseArgs(argv) {
  const args = { out: null, level: 'strip', files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') args.out = argv[++i];
    else if (a === '--level') args.level = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
    else if (a.startsWith('-')) throw new Error(`cli: unknown option '${a}'`);
    else args.files.push(a);
  }
  return args;
}

function usage() {
  return [
    'Usage: node src/cli.mjs --out <controller.wasm> [--level none|strip] <file1.c> [file2.c ...]',
    '',
    `--level (default strip): ${OBFUSCATION_LEVELS.join(' | ')}; see README.md for what each protects.`,
    '',
    'Each .c/.h file is read from disk, under its own basename; at least one .c file must implement',
    `the Fast Sim black-box controller contract: it must define (directly or via other .c files) a`,
    `memory and export ${EEVL_EXPORTS.join(', ')}. See README.md for the contract and an example.`,
  ].join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.out || !args.files.length) {
    console.log(usage());
    process.exitCode = args.help ? 0 : 1;
    return;
  }
  const files = {};
  for (const path of args.files) {
    if (!/\.(c|h)$/.test(path)) throw new Error(`cli: not a .c/.h file: ${path}`);
    const name = basename(path);
    if (name in files) throw new Error(`cli: duplicate file name once basenames collide: ${name}`);
    files[name] = readFileSync(path, 'utf8');
  }
  const raw = await compileBlackBox({ files, entryPoints: EEVL_EXPORTS });
  const wasm = obfuscate(raw, args.level);
  writeFileSync(args.out, wasm);
  const hash = createHash('sha256').update(wasm).digest('hex');
  console.log(`wrote ${args.out} (${wasm.length} bytes, level=${args.level}, sha256=${hash})`);
}

main().catch((err) => {
  console.error(String(err?.stack || err));
  process.exitCode = 1;
});
