// Netlist adapter adding Shockley diodes (D cards, .model D(IS,N)), level-1 MOSFETs (M cards, .model NMOS|PMOS(VTO,KP,LAMBDA)) and
// Ebers-Moll BJTs (Q cards, .model NPN|PNP(IS,BF,BR)) on top of the linear RLCVI + dependent-source parser.
// Strategy: each D card is rewritten to a placeholder 1-ohm resistor R__<name> (same line number) so
// the linear parser/assembler supply node indices, sparsity pattern and structural DC checks.
// Each M card (drain gate source bulk model [W=..] [L=..]) becomes R__<name> d s 1 in place plus, appended before .end,
// G__<name> d s g s 1 (so the Jacobian entries (d,g) and (s,g) exist) and, when bulk differs from source, R__<name>_b b s 1
// (registers the bulk node; the level-1 model has no body effect). Each Q card (collector base emitter model) becomes
// R__<name>_be b e 1 in place plus, before .end, R__<name>_bc b c 1 and R__<name>_ce c e 1 (so all nine 3x3 entries exist).
// The solver subtracts every placeholder stamp again.
// The existing linear API (parseLinearNetlist/solveLinearDC) is unchanged.
import {parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {parseLinearNetlist,LINEAR_NETLIST_LIMITS} from './linear-netlist.js';
import {DIODE_DEFAULTS,validateDiodeParams} from './diode-model.js';
import {MOSFET_DEFAULTS,validateMosfetParams} from './mosfet-model.js';
import {BJT_DEFAULTS,validateBjtParams,hasGummelPoon} from './bjt-model.js';
import {validateJunctionCap} from './device-charge.js';
import {SWITCH_DEFAULTS,SWITCH_MODEL_PARAMS,validateSwitchParams} from './switch-model.js';

export const DIODE_PLACEHOLDER_PREFIX='R__';
export const SUPPORTED_DIODE_MODEL_PARAMS=Object.freeze(['IS','N','CJO','VJ','M','TT','BV','IBV']);
export const SUPPORTED_MOSFET_MODEL_PARAMS=Object.freeze(['LEVEL','VTO','KP','LAMBDA','CGS','CGD']);
export const SUPPORTED_MOSFET_INSTANCE_PARAMS=Object.freeze(['W','L']);
export const SUPPORTED_BJT_MODEL_PARAMS=Object.freeze(['LEVEL','IS','BF','BR','VAF','VAR','IKF','IKR','NF','NR','ISE','NE','ISC','NC','RB','RBM','IRB','RC','RE','CJE','VJE','MJE','CJC','VJC','MJC','CJS','VJS','MJS','TF','TR','XTB','EG','XTI','XCJC','FC','XTF','VTF','ITF']);
/** Default junction/charge parameters (SPICE defaults): capacitances and transit times zero, VJ = 1 (diode) / 0.75 (BJT), M = 0.5 (diode) / 0.33 (BJT). */
const DIODE_CAP_DEFAULTS=Object.freeze({cjo:0,vj:1,m:0.5,tt:0,bv:0,ibv:DIODE_DEFAULTS.ibv});
const BJT_CAP_DEFAULTS=Object.freeze({cje:0,vje:0.75,mje:0.33,cjc:0,vjc:0.75,mjc:0.33,cjs:0,vjs:0.75,mjs:0.33,tf:0,tr:0});
export const MOSFET_PLACEHOLDER_PREFIXES=Object.freeze(['R__','G__']);
function fail(code,message,lineNumber){throw Object.assign(new Error(message),{code,...(lineNumber===undefined?{}:{lineNumber})});}

function numberParam(text,label,lineNumber){
  let value;try{value=parseNumber(text);}catch{fail('PARSE_ERROR',`Invalid numeric value for ${label}`,lineNumber);}
  return value;
}
function parseModel(tokens,lineNumber){
  if(tokens.length<3)fail('PARSE_ERROR','Expected .model <name> D(IS=.. N=..) | NMOS(VTO=.. KP=.. LAMBDA=..) | PMOS(...) | NPN(IS=.. BF=.. BR=..) | PNP(...)',lineNumber);
  const name=tokens[1].toLowerCase(),type=tokens[2].toUpperCase();
  if(type==='NMOS'||type==='PMOS')return parseMosModel(name,type,tokens.slice(3),lineNumber);
  if(type==='NPN'||type==='PNP')return parseBjtModel(name,type,tokens.slice(3),lineNumber);
  if(type==='SW')return parseSwitchModel(name,tokens.slice(3),lineNumber);
  if(type!=='D')fail('NETLIST_UNSUPPORTED',`Unsupported .model type "${tokens[2]}" (supported: D, NMOS, PMOS, NPN, PNP, SW)`,lineNumber);
  const par={Is:DIODE_DEFAULTS.Is,n:DIODE_DEFAULTS.n,...DIODE_CAP_DEFAULTS},seen=new Set();
  for(const tok of tokens.slice(3)){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in .model, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SUPPORTED_DIODE_MODEL_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported diode model parameter "${m[1]}" (supported: ${SUPPORTED_DIODE_MODEL_PARAMS.join(', ')})`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate diode model parameter ${key}`,lineNumber);
    seen.add(key);
    par[key==='IS'?'Is':key==='N'?'n':key==='CJO'?'cjo':key.toLowerCase()]=numberParam(m[2],key,lineNumber);
  }
  try{validateDiodeParams({...par,Vt:DIODE_DEFAULTS.Vt,bv:par.bv,ibv:par.ibv});validateJunctionCap({cj0:par.cjo,vj:par.vj,m:par.m});if(!(par.tt>=0))throw new RangeError('Diode parameter TT must be >= 0');}catch(e){fail('PARSE_ERROR',e.message,lineNumber);}
  return {name,type:'D',Is:par.Is,n:par.n,cjo:par.cjo,vj:par.vj,m:par.m,tt:par.tt,bv:par.bv,ibv:par.ibv,lineNumber};
}
function parseMosModel(name,type,tokens,lineNumber){
  const par={type:type==='NMOS'?'n':'p',vto:MOSFET_DEFAULTS.vto,kp:MOSFET_DEFAULTS.kp,lambda:MOSFET_DEFAULTS.lambda,cgs:0,cgd:0},seen=new Set();
  for(const tok of tokens){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in .model, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SUPPORTED_MOSFET_MODEL_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported MOSFET model parameter "${m[1]}" (level 1 supports: ${SUPPORTED_MOSFET_MODEL_PARAMS.join(', ')}; no body effect; constant gate capacitances only)`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate MOSFET model parameter ${key}`,lineNumber);
    seen.add(key);
    const v=numberParam(m[2],key,lineNumber);
    if(key==='LEVEL'){if(v!==1)fail('NETLIST_UNSUPPORTED','Only MOSFET LEVEL=1 is supported',lineNumber);}
    else par[key.toLowerCase()]=v;
  }
  try{validateMosfetParams({...par,w:MOSFET_DEFAULTS.w,l:MOSFET_DEFAULTS.l});for(const k of ['cgs','cgd'])if(!(par[k]>=0))throw new RangeError(`MOSFET parameter ${k.toUpperCase()} must be >= 0`);}catch(e){fail('PARSE_ERROR',e.message,lineNumber);}
  return {name,type,mos:par,lineNumber};
}
function parseBjtModel(name,type,tokens,lineNumber){
  const par={type:type.toLowerCase(),is:BJT_DEFAULTS.is,bf:BJT_DEFAULTS.bf,br:BJT_DEFAULTS.br,vaf:0,var:0,ikf:0,ikr:0,nf:1,nr:1,ise:0,ne:1,isc:0,nc:1,xtb:0,eg:1.11,xti:3,xcjc:1,fc:0.5,xtf:0,vtf:0,itf:0,...BJT_CAP_DEFAULTS},seen=new Set();
  for(const tok of tokens){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in .model, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SUPPORTED_BJT_MODEL_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported BJT model parameter "${m[1]}" (supported: ${SUPPORTED_BJT_MODEL_PARAMS.join(', ')})`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate BJT model parameter ${key}`,lineNumber);
    seen.add(key);par[key.toLowerCase()]=numberParam(m[2],key,lineNumber);
  }
  if(seen.has('LEVEL')&&par.level!==1)fail('NETLIST_UNSUPPORTED','Only BJT LEVEL=1 (Gummel-Poon DC) is implemented',lineNumber);
  if(!seen.has('RBM'))par.rbm=par.rb??0;
  if((par.irb??0)>0)fail('NETLIST_UNSUPPORTED','Finite positive BJT IRB is not implemented (IRB=0 is supported)',lineNumber);
  // Temperature coefficients are metadata while the solver uses its fixed Vt and
  // does not expose .TEMP/TEMP instance overrides. The remaining fields below
  // change charge/current equations and must stay at their documented defaults.
  if(!Number.isFinite(par.xtb)||!(par.eg>0&&Number.isFinite(par.eg))||!(par.xti>0&&Number.isFinite(par.xti)))
    fail('PARSE_ERROR','BJT XTB must be finite; EG and XTI must be finite and > 0',lineNumber);
  for(const [key,defaultValue] of [['XCJC',1],['FC',0.5],['XTF',0],['VTF',0],['ITF',0]])
    if(par[key.toLowerCase()]!==defaultValue)fail('NETLIST_UNSUPPORTED',`BJT ${key} is supported only at its fixed/default value ${defaultValue}`,lineNumber);
  par.bjtModel=seen.has('LEVEL')||hasGummelPoon(par)||par.rbm!==(par.rb??0)?'gummel-poon':'ebers-moll';delete par.level;
  try{validateBjtParams(par);for(const k of ['nf','nr','ne','nc'])if(!(par[k]>0&&Number.isFinite(par[k])))throw new RangeError(`BJT parameter ${k.toUpperCase()} must be finite and > 0`);for(const k of ['ise','isc','tf','tr'])if(!(par[k]>=0&&Number.isFinite(par[k])))throw new RangeError(`BJT parameter ${k.toUpperCase()} must be finite and >= 0`);validateJunctionCap({cj0:par.cje,vj:par.vje,m:par.mje});validateJunctionCap({cj0:par.cjc,vj:par.vjc,m:par.mjc});validateJunctionCap({cj0:par.cjs,vj:par.vjs,m:par.mjs});}catch(e){fail('PARSE_ERROR',e.message,lineNumber);}
  return {name,type,bjt:par,lineNumber};
}
function parseSwitchModel(name,tokens,lineNumber){
  const par={...SWITCH_DEFAULTS},seen=new Set();
  for(const tok of tokens){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in .model, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SWITCH_MODEL_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported switch model parameter "${m[1]}" (supported: ${SWITCH_MODEL_PARAMS.join(', ')})`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate switch model parameter ${key}`,lineNumber);
    seen.add(key);par[key.toLowerCase()]=numberParam(m[2],key,lineNumber);
  }
  try{validateSwitchParams(par);}catch(e){fail('PARSE_ERROR',e.message,lineNumber);}
  return {name,type:'SW',sw:par,lineNumber};
}
function parseSwitchCard(tokens,lineNumber){
  if(tokens.length!==6)fail('NETLIST_UNSUPPORTED','Expected Sname n+ n- nc+ nc- modelName',lineNumber);
  const [name,p,n,cp,cn,model]=tokens;
  return {name,p,n,cp,cn,model:model.toLowerCase(),lineNumber};
}
function parseBjtCard(tokens,lineNumber){
  if(tokens.length!==5&&tokens.length!==6)fail('NETLIST_UNSUPPORTED','Expected Qname collector base emitter [substrate] modelName (no area)',lineNumber);
  const [name,collector,base,emitter,substrateOrModel,modelName]=tokens,hasSubstrate=modelName!==undefined;
  return {name,collector,base,emitter,substrate:hasSubstrate?substrateOrModel:collector,hasSubstrate,model:(hasSubstrate?modelName:substrateOrModel).toLowerCase(),lineNumber};
}

