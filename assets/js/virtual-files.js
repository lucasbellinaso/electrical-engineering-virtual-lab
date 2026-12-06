// Shared, transport-neutral, byte-exact virtual files. No DOM, Node imports, disk or network.
export const FILE_PROTOCOL = 'eevl-files/1';
export const FILE_LIMITS = Object.freeze({maxFiles:64,maxFileBytes:20*1024*1024,maxTotalBytes:40*1024*1024});
const MIME = Object.freeze({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',svg:'image/svg+xml',gif:'image/gif',webp:'image/webp',csv:'text/csv',txt:'text/plain',json:'application/json',pdf:'application/pdf',zip:'application/zip',mat:'application/octet-stream',evls:'text/plain'});
export function validateFilePath(path) {
  if(typeof path!=='string'||!path||path.length>1024||path!==path.normalize('NFC'))throw new TypeError('Invalid file path');
  const parts=path.split('/');
  if(parts.length>24||parts.some(p=>!p||p.length>240||p.trim()!==p||p==='.'||p==='..'||/[\\:*?"<>|\x00-\x1f\x7f]/.test(p)||p.endsWith('.')||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))throw new TypeError('Invalid file path');
  return path;
}
export function inferFileMime(path) {
  validateFilePath(path);
  const ext=path.split('/').pop().split('.').pop().toLowerCase();
  return Object.hasOwn(MIME,ext)?MIME[ext]:'application/octet-stream';
}
function validateMime(mime) {
  if(typeof mime!=='string'||mime.length>127||!/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(mime))throw new TypeError('Invalid MIME');
  return mime.toLowerCase();
}
function limitsOf(options={}) {
  const limits={...FILE_LIMITS,...options};
  for(const k of Object.keys(limits))if(!Object.hasOwn(FILE_LIMITS,k)||!Number.isSafeInteger(limits[k])||limits[k]<0||limits[k]>FILE_LIMITS[k])throw new RangeError('Invalid file limit');
  return limits;
}
function asBytes(data) {
  if(typeof data==='string')return new TextEncoder().encode(data);
  if(data instanceof ArrayBuffer)return new Uint8Array(data);
  if(ArrayBuffer.isView(data))return new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
  throw new TypeError('Expected text or binary bytes');
}
export function bytesToBase64(data) {
  const bytes=asBytes(data);let text='';
  for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(text);
}
export function base64ToBytes(text,maxBytes=FILE_LIMITS.maxFileBytes) {
  if(!Number.isSafeInteger(maxBytes)||maxBytes<0||maxBytes>FILE_LIMITS.maxFileBytes)throw new RangeError('Invalid byte limit');
  if(typeof text!=='string'||text.length>4*Math.ceil(maxBytes/3)||text.length%4!==0||/[^A-Za-z0-9+/=]/.test(text)||! /^(?:[A-Za-z0-9+/]*)(?:={1,2})?$/.test(text))throw new TypeError('Invalid Base64');
  const raw=atob(text);
  if(raw.length>maxBytes)throw new RangeError('File too large');
  if(btoa(raw)!==text)throw new TypeError('Noncanonical Base64');
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
export async function sha256Bytes(data) {
  const hash=await globalThis.crypto.subtle.digest('SHA-256',asBytes(data));
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
// Case-insensitive collisions and file/directory conflicts are rejected for portable paths.
const pathKey=path=>path.toLowerCase().normalize('NFC');
export function createVirtualFiles(options={}) {
  const limits=limitsOf(options), entries=new Map();let total=0;
  function write(path,data,{mime=inferFileMime(path),overwrite=false}={}) {
    validateFilePath(path);mime=validateMime(mime);const bytes=asBytes(data);
    const key=pathKey(path),old=entries.get(key);
    if(old&&(!overwrite||old.filename!==path))throw new Error('File already exists');
    for(const other of entries.keys())if(other!==key&&(other.startsWith(key+'/')||key.startsWith(other+'/')))throw new Error('File/directory path conflict');
    const nextTotal=total-(old?.bytes.length??0)+bytes.length;
    if(bytes.length>limits.maxFileBytes||nextTotal>limits.maxTotalBytes||entries.size+(old?0:1)>limits.maxFiles)throw new RangeError('Virtual file limit exceeded');
    entries.set(key,{filename:path,mime,bytes:Uint8Array.from(bytes)});total=nextTotal;
  }
  function find(path){validateFilePath(path);const e=entries.get(pathKey(path));return e?.filename===path?e:undefined;}
  function read(path){const e=find(path);if(!e)throw new Error('File not found');return {filename:e.filename,mime:e.mime,bytes:Uint8Array.from(e.bytes)};}
  function remove(path){const e=find(path);if(!e)return false;entries.delete(pathKey(path));total-=e.bytes.length;return true;}
  function list(){return [...entries.values()].map(e=>({filename:e.filename,mime:e.mime,size:e.bytes.length})).sort((a,b)=>a.filename<b.filename?-1:a.filename>b.filename?1:0);}
  return Object.freeze({write,read,remove,list,has:path=>!!find(path),readText:path=>new TextDecoder('utf-8',{fatal:true}).decode(read(path).bytes),get totalBytes(){return total;},get count(){return entries.size;}});
}
const TEXT_MIME=/^(?:text\/[a-z0-9.+-]+|application\/(?:json|xml|x-ndjson)|image\/svg\+xml)$/;
export const isTextMime=mime=>TEXT_MIME.test(String(mime).toLowerCase());
function utf8Text(bytes) {
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return null;}
}
export async function encodeVirtualFiles(store,{text=false}={}) {
  // Take a snapshot before awaiting hashes so concurrent writes cannot change this transfer.
  // With {text:true}, valid UTF-8 files of a textual MIME are written as encoding "utf8" (readable, no Base64 overhead); all others stay Base64.
  const files=store.list().map(({filename})=>store.read(filename));
  return {protocol:FILE_PROTOCOL,files:await Promise.all(files.map(async({filename,mime,bytes})=>{
    const asText=text&&isTextMime(mime)?utf8Text(bytes):null;
    return {filename,mime,size:bytes.length,sha256:await sha256Bytes(bytes),...(asText!==null?{encoding:'utf8',content:asText}:{encoding:'base64',content:bytesToBase64(bytes)})};
  }))};
}
export async function decodeVirtualFiles(bundle,options={}) {
  const limits=limitsOf(options);
  if(!bundle||bundle.protocol!==FILE_PROTOCOL||!Array.isArray(bundle.files)||bundle.files.length>limits.maxFiles)throw new TypeError('Invalid file bundle');
  // Validate all advertised sizes before decoding; also enforce actual lengths and hashes.
  let total=0;const enc=new TextEncoder(),prepared=[];
  for(const f of bundle.files){
    if(!f||typeof f!=='object'||Array.isArray(f))throw new TypeError('Invalid file record');
    if(f.encoding==='utf8'){
      // Text record: only filename and content are required. size / sha256 / mime are optional and, when given, must match.
      if(typeof f.content!=='string'||(f.size!==undefined&&!Number.isSafeInteger(f.size))||(f.sha256!==undefined&&!(typeof f.sha256==='string'&&/^[0-9a-f]{64}$/.test(f.sha256)))||f.content.length>limits.maxFileBytes)throw new TypeError('Invalid file record');
      validateFilePath(f.filename);const mime=validateMime(f.mime??inferFileMime(f.filename)),bytes=enc.encode(f.content);
      if(bytes.length>limits.maxFileBytes||(f.size!==undefined&&f.size!==bytes.length))throw new TypeError('Invalid file record');
      total+=bytes.length;if(total>limits.maxTotalBytes)throw new RangeError('Bundle too large');
      prepared.push({f,bytes,mime});continue;
    }
    if(!Number.isSafeInteger(f.size)||f.size<0||f.size>limits.maxFileBytes||f.encoding!=='base64'||typeof f.sha256!=='string'||!/^[0-9a-f]{64}$/.test(f.sha256)||typeof f.content!=='string'||f.content.length!==4*Math.ceil(f.size/3))throw new TypeError('Invalid file record');
    validateFilePath(f.filename);validateMime(f.mime);total+=f.size;if(total>limits.maxTotalBytes)throw new RangeError('Bundle too large');
    prepared.push({f,bytes:null});
  }
  const store=createVirtualFiles(limits);
  for(const {f,bytes:given,mime} of prepared){
    const bytes=given??base64ToBytes(f.content,f.size);
    if(given){if(f.sha256!==undefined&&await sha256Bytes(bytes)!==f.sha256)throw new Error('File integrity mismatch');store.write(f.filename,bytes,{mime});continue;}
    if(bytes.length!==f.size||await sha256Bytes(bytes)!==f.sha256)throw new Error('File integrity mismatch');
    store.write(f.filename,bytes,{mime:f.mime});
  }
  return store;
}
