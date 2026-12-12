#!/usr/bin/env node
// Compila native/kernels (Rust -> WebAssembly) e copia para assets/wasm/eevl-kernels.wasm.
// --check: recompila e falha se o binário versionado for diferente (build reproduzível; usado na CI).
// Requer rustup (a versão vem de native/kernels/rust-toolchain.toml). Ferramenta de desenvolvimento: os aplicativos
// usam o binário versionado e, sem ele, o JavaScript (docs/WASM-KERNELS.md).
import { spawnSync } from 'node:child_process';
import { readFileSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const crate = root + 'native/kernels';
const built = crate + '/target/wasm32-unknown-unknown/release/eevl_kernels.wasm';
const shipped = root + 'assets/wasm/eevl-kernels.wasm';
const r = spawnSync('cargo', ['build', '--release', '--locked', '--target', 'wasm32-unknown-unknown'], { cwd: crate, stdio: 'inherit' });
if (r.status !== 0) process.exit(r.status ?? 1);
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
if (process.argv.includes('--check')) {
  const a = sha(built), b = sha(shipped);
  console.log(`compilado ${a}\nversionado ${b}`);
  if (a !== b) { console.error('assets/wasm/eevl-kernels.wasm não corresponde ao código em native/kernels: rode node scripts/build-wasm-kernels.mjs e versione o resultado.'); process.exit(1); }
  console.log('Binário WebAssembly idêntico ao versionado.');
} else {
  copyFileSync(built, shipped);
  console.log(`assets/wasm/eevl-kernels.wasm ${sha(shipped)}`);
}
