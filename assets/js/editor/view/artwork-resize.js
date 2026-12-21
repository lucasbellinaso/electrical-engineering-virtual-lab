import {readDrawingPoints} from '../drawing.js?v=1.1.183';
import {annotationCircle, snapAnnotationAngle} from '../../annotations/geometry.js?v=1.1.183';

// Circles use the same normalized square as the renderer, even when their stored
// drag endpoints describe a rectangle. Handles never expose that unused extent.
function artworkPoints(params) {
  if (params.kind === 'image') return [{x: params.x ?? 0, y: params.y ?? 0}, {x: (params.x ?? 0) + params.width, y: (params.y ?? 0) + params.height}];
  const points = readDrawingPoints(params.points);
  if (params.kind !== 'circle' || !points?.length) return points;
  const {cx, cy, r} = annotationCircle(points[0], points.at(-1));
  return [{x: cx-r, y: cy-r}, {x: cx+r, y: cy+r}];
}

/** Local artwork handles; endpoint tools keep both endpoints independently editable. */
export function artworkHandles(component, bbox) {
  const p = component.params;
  if (component.type === 'sep_region') return [['nw', 0, 0], ['n', .5, 0], ['ne', 1, 0], ['e', 1, .5], ['se', 1, 1], ['s', .5, 1], ['sw', 0, 1], ['w', 0, .5]].map(([handle, u, v]) => ({handle, x: bbox.w * u, y: bbox.h * v}));   // Região SEP: a alça redimensiona o retângulo (region-interaction.js)
  if (p.kind === 'line' || p.kind === 'arrow') return (readDrawingPoints(p.points) ?? []).filter((_, i, a) => i === 0 || i === a.length - 1).map((point, i) => ({...point, handle: `point-${i}`}));
  if (component.type === 'note' || p.text !== undefined) return [{x: 0, y: bbox.h / 2, handle: 'w'}, {x: p.width || bbox.w, y: bbox.h / 2, handle: 'e'}];
  const pts = artworkPoints(p);
  if (!pts?.length) return [];
  const xs=pts.map(p=>p.x), ys=pts.map(p=>p.y), x=Math.min(...xs), y=Math.min(...ys), w=Math.max(...xs)-x, h=Math.max(...ys)-y;
  return [['nw',0,0],['n',.5,0],['ne',1,0],['e',1,.5],['se',1,1],['s',.5,1],['sw',0,1],['w',0,.5]].map(([handle,u,v])=>({handle,x:x+w*u,y:y+h*v}));
}

/** Shift locks line angles and square boxes; it unlocks the aspect ratio of images. */
export function resizeArtworkParams(component, bbox, handle, point, shift = false) {
  const p = component.params;
  if (p.text !== undefined) return {width: Math.max(24, handle === 'w' ? (p.width || bbox.w) - point.x : point.x)};
  const pts = readDrawingPoints(p.points);
  if (handle.startsWith('point-') && pts) {
    const next=pts.map(p=>({...p}));
    const index = handle === 'point-0' ? 0 : next.length - 1;
    const anchor = index === 0 ? next.at(-1) : next[0];
    next[index] = (p.kind === 'arrow' || p.kind === 'line') && shift ? snapAnnotationAngle(anchor, point) : point;
    return {points:JSON.stringify(next)};
  }
  const image=p.kind==='image', circle=p.kind==='circle', square=p.kind==='box' && shift, source=artworkPoints(p);
  if (!source?.length) return {};
  const xs=source.map(p=>p.x),ys=source.map(p=>p.y), left=Math.min(...xs),top=Math.min(...ys),right=Math.max(...xs),bottom=Math.max(...ys);
  let x=left,y=top,r=right,b=bottom;
  if(handle.includes('w')) x=Math.min(point.x,right-1);
  if(handle.includes('e')) r=Math.max(point.x,left+1);
  if(handle.includes('n')) y=Math.min(point.y,bottom-1);
  if(handle.includes('s')) b=Math.max(point.y,top+1);
  if(circle || square || (image && !shift)){
    const ratio=circle || square ? 1 : (right-left)/(bottom-top);
    const horizontal=handle.includes('e')||handle.includes('w'), vertical=handle.includes('n')||handle.includes('s');
    if(horizontal && (!vertical || Math.abs((r-x)/(right-left)-1)>=Math.abs((b-y)/(bottom-top)-1))){
      const height=(r-x)/ratio;
      if(handle.includes('n')) y=bottom-height; else if(handle.includes('s')) b=top+height; else {y=(top+bottom-height)/2;b=y+height;}
    }else{
      const width=(b-y)*ratio;
      if(handle.includes('w')) x=right-width; else if(handle.includes('e')) r=left+width; else {x=(left+right-width)/2;r=x+width;}
    }
  }
  if(image)return {x,y,width:r-x,height:b-y};
  if(circle)return {points: JSON.stringify([{x,y}, {x:r,y:b}])};
  return {points:JSON.stringify(source.map(p=>({x:x+(right===left?0:(p.x-left)/(right-left))*(r-x),y:y+(bottom===top?0:(p.y-top)/(bottom-top))*(b-y)})))};
}
