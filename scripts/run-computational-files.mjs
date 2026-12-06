// Trusted local binary/STORE ZIP adapter. Explicit manifest and source files only.
// The numerical child retains its original restricted Node permission model.
import {readFile,lstat,realpath,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,sep} from 'node:path';
import {spawn} from 'node:child_process';
import {createVirtualFiles,validateFilePath,decodeVirtualFiles,encodeVirtualFiles,FILE_LIMITS} from '../assets/js/virtual-files.js';
import {decodeStoredZip,encodeStoredZip,fileManifest,verifyExternalFiles,MAX_FILE_REQUEST_BYTES} from '../assets/js/file-transport.js';
let output;
const fail=e=>({protocol:'eevl-tools/1',tool:'script-studio.run',ok:false,error:String(e.message??e)});
try{
 const [mode,manifestPath,source,dest]=process.argv.slice(2);
 if(!['binary','zip'].includes(mode)||!manifestPath||!source||!dest)throw Error('Usage: run-computational-files.mjs binary|zip MANIFEST INPUT NEW_OUTPUT_DIRECTORY');
 const readBounded=async(path,max)=>{const st=await lstat(path);if(!st.isFile()||st.size>max)throw Error('Invalid input file');const data=await readFile(path);if(data.length>max)throw Error('Input size exceeded');return data;};
 const manifest=JSON.parse(await readBounded(manifestPath,256*1024));
 if(!Array.isArray(manifest.files)||manifest.files.length>FILE_LIMITS.maxFiles)throw Error('Invalid manifest');
 let store=createVirtualFiles();
 if(mode==='zip')store=decodeStoredZip(await readBounded(source,MAX_FILE_REQUEST_BYTES));
 else {
  const root=await realpath(source);let total=0;
  for(const f of manifest.files){
   validateFilePath(f.filename);if(!Number.isSafeInteger(f.size)||f.size<0||f.size>FILE_LIMITS.maxFileBytes||(total+=f.size)>FILE_LIMITS.maxTotalBytes)throw Error('Invalid input sizes');
   const target=resolve(root,...f.filename.split('/'));if(!target.startsWith(root+sep)||await realpath(target)!==target)throw Error('Invalid input path or symlink');
   store.write(f.filename,await readBounded(target,f.size),{mime:f.mime});
  }
 }
 store=await verifyExternalFiles(store,manifest);
 let size=0;const chunks=[];for await(const chunk of process.stdin){size+=chunk.length;if(size>400000)throw Error('Request too large');chunks.push(chunk);}
 const request=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(request?.tool!=='script-studio.run'||!request.input||Object.keys(request.input).some(k=>k!=='code'))throw Error('Invalid request');
 request.input.files=await encodeVirtualFiles(store);
 const result=await new Promise((ok,bad)=>{
  const child=spawn(process.execPath,['--permission','--allow-fs-read=.','--disallow-code-generation-from-strings','--max-old-space-size=512','scripts/run-computational-script.mjs'],{stdio:['pipe','pipe','pipe'],env:{}});
  let n=0;const parts=[];const timer=setTimeout(()=>{child.kill();bad(Error('Execution timeout'));},30000);
  child.on('error',e=>{clearTimeout(timer);bad(e);});child.stdin.on('error',()=>{});child.stderr.resume();
  child.stdout.on('data',b=>{n+=b.length;if(n>MAX_FILE_REQUEST_BYTES){child.kill();bad(Error('Response too large'));}else parts.push(b);});
  child.on('close',code=>{clearTimeout(timer);try{if(code!==0)throw Error('Numerical child failed');ok(JSON.parse(Buffer.concat(parts).toString('utf8')));}catch(e){bad(e);}});
  child.stdin.end(JSON.stringify(request));
 });
 output=result;
 if(result.ok){
  const out=await decodeVirtualFiles(result.result.fileBundle),root=resolve(dest);
  await mkdir(root);
  const meta=await fileManifest(out);
  await writeFile(resolve(root,'manifest.json'),JSON.stringify(meta,null,2)+'\n',{flag:'wx'});
  if(mode==='zip')await writeFile(resolve(root,'files.zip'),encodeStoredZip(out),{flag:'wx'});
  else{
   const dir=resolve(root,'files');await mkdir(dir);
   for(const f of out.list()){const target=resolve(dir,...f.filename.split('/'));if(!target.startsWith(dir+sep))throw Error('Invalid output path');await mkdir(dirname(target),{recursive:true});await writeFile(target,out.read(f.filename).bytes,{flag:'wx'});}
  }
  delete result.result.fileBundle;result.result.fileManifest=meta;
 }
}catch(e){output=fail(e);}
process.stdout.write(JSON.stringify(output)+'\n');
