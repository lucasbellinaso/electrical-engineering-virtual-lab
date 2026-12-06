// Node-only adapter for trusted engineering scripts. Never accepts raw JavaScript.
import {runScript} from '../tests/helpers/run-script.mjs';
import {createVirtualFiles,decodeVirtualFiles,encodeVirtualFiles} from '../assets/js/virtual-files.js';
import {virtualRunFiles,createScriptFileOutputs,virtualSourceFiles} from '../assets/js/script/exec/virtual-file-adapter.js';
import {renderHeadlessFigure} from '../experiments/script-studio/headless-figures.js';
import {MAX_FILE_REQUEST_BYTES} from '../assets/js/file-transport.js';
const tool='script-studio.run';
const envelope=(ok,payload)=>({protocol:'eevl-tools/1',tool,ok,...payload});
let output;
try {
  if (!process.permission || !process.execArgv.includes('--disallow-code-generation-from-strings')) throw Error('Run with Node permission model and disallowed string code generation as documented');
  let size=0;const chunks=[];
  for await(const chunk of process.stdin){size+=chunk.length;if(size>MAX_FILE_REQUEST_BYTES)throw Error('Request too large');chunks.push(chunk);}
  const req=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  if(!req||req.tool!==tool||Object.keys(req).some(k=>!['tool','input'].includes(k))||!req.input||Object.keys(req.input).some(k=>!['code','files'].includes(k))||typeof req.input.code!=='string'||req.input.code.length>65536)throw Error('Invalid request');
  const input=req.input.files===undefined?createVirtualFiles():await decodeVirtualFiles(req.input.files);
  const start=performance.now();
  const records=virtualRunFiles(input);
  const r=await runScript(req.input.code,{mode:'fast',format:'long',lang:'en',files:{virtual:true,virtualFiles:records},externalFiles:virtualSourceFiles(records)});
  const out=createScriptFileOutputs();out.accept({type:'files-out',files:r.filesOut});
  if(r.ok){out.accept({type:'fig-export',requests:r.figureExports});for(const request of r.figureExports)await out.acceptFigure(request,renderHeadlessFigure(request));}
  output=envelope(r.ok,{result:{ok:r.ok,console:r.text.slice(-200000),truncated:r.text.length>200000,errors:r.error?[r.error]:[],stats:{ok:r.ok,ms:performance.now()-start},...(r.ok?{fileBundle:await encodeVirtualFiles(out.store)}:{})}});
} catch(e){output=envelope(false,{error:String(e.message??e)});}
process.stdout.write(JSON.stringify(output)+'\n');
