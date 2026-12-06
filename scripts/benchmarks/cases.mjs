import {createRandom} from '../../assets/js/core/random.js';
import {mmul,eye} from '../../assets/js/core/matrix.js';
import {cmmul,fromParts} from '../../assets/js/core/cmatrix.js';
import {indexNets} from '../../assets/js/schematic/connectivity.js';

// Construct A = D (I + E), ||E||inf <= 1/4. D spans the requested scale ratio.
// The scale ratio is not a measured condition number.
export function linearCase({n=8,rhs=1,seed=1,density=1,scaleRatio=1,complex=false}={}) {
  if(!Number.isInteger(n)||n<1||n>512||!Number.isInteger(rhs)||rhs<1||rhs>64||
    !Number.isFinite(density)||density<0||density>1||!Number.isFinite(scaleRatio)||scaleRatio<1||scaleRatio>1e12)
    throw new RangeError('Invalid linear case dimensions or scaling');
  const {uniform}=createRandom(seed);
  const random=()=>2*uniform()-1;
  const re=eye(n),im=Array.from({length:n},()=>Array(n).fill(0));
  for(let i=0;i<n;i++){
    const scale=scaleRatio**(i/Math.max(1,n-1));
    for(let j=0;j<n;j++)if(i!==j&&uniform()<density){
      re[i][j]=random()/(8*n);if(complex)im[i][j]=random()/(8*n);
    }
    for(let j=0;j<n;j++){re[i][j]*=scale;im[i][j]*=scale;}
  }
  const xr=Array.from({length:n},()=>Array.from({length:rhs},random));
  const xi=Array.from({length:n},()=>Array.from({length:rhs},()=>complex?random():0));
  const A=complex?fromParts(re,im):re, expected=complex?fromParts(xr,xi):xr;
  const B=(complex?cmmul:mmul)(A,expected);
  return {id:'linear-v1',n,rhs,seed,density,scaleRatio,complex,A,B,expected};
}
export function nonlinearCase({n=4,seed=1}={}) {
  if(!Number.isInteger(n)||n<1||n>512)throw new RangeError('Invalid dimension');
  const {uniform}=createRandom(seed),expected=Array.from({length:n},()=>2*uniform()-1);
  return {id:'monotone-cubic-v1',seed,n,expected,x0:Array(n).fill(0),
    residual:x=>x.map((v,i)=>v+v**3-expected[i]-expected[i]**3)};
}
export function decayCase({n=4,rateRatio=10,tEnd=1}={}) {
  if(!Number.isInteger(n)||n<1||n>512||!Number.isFinite(rateRatio)||rateRatio<1||!Number.isFinite(tEnd)||tEnd<=0)
    throw new RangeError('Invalid decay case');
  const rates=Array.from({length:n},(_,i)=>rateRatio**(i/Math.max(1,n-1)));
  return {id:'diagonal-decay-v1',rates,tEnd,y0:Array(n).fill(1),
    derivative:(_t,y)=>y.map((v,i)=>-rates[i]*v),exact:t=>rates.map(k=>Math.exp(-k*t))};
}
export function diagramCase({sections=3,kind='ladder',seed=1}={}) {
  if(!Number.isInteger(sections)||sections<1||sections>32||!['ladder','chain','mesh'].includes(kind))throw new RangeError('Invalid diagram case');
  const {uniform}=createRandom(seed),components=[];
  const add=(id,type,a,b)=>components.push({id,type,displayValue:type==='V'?'5':type==='C'?'1u':'1k',ports:[{id:'p',net:a},{id:'n',net:b}]});
  add('V1','V','n0','0');
  for(let i=1;i<=sections;i++){
    add('R'+i,'R','n'+(i-1),'n'+i);
    if(kind!=='chain'||i===sections)add('C'+i,'C','n'+i,'0');
    if(kind==='mesh'&&i>1)add('X'+i,'R','n'+Math.floor(uniform()*(i-1)),'n'+i);
  }
  return {id:'diagram-v1',kind,sections,seed,components,nets:[...indexNets(components)]};
}

