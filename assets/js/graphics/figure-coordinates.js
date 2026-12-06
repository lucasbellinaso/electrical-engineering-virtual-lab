// SVG pixels (top-left), figure/axes normalized coordinates (bottom-left),
// and data coordinates. Axis bounds are raw values, including logarithmic axes.
const finite=x=>typeof x==='number'&&Number.isFinite(x);
function rectangle(r){if(!r||![r.x,r.y,r.width,r.height].every(finite)||r.width<=0||r.height<=0)throw Error('Invalid coordinate rectangle');return r;}
function axis(a){
 if(!a||!Array.isArray(a.range)||a.range.length!==2||!a.range.every(finite)||a.range[0]===a.range[1]||!['linear','log'].includes(a.scale??'linear'))throw Error('Invalid axis');
 const log=a.scale==='log',f=v=>{if(!finite(v)||log&&v<=0)throw Error('Invalid data coordinate');return log?Math.log10(v):v;},inv=v=>log?10**v:v;
 const [lo,hi]=a.range.map(f);return {map:v=>(f(v)-lo)/(hi-lo),inverse:t=>inv(lo+t*(hi-lo))};
}
export function coordinateTransform(frame,{space='figure',axesId='main'}={}){
 const fig=rectangle(frame.figure);
 if(space==='pixel')return {toSvg:p=>({...p}),fromSvg:p=>({...p})};
 const a=frame.axes?.[axesId];const r=space==='figure'?fig:rectangle(a?.rect);
 if(!['figure','axes','data'].includes(space))throw Error('Unknown coordinate space');
 const x=space==='data'?axis(a.x):{map:v=>v,inverse:v=>v},y=space==='data'?axis(a.y):{map:v=>v,inverse:v=>v};
 const check=p=>{if(!p||![p.x,p.y].every(finite))throw Error('Invalid point');return p;};
 return {toSvg:p=>{check(p);return {x:r.x+r.width*x.map(p.x),y:r.y+r.height*(1-y.map(p.y))};},fromSvg:p=>{check(p);return {x:x.inverse((p.x-r.x)/r.width),y:y.inverse(1-(p.y-r.y)/r.height)};}};
}
