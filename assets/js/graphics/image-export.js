// Browser SVG/PNG export shared by plot renderers. PNG resolution is physical DPI, not devicePixelRatio.
export const svgDataUrl=svg=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
export function decodeSvgDataUrl(url){
 const comma=url.indexOf(','),head=url.slice(0,comma);
 if(comma<0||!head.startsWith('data:image/svg+xml'))throw Error('Invalid SVG URL');
 return /;base64/i.test(head)?new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(url.slice(comma+1)),c=>c.charCodeAt(0))):decodeURIComponent(url.slice(comma+1));
}
export function pngDimensions(width,height,dpi=96){
 if(![width,height,dpi].every(x=>Number.isFinite(x)&&x>0))throw Error('Invalid image dimensions');
 const w=Math.max(1,Math.round(width*dpi/96)),h=Math.max(1,Math.round(height*dpi/96));
 if(w>16384||h>16384||w*h>64*1024*1024)throw Error('PNG pixel budget exceeded');
 return {width:w,height:h};
}
export function pngWithDpi(bytes,dpi){
 if(!(bytes instanceof Uint8Array)||bytes.length<33||!Number.isFinite(dpi)||dpi<=0||dpi/0.0254>0xffffffff)throw Error('Invalid PNG or resolution');
 if(![137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x))throw Error('Invalid PNG signature');
 const chunk=new Uint8Array(21),dv=new DataView(chunk.buffer);
 dv.setUint32(0,9);chunk.set([112,72,89,115],4);dv.setUint32(8,Math.round(dpi/0.0254));dv.setUint32(12,Math.round(dpi/0.0254));chunk[16]=1;
 let crc=0xffffffff;for(const x of chunk.slice(4,17)){crc^=x;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}dv.setUint32(17,(crc^0xffffffff)>>>0);
 const parts=[bytes.slice(0,8)],src=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let p=8,header=false,ended=false;
 while(p+12<=bytes.length){const end=p+12+src.getUint32(p);if(end>bytes.length)throw Error('Invalid PNG chunk');const type=String.fromCharCode(...bytes.slice(p+4,p+8));if(!header&&type!=='IHDR')throw Error('Invalid PNG header');if(type!=='pHYs')parts.push(bytes.slice(p,end));if(type==='IHDR'){if(header)throw Error('Duplicate PNG header');header=true;parts.push(chunk);}p=end;if(type==='IEND'){ended=true;break;}}
 if(!header||!ended||p!==bytes.length)throw Error('Incomplete PNG');
 return new Blob(parts,{type:'image/png'});
}
export async function svgToPng(svg,{width,height,dpi=96,background=null,document:doc=globalThis.document}={}){
 const size=pngDimensions(width,height,dpi);
 const img=new doc.defaultView.Image();await new Promise((ok,bad)=>{img.onload=ok;img.onerror=()=>bad(Error('SVG rasterization failed'));img.src=svgDataUrl(svg);});
 const canvas=doc.createElement('canvas');canvas.width=size.width;canvas.height=size.height;const c=canvas.getContext('2d');if(!c)throw Error('Canvas unavailable');
 if(background){c.fillStyle=background;c.fillRect(0,0,size.width,size.height);}c.drawImage(img,0,0,size.width,size.height);
 const blob=await new Promise((ok,bad)=>canvas.toBlob(b=>b?ok(b):bad(Error('PNG encoding failed')),'image/png'));
 return pngWithDpi(new Uint8Array(await blob.arrayBuffer()),dpi);
}
export function blobDataUrl(blob,doc=globalThis.document){return new Promise((ok,bad)=>{const reader=new doc.defaultView.FileReader();reader.onload=()=>ok(reader.result);reader.onerror=()=>bad(reader.error);reader.readAsDataURL(blob);});}
