import {createCCompiler} from '../../assets/js/c-compiler/index.js';
const target=document.querySelector('#results');
const compiler=createCCompiler();
try {
 const result=await compiler.compile({files:{'control.c':'float step(float x){return x*2;}'},entryPoints:['step'],noMain:true});
 if(result.exitCode!==0 || !result.wasm) throw Error(result.stderr || 'Compilation failed');
 const runWorker=new Worker(new URL('./c-compiler-exec.js',import.meta.url),{type:'module'});
 const value=await new Promise((resolve,reject)=>{runWorker.onmessage=e=>resolve(e.data);runWorker.onerror=reject;runWorker.postMessage(result.wasm);});
 runWorker.terminate();
 if(value!==2.5) throw Error('Wrong result: '+JSON.stringify(value));
 target.textContent='PASS';
} catch(error){target.textContent='FAIL: '+error.message;} finally {compiler.dispose();}
