// Runs two compiled controllers (the raw and the hardened one) for 500 pseudo-random steps and compares the outputs.
self.onmessage = async ({data}) => {
  try {
    const inst = async (bytes) => (await WebAssembly.instantiate(await WebAssembly.compile(bytes), {})).exports;
    const names = (bytes) => WebAssembly.Module.customSections(new WebAssembly.Module(bytes), 'name').length;
    const a = await inst(data.a), b = await inst(data.b);
    let seed = 12345, same = true;
    const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 * 20 - 10; };
    const ia = a.__eevl_inputs() / 4, oa = a.__eevl_outputs() / 4, ib = b.__eevl_inputs() / 4, ob = b.__eevl_outputs() / 4;
    for (let i = 0; i < 500 && same; i++) {
      const x = rand(), y = rand();
      const ma = new Float32Array(a.memory.buffer), mb = new Float32Array(b.memory.buffer);
      ma[ia] = x; ma[ia + 1] = y; a.__eevl_step(); mb[ib] = x; mb[ib + 1] = y; b.__eevl_step();
      same = new Float32Array(a.memory.buffer)[oa] === new Float32Array(b.memory.buffer)[ob];
    }
    self.postMessage({same, namesA: names(data.a), namesB: names(data.b)});
  } catch (error) { self.postMessage({error: String(error?.message || error)}); }
};