function parseMosCard(tokens,lineNumber){
  if(tokens.length<6)fail('NETLIST_UNSUPPORTED','Expected Mname drain gate source bulk modelName [W=..] [L=..]',lineNumber);
  const [name,drain,gate,source,bulk,model,...rest]=tokens,out={name,drain,gate,source,bulk,model:model.toLowerCase(),lineNumber};
  const seen=new Set();
  for(const tok of rest){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected W=value or L=value, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SUPPORTED_MOSFET_INSTANCE_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported MOSFET instance parameter "${m[1]}" (supported: W, L)`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate MOSFET instance parameter ${key}`,lineNumber);
    seen.add(key);out[key.toLowerCase()]=numberParam(m[2],key,lineNumber);
  }
  return out;
}

/**
 * With `capacitivePattern:true` (used by the nonlinear transient) each MOSFET also gets placeholders R__<name>_gs and R__<name>_gd; the result
 * then must not be given to solveNonlinearDC (which only knows the DC placeholders).
 * Parse a netlist with R C L V I, dependent sources, Dname anode cathode model cards (`.model name D(IS=.. N=..)`) and
 * Mname drain gate source bulk model [W=..] [L=..] cards (`.model name NMOS|PMOS(VTO=.. KP=.. LAMBDA=..)`).
 * @returns {{nodes:string[],components:object[],diodes:{name:string,anode:string,cathode:string,model:string,Is:number,n:number,lineNumber:number}[],
 *   mosfets:{name:string,drain:string,gate:string,source:string,bulk:string,model:string,type:'n'|'p',vto:number,kp:number,lambda:number,w:number,l:number,
 *     lineNumber:number,placeholders:{ds:string,gate:string,bulk:string|null,gs?:string|null,gd?:string|null}}[],
 *   bjts:{name:string,collector:string,base:string,emitter:string,model:string,type:'npn'|'pnp',is:number,bf:number,br:number,lineNumber:number,
 *     placeholders:{be:string,bc:string,ce:string}}[],
 *   models:Map<string,object>,linearText:string,firstLineIsTitle:boolean}}
 */
