// Browser-local directory infrastructure. No application-specific file extensions or runtime dependencies.
/** Minimum interval between two automatic re-listings of the folder (when the window regains focus). */
export const REFRESH_MIN_MS = 2000;
/** Is this a usable FileSystemDirectoryHandle (a value read back from IndexedDB may be damaged or of another type)? */
export const isDirHandle = (h) => !!h && typeof h === 'object' && h.kind === 'directory' && typeof h.name === 'string'
  && typeof h.entries === 'function' && typeof h.queryPermission === 'function' && typeof h.requestPermission === 'function';
/** queryPermission result -> action at page load: 'granted' reopens directly; anything else needs a user gesture ("Reopen"). */
export const restoreAction = (state) => (state === 'granted' ? 'open' : 'ask');
/** Should the folder be re-read now: a folder is open, no picker/listing is running and the minimum interval has passed. */
export const shouldRefresh = ({ hasDir, busy, now, last, minMs = REFRESH_MIN_MS }) => !!hasDir && !busy && (!last || now - last >= minMs);
export const imageMime = name => ({svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp'})[String(name).split('.').pop().toLowerCase()] || null;
export function validLeaf(name) {
  return typeof name==='string' && name.length>0 && name.length<=240 && name.trim()===name && name!=='.' && name!=='..' && !/[\\/:*?"<>|\x00-\x1f]/.test(name);
}
export async function listDirectory(parent, prefix='', lang='en') {
  const out=[];
  for await(const [name,handle] of parent.entries()) {
    if(handle.kind!=='file' && handle.kind!=='directory') continue;
    out.push({name,path:prefix?prefix+'/'+name:name,handle,parent,kind:handle.kind});
  }
  return out.sort((a,b)=>Number(b.kind==='directory')-Number(a.kind==='directory')||a.name.localeCompare(b.name,lang,{numeric:true,sensitivity:'base'}));
}
// Read only expanded directories; do not traverse the entire disk on every refresh.
export async function listVisibleDirectory(root, expanded, lang='en', {maxEntries=3000,maxDepth=24}={}) {
  const out=[];
  async function walk(parent,prefix,depth) {
    for(const entry of await listDirectory(parent,prefix,lang)) {
      if(out.length>=maxEntries) return;
      out.push({...entry,depth});
      if(entry.kind==='directory' && expanded.has(entry.path) && depth<maxDepth) {
        try {await walk(entry.handle,entry.path,depth+1);} catch {out.find(e=>e.path===entry.path).unreadable=true;}
      }
    }
  }
  await walk(root,'',0);return out;
}
export async function writeDirectoryFile(root,path,data) {
  const segments=String(path).split('/');
  if(!segments.every(validLeaf))throw new Error('Invalid relative file path');
  let dir=root;const leaf=segments.pop();
  for(const name of segments)dir=await dir.getDirectoryHandle(name,{create:true});
  const h=await dir.getFileHandle(leaf,{create:true});
  const stream=await h.createWritable();
  try{await stream.write(data);await stream.close();}catch(e){try{await stream.abort();}catch{}throw e;}
  return h;
}
export function downloadFile(name,data) {
  const blob=data instanceof Blob?data:new Blob([data],{type:'text/plain;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=name;a.hidden=true;document.body.append(a);
  try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
}
// Copy only after checking that the destination does not exist. Never delete the original on failed copy.
export async function renameDirectoryFile(entry,name) {
  if(!validLeaf(name)||entry.kind!=='file')throw Error('Invalid file name');
  if(name===entry.name)return entry.handle;
  const siblings=await listDirectory(entry.parent);
  if(siblings.some(e=>e.name.toLowerCase()===name.toLowerCase()&&e.name!==entry.name))throw Error('File exists');
  if(typeof entry.handle.move==='function'){await entry.handle.move(name);return entry.handle;}
  if(name.toLowerCase()===entry.name.toLowerCase())throw Error('Unsupported case-only rename');
  const file=await entry.handle.getFile();let created;
  try{created=await writeDirectoryFile(entry.parent,name,file);await entry.parent.removeEntry(entry.name);return created;}
  catch(e){if(created)await entry.parent.removeEntry(name).catch(()=>{});throw e;}
}
// Render SVG only in an img element (never insert SVG markup into the app DOM).
export function createImageViewer({closeLabel='Close',downloadLabel='Download'}={}) {
  const dialog=document.createElement('dialog');dialog.className='eevl-image-viewer';
  const header=document.createElement('header'), title=document.createElement('strong'), download=document.createElement('button'),close=document.createElement('button'),img=document.createElement('img');
  download.type=close.type='button';download.textContent=downloadLabel;close.textContent=closeLabel;
  header.append(title,download,close);dialog.append(header,img);document.body.append(dialog);
  let file=null, revision=0;
  function release(){revision++;file=null;img.removeAttribute('src');}
  dialog.addEventListener('close',release);close.addEventListener('click',()=>dialog.close());download.addEventListener('click',()=>{if(file)downloadFile(file.name,file);});
  return {async open(entry){const mime=imageMime(entry.name);if(!mime)throw Error('Unsupported image');const next=await entry.handle.getFile();if(next.size>20*1024*1024)throw Error('Image too large');release();const token=revision;const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(new Blob([next],{type:mime}));});if(token!==revision)return;file=next;title.textContent=entry.path;img.alt=entry.name;img.src=data;if(!dialog.open)dialog.showModal();},dispose(){release();dialog.remove();}};
}

// Generic quick-action component; labels and callbacks are supplied by the consuming application.
const ACTION_PATHS = {
  'i-open':'M3 7h7l2 2h9l-3 11H3z M3 7V4h7l2 3',
  'i-edit':'M4 20l1-4L16 5l3 3L8 19z M14 7l3 3',
  'i-rename':'M4 20h16 M6 16l1-4L16 3l4 4-9 9z',
  'i-copy':'M8 8h12v12H8z M4 16V4h12',
  'i-trash':'M4 6h16 M9 6V3h6v3 M6 6l1 14h10l1-14 M10 10v6 M14 10v6',
  'i-preview':'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  'i-download':'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',
  'i-chev-d':'M6 9l6 6 6-6',
  'i-chev-r':'M9 6l6 6-6 6'
};
export function createDirectoryActionIcons(actions,{translate=(key)=>key,document:doc=globalThis.document,useSprite=false}={}) {
  const group=doc.createElement('span');group.className='eevl-directory-actions s-fact';group.setAttribute('role','group');
  for(const action of actions) {
    const b=doc.createElement('button');b.type='button';b.className='eevl-directory-action s-fact-btn';b.tabIndex=-1;
    b.setAttribute('aria-label',translate(action.label,{name:action.name}));b.dataset.tip=action.disabled?(action.disabledTip||translate(action.tip)):translate(action.tip);
    b.title=b.dataset.tip;b.disabled=!!action.disabled;if(action.danger)b.classList.add('is-danger');
    const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),path=doc.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','s-ico');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
    if(!useSprite && ACTION_PATHS[action.icon]) {
      path.setAttribute('d',ACTION_PATHS[action.icon]);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.8');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);
    }else{const use=doc.createElementNS(ns,'use');use.setAttribute('href','#'+action.icon);svg.append(use);}
    b.append(svg);b.addEventListener('click',e=>{e.stopPropagation();action.onClick();});group.append(b);
  }
  return group;
}
export async function duplicateDirectoryFile(entry,word='copy') {
  if(entry.kind!=='file')throw Error('Not a file');
  const siblings=await listDirectory(entry.parent),used=new Set(siblings.map(e=>e.name.toLowerCase()));
  const dot=entry.name.lastIndexOf('.'),ext=dot>0?entry.name.slice(dot):'',base=dot>0?entry.name.slice(0,dot):entry.name;
  for(let i=1;i<=200;i++){
    const suffix=' - '+word+(i===1?'':' '+i)+ext,name=base.slice(0,Math.max(1,240-suffix.length))+suffix;
    if(!validLeaf(name)||used.has(name.toLowerCase()))continue;
    const file=await entry.handle.getFile();return {name,handle:await writeDirectoryFile(entry.parent,name,file)};
  }
  throw Error('No unused copy name');
}
// Native directory moves are not supported by every browser. Fall back only for empty folders,
// never recursively copy and delete a populated directory.
export async function renameDirectoryEntry(entry,name) {
  if(entry.kind==='file')return renameDirectoryFile(entry,name);
  if(entry.kind!=='directory'||!validLeaf(name))throw Error('Invalid directory name');
  if(name===entry.name)return entry.handle;
  if((await listDirectory(entry.parent)).some(e=>e.name.toLowerCase()===name.toLowerCase()&&e.name!==entry.name))throw Error('Destination exists');
  if(typeof entry.handle.move==='function'){
    try{await entry.handle.move(name);return entry.handle;}catch(e){if(e.name!=='NotSupportedError'&&e.name!=='InvalidStateError')throw e;}
  }
  if(name.toLowerCase()===entry.name.toLowerCase())throw Error('Unsupported case-only rename');
  if((await listDirectory(entry.handle)).length)throw Error('Nonempty directory rename not supported by browser');
  const dest=await entry.parent.getDirectoryHandle(name,{create:true});
  try{await entry.parent.removeEntry(entry.name);return dest;}catch(e){await entry.parent.removeEntry(name).catch(()=>{});throw e;}
}
export async function removeDirectoryEntry(entry,{recursive=false}={}) {
  if(entry.kind==='directory')return entry.parent.removeEntry(entry.name,{recursive:!!recursive});
  return entry.parent.removeEntry(entry.name);
}

// Complete project index, independent of the visible/expanded tree and of any language.
// Limits fail closed: an incomplete inventory must not resolve ambiguous symbols.
export async function indexProjectDirectory(root,{symbolOf=()=>null,isReserved=()=>false,maxEntries=10000,maxDepth=32}={}) {
  const entries=[], bySymbol=new Map(), conflicts=new Map();
  async function walk(parent,prefix,depth) {
    if(depth>maxDepth)throw Error('Project directory depth limit');
    for(const entry of await listDirectory(parent,prefix)) {
      if(entries.length>=maxEntries)throw Error('Project directory entry limit');
      entries.push({...entry,depth});
      if(entry.kind==='directory')await walk(entry.handle,entry.path,depth+1);
      else {
        const symbol=symbolOf(entry.name);
        if(symbol===null||symbol===undefined)continue;
        if(!bySymbol.has(symbol))bySymbol.set(symbol,[]);
        bySymbol.get(symbol).push(entry);
        if(isReserved(symbol))conflicts.set(entry.path,{kind:'reserved',symbol});
      }
    }
  }
  await walk(root,'',0);
  for(const [symbol,group] of bySymbol)if(group.length>1)
    for(const entry of group)if(!conflicts.has(entry.path))conflicts.set(entry.path,{kind:'duplicate',symbol});
  return {entries,bySymbol,conflicts};
}
export function projectNameConflict(index,name,{symbolOf=()=>null,isReserved=()=>false,exceptPath=null}={}) {
  const symbol=symbolOf(name);
  if(symbol===null||symbol===undefined)return null;
  if(isReserved(symbol))return {kind:'reserved',symbol};
  if(index?.bySymbol.get(symbol)?.some(e=>e.path!==exceptPath))return {kind:'duplicate',symbol};
  return null;
}
