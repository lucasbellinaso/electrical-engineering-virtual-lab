onmessage=async()=>{try{await WebAssembly.compile(await (await fetch('../dist/eevl_kernels.wasm')).arrayBuffer());postMessage('worker: ok');}catch(e){postMessage('worker: '+e.message);}};
