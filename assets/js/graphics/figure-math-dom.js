// Render math in existing SVG text slots, preserving the renderer's transform/anchor.
// Keep the original label for interactive layout and replace it in standalone export.
import {figureText,decodeFigureText} from './figure-text.js';
import {appendMathText,mathTextLatex} from './math-text.js';
import {renderLatexSvg} from './latex-svg.js';
const NS='http://www.w3.org/2000/svg';
const pending=new WeakMap();
export async function renderMathLabels(root,{strict=false}={}){
 const doc=root.ownerDocument,view=doc.defaultView;
 for(const orphan of root.querySelectorAll('g[data-eevl-math-slot]')){
  const prev=orphan.previousElementSibling;
  if(!prev||prev.localName!=='text'||orphan.getAttribute('data-eevl-math-slot')!==prev.textContent)orphan.remove();
 }
 const jobs=[];
 for(const node of root.querySelectorAll('svg text')){
  const source=node.textContent,decoded=decodeFigureText(source);
  if(!decoded)continue;
  const old=node.nextElementSibling;
  if(old?.getAttribute('data-eevl-math-slot')===source){
   // Plotly may move the text slot without replacing its node.
   if(node.hasAttribute('transform'))old.setAttribute('transform',node.getAttribute('transform'));else old.removeAttribute('transform');
   node.style.visibility='hidden';continue;
  }
  if(decoded.mode==='plain'){node.textContent=decoded.value;continue;}
  if(pending.get(node)===source)continue;
  pending.set(node,source);
  const css=view.getComputedStyle(node),fontSize=parseFloat(css.fontSize)||12;
  const anchor=css.textAnchor||node.getAttribute('text-anchor')||'start';
  const x=Number(node.getAttribute('x')||0),y=Number(node.getAttribute('y')||0);
  const color=css.fill==='none'?css.color:css.fill;
  const g=doc.createElementNS(NS,'g');
  g.setAttribute('data-eevl-math-slot',source);
  g.setAttribute('pointer-events','none');
  if(node.hasAttribute('transform'))g.setAttribute('transform',node.getAttribute('transform'));
  jobs.push((async()=>{
   try{
    await appendMathText(g,decoded.value,{mode:decoded.mode,x,y,anchor:['start','middle','end'].includes(anchor)?anchor:'start',fontSize:Math.max(1,Math.min(256,fontSize)),color});
    if(node.isConnected&&node.textContent===source&&node.parentNode){
     node.style.visibility='hidden';node.after(g);
    }
   }catch(e){
    if(strict)throw e;
    if(node.isConnected&&node.textContent===source){node.textContent=decoded.value;node.style.visibility='visible';node.setAttribute('data-math-error',String(e.message||e));}
   }finally{if(pending.get(node)===source)pending.delete(node);}
  })());
 }
 await Promise.all(jobs);
}
export async function outlineFigureSvg(source,doc=globalThis.document){
 // Avoid touching legacy SVGs unnecessarily (serialization can change byte-for-byte fixtures).
 if(!source.includes('\u2063\u2063')&&!source.includes('data-eevl-math-slot')&&!source.includes('data-math-error'))return source;
 const root=new doc.defaultView.DOMParser().parseFromString(source,'image/svg+xml').documentElement;
 if(root.localName!=='svg')throw Error('Invalid figure SVG');
 const host=doc.createElement('div');Object.assign(host.style,{position:'fixed',left:'-100000px',top:'0',pointerEvents:'none'});
 const svg=doc.importNode(root,true);host.append(svg);doc.body.append(host);
 try{
  await renderMathLabels(host,{strict:true});
  for(const g of svg.querySelectorAll('g[data-eevl-math-slot]')){
   const prev=g.previousElementSibling;if(prev?.localName==='text'&&prev.textContent===g.getAttribute('data-eevl-math-slot'))prev.remove();
   g.removeAttribute('data-eevl-math-slot');
  }
  if(svg.querySelector('[data-math-error]'))throw Error('Figure contains invalid LaTeX');
  return new doc.defaultView.XMLSerializer().serializeToString(svg);
 }finally{host.remove();}
}
export async function renderMathTitle(host,value,mode){
 const decoded=decodeFigureText(figureText(value,mode));
 host.textContent=decoded?.value??value;
 if(!decoded||decoded.mode==='plain')return;
 const doc=host.ownerDocument;
 try{
  const r=await renderLatexSvg(mathTextLatex(decoded.value,decoded.mode),{document:doc,fontSize:parseFloat(doc.defaultView.getComputedStyle(host).fontSize)||16,color:doc.defaultView.getComputedStyle(host).color});
  if(host.textContent!==decoded.value)return;
  const src=new doc.defaultView.DOMParser().parseFromString(r.svg,'image/svg+xml').documentElement;
  host.replaceChildren(doc.importNode(src,true));
 }catch(e){host.setAttribute('data-math-error',String(e.message||e));}
}

// Render each line independently; a new hover invalidates all outstanding jobs.
export function renderMathTip(host,lines){
 const doc=host.ownerDocument;
 const rows=lines.map(({plain,latex})=>{
  const row=doc.createElement('div');row.textContent=plain;
  return {row,plain,latex};
 });
 host.replaceChildren(...rows.map(r=>r.row));
 return Promise.all(rows.filter(r=>r.latex).map(r=>renderMathTitle(r.row,r.latex,'latex')));
}
