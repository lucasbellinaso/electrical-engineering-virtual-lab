// Static SVG renderer. No HTML injection; component labels are escaped.
const esc = v => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const number = n => {if(!Number.isFinite(n))throw new TypeError('Nonfinite SVG coordinate');return String(n);};
const tags=new Set(['path','circle','line','text','polyline']);
export const SYMBOL_TAGS=tags;
const attrs=new Set(['d','fill','stroke','stroke-width','stroke-dasharray','stroke-linecap','stroke-linejoin','x','y','x1','x2','y1','y2','cx','cy','r','points','font-size','text-anchor','dominant-baseline','opacity']);
export const SYMBOL_ATTRS=attrs;
function element(e){
  if(!tags.has(e.tag))throw new TypeError('Unsupported SVG element');
  const a=Object.entries(e.attrs).map(([k,v])=>{
    if(!attrs.has(k)||/url\s*\(/i.test(String(v)))throw new TypeError('Unsupported SVG attribute: '+k);
    return ' '+k+'="'+esc(v)+'"';
  }).join('');
  return '<'+e.tag+a+'>'+esc(e.text??'')+'</'+e.tag+'>';
}

// Conservative text bounds using a fixed-width font. Keep labels separate
// from electrical geometry; try alternate positions and report failure explicitly.
const FONT=11, CHAR=7, PAD=3;
const overlap=(a,b)=>a.x<b.x+b.width && b.x<a.x+a.width && a.y<b.y+b.height && b.y<a.y+a.height;
function labelBox(x,y,t,anchor){
  const width=Math.max(CHAR,Array.from(t).length*CHAR);
  return {x:x-(anchor==='middle'?width/2:anchor==='end'?width:0)-PAD,
    y:y-FONT-PAD,width:width+2*PAD,height:FONT+2*PAD+3};
}
export function renderElectricalSvg(layout) {
  const {components,wires,warnings}=layout;
  if(warnings.length) throw new Error('Layout requires review: '+warnings.map(w=>w.kind).join(', '));
  const xs=[0],ys=[0],occupied=[],labels=[];
  for(const c of components){
    xs.push(c.x,c.x+c.width);ys.push(c.y,c.y+c.height);
    occupied.push({x:c.x-2,y:c.y-2,width:c.width+4,height:c.height+4});
    for(const p of c.pins)occupied.push({x:p.x-4,y:p.y-4,width:8,height:8});
  }
  for(const w of wires)for(const s of w.segments){
    xs.push(s.x1,s.x2);ys.push(s.y1,s.y2);
    occupied.push({x:Math.min(s.x1,s.x2)-2,y:Math.min(s.y1,s.y2)-2,width:Math.abs(s.x2-s.x1)+4,height:Math.abs(s.y2-s.y1)+4});
  }
  function place(t,candidates,kind){
    t=String(t);
    let choice;
    for(const [x,y,anchor] of candidates){
      const box=labelBox(x,y,t,anchor);
      if(!occupied.some(o=>overlap(o,box))){choice={x,y,anchor,box};break;}
    }
    if(!choice){
      // Never silently detach a label from its component or terminal.
      throw new Error('No clear position for '+kind+' label: '+t);
    }
    occupied.push(choice.box);labels.push({...choice,t,kind});
    xs.push(choice.box.x,choice.box.x+choice.box.width);
    ys.push(choice.box.y,choice.box.y+choice.box.height);
  }
  // Reference/value together to preserve their association. Horizontal
  // symbols prefer a centered label below; vertical symbols prefer the side.
  for(const c of components){
    const cx=c.x+c.width/2,cy=c.y+c.height/2,t=c.id+(c.displayValue?' '+c.displayValue:'');
    const below=[cx,c.y+c.height+19,'middle'],above=[cx,c.y-9,'middle'];
    const right=[c.x+c.width+10,cy+4,'start'],left=[c.x-10,cy+4,'end'];
    place(t,c.width>=c.height?[below,above,right,left]:[right,left,below,above],'component');
  }
  for(const c of components)for(const p of c.pins){
    const dx=p.x-(c.x+c.width/2),dy=p.y-(c.y+c.height/2);
    const sign=Math.abs(dx)>=Math.abs(dy)?Math.sign(dx):Math.sign(dy);
    const candidates=[];
    for(const d of [8,14,20,28,38]){
      if(Math.abs(dx)>=Math.abs(dy)){
        const x=p.x+sign*d,anchor=sign<0?'end':'start';
        candidates.push([x,p.y-7,anchor],[x,p.y+17,anchor],[p.x,p.y-7-d,'middle'],[p.x,p.y+17+d,'middle']);
      }else{
        const y=p.y+sign*d+(sign>0?12:-6);
        candidates.push([p.x+8,y,'start'],[p.x-8,y,'end'],[p.x,y,'middle'],
          [p.x+8+d,p.y+4,'start'],[p.x-8-d,p.y+4,'end']);
      }
    }
    place(p.net,candidates,'net');
  }
  const x=Math.min(...xs)-16,y=Math.min(...ys)-16;
  const width=Math.max(...xs)-x+16,height=Math.max(...ys)-y+16;
  const line=s=>'<line x1="'+number(s.x1)+'" y1="'+number(s.y1)+'" x2="'+number(s.x2)+'" y2="'+number(s.y2)+'"/>';
  const text=l=>'<text data-label-kind="'+l.kind+'" x="'+number(l.x)+'" y="'+number(l.y)+'" stroke="none" fill="currentColor" font-family="monospace" font-size="'+FONT+'" text-anchor="'+l.anchor+'">'+esc(l.t)+'</text>';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+[x,y,width,height].map(number).join(' ')+'" role="img" aria-label="Electrical schematic"><g fill="none" stroke="currentColor" stroke-width="1.5">'+
    wires.flatMap(w=>w.segments.map(line)).join('')+
    components.map(c=>'<g transform="translate('+number(c.x)+' '+number(c.y)+')">'+c.elements.map(element).join('')+'</g>'+
      c.pins.map(p=>'<circle cx="'+number(p.x)+'" cy="'+number(p.y)+'" r="2" fill="currentColor"/>').join('')).join('')+
    labels.map(text).join('')+'</g></svg>';
}
