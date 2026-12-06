// Application-independent editor state and gesture transactions; DOM controls belong to consumers.
import {normalizeFigureAnnotations,normalizeFigureAnnotation} from './figure-annotations.js';
import {coordinateTransform} from './figure-coordinates.js';
import {ANNOTATION_LIMITS} from '../annotations/core.js?v=1.1.87';
export function createFigureEditor(initial=[]){
 let items=normalizeFigureAnnotations(initial),selected=null,undo=[],redo=[],gesture=null;
 const clone=()=>structuredClone(items),ensureIdle=()=>{if(gesture)throw Error('Finish active gesture first');};
 const save=old=>{undo.push(old);if(undo.length>ANNOTATION_LIMITS.historySteps)undo.shift();redo=[];};
 const commit=next=>{ensureIdle();const valid=normalizeFigureAnnotations(next);save(clone());items=valid;if(!items.some(a=>a.id===selected))selected=null;};
 function select(id){ensureIdle();if(id!==null&&!items.some(a=>a.id===id))return false;selected=id;return true;}
 function begin(frame){ensureIdle();const item=items.find(a=>a.id===selected);if(!item)return false;const map=coordinateTransform(frame,item);gesture={before:clone(),item:structuredClone(item),map,pixels:item.points.map(map.toSvg)};return true;}
 function transform({dx=0,dy=0,scale=1,rotation=0}={}){
  if(!gesture||![dx,dy,scale,rotation].every(Number.isFinite)||scale<=0)throw Error('Invalid gesture');
  const {item,map,pixels}=gesture,cx=pixels.reduce((s,p)=>s+p.x,0)/pixels.length,cy=pixels.reduce((s,p)=>s+p.y,0)/pixels.length;
  const points=pixels.map(p=>map.fromSvg({x:cx+(p.x-cx)*scale+dx,y:cy+(p.y-cy)*scale+dy}));
  const next=normalizeFigureAnnotation({...item,points,rotation:item.rotation+rotation,...(item.type==='text'?{fontSize:item.fontSize*scale}:{})});
  items=gesture.before.map(a=>a.id===item.id?next:a);
 }
 function finish(commitGesture=true){if(!gesture)return false;const before=gesture.before;gesture=null;if(!commitGesture)items=before;else if(JSON.stringify(before)!==JSON.stringify(items))save(before);return true;}
 function restore(from,to){ensureIdle();if(!from.length)return false;to.push(clone());items=from.pop();if(!items.some(a=>a.id===selected))selected=null;return true;}
 return {get:clone,selected:()=>selected,select,add:a=>commit([...items,a]),update:(id,patch)=>{if(!items.some(a=>a.id===id))return false;commit(items.map(a=>a.id===id?{...a,...patch,id}:a));return true;},remove:id=>{if(!items.some(a=>a.id===id))return false;commit(items.filter(a=>a.id!==id));return true;},begin,transform,finish,undo:()=>restore(undo,redo),redo:()=>restore(redo,undo)};
}
