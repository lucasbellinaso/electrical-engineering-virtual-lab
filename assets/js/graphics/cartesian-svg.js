// Static Cartesian SVG from normalized plot data/layout. No DOM or external resources.
// Unsupported semantics are rejected rather than silently approximated.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const num=x=>{if(!Number.isFinite(x))throw Error('Nonfinite SVG coordinate');return String(Number(x.toFixed(3)));};
const color=c=>{if(c==='none'||/^#[0-9a-f]{6}$/i.test(c))return c;throw Error('Unsupported SVG color');};
const text=(x,y,s,extra='')=>'<text x="'+num(x)+'" y="'+num(y)+'" '+extra+'>'+esc(s)+'</text>';
const line=(x,y,X,Y,extra='')=>'<line x1="'+num(x)+'" y1="'+num(y)+'" x2="'+num(X)+'" y2="'+num(Y)+'" '+extra+'/>';
const rect=(x,y,w,h,extra='')=>'<rect x="'+num(x)+'" y="'+num(y)+'" width="'+num(w)+'" height="'+num(h)+'" '+extra+'/>';
const dash={solid:'',dash:'7 5',dot:'2 4',dashdot:'7 4 2 4'};
function axis(a,values){
 const log=a.type==='log',transform=v=>typeof v==='number'&&Number.isFinite(v)&&(!log||v>0)?(log?Math.log10(v):v):NaN;
 let lo=Infinity,hi=-Infinity;
 for(const v of values){const z=transform(v);if(Number.isFinite(z)){lo=Math.min(lo,z);hi=Math.max(hi,z);}}
 if(a.range){[lo,hi]=a.range;}else if(lo===Infinity){[lo,hi]=[0,1];}else if(lo===hi){const d=Math.abs(lo)*0.05||0.5;lo-=d;hi+=d;}else{const d=(hi-lo)*0.04;lo-=d;hi+=d;}
 if(!Number.isFinite(lo)||!Number.isFinite(hi)||!(hi>lo)||!Number.isFinite(hi-lo))throw Error('Unsupported axis range');
 const raw=(hi-lo)/5,power=10**Math.floor(Math.log10(raw)),m=raw/power,step=log&&hi-lo>=2?Math.max(1,Math.ceil(raw)):(m<=1?1:m<=2?2:m<=5?5:10)*power;
 const ticks=[];if(Number.isFinite(step)&&step>0)for(let i=0;i<20;i++){const z=(Math.ceil(lo/step-1e-10)+i)*step;if(z>hi+step*1e-8)break;if(z>=lo-step*1e-8)ticks.push([z,log?10**z:z]);}
 return {map:v=>(transform(v)-lo)/(hi-lo),ticks:ticks.map(([z,v])=>[(z-lo)/(hi-lo),String(Number(v.toPrecision(5)))])};
}
export function renderCartesianSvg({data,layout},{width=640,height=480,background='#ffffff'}={}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<200||height<150||width>4096||height>4096)throw Error('Invalid SVG size');
 const ink=color(layout.font?.color??'#172f43'),bg=color(background),out=['<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'" role="img">','<g font-family="Arial, sans-serif" font-size="12" fill="'+ink+'">'];
 if(bg!=='none')out.push(rect(0,0,width,height,'fill="'+bg+'"'));
 const keys=Object.keys(layout).filter(k=>/^xaxis\d*$/.test(k));
 for(const [i,key] of keys.entries()){
  const suffix=key.slice(5),xa=layout[key],ya=layout['yaxis'+suffix];
  if(!ya||ya.scaleanchor||ya.overlaying||xa.minor||ya.minor)throw Error('Headless SVG does not support equal aspect, dual axes or minor grid');
  const traces=data.filter(t=>t.xaxis==='x'+suffix||(!suffix&&t.xaxis==='x'));
  if(traces.some(t=>t.type!=='scatter'||t.yaxis!=='y'+suffix||t.fill||t.error_y||!['lines','markers','lines+markers'].includes(t.mode)||t.line?.shape&&!['hv'].includes(t.line.shape)||t.marker&&(!['circle','circle-open','square','square-open'].includes(t.marker.symbol)||Array.isArray(t.marker.color)||Array.isArray(t.marker.size))))throw Error('Unsupported headless SVG trace or marker');
  const xs=axis(xa,traces.flatMap(t=>t.x)),ys=axis(ya,traces.flatMap(t=>t.y));
  const left=62+(width-90)*xa.domain[0],right=62+(width-90)*xa.domain[1],top=45+(height-100)*(1-ya.domain[1]),bottom=45+(height-100)*(1-ya.domain[0]),w=right-left,h=bottom-top;
  if(w<30||h<30)throw Error('Headless SVG subplot too small');
  const X=v=>left+w*xs.map(v),Y=v=>bottom-h*ys.map(v),clip='clip'+i;
  out.push('<defs><clipPath id="'+clip+'">'+rect(left,top,w,h)+'</clipPath></defs>');
  const grid='stroke="#dce4e7" stroke-width="1"',border='stroke="#5b6d79" stroke-width="1"';
  for(const [p,label] of xs.ticks){const x=left+p*w;if(xa.showgrid)out.push(line(x,top,x,bottom,grid));out.push(line(x,bottom,x,bottom+4,border),text(x,bottom+17,label,'text-anchor="middle"'));}
  for(const [p,label] of ys.ticks){const y=bottom-p*h;if(ya.showgrid)out.push(line(left,y,right,y,grid));out.push(line(left-4,y,left,y,border),text(left-8,y+4,label,'text-anchor="end"'));}
  out.push(rect(left,top,w,h,'fill="none" '+border),text((left+right)/2,bottom+35,xa.title?.text,'text-anchor="middle"'),text(left-46,(top+bottom)/2,ya.title?.text,'text-anchor="middle" transform="rotate(-90 '+num(left-46)+' '+num((top+bottom)/2)+')"'));
  out.push('<g clip-path="url(#'+clip+')">');
  for(const t of traces){
   const points=t.x.map((v,j)=>[X(v),Y(t.y[j])]);
   const valid=p=>p.every(Number.isFinite)&&p.every(v=>Math.abs(v)<1e9);
   if(t.mode.includes('lines')){
    const stroke=color(t.line?.color??'#1264a2'),sw=t.line?.width??1.5;
    if(!Number.isFinite(sw)||sw<0||!Object.hasOwn(dash,t.line?.dash??'solid'))throw Error('Unsupported line style');
    let path='',prev=null;
    for(const p of points){if(!valid(p)){prev=null;continue;}if(!prev)path+='M'+num(p[0])+' '+num(p[1]);else{if(t.line?.shape==='hv')path+='L'+num(p[0])+' '+num(prev[1]);path+='L'+num(p[0])+' '+num(p[1]);}prev=p;}
    out.push('<path d="'+path+'" fill="none" stroke="'+stroke+'" stroke-width="'+num(sw)+'" stroke-dasharray="'+dash[t.line?.dash??'solid']+'"/>');
   }
   if(t.mode.includes('markers')){
    const m=t.marker??{},r=(m.size??6)/2,stroke=color(m.line?.color??m.color??'#1264a2'),fill=m.symbol?.endsWith('-open')?'none':color(m.color??'#1264a2');
    if(!Number.isFinite(r)||r<0)throw Error('Invalid marker size');
    for(const [x,y] of points.filter(valid)){const style='fill="'+fill+'" stroke="'+stroke+'" stroke-width="1.2"';out.push(m.symbol?.startsWith('square')?rect(x-r,y-r,2*r,2*r,style):'<circle cx="'+num(x)+'" cy="'+num(y)+'" r="'+num(r)+'" '+style+'/>');}
   }
  }
  out.push('</g>');
  const title=layout.annotations?.find(a=>a.name==='title'&&Math.abs(a.x-(xa.domain[0]+xa.domain[1])/2)<1e-9&&Math.abs(a.y-ya.domain[1])<1e-9);
  if(title)out.push(text((left+right)/2,top-9,title.text,'text-anchor="middle" font-size="14"'));
  if(layout.showlegend){
   const entries=traces.filter(t=>t.showlegend);if(entries.length){
    const l=layout.legend??{},lw=Math.min(w,Math.max(75,...entries.map(t=>String(t.name).length*7+38))),lh=entries.length*18+10;
    if(lh>h||entries.some(t=>String(t.name).length*7+38>lw))throw Error('Headless SVG legend does not fit');
    const lx=left+(w-lw)*(l.x??1),ly=top+(h-lh)*(1-(l.y??1));
    out.push(rect(lx,ly,lw,lh,'fill="#ffffff" stroke="#dce4e7"'));
    entries.forEach((t,j)=>{const y=ly+15+j*18;out.push(line(lx+6,y-4,lx+25,y-4,'stroke="'+color(t.line?.color??t.marker?.color??'#1264a2')+'" stroke-width="2"'),text(lx+30,y,t.name));});
   }
  }
 }
 const title=layout.annotations?.find(a=>a.name==='sgtitle');if(title)out.push(text(width/2,18,title.text,'text-anchor="middle" font-size="16"'));
 out.push('</g></svg>');return out.join('\n');
}