// Orthogonal factors from seeded plane rotations; singular values prescribed.
export function conditionedCase({n=8,condition=100,seed=1}={}) {
  if(!Number.isInteger(n)||n<2||n>128||!Number.isFinite(condition)||condition<1||condition>1e12)throw new RangeError('Invalid condition case');
  const {uniform}=createRandom(seed);
  const orthogonal=()=>{const Q=eye(n);for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    const t=2*Math.PI*uniform(),c=Math.cos(t),s=Math.sin(t);
    for(let k=0;k<n;k++){const a=Q[k][i],b=Q[k][j];Q[k][i]=c*a-s*b;Q[k][j]=s*a+c*b;}
  }return Q;};
  const U=orthogonal(),V=orthogonal(),singularValues=Array.from({length:n},(_,i)=>condition**(-i/(n-1)));
  const A=mmul(U.map(row=>row.map((v,i)=>v*singularValues[i])),V[0].map((_,i)=>V.map(row=>row[i])));
  const expected=Array.from({length:n},()=>[2*uniform()-1]);
  return {id:'conditioned-v1',n,seed,condition,singularValues,A,B:mmul(A,expected),expected,complex:false};
}
// Native CSC tridiagonal system; no dense intermediate.
export function sparseCase({n=100,seed=1}={}) {
  if(!Number.isInteger(n)||n<2||n>100000)throw new RangeError('Invalid sparse dimension');
  const {uniform}=createRandom(seed),expected=Array.from({length:n},()=>2*uniform()-1);
  const colPtr=[0],rowIndex=[],values=[],B=Array(n).fill(0);
  for(let j=0;j<n;j++){
    for(let i=Math.max(0,j-1);i<=Math.min(n-1,j+1);i++){
      const v=i===j?4:-1;rowIndex.push(i);values.push(v);B[i]+=v*expected[j];
    }colPtr.push(values.length);
  }
  return {id:'sparse-tridiagonal-v1',n,seed,A:{format:'csc',rows:n,cols:n,colPtr,rowIndex,values},B,expected};
}

// Resistive ladder with ideal voltage source: symmetric indefinite MNA.
export function mnaCase({sections=4,voltage=5,resistance=1000}={}) {
  if(!Number.isInteger(sections)||sections<1||sections>128||!Number.isFinite(voltage)||!Number.isFinite(resistance)||resistance<=0)throw new RangeError('Invalid MNA case');
  const n=sections+2,g=1/resistance,A=Array.from({length:n},()=>Array(n).fill(0)),B=Array.from({length:n},()=>[0]);
  for(let i=0;i<sections;i++){A[i][i]+=g;A[i+1][i+1]+=g;A[i][i+1]-=g;A[i+1][i]-=g;}
  A[sections][sections]+=g;A[0][n-1]=A[n-1][0]=1;B[n-1][0]=voltage;
  const expected=Array.from({length:sections+1},(_,i)=>[voltage*(sections+1-i)/(sections+1)]);
  expected.push([-voltage/(resistance*(sections+1))]);
  return {id:'mna-resistive-v1',A,B,expected,complex:false};
}
// Generic signal graph, not accepted by the current electrical layout adapter.
export function multiportCase({stages=4}={}) {
  if(!Number.isInteger(stages)||stages<1||stages>32)throw new RangeError('Invalid stages');
  const components=Array.from({length:stages},(_,i)=>({id:'block'+i,type:'block',ports:[
    {id:'in',net:'signal'+i},{id:'feedback',net:'feedback'},{id:'out',net:'signal'+(i+1)}]}));
  return {id:'multiport-v1',components,nets:[...indexNets(components)],obstacles:[{x:120,y:40,width:60,height:80}],coordinateUnits:'diagram'};
}

export function diodeCase({resistance=1000,saturation=1e-12,thermal=0.02585,voltage=0.65}={}) {
  if(![resistance,saturation,thermal,voltage].every(Number.isFinite)||resistance<=0||saturation<=0||thermal<=0||voltage<0)throw new RangeError('Invalid diode case');
  const current=saturation*Math.expm1(voltage/thermal),source=voltage+resistance*current;
  if(!Number.isFinite(source))throw new RangeError('Diode overflow');
  return {id:'diode-dc-v1',resistance,saturation,thermal,source,expected:[voltage],x0:[0],
    residual:([v])=>[(v-source)/resistance+saturation*Math.expm1(v/thermal)]};
}
export function rcCase({resistance=1000,capacitance=1e-6,source=5}={}) {
  if(![resistance,capacitance,source].every(Number.isFinite)||resistance<=0||capacitance<=0)throw new RangeError('Invalid RC case');
  const tau=resistance*capacitance;
  if(!Number.isFinite(tau)||tau<=0)throw new RangeError('Invalid time constant');
  return {id:'rc-transient-v1',resistance,capacitance,source,tau,tEnd:5*tau,y0:[0],
    derivative:(_t,[v])=>[(source-v)/tau],exact:t=>[-source*Math.expm1(-t/tau)]};
}
