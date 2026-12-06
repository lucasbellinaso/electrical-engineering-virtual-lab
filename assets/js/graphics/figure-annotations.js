import {coordinateTransform} from './figure-coordinates.js';
import {appendMathText} from './math-text.js';
import {ANNOTATION_LIMITS} from '../annotations/core.js?v=1.1.87';
const NS='http://www.w3.org/2000/svg',types=['text','line','arrow','rectangle','ellipse'];
const hex=s=>typeof s==='string'&&(/^#[0-9a-f]{6}$/i.test(s)||s==='none');
const finite=n=>typeof n==='number'&&Number.isFinite(n);
export function normalizeFigureAnnotation(a){
 if(!a||typeof a.id!=='string'||!a.id||a.id.length>100||!types.includes(a.type))throw Error('Invalid annotation');
 const {id,type}=a,space=a.space??'figure',axesId=a.axesId??'main',color=a.color??'#000000',fill=a.fill??'none',lineWidth=a.lineWidth??1,rotation=a.rotation??0;
 if(!['figure','axes','data','pixel'].includes(space)||typeof axesId!=='string'||!hex(color)||!hex(fill)||!finite(lineWidth)||lineWidth<=0||lineWidth>100||!finite(rotation)||!Array.isArray(a.points)||a.points.length!==(type==='text'?1:2)||!a.points.every(p=>p&&finite(p.x)&&finite(p.y)))throw Error('Invalid annotation properties');
 const out={id,type,space,axesId,color,fill,lineWidth,rotation,points:a.points.map(({x,y})=>({x,y}))};
 if(type==='text'){
  const text=a.text,mode=a.mode??'mixed',fontSize=a.fontSize??16,anchor=a.anchor??'start';
  if(typeof text!=='string'||!text.length||text.length>ANNOTATION_LIMITS.textLength||!['plain','mixed','latex'].includes(mode)||!finite(fontSize)||fontSize<1||fontSize>256||!['start','middle','end'].includes(anchor))throw Error('Invalid text annotation');
  Object.assign(out,{text,mode,fontSize,anchor});
 }return out;
}
export function normalizeFigureAnnotations(items){
 if(!Array.isArray(items)||items.length>ANNOTATION_LIMITS.items)throw Error('Invalid annotation collection');
 const out=items.map(normalizeFigureAnnotation);if(new Set(out.map(a=>a.id)).size!==out.length)throw Error('Duplicate annotation id');return out;
}
export async function renderFigureAnnotations(target,items,frame){
 const doc=target.ownerDocument,node=(tag,attrs={})=>{const e=doc.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;};
 const layer=node('g',{'data-figure-annotations':''});
 for(const a of normalizeFigureAnnotations(items)){
  const map=coordinateTransform(frame,a),[p,q]=a.points.map(map.toSvg),g=node('g',{'data-annotation-id':a.id});
  if(a.type==='text')await appendMathText(g,a.text,{mode:a.mode,x:p.x,y:p.y,fontSize:a.fontSize,anchor:a.anchor,rotation:a.rotation,color:a.color});
  else{
   const attrs={stroke:a.color,'stroke-width':a.lineWidth,fill:a.fill,'stroke-linecap':'round','stroke-linejoin':'round'};
   const x=Math.min(p.x,q.x),y=Math.min(p.y,q.y),w=Math.abs(q.x-p.x),h=Math.abs(q.y-p.y);
   if(a.type==='rectangle')g.append(node('rect',{...attrs,x,y,width:w,height:h}));
   else if(a.type==='ellipse')g.append(node('ellipse',{...attrs,cx:x+w/2,cy:y+h/2,rx:w/2,ry:h/2}));
   else{
    let d='M '+p.x+' '+p.y+' L '+q.x+' '+q.y;
    if(a.type==='arrow'){const angle=Math.atan2(q.y-p.y,q.x-p.x),s=Math.min(10+a.lineWidth,Math.hypot(q.x-p.x,q.y-p.y));d+=' M '+(q.x-s*Math.cos(angle-.5))+' '+(q.y-s*Math.sin(angle-.5))+' L '+q.x+' '+q.y+' L '+(q.x-s*Math.cos(angle+.5))+' '+(q.y-s*Math.sin(angle+.5));}
    g.append(node('path',{...attrs,d,fill:'none'}));
   }
   if(a.rotation)g.setAttribute('transform','rotate('+a.rotation+' '+(p.x+q.x)/2+' '+(p.y+q.y)/2+')');
  }layer.append(g);
 }
 target.append(layer);return layer;
}
