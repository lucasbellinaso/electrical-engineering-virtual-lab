const out=[];try{await WebAssembly.compile(await (await fetch('../dist/eevl_kernels.wasm')).arrayBuffer());out.push('main: ok');}catch(e){out.push('main: '+e.message);}
const w=new Worker('w.js');out.push(await new Promise(r=>{w.onmessage=e=>r(e.data);w.postMessage(1);}));document.title=out.join(' | ');