export function parseNetlist(text,{firstLineIsTitle=true,capacitivePattern=false}={}){
  if(typeof text!=='string'||typeof firstLineIsTitle!=='boolean')throw new TypeError('Expected netlist text and boolean firstLineIsTitle');
  if(text.length>LINEAR_NETLIST_LIMITS.maxCharacters)fail('NETLIST_LIMIT','Netlist character limit exceeded');
  const lines=text.split('\n'),out=lines.slice(),models=new Map(),cards=[];
  const clean=i=>{let l=lines[i],c=endOfLineCommentStart(l);if(c>=0)l=l.slice(0,c);return l.trim();};
  let ended=false;
  for(let i=firstLineIsTitle?1:0;i<lines.length;i++){
    const line=clean(i);
    if(!line||line.startsWith('*')||line.startsWith(';'))continue;
    if(/^\.end$/i.test(line))ended=true;
    const isModel=/^\.model(\s|$)/i.test(line),isDiode=/^d/i.test(line),isMos=/^m/i.test(line),isBjt=/^q/i.test(line),isSw=/^s/i.test(line);
    if(!isModel&&!isDiode&&!isMos&&!isBjt&&!isSw&&/^[rg]__/i.test(line))fail('NETLIST_RESERVED_NAME','Element names beginning with R__ or G__ are reserved for internal diode, MOSFET and BJT placeholders',i+1);
    if(!isModel&&!isDiode&&!isMos&&!isBjt&&!isSw)continue;
    if(ended)fail('NETLIST_UNSUPPORTED','Cards after .end are unsupported',i+1);
    let card=line;const start=i;out[i]='*';
    while(i+1<lines.length&&clean(i+1).startsWith('+')){i++;card+=' '+clean(i).slice(1);out[i]='*';}
    cards.push({isModel,isMos,isBjt,isSw,card,start});
  }
  const diodeCards=[],mosCards=[],bjtCards=[],swCards=[];
  cards.forEach((c,k)=>{
    const lineNumber=c.start+1,tokens=c.card.replace(/[()]/g,' ').replace(/\s*=\s*/g,'=').split(/\s+/).filter(Boolean);
    if(c.isModel){
      const m=parseModel(tokens,lineNumber);
      if(models.has(m.name))fail('PARSE_ERROR',`Duplicate .model "${m.name}"`,lineNumber);
      models.set(m.name,m);
    }else if(c.isSw){
      swCards.push({...parseSwitchCard(tokens,lineNumber),start:c.start});
    }else if(c.isBjt){
      bjtCards.push({...parseBjtCard(tokens,lineNumber),start:c.start});
    }else if(c.isMos){
      mosCards.push({...parseMosCard(tokens,lineNumber),start:c.start});
    }else{
      if(tokens.length!==4)fail('NETLIST_UNSUPPORTED','Expected Dname anode cathode modelName',lineNumber);
      out[c.start]=`${DIODE_PLACEHOLDER_PREFIX}${tokens[0]} ${tokens[1]} ${tokens[2]} 1`;
      diodeCards.push({name:tokens[0],model:tokens[3].toLowerCase(),lineNumber,placeholder:`${DIODE_PLACEHOLDER_PREFIX}${tokens[0]}`});
    }
  });
  const dnames=new Set();
  for(const d of diodeCards){
    if(dnames.has(d.name.toLowerCase()))fail('PARSE_ERROR','Duplicate device name',d.lineNumber);
    dnames.add(d.name.toLowerCase());
    if(!models.has(d.model))fail('PARSE_ERROR',`Unknown diode model "${d.model}"`,d.lineNumber);
    if(models.get(d.model).type!=='D')fail('PARSE_ERROR',`Model "${d.model}" is not a diode model`,d.lineNumber);
  }
  const extra=[];
  const mnames=new Set();
  for(const m of mosCards){
    if(mnames.has(m.name.toLowerCase()))fail('PARSE_ERROR','Duplicate device name',m.lineNumber);
    mnames.add(m.name.toLowerCase());
    const model=models.get(m.model);
    if(!model)fail('PARSE_ERROR',`Unknown MOSFET model "${m.model}"`,m.lineNumber);
    if(!model.mos)fail('PARSE_ERROR',`Model "${m.model}" is not an NMOS/PMOS model`,m.lineNumber);
    const par={...model.mos,w:m.w??MOSFET_DEFAULTS.w,l:m.l??MOSFET_DEFAULTS.l};
    try{validateMosfetParams(par);}catch(e){fail('PARSE_ERROR',e.message,m.lineNumber);}
    m.par=par;m.placeholders={ds:`R__${m.name}`,gate:`G__${m.name}`,bulk:m.bulk.toLowerCase()!==m.source.toLowerCase()?`R__${m.name}_b`:null};
    out[m.start]=`${m.placeholders.ds} ${m.drain} ${m.source} 1`;
    extra.push(`${m.placeholders.gate} ${m.drain} ${m.source} ${m.gate} ${m.source} 1`);
    if(m.placeholders.bulk)extra.push(`${m.placeholders.bulk} ${m.bulk} ${m.source} 1`);
    if(capacitivePattern){   // transient: gate capacitances need the (g,g), (g,s), (g,d) entries in the sparsity pattern
      const same=(x,y)=>x.toLowerCase()===y.toLowerCase();
      m.placeholders.gs=same(m.gate,m.source)?null:`R__${m.name}_gs`;m.placeholders.gd=same(m.gate,m.drain)?null:`R__${m.name}_gd`;
      if(m.placeholders.gs)extra.push(`${m.placeholders.gs} ${m.gate} ${m.source} 1`);
      if(m.placeholders.gd)extra.push(`${m.placeholders.gd} ${m.gate} ${m.drain} 1`);
    }
  }
  const bnames=new Set();
  for(const q of bjtCards){
    if(bnames.has(q.name.toLowerCase()))fail('PARSE_ERROR','Duplicate device name',q.lineNumber);
    bnames.add(q.name.toLowerCase());
    const model=models.get(q.model);
    if(!model)fail('PARSE_ERROR',`Unknown BJT model "${q.model}"`,q.lineNumber);
    if(!model.bjt)fail('PARSE_ERROR',`Model "${q.model}" is not an NPN/PNP model`,q.lineNumber);
    q.par={...model.bjt};
    q.externalCollector=q.collector;q.externalBase=q.base;q.externalEmitter=q.emitter;
    if(q.par.rc>0)q.collector=`__${q.name}_c`;
    if(q.par.rb>0)q.base=`__${q.name}_b`;
    if(q.par.re>0)q.emitter=`__${q.name}_e`;
    if(!q.hasSubstrate)q.substrate=q.collector;
    const dynamicRb=q.par.rb>0&&q.par.rbm!==q.par.rb;
    q.placeholders={be:`R__${q.name}_be`,bc:`R__${q.name}_bc`,ce:`R__${q.name}_ce`,cs:`R__${q.name}_cs`,
      rb:dynamicRb?`R__${q.name}_rb`:null,rbc:dynamicRb?`G__${q.name}_rbc`:null,rbe:dynamicRb?`G__${q.name}_rbe`:null};
    // a placeholder is emitted only between distinct nodes (a diode-connected BJT has base = collector); the others still cover all nine entries
    const same=(x,y)=>x.toLowerCase()===y.toLowerCase(),lines=[];
    if(!same(q.base,q.emitter))lines.push(`${q.placeholders.be} ${q.base} ${q.emitter} 1`);
    if(!same(q.base,q.collector))lines.push(`${q.placeholders.bc} ${q.base} ${q.collector} 1`);
    if(!same(q.collector,q.emitter))lines.push(`${q.placeholders.ce} ${q.collector} ${q.emitter} 1`);
    if(capacitivePattern&&q.par.cjs>0&&!same(q.collector,q.substrate))lines.push(`${q.placeholders.cs} ${q.collector} ${q.substrate} 1`);
    if(q.par.rc>0)lines.push(`Rint__${q.name}_rc ${q.externalCollector} ${q.collector} ${q.par.rc}`);
    if(q.par.re>0)lines.push(`Rint__${q.name}_re ${q.externalEmitter} ${q.emitter} ${q.par.re}`);
    if(q.par.rb>0){
      if(dynamicRb){
        lines.push(`${q.placeholders.rb} ${q.externalBase} ${q.base} 1`);
        lines.push(`${q.placeholders.rbc} ${q.externalBase} ${q.base} ${q.base} ${q.collector} 1`);
        lines.push(`${q.placeholders.rbe} ${q.externalBase} ${q.base} ${q.base} ${q.emitter} 1`);
      }else lines.push(`Rint__${q.name}_rb ${q.externalBase} ${q.base} ${q.par.rb}`);
    }
    if(!lines.length)fail('NETLIST_UNSUPPORTED','BJT with all three terminals on the same node',q.lineNumber);
    out[q.start]=lines[0];extra.push(...lines.slice(1));
  }
  const snames=new Set();
  for(const w of swCards){
    if(snames.has(w.name.toLowerCase()))fail('PARSE_ERROR','Duplicate device name',w.lineNumber);
    snames.add(w.name.toLowerCase());
    const model=models.get(w.model);
    if(!model)fail('PARSE_ERROR',`Unknown switch model "${w.model}"`,w.lineNumber);
    if(!model.sw)fail('PARSE_ERROR',`Model "${w.model}" is not a switch (SW) model`,w.lineNumber);
    if(w.cp.toLowerCase()===w.cn.toLowerCase())fail('NETLIST_UNSUPPORTED','Switch control nodes must differ',w.lineNumber);
    w.par={...model.sw};w.placeholders={ds:`R__${w.name}`,ctl:`G__${w.name}`};
    out[w.start]=`${w.placeholders.ds} ${w.p} ${w.n} 1`;
    extra.push(`${w.placeholders.ctl} ${w.p} ${w.n} ${w.cp} ${w.cn} 1`);
  }
  if(extra.length){
    let at=out.length;
    for(let i=firstLineIsTitle?1:0;i<out.length;i++){const l=out[i].trim();if(/^\.end$/i.test(l.replace(/[;].*$/,'').trim())){at=i;break;}}
    out.splice(at,0,...extra);
  }
  const linearText=out.join('\n'),lin=parseLinearNetlist(linearText,{firstLineIsTitle});
  const byPlaceholder=new Map(diodeCards.map(d=>[d.placeholder.toLowerCase(),d]));
  const mosPlaceholders=new Map(),mosGeometry=new Map();
  for(const m of mosCards){
    for(const p of Object.values(m.placeholders))if(p)mosPlaceholders.set(p.toLowerCase(),m);
  }
  const bjtPlaceholders=new Set([...bjtCards.flatMap(q=>Object.values(q.placeholders)),...swCards.flatMap(w=>Object.values(w.placeholders))].filter(Boolean).map(x=>x.toLowerCase()));
  const components=[],diodes=[];
  for(const c of lin.components){
    const owner=mosPlaceholders.get(c.name.toLowerCase());
    if(owner){mosGeometry.set(c.name.toLowerCase(),c);continue;}
    if(bjtPlaceholders.has(c.name.toLowerCase()))continue;
    const d=byPlaceholder.get(c.name.toLowerCase());
    if(!d){components.push(c);continue;}
    const m=models.get(d.model);
    diodes.push({name:d.name,anode:c.from,cathode:c.to,model:m.name,Is:m.Is,n:m.n,cjo:m.cjo,vj:m.vj,m:m.m,tt:m.tt,bv:m.bv,ibv:m.ibv,lineNumber:d.lineNumber,placeholder:c.name});
  }
  const mosfets=mosCards.map(m=>({name:m.name,drain:m.drain,gate:m.gate,source:m.source,bulk:m.bulk,model:m.model,...m.par,lineNumber:m.lineNumber,placeholders:m.placeholders}));
  const bjts=bjtCards.map(q=>({name:q.name,collector:q.collector,base:q.base,emitter:q.emitter,externalCollector:q.externalCollector,externalBase:q.externalBase,externalEmitter:q.externalEmitter,substrate:q.substrate,model:q.model,...q.par,lineNumber:q.lineNumber,placeholders:q.placeholders}));
  const switches=swCards.map(w=>({name:w.name,p:w.p,n:w.n,cp:w.cp,cn:w.cn,model:w.model,...w.par,lineNumber:w.lineNumber,placeholders:w.placeholders}));
  return {nodes:lin.nodes,components,switches,...(lin.couplings?{couplings:lin.couplings}:{}),diodes,mosfets,bjts,models,linearText,firstLineIsTitle};
}
