import {layoutSchematic} from '../../vendor/spice-ts/schematic/layout.js';
import {getSymbol} from '../../vendor/spice-ts/schematic/symbols.js';
import {routeNets} from './routing.js?v=1.1.183';
import {indexNets} from './connectivity.js?v=1.1.183';
import {isOrthogonal,crossesRect} from './geometry.js?v=1.1.183';

const supported = new Set(['R','L','C','V','I','D']);
const onSegment = (p,s) => p.x >= Math.min(s.x1,s.x2) && p.x <= Math.max(s.x1,s.x2) &&
  p.y >= Math.min(s.y1,s.y2) && p.y <= Math.max(s.y1,s.y2);
const samePoint = (a,b) => a.x===b.x && a.y===b.y;

// Conservative initial electrical adapter. Logical nets are never inferred from geometry.
export function layoutElectrical(components, {routing='auto'}={}) {
  if(!['auto','spice','astar'].includes(routing)) throw new TypeError('Invalid routing mode');
  const nets = indexNets(components);
  if (components.length > 100) throw new RangeError('Experimental layout supports at most 100 components');
  for (const c of components) {
    if (!supported.has(c.type) || c.ports.length !== 2 ||
        c.ports[0].net === c.ports[1].net) throw new TypeError('Unsupported layout device or self-loop: '+c.id);
    if (c.displayValue !== undefined && typeof c.displayValue !== 'string') throw new TypeError('Expected displayValue string');
  }
  const raw = layoutSchematic({components:components.map(c=>({
    id:c.id,type:c.type,displayValue:c.displayValue??'',ports:c.ports.map(p=>({net:p.net}))
  }))});
  const byId = new Map(components.map(c=>[c.id,c]));
  const warnings=[];
  const placed=raw.components.map(p=>{
    const c=byId.get(p.component.id);
    const symbol=getSymbol(c.type,c.displayValue??'',p.horizontal,p.stretchH,p.stretchW,p.flipped);
    if (p.pins.length!==2 || ![p.x,p.y,symbol.width,symbol.height].every(Number.isFinite))
      throw new Error('Invalid upstream placement: '+c.id);
    const pins=c.ports.map(port=>{
      const q=p.pins.find(pin=>pin.net===port.net);
      if (!q || ![q.x,q.y].every(Number.isFinite)) throw new Error('Missing pin: '+c.id);
      if (!symbol.pins.some(sp=>samePoint(q,{x:p.x+sp.dx,y:p.y+sp.dy}))) throw new Error('Pin geometry mismatch: '+c.id);
      return {...q,id:port.id};
    });
    // Upstream source symbol assumes positive terminal is symbol pin 0.
    if (['V','I'].includes(c.type) && !samePoint(pins[0],{x:p.x+symbol.pins[0].dx,y:p.y+symbol.pins[0].dy}))
      warnings.push({kind:'source-polarity',component:c.id});
    return {id:c.id,type:c.type,displayValue:c.displayValue??'',x:p.x,y:p.y,
      width:symbol.width,height:symbol.height,pins,elements:symbol.elements};
  });
  if (placed.length!==components.length) throw new Error('Missing component placement');
  const originalWires=raw.wires.map(w=>({net:w.net,segments:w.segments.map(s=>({...s}))}));
  function validateWires(wires) {
  const warnings=[];
  for(const w of wires) {
    if(!nets.has(w.net)||w.net==='0'||w.segments.some(s=>!isOrthogonal(s))) throw new Error('Invalid upstream wire');
    for(const c of placed) {
      if(w.segments.some(s=>crossesRect(s,c))) warnings.push({kind:'body-crossing',net:w.net,component:c.id});
      for(const p of c.pins) if(p.net!==w.net && w.segments.some(s=>onSegment(p,s)))
        warnings.push({kind:'foreign-pin-crossing',net:w.net,component:c.id,port:p.id});
    }
  }
  // Distinct nets must not share a geometric segment or cross without an explicit bridge.
  const intersects = (a,b) =>
    Math.max(Math.min(a.x1,a.x2),Math.min(b.x1,b.x2))<=Math.min(Math.max(a.x1,a.x2),Math.max(b.x1,b.x2)) &&
    Math.max(Math.min(a.y1,a.y2),Math.min(b.y1,b.y2))<=Math.min(Math.max(a.y1,a.y2),Math.max(b.y1,b.y2));
  for (let i=0;i<wires.length;i++) for (let j=i+1;j<wires.length;j++) {
    const a=wires[i],b=wires[j];
    if(a.net!==b.net && a.segments.some(s=>b.segments.some(t=>intersects(s,t))))
      warnings.push({kind:'distinct-net-intersection',nets:[a.net,b.net]});
  }
  for(let i=0;i<placed.length;i++) for(let j=i+1;j<placed.length;j++) {
    const a=placed[i],b=placed[j];
    if(a.x<b.x+b.width && b.x<a.x+a.width && a.y<b.y+b.height && b.y<a.y+a.height)
      warnings.push({kind:'component-overlap',components:[a.id,b.id]});
    if(a.pins.some(p=>b.pins.some(q=>p.net!==q.net&&samePoint(p,q))))
      warnings.push({kind:'distinct-pin-overlap',components:[a.id,b.id]});
  }
  // Same-net coverage and connected segment graph, including T intersections.
  for(const [net,ports] of nets) {
    if(net==='0'||ports.length<2) continue;
    const pins=placed.flatMap(c=>c.pins.filter(p=>p.net===net));
    const segments=wires.filter(w=>w.net===net).flatMap(w=>w.segments);
    const touches=(a,b)=>Math.max(Math.min(a.x1,a.x2),Math.min(b.x1,b.x2))<=Math.min(Math.max(a.x1,a.x2),Math.max(b.x1,b.x2)) &&
      Math.max(Math.min(a.y1,a.y2),Math.min(b.y1,b.y2))<=Math.min(Math.max(a.y1,a.y2),Math.max(b.y1,b.y2));
    const reached=new Set(),queue=[];
    segments.forEach((s,i)=>{if(onSegment(pins[0],s)){reached.add(i);queue.push(i);}});
    while(queue.length){const i=queue.pop();segments.forEach((s,j)=>{if(!reached.has(j)&&touches(segments[i],s)){reached.add(j);queue.push(j);}});}
    if(!pins.every(p=>segments.some((s,i)=>reached.has(i)&&onSegment(p,s)))) warnings.push({kind:'disconnected-drawing',net});
  }
  return warnings;
  }
  let wires=originalWires, routingUsed='spice', diagnostics=validateWires(wires);
  if(routing==='astar'||(routing==='auto'&&diagnostics.length)){
    const alternative=routeNets(placed);
    const next=validateWires(alternative.wires);
    if(routing==='astar'||(!alternative.failed.length&&next.length<diagnostics.length)){
      wires=alternative.wires;routingUsed='astar';diagnostics=next;
      for(const net of alternative.failed)diagnostics.push({kind:'unrouted-net',net});
    }
  }
  // Suppress upstream global junction dots; render per-net labels at every pin instead.
  return {components:placed,wires,warnings:[...warnings,...diagnostics],routingUsed,nets:[...nets.entries()],bounds:raw.bounds};
}
