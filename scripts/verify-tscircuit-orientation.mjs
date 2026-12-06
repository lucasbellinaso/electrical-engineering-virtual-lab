// Verifica a orientacao do eixo y de generated/*.json (tscircuit) contra o sistema de coordenadas do SVG.
// Sem DOM e sem eval: analisador numerico minimo de tags, transform e atributo d. Uso:
//   node scripts/verify-tscircuit-orientation.mjs [--json]
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../assets/vendor/tscircuit/schematic-symbols');
const NUM=/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const nums=s=>(String(s).match(NUM)||[]).map(Number);
const I=[1,0,0,1,0,0];
const mul=(m,n)=>[m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];
const app=(m,p)=>({x:m[0]*p.x+m[2]*p.y+m[4],y:m[1]*p.x+m[3]*p.y+m[5]});

export function parseTransform(text){
  let m=I;
  if(!text)return m;
  for(const t of String(text).matchAll(/(matrix|translate|scale|rotate)\s*\(([^)]*)\)/g)){
    const a=nums(t[2]);let n;
    if(t[1]==='matrix'&&a.length===6)n=a;
    else if(t[1]==='translate')n=[1,0,0,1,a[0]??0,a[1]??0];
    else if(t[1]==='scale')n=[a[0]??1,0,0,a[1]??a[0]??1,0,0];
    else if(t[1]==='rotate'){
      const r=(a[0]??0)*Math.PI/180,c=Math.cos(r),s=Math.sin(r),cx=a[1]??0,cy=a[2]??0;
      n=[c,s,-s,c,cx-c*cx+s*cy,cy-s*cx-c*cy];
    }else throw new Error('transform invalido');
    m=mul(m,n);
  }
  return m;
}

// Pontos densos de um atributo d (M L H V C S Q T A Z, absolutos/relativos). Arcos: reta entre extremos.
export function samplePath(d,step=0.05){
  const out=[],tok=String(d).match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)||[];
  let i=0,cmd='',x=0,y=0,sx=0,sy=0,lcx=0,lcy=0,prev='';
  const num=()=>{const v=Number(tok[i++]);if(!Number.isFinite(v))throw new Error('path invalido');return v;};
  const line=(x2,y2)=>{const n=Math.max(1,Math.ceil(Math.hypot(x2-x,y2-y)/step));for(let k=1;k<=n;k++)out.push({x:x+(x2-x)*k/n,y:y+(y2-y)*k/n});x=x2;y=y2;};
  const cubic=(a,b,c,e,f,g)=>{for(let k=1;k<=24;k++){const t=k/24,u=1-t;out.push({x:u**3*x+3*u*u*t*a+3*u*t*t*c+t**3*f,y:u**3*y+3*u*u*t*b+3*u*t*t*e+t**3*g});}lcx=c;lcy=e;x=f;y=g;};
  while(i<tok.length){
    if(/[a-zA-Z]/.test(tok[i]))cmd=tok[i++];
    else if(cmd==='M')cmd='L';else if(cmd==='m')cmd='l';
    const rel=cmd===cmd.toLowerCase(),C=cmd.toUpperCase(),ox=rel?x:0,oy=rel?y:0;
    if(C==='M'){x=num()+ox;y=num()+oy;sx=x;sy=y;out.push({x,y});}
    else if(C==='L')line(num()+ox,num()+oy);
    else if(C==='H')line(num()+ox,y);
    else if(C==='V')line(x,num()+oy);
    else if(C==='C'){const a=num()+ox,b=num()+oy,c=num()+ox,e=num()+oy,f=num()+ox,g=num()+oy;cubic(a,b,c,e,f,g);}
    else if(C==='S'){const rc=/[CS]/i.test(prev),a=rc?2*x-lcx:x,b=rc?2*y-lcy:y,c=num()+ox,e=num()+oy,f=num()+ox,g=num()+oy;cubic(a,b,c,e,f,g);}
    else if(C==='Q'){const qx=num()+ox,qy=num()+oy,f=num()+ox,g=num()+oy;cubic(x+2/3*(qx-x),y+2/3*(qy-y),f+2/3*(qx-f),g+2/3*(qy-g),f,g);}
    else if(C==='T'){const f=num()+ox,g=num()+oy;line(f,g);}
    else if(C==='A'){num();num();num();num();num();line(num()+ox,num()+oy);}
    else if(C==='Z'){line(sx,sy);}
    else throw new Error('comando de path invalido: '+cmd);
    prev=cmd;
  }
  return out;
}

