// KaTeX layout + outlines from the existing local TTFs. No HTML foreignObject or embedded fonts.
import {readTrueType} from './truetype-outline.js';
// KaTeX (~600 KB) is loaded on the first equation, not with the page: the editors stay usable while it arrives (every caller is asynchronous).
let katexReady=null;
const loadKatex=()=>katexReady??=import('../../vendor/katex/katex.mjs').then(m=>m.default).catch(e=>{katexReady=null;throw e;});
const NS='http://www.w3.org/2000/svg';
const cssUrl=new URL('../../vendor/katex/katex.min.css',import.meta.url).href;
const fontDir=new URL('../../vendor/katex/fonts/',import.meta.url);
const sheets=new WeakMap(),fonts=new Map();
const n=x=>Number(x.toFixed(5));
function stylesheet(doc){
 if(!sheets.has(doc))sheets.set(doc,new Promise((ok,bad)=>{
  const link=doc.createElement('link');link.rel='stylesheet';link.href=cssUrl;
  link.onload=ok;link.onerror=()=>{sheets.delete(doc);link.remove();bad(Error('KaTeX stylesheet unavailable'));};doc.head.append(link);
 }));
 return sheets.get(doc);
}
function getFont(style){
 const family=style.fontFamily.split(',')[0].trim().replace(/['"]/g,'');
 if(!/^KaTeX_(AMS|Caligraphic|Fraktur|Main|Math|SansSerif|Script|Size[1-4]|Typewriter)$/.test(family))throw Error('Unsupported math font: '+family);
 const bold=Number(style.fontWeight)>=600,italic=style.fontStyle==='italic';
 const variant=bold?(italic?'BoldItalic':'Bold'):(italic?'Italic':'Regular');
 const name=family+'-'+variant+'.ttf';
 if(!fonts.has(name))fonts.set(name,fetch(new URL(name,fontDir)).then(r=>{if(!r.ok)throw Error('Math font unavailable: '+name);return r.arrayBuffer();}).then(readTrueType).catch(e=>{fonts.delete(name);throw e;}));
 return fonts.get(name);
}
/** For pages without access to the font files: `files` maps the TTF names to ArrayBuffers. The page already has the KaTeX rules. */
export function useEmbeddedLatexFonts(files,doc=globalThis.document){
 for(const [name,buffer] of Object.entries(files)){
  const [family,variant]=name.replace(/\.ttf$/,'').split('-');
  fonts.set(name,Promise.resolve(buffer).then(readTrueType));
  doc.fonts.add(new doc.defaultView.FontFace(family,buffer.slice(0),{weight:variant.startsWith('Bold')?'700':'400',style:variant.endsWith('Italic')?'italic':'normal'}));
 }
 sheets.set(doc,Promise.resolve());
}
const svgNode=(doc,tag,attrs={})=>{const e=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;};
function visible(el,view){const s=view.getComputedStyle(el);return s.visibility!=='hidden'&&s.display!=='none'&&s.opacity!=='0'&&s.color!=='transparent'&&s.color!=='rgba(0, 0, 0, 0)';}
function color(style){return style.color;}
/** KaTeX writes the width of its own drawings, as the arrow of \vec, in a style attribute. A policy without inline styles blocks and reports it, and the arrow has no width: the same value goes by the property, which the policy allows. */
function styleByProperty(node){
 if(node.attributes?.viewBox&&node.attributes.style){
  const {style,...attributes}=node.attributes,make=node.toNode;node.attributes=attributes;
  node.toNode=()=>{const drawing=make.call(node);drawing.style.cssText=style;return drawing;};
 }
 for(const child of node.children??[])styleByProperty(child);
}
/** Asynchronous browser-only function. fontSize is actual math CSS pixels, not the surrounding prose size. */
export async function renderLatexSvg(latex,{fontSize=16,displayMode=false,color:ink='#000000',document:doc=globalThis.document}={}){
 if(!doc?.body||typeof latex!=='string'||latex.length>10000||!Number.isFinite(fontSize)||fontSize<1||fontSize>256)throw Error('Invalid math SVG input');
 const [katex]=await Promise.all([loadKatex(),stylesheet(doc)]);
 const view=doc.defaultView,host=doc.createElement('div');
 Object.assign(host.style,{position:'fixed',left:'-100000px',top:'0',width:'max-content',margin:'0',padding:'0',border:'0',whiteSpace:'nowrap',fontSize:fontSize+'px',color:ink,lineHeight:'normal',pointerEvents:'none'});
 doc.body.append(host);
 try{
  const tree=katex.__renderToDomTree(latex,{displayMode,output:'html',trust:false,throwOnError:true,maxExpand:1000,maxSize:100});
  styleByProperty(tree);host.append(tree.toNode());
  const root=host.querySelector('.katex');root.style.fontSize=fontSize+'px';
  // Explicitly wait for fonts after layout (including all script sizes and stretchy glyphs).
  host.getBoundingClientRect();await doc.fonts.ready;
  const baseline=doc.createElement('span');
  Object.assign(baseline.style,{display:'inline-block',width:'0',height:'0',padding:'0',border:'0',margin:'0',verticalAlign:'baseline'});
  root.after(baseline);
  const box=host.getBoundingClientRect();
  const originX=box.left,originY=box.top;
  const width=Math.max(1,box.width),height=Math.max(1,box.height);
  const svg=svgNode(doc,'svg',{xmlns:NS,width:n(width),height:n(height),viewBox:'0 0 '+n(width)+' '+n(height),role:'img','aria-label':latex});
  const title=svgNode(doc,'title');title.textContent=latex;svg.append(title);
  const walker=doc.createTreeWalker(root,view.NodeFilter.SHOW_ELEMENT|view.NodeFilter.SHOW_TEXT);
  const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
  const jobs=[];
  const rect=(r,fill)=>{if(r.width>0&&r.height>0&&fill!=='transparent'&&fill!=='rgba(0, 0, 0, 0)')svg.append(svgNode(doc,'rect',{x:n(r.left-originX),y:n(r.top-originY),width:n(r.width),height:n(r.height),fill}));};
  for(const node of nodes){
   if(node.nodeType===view.Node.ELEMENT_NODE){
    if(node.closest('svg')&&node.localName!=='svg')continue;
    if(!visible(node,view))continue;
    const s=view.getComputedStyle(node),r=node.getBoundingClientRect();
    if(node.localName==='svg'){
     // KaTeX's stretchy paths and lines use CSS currentColor, not standalone attributes.
     const clone=node.cloneNode(true);
     clone.removeAttribute('style');clone.setAttribute('x',n(r.left-originX));clone.setAttribute('y',n(r.top-originY));clone.setAttribute('width',n(r.width));clone.setAttribute('height',n(r.height));clone.setAttribute('fill',color(s));clone.setAttribute('stroke',color(s));clone.setAttribute('stroke-width','1');
     for(const path of clone.querySelectorAll('path'))path.setAttribute('stroke','none');
     // Nest in an SVG viewport for overflow-hidden KaTeX stretchy wrappers.
     let l=r.left,t=r.top,rr=r.right,b=r.bottom;
     for(let a=node.parentElement;a&&a!==host;a=a.parentElement){const st=view.getComputedStyle(a);if(st.overflowX==='hidden'||st.overflowY==='hidden'){const q=a.getBoundingClientRect();if(st.overflowX==='hidden'){l=Math.max(l,q.left);rr=Math.min(rr,q.right);}if(st.overflowY==='hidden'){t=Math.max(t,q.top);b=Math.min(b,q.bottom);}}}
     if(rr>l&&b>t){const clip=svgNode(doc,'svg',{x:n(l-originX),y:n(t-originY),width:n(rr-l),height:n(b-t),viewBox:[l-originX,t-originY,rr-l,b-t].map(n).join(' '),overflow:'hidden'});clip.append(clone);svg.append(clip);}
     continue;
    }
    rect(r,s.backgroundColor);
    for(const side of ['Top','Right','Bottom','Left']){
     const w=parseFloat(s['border'+side+'Width']);if(!w||s['border'+side+'Style']==='none')continue;
     const fill=s['border'+side+'Color'];
     rect(side==='Top'?{left:r.left,top:r.top,width:r.width,height:w}:side==='Bottom'?{left:r.left,top:r.bottom-w,width:r.width,height:w}:side==='Left'?{left:r.left,top:r.top,width:w,height:r.height}:{left:r.right-w,top:r.top,width:w,height:r.height},fill);
    }
   }else{
    const parent=node.parentElement;if(!parent||parent.closest('svg,.vlist-s')||!visible(parent,view)||!node.data.trim())continue;
    const s=view.getComputedStyle(parent),size=parseFloat(s.fontSize),fill=color(s);
    // Measure the browser's actual inline baseline without relying on ascender heuristics.
    const probe=baseline.cloneNode();node.after(probe);const y=probe.getBoundingClientRect().top-originY;
    const range=doc.createRange(),positions=[];let start=0;
    for(const ch of node.data){const end=start+ch.length;range.setStart(node,start);range.setEnd(node,end);const r=range.getBoundingClientRect();if(ch.trim()&&r.width>0)positions.push({ch,x:r.left-originX});start=end;}
    probe.remove();
    if(!positions.length)continue;
    const g=svgNode(doc,'g',{fill});svg.append(g);
    jobs.push(getFont(s).then(font=>{const scale=size/font.unitsPerEm;for(const {ch,x} of positions){const path=font.glyphPath(ch.codePointAt(0));if(path===null)throw Error('Missing KaTeX outline: '+ch);if(path)g.append(svgNode(doc,'path',{d:path,transform:'translate('+n(x)+' '+n(y)+') scale('+n(scale)+' '+n(-scale)+')'}));}}));
   }
  }
  await Promise.all(jobs);
  return {svg:new view.XMLSerializer().serializeToString(svg),width,height,baseline:baseline.getBoundingClientRect().top-originY};
 }finally{host.remove();}
}
/** Append a self-contained vector equation to an SVG in figure coordinates. */
export async function appendLatexSvg(target,latex,{x=0,y=0,anchor='start',rotation=0,...options}={}){
 if(![x,y,rotation].every(Number.isFinite)||!['start','middle','end'].includes(anchor))throw Error('Invalid equation placement');
 const doc=target.ownerDocument,result=await renderLatexSvg(latex,{...options,document:doc});
 const source=new doc.defaultView.DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement;
 const g=svgNode(doc,'g',{transform:'translate('+n(x)+' '+n(y)+') rotate('+n(rotation)+') translate('+n(-result.width*({start:0,middle:.5,end:1}[anchor]))+' '+n(-result.baseline)+')'});
 g.append(doc.importNode(source,true));target.append(g);return {element:g,...result};
}
