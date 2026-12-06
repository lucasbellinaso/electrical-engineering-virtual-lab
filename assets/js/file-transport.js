// Transport-neutral helpers. ZIP uses the standard STORE method (no compression).
import {createVirtualFiles,validateFilePath,FILE_LIMITS,encodeVirtualFiles,decodeVirtualFiles} from './virtual-files.js';
export const MAX_FILE_REQUEST_BYTES=64*1024*1024;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const table=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0;});
function crc(bytes){let c=0xffffffff;for(const b of bytes)c=(c>>>8)^table[(c^b)&255];return (c^0xffffffff)>>>0;}
const view=a=>new DataView(a.buffer,a.byteOffset,a.byteLength);
const put16=(d,o,n)=>d.setUint16(o,n,true),put32=(d,o,n)=>d.setUint32(o,n,true);
const get16=(d,o)=>d.getUint16(o,true),get32=(d,o)=>d.getUint32(o,true);
const join=parts=>{const a=new Uint8Array(parts.reduce((s,p)=>s+p.length,0));let o=0;for(const p of parts){a.set(p,o);o+=p.length;}return a;};
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
export function encodeStoredZip(store){
 const local=[],central=[];let offset=0,centralSize=0;
 for(const {filename} of store.list()){
  const {bytes}=store.read(filename),name=enc.encode(filename),sum=crc(bytes),h=new Uint8Array(30),c=new Uint8Array(46),d=view(h),v=view(c);
  put32(d,0,0x04034b50);put16(d,4,20);put16(d,6,0x800);put16(d,12,33);put32(d,14,sum);put32(d,18,bytes.length);put32(d,22,bytes.length);put16(d,26,name.length);
  put32(v,0,0x02014b50);put16(v,4,20);put16(v,6,20);put16(v,8,0x800);put16(v,14,33);put32(v,16,sum);put32(v,20,bytes.length);put32(v,24,bytes.length);put16(v,28,name.length);put32(v,42,offset);
  local.push(h,name,bytes);central.push(c,name);offset+=h.length+name.length+bytes.length;centralSize+=c.length+name.length;
 }
 const e=new Uint8Array(22),d=view(e);put32(d,0,0x06054b50);put16(d,8,store.count);put16(d,10,store.count);put32(d,12,centralSize);put32(d,16,offset);
 return join([...local,...central,e]);
}
// Deliberately strict ZIP subset: only single-disk, nonencrypted STORE entries,
// no extra fields, descriptors, comments, directories, links or ZIP64.
export function decodeStoredZip(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<22||bytes.length>MAX_FILE_REQUEST_BYTES)throw Error('Invalid ZIP size');
 const d=view(bytes),end=bytes.length-22,need=(ok)=>{if(!ok)throw Error('Invalid or unsupported STORE ZIP');};
 need(get32(d,end)===0x06054b50&&get16(d,end+4)===0&&get16(d,end+6)===0&&get16(d,end+20)===0);
 const count=get16(d,end+10),start=get32(d,end+16);need(count<=FILE_LIMITS.maxFiles&&get16(d,end+8)===count&&start<=end&&start+get32(d,end+12)===end);
 const store=createVirtualFiles();let p=start,q=0;
 for(let i=0;i<count;i++){
  need(p+46<=end&&get32(d,p)===0x02014b50&&[0,0x800].includes(get16(d,p+8))&&get16(d,p+10)===0&&get16(d,p+30)===0&&get16(d,p+32)===0&&get16(d,p+34)===0&&get32(d,p+38)===0);
  const n=get16(d,p+28),size=get32(d,p+24),sum=get32(d,p+16);need(n>0&&p+46+n<=end&&size<=FILE_LIMITS.maxFileBytes&&get32(d,p+20)===size&&get32(d,p+42)===q&&q+30<=start);
  const name=bytes.subarray(p+46,p+46+n);need(get32(d,q)===0x04034b50&&get16(d,q+6)===get16(d,p+8)&&get16(d,q+8)===0&&get32(d,q+14)===sum&&get32(d,q+18)===size&&get32(d,q+22)===size&&get16(d,q+26)===n&&get16(d,q+28)===0&&q+30+n+size<=start);
  need(equal(name,bytes.subarray(q+30,q+30+n)));const filename=dec.decode(name);validateFilePath(filename);const data=bytes.subarray(q+30+n,q+30+n+size);need(crc(data)===sum);
  store.write(filename,data);p+=46+n;q+=30+n+size;
 }
 need(p===end&&q===start);return store;
}
// Metadata retains MIME and SHA-256 even when the payload uses an external binary transport.
export async function fileManifest(store){const bundle=await encodeVirtualFiles(store);return {protocol:bundle.protocol,files:bundle.files.map(({content,encoding,...meta})=>meta)};}
export async function verifyExternalFiles(store,manifest){
 if(!manifest||manifest.protocol!=='eevl-files/1'||!Array.isArray(manifest.files)||manifest.files.length!==store.count)throw Error('Invalid external file manifest');
 const actual=await fileManifest(store),byName=new Map(actual.files.map(f=>[f.filename,f]));const result=createVirtualFiles();
 for(const meta of manifest.files){
  const f=byName.get(meta.filename);if(!f||f.size!==meta.size||f.sha256!==meta.sha256)throw Error('External file integrity mismatch');
  result.write(meta.filename,store.read(meta.filename).bytes,{mime:meta.mime});byName.delete(meta.filename);
 }
 return result;
}
export {encodeVirtualFiles,decodeVirtualFiles};
