// Bounded numeric RLCVI adapter with linear dependent sources E, G, F, H. This is not the complete SPICE parser/engine.
// Dependent sources (textbook MNA stamps, SPICE argument order and current direction):
//   E n+ n- nc+ nc- gain   VCVS  V(n+)-V(n-) = gain (V(nc+)-V(nc-)); branch current unknown, flows n+ -> n- inside the source
//   G n+ n- nc+ nc- gm     VCCS  current gm (V(nc+)-V(nc-)) flows n+ -> n- inside the source
//   F n+ n- Vname gain     CCCS  current gain I(Vname) flows n+ -> n- inside the source; I(Vname) is the branch current of V source Vname
//   H n+ n- Vname r        CCVS  V(n+)-V(n-) = r I(Vname); branch current unknown
// The controlling element of F/H must be a V source of the same netlist (SPICE rule). Gains are any finite real numbers.
// Coupled inductors: `K<name> L1 L2 k` (0 < k <= 1) adds the mutual inductance M = k sqrt(L1 L2) between two L cards of the netlist
// (the dot sits at the first terminal of each inductor). Several K cards may share an inductor.
import {tokenizeNetlist,parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {translateMicroSign} from '../../vendor/spice-ts/solver/dist/parser/micro-sign.js';
import {MNAAssembler} from '../../vendor/spice-ts/solver/dist/mna/assembler.js';
import {Resistor} from '../../vendor/spice-ts/solver/dist/devices/resistor.js';
import {Capacitor} from '../../vendor/spice-ts/solver/dist/devices/capacitor.js';
import {Inductor} from '../../vendor/spice-ts/solver/dist/devices/inductor.js';
import {sparseSolve} from '../core/sparse.js';
import {stampDCCurrent,stampDCVoltage} from './dc-sources.js';
import {LAPLACE_STATE_NODE} from './laplace-source.js';

const BRANCH_TYPES=new Set(['V','L','E','H']);   // elements whose current is an MNA unknown
const DEPENDENT=new Set(['E','G','F','H']);

// The upper bounds accommodate flattened, transistor-rich subcircuits while keeping parsing and sparse MNA dimensions finite.
export const LINEAR_NETLIST_LIMITS=Object.freeze({maxCharacters:65536,maxLines:8192,maxLineLength:2048,maxComponents:4096,maxNodes:1024,maxIdentifierLength:64});
function fail(code,message,lineNumber){throw Object.assign(new Error(message),{code,...(lineNumber===undefined?{}:{lineNumber})});}
// V/I value list: [DC] <value> | DC <value> | AC <mag> [phaseDeg] in SPICE order, e.g.
// `1`, `DC 1`, `DC 1 AC 1 0`, `1 AC 1`, `AC 1 90`. DC defaults to 0. AC is a small-signal
// phasor mag*exp(j*phase), phase in degrees; it never affects the DC solution.
function parseSourceValues(tokens,line){
  const number=token=>{
    let v;try{v=parseNumber(token);}catch{fail('PARSE_ERROR','Invalid numeric device value: '+token,line);}
    if(!Number.isFinite(v))fail('PARSE_ERROR','Device value outside finite range',line);
    return v;
  };
  const keyword=token=>token===undefined?'':token.toUpperCase();
  let value,ac,i=0;
  if(keyword(tokens[0])!=='DC'&&keyword(tokens[0])!=='AC'){value=number(tokens[0]);i=1;}
  while(i<tokens.length){
    const key=keyword(tokens[i]);
    if(key==='DC'){
      if(value!==undefined||i+1>=tokens.length||['DC','AC'].includes(keyword(tokens[i+1])))fail('PARSE_ERROR','Malformed or duplicate DC value on source card',line);
      value=number(tokens[i+1]);i+=2;
    }else if(key==='AC'){
      if(ac)fail('PARSE_ERROR','Duplicate AC specification on source card',line);
      if(i+1>=tokens.length||['DC','AC'].includes(keyword(tokens[i+1])))fail('PARSE_ERROR','AC requires a magnitude',line);
      const mag=number(tokens[i+1]);let phaseDeg=0;i+=2;
      if(mag<0)fail('PARSE_ERROR','AC magnitude must be nonnegative',line);
      if(i<tokens.length&&!['DC','AC'].includes(keyword(tokens[i]))){phaseDeg=number(tokens[i]);i++;}
      ac={mag,phaseDeg};
    }else fail('NETLIST_UNSUPPORTED','Unexpected token on source card: '+tokens[i],line);
  }
  return {value:value??0,ac};
}
const AC_SWEEPS=['dec','oct','lin'];
function parseACCard(t,line){
  if(t.length!==5||!AC_SWEEPS.includes(t[1].toLowerCase()))fail('PARSE_ERROR','Expected .ac dec|oct|lin <points> <fstart> <fstop>',line);
  const n=[];
  for(const token of t.slice(2)){
    try{n.push(parseNumber(token));}catch{fail('PARSE_ERROR','Invalid number in .ac card: '+token,line);}
  }
  const [points,fstart,fstop]=n;
  if(!Number.isSafeInteger(points)||points<1)fail('PARSE_ERROR','.ac point count must be a positive integer',line);
  if(![fstart,fstop].every(Number.isFinite)||fstart<=0||fstop<fstart)fail('PARSE_ERROR','.ac requires 0 < fstart <= fstop (Hz)',line);
  return {sweep:t[1].toLowerCase(),points,fstart,fstop,lineNumber:line};
}

export function parseLinearNetlist(text,{firstLineIsTitle=true}={}){
  const lim=LINEAR_NETLIST_LIMITS;
  if(typeof text!=='string'||typeof firstLineIsTitle!=='boolean')throw new TypeError('Expected netlist text and boolean firstLineIsTitle');
  if(text.length>lim.maxCharacters)fail('NETLIST_LIMIT','Netlist character limit exceeded');
  const physical=text.split('\n');
  if(physical.length>lim.maxLines||physical.some(l=>l.length>lim.maxLineLength))fail('NETLIST_LIMIT','Netlist line limit exceeded');
  let ended=false,continuable=false;
  // Reject unsupported cards BEFORE the upstream tokenizer's POLY translation.
  for(let i=firstLineIsTitle?1:0;i<physical.length;i++){
    let line=physical[i],comment=endOfLineCommentStart(line);if(comment>=0)line=line.slice(0,comment);line=line.trim();
    if(!line||line.startsWith('*')||line.startsWith(';'))continue;
    if(ended)fail('NETLIST_UNSUPPORTED','Cards after .end are unsupported',i+1);
    if(/^\.end$/i.test(line)){ended=true;continuable=false;continue;}
    if(/^\.op$/i.test(line)){continuable=false;continue;}
    if(/^\.ac(\s|$)/i.test(line)){continuable=false;continue;}
    if(line.startsWith('+')){if(!continuable)fail('PARSE_ERROR','Continuation without a device card',i+1);continue;}
    if(!/^[RCLVIEGFHK]/i.test(line))fail('NETLIST_UNSUPPORTED','Only numeric R C L V I, dependent sources E G F H, coupling K, .op, .ac and .end cards are supported',i+1);
    continuable=true;
  }
  const names=new Set(),nodes=new Map(),components=[],couplings=[];let acCard;
  const identifier=(s,line)=>{
    if(!s||s.length>lim.maxIdentifierLength||! /^[a-z0-9_.$:+-]+$/i.test(s))fail('PARSE_ERROR','Invalid identifier',line);
    return s.toLowerCase();
  };
  for(const card of tokenizeNetlist(translateMicroSign(text,firstLineIsTitle),{firstLineIsTitle})){
    const t=card.tokens;if(t[0]?.toUpperCase()==='.OP'&&t.length===1)continue;
    if(t[0]?.toUpperCase()==='.AC'){
      if(acCard)fail('PARSE_ERROR','Duplicate .ac card',card.lineNumber);
      acCard=parseACCard(t,card.lineNumber);continue;
    }
    if(t[0]?.[0]?.toUpperCase()==='K'){
      if(t.length!==4)fail('NETLIST_UNSUPPORTED','Expected K<name> L1 L2 k (coupling between two inductors)',card.lineNumber);
      const key=identifier(t[0],card.lineNumber);
      if(names.has(key))fail('PARSE_ERROR','Duplicate device name',card.lineNumber);
      let k;try{k=parseNumber(t[3]);}catch{fail('PARSE_ERROR','Invalid coupling coefficient: '+t[3],card.lineNumber);}
      if(!(k>0&&k<=1))fail('PARSE_ERROR','Coupling coefficient k must satisfy 0 < k <= 1',card.lineNumber);
      names.add(key);couplings.push({name:t[0],l1:identifier(t[1],card.lineNumber),l2:identifier(t[2],card.lineNumber),k,lineNumber:card.lineNumber});
      continue;
    }
    const type=t[0]?.[0]?.toUpperCase(),source=type==='V'||type==='I',dependent=DEPENDENT.has(type);
    if(dependent){
      const want=type==='E'||type==='G'?6:5;
      if(t.length!==want && !(type==='E'&&t.length===7&&/^GBW=/i.test(t[6])))fail('NETLIST_UNSUPPORTED',want===6?`Expected ${type} n+ n- nc+ nc- value`:`Expected ${type} n+ n- Vname value`,card.lineNumber);
    }else if(!['R','C','L','V','I'].includes(type)||!(t.length===4||(source&&t.length>=4)))
      fail('NETLIST_UNSUPPORTED','Expected two terminals and one numeric value (V/I: optional DC value and AC magnitude [phase])',card.lineNumber);
    const key=identifier(t[0],card.lineNumber),from=identifier(t[1],card.lineNumber),to=identifier(t[2],card.lineNumber);
    if(names.has(key)||from===to)fail('PARSE_ERROR','Duplicate device name or identical terminals',card.lineNumber);
    if(t.slice(3).some(x=>x.includes('\u03bc')))fail('PARSE_ERROR','Greek mu is unsupported; use u or the micro sign',card.lineNumber);
    let value,ac,ctrl,cp,cn,gbw;
    if(dependent){
      const gainToken=type==='E'&&t.length===7?t[5]:t[t.length-1];
      try{value=parseNumber(gainToken);}catch{fail('PARSE_ERROR','Invalid numeric gain: '+gainToken,card.lineNumber);}
      if(!Number.isFinite(value))fail('PARSE_ERROR','Gain outside finite range',card.lineNumber);
      if(type==='E'&&t.length===7){try{gbw=parseNumber(t[6].slice(4));}catch{fail('PARSE_ERROR','Invalid GBW',card.lineNumber);}if(!(value>=1&&Number.isFinite(gbw)&&gbw>0&&Number.isFinite(value/(2*Math.PI*gbw))&&value/(2*Math.PI*gbw)>0))fail('PARSE_ERROR','GBW requires gain >= 1 and positive finite frequency',card.lineNumber);}
      if(type==='E'||type==='G'){cp=identifier(t[3],card.lineNumber);cn=identifier(t[4],card.lineNumber);}
      else ctrl=identifier(t[3],card.lineNumber);
    }else if(source)({value,ac}=parseSourceValues(t.slice(3),card.lineNumber));
    else try{value=parseNumber(t[3]);}catch{fail('PARSE_ERROR','Invalid numeric device value',card.lineNumber);}
    if(!dependent&&(!Number.isFinite(value)||(!source&&value<=0)||(type==='R'&&!Number.isFinite(1/value))))fail('PARSE_ERROR','Device value outside finite positive passive range',card.lineNumber);
    names.add(key);
    for(const node of [from,to,cp,cn])if(node!==undefined&&node!=='0'&&!nodes.has(node))nodes.set(node,nodes.size);
    components.push({name:t[0],type,from,to,value,...(gbw!==undefined?{gbw}:{}),...(cp!==undefined?{ctrlPos:cp,ctrlNeg:cn}:{}),...(ctrl!==undefined?{ctrl}:{}),...(ac?{ac}:{}),lineNumber:card.lineNumber});
    if(nodes.size>lim.maxNodes||components.length>lim.maxComponents)fail('NETLIST_LIMIT','Circuit dimension limit exceeded',card.lineNumber);
  }
  // An E source with GBW is a one-pole amplifier. Expand it to an internal
  // transconductance, 1-ohm resistor and capacitor, followed by a unity buffer.
  // Generate collision-free names only after collecting every user identifier.
  let serial=0;
  for(const c of [...components])if(c.gbw!==undefined){
    let node,g,r,cap;
    do{serial++;node=`__eevl_op_${serial}`;g=`G__eevl_op_${serial}`;r=`R__eevl_op_${serial}`;cap=`C__eevl_op_${serial}`;}
    while(nodes.has(node)||[g,r,cap].some(n=>names.has(n.toLowerCase())));
    const cp=c.ctrlPos,cn=c.ctrlNeg,gain=c.value,gbw=c.gbw;
    nodes.set(node,nodes.size);for(const n of [g,r,cap])names.add(n.toLowerCase());
    components.push({name:g,type:'G',from:node,to:'0',ctrlPos:cn,ctrlNeg:cp,value:gain,lineNumber:c.lineNumber},
      {name:r,type:'R',from:node,to:'0',value:1,lineNumber:c.lineNumber},
      {name:cap,type:'C',from:node,to:'0',value:gain/(2*Math.PI*gbw),lineNumber:c.lineNumber});
    c.ctrlPos=node;c.ctrlNeg='0';c.value=1;delete c.gbw;
    if(nodes.size>lim.maxNodes||components.length>lim.maxComponents)fail('NETLIST_LIMIT','Circuit dimension limit exceeded',c.lineNumber);
  }
  if(!components.length||!nodes.size)fail('PARSE_ERROR','Netlist must contain a non-ground node and a device');
  const vsources=new Map(components.filter(c=>c.type==='V').map(c=>[c.name.toLowerCase(),c.name]));
  for(const c of components)if(c.ctrl!==undefined){
    const actual=vsources.get(c.ctrl);
    if(!actual)fail('PARSE_ERROR',`Controlling source "${c.ctrl}" of ${c.name} must be a V source defined in the netlist`,c.lineNumber);
    c.ctrl=actual;
  }
  const inductors=new Map(components.filter(c=>c.type==='L').map(c=>[c.name.toLowerCase(),c]));
  for(const k of couplings){
    for(const l of [k.l1,k.l2])if(!inductors.has(l))fail('PARSE_ERROR',`Coupling ${k.name}: "${l}" is not an inductor (L card) of the netlist`,k.lineNumber);
    if(k.l1===k.l2)fail('PARSE_ERROR',`Coupling ${k.name}: needs two different inductors`,k.lineNumber);
    k.l1=inductors.get(k.l1).name;k.l2=inductors.get(k.l2).name;
  }
  return {nodes:[...nodes.keys()],components,...(couplings.length?{couplings}:{}),...(acCard?{ac:acCard}:{})};
}

function stampDependent(stampG,stampB,c,p,n,index,numNodes,branchIndex){
  const cp=index.get(c.ctrlPos)??-1,cn=index.get(c.ctrlNeg)??-1,add=(row,col,v)=>{if(row>=0&&col>=0)stampG(row,col,v);};
  if(c.type==='G'){add(p,cp,c.value);add(p,cn,-c.value);add(n,cp,-c.value);add(n,cn,c.value);return;}
  const ctl=c.ctrl===undefined?-1:numNodes+branchIndex.get(c.ctrl);
  if(c.type==='F'){add(p,ctl,c.value);add(n,ctl,-c.value);return;}
  const row=numNodes+branchIndex.get(c.name);
  stampDCVoltage(stampG,stampB,p,n,row,0);                 // V(n+)-V(n-) - (control term) = 0
  if(c.type==='E'){add(row,cp,-c.value);add(row,cn,c.value);}
  else add(row,ctl,-c.value);                               // H
}
export function assembleLinearNetlist(text,options){return assembleParsedLinearNetlist(parseLinearNetlist(text,options));}
// Assemble an already parsed circuit ({nodes,components}); text size limits apply only in parseLinearNetlist.
export function assembleParsedLinearNetlist(circuit,{structuralEntries=[]}={}){
  const index=new Map(circuit.nodes.map((name,i)=>[name,i]));
  const branches=circuit.components.filter(c=>BRANCH_TYPES.has(c.type)).map(c=>c.name),branchIndex=new Map(branches.map((name,i)=>[name,i]));
  const assembler=new MNAAssembler(circuit.nodes.length,branches.length,{deviceGmin:0}),ctx=assembler.getStampContext();
  for(const c of circuit.components){
    const p=index.get(c.from)??-1,n=index.get(c.to)??-1,terminals=[p,n];let device;
    if(c.type==='R')device=new Resistor(c.name,terminals,c.value);
    if(c.type==='C')device=new Capacitor(c.name,terminals,c.value);
    if(c.type==='L')device=new Inductor(c.name,terminals,branchIndex.get(c.name),c.value);
    if(device){device.stamp(ctx);device.stampDynamic?.(ctx);}
    else if(c.type==='I')stampDCCurrent(ctx.stampB,p,n,c.value);
    else if(c.type==='V')stampDCVoltage(ctx.stampG,ctx.stampB,p,n,assembler.numNodes+branchIndex.get(c.name),c.value);
    else stampDependent(ctx.stampG,ctx.stampB,c,p,n,index,assembler.numNodes,branchIndex);
  }
  const L=new Map(circuit.components.filter(c=>c.type==='L').map(c=>[c.name,c.value]));
  for(const k of circuit.couplings??[]){   // mutual inductance: branch rows v1 = L1 i1' + M i2', v2 = M i1' + L2 i2'
    const M=k.k*Math.sqrt(L.get(k.l1)*L.get(k.l2)),b1=assembler.numNodes+branchIndex.get(k.l1),b2=assembler.numNodes+branchIndex.get(k.l2);
    ctx.stampC(b1,b2,-M);ctx.stampC(b2,b1,-M);
  }
  // Nonlinear adapters may declare Jacobian positions that depend on an AST
  // rather than a fixed linear card. Zero stamps register CSC topology only.
  for(const [row,col] of structuralEntries){
    if(!Number.isInteger(row)||!Number.isInteger(col)||row<0||col<0||row>=assembler.systemSize||col>=assembler.systemSize)
      fail('PARSE_ERROR','Invalid structural matrix entry');
    ctx.stampG(row,col,0);
  }
  assembler.lockTopology();
  const csc=values=>({format:'csc',rows:assembler.systemSize,cols:assembler.systemSize,
    colPtr:assembler.colPtr.slice(),rowIndex:assembler.rowIdx.slice(),values:values.slice()});
  const G=csc(assembler.gValues),C=csc(assembler.cValues),b=assembler.b.slice();
  if(![...G.values,...C.values,...b].every(Number.isFinite))fail('NONFINITE_SYSTEM','Nonfinite assembled coefficients');
  return {...circuit,branches,G,C,b};
}

function assertDCReference(system){
  const names=['0',...system.nodes],neighbors=new Map(names.map(n=>[n,[]])),parent=new Map(names.map(n=>[n,n]));
  const root=name=>{while(parent.get(name)!==name)name=parent.get(name);return name;};
  for(const c of system.components){
    if(BRANCH_TYPES.has(c.type)){
      const p=root(c.from),n=root(c.to);
      if(p===n)fail('SINGULAR_MATRIX','Ideal voltage-source/inductor loop has no unique DC branch currents');
      parent.set(p,n);
    }
    if(c.type==='R'||BRANCH_TYPES.has(c.type)){
      neighbors.get(c.from).push(c.to);neighbors.get(c.to).push(c.from);
    }
  }
  const reached=new Set(['0']),queue=['0'];
  for(let i=0;i<queue.length;i++)for(const n of neighbors.get(queue[i]))if(!reached.has(n)){reached.add(n);queue.push(n);}
  // State nodes of a LAPLACE realization (laplace-source.js) are defined at DC by their controlled-source equation
  // A x + B u = 0, not by an R/V/L path; when that equation is singular (pole at s = 0) the LU factorization reports it.
  const floating=system.nodes.filter(n=>!reached.has(n)&&!LAPLACE_STATE_NODE.test(n));
  if(floating.length)fail('SINGULAR_MATRIX','No DC reference through R/V/L for nodes: '+floating.join(', '));
}
/** Current through element c from c.from to c.to at solution x. voltage(name) gives node voltages; branchIndex maps V/L/E/H names to x indices. */
export function componentCurrent(c,voltage,x,branchIndex){
  switch(c.type){
    case 'R':return (voltage(c.from)-voltage(c.to))/c.value;
    case 'C':return 0;
    case 'I':return c.value;
    case 'G':return c.value*(voltage(c.ctrlPos)-voltage(c.ctrlNeg));
    case 'F':return c.value*x[branchIndex.get(c.ctrl)];
    default:return x[branchIndex.get(c.name)];
  }
}
/** Voltage that a branch element (V, L, E, H) imposes across from-to at solution x. */
export function constraintValue(c,voltage,x,branchIndex){
  switch(c.type){
    case 'V':return c.value;
    case 'E':return c.value*(voltage(c.ctrlPos)-voltage(c.ctrlNeg));
    case 'H':return c.value*x[branchIndex.get(c.ctrl)];
    default:return 0;
  }
}
export function solveLinearDC(text,options){
  const system=assembleLinearNetlist(text,options);assertDCReference(system);
  const x=sparseSolve(system.G,system.b),nodeIndex=new Map(system.nodes.map((name,i)=>[name,i]));
  const branchIndex=new Map(system.branches.map((name,i)=>[name,system.nodes.length+i])),kcl=new Float64Array(system.nodes.length);
  const voltage=name=>name==='0'?0:x[nodeIndex.get(name)];let powerBalanceError=0,maxVoltageConstraintResidual=0;
  const components=system.components.map(c=>{
    const voltageDrop=voltage(c.from)-voltage(c.to);
    const current=componentCurrent(c,voltage,x,branchIndex);
    if(c.from!=='0')kcl[nodeIndex.get(c.from)]+=current;
    if(c.to!=='0')kcl[nodeIndex.get(c.to)]-=current;
    const power=voltageDrop*current;powerBalanceError+=power;
    if(BRANCH_TYPES.has(c.type))maxVoltageConstraintResidual=Math.max(maxVoltageConstraintResidual,Math.abs(voltageDrop-constraintValue(c,voltage,x,branchIndex)));
    if(![voltageDrop,current,power,powerBalanceError].every(Number.isFinite))fail('NONFINITE_RESULT','Nonfinite circuit result');
    return {...c,voltageDrop,current,power};
  });
  return {nodes:[{name:'0',voltage:0},...system.nodes.map(name=>({name,voltage:voltage(name)}))],components,
    maxKclResidual:Math.max(...kcl.map(Math.abs)),maxVoltageConstraintResidual,powerBalanceError,
    system:{G:system.G,C:system.C,b:system.b,solution:x,branchNames:system.branches}};
}
