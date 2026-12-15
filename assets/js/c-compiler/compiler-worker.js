import { compileWithWcc } from './compile-core.js';
self.onmessage = async ({data}) => {
  try {
    const base = new URL('../../vendor/wcc/1/', import.meta.url);
    const [wasm, root] = await Promise.all([fetch(new URL('cc.wasm', base)), fetch(new URL('sysroot.json', base))]);
    if (!wasm.ok || !root.ok) throw new Error('Compiler resources unavailable');
    const result = await compileWithWcc(data.payload, {wasmBytes: await wasm.arrayBuffer(), sysroot: await root.json()});
    self.postMessage({id:data.id, type:'result', result});
  } catch (error) { self.postMessage({id:data.id,type:'error',message:String(error?.message || error)}); }
};
