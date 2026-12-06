import {mmul,normInf} from '../../assets/js/core/matrix.js';
import {cmmul,cnormInf} from '../../assets/js/core/cmatrix.js';
import {indexNets} from '../../assets/js/schematic/connectivity.js';
import {isOrthogonal,crossesRect} from '../../assets/js/schematic/geometry.js';

const parts=v=>typeof v==='number'?[v,0]:[v?.re,v?.im];
export function matrixError(actual,expected) {
  if(!Array.isArray(actual)||actual.length!==expected.length)throw new TypeError('Shape mismatch');
  let absolute=0,scale=0;
  for(let i=0;i<expected.length;i++){
    if(!Array.isArray(actual[i])||actual[i].length!==expected[i].length)throw new TypeError('Shape mismatch');
    for(let j=0;j<expected[i].length;j++){
      const [a,b]=parts(actual[i][j]),[c,d]=parts(expected[i][j]);
      if(![a,b,c,d].every(Number.isFinite))throw new TypeError('Nonfinite matrix entry');
      absolute=Math.max(absolute,Math.hypot(a-c,b-d));scale=Math.max(scale,Math.hypot(c,d));
    }
  }
  return {absolute,relative:scale===0?(absolute===0?0:null):absolute/scale,scale};
}
export function linearMetrics(fixture,X) {
  const {A,B,expected,complex}=fixture;
  const error=matrixError(X,expected);
  const AX=(complex?cmmul:mmul)(A,X),norm=complex?cnormInf:normInf;
  const residual=AX.map((row,i)=>row.map((v,j)=>{
    const [a,b]=parts(v),[c,d]=parts(B[i][j]);return complex?{re:a-c,im:b-d}:a-c;
  }));
  const absoluteResidual=norm(residual),denominator=norm(A)*norm(X)+norm(B);
  return {...error,absoluteResidual,backwardError:denominator===0?(absoluteResidual===0?0:null):absoluteResidual/denominator};
}
const overlap=(a,b)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;
const intersects=(a,b)=>Math.max(Math.min(a.x1,a.x2),Math.min(b.x1,b.x2))<=Math.min(Math.max(a.x1,a.x2),Math.max(b.x1,b.x2))&&Math.max(Math.min(a.y1,a.y2),Math.min(b.y1,b.y2))<=Math.min(Math.max(a.y1,a.y2),Math.max(b.y1,b.y2));
const on=(p,s)=>intersects({x1:p.x,x2:p.x,y1:p.y,y2:p.y},s);
export function diagramMetrics(input,layout) {
  const expected=indexNets(input),placed=layout.components,actual=indexNets(placed.map(c=>({id:c.id,ports:c.pins})));
  const signature=m=>JSON.stringify([...m].sort(([a],[b])=>a.localeCompare(b)).map(([n,p])=>[n,p.map(x=>JSON.stringify([x.componentId,x.portId])).sort()]));
  const logicalMatch=signature(expected)===signature(actual);
  const segments=layout.wires.flatMap(w=>w.segments.map(s=>({...s,net:w.net})));
  if(segments.some(s=>!isOrthogonal(s)))throw new TypeError('Nonorthogonal segment');
  let componentOverlaps=0,bodyCrossings=0,distinctNetIntersections=0,foreignPinCrossings=0,distinctPinOverlaps=0,length=0,disconnectedNets=0,unknownSegments=0;
  const pins=placed.flatMap(c=>c.pins);
  for(let i=0;i<pins.length;i++)for(let j=i+1;j<pins.length;j++)if(pins[i].net!==pins[j].net&&pins[i].x===pins[j].x&&pins[i].y===pins[j].y)distinctPinOverlaps++;
  for(let i=0;i<placed.length;i++)for(let j=i+1;j<placed.length;j++)if(overlap(placed[i],placed[j]))componentOverlaps++;
  for(let i=0;i<segments.length;i++){
    const s=segments[i];length+=Math.abs(s.x2-s.x1)+Math.abs(s.y2-s.y1);
    if(!expected.has(s.net)||s.net==='0')unknownSegments++;
    for(const c of placed)if(crossesRect(s,c))bodyCrossings++;
    for(const p of pins)if(p.net!==s.net&&on(p,s))foreignPinCrossings++;
    for(let j=i+1;j<segments.length;j++)if(s.net!==segments[j].net&&intersects(s,segments[j]))distinctNetIntersections++;
  }
  for(const [net,ports] of expected){
    if(net==='0'||ports.length<2)continue;
    const ps=pins.filter(p=>p.net===net),ss=segments.filter(s=>s.net===net);
    const reached=new Set(),queue=[];
    if(ps.length)ss.forEach((s,i)=>{if(on(ps[0],s)){reached.add(i);queue.push(i);}});
    while(queue.length){const i=queue.pop();ss.forEach((s,j)=>{if(!reached.has(j)&&intersects(ss[i],s)){reached.add(j);queue.push(j);}});}
    const coincident=ps.length===ports.length&&ps.every(p=>p.x===ps[0].x&&p.y===ps[0].y);
    if(!coincident&&(ps.length!==ports.length||!ps.every(p=>ss.some((s,i)=>reached.has(i)&&on(p,s)))))disconnectedNets++;
  }
  return {logicalMatch,topologyValid:logicalMatch&&!disconnectedNets&&!unknownSegments&&!distinctNetIntersections&&!foreignPinCrossings&&!distinctPinOverlaps,
    componentOverlaps,bodyCrossings,distinctNetIntersections,foreignPinCrossings,distinctPinOverlaps,disconnectedNets,unknownSegments,length,segmentCount:segments.length};
}

// Counts distinct perpendicular segment endpoint meetings, including branches.
// Not a count of turns along a selected source-to-destination path.
export function routeQuality(layout,{obstacles=[],labels=[]}={}) {
  const segments=layout.wires.flatMap(w=>w.segments.map(s=>({...s,net:w.net})));
  const meetings=new Set();let obstacleCrossings=0,labelOverlaps=0;
  for(let i=0;i<segments.length;i++){
    const a=segments[i];if(!isOrthogonal(a))throw new TypeError('Nonorthogonal segment');
    for(const o of obstacles)if(crossesRect(a,o))obstacleCrossings++;
    if(a.x1===a.x2&&a.y1===a.y2)continue;
    for(let j=i+1;j<segments.length;j++){
      const b=segments[j];if(a.net!==b.net||(a.x1===a.x2)===(b.x1===b.x2)||(b.x1===b.x2&&b.y1===b.y2))continue;
      for(const p of [{x:a.x1,y:a.y1},{x:a.x2,y:a.y2}])if(on(p,b))meetings.add(JSON.stringify([a.net,p.x,p.y]));
      for(const p of [{x:b.x1,y:b.y1},{x:b.x2,y:b.y2}])if(on(p,a))meetings.add(JSON.stringify([a.net,p.x,p.y]));
    }
  }
  for(let i=0;i<labels.length;i++)for(let j=i+1;j<labels.length;j++)if(overlap(labels[i],labels[j]))labelOverlaps++;
  return {perpendicularMeetings:meetings.size,obstacleCrossings,labelOverlaps};
}