const circle=(cx,cy,r)=>Array.from({length:48},(_,k)=>({x:cx+r*Math.cos(k*Math.PI/24),y:cy+r*Math.sin(k*Math.PI/24)}));

/** Extrai pontos de tracado e blocos de referencia (circulos com id "refblock*") em coordenadas do SVG apos todas as transformacoes. */
export function parseSvg(text){
  const src=text.replace(/<!--[\s\S]*?-->/g,'').replace(/<\?[\s\S]*?\?>/g,'');
  const tag=/<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const stack=[I],skip=[],points=[],refs=[],names=[],cross=[];
  const attr=(s,n)=>{const m=new RegExp('(?:^|\\s)'+n+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(s);return m?(m[1]??m[2]):undefined;};
  let viewBox;
  for(const t of src.matchAll(tag)){
    const [,close,name,a,self]=t;
    if(close){stack.pop();if(skip.length&&skip[skip.length-1]===stack.length)skip.pop();continue;}
    const m=mul(stack[stack.length-1],parseTransform(attr(a,'transform')));
    if(name==='svg'&&!viewBox)viewBox=nums(attr(a,'viewBox')||'');
    const hidden=skip.length>0||['defs','sodipodi:namedview','clipPath','marker','text','title'].includes(name);
    if(!self){stack.push(m);if(!skip.length&&hidden)skip.push(stack.length-1);}
    if(hidden&&!self)continue;
    if(skip.length||(self&&hidden))continue;
    const id=attr(a,'id')||'';
    const style=(attr(a,'style')||'')+' fill:'+(attr(a,'fill')||'')+' stroke:'+(attr(a,'stroke')||'');
    const marker=/(?:fill|stroke)\s*[:=]?\s*(?:red|blue|green|#833|#ff0000)\b/i.test(style);
    const red=/(?:fill|stroke)\s*[:=]?\s*(?:red|#ff0000)\b/i.test(style);
    if(name==='circle'&&/^refblock/.test(id)){refs.push({id,...app(m,{x:Number(attr(a,'cx')),y:Number(attr(a,'cy'))})});continue;}
    if(marker){
      // Marcadores de depuracao dos SVGs gerados: retangulos vermelhos e cruzes (2 linhas) vermelhas = pinos.
      if(red&&name==='rect'){const [x,y,w,h]=['x','y','width','height'].map(k=>Number(attr(a,k)||0));refs.push({id:id||'rect',...app(m,{x:x+w/2,y:y+h/2})});}
      else if(red&&name==='line'){const [x1,y1,x2,y2]=['x1','y1','x2','y2'].map(k=>Number(attr(a,k)||0));cross.push(app(m,{x:(x1+x2)/2,y:(y1+y2)/2}));}
      continue;
    }
    if(name==='circle'){const [cx,cy,r]=['cx','cy','r'].map(k=>Number(attr(a,k)||0));if(r>0&&!/^refblock/.test(id))points.push(circle(cx,cy,r).map(p=>app(m,p)));continue;}
    if(name==='path'){points.push(samplePath(attr(a,'d')||'').map(p=>app(m,p)));}
    else if(name==='line'){const [x1,y1,x2,y2]=['x1','y1','x2','y2'].map(k=>Number(attr(a,k)||0));points.push(samplePath(`M${x1} ${y1}L${x2} ${y2}`).map(p=>app(m,p)));}
    else if(name==='rect'){const [x,y,w,h]=['x','y','width','height'].map(k=>Number(attr(a,k)||0));if(w>0&&h>0&&!/background|page/i.test(id))points.push(samplePath(`M${x} ${y}h${w}v${h}h${-w}z`).map(p=>app(m,p)));}
    else if(name==='polyline'||name==='polygon'){const n=nums(attr(a,'points')||'');let d='';for(let k=0;k+1<n.length;k+=2)d+=(k?'L':'M')+n[k]+' '+n[k+1];points.push(samplePath(d+(name==='polygon'?'z':'')).map(p=>app(m,p)));}
  }
  for(const c of cross)if(!refs.some(r=>Math.hypot(r.x-c.x,r.y-c.y)<1e-6))refs.push({id:'cross',...c});
  return {viewBox,paths:points.filter(p=>p.length),refblocks:refs};
}

const bbox=pts=>{const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);return {minX:Math.min(...xs),maxX:Math.max(...xs),minY:Math.min(...ys),maxY:Math.max(...ys)};};
const near=(p,cloud)=>{let b=Infinity;for(const q of cloud){const d=(p.x-q.x)**2+(p.y-q.y)**2;if(d<b)b=d;}return Math.sqrt(b);};

const DIHEDRAL=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0],[1,0,0,-1],[0,1,1,0],[-1,0,0,1],[0,-1,-1,0]]; // [a,b,c,d]: x'=a*x+c*y, y'=b*x+d*y; os 4 ultimos tem det=-1
const det=m=>m[0]*m[3]-m[1]*m[2];
const rotate=(m,p)=>({x:m[0]*p.x+m[2]*p.y,y:m[1]*p.x+m[3]*p.y});

