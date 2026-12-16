import {getOrthogonalMinimumSpanningTree} from '../../vendor/tscircuit/schematic-trace-solver/minimum-spanning-tree.js';
import {crossesRect,isOrthogonal} from './geometry.js?v=1.1.183';

const segment=(a,b)=>({x1:a.x,y1:a.y,x2:b.x,y2:b.y});
const equal=(a,b)=>a.x===b.x&&a.y===b.y;
export const intersects=(a,b)=>Math.max(Math.min(a.x1,a.x2),Math.min(b.x1,b.x2))<=Math.min(Math.max(a.x1,a.x2),Math.max(b.x1,b.x2)) &&
 Math.max(Math.min(a.y1,a.y2),Math.min(b.y1,b.y2))<=Math.min(Math.max(a.y1,a.y2),Math.max(b.y1,b.y2));
const pointOn=(p,s)=>intersects(segment(p,p),s);
const distance=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);

// Bounded visibility-grid search; obstacles are closed except for own terminal
// contacts. Foreign nets may neither touch nor cross. Failure is explicit.
export function routePair(a,b,rects,blocked=[],foreignPins=[],{clearance=8,maxNodes=30000}={}) {
 if (![a,b,...foreignPins].every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)) ||
     !Number.isFinite(clearance)||clearance<=0||!Number.isInteger(maxNodes)||maxNodes<1 ||
     !blocked.every(isOrthogonal)) throw new TypeError('Invalid routing geometry');
 if (equal(a,b)) return [segment(a,b)];
 const valid=s=>isOrthogonal(s)&&!rects.some(r=>crossesRect(s,r) ||
   (s.x1===s.x2 && (s.x1===r.x||s.x1===r.x+r.width) && Math.max(Math.min(s.y1,s.y2),r.y)<Math.min(Math.max(s.y1,s.y2),r.y+r.height)) ||
   (s.y1===s.y2 && (s.y1===r.y||s.y1===r.y+r.height) && Math.max(Math.min(s.x1,s.x2),r.x)<Math.min(Math.max(s.x1,s.x2),r.x+r.width))) &&
   !blocked.some(t=>intersects(s,t))&&!foreignPins.some(p=>pointOn(p,s));
 const simple=[[a,b],[a,{x:a.x,y:b.y},b],[a,{x:b.x,y:a.y},b]];
 for(const p of simple){const ss=p.slice(1).map((q,i)=>segment(p[i],q)).filter(s=>s.x1!==s.x2||s.y1!==s.y2);if(ss.every(valid))return ss;}
 const xs=new Set([a.x,b.x]),ys=new Set([a.y,b.y]);
 const add=(set,v)=>{set.add(v-clearance);set.add(v+clearance);};
 for(const r of rects){add(xs,r.x);add(xs,r.x+r.width);add(ys,r.y);add(ys,r.y+r.height);}
 for(const s of blocked){add(xs,s.x1);add(xs,s.x2);add(ys,s.y1);add(ys,s.y2);}
 for(const p of foreignPins){add(xs,p.x);add(ys,p.y);}
 const X=[...xs].sort((a,b)=>a-b),Y=[...ys].sort((a,b)=>a-b);
 if(X.length*Y.length>maxNodes)return null;
 const W=X.length,H=Y.length,N=W*H;
 const point=i=>({x:X[i%W],y:Y[Math.floor(i/W)]});
 const start=Y.indexOf(a.y)*W+X.indexOf(a.x),goal=Y.indexOf(b.y)*W+X.indexOf(b.x);
 const cost=new Float64Array(N).fill(Infinity),parent=new Int32Array(N).fill(-1),closed=new Uint8Array(N);
 const heap=[];
 const push=(i,f)=>{let k=heap.length;heap.push({i,f});while(k>0){const j=(k-1)>>1;if(heap[j].f<=f)break;heap[k]=heap[j];k=j;}heap[k]={i,f};};
 const pop=()=>{const first=heap[0],last=heap.pop();if(heap.length){let k=0;while(2*k+1<heap.length){let j=2*k+1;if(j+1<heap.length&&heap[j+1].f<heap[j].f)j++;if(heap[j].f>=last.f)break;heap[k]=heap[j];k=j;}heap[k]=last;}return first.i;};
 cost[start]=0;push(start,distance(a,b));
 while(heap.length){const i=pop();if(closed[i])continue;closed[i]=1;if(i===goal)break;
  const x=i%W,y=Math.floor(i/W),p=point(i);
  for(const j of [x>0?i-1:-1,x<W-1?i+1:-1,y>0?i-W:-1,y<H-1?i+W:-1]){
   if(j<0||closed[j])continue;const q=point(j),s=segment(p,q),g=cost[i]+distance(p,q);
   if(g>=cost[j]||!valid(s))continue;cost[j]=g;parent[j]=i;push(j,g+distance(q,b));
  }
 }
 if(!closed[goal])return null;
 const path=[];for(let i=goal;i!==-1;i=parent[i])path.push(point(i));path.reverse();
 const result=[];for(let i=1;i<path.length;i++){const s=segment(path[i-1],path[i]),last=result.at(-1);
  if(last&&((last.x1===last.x2&&s.x1===s.x2)||(last.y1===last.y2&&s.y1===s.y2))){last.x2=s.x2;last.y2=s.y2;}else result.push(s);}
 return result;
}

// Atomic per-net routing. An unsuccessful attempt never leaves partial wires.
export function routeNets(components) {
 const pins=components.flatMap((c,i)=>c.pins.map((p,j)=>({...p,pinId:String(i)+':'+j})));
 const groups=new Map();for(const p of pins){if(!groups.has(p.net))groups.set(p.net,[]);groups.get(p.net).push(p);}
 const wires=[],failed=[];
 for(const [net,ps] of groups){if(net==='0'||ps.length<2)continue;
  const byId=new Map(ps.map(p=>[p.pinId,p])),pairs=getOrthogonalMinimumSpanningTree(ps),segments=[];
  const foreign=pins.filter(p=>p.net!==net),blocked=wires.flatMap(w=>w.segments);
  let ok=pairs.length===ps.length-1;
  for(const [u,v] of pairs){if(!ok)break;const route=routePair(byId.get(u),byId.get(v),components,blocked,foreign);
   if(!route){ok=false;break;}segments.push(...route);}
  if(ok)wires.push({net,segments});else failed.push(net);
 }
 return {wires,failed};
}
