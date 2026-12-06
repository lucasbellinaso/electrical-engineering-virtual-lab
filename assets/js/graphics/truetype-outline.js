// Minimal, read-only TrueType glyf/loca/cmap outline reader for the pinned KaTeX TTF fonts.
// No font execution, shaping engine, dependencies or browser globals.
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,on:true});
const num=n=>Number(n.toFixed(5));
export function contourPath(points){
 if(!points.length)return '';
 const first=points[0],last=points.at(-1);
 const start=first.on?first:last.on?last:mid(last,first);
 const seq=first.on?points.slice(1):last.on?points.slice(0,-1):points;
 let path='M'+num(start.x)+' '+num(start.y),off=null;
 for(const p of seq){
  if(p.on){path+=off?'Q'+num(off.x)+' '+num(off.y)+' '+num(p.x)+' '+num(p.y):'L'+num(p.x)+' '+num(p.y);off=null;}
  else{if(off){const m=mid(off,p);path+='Q'+num(off.x)+' '+num(off.y)+' '+num(m.x)+' '+num(m.y);}off=p;}
 }
 if(off)path+='Q'+num(off.x)+' '+num(off.y)+' '+num(start.x)+' '+num(start.y);
 return path+'Z';
}
export function readTrueType(buffer){
 const v=new DataView(buffer),u16=p=>v.getUint16(p),i16=p=>v.getInt16(p),u32=p=>v.getUint32(p);
 const tables=new Map();
 for(let i=0;i<u16(4);i++){const p=12+i*16;tables.set(String.fromCharCode(...new Uint8Array(buffer,p,4)),{offset:u32(p+8),length:u32(p+12)});}
 const table=n=>{const t=tables.get(n);if(!t||t.offset+t.length>buffer.byteLength)throw Error('Invalid TTF table: '+n);return t.offset;};
 const head=table('head'),loca=table('loca'),glyf=table('glyf'),maxp=table('maxp'),cmap=table('cmap');
 const unitsPerEm=u16(head+18),long=i16(head+50)===1,count=u16(maxp+4);
 if(!unitsPerEm)throw Error('Invalid TTF units');
 const offset=g=>long?u32(loca+g*4):u16(loca+g*2)*2;
 const maps=[];
 for(let i=0;i<u16(cmap+2);i++){const p=cmap+4+i*8,platform=u16(p),enc=u16(p+2),start=cmap+u32(p+4),format=u16(start);if((platform===0||platform===3&&(enc===1||enc===10))&&(format===4||format===12))maps.push({start,format});}
 maps.sort((a,b)=>b.format-a.format);
 function glyphIndex(cp){
  for(const {start:s,format} of maps){
   if(format===12){let lo=0,hi=u32(s+12)-1;while(lo<=hi){const m=(lo+hi)>>1,p=s+16+m*12,a=u32(p),b=u32(p+4);if(cp<a)hi=m-1;else if(cp>b)lo=m+1;else return u32(p+8)+cp-a;}}
   else if(cp<=65535){const n=u16(s+6)/2,ends=s+14,starts=ends+2*n+2,deltas=starts+2*n,ranges=deltas+2*n;for(let i=0;i<n;i++){if(cp>u16(ends+2*i))continue;if(cp<u16(starts+2*i))break;const d=i16(deltas+2*i),r=u16(ranges+2*i);if(!r)return(cp+d)&65535;const g=u16(ranges+2*i+r+2*(cp-u16(starts+2*i)));if(g)return(g+d)&65535;break;}}
  }return 0;
 }
 const cache=new Map();
 function contours(g,depth=0){
  if(depth>16||g>=count||g<0)throw Error('Invalid composite glyph');
  if(cache.has(g))return cache.get(g);
  let p=glyf+offset(g);const end=glyf+offset(g+1);if(p===end)return [];
  const n=i16(p);p+=10;let result=[];
  if(n>=0){
   const ends=[];for(let i=0;i<n;i++,p+=2)ends.push(u16(p));
   const total=n?ends.at(-1)+1:0;p+=2+u16(p);
   const flags=[];while(flags.length<total){const f=v.getUint8(p++);flags.push(f);if(f&8){const repeat=v.getUint8(p++);for(let j=0;j<repeat;j++)flags.push(f);}}
   if(flags.length!==total)throw Error('Invalid TTF flags');
   const points=flags.map(f=>({on:!!(f&1),x:0,y:0}));
   for(const [key,short,same] of [['x',2,16],['y',4,32]]){let pos=0;for(let i=0;i<total;i++){const f=flags[i];if(f&short){const d=v.getUint8(p++);pos+=(f&same)?d:-d;}else if(!(f&same)){pos+=i16(p);p+=2;}points[i][key]=pos;}}
   let from=0;for(const to of ends){result.push(points.slice(from,to+1));from=to+1;}
  }else{
   let flags;
   do{
    flags=u16(p);const child=u16(p+2);p+=4;
    const xy=!!(flags&2),words=!!(flags&1);
    const arg=()=>{const a=words?(xy?i16(p):u16(p)):(xy?v.getInt8(p):v.getUint8(p));p+=words?2:1;return a;};
    const a=arg(),b=arg();let xx=1,xyv=0,yx=0,yy=1;
    const fixed=()=>{const a=i16(p)/16384;p+=2;return a;};
    if(flags&8)xx=yy=fixed();else if(flags&64){xx=fixed();yy=fixed();}else if(flags&128){xx=fixed();xyv=fixed();yx=fixed();yy=fixed();}
    const next=contours(child,depth+1).map(c=>c.map(q=>({x:xx*q.x+yx*q.y,y:xyv*q.x+yy*q.y,on:q.on})));
    let dx=a,dy=b;
    if(!xy){const parent=result.flat()[a],point=next.flat()[b];if(!parent||!point)throw Error('Invalid composite attachment');dx=parent.x-point.x;dy=parent.y-point.y;}
    else if(flags&2048){dx=xx*a+yx*b;dy=xyv*a+yy*b;}
    if(flags&4){dx=Math.round(dx);dy=Math.round(dy);}
    for(const contour of next){for(const q of contour){q.x+=dx;q.y+=dy;}result.push(contour);}
   }while(flags&32);
  }
  if(p>end)throw Error('Invalid TTF glyph bounds');cache.set(g,result);return result;
 }
 return {unitsPerEm,glyphPath(cp){const g=glyphIndex(cp);return g?contours(g).map(contourPath).join(''):null;}};
}