/**
 * Ajusta o SVG ao JSON por similaridade (4 rotacoes, com e sem reflexao; escala e translacao livres).
 * det=-1 no melhor ajuste significa que o JSON e o SVG tem eixos y de sentidos opostos (JSON y para cima, SVG y para baixo).
 * Simbolos com simetria especular dao ajustes equivalentes com det=+1 e det=-1: veredito "indeterminado".
 */
export function compareSymbol(name,dir=DIR){
  const json=JSON.parse(readFileSync(`${dir}/generated/${name}.json`,'utf8'));
  const svg=parseSvg(readFileSync(`${dir}/${name}.svg`,'utf8'));
  const jp=[...Object.values(json.paths).flatMap(p=>p.points),...Object.values(json.circles||{}).filter(c=>c.radius>0).flatMap(c=>circle(c.x,c.y,c.radius))],sp=svg.paths.flat();
  const bj=bbox(jp);
  const jr=Object.entries(json.refblocks).map(([id,p])=>({id,x:p.x,y:p.y}));
  const usePins=jr.length>0&&jr.length===svg.refblocks.length;
  const fits=DIHEDRAL.map(D=>{
    const rs=sp.map(p=>rotate(D,p)),bs=bbox(rs);
    const scale=((bj.maxX-bj.minX)/(bs.maxX-bs.minX)+(bj.maxY-bj.minY)/(bs.maxY-bs.minY))/2;
    const mp=p=>{const q=rotate(D,p);return {x:scale*(q.x-(bs.minX+bs.maxX)/2)+(bj.minX+bj.maxX)/2,y:scale*(q.y-(bs.minY+bs.maxY)/2)+(bj.minY+bj.maxY)/2};};
    const cloud=sp.map(mp);
    const shape=jp.reduce((s,p)=>s+near(p,cloud),0)/jp.length;
    const pins=usePins?(()=>{const mapped=svg.refblocks.map(mp);return jr.reduce((s,p)=>s+near(p,mapped),0)/jr.length;})():null;
    return {D,det:det(D),scale,shape,pins,score:shape+(pins??0)};
  });
  const best=fits.reduce((a,b)=>b.score<a.score?b:a);
  const other=fits.filter(f=>f.det!==best.det).reduce((a,b)=>b.score<a.score?b:a);
  const gap=other.score-best.score;
  const poorFit=best.score>0.1;
  const ambiguous=gap<0.004||poorFit;
  return {name,jsonPins:jr.length,svgPins:svg.refblocks.length,usedPins:usePins,scale:best.scale,bestScore:best.score,
    bestDet:best.det,poorFit,rotation:best.D.join(','),otherScore:other.score,gap,ambiguous,
    jsonYUp:ambiguous?null:best.det<0};
}

export function listSymbols(dir=DIR){return readdirSync(`${dir}/generated`).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)).sort();}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const rows=listSymbols().map(n=>compareSymbol(n));
  if(process.argv.includes('--json'))console.log(JSON.stringify(rows,null,1));
  else for(const r of rows)console.log(r.name.padEnd(32),(r.jsonPins+'/'+r.svgPins).padEnd(5),'D['+r.rotation+']','det',String(r.bestDet).padStart(2),'score',r.bestScore.toFixed(4),'other',r.otherScore.toFixed(4),'gap',r.gap.toFixed(4),r.poorFit?'ajuste ruim':r.ambiguous?'indeterminado':r.jsonYUp?'JSON y para cima':'JSON y para baixo');
}
