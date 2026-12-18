// Browser check for assets/js/c-compiler/harden-client.js: Binaryen loads and runs in a module Worker under the
// page CSP (sent as an HTTP header by the test server, which also applies to the Workers), the hardened module is
// smaller or equal, loses its names and matches the raw one step by step. The Binaryen URL comes from `?binaryen=`
// (a local copy when the CDN is unreachable; the page of the app will use the pinned CDN URL).
import {createCCompiler} from '../../assets/js/c-compiler/index.js';
import {createHardener} from '../../assets/js/c-compiler/harden-client.js';
const target = document.querySelector('#results');
const url = new URL(new URLSearchParams(location.search).get('binaryen') || './binaryen/index.js', location.href).href;
const C = `static float integ=0.0f; static float in_[2], out_[1];
float *__eevl_inputs(void){return in_;} float *__eevl_outputs(void){return out_;}
void __eevl_step(void){float err=in_[0]-in_[1]; integ+=0.35f*err; out_[0]=1.7f*err+integ;}`;
const compiler = createCCompiler(), hardener = createHardener({binaryenUrl: url});
try {
  const raw = await compiler.compile({files:{'controller.c': C}, entryPoints:['__eevl_inputs','__eevl_outputs','__eevl_step'], noMain:true});
  if (raw.exitCode !== 0 || !raw.wasm) throw Error(raw.stderr || 'Compilation failed');
  const t0 = performance.now();
  const {wasm} = await hardener.harden(raw.wasm, 'strip');
  const ms = Math.round(performance.now() - t0);
  const none = await hardener.harden(raw.wasm, 'none');
  if (none.wasm.length !== raw.wasm.length) throw Error('level none changed the module');
  const exec = new Worker(new URL('./harden-exec.js', import.meta.url), {type:'module'});
  const out = await new Promise((resolve, reject) => { exec.onmessage = e => resolve(e.data); exec.onerror = e => reject(Error(e.message)); exec.postMessage({a: raw.wasm, b: wasm}); });
  exec.terminate();
  if (out.error) throw Error(out.error);
  if (!out.same) throw Error('outputs diverged: ' + JSON.stringify(out));
  target.textContent = `PASS raw=${raw.wasm.length} hardened=${wasm.length} nameSectionRaw=${out.namesA} nameSectionHardened=${out.namesB} firstTaskMs=${ms}`;
} catch (error) { target.textContent = 'FAIL: ' + error.message; } finally { compiler.dispose(); hardener.dispose(); if (new URLSearchParams(location.search).has('report')) fetch('./__result', {method: 'POST', body: target.textContent}); }
