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
import {parseBehavioralExpression} from './behavioral-expression.js';

export const DIODE_PLACEHOLDER_PREFIX='R__';
export const SUPPORTED_DIODE_MODEL_PARAMS=Object.freeze(['EEVLSIMPLE','VF','RON','VZ','LEVEL','IS','N','RS','CJO','VJ','M','FC','TT','BV','IBV','NBV','ISR','NR','XTI','EG','IKF','KF','AF','VP','TRS1','VPK','IPK','IAVE','IRMS','DISS','MFG','TYPE']);
export const SUPPORTED_MOSFET_MODEL_PARAMS=Object.freeze(['LEVEL','EEVLLAB','LABVT','LABK','VTO','KP','LAMBDA','RS','RD','IS','N','CGS','CGD','CGSO','CGDO','KF','AF']);
export const SUPPORTED_MOSFET_INSTANCE_PARAMS=Object.freeze(['W','L']);
export const SUPPORTED_BJT_MODEL_PARAMS=Object.freeze(['LEVEL','EEVLLAB','LABTEMP','LABVA','LABICBO','IS','BF','BR','VAF','VAR','IKF','IKR','NF','NR','ISE','NE','ISC','NC','RB','RBM','IRB','RC','RE','CJE','VJE','MJE','CJC','VJC','MJC','CJS','VJS','MJS','TF','TR','XTB','EG','XTI','XCJC','FC','XTF','VTF','ITF']);
/** Default junction/charge parameters (SPICE defaults): capacitances and transit times zero, VJ = 1 (diode) / 0.75 (BJT), M = 0.5 (diode) / 0.33 (BJT). */
const DIODE_CAP_DEFAULTS=Object.freeze({cjo:0,vj:1,m:0.5,fc:0.5,tt:0,bv:0,ibv:DIODE_DEFAULTS.ibv,nbv:DIODE_DEFAULTS.nbv});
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
  if(type==='VSWITCH')return parseVSwitchModel(name,tokens.slice(3),lineNumber);
  if(type==='R'||type==='RES')return parseResModel(name,tokens.slice(3),lineNumber);
  if(type!=='D')fail('NETLIST_UNSUPPORTED',`Unsupported .model type "${tokens[2]}" (supported: D, NMOS, PMOS, NPN, PNP, SW)`,lineNumber);
  const par={level:1,Is:DIODE_DEFAULTS.Is,n:DIODE_DEFAULTS.n,isr:DIODE_DEFAULTS.isr,nr:DIODE_DEFAULTS.nr,xti:3,eg:1.11,ikf:0,rs:0,kf:0,af:1,vp:0,trs1:0,...DIODE_CAP_DEFAULTS},seen=new Set();
  for(const tok of tokens.slice(3)){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in .model, received "${tok}"`,lineNumber);
    const key=m[1].toUpperCase();
    if(!SUPPORTED_DIODE_MODEL_PARAMS.includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported diode model parameter "${m[1]}" (supported: ${SUPPORTED_DIODE_MODEL_PARAMS.join(', ')})`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate diode model parameter ${key}`,lineNumber);
    seen.add(key);
    const field=key==='IS'?'Is':key==='N'?'n':key==='CJO'?'cjo':key.toLowerCase();
    if(key==='MFG'||key==='TYPE'){
      const value=m[2].replace(/^(["'])(.*)\1$/,'$2');
      if(!/^[A-Za-z0-9_.+ -]+$/.test(value))fail('PARSE_ERROR',`Invalid ${key} diode metadata`,lineNumber);
      par[field]=value;
    }else par[field]=numberParam(m[2],key,lineNumber);
  }
  if(par.level!==1)fail('NETLIST_UNSUPPORTED',`Diode LEVEL=${par.level} is unsupported (LEVEL=1 is implemented)`,lineNumber);
  if(seen.has('EEVLSIMPLE')){
    if(par.eevlsimple!==1||!Number.isFinite(par.vf)||par.vf<0||!Number.isFinite(par.ron)||par.ron<=0||seen.size!==(seen.has('VZ')?4:3)||(seen.has('VZ')&&!(par.vz>0)))fail('NETLIST_UNSUPPORTED','EEVLSIMPLE=1 requires VF >= 0 and RON > 0 (optionally VZ > 0), without other diode model parameters',lineNumber);
  }else if(seen.has('VF')||seen.has('RON')||seen.has('VZ'))fail('PARSE_ERROR','VF, RON and VZ require EEVLSIMPLE=1',lineNumber);
  try{validateDiodeParams({...par,Vt:DIODE_DEFAULTS.Vt,bv:par.bv,ibv:par.ibv});validateJunctionCap({cj0:par.cjo,vj:par.vj,m:par.m});if(!(par.fc>0&&par.fc<1&&Number.isFinite(par.fc)))throw new RangeError('Diode parameter FC must be finite and in (0, 1)');if(!(par.tt>=0))throw new RangeError('Diode parameter TT must be >= 0');if(!(Number.isFinite(par.rs)&&par.rs>=0&&(par.rs===0||Number.isFinite(1/par.rs))))throw new RangeError('Diode parameter RS must be finite and >= 0, with finite reciprocal when positive');if(!(Number.isFinite(par.xti)&&par.xti>0&&Number.isFinite(par.eg)&&par.eg>0))throw new RangeError('Diode XTI and EG must be finite and > 0');if(!(Number.isFinite(par.ikf)&&par.ikf>=0&&Number.isFinite(par.kf)&&par.kf>=0&&Number.isFinite(par.af)&&par.af>0&&Number.isFinite(par.vp)&&par.vp>=0))throw new RangeError('Diode IKF, KF, VP and AF must be finite; IKF, KF, VP >= 0 and AF > 0');for(const k of ['vpk','ipk','iave','irms','diss'])if(par[k]!==undefined&&!(Number.isFinite(par[k])&&par[k]>=0))throw new RangeError(`Diode rating ${k.toUpperCase()} must be finite and >= 0`);for(const k of ['mfg','type'])if(par[k]!==undefined&&typeof par[k]!=='string')throw new RangeError(`Diode metadata ${k.toUpperCase()} must be text`);}catch(e){fail('PARSE_ERROR',e.message,lineNumber);}
  const vendorParams=Object.fromEntries(['trs1','vpk','ipk','iave','irms','diss','mfg','type'].filter(k=>par[k]!==undefined&&((k!=='trs1'&&par[k]!==undefined)||(k==='trs1'&&seen.has('TRS1')))).map(k=>[k,par[k]]));
  return {name,type:'D',...(par.eevlsimple===1?{diodeModel:'simple',vf:par.vf,ron:par.ron,...(par.vz>0?{vz:par.vz}:{})}:{}),level:par.level,Is:par.Is,n:par.n,isr:par.isr,nr:par.nr,rs:par.rs,cjo:par.cjo,vj:par.vj,m:par.m,fc:par.fc,tt:par.tt,bv:par.bv,ibv:par.ibv,nbv:par.nbv,xti:par.xti,eg:par.eg,ikf:par.ikf,kf:par.kf,af:par.af,vp:par.vp,...(Object.keys(vendorParams).length?{vendorParams}:{}),lineNumber};
}
function parseMosModel(name,type,tokens,lineNumber){
  const par={type:type==='NMOS'?'n':'p',vto:MOSFET_DEFAULTS.vto,kp:MOSFET_DEFAULTS.kp,lambda:MOSFET_DEFAULTS.lambda,rs:0,rd:0,is:0,n:1,cgs:0,cgd:0,cgso:0,cgdo:0,kf:0,af:1},seen=new Set();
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
  if(seen.has('EEVLLAB')){
    if(par.eevllab!==1||seen.has('LEVEL')||seen.has('VTO')||seen.has('KP')||['LAMBDA','RS','RD','IS','CGS','CGD','CGSO','CGDO'].some(k=>(par[k.toLowerCase()]??0)!==0))fail('NETLIST_UNSUPPORTED','EEVLLAB=1 cannot be combined with level-1 parameters or parasitics',lineNumber);
    if(!(Number.isFinite(par.labvt)&&Number.isFinite(par.labk)&&par.labk>0))fail('PARSE_ERROR','Laboratory FET requires finite LABVT and positive LABK',lineNumber);
    par.fetModel='laboratory';par.labThreshold=par.labvt;par.labK=par.labk;
  }else if(seen.has('LABVT')||seen.has('LABK'))fail('PARSE_ERROR','Laboratory parameters require EEVLLAB=1',lineNumber);
  delete par.eevllab;delete par.labvt;delete par.labk;
  try{validateMosfetParams({...par,w:MOSFET_DEFAULTS.w,l:MOSFET_DEFAULTS.l});for(const k of ['rs','rd','is','cgs','cgd','cgso','cgdo','kf'])if(!(Number.isFinite(par[k])&&par[k]>=0))throw new RangeError(`MOSFET parameter ${k.toUpperCase()} must be finite and >= 0`);if(!(Number.isFinite(par.n)&&par.n>0&&Number.isFinite(par.af)&&par.af>0))throw new RangeError('MOSFET diode N and noise exponent AF must be finite and > 0');}catch(e){fail('PARSE_ERROR',e.message,lineNumber);}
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
  if(seen.has('EEVLLAB')){
    if(par.eevllab!==1||seen.has('LEVEL')||hasGummelPoon(par)||par.rbm!==(par.rb??0)||['CJE','CJC','CJS','TF','TR'].some(k=>(par[k.toLowerCase()]??0)!==0))fail('NETLIST_UNSUPPORTED','EEVLLAB=1 cannot be combined with SPICE level, charge or Gummel-Poon parameters',lineNumber);
    if((par.labtemp??25)<=-273.15||!((par.labva??80)>0)||!((par.labicbo??5e-9)>=0))fail('PARSE_ERROR','Invalid laboratory BJT temperature, Early voltage or leakage',lineNumber);
    par.bjtModel='laboratory';par.labTemperature=par.labtemp??25;par.labVa=par.labva??80;par.labIcbo=par.labicbo??5e-9;
  }else{
    if(['LABTEMP','LABVA','LABICBO'].some(k=>seen.has(k)))fail('PARSE_ERROR','Laboratory parameters require EEVLLAB=1',lineNumber);
    par.bjtModel=seen.has('LEVEL')||hasGummelPoon(par)||par.rbm!==(par.rb??0)?'gummel-poon':'ebers-moll';
  }
  delete par.level;delete par.eevllab;delete par.labtemp;delete par.labva;delete par.labicbo;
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
function parseVSwitchModel(name,tokens,lineNumber){
  const par={ron:1,roff:1e6,von:1,voff:0},seen=new Set();
  for(const tok of tokens){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in VSWITCH .model, received "${tok}"`,lineNumber);
    const key=m[1].toLowerCase();
    if(!['ron','roff','von','voff'].includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported VSWITCH parameter "${m[1]}" (supported: RON, ROFF, VON, VOFF)`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate VSWITCH parameter ${key.toUpperCase()}`,lineNumber);
    seen.add(key);par[key]=numberParam(m[2],key.toUpperCase(),lineNumber);
  }
  if(!Number.isFinite(par.ron)||!Number.isFinite(par.roff)||!(par.ron>0&&par.roff>0)||par.roff/par.ron>1e15||!Number.isFinite(par.von)||!Number.isFinite(par.voff)||Math.abs(par.von-par.voff)<1e-12)
    fail('PARSE_ERROR','VSWITCH requires finite RON/ROFF > 0 (ROFF/RON <= 1e15) and distinct finite VON/VOFF',lineNumber);
  return {name,type:'SW',sw:{vt:(par.von+par.voff)/2,vh:Math.abs(par.von-par.voff)/2,ron:par.ron,roff:par.roff,vSwitch:{von:par.von,voff:par.voff}},lineNumber};
}
function parseResModel(name,tokens,lineNumber){
  const par={r:1,tc1:0,tc2:0,tnom:27,tce:0,tAbs:null},seen=new Set();
  for(const tok of tokens){
    const m=/^([^=]+)=(.+)$/.exec(tok);
    if(!m)fail('PARSE_ERROR',`Expected PARAM=value in resistor .model, received "${tok}"`,lineNumber);
    const key=m[1].toLowerCase();
    if(!['r','rmult','tc1','tc2','tnom','tce','t_abs'].includes(key))fail('NETLIST_UNSUPPORTED',`Unsupported resistor model parameter "${m[1]}" (supported: R, RMULT, TC1, TC2, TNOM, TCE, T_ABS)`,lineNumber);
    if(seen.has(key))fail('PARSE_ERROR',`Duplicate resistor model parameter ${key.toUpperCase()}`,lineNumber);
    seen.add(key);const value=numberParam(m[2],key.toUpperCase(),lineNumber);
    if(key==='rmult')par.r=value;else if(key==='t_abs')par.tAbs=value;else par[key]=value;
  }
  if(!(Number.isFinite(par.r)&&par.r>0&&Number.isFinite(par.tc1)&&Number.isFinite(par.tc2)&&Number.isFinite(par.tnom)))fail('PARSE_ERROR','Resistor model multiplier and temperature parameters must be finite; R must be > 0',lineNumber);
  if(seen.has('r')&&seen.has('rmult'))fail('PARSE_ERROR','Specify only one of resistor model R or RMULT',lineNumber);
  if(par.tce!==0)fail('NETLIST_UNSUPPORTED','Resistor TCE temperature coefficient is supported only at TCE=0',lineNumber);
  return {name,type:'RES',resistor:par,lineNumber};
}
function parseSwitchCard(tokens,lineNumber){
  if(tokens.length!==6)fail('NETLIST_UNSUPPORTED','Expected Sname n+ n- nc+ nc- modelName',lineNumber);
  const [name,p,n,cp,cn,model]=tokens;
  return {name,p,n,cp,cn,model:model.toLowerCase(),lineNumber};
}
function parseBjtCard(tokens,lineNumber){
  if(tokens.length<5||tokens.length>7)fail('NETLIST_UNSUPPORTED','Expected Qname collector base emitter [substrate] modelName [area]',lineNumber);
  const [name,collector,base,emitter,...rest]=tokens;let substrate=collector,model,area=1,hasSubstrate=false;
  if(rest.length===1)model=rest[0];
  else if(rest.length===2){
    let numeric=false;try{parseNumber(rest[1]);numeric=true;}catch{}
    if(numeric){model=rest[0];area=numberParam(rest[1],'AREA',lineNumber);}
    else{substrate=rest[0];model=rest[1];hasSubstrate=true;}
  }else{substrate=rest[0];model=rest[1];area=numberParam(rest[2],'AREA',lineNumber);hasSubstrate=true;}
  if(!(area>0&&Number.isFinite(area)))fail('PARSE_ERROR','BJT instance area must be finite and > 0',lineNumber);
  return {name,collector,base,emitter,substrate,hasSubstrate,model:model.toLowerCase(),area,lineNumber};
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
    if(/^\.simulator\s+default$/i.test(line)){out[i]='*';continue;}
    if(/^\.end$/i.test(line))ended=true;
    const isModel=/^\.model(\s|$)/i.test(line),isDiode=/^d/i.test(line),isMos=/^m/i.test(line),isBjt=/^q/i.test(line),isSw=/^s/i.test(line),isBehavioral=/^[eg]\S*\s+\S+\s+\S+\s+value\s*=/i.test(line);
    if(!isModel&&!isDiode&&!isMos&&!isBjt&&!isSw&&/^[rg]__/i.test(line))fail('NETLIST_RESERVED_NAME','Element names beginning with R__ or G__ are reserved for internal diode, MOSFET and BJT placeholders',i+1);
    if(!isModel&&!isDiode&&!isMos&&!isBjt&&!isSw&&!isBehavioral)continue;
    if(ended)fail('NETLIST_UNSUPPORTED','Cards after .end are unsupported',i+1);
    let card=line;const start=i;out[i]='*';
    while(i+1<lines.length&&clean(i+1).startsWith('+')){i++;card+=' '+clean(i).slice(1);out[i]='*';}
    cards.push({isModel,isMos,isBjt,isSw,isBehavioral,card,start});
  }
  const diodeCards=[],mosCards=[],bjtCards=[],swCards=[],behavioralSources=[];
  const reservedNames=new Set(text.toLowerCase().match(/[a-z_][a-z0-9_.$:!]*/g)||[]);
  const uniqueName=base=>{let name,index=0;do{const suffix=index?'_'+index:'';name=`${base.slice(0,LINEAR_NETLIST_LIMITS.maxIdentifierLength-suffix.length)}${suffix}`;index++;}while(reservedNames.has(name.toLowerCase()));reservedNames.add(name.toLowerCase());return name;};
  cards.forEach((c,k)=>{
    const lineNumber=c.start+1,tokens=c.card.replace(/[()]/g,' ').replace(/\s*=\s*/g,'=').split(/\s+/).filter(Boolean);
    if(c.isBehavioral){
      const match=/^([eg]\S*)\s+(\S+)\s+(\S+)\s+value\s*=\s*\{([^{}]*)\}\s*$/i.exec(c.card);
      if(!match){
        const extra=/^[eg]\S*\s+\S+\s+\S+\s+value\s*=\s*\{[^{}]*\}\s*(\S.*)$/i.exec(c.card);
        if(extra)fail('PARSE_ERROR',`Unexpected "${extra[1]}" after VALUE={...}: a behavioral E/G source takes no AC, DC or transient specification of its own (put AC on an independent V or I source)`,lineNumber);
        fail('PARSE_ERROR','Expected E/G n+ n- VALUE={expression}',lineNumber);
      }
      let compiled;try{compiled=parseBehavioralExpression(match[4]);}catch(e){fail('PARSE_ERROR',`Invalid behavioral expression: ${e.message}`,lineNumber);}
      const [,name,p,n,expression]=match,type=name[0].toUpperCase();
      behavioralSources.push({name,type,p:p.toLowerCase(),n:n.toLowerCase(),expression,nodes:[...compiled.nodes],lineNumber});
      // Keep the original device name and E branch so control references and
      // MNA branch currents retain their identity. Nonlinear stamps replace
      // the zero-gain source in the solver, not here.
      out[c.start]=`${name} ${p} ${n} 0 0 0`;
    }else if(c.isModel){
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
      if(tokens.length!==4&&tokens.length!==5)fail('NETLIST_UNSUPPORTED','Expected Dname anode cathode modelName [area]',lineNumber);
      out[c.start]=`${DIODE_PLACEHOLDER_PREFIX}${tokens[0]} ${tokens[1]} ${tokens[2]} 1`;
      const area=tokens.length===5?numberParam(tokens[4],'AREA',lineNumber):1;
      if(!(area>0&&Number.isFinite(area)))fail('PARSE_ERROR','Diode instance area must be finite and > 0',lineNumber);
      diodeCards.push({name:tokens[0],anode:tokens[1],cathode:tokens[2],model:tokens[3].toLowerCase(),area,lineNumber,start:c.start,placeholder:`${DIODE_PLACEHOLDER_PREFIX}${tokens[0]}`});
    }
  });
  for(let i=firstLineIsTitle?1:0;i<lines.length;i++){
    const line=clean(i);if(!/^r/i.test(line)||/^r__/i.test(line))continue;
    const tokens=line.replace(/[()]/g,' ').replace(/\s*=\s*/g,'=').split(/\s+/).filter(Boolean);if(tokens.length<4)continue;
    const model=models.get(tokens[3].toLowerCase()),usesModel=model?.type==='RES';let base,attributeStart,rmult=1,tc1=0,tc2=0,tnom=27,temp=27;
    if(usesModel){
      rmult=model.resistor.r;tc1=model.resistor.tc1;tc2=model.resistor.tc2;tnom=model.resistor.tnom;
      base=tokens[4]===undefined?1000:numberParam(tokens[4],'R',i+1);attributeStart=tokens[4]===undefined?4:5;
    }else{
      try{base=parseNumber(tokens[3]);}catch{continue;}
      if(tokens.length===4)continue;attributeStart=4;
    }
    const seen=new Set();
    for(const token of tokens.slice(attributeStart)){
      const m=/^(TC1|TC2|TNOM|TEMP)=(.+)$/i.exec(token);
      if(!m)fail('NETLIST_UNSUPPORTED',`Unsupported resistor instance parameter "${token}"`,i+1);
      const key=m[1].toUpperCase();if(seen.has(key))fail('PARSE_ERROR',`Duplicate resistor instance parameter ${key}`,i+1);seen.add(key);
      const value=numberParam(m[2],key,i+1);if(key==='TC1')tc1=value;else if(key==='TC2')tc2=value;else if(key==='TNOM')tnom=value;else temp=value;
    }
    const dt=temp-tnom,resistance=base*rmult*(1+tc1*dt+tc2*dt*dt);
    if(!(resistance>0&&Number.isFinite(resistance)))fail('PARSE_ERROR','Resistor model evaluates to a non-finite or non-positive resistance',i+1);
    out[i]=`${tokens[0]} ${tokens[1]} ${tokens[2]} ${resistance}`;
  }
  const extra=[],behavioralNodePlaceholders=new Set(),behavioralNodes=new Set();
  for(const source of behavioralSources)for(const node of source.nodes)behavioralNodes.add(node);
  for(const node of behavioralNodes){
    const name=uniqueName('Gbehavioral__eevl_node');behavioralNodePlaceholders.add(name.toLowerCase());
    // A zero-gain G card registers an expression-only control node without
    // introducing conductance; numerical stamps are supplied by the solver.
    extra.push(`${name} ${node} 0 0 0 0`);
  }
  const mnames=new Set();
  for(const m of mosCards){
    if(mnames.has(m.name.toLowerCase()))fail('PARSE_ERROR','Duplicate device name',m.lineNumber);
    mnames.add(m.name.toLowerCase());
    const model=models.get(m.model);
    if(!model)fail('PARSE_ERROR',`Unknown MOSFET model "${m.model}"`,m.lineNumber);
    if(!model.mos)fail('PARSE_ERROR',`Model "${m.model}" is not an NMOS/PMOS model`,m.lineNumber);
    const width=m.w??MOSFET_DEFAULTS.w,par={...model.mos,w:width,l:m.l??MOSFET_DEFAULTS.l,cgs:model.mos.cgs+model.mos.cgso*width,cgd:model.mos.cgd+model.mos.cgdo*width};
    try{validateMosfetParams(par);}catch(e){fail('PARSE_ERROR',e.message,m.lineNumber);}
    m.par=par;m.externalDrain=m.drain;m.externalSource=m.source;
    if(par.rd>0)m.drain=uniqueName(`__eevl_${m.name}_drain`);
    if(par.rs>0)m.source=uniqueName(`__eevl_${m.name}_source`);
    if(par.rd>0)m.seriesResistorDrain=uniqueName(`Rint__eevl_${m.name}_rd`);
    if(par.rs>0)m.seriesResistorSource=uniqueName(`Rint__eevl_${m.name}_rs`);
    m.placeholders={ds:`R__${m.name}`,gate:`G__${m.name}`,bulk:m.bulk.toLowerCase()!==m.source.toLowerCase()?`R__${m.name}_b`:null};
    const lines=[];
    if(par.rd>0)lines.push(`${m.seriesResistorDrain} ${m.externalDrain} ${m.drain} ${par.rd}`);
    if(par.rs>0)lines.push(`${m.seriesResistorSource} ${m.externalSource} ${m.source} ${par.rs}`);
    lines.push(`${m.placeholders.ds} ${m.drain} ${m.source} 1`);
    out[m.start]=lines[0];extra.push(...lines.slice(1));
    extra.push(`${m.placeholders.gate} ${m.drain} ${m.source} ${m.gate} ${m.source} 1`);
    if(m.placeholders.bulk)extra.push(`${m.placeholders.bulk} ${m.bulk} ${m.source} 1`);
    if(capacitivePattern){   // transient: gate capacitances need the (g,g), (g,s), (g,d) entries in the sparsity pattern
      const same=(x,y)=>x.toLowerCase()===y.toLowerCase();
      m.placeholders.gs=same(m.gate,m.source)?null:`R__${m.name}_gs`;m.placeholders.gd=same(m.gate,m.drain)?null:`R__${m.name}_gd`;
      if(m.placeholders.gs)extra.push(`${m.placeholders.gs} ${m.gate} ${m.source} 1`);
      if(m.placeholders.gd)extra.push(`${m.placeholders.gd} ${m.gate} ${m.drain} 1`);
    }
    if(par.is>0){
      const modelName=uniqueName(`__eevl_${m.name}_body_model`).toLowerCase();
      models.set(modelName,{name:modelName,type:'D',Is:par.is,n:par.n,isr:0,nr:2,rs:0,cjo:0,vj:1,m:0.5,fc:0.5,tt:0,bv:0,ibv:DIODE_DEFAULTS.ibv,nbv:DIODE_DEFAULTS.nbv,xti:3,eg:1.11,ikf:0,lineNumber:m.lineNumber});
      const same=(a,b)=>a.toLowerCase()===b.toLowerCase(),junctions=par.type==='n'?[[m.bulk,m.drain],[m.bulk,m.source]]:[[m.drain,m.bulk],[m.source,m.bulk]];
      for(const [anode,cathode] of junctions){
        if(same(anode,cathode))continue;
        const name=uniqueName(`D__eevl_${m.name}_body`),placeholder=uniqueName(`${DIODE_PLACEHOLDER_PREFIX}${name}`);
        diodeCards.push({name,anode,cathode,model:modelName,area:1,lineNumber:m.lineNumber,placeholder,generatedMosBody:true});
        extra.push(`${placeholder} ${anode} ${cathode} 1`);
      }
    }
  }
  const dnames=new Set();
  for(const d of diodeCards){
    if(dnames.has(d.name.toLowerCase()))fail('PARSE_ERROR','Duplicate device name',d.lineNumber);
    dnames.add(d.name.toLowerCase());
    if(!models.has(d.model))fail('PARSE_ERROR',`Unknown diode model "${d.model}"`,d.lineNumber);
    if(models.get(d.model).type!=='D')fail('PARSE_ERROR',`Model "${d.model}" is not a diode model`,d.lineNumber);
    const model=models.get(d.model);
    d.par={...model,Is:model.Is*d.area,isr:model.isr*d.area,ikf:model.ikf*d.area,ibv:model.ibv*d.area,rs:model.rs/d.area,cjo:model.cjo*d.area};
    if(![d.par.Is,d.par.isr,d.par.ikf,d.par.ibv,d.par.rs,d.par.cjo].every(Number.isFinite))fail('PARSE_ERROR','Diode area scaling produced a non-finite parameter',d.lineNumber);
    if(model.rs>0){
      d.externalAnode=d.anode;d.anode=uniqueName(`__eevl_${d.name}_junction`);
      const resistor=uniqueName(`Rint__eevl_${d.name}_rs`);d.seriesResistor=resistor;
      if(!d.generatedMosBody)out[d.start]=`${resistor} ${d.externalAnode} ${d.anode} ${d.par.rs}`;
      extra.push(`${d.placeholder} ${d.anode} ${d.cathode} 1`);
    }
  }
  const bnames=new Set();
  for(const q of bjtCards){
    if(bnames.has(q.name.toLowerCase()))fail('PARSE_ERROR','Duplicate device name',q.lineNumber);
    bnames.add(q.name.toLowerCase());
    const model=models.get(q.model);
    if(!model)fail('PARSE_ERROR',`Unknown BJT model "${q.model}"`,q.lineNumber);
    if(!model.bjt)fail('PARSE_ERROR',`Model "${q.model}" is not an NPN/PNP model`,q.lineNumber);
    if(q.hasSubstrate&&model.bjt.bjtModel!=='gummel-poon')fail('NETLIST_UNSUPPORTED','BJT substrate terminal is supported only by Gummel-Poon models',q.lineNumber);
    q.par={...model.bjt};
    if(q.par.bjtModel==='laboratory')q.par.labIcbo*=q.area;
    for(const key of ['is','ise','isc','ikf','ikr','irb','cje','cjc','cjs','itf'])q.par[key]=(q.par[key]??0)*q.area;
    for(const key of ['rb','rbm','rc','re'])q.par[key]=(q.par[key]??0)/q.area;
    try{validateBjtParams(q.par);}catch(e){fail('PARSE_ERROR',`BJT area scaling produced invalid parameters: ${e.message}`,q.lineNumber);}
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
    if(behavioralNodePlaceholders.has(c.name.toLowerCase()))continue;
    const owner=mosPlaceholders.get(c.name.toLowerCase());
    if(owner){mosGeometry.set(c.name.toLowerCase(),c);continue;}
    if(bjtPlaceholders.has(c.name.toLowerCase()))continue;
    const d=byPlaceholder.get(c.name.toLowerCase());
    if(!d){components.push(c);continue;}
    const m=d.par??models.get(d.model);
    diodes.push({name:d.name,anode:c.from,externalAnode:d.externalAnode??c.from,cathode:c.to,model:m.name,area:d.area,...(m.diodeModel?{diodeModel:m.diodeModel,vf:m.vf,ron:m.ron/d.area,...(m.vz>0?{vz:m.vz}:{})}:{}),Is:m.Is,n:m.n,isr:m.isr,nr:m.nr,rs:m.rs,cjo:m.cjo,vj:m.vj,m:m.m,fc:m.fc,tt:m.tt,bv:m.bv,ibv:m.ibv,nbv:m.nbv??DIODE_DEFAULTS.nbv,xti:m.xti,eg:m.eg,ikf:m.ikf,vp:m.vp??0,...(m.vendorParams?{vendorParams:m.vendorParams}:{}),lineNumber:d.lineNumber,placeholder:c.name});
  }
  const mosfets=mosCards.map(m=>({name:m.name,drain:m.drain,gate:m.gate,source:m.source,bulk:m.bulk,externalDrain:m.externalDrain,externalSource:m.externalSource,model:m.model,...m.par,lineNumber:m.lineNumber,placeholders:m.placeholders}));
  const bjts=bjtCards.map(q=>({name:q.name,collector:q.collector,base:q.base,emitter:q.emitter,externalCollector:q.externalCollector,externalBase:q.externalBase,externalEmitter:q.externalEmitter,substrate:q.substrate,model:q.model,area:q.area,...q.par,lineNumber:q.lineNumber,placeholders:q.placeholders}));
  const switches=swCards.map(w=>({name:w.name,p:w.p,n:w.n,cp:w.cp,cn:w.cn,model:w.model,...w.par,lineNumber:w.lineNumber,placeholders:w.placeholders}));
  return {nodes:lin.nodes,components,switches,behavioralSources,...(lin.couplings?{couplings:lin.couplings}:{}),diodes,mosfets,bjts,models,linearText,firstLineIsTitle};
}
