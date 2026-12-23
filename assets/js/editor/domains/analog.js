// Pacote de dominio analogico para o editor visual generico (docs/VISUAL-EDITOR.md, secao 3).
// EXPERIMENTAL: sem consumidor no aplicativo e sem dependencia do nucleo do editor. Segue o contrato
// DomainPackage (symbols, parameterSchema, connectionRules, serialize) para encaixe futuro.
// Sem DOM, sem eval/Function. Numeros SPICE: o analisador e o do solver vendorizado (parseNumber).
import {nodesWithoutDcPath} from '../../circuits/dc-path.js?v=1.1.183';
import {parseNumber} from '../../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {TRANSFORMER_PRIMARIES,transformerPortIds,transformerLayout} from '../transformer-symbol.js?v=1.1.183';
import {formatScientificNumber} from '../../engineering-notation.js?v=1.1.183';
import {DIODE_DEFAULTS} from '../../circuits/diode-model.js';
import {BJT_MODELS, BJT_GP_PARAMETERS} from '../../circuits/bjt-model.js';
import {evalWaveform} from '../../circuits/linear-transient.js';
import {layoutLines, analysisLines, parseNetlistText} from './analog-sync.js?v=1.1.183';
import {canvasDrawingDescriptor, canvasNoteDescriptor} from '../drawing.js?v=1.1.183';
import {blockDescriptorSpecs, blockCard, blockExtraLines} from './analog-blocks.js?v=1.1.183';
import {sequentialDescriptorSpecs, sequentialLines} from './analog-sequential.js?v=1.1.183';
import {powerControllerDescriptorSpec, powerControllerLines, isPowerControllerType} from './analog-power-controller.js?v=1.1.183';
import {subcktBlockDescriptorSpec, subcktBlockLines, isSubcktBlockType} from './analog-subckt-block.js?v=1.1.183';
import {genericIcSubckt} from '../../circuits/generic-ic-models.js';
import {CONTROLLED_STYLES, CONTROLLED_PARAM_STYLES, controlledSourcePorts, isControlSignal, parseControlSignal, validateControlledParams, controlledStyle} from '../controlled-source-symbols.js?v=1.1.183';
import {currentMeterOf} from '../../circuits/meter-signals.js';
import {VOLTMETER_STYLES, VOLTMETER_PARAM_STYLES, SIGN_HEIGHT, SIGN_GAP, isSignalName, voltmeterSymbol, voltmeterTraits, validateVoltmeterParams, AMMETER_STYLES, AMMETER_PARAM_STYLES, ammeterSymbol, ammeterTraits, validateAmmeterParams} from '../meter-symbols.js?v=1.1.183';

export const ANALOG_DOMAIN_ID='analog';
/**
 * "Model from the project folder": a diode, BJT or MOSFET whose model is a `.model` of a file of the folder (the card names it and `.include`s the file).
 * `key`/`level`: the parameter and value that select it; `kind`: the `.model` type it accepts; `params`: the values that come from the file (shown disabled).
 * Keyed by descriptor id. The level lives in the editor only: the netlist has the card, the include and `* @params <id> <key>=<level> libraryFile=… libraryModel=…`.
 */
const BJT_FILE_PARAMS=Object.freeze(['is','bf','br','vaf','var','ikf','ikr','cje','vje','mje','cjc','vjc','mjc','cjs','vjs','mjs','tf','tr']);
export const FOLDER_MODEL=Object.freeze({
  diode:{key:'modelLevel',level:'folder-diode',kind:'D',params:['is','n','cjo','vj','m','tt','bv','ibv'],letter:'D'},
  n_channel_e_mosfet_transistor:{key:'modelLevel',level:'folder-mos',kind:'NMOS',params:['vto','kp','lambda','cgs','cgd'],letter:'M'},
  p_channel_e_mosfet_transistor:{key:'modelLevel',level:'folder-mos',kind:'PMOS',params:['vto','kp','lambda','cgs','cgd'],letter:'M'},
  npn_bipolar_transistor:{key:'bjtModel',level:'folder-bjt',kind:'NPN',params:BJT_FILE_PARAMS,letter:'Q'},
  pnp_bipolar_transistor:{key:'bjtModel',level:'folder-bjt',kind:'PNP',params:BJT_FILE_PARAMS,letter:'Q'},
});
/** True when the component's parameters select its folder model. */
export const usesFolderModel=(type,params)=>{const f=FOLDER_MODEL[type];return !!f&&params?.[f.key]===f.level;};
/** Grade de simbolos do spice-ts (px). Todos os pinos dos simbolos caem em multiplos de SNAP_GRID. */
export const SYMBOL_GRID=20;
/** Grade de encaixe do editor: pinos de todos os tipos analogicos ficam em multiplos dela, em qualquer rotacao/espelho. */
export const SNAP_GRID=10;
/** Escala (px por unidade tscircuit) usada para converter pinos de simbolos tscircuit (R: 0,94 unidade ~ 40 px). */
export const TSCIRCUIT_UNIT_PX=40;
export const TSCIRCUIT_DIR='assets/vendor/tscircuit/schematic-symbols/';

/* ---------------- numeros SPICE (parseNumber compartilhado; so a formatacao e nova) ---------------- */
/** Analisa "4.7k", "1meg", "10u", "1e-9" etc. com o analisador do solver. Lanca Error se invalido. */
export function parseSpiceNumber(text){
  if(typeof text==='number'){if(!Number.isFinite(text))throw new RangeError('Nonfinite number');return text;}
  if(typeof text!=='string')throw new TypeError('Expected string or number');
  if(text.includes('μ'))throw new Error('Greek mu is unsupported; use u');
  const v=parseNumber(text);
  if(!Number.isFinite(v))throw new RangeError('Nonfinite number');
  return v;
}
/** UI engineering notation: M is mega, m is milli, and u/μ/µ are micro.
 * SPICE files continue to use parseSpiceNumber, where M means milli. */
export function parseEngineeringNumber(text){
  if(typeof text!=='string')return parseSpiceNumber(text);
  const normalized=text.trim().replace(/[μµ]/g,'u')
    .replace(/^([+-]?\d+)M(?=\d)/,'$1meg')
    .replace(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))M(?![eE][gG])(?=$|[^\d])/,'$1meg');
  return parseSpiceNumber(normalized);
}
const SCALES=[[1e12,'t'],[1e9,'g'],[1e6,'meg'],[1e3,'k'],[1,''],[1e-3,'m'],[1e-6,'u'],[1e-9,'n'],[1e-12,'p'],[1e-15,'f']];
/** Erro relativo maximo aceito entre v e parseSpiceNumber(formatSpiceNumber(v)): o analisador do solver usa pow10 e nao e exato (ex.: 0.3 -> 0.30000000000000004). */
export const SPICE_FORMAT_RELTOL=1e-14;
export const TRANSFORMER_MODES=Object.freeze(['coupled','leakage']);
// pin layout and drawing of the transformer are shared with FastSim (editor/transformer-symbol.js)
export {TRANSFORMER_PRIMARIES,transformerPortIds,transformerLayout};
export const TRANSFORMER_TYPES=Object.freeze({2:'transformer',3:'transformer3',4:'transformer4',5:'transformer5',6:'transformer6'});
export const transformerWindings=typeId=>({transformer:2,transformer3:3,transformer4:4,transformer5:5,transformer6:6})[typeId]??0;
/**
 * Coupled-inductor network of a transformer: {coils:[{l,r}], k(i,j)} for windings i<j (1-based). `coupled`: the winding inductances and one
 * coefficient k for every pair. `leakage`: winding j has series resistance r_j and leakage ll_j; the magnetizing inductance lm is referred
 * to winding 1 and the turns only give the ratio: L_j = ll_j + lm (n_j/n_1)^2, M_ij = lm n_i n_j / n_1^2.
 */
export function transformerNetwork(v,N){
  if(v.mode!=='leakage')return {coils:Array.from({length:N},(_,j)=>({l:v['l'+(j+1)],r:0})),k:()=>v.k};
  const n=j=>v['n'+j],coils=Array.from({length:N},(_,j)=>({l:v['ll'+(j+1)]+v.lm*(n(j+1)/n(1))**2,r:v['r'+(j+1)]}));
  return {coils,k:(i,j)=>Math.min(1,(v.lm*n(i)*n(j)/(n(1)*n(1)))/Math.sqrt(coils[i-1].l*coils[j-1].l))};
}
/**
 * Equivalence of the two transformer forms (one coefficient k for every pair of windings, turns only as ratios n_j/n_1):
 * coupled -> leakage: lm = k L1, ll_j = (1-k) L_j, n_j = n_1 sqrt(L_j/L_1) (n_1 = 1); r_j are kept.
 * leakage -> coupled: L_j = ll_j + lm (n_j/n_1)^2 and k = the coefficient of the pair (the mean of the pairs when there are more than two windings).
 * Results are clamped to the parameter limits so a conversion never produces a value the schema refuses.
 */
const clampTo=(v,lo,hi)=>+Math.min(hi,Math.max(lo,v)).toPrecision(12);   // 12 significant digits: no 0.9000000000000001 in the fields
export function transformerToLeakage(v,N){
  const out={lm:clampTo(v.k*v.l1,1e-12,1e3)};
  for(let j=1;j<=N;j++){out['ll'+j]=clampTo((1-v.k)*v['l'+j],0,1e3);out['n'+j]=clampTo(Math.sqrt(v['l'+j]/v.l1),1e-6,1e6);}
  return out;
}
/** Mutual inductance of windings 1 and 2 from the coupling coefficient: M = k sqrt(L1 L2). */
const mutualOf=(k,l1,l2)=>clampTo(k*Math.sqrt(l1*l2),1e-15,1e3);
export function transformerToCoupled(v,N){
  const net=transformerNetwork({...v,mode:'leakage'},N),out={};
  for(let j=1;j<=N;j++)out['l'+j]=clampTo(net.coils[j-1].l,1e-12,1e3);
  let sum=0,count=0;
  for(let i=1;i<=N;i++)for(let j=i+1;j<=N;j++){sum+=net.k(i,j);count++;}
  out.k=clampTo(sum/count,1e-3,1);
  out.mut=mutualOf(out.k,out.l1,out.l2);   // coupled form shows the mutual inductance of windings 1 and 2: M = k sqrt(L1 L2)
  return out;
}
/**
 * Linked fields of a transformer. `values` already hold the changed field. Returns {set:{...}} with the fields to update in the same step,
 * {error:message} when the change is impossible, or {}. In the coupled form k and the mutual inductance m = k sqrt(L1 L2) follow each other (and follow L1, L2);
 * switching form fills the other form's fields from the one that was filled.
 */
export function transformerDerive(values,changed,N){
  const v=values;
  if(changed==='mode')return {set:v.mode==='leakage'?transformerToLeakage(v,N):transformerToCoupled(v,N)};
  if(v.mode==='leakage')return {};
  if(changed==='k'||changed==='l1'||changed==='l2')return {set:{mut:mutualOf(v.k,v.l1,v.l2)}};
  if(changed==='mut'){
    const root=Math.sqrt(v.l1*v.l2);
    if(v.mut>root)return {error:'M não pode ser maior que √(L1·L2) (o acoplamento k seria maior que 1).'};
    const k=+(v.mut/root).toPrecision(12);
    if(k<1e-3)return {error:'M muito pequena: o acoplamento k ficaria abaixo de 0,001.'};
    return {set:{k}};
  }
  return {};
}
/** Formata com sufixo SPICE ('meg' para 1e6; 'm' = mili), no menor numero de digitos que o analisador devolve a menos de SPICE_FORMAT_RELTOL. */
const close=(a,b)=>Math.abs(a-b)<=SPICE_FORMAT_RELTOL*Math.abs(b);
export function formatSpiceNumber(v){
  if(typeof v!=='number'||!Number.isFinite(v))throw new RangeError('Finite number required');
  if(v===0)return '0';
  const a=Math.abs(v),scale=SCALES.find(([s])=>a>=s);
  if(scale&&a<1e15){
    for(let p=1;p<=17;p++){
      const m=Number((v/scale[0]).toPrecision(p));
      if(Math.abs(m)>=1000)break;
      const text=String(m)+scale[1];
      if(close(parseNumber(text),v))return text;
    }
  }
  const text=String(v);
  if(!close(parseNumber(text),v))throw new RangeError('Cannot represent number');
  return text;
}
/** UI default: magnitudes below 1 in short scientific notation (1e-5, not 0.00001); 1 and above keep the engineering suffix (4.7k, 1M). SPICE serialization keeps its own suffixes (formatSpiceNumber). */
export function formatEngineeringNumber(v){return Math.abs(v)<1?formatScientificNumber(v):formatSpiceNumber(v).replace(/meg$/,'M').replace(/u$/,'μ');}

/* ---------------- geometria: rotacao/espelho em grade ---------------- */
const COS={0:1,90:0,180:-1,270:0},SIN={0:0,90:1,180:0,270:-1};
const clean=n=>n===0?0:n; // evita -0
/**
 * Posicao absoluta de um ponto local do simbolo. Convencao de eixos: SVG (y para baixo); rot em graus
 * no sentido horario na tela (como SVG rotate(a)); mirror espelha em x ANTES de girar. O pivo e o
 * primeiro pino do tipo (descriptor.pivot), entao pos e a posicao dele e a grade nunca se perde.
 */
export function placePoint(local,pivot,inst){
  const {pos,rot=0,mirror=false}=inst;
  if(!(rot in COS))throw new RangeError('rot must be 0, 90, 180 or 270');
  if(![pos?.x,pos?.y,local.x,local.y].every(Number.isFinite))throw new TypeError('Finite coordinates required');
  const x=(mirror?-1:1)*(local.x-pivot.x),y=local.y-pivot.y,c=COS[rot],s=SIN[rot];
  return {x:clean(pos.x+c*x-s*y),y:clean(pos.y+s*x+c*y)};
}
/** Matriz SVG [a b c d e f] do espaco local do simbolo (coordenadas do renderizador) para o mundo. */
export function placementMatrix(descriptor,inst){
  const o=placePoint({x:0,y:0},descriptor.pivot,inst),px=placePoint({x:1,y:0},descriptor.pivot,inst),py=placePoint({x:0,y:1},descriptor.pivot,inst);
  return [px.x-o.x,px.y-o.y,py.x-o.x,py.y-o.y,o.x,o.y].map(clean);
}
/** Posicoes absolutas das portas de uma instancia: {portId:{x,y}}. */
export function placedPorts(descriptor,inst){
  return Object.fromEntries(descriptor.ports.map(p=>[p.id,placePoint(p.offset,descriptor.pivot,inst)]));
}
/** Pino tscircuit (eixo y PARA CIMA, verificado: docs/SCHEMATIC.md) -> deslocamento EEVL (y para baixo) na grade de encaixe. */
export function fromTscircuitPin([x,y],unit=TSCIRCUIT_UNIT_PX,grid=SNAP_GRID){
  const r=v=>clean(Math.round(v*unit/grid)*grid);
  return {x:r(x),y:r(-y)};
}

/* ---------------- esquemas de parametros ---------------- */
const num=(o)=>({type:'number',...o});
/** Medicao (parametros do componente, nao entram no netlist): V(id) e I(id) nos graficos; ponto de polaridade no 1o terminal. */
const bool=(o={})=>({type:'boolean',default:false,since:true,...o});
export const PROBE_FLAGS=Object.freeze(['measureV','measureI','showPolarity']);
const PROBE_RLC={measureV:bool(),measureI:bool(),showPolarity:bool()};
const PROBE_VI={measureV:bool(),measureI:bool()};
const WAVE_MODES=['dc','ac','sin','square','triangle','sawtooth','pulse','steps','noise','pwl'];
export const PERIODIC_MODES=Object.freeze(['square','triangle','sawtooth']);
/**
 * Icones do seletor de forma de onda das fontes (grade 2 x 4). Varios modos guardados dividem um icone (Quadrada/Pulso, Triangular/Dente de serra,
 * Pontos = degraus/linear por partes): `modes` sao os modos guardados, `sub` o rotulo de cada um nos botoes pequenos abaixo do icone. O modo guardado
 * (e o netlist) nao muda. `glyph` e o desenho no quadro 40x40 dos simbolos (dentro de uma bolinha); `style` (so vgnd) escolhe o T em vez da bolinha.
 */
const GLYPH_SIN='M10.9,20 C15.4,13.9 24.6,26.1 29.1,20';
export const SOURCE_MODE_GROUPS=Object.freeze([
  {id:'dc',modes:['dc'],glyph:'M11,20 H29',style:'circle'},
  {id:'ac',modes:['ac'],glyph:GLYPH_SIN},
  {id:'points',modes:['steps','pwl'],glyph:'M10,25 L15,16 L19,22 L24,14 L30,20',sub:{steps:'step',pwl:'linear'}},
  {id:'noise',modes:['noise'],glyph:'M10,20 L12.5,14 L15,25 L17.5,17 L20,27 L22.5,15 L25,24 L27.5,16 L30,20'},
  {id:'sin',modes:['sin'],glyph:GLYPH_SIN},
  {id:'square',modes:['square','pulse'],glyph:'M10,25 H14 V15 H22 V25 H26',sub:{square:'byFreq',pulse:'byLevels'}},
  {id:'triangle',modes:['triangle','sawtooth'],glyph:'M10,20 L15,14 L25,26 L30,20',sub:{triangle:'triangle',sawtooth:'sawtooth'}}
].map(Object.freeze));
/** A fonte aterrada tem, por ultimo (mesmas posicoes das outras fontes), o DC desenhado como T. */
export const VGND_MODE_GROUPS=Object.freeze([...SOURCE_MODE_GROUPS,Object.freeze({id:'dc-tee',modes:['dc'],glyph:'M12,14 H28 M20,14 V28',style:'tee',tee:true})]);
const [EBERS_MOLL,GUMMEL_POON]=BJT_MODELS;
const bjtCharge=(spec)=>num({...spec,excludeBjtModel:'laboratory'});
const bjtGp=(unit)=>num({unit,min:0,max:Number.MAX_VALUE,default:0,bjtModel:GUMMEL_POON,since:true});
function sourceSchema(unit,dcDefault){
  const big=1e9;
  return {
    mode:{type:'enum',values:WAVE_MODES,default:'dc'},
    dc:num({unit,min:-big,max:big,default:dcDefault,modes:['dc','ac']}),
    acMag:num({unit,min:0,max:big,default:1,modes:['ac']}),
    acPhase:num({unit:'deg',min:-360,max:360,default:0,modes:['ac']}),
    v1:num({unit,min:-big,max:big,default:0,modes:['pulse']}),
    v2:num({unit,min:-big,max:big,default:1,modes:['pulse']}),
    td:num({unit:'s',min:0,max:1e6,default:0,modes:['pulse','sin','square','triangle','sawtooth']}),
    tr:num({unit:'s',min:0,max:1e6,default:1e-6,modes:['pulse']}),
    tf:num({unit:'s',min:0,max:1e6,default:1e-6,modes:['pulse']}),
    pw:num({unit:'s',min:0,max:1e6,default:5e-4,modes:['pulse']}),
    per:num({unit:'s',min:1e-15,max:1e6,default:1e-3,modes:['pulse']}),
    vo:num({unit,min:-big,max:big,default:0,modes:['sin','square','triangle','sawtooth','noise']}),
    va:num({unit,min:-big,max:big,default:1,modes:['sin','square','triangle','sawtooth']}),
    freq:num({unit:'Hz',min:0,max:1e12,default:1e3,modes:['sin','square','triangle','sawtooth']}),
    duty:num({unit:'',min:0.01,max:0.99,default:0.5,modes:['square'],since:true}),
    theta:num({unit:'1/s',min:0,max:1e12,default:0,modes:['sin']}),
    phase:num({unit:'deg',min:-360,max:360,default:0,modes:['sin']}),
    // Degraus: nivel inicial v0 e pares (instante em que a transicao comeca, novo nivel); `trans` e a duracao de cada transicao.
    // No netlist viram um PWL (nao ha cartao SPICE proprio); `* @wave` guarda o modo no layout.
    v0:num({unit,min:-big,max:big,default:0,modes:['steps'],since:true}),
    steps:{type:'pairs',unit:['s',unit],default:[[1e-3,1],[2e-3,2]],minLength:1,modes:['steps'],since:true},
    trans:num({unit:'s',min:1e-15,max:1e6,default:1e-6,modes:['steps'],since:true}),
    // Ruido aleatorio: media vo, desvio padrao sigma, uma amostra gaussiana nova a cada ts (interpolacao linear) durante dur, gerada de `seed` (mesma semente = mesmo ruido).
    // No netlist vira um PWL com as amostras (nao ha cartao SPICE proprio); depois de dur a fonte segura o ultimo valor.
    sigma:num({unit,min:0,max:big,default:0.1,modes:['noise'],since:true}),
    ts:num({unit:'s',min:1e-12,max:1e3,default:1e-5,modes:['noise'],since:true}),
    dur:num({unit:'s',min:1e-9,max:1e6,default:1e-2,modes:['noise'],since:true}),
    seed:num({unit:'',min:0,max:1e9,default:1,integer:true,modes:['noise'],since:true}),
    points:{type:'pairs',unit:['s',unit],default:[[0,0],[1e-3,1]],minLength:1,modes:['pwl']}
  };
}
/**
 * Geometria (px, grade de encaixe SNAP_GRID=10; origem local = canto superior esquerdo do simbolo ja com os terminais
 * estendidos). Terminais sempre em multiplos de SNAP_GRID. `center` (-> `pivot` do contrato do documento) e o centro do
 * simbolo arredondado para a grade: rotacao/espelho acontecem em torno dele e os pinos continuam na grade.
 * `symbol.shift` desloca o corpo do spice-ts dentro do simbolo; `symbol.extend` sao os trechos de terminal extras
 * (desenhados por analog-view); `symbol.body` e o retangulo do corpo (so para medir terminais).
 */
/** Terminal minimo (px) corpo->pino: o do diodo (9 px ~ um espacamento de grade, 10 px). */
export const MIN_LEAD=9;
const ground=()=>[{id:'gnd',kind:'electrical',domain:ANALOG_DOMAIN_ID,label:'gnd',side:'t',offset:{x:10,y:0}}];
const port=(id,label,side,x,y)=>({id,kind:'electrical',domain:ANALOG_DOMAIN_ID,label,side,offset:{x,y}});
const two=(a,b,w)=>[port(a,a,'l',0,10),port(b,b,'r',w,10)];
const snapCenter=(w,h)=>({x:Math.floor(w/2/SNAP_GRID+0.5)*SNAP_GRID,y:Math.floor(h/2/SNAP_GRID+0.5)*SNAP_GRID});
/** Nome da fonte V controladora de F/H: comeca por V (regra do SPICE). */
export const VGND_STYLES=Object.freeze(['circle','tee']);
/** Resistencia do voltimetro ideal (ohm). */
export const METER_RESISTANCE=1e12;
const NODE_NAME_PATTERN='^[A-Za-z0-9_.$:-]{1,64}$';

/** Ports of the voltmeter (shared geometry of meter-symbols.js): in the Spice the signal pin `out` is a node like any other. */
function analogMeterPorts(params){
  return voltmeterSymbol(params??{}).pins.map(q=>({id:q.id,kind:'electrical',domain:ANALOG_DOMAIN_ID,label:q.id==='p'?'+':q.id==='n'?'-':'out',side:q.side??'l',offset:{x:q.x,y:q.y}}));
}
/** Ports of the ammeter (shared geometry of meter-symbols.js): p (the current enters), n (it leaves), out (signal node, 1 V per A) when the style has one. */
function analogAmmeterPorts(params){
  return ammeterSymbol(params??{}).pins.map(q=>({id:q.id,kind:'electrical',domain:ANALOG_DOMAIN_ID,label:q.id==='p'?'+':q.id==='n'?'-':'out',side:q.side??'l',offset:{x:q.x,y:q.y}}));
}
/** Op-amp: forms of the supply and the model levels that write the EEVL_OPAMP subcircuit (see the descriptor). */
/** Conduction resistance of the ideal diode (level 1); the importer recognises the card by VF = 0 and this RON. */
export const IDEAL_DIODE_RON=1e-6;
const SIMPLE_DIODE_LEVELS=Object.freeze(['ideal-diode','simple-diode']);   // levels 1/2: only VF/RON/VZ matter (the junction fields are hidden)
export const OPAMP_SUPPLY=Object.freeze(['none','pins']);
export const OPAMP_RAIL_LEVELS=Object.freeze(['ideal-opamp','basic-opamp','detailed-opamp']);
/** Ports of the op-amp: out, + and - always; vcc (top) and vee (bottom) when the form has the supply pins (only for the levels with rails). */
function opampPorts(params){
  const out=[port('right1','out','r',40,0),port('left1','+','l',-40,-10),port('left2','-','l',-40,10)];
  if(params?.supply==='pins'&&OPAMP_RAIL_LEVELS.includes(params?.modelLevel))out.push(port('vcc','vcc','t',0,-20),port('vee','vee','b',0,20));
  return out;
}
/** Control forms of the switch (see the descriptor): two inputs c+ / c-, one signal pin, or the signal written beside the symbol. */
export const SWITCH_CONTROLS=Object.freeze(['two','pin','name']);
/** Ports of the switch: n+ / n- (top, bottom) and its control input(s) on the left. */
function switchPorts(params){
  const c=params?.control??'two',out=[port('p','n+','t',30,0),port('n','n-','b',30,60)];
  if(c==='two')out.push(port('cp','c+','l',0,20),port('cn','c-','l',0,40));
  else if(c==='pin')out.push(port('cp','in','l',0,30));
  return out;
}
/** Ports of a controlled source (shared geometry of controlled-source-symbols.js): p, n and, in the `pin` style, the control node `u`. */
function analogControlledPorts(type,params){
  return controlledSourcePorts(type,params??{}).map(q=>({id:q.id,kind:'electrical',domain:ANALOG_DOMAIN_ID,label:q.id==='p'?'+':q.id==='n'?'-':'in',side:q.side??'l',offset:{x:q.x,y:q.y}}));
}
/**
 * Control signals a `name`-style controlled source can use in this document (suggestions of the Inspector): signal names of named meters,
 * net label names (not ground), and I(X) / V(X) of the two-terminal components with that measurement turned on. Sorted, without repeats.
 */
export function controlSignalChoices(state){
  const out=new Set();
  for(const c of state?.components??[]){
    const p=c.params??{},d=BY_ID.get(c.type);
    if(!d)continue;
    if((c.type==='voltmeter'&&voltmeterTraits(p).named)||(c.type==='ammeter'&&ammeterTraits(p).named)){if(p.name)out.add(p.name);continue;}
    if(d.netlist?.kind==='label'){if(typeof p.name==='string'&&p.name!=='0'&&isSignalName(p.name))out.add(p.name);continue;}
    if(d.netlist?.kind!=='card'||d.netlist.meter||d.ports.length!==2)continue;
    if(p.measureI)out.add(`I(${c.id})`);
    if(p.measureV)out.add(`V(${c.id})`);
  }
  return [...out].sort((a,b)=>a.localeCompare(b));
}
function descriptor(d){
  // `portsFor(params)` (Math functions / Logic blocks): ports that depend on parameters; `ports` is then the list for the default parameters.
  const ports=Object.freeze(d.ports.map(p=>Object.freeze({...p,offset:Object.freeze({...p.offset})})));
  return Object.freeze({
    domain:ANALOG_DOMAIN_ID,status:'simulatable',simulatable:true,pivot:ports[0].offset,center:Object.freeze(snapCenter(d.symbol?.width??0,d.symbol?.height??0)),...d,ports
  });
}
const sim=(analyses)=>({analyses:Object.freeze(analyses)});

const SIMULATABLE=[
  descriptor({id:'ground',nameKey:'editor.analog.ground',name:'Ground',netlist:{kind:'ground',node:'0',prefix:null,letter:null},
    ports:ground(),symbol:{renderer:'spice-ts',symbol:'ground',width:20,height:22,asset:'ground',y:'down',shift:{x:0,y:10},extend:[[10,0,10,10]],body:{x1:1,y1:10,x2:19,y2:18}},
    parameterSchema:{},solver:sim(['dc','ac','tran'])}),
  descriptor({id:'resistor',nameKey:'editor.analog.resistor',name:'Resistor',netlist:{kind:'card',prefix:'R',letter:'R'},
    ports:two('a','b',60),symbol:{renderer:'spice-ts',type:'R',horizontal:true,width:60,height:20,asset:'resistor',shift:{x:10,y:0},extend:[[0,10,10,10],[50,10,60,10]],body:{x1:14,y1:1,x2:46,y2:19}},
    layoutParams:['symbolStyle','modelLevel'],
    parameterSchema:{symbolStyle:{type:'enum',values:['zigzag','rectangle'],default:'zigzag',since:true},modelLevel:{type:'enum',values:['ideal-resistor'],default:'ideal-resistor',since:true},value:num({unit:'ohm',min:1e-6,max:1e12,default:1e3}),...PROBE_RLC},solver:sim(['dc','ac','tran'])}),
  descriptor({id:'capacitor',nameKey:'editor.analog.capacitor',name:'Capacitor',netlist:{kind:'card',prefix:'C',letter:'C'},
    ports:two('a','b',40),symbol:{renderer:'spice-ts',type:'C',horizontal:true,width:40,height:20,asset:'capacitor',shift:{x:0,y:0},extend:[],body:{x1:17.5,y1:1,x2:22.5,y2:19}},
    layoutParams:['symbolStyle','modelLevel'],
    parameterSchema:{symbolStyle:{type:'enum',values:['parallel-plates','polarized'],default:'parallel-plates',since:true},modelLevel:{type:'enum',values:['ideal-capacitor'],default:'ideal-capacitor',since:true},value:num({unit:'F',min:1e-15,max:1e3,default:1e-5}),ic:num({unit:'V',min:-1e9,max:1e9,optional:true}),...PROBE_RLC},solver:sim(['dc','ac','tran'])}),
  descriptor({id:'inductor',nameKey:'editor.analog.inductor',name:'Inductor',netlist:{kind:'card',prefix:'L',letter:'L'},
    ports:two('a','b',60),symbol:{renderer:'spice-ts',type:'L',horizontal:true,width:60,height:20,asset:'inductor',shift:{x:0,y:0},extend:[],body:{x1:10,y1:5,x2:50,y2:15}},
    layoutParams:['symbolStyle','modelLevel'],
    parameterSchema:{symbolStyle:{type:'enum',values:['air-core','iron-core'],default:'air-core',since:true},modelLevel:{type:'enum',values:['ideal-inductor'],default:'ideal-inductor',since:true},value:num({unit:'H',min:1e-12,max:1e3,default:1e-3}),ic:num({unit:'A',min:-1e9,max:1e9,optional:true}),...PROBE_RLC},solver:sim(['dc','ac','tran'])}),
  // Indutor acoplado "solto": um enrolamento com a barra do nucleo junto da espira e o ponto de polaridade logo acima da barra. Dois deles ligados por `partner`
  // (nome do outro) e `k` formam um par acoplado, cada um em seu lugar do circuito e movidos livremente; sai como dois cartoes L e um cartao K. A linha tracejada
  // entre os dois (com o k) e desenhada pela vista a partir de `link`. O vinculo e lido do lado que o declara: o par vale uma vez so, mesmo se os dois o declararem.
  descriptor({id:'cinductor',nameKey:'editor.analog.cinductor',name:'Coupled inductor',netlist:{kind:'card',prefix:'L',letter:'L',tag:true},
    ports:[port('a','a','t',10,0),port('b','b','b',10,60)],center:{x:10,y:30},
    symbol:{renderer:'cinductor',width:30,height:60},link:{param:'partner',label:'k',group:{typeFor:n=>TRANSFORMER_TYPES[n]??null,toVirtual:groupToVirtual,fromVirtual:groupFromVirtual}},layoutParams:['showDots','showLink','showFar','linkStyle','form'],
    parameterSchema:{value:num({unit:'H',min:1e-12,max:1e3,default:1e-3}),partner:{type:'string',default:'',optional:true,since:true},k:num({unit:'',min:1e-3,max:1,default:0.9,since:true}),showDots:bool({default:true}),showLink:bool({default:true}),showFar:bool({default:true}),linkStyle:{type:'enum',values:['line','z'],default:'line',since:true},form:{type:'enum',values:TRANSFORMER_MODES,default:'coupled',since:true}},solver:sim(['dc','ac','tran'])}),
  descriptor({id:'vsource',nameKey:'editor.analog.vsource',name:'Voltage source',netlist:{kind:'card',prefix:'V',letter:'V'},
    // SPICE: V n+ n-. O simbolo spice-ts assume o terminal positivo no pino 0 (topo).
    ports:[port('plus','+','t',20,0),port('minus','-','b',20,60)],
    symbol:{renderer:'spice-ts',type:'V',horizontal:false,width:40,height:60,displayValueByMode:{ac:'AC',sin:'SIN'},shift:{x:0,y:10},extend:[[20,0,20,10],[20,50,20,60]],body:{x1:5,y1:15,x2:35,y2:45}},
    parameterSchema:{...sourceSchema('V',12),...PROBE_VI},modeGroups:SOURCE_MODE_GROUPS,solver:sim(['dc','ac','tran'])}),
  descriptor({id:'isource',nameKey:'editor.analog.isource',name:'Current source',netlist:{kind:'card',prefix:'I',letter:'I'},
    // SPICE: I n+ n-; a corrente flui de n+ para n- DENTRO da fonte (stampDCCurrent). A seta do simbolo spice-ts aponta
    // para cima (pino 0), logo n+ fica embaixo (pino 1) e n- no topo, para a seta coincidir com a convencao.
    ports:[port('plus','+','b',20,60),port('minus','-','t',20,0)],
    symbol:{renderer:'spice-ts',type:'I',horizontal:false,width:40,height:60,asset:'current_source',shift:{x:0,y:10},extend:[[20,0,20,10],[20,50,20,60]],body:{x1:5,y1:15,x2:35,y2:45},
      note:'arrow-points-to-pin0'},
    parameterSchema:{...sourceSchema('A',1e-3),...PROBE_VI},modeGroups:SOURCE_MODE_GROUPS,solver:sim(['dc','ac','tran'])}),
  descriptor({id:'diode',nameKey:'editor.analog.diode',name:'Diode',netlist:{kind:'card',prefix:'D',letter:'D',model:'D'},
    ports:[port('anode','A','l',0,10),port('cathode','K','r',30,10)],
    symbol:{renderer:'spice-ts',type:'D',horizontal:true,width:30,height:20,asset:'diode',shift:{x:0,y:0},extend:[],body:{x1:9,y1:3,x2:21,y2:17}},
    layoutParams:['symbolStyle','modelLevel','libraryFile','libraryModel'],
    parameterSchema:{symbolStyle:{type:'enum',values:['automatic-diode','standard-diode','schottky','zener','tvs'],default:'automatic-diode',since:true,sameSymbol:[['automatic-diode','standard-diode']]},modelLevel:{type:'enum',values:['ideal-diode','simple-diode','spice-diode','folder-diode'],default:'spice-diode',since:true},vf:num({unit:'V',min:0,max:1000,default:0.7,modelLevel:'simple-diode',since:true}),ron:num({unit:'ohm',min:1e-6,max:1e12,default:1,modelLevel:'simple-diode',since:true}),vz:num({unit:'V',min:0,max:1000,default:0,when:{modelLevel:['ideal-diode','simple-diode']},since:true}),libraryFile:{type:'string',default:'',optional:true,hidden:true,since:true},libraryModel:{type:'string',default:'',optional:true,hidden:true,since:true},is:num({unit:'A',min:1e-30,max:1e-3,default:DIODE_DEFAULTS.Is,excludeModelLevel:SIMPLE_DIODE_LEVELS}),n:num({unit:'',min:0.1,max:10,default:DIODE_DEFAULTS.n,excludeModelLevel:SIMPLE_DIODE_LEVELS}),
      cjo:num({unit:'F',min:0,max:1,default:0,excludeModelLevel:SIMPLE_DIODE_LEVELS}),vj:num({unit:'V',min:0.01,max:10,default:1,excludeModelLevel:SIMPLE_DIODE_LEVELS}),m:num({unit:'',min:0.01,max:0.99,default:0.5,excludeModelLevel:SIMPLE_DIODE_LEVELS}),tt:num({unit:'s',min:0,max:1,default:0,excludeModelLevel:SIMPLE_DIODE_LEVELS}),
      bv:num({unit:'V',min:0,max:1000,default:0,excludeModelLevel:SIMPLE_DIODE_LEVELS}),ibv:num({unit:'A',min:1e-15,max:100,default:1e-3,excludeModelLevel:SIMPLE_DIODE_LEVELS}),...PROBE_VI},
    solver:sim(['dc','ac','tran'])}),
  // Amp-op ideal de tres terminais (saida referida ao terra, sem alimentacao): VCVS de ganho finito `gain`,
  // cartao `E<nome> out 0 inp inn <gain>` (SPICE valido em qualquer simulador). Simbolo tscircuit opamp_no_power, pinos
  // identificados pelo desenho: left1 = entrada "+" (superior), left2 = entrada "-" (inferior), right1 = saida.
  // Op-amp unico (docs/SHARED-COMPONENTS.md): `supply` escolhe a forma (sem pinos de alimentacao, V+ e V- sao parametros; ou com os pinos vcc / vee)
  // e `modelLevel` o modelo: `gain-opamp` / `gbw-opamp` (arquivos antigos: cartao E, ganho finito, sem grampeamento), `ideal-opamp` (nivel 1: ganho muito
  // alto, saida grampeada entre V+ e V-) e `basic-opamp` (nivel 2: ganho CC, GBW e resistencia de saida). Os dois ultimos escrevem uma instancia
  // `X<nome> inp inn vcc vee out EEVL_OPAMP ...` do subcircuito de generic-ic-models.js (mais as fontes V<nome>_vp / _vn sem pinos de alimentacao) e `* @kind`.
  descriptor({id:'opamp_no_power',nameKey:'editor.analog.opamp',name:'Op-amp',netlist:{kind:'card',prefix:'E',letter:'E'},
    ports:opampPorts({}),portsFor:opampPorts,center:{x:0,y:0},
    symbol:{renderer:'vector',vector:'opamp_no_power',bbox:{x:-40,y:-20,w:80,h:40}},
    layoutParams:['symbolStyle','modelLevel','supply'],parameterSchema:{symbolStyle:{type:'enum',values:['opamp-marked'],default:'opamp-marked',hidden:true,since:true},
      supply:{type:'enum',values:OPAMP_SUPPLY,default:'none',since:true,when:{modelLevel:OPAMP_RAIL_LEVELS}},
      modelLevel:{type:'enum',values:['gain-opamp','gbw-opamp','ideal-opamp','basic-opamp','detailed-opamp'],default:'gain-opamp',since:true},
      gain:num({unit:'',min:1,max:1e12,default:1e6,when:{modelLevel:['gain-opamp','gbw-opamp','basic-opamp','detailed-opamp']}}),
      gbw:num({unit:'Hz',min:1e-6,max:1e15,default:1e6,when:{modelLevel:['gbw-opamp','basic-opamp','detailed-opamp']},since:true}),
      rout:num({unit:'Ω',min:0,max:1e9,default:1,when:{modelLevel:['basic-opamp','detailed-opamp']},since:true}),
      vos:num({unit:'V',min:-1,max:1,default:0,when:{modelLevel:['detailed-opamp']},since:true}),ib:num({unit:'A',min:-1,max:1,default:0,when:{modelLevel:['detailed-opamp']},since:true}),
      rin:num({unit:'Ω',min:1,max:1e18,default:1e12,when:{modelLevel:['detailed-opamp']},since:true}),sr:num({unit:'V/s',min:1,max:1e15,default:1e6,when:{modelLevel:['detailed-opamp']},since:true}),
      cmrr:num({unit:'dB',min:0,max:300,default:100,when:{modelLevel:['detailed-opamp']},since:true}),
      vplus:num({unit:'V',min:-1e6,max:1e6,default:15,when:{modelLevel:OPAMP_RAIL_LEVELS,supply:['none']},since:true}),
      vminus:num({unit:'V',min:-1e6,max:1e6,default:-15,when:{modelLevel:OPAMP_RAIL_LEVELS,supply:['none']},since:true})},solver:sim(['dc','ac','tran'])}),
  // MOSFET nivel 1 (Shichman-Hodges), 3 terminais: o substrato fica ligado a fonte (cartao `M d g s s modelo W= L=`). Pinos do
  // simbolo tscircuit: top1 = dreno, left1 = porta, bottom1 = fonte (o terminal de baixo traz a seta do substrato). So ponto de operacao.
  ...[['n_channel_e_mosfet_transistor','NMOS','N-channel MOSFET',1,100e-6],['p_channel_e_mosfet_transistor','PMOS','P-channel MOSFET',-1,50e-6]].map(([id,model,name,vto,kp])=>
    descriptor({id,nameKey:'editor.analog.'+(model==='NMOS'?'nmos':'pmos'),name,netlist:{kind:'card',prefix:'M',letter:'M',model},
      ports:[port('top1','D','t',0,-30),port('left1','G','l',-30,0),port('bottom1','S','b',0,20)],center:{x:-10,y:0},
      symbol:{renderer:'vector',vector:id,bbox:{x:-30,y:-30,w:40,h:50}},
      layoutParams:['symbolStyle','libraryFile','libraryModel'],parameterSchema:{symbolStyle:{type:'enum',values:['transistor-circle','transistor-no-circle'],default:'transistor-circle',since:true},modelLevel:{type:'enum',values:['mos-level1','mos-level3','fet-laboratory','folder-mos'],default:'mos-level1',since:true},libraryFile:{type:'string',default:'',optional:true,hidden:true,since:true},libraryModel:{type:'string',default:'',optional:true,hidden:true,since:true},
        labvt:num({unit:'V',min:-100,max:100,default:2,modelLevel:'fet-laboratory',since:true}),labk:num({unit:'A/V^2',min:1e-12,max:100,default:10/36000,modelLevel:'fet-laboratory',since:true}),
        w:num({unit:'m',min:1e-9,max:1,default:20e-6}),l:num({unit:'m',min:1e-9,max:1,default:2e-6}),
        vto:num({unit:'V',min:-100,max:100,default:vto,excludeModelLevel:'fet-laboratory'}),kp:num({unit:'A/V^2',min:1e-9,max:100,default:kp,excludeModelLevel:'fet-laboratory'}),lambda:num({unit:'1/V',min:0,max:10,default:0,excludeModelLevel:'fet-laboratory'}),
        cgs:num({unit:'F',min:0,max:1,default:0,excludeModelLevel:['fet-laboratory','mos-level3']}),cgd:num({unit:'F',min:0,max:1,default:0,excludeModelLevel:['fet-laboratory','mos-level3']}),
        // level 3 (detailed): capacitances (never zero: they are capacitor elements of the subcircuit) and the transit time of the body diode (its reverse recovery)
        cgs3:num({unit:'F',min:1e-15,max:1,default:1e-10,modelLevel:'mos-level3',since:true}),cgd3:num({unit:'F',min:1e-15,max:1,default:1e-11,modelLevel:'mos-level3',since:true}),cds3:num({unit:'F',min:1e-15,max:1,default:1e-11,modelLevel:'mos-level3',since:true}),tt:num({unit:'s',min:1e-12,max:1e-3,default:1e-8,modelLevel:'mos-level3',since:true})},
      solver:sim(['dc','ac','tran'])})),
  // IGBT (EEVL Spice, nivel 2): um NMOS comanda um PNP (modelo de Hu) dentro do subcircuito EEVL_IGBT de generic-ic-models.js; instancia `X<nome> c g e EEVL_IGBT Vth= Kp= Bf=`
  // e `* @kind <nome> igbt` para voltar como o mesmo componente. Pinos: c (topo), g (esquerda), e (embaixo). So ponto de operacao e transiente, como o MOSFET.
  descriptor({id:'igbt',nameKey:'editor.analog.igbt',name:'IGBT',netlist:{kind:'card',prefix:'Z',letter:'Z'},
    ports:[port('c','C','t',0,-30),port('g','G','l',-30,0),port('e','E','b',0,20)],center:{x:-10,y:0},
    symbol:{renderer:'igbt',bbox:{x:-30,y:-30,w:40,h:50}},
    parameterSchema:{modelLevel:{type:'enum',values:['basic','detailed'],default:'basic',since:true},vth:num({unit:'V',min:-100,max:100,default:5,since:true}),kp:num({unit:'A/V^2',min:1e-9,max:1e4,default:1,since:true}),bf:num({unit:'',min:0.1,max:1e6,default:20,since:true}),
      // level 3 (detailed): the parasitic capacitances and the transit time of the body diode (its reverse recovery)
      cge:num({unit:'F',min:1e-15,max:1e-3,default:1e-9,modelLevel:'detailed',since:true}),cgc:num({unit:'F',min:1e-15,max:1e-3,default:1e-10,modelLevel:'detailed',since:true}),cce:num({unit:'F',min:1e-15,max:1e-3,default:1e-10,modelLevel:'detailed',since:true}),tt:num({unit:'s',min:1e-12,max:1e-3,default:1e-7,modelLevel:'detailed',since:true})},
    solver:sim(['dc','ac','tran'])}),
  // BJT de três terminais: Ebers–Moll ou Gummel–Poon para OP/DC/transiente.
  // Pinos do símbolo tscircuit: top1 = coletor, left1 = base, bottom1 = emissor.
  ...[['npn_bipolar_transistor','NPN','NPN BJT'],['pnp_bipolar_transistor','PNP','PNP BJT']].map(([id,model,name])=>
    descriptor({id,nameKey:'editor.analog.'+model.toLowerCase(),name,netlist:{kind:'card',prefix:'Q',letter:'Q',model},
      ports:[port('top1','C','t',0,-20),port('left1','B','l',-30,0),port('bottom1','E','b',0,20)],center:{x:-10,y:0},
      symbol:{renderer:'vector',vector:id,bbox:{x:-30,y:-20,w:40,h:40}},
      layoutParams:['symbolStyle','libraryFile','libraryModel'],parameterSchema:{symbolStyle:{type:'enum',values:['transistor-circle','transistor-no-circle'],default:'transistor-circle',since:true},bjtModel:{type:'enum',values:[...BJT_MODELS,'laboratory','folder-bjt'],default:EBERS_MOLL,since:true},libraryFile:{type:'string',default:'',optional:true,hidden:true,since:true},libraryModel:{type:'string',default:'',optional:true,hidden:true,since:true},
        labtemp:num({unit:'°C',min:-100,max:200,default:25,bjtModel:'laboratory',since:true}),labva:num({unit:'V',min:0.01,max:1e9,default:80,bjtModel:'laboratory',since:true}),labicbo:num({unit:'A',min:0,max:1,default:5e-9,bjtModel:'laboratory',since:true}),
        is:num({unit:'A',min:1e-30,max:1,default:1e-14}),bf:num({unit:'',min:0.1,max:1e6,default:100}),br:num({unit:'',min:0.01,max:1e6,default:1}),
        vaf:bjtGp('V'),var:bjtGp('V'),ikf:bjtGp('A'),ikr:bjtGp('A'),
        cje:bjtCharge({unit:'F',min:0,max:1,default:0}),vje:bjtCharge({unit:'V',min:0.01,max:10,default:0.75}),mje:bjtCharge({unit:'',min:0.01,max:0.99,default:0.33}),
        cjc:bjtCharge({unit:'F',min:0,max:1,default:0}),vjc:bjtCharge({unit:'V',min:0.01,max:10,default:0.75}),mjc:bjtCharge({unit:'',min:0.01,max:0.99,default:0.33}),
        cjs:bjtCharge({unit:'F',min:0,max:1,default:0}),vjs:bjtCharge({unit:'V',min:0.01,max:10,default:0.75}),mjs:bjtCharge({unit:'',min:0.01,max:0.99,default:0.33}),
        tf:bjtCharge({unit:'s',min:0,max:1,default:0}),tr:bjtCharge({unit:'s',min:0,max:1,default:0})},
      solver:sim(['dc','ac','tran'])})),
  // Fonte de tensao aterrada ("Grounded DC"): um unico terminal, o outro lado e o terra. Cartao `V<nome> <no> 0 ...`; a figura (T ou bolinha) e o parametro `style`.
  descriptor({id:'vgnd',nameKey:'editor.analog.vgnd',name:'Grounded voltage source',netlist:{kind:'card',prefix:'V',letter:'V',groundMinus:true,tag:true},
    ports:[port('p','+','b',10,30)],center:{x:10,y:20},
    symbol:{renderer:'vgnd',width:20,height:30},
    parameterSchema:{...sourceSchema('V',12),style:{type:'enum',values:VGND_STYLES,default:'circle'}},modeGroups:VGND_MODE_GROUPS,fixedLabel:true,solver:sim(['dc','ac','tran'])}),
  // Medidores (estilo PSIM). Saem como cartoes SPICE comuns: o amperimetro e uma fonte de 0 V em serie (`V.. a b DC 0`, corrente de + para -);
  // o voltimetro e uma resistencia ideal de 1 TOhm (`R.. a b 1t`; aterrado: `R.. a 0 1t`). `* @kind` guarda o tipo e o estilo no layout.
  // Voltimetro unico (docs/SHARED-COMPONENTS.md, 3.4): o estilo do simbolo (`symbolStyle`: circle | amplifier | name | signs) e a geometria
  // vem de editor/meter-symbols.js (compartilhado com o FastSim); portas p (+), n (-) e out (sinal). Com saida de sinal (circle + output,
  // amplifier) ou nome (name, signs) sai tambem `E<nome>_o <sinal> 0 <p> <n|0> 1`: o no do sinal tem a tensao medida (VCVS ideal de ganho 1).
  descriptor({id:'voltmeter',nameKey:'editor.analog.voltmeter',name:'Voltmeter',netlist:{kind:'card',prefix:'RVM',letter:'R',meter:'volt',tag:true},
    ports:analogMeterPorts({}),portsFor:analogMeterPorts,center:{x:20,y:0},
    symbol:{renderer:'voltmeter',width:40,height:60},layoutParams:['symbolStyle','output','name','signHeight','signGap'],
    parameterSchema:{symbolStyle:{type:'enum',values:VOLTMETER_STYLES,default:VOLTMETER_STYLES[0],since:true},
      output:bool({when:{symbolStyle:VOLTMETER_PARAM_STYLES.output}}),
      name:{type:'string',default:'',since:true,validate:(s)=>s===''||isSignalName(s),unique:true,when:{symbolStyle:VOLTMETER_PARAM_STYLES.name}},
      signHeight:num({unit:'px',min:SIGN_HEIGHT.min,max:SIGN_HEIGHT.max,step:SIGN_HEIGHT.step,default:SIGN_HEIGHT.default,since:true,when:{symbolStyle:VOLTMETER_PARAM_STYLES.signHeight}}),
      signGap:num({unit:'px',min:SIGN_GAP.min,max:SIGN_GAP.max,step:SIGN_GAP.step,default:SIGN_GAP.default,since:true,when:{symbolStyle:VOLTMETER_PARAM_STYLES.signGap}})},
    check:(params)=>validateVoltmeterParams(params),fixedLabel:true,solver:sim(['dc','ac','tran'])}),
  // Amperimetro unico (docs/SHARED-COMPONENTS.md, 3.4): fonte de 0 V `VAM<nome> p n DC 0` (a corrente entra em p e sai por n). O estilo
  // (`symbolStyle`: circle | arrow | hall) e a geometria vem de editor/meter-symbols.js (compartilhado com o FastSim); portas p, n e out (sinal).
  // Com saida (circle + output, hall) ou nome (arrow, hall com nome) sai tambem `H<nome>_o <sinal> 0 <nome> 1`: transresistencia de 1 ohm,
  // o no do sinal vale 1 V por A da corrente medida (fonte ideal: nao carrega o circuito).
  descriptor({id:'ammeter',nameKey:'editor.analog.ammeter',name:'Ammeter',netlist:{kind:'card',prefix:'VAM',letter:'V',meter:'amp',tag:true},
    ports:analogAmmeterPorts({}),portsFor:analogAmmeterPorts,center:{x:20,y:10},
    symbol:{renderer:'ammeter',width:40,height:20},layoutParams:['symbolStyle','output','name'],
    parameterSchema:{symbolStyle:{type:'enum',values:AMMETER_STYLES,default:AMMETER_STYLES[0],since:true},
      output:bool({when:{symbolStyle:AMMETER_PARAM_STYLES.output}}),
      name:{type:'string',default:'',optional:true,since:true,validate:(s)=>s===''||isSignalName(s),unique:true,when:{symbolStyle:AMMETER_PARAM_STYLES.name}}},   // optional for hall; the arrow requires it (check)
    check:(params)=>validateAmmeterParams(params),fixedLabel:true,solver:sim(['dc','ac','tran'])}),
  // Fontes controladas por sinal (docs/SHARED-COMPONENTS.md, 3.1; mesmo desenho do FastSim, editor/controlled-source-symbols.js): tensao
  // `vcontrolled` (V(p) - V(n) = gain * s) e corrente `icontrolled` (gain * s flui de p para n DENTRO da fonte). O sinal de controle s e sempre
  // uma tensao de no referida ao terra: o no do pino `u` (estilo `pin`) ou o sinal escrito dentro da fonte (estilo `name`: nome de medidor ou de
  // rotulo, ou I(X) / V(X) de um componente com essa medida ativada). Cartoes: `E<nome> p n <s> 0 gain` / `G<nome> p n <s> 0 gain`; quando s e a
  // saida de um amperimetro (meter-signals.js currentMeterOf) ou I(X), `H` / `F` direto sobre a fonte de 0 V que mede a corrente (sem conversao).
  // O nome do cartao e o id quando a letra coincide (E1, H1); senao a letra + o id (E1 controlada por corrente sai como HE1). `* @kind` guarda tipo,
  // estilo e sinal. Resolucao do controle: buildDocumentNetlist (precisa do documento inteiro).
  ...['vcontrolled','icontrolled'].map(id=>{
    const current=id==='icontrolled';
    return descriptor({id,nameKey:'editor.analog.'+id,name:current?'Controlled current source':'Controlled voltage source',
      netlist:{kind:'card',prefix:current?'G':'E',letter:current?'G':'E',alt:current?'F':'H',controlled:current?'i':'v',tag:true},
      ports:analogControlledPorts(id,{}),portsFor:(params)=>analogControlledPorts(id,params),center:{x:30,y:20},
      symbol:{renderer:'controlled',width:60,height:40},layoutParams:['symbolStyle','signal'],
      parameterSchema:{symbolStyle:{type:'enum',values:CONTROLLED_STYLES,default:CONTROLLED_STYLES[0],since:true},
        signal:{type:'string',default:'',optional:true,since:true,validate:(s)=>s===''||isControlSignal(s),when:{symbolStyle:CONTROLLED_PARAM_STYLES.signal},suggest:controlSignalChoices},
        gain:num({unit:current?'A/V':'V/V',min:-1e12,max:1e12,default:1})},
      check:(params)=>validateControlledParams(params),solver:sim(['dc','ac','tran'])});
  }),
  // Transformador de 2 a 6 enrolamentos (um tipo por contagem: o seletor do inspetor converte entre eles). Dois modos de configuracao: `coupled` = indutancias dos
  // enrolamentos e um coeficiente de acoplamento k; `leakage` = resistencia, dispersao e espiras de cada enrolamento mais a magnetizacao lm (modelo PSIM; as
  // espiras so dao a relacao de transformacao). O netlist e sempre um conjunto de indutores acoplados (um cartao K por par) com resistores em serie.
  // As bolinhas marcam o primeiro terminal de cada enrolamento; com 2 enrolamentos, `invert` leva a bolinha do secundario para o outro terminal.
  ...[2,3,4,5,6].map(N=>{
    const lay=transformerLayout(N),id=TRANSFORMER_TYPES[N],schema={mode:{type:'enum',values:TRANSFORMER_MODES,default:'coupled',since:true}};
    schema.showDots=bool({default:true});
    if(N===2){schema.invert=bool();schema.core={type:'enum',values:['bars','z'],default:'bars',since:true};}   // core: the two bars of the transformer or the Z of the common-mode choke (rotate the symbol 90 degrees: the windings lie horizontally and the Z stays upright)
    for(let j=1;j<=N;j++)schema['l'+j]=num({unit:'H',min:1e-12,max:1e3,default:1e-2,modes:['coupled'],...(j>2?{since:true}:{})});
    schema.k=num({unit:'',min:1e-3,max:1,default:0.99,modes:['coupled']});
    schema.mut=num({unit:'H',min:1e-15,max:1e3,default:9.9e-3,modes:['coupled'],since:true});   // mutual of windings 1 and 2, linked to k
    schema.lm=num({unit:'H',min:1e-12,max:1e3,default:9.9e-3,modes:['leakage'],since:true});
    for(let j=1;j<=N;j++)schema['r'+j]=num({unit:'Ω',min:0,max:1e9,default:1e-3,modes:['leakage'],since:true});
    for(let j=1;j<=N;j++)schema['ll'+j]=num({unit:'H',min:0,max:1e3,default:1e-4,modes:['leakage'],since:true});
    for(let j=1;j<=N;j++)schema['n'+j]=num({unit:'',min:1e-6,max:1e6,default:1,modes:['leakage'],since:true});
    return descriptor({id,nameKey:'editor.analog.'+id,name:N===2?'Transformer (coupled inductors)':`Transformer, ${N} windings`,netlist:{kind:'card',prefix:'K',letter:'K'},
      ...(N>2?{hiddenByDefault:true}:{}),
      ports:lay.windings.flatMap(w=>w.ids.map((pid,t)=>port(pid,pid,w.left?'l':'r',w.left?0:60,w.y+40*t))),center:{x:30,y:Math.floor(lay.height/2/SNAP_GRID+0.5)*SNAP_GRID},
      symbol:{renderer:'transformer',windings:N,width:60,height:lay.height},variants:{param:'windings',options:[2,3,4,5,6].map(n=>({value:String(n),type:TRANSFORMER_TYPES[n]})),split:{type:'cinductor',counts:[2,3,4],make:(params,count,preset)=>splitTransformer(params,N,count,preset)}},
      parameterSchema:schema,derive:(values,changed)=>transformerDerive(values,changed,N),solver:sim(['dc','ac','tran'])});
  }),
  // Chave controlada por tensao: `S<nome> n+ n- c+ c- <nome>_m` e `.model <nome>_m SW(VT= VH= RON= ROFF=)`. A resistencia vai de ROFF a RON (interpolacao
  // logaritmica suave) quando V(c+,c-) passa de VT; VH e a meia-largura da transicao (modelo sem memoria). Pinos: n+/n- (tracos), c+/c- (controle, a esquerda).
  // Controle com duas entradas (`two`, padrao: c+ e c-, como nas netlists S), uma entrada de sinal no pino `cp` (`pin`: tensao do no referida ao terra) ou o
  // sinal escrito ao lado do simbolo, sem pino (`name`: nome de medidor ou de rotulo, resolvido como nas fontes controladas). Uma entrada = `S n+ n- <sinal> 0 modelo`.
  descriptor({id:'switch',nameKey:'editor.analog.switch',name:'Switch',netlist:{kind:'card',prefix:'S',letter:'S',model:'SW'},
    ports:switchPorts({}),portsFor:switchPorts,center:{x:30,y:30},
    symbol:{renderer:'switch',width:60,height:60},layoutParams:['control','signal'],
    parameterSchema:{control:{type:'enum',values:SWITCH_CONTROLS,default:'two',since:true},
      signal:{type:'string',default:'',optional:true,since:true,validate:(s)=>s===''||isSignalName(s),when:{control:['name']},suggest:(st)=>controlSignalChoices(st).filter(isSignalName)},
      vt:num({unit:'V',min:-1e6,max:1e6,default:0}),vh:num({unit:'V',min:0,max:1e6,default:0}),ron:num({unit:'Ω',min:1e-9,max:1e12,default:1}),roff:num({unit:'Ω',min:1e-9,max:1e15,default:1e6})},
    check:(params)=>params.control!=='name'||isSignalName(params.signal??'')?null:(params.signal??'')===''?{param:'signal',pending:true,key:'inspector.err.controlSignalRequired',message:'A control signal is required: a signal name, I(component) or V(component).'}:{param:'signal',key:'inspector.err.controlSignalInvalid',message:'The control signal must be a signal name'},solver:sim(['dc','ac','tran'])}),
  // Rotulo de rede: uma porta, sem cartao SPICE. Rotulos de mesmo nome (sem distinguir maiusculas, como os nos do solver)
  // formam uma unica rede, mesmo sem fio entre eles. Nome '0' = terra. Pino em (0,0); terminal de 10 px (uma grade) ate a bandeira, que fica a direita (corpo a partir de x=10).
  descriptor({id:'netlabel',nameKey:'editor.analog.netlabel',name:'Net label',netlist:{kind:'label',prefix:null,letter:null},
    ports:[port('p','p','l',0,0)],center:{x:0,y:0},
    symbol:{renderer:'spice-ts',symbol:'netlabel',width:60,height:20,shift:{x:0,y:0},extend:[[0,0,10,0]],body:{x1:10,y1:-8,x2:60,y2:8}},
    parameterSchema:{name:{type:'string',default:'NET',pattern:NODE_NAME_PATTERN},measureV:bool()},solver:sim(['dc','ac','tran'])}),
  // Math functions and Logic blocks (analog-blocks.js): one `E<nome> <saida> 0 VALUE={...}` card each; the inputs are only sensed.
  ...blockDescriptorSpecs().map(descriptor),
  // Latch and Flip-flop (analog-sequential.js): one `X<nome> <nos> EEVL_<tipo>_<hash>` instance of a generated `.subckt` (smooth gates + lag1 delays)
  ...sequentialDescriptorSpecs().map(descriptor),
  // Power converter controller (analog-power-controller.js): one `X<nome> <nos> EEVL_PWRCTRL_<tipo>_<hash>` instance of a generated averaged model
  descriptor(powerControllerDescriptorSpec()),
  // SPICE subcircuit (analog-subckt-block.js): black box of a `.subckt` of a library file; `X<nome> <nos> <subckt>` + `.include`
  descriptor(subcktBlockDescriptorSpec())
];
/** Ports of a component of descriptor `d` with parameters `params` (blocks: they depend on the number of inputs or the function). */
export const descriptorPortsOf=(d,params)=>typeof d?.portsFor==='function'?d.portsFor(params??{}):d.ports;

/** Geometria dos documentos de formato <= 2 (terminais curtos): ver migrateToCurrent em editor/document.js. */
const LEGACY_GEOMETRY=Object.freeze({2:Object.freeze({
  resistor:{shift:{x:10,y:0},ports:{a:{x:0,y:10},b:{x:40,y:10}}},
  vsource:{shift:{x:0,y:10},ports:{plus:{x:20,y:0},minus:{x:20,y:40}}},
  isource:{shift:{x:0,y:10},ports:{plus:{x:20,y:40},minus:{x:20,y:0}}},
  ground:{shift:{x:0,y:10},ports:{gnd:{x:10,y:0}}}
}),3:Object.freeze({
  netlabel:{shift:{x:10,y:0},ports:{p:{x:0,y:0}}}
})});

// Pinos de generated/*.json (refblocks; y PARA CIMA, unidades tscircuit, 2 casas). Conferidos por teste contra os arquivos.
export const TSCIRCUIT_PINS=Object.freeze({
  battery:{left1:[-0.5,0.03],right1:[0.5,0.03]},
  capacitor:{left1:[-0.3,0],right1:[0.3,0]},
  capacitor_polarized:{left1:[-0.3,0],right1:[0.3,0]},
  current_source:{left1:[-0.54,0.03],right1:[0.54,0.03]},
  diode:{left1:[-0.52,0.04],right1:[0.52,0.04]},
  fuse:{left1:[-0.53,0.04],right1:[0.53,0.04]},
  ground:{left1:[-0.29,0.01]},
  inductor:{left1:[-0.53,-0.02],right1:[0.53,-0.03]},
  led:{left1:[-0.54,0],right1:[0.54,0]},
  n_channel_e_mosfet_transistor:{top1:[0.3,0.55],bottom1:[0.31,-0.55],left1:[-0.42,-0.1]},
  njfet_transistor:{top1:[0.28,0.55],bottom1:[0.29,-0.55],left1:[-0.4,0]},
  npn_bipolar_transistor:{top1:[0.29,0.55],bottom1:[0.29,-0.55],left1:[-0.4,0]},
  opamp_no_power:{left1:[-0.57,0.18],left2:[-0.57,-0.09],right1:[0.43,0.04]},
  opamp_with_power:{left1:[-0.57,0.18],left2:[-0.57,-0.09],right1:[0.43,0.04],top2:[-0.1,0.44],bottom1:[-0.09,-0.34]},
  p_channel_e_mosfet_transistor:{top1:[0.3,0.55],bottom1:[0.31,-0.55],left1:[-0.42,-0.1]},
  pjfet_transistor:{top1:[0.28,0.55],bottom1:[0.29,-0.55],left1:[-0.4,0]},
  pnp_bipolar_transistor:{top1:[0.29,0.55],bottom1:[0.29,-0.55],left1:[-0.4,0]},
  potentiometer:{top1:[0,0.52],bottom1:[0,-0.52],left1:[-0.52,0],right1:[0.52,0]},
  resistor:{left1:[-0.47,0.04],right1:[0.47,0.04]},
  schottky_diode:{left1:[-0.52,0.04],right1:[0.52,0.04]},
  spdt_switch:{left1:[-0.37,0.03],right1:[0.37,-0.06],right3:[0.37,0.17]},
  spst_switch:{left1:[-0.12,-0.01],left2:[-0.38,0],right1:[0.12,-0.01],right2:[0.38,0]},
  vcc:{left1:[-0.23,0]},
  zener_diode:{left1:[-0.52,0.04],right1:[0.52,0.04]}
});
const VISUAL_LABEL={battery:'Battery',capacitor_polarized:'Polarized capacitor',fuse:'Fuse',led:'LED',
  njfet_transistor:'N-channel JFET',
  opamp_with_power:'Op-amp (with supply pins)',
  pjfet_transistor:'P-channel JFET',potentiometer:'Potentiometer',schottky_diode:'Schottky diode',
  spdt_switch:'SPDT switch',spst_switch:'SPST switch',vcc:'VCC rail',zener_diode:'Zener diode'};
// Entradas somente visuais: nao ha modelo no solver. A UI deve ocultar ou marcar (status 'visual-only').
// As funcoes dos pinos (coletor, porta, ...) nao foram verificadas; os ids sao os refblocks do tscircuit.
const VISUAL_ONLY=Object.freeze(Object.keys(VISUAL_LABEL).map(key=>{
  const ports=Object.entries(TSCIRCUIT_PINS[key]).map(([id,p])=>({id,kind:'electrical',domain:ANALOG_DOMAIN_ID,offset:fromTscircuitPin(p)}));
  return Object.freeze({
    id:key,domain:ANALOG_DOMAIN_ID,nameKey:'editor.analog.'+key,name:VISUAL_LABEL[key],status:'visual-only',simulatable:false,
    unsupportedReason:'no-solver-model',hiddenByDefault:true,netlist:null,
    ports:Object.freeze(ports.map(Object.freeze)),pivot:ports[0].offset,
    center:Object.freeze({x:Math.floor((Math.min(...ports.map(p=>p.offset.x))+Math.max(...ports.map(p=>p.offset.x)))/2/SNAP_GRID+0.5)*SNAP_GRID+0,y:Math.floor((Math.min(...ports.map(p=>p.offset.y))+Math.max(...ports.map(p=>p.offset.y)))/2/SNAP_GRID+0.5)*SNAP_GRID+0}),
    symbol:{renderer:'image',asset:key,width:null,height:null,y:'up-json'},parameterSchema:{},solver:null
  });
}));

// Text note (annotation): free text placed anywhere on the drawing, no pins, no model. Ignored by the netlist cards, saved as `* @note`.
const NOTE=Object.freeze({
  id:'note',domain:ANALOG_DOMAIN_ID,nameKey:'editor.analog.note',name:'Text',status:'annotation',simulatable:false,annotation:true,hiddenByDefault:true,
  netlist:Object.freeze({kind:'note',prefix:null,letter:null}),ports:Object.freeze([]),pivot:Object.freeze({x:0,y:0}),center:Object.freeze({x:0,y:0}),
  symbol:Object.freeze({renderer:'note',width:0,height:0}),parameterSchema:Object.freeze({...canvasNoteDescriptor.params,role:{type:'enum',options:['none','init','post'],default:'none',hidden:true,since:true}}),solver:null
});
export const NOTE_TYPE='note';
const DRAWING = Object.freeze({
  id:'drawing',domain:ANALOG_DOMAIN_ID,name:'Drawing',status:'annotation',simulatable:false,drawing:true,hiddenByDefault:true,
  netlist:Object.freeze({kind:'drawing',prefix:null,letter:null}),ports:[],center:{x:0,y:0},
  symbol:{renderer:'drawing'},parameterSchema:canvasDrawingDescriptor.params,solver:null
});
/** Types whose numeric fields may hold an EXPRESSION over the workspace variables (circuit-workspace.js). The diagram keeps the plain number (the
 *  last one the person typed); the expression is stored in the hidden string parameter `exprs` (JSON {param: 'text'}) and is evaluated when simulating. */
export const EXPR_TYPES=Object.freeze(['resistor','capacitor','inductor','vsource','isource']);
export const EXPRS_PARAM='exprs';
/** `exprs` text -> {param: 'expression'} (anything unreadable is ignored) and back ('' when empty; keys sorted so the saved text is stable). */
export function readExprs(raw){
  try{const o=JSON.parse(typeof raw==='string'&&raw?raw:'{}');return o&&typeof o==='object'&&!Array.isArray(o)?Object.fromEntries(Object.entries(o).filter(([,v])=>typeof v==='string'&&v.trim()!=='')):{};}catch{return {};}
}
export function writeExprs(o){const k=Object.keys(o??{}).sort();return k.length?JSON.stringify(Object.fromEntries(k.map(x=>[x,o[x]]))):'';}
/** Text that is not a number but could be an expression over workspace variables (`Rl/2`, `2*pi*f0*L`): an identifier, then only operators and calls. Whether it evaluates is decided when simulating. */
export const looksLikeExpression=text=>typeof text==='string'&&text.length<=200&&/(^|[^0-9A-Za-z_.])[A-Za-z_]\w*/.test(text)&&/^[A-Za-z0-9_+\-*/^().,\s]+$/.test(text);
const withExprs=d=>EXPR_TYPES.includes(d.id)?Object.freeze({...d,parameterSchema:Object.freeze({...d.parameterSchema,[EXPRS_PARAM]:Object.freeze({type:'string',default:'',optional:true,hidden:true,hiddenInspector:true,since:true})}),layoutParams:Object.freeze([...(d.layoutParams??[]),EXPRS_PARAM])}):d;
export const ANALOG_DESCRIPTORS=Object.freeze([...SIMULATABLE.map(withExprs),...VISUAL_ONLY,NOTE,DRAWING]);
const BY_ID=new Map(ANALOG_DESCRIPTORS.map(d=>[d.id,d]));
// With a model taken from the folder, the fields of the local model (FOLDER_MODEL[type].params: IS, N, BF, VTO, KP ...) are not shown or validated: the file holds them.
// W and L of the MOSFET, the probes and the symbol style stay. The values are kept in the component, so going back to a local level finds them.
for(const fm of Object.values(FOLDER_MODEL))for(const [id,m] of Object.entries(FOLDER_MODEL))if(m===fm)for(const k of fm.params){const spec=BY_ID.get(id)?.parameterSchema?.[k];if(spec)spec.hideWhen={key:fm.key,level:fm.level};}
export function getDescriptor(id){return BY_ID.get(id);}
export const simulatableTypes=()=>ANALOG_DESCRIPTORS.filter(d=>d.simulatable);
export const visualOnlyTypes=()=>ANALOG_DESCRIPTORS.filter(d=>!d.simulatable&&!d.annotation&&!d.drawing);
/** Caminho do recurso de imagem tscircuit (usar como <img>/resource; nunca markup inline). */
export function symbolImagePath(d){return d.symbol?.asset?TSCIRCUIT_DIR+d.symbol.asset+'.svg':null;}
export function symbolPinsPath(d){return d.symbol?.asset?TSCIRCUIT_DIR+'generated/'+d.symbol.asset+'.json':null;}
/** Valor de exibicao entregue a getSymbol do spice-ts (V muda de simbolo em AC/SIN). */
export function symbolDisplayValue(d,params={}){return d.symbol?.displayValueByMode?.[params.mode]??'';}

/* ---------------- parametros ---------------- */
/** Whether a parameter belongs to the current source mode or BJT model. */
export function isParameterActive(spec,values){
  return (!spec?.modes||spec.modes.includes(values.mode))
    &&(!spec?.bjtModel||spec.bjtModel===(values.bjtModel??EBERS_MOLL))
    &&(!spec?.excludeBjtModel||spec.excludeBjtModel!==(values.bjtModel??EBERS_MOLL))
    &&!(spec?.hideWhen&&values[spec.hideWhen.key]===spec.hideWhen.level)
    &&(!spec?.modelLevel||spec.modelLevel===values.modelLevel)
    &&(!spec?.excludeModelLevel||![].concat(spec.excludeModelLevel).includes(values.modelLevel))
    &&(!spec?.when||Object.entries(spec.when).every(([k,vs])=>vs.includes(values[k])));
}
/** Parametros padrao (somente os que tem default). */
export function defaultParams(typeId){
  const d=BY_ID.get(typeId);if(!d)throw new RangeError('Unknown type: '+typeId);
  return Object.fromEntries(Object.entries(d.parameterSchema).filter(([,s])=>s.default!==undefined).map(([k,s])=>[k,s.type==='pairs'?s.default.map(p=>[...p]):s.default]));
}
/**
 * Valida e normaliza parametros (numeros ou textos SPICE). Retorna {ok,errors:[{param,code}],values}; codigos:
 * unknown-param, invalid, range, enum, order, missing. Parametros de outros modos sao ignorados.
 */
export function validateParams(typeId,params={}){
  const d=BY_ID.get(typeId);if(!d)throw new RangeError('Unknown type: '+typeId);
  const errors=[],values={};
  const input={...defaultParams(typeId),...params};
  for(const k of Object.keys(params))if(!(k in d.parameterSchema))errors.push({param:k,code:'unknown-param'});
  if('mode' in d.parameterSchema){
    const m=input.mode;
    if(!d.parameterSchema.mode.values.includes(m))errors.push({param:'mode',code:'enum'});else values.mode=m;
  }
  for(const [k,s] of Object.entries(d.parameterSchema)){
    if(k==='mode'||!isParameterActive(s,input))continue;
    const raw=input[k];
    if(raw===undefined||raw===''||raw===null){if(!s.optional)errors.push({param:k,code:'missing'});continue;}
    if(s.type==='boolean'){if(typeof raw!=='boolean')errors.push({param:k,code:'invalid'});else values[k]=raw;continue;}
    if(s.type==='enum'){if(!s.values.includes(raw))errors.push({param:k,code:'enum'});else values[k]=raw;continue;}
    if(s.type==='string'){
      if(typeof raw!=='string'||(s.pattern&&!new RegExp(s.pattern).test(raw))||(s.validate&&!s.validate(raw)))errors.push({param:k,code:'invalid'});else values[k]=raw;
      continue;
    }
    if(s.type==='pairs'){
      let list=raw;
      if(typeof raw==='string'){const t=raw.trim().split(/[\s,;]+/);list=t.length%2===0?Array.from({length:t.length/2},(_,i)=>[t[2*i],t[2*i+1]]):null;}
      if(!Array.isArray(list)||list.length<s.minLength){errors.push({param:k,code:'invalid'});continue;}
      try{
        const pts=list.map(p=>{if(!Array.isArray(p)||p.length!==2)throw new Error('pair');return [parseSpiceNumber(p[0]),parseSpiceNumber(p[1])];});
        if(pts[0][0]<0||pts.some((p,i)=>i&&!(p[0]>pts[i-1][0])))errors.push({param:k,code:'order'});else values[k]=pts;
      }catch{errors.push({param:k,code:'invalid'});}
      continue;
    }
    let v;
    try{v=parseSpiceNumber(raw);}catch{errors.push({param:k,code:'invalid'});continue;}
    if(v<s.min||v>s.max)errors.push({param:k,code:'range'});else if(s.integer&&!Number.isInteger(v))errors.push({param:k,code:'invalid'});else values[k]=v;
  }
  // cross-field rules of a type (blocks: one sign per input, lo < hi, table, expression inputs): reported on the named parameter
  if(!errors.length&&typeof d.check==='function'){const e=d.check(input);if(e)errors.push({param:e.param??Object.keys(d.parameterSchema)[0],code:'invalid',message:e.message});}
  if(PERIODIC_MODES.includes(values.mode)&&!(values.freq>0)&&!errors.some(e=>e.param==='freq'))errors.push({param:'freq',code:'range'});
  // degraus: cada transicao termina antes de a seguinte comecar
  if(values.mode==='steps'&&values.steps&&values.trans!==undefined&&!errors.some(e=>e.param==='steps'||e.param==='trans')&&
    values.steps.some((p,i)=>i&&!(p[0]>values.steps[i-1][0]+values.trans)))errors.push({param:'steps',code:'order'});
  if(values.mode==='noise'&&values.dur>0&&values.ts>0&&!errors.some(e=>e.param==='dur'||e.param==='ts')&&values.dur/values.ts>NOISE_MAX_SAMPLES)errors.push({param:'dur',code:'range'});
  return {ok:errors.length===0,errors,values};
}

/* ---------------- netlist ---------------- */
const NAME_RE=/^[A-Za-z][A-Za-z0-9_.$:-]{0,63}$/;
/** Nome de elemento valido para o tipo: comeca pela letra do prefixo e nao usa o prefixo reservado R__. */
export function validDesignator(typeId,name){
  const d=BY_ID.get(typeId),p=d?.netlist?.prefix,alt=d?.netlist?.alt;   // alt: the other card letter of a controlled source (E/H, G/F)
  return Boolean(p)&&typeof name==='string'&&NAME_RE.test(name)&&(name.toUpperCase().startsWith(p)||(alt!==undefined&&name.toUpperCase().startsWith(alt)))&&!/^r__/i.test(name);
}
export function designator(typeId,index){
  const p=BY_ID.get(typeId)?.netlist?.prefix;
  if(!p||!Number.isSafeInteger(index)||index<0)throw new RangeError('Cannot build designator');
  return p+index;
}
const f=formatSpiceNumber;
/** Regra de nome de componente do editor: cartoes SPICE comecam pela letra do tipo (o solver deduz o elemento por ela). */
export function validateComponentName(typeId,name){
  const d=BY_ID.get(typeId);
  if(d?.netlist?.kind!=='card')return {ok:true};
  if(validDesignator(typeId,name))return {ok:true};
  return {ok:false,reason:`O nome de ${d.name} deve comecar por "${d.netlist.prefix}"${d.netlist.alt?` ou "${d.netlist.alt}"`:''} (${name}) e usar so letras, digitos e _.$:- (ate 64 caracteres).`};
}
/**
 * Degraus -> pontos do PWL: parte de (0,v0); para cada (t,nivel) segura o nivel anterior ate t e sobe/desce linearmente
 * ate o novo nivel em t+trans. Um degrau em t=0 comeca a transicao em 0.
 */
export function stepsToPoints(v0,steps,trans){
  const pts=[[0,v0]];let level=v0;
  for(const [t,l] of steps){
    if(t>pts[pts.length-1][0])pts.push([t,level]);
    pts.push([t+trans,l]);level=l;
  }
  return pts;
}
/** Ruido aleatorio -> pontos do PWL: amostras gaussianas (media vo, desvio sigma) a cada ts ate dur, geradas de `seed` (mulberry32 + Box-Muller): mesma semente, mesmo ruido. */
/** Quebra um cartao longo em linhas de continuacao `+` (o analisador limita cada linha fisica a 2048 caracteres). */
const wrapCard=(text,max=1200)=>{const out=[];let cur='';for(const w of text.split(' ')){if(cur&&cur.length+1+w.length>max){out.push(cur);cur='+';}cur+=(cur&&cur!=='+'?' ':cur==='+'?' ':'')+w;}out.push(cur);return out.join('\n');};
export const NOISE_MAX_SAMPLES=2000;
export function noiseToPoints({vo,sigma,ts,dur,seed}){
  let a=(Math.floor(seed)>>>0)||1;
  const rnd=()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
  const gauss=()=>Math.sqrt(-2*Math.log(1-rnd()))*Math.cos(2*Math.PI*rnd());
  const n=Math.min(NOISE_MAX_SAMPLES,Math.floor(dur/ts+1e-9))+1,pts=[];
  for(let k=0;k<n;k++)pts.push([k*ts,Number((vo+sigma*gauss()).toPrecision(6))]);
  return pts;
}
/** Inverso de stepsToPoints para um PWL lido do texto: {v0,steps} se os pontos tem exatamente essa forma (senao null). */
export function stepsFromPoints(points,trans){
  if(!Array.isArray(points)||points.length<2||!(trans>0))return null;
  const near=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(Math.abs(a),Math.abs(b),1e-30);
  const v0=points[0][1],steps=[];
  for(let i=0;i+1<points.length;i++){
    const [ta,va]=points[i],[tb,vb]=points[i+1];
    if(near(tb-ta,trans)&&!near(va,vb))steps.push([ta,vb]);
  }
  if(!steps.length)return null;
  const back=stepsToPoints(v0,steps,trans);
  if(back.length!==points.length||back.some((p,i)=>!near(p[0],points[i][0])||!near(p[1],points[i][1])))return null;
  return {v0,steps};
}
/**
 * Quadrada / triangular / dente de serra -> PULSE(v1 v2 td tr tf pw per). Amplitude va em torno do offset vo (va < 0 inverte);
 * as bordas "instantaneas" duram 0,1 % do periodo.
 */
export function periodicToPulse(kind,{vo,va,freq,td,duty=0.5}){
  const per=1/freq,edge=per*1e-3,base={v1:vo-va,v2:vo+va,td,per};
  if(kind==='triangle')return {...base,tr:per/2,tf:per/2,pw:0};
  if(kind==='sawtooth')return {...base,tr:per-edge,tf:edge,pw:0};
  return {...base,tr:edge,tf:edge,pw:Math.max(0,per*duty-edge)};
}
/** Inverso de periodicToPulse: parametros do modo `kind` se o PULSE tem exatamente essa forma (senao null). */
export function periodicFromPulse(kind,p){
  if(!(p.per>0))return null;
  const near=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(Math.abs(a),Math.abs(b),1e-30);
  const q={vo:(p.v1+p.v2)/2,va:(p.v2-p.v1)/2,freq:1/p.per,td:p.td};
  if(kind==='square')q.duty=(p.pw+p.tr)/p.per;
  const back=periodicToPulse(kind,q);
  return ['v1','v2','td','tr','tf','pw','per'].every(k=>near(back[k],p[k]))?q:null;
}
/** Pares (t, valor) de um parametro `pairs` como o documento o guarda (texto "t1 v1 t2 v2") ou como matriz; [] se nao for legivel (o desenho cai no generico). */
export function wavePairs(raw){
  let list=raw;
  if(typeof raw==='string'){const t=raw.trim().split(/[\s,;]+/).filter(Boolean);list=t.length%2===0?Array.from({length:t.length/2},(_,i)=>[t[2*i],t[2*i+1]]):[];}
  if(!Array.isArray(list))return [];
  try{return list.map(q=>{if(!Array.isArray(q)||q.length!==2)throw new Error('pair');return [parseSpiceNumber(q[0]),parseSpiceNumber(q[1])];});}catch{return [];}
}
/**
 * Forma de onda de uma fonte para o desenho do simbolo: {shape, falling}. shape: dc | sin | square | pulse | triangle |
 * sawtooth | step | stairs | pwl (e `ac`, senoide da varredura AC). `falling`: degrau/dente de serra que desce (o simbolo e espelhado na vertical).
 */
export function waveShape(p){
  switch(p.mode){
    case 'dc':return {shape:'dc',falling:false};
    case 'ac':return {shape:'ac',falling:false};
    case 'sin':return {shape:'sin',falling:false};
    case 'square':case 'triangle':return {shape:p.mode,falling:false};
    case 'sawtooth':return {shape:'sawtooth',falling:p.va<0};
    case 'noise':return {shape:'noise',falling:false};
    case 'steps':{
      const s=wavePairs(p.steps);if(!s.length)return {shape:'step',falling:false};
      return {shape:s.length>1?'stairs':'step',falling:s[s.length-1][1]<(p.v0??0)};
    }
    case 'pulse':{
      const {tr,tf,pw,per}=p;
      if(!(per>0))return {shape:'pulse',falling:false};
      if(pw<=0.02*per){
        if(tr>=0.4*per&&tf>=0.4*per)return {shape:'triangle',falling:false};
        if(tr>=0.9*per&&tf<=0.1*per)return {shape:'sawtooth',falling:false};
        if(tf>=0.9*per&&tr<=0.1*per)return {shape:'sawtooth',falling:true};
      }
      const duty=(pw+(tr+tf)/2)/per;
      if(tr<=0.1*per&&tf<=0.1*per&&duty>=0.3&&duty<=0.7)return {shape:'square',falling:false};
      return {shape:'pulse',falling:false};
    }
    case 'pwl':{
      const pts=wavePairs(p.points);
      if(pts.length<3)return {shape:'pwl',falling:false};
      const d=pts.slice(1).map((q,i)=>q[1]-pts[i][1]);
      const up=d.every(x=>x>=0),down=d.every(x=>x<=0),flat=d.some(x=>x===0);
      if((up||down)&&flat){
        const levels=new Set(pts.map(q=>q[1])).size;
        return {shape:levels>2?'stairs':'step',falling:down&&!up};
      }
      return {shape:'pwl',falling:false};
    }
    default:return {shape:'dc',falling:false};
  }
}
/**
 * Valor de uma fonte no instante t=0 (mesma regra do transiente, evalWaveform), usado pelo ponto de operação:
 * como no SPICE, uma fonte PULSE/SIN/PWL sem valor DC contribui com seu valor em t=0.
 */
function sourceValueAtZero(v){
  if(v.mode==='pulse')return evalWaveform({kind:'PULSE',v1:v.v1,v2:v.v2,td:v.td,tr:v.tr,tf:v.tf,pw:v.pw,per:v.per},0);
  if(v.mode==='sin')return evalWaveform({kind:'SIN',vo:v.vo,va:v.va,freq:v.freq,td:v.td,theta:v.theta,phase:v.phase},0);
  if(v.mode==='pwl')return evalWaveform({kind:'PWL',t:v.points.map(p=>p[0]),v:v.points.map(p=>p[1])},0);
  if(v.mode==='steps')return v.v0;
  if(v.mode==='noise')return noiseToPoints(v)[0][1];
  if(PERIODIC_MODES.includes(v.mode)){const q=periodicToPulse(v.mode,v);return evalWaveform({kind:'PULSE',v1:q.v1,v2:q.v2,td:q.td,tr:q.tr,tf:q.tf,pw:q.pw,per:q.per},0);}
  return v.dc;
}
/**
 * Linhas SPICE de um componente: [cartao, ...extras]. nodes na ordem das portas do tipo. Lanca RangeError se os
 * parametros forem invalidos. O diodo emite o cartao `.model <nome>_m D(IS= N=)` como linha extra; o MOSFET, `.model <nome>_m NMOS|PMOS(VTO= KP= LAMBDA=)`; o amp-op, `E<nome> out 0 inp inn <ganho>`; o BJT, `Q<nome> c b e <nome>_m` e `.model <nome>_m NPN|PNP(IS= BF= BR=)`.
 */
export function netlistLines(typeId,name,nodes,params={},{analysis,control}={}){
  const d=BY_ID.get(typeId);
  if(!d||!d.simulatable||d.netlist.kind!=='card')throw new RangeError('Type has no netlist card: '+typeId);
  if(!validDesignator(typeId,name))throw new RangeError('Invalid element name: '+name);
  if(!Array.isArray(nodes)||nodes.length!==descriptorPortsOf(d,{...defaultParams(typeId),...params}).length||nodes.some(n=>typeof n!=='string'||!/^[A-Za-z0-9_.$:-]{1,64}$/.test(n)))throw new TypeError('Invalid node list');
  const {ok,errors,values:v}=validateParams(typeId,params);
  if(!ok)throw new RangeError('Invalid parameters: '+errors.map(e=>e.param+':'+e.code).join(','));
  if(d.netlist.subckt)return isSubcktBlockType(typeId)?subcktBlockLines(name,nodes,v):isPowerControllerType(typeId)?powerControllerLines(name,nodes,v):sequentialLines(typeId,name,nodes,v);   // Latch / Flip-flop: X card + the generated .subckt text (written once)
  if(d.netlist.block)return [blockCard(typeId,name,nodes,v),...blockExtraLines(typeId,name,v)];   // Integrator y0: `.ic` on its state node
  if(d.id==='voltmeter')return voltmeterLines(name,nodes,v);
  if(d.id==='ammeter')return ammeterLines(name,nodes,v);
  if(d.netlist.controlled)return controlledLines(d,name,nodes,v,control);
  if(d.id==='opamp_no_power'&&OPAMP_RAIL_LEVELS.includes(v.modelLevel))return opampLines(name,nodes,v);
  if(d.id==='igbt'&&v.modelLevel==='detailed')return [`${opampCardName(name)} ${nodes.join(' ')} EEVL_IGBT3 Vth=${f(v.vth)} Kp=${f(v.kp)} Bf=${f(v.bf)} Cge=${f(v.cge)} Cgc=${f(v.cgc)} Cce=${f(v.cce)} Tt=${f(v.tt)}`,genericIcSubckt('EEVL_IGBT3')];
  if(d.id==='igbt')return [`${opampCardName(name)} ${nodes.join(' ')} EEVL_IGBT Vth=${f(v.vth)} Kp=${f(v.kp)} Bf=${f(v.bf)}`,genericIcSubckt('EEVL_IGBT')];
  if(d.netlist.letter==='M'&&v.modelLevel==='mos-level3'){   // level 3: one X instance of the detailed MOSFET subcircuit (parasitic capacitances, body diode with reverse recovery)
    const sub=d.netlist.model==='NMOS'?'EEVL_NMOS3':'EEVL_PMOS3';
    return [`${opampCardName(name)} ${nodes.join(' ')} ${sub} W=${f(v.w)} L=${f(v.l)} Vto=${f(v.vto)} Kp=${f(v.kp)} Lambda=${f(v.lambda)} Cgs=${f(v.cgs3)} Cgd=${f(v.cgd3)} Cds=${f(v.cds3)} Tt=${f(v.tt)}`,genericIcSubckt(sub)];
  }
  const head=d.netlist.groundMinus?`${name} ${nodes[0]} 0`:`${name} ${nodes.join(' ')}`;
  switch(d.netlist.letter){
    case 'R':if(d.netlist.meter)return [`${head} ${f(METER_RESISTANCE)}`];return [`${head} ${f(v.value)}`];
    case 'C':case 'L':return [`${head} ${f(v.value)}`+(v.ic!==undefined?` IC=${f(v.ic)}`:'')];
    case 'V':case 'I':
      if(d.netlist.meter)return [`${head} DC 0`];
      if(analysis==='op')return [`${head} DC ${f(sourceValueAtZero(v))}`];
      if(v.mode==='dc')return [`${head} DC ${f(v.dc)}`];
      if(v.mode==='ac')return [`${head} DC ${f(v.dc)} AC ${f(v.acMag)} ${f(v.acPhase)}`];
      if(v.mode==='pulse')return [`${head} PULSE(${['v1','v2','td','tr','tf','pw','per'].map(k=>f(v[k])).join(' ')})`];
      if(v.mode==='sin')return [`${head} SIN(${['vo','va','freq','td','theta','phase'].map(k=>f(v[k])).join(' ')})`];
      if(PERIODIC_MODES.includes(v.mode)){const q=periodicToPulse(v.mode,v);return [`${head} PULSE(${['v1','v2','td','tr','tf','pw','per'].map(k=>f(q[k])).join(' ')})`];}
      if(v.mode==='steps')return [`${head} PWL(${stepsToPoints(v.v0,v.steps,v.trans).flatMap(p=>p.map(f)).join(' ')})`];
      if(v.mode==='noise')return [wrapCard(`${head} PWL(${noiseToPoints(v).flatMap(p=>p.map(f)).join(' ')})`)];
      return [`${head} PWL(${v.points.flatMap(p=>p.map(f)).join(' ')})`];
    case 'D':{
      if(v.modelLevel==='ideal-diode')return [`${head} ${name}_m`,`.model ${name}_m D(EEVLSIMPLE=1 VF=0 RON=${f(IDEAL_DIODE_RON)}${vzText(v)})`];   // level 1: no forward voltage, no resistance (negligible RON)
      if(v.modelLevel==='simple-diode')return [`${head} ${name}_m`,`.model ${name}_m D(EEVLSIMPLE=1 VF=${f(v.vf)} RON=${f(v.ron)}${vzText(v)})`];
      if(v.modelLevel==='folder-diode')return folderCard(head,v,'','diode');
      const model=`${name}_m`;return [`${head} ${model}`,`.model ${model} D(IS=${f(v.is)} N=${f(v.n)}${extras(v,DIODE_EXTRA)})`];}
    case 'E':return [`${name} ${nodes[0]} 0 ${nodes[1]} ${nodes[2]} ${f(v.gain)}${v.modelLevel==='gbw-opamp'?` GBW=${f(v.gbw)}`:''}`];
    case 'K':{
      const N=transformerWindings(d.id),net=transformerNetwork(v,N),out=[],ends=[];
      for(let j=1;j<=N;j++){let a=nodes[2*j-2],b=nodes[2*j-1];if(N===2&&j===2&&v.invert)[a,b]=[b,a];ends.push([a,b]);}
      for(let i=1;i<=N;i++)for(let j=i+1;j<=N;j++)out.push(`${i===1&&j===2?name:`${name}_${i}${j}`} L${i}_${name} L${j}_${name} ${f(net.k(i,j))}`);
      net.coils.forEach((c,t)=>{
        const j=t+1,[a,b]=ends[t],inner=c.r>0?`${name}_i${j}`:a;
        out.push(`L${j}_${name} ${inner} ${b} ${f(c.l)}`);
        if(c.r>0)out.push(`R${j}_${name} ${a} ${inner} ${f(c.r)}`);
      });
      return out;
    }
    case 'M':{const model=`${name}_m`;if(v.modelLevel==='folder-mos')return folderCard(`${name} ${nodes[0]} ${nodes[1]} ${nodes[2]} ${nodes[2]}`,v,` W=${f(v.w)} L=${f(v.l)}`,'MOSFET');if(v.modelLevel==='fet-laboratory')return [`${name} ${nodes[0]} ${nodes[1]} ${nodes[2]} ${nodes[2]} ${model} W=${f(v.w)} L=${f(v.l)}`,
      `.model ${model} ${d.netlist.model}(EEVLLAB=1 LABVT=${f(v.labvt)} LABK=${f(v.labk)})`];return [`${name} ${nodes[0]} ${nodes[1]} ${nodes[2]} ${nodes[2]} ${model} W=${f(v.w)} L=${f(v.l)}`,
      `.model ${model} ${d.netlist.model}(VTO=${f(v.vto)} KP=${f(v.kp)} LAMBDA=${f(v.lambda)}${extras(v,MOS_EXTRA)})`];}
    case 'S':{
      const model=`${name}_m`,one=v.control==='pin'?[nodes[2],'0']:v.control==='name'?(control?.nodes??[v.signal,'0']):[nodes[2],nodes[3]];
      return [`${name} ${nodes[0]} ${nodes[1]} ${one[0]} ${one[1]} ${model}`,`.model ${model} SW(VT=${f(v.vt)} VH=${f(v.vh)} RON=${f(v.ron)} ROFF=${f(v.roff)})`];}
    case 'Q':{
      const model=`${name}_m`, gp=v.bjtModel===GUMMEL_POON;
      if(v.bjtModel==='folder-bjt')return folderCard(head,v,'','BJT');
      if(v.bjtModel==='laboratory')return [`${head} ${model}`,`.model ${model} ${d.netlist.model}(EEVLLAB=1 LABTEMP=${f(v.labtemp)} LABVA=${f(v.labva)} LABICBO=${f(v.labicbo)} IS=${f(v.is)} BF=${f(v.bf)} BR=${f(v.br)})`];
      const level=gp?'LEVEL=1 ':'';
      const fields=extras(v,gp?BJT_GP_EXTRA:BJT_CHARGE_EXTRA);
      return [`${head} ${model}`,`.model ${model} ${d.netlist.model}(${level}IS=${f(v.is)} BF=${f(v.bf)} BR=${f(v.br)}${fields})`];
    }
    default:throw new RangeError('Unsupported netlist letter');
  }
}

/**
 * Cards of a voltmeter: the reading resistor `R<nome> p n 1t` (grounded: `R<nome> p 0 1t`) and, when the meter gives a signal (circle + output,
 * amplifier, name, signs), `E<nome>_o <sinal> 0 <p> <n|0> 1`: an ideal VCVS of gain 1 whose output node is the measured voltage (the `out` node,
 * or the node named after the signal for name / signs). Nothing loads the circuit beyond the 1 TOhm reading resistor.
 */
function voltmeterLines(name,nodes,v){
  const t=voltmeterTraits(v),minus=t.grounded?'0':nodes[1],out=[`${name} ${nodes[0]} ${minus} ${f(METER_RESISTANCE)}`];
  const signal=t.output?nodes[nodes.length-1]:t.named?v.name:null;
  if(signal)out.push(`${voltmeterSignalCard(name)} ${signal} 0 ${nodes[0]} ${minus} 1`);
  return out;
}
/**
 * Card name of controlled source `name` written with SPICE letter `letter`: the id itself when it starts with that letter, otherwise the letter + the id
 * (E1 controlled by a current is written HE1; read back through its `* @kind E1 vcontrolled` line).
 */
export const controlledCardName=(name,letter)=>name[0].toUpperCase()===letter?name:letter+name;
/**
 * Default control of a controlled source when the caller gives none (netlistLines without a document): the `u` node (style pin) or the signal name
 * as a node (style name). Measurements I(X) / V(X) need the document (buildDocumentNetlist resolves them).
 */
function defaultControl(nodes,v){
  if(controlledStyle(v)==='pin')return {nodes:[nodes[2],'0']};
  const c=parseControlSignal(v.signal);
  if(c?.kind!=='signal')throw new RangeError(`Control signal ${v.signal} needs the document (component measurements)`);
  return {nodes:[c.name,'0']};
}
/**
 * Card of a controlled source: `E|G<nome> p n <c+> <c-> gain` for a voltage control, or `H|F<nome> p n <fonte> gain` when the control is the
 * current through a 0 V source (an ammeter `VAM..` or the series source `VIP_<X>` of a component whose current is measured). `control`:
 * {nodes:[c+, c-]} or {source}. Units: vcontrolled V/V (H: ohm, the meter gives 1 V per A), icontrolled A/V (F: A/A).
 */
/** Card + `.include` of a model taken from the project folder; the reference is validated (it goes into a netlist line). */
function folderCard(head,v,tail,what){
  if(!/^[^"\\/;$\x00-\x1f]+$/.test(v.libraryFile??'')||!/^[A-Za-z][A-Za-z0-9_]*$/.test(v.libraryModel??''))throw new RangeError(`Invalid ${what} library reference`);
  return [`${head} ${v.libraryModel}${tail}`,`.include "${v.libraryFile}"`];
}
function controlledLines(d,name,nodes,v,control){
  const ctl=control??defaultControl(nodes,v);
  if(ctl.source){
    const letter=d.netlist.alt;
    if(!/^v/i.test(ctl.source))throw new RangeError('The controlling source must be a V source');
    return [`${controlledCardName(name,letter)} ${nodes[0]} ${nodes[1]} ${ctl.source} ${f(v.gain)}`];
  }
  const [cp,cn]=ctl.nodes;
  if([cp,cn].some(x=>typeof x!=='string'||!/^[A-Za-z0-9_.$:-]{1,64}$/.test(x)))throw new TypeError('Invalid control node');
  return [`${controlledCardName(name,d.netlist.letter)} ${nodes[0]} ${nodes[1]} ${cp} ${cn} ${f(v.gain)}`];
}
/** Card name of the op-amp instance: X + the id (the id itself when it already starts with X). */
export const opampCardName=(name)=>name[0].toUpperCase()==='X'?name:'X'+name;
/**
 * Op-amp of level 1 (ideal) or 2 (basic): `X<nome> inp inn vcc vee out EEVL_OPAMP Aol= GBW= SR= Vsat= Rout=` plus the `.subckt` text (written once). Without the
 * supply pins the rails are the nodes vcc_<nome> / vee_<nome> driven by `V<nome>_vp` / `V<nome>_vn`. Level 1: Aol 1e6, GBW 1e9, no slew limit, Rout 1 mohm.
 */
export const OPAMP_IDEAL=Object.freeze({gain:1e6,gbw:1e9,rout:1e-3});
function opampLines(name,nodes,v){
  const pins=v.supply==='pins',ideal=v.modelLevel==='ideal-opamp',[out,inp,inn]=nodes;
  const vcc=pins?nodes[3]:`vcc_${name}`.replace(/[^A-Za-z0-9_.$:-]/g,'_'),vee=pins?nodes[4]:`vee_${name}`.replace(/[^A-Za-z0-9_.$:-]/g,'_');
  const aol=ideal?OPAMP_IDEAL.gain:v.gain,gbw=ideal?OPAMP_IDEAL.gbw:v.gbw,rout=ideal?OPAMP_IDEAL.rout:v.rout;
  const det=v.modelLevel==='detailed-opamp';
  const lines=det
    ?[`${opampCardName(name)} ${inp} ${inn} ${vcc} ${vee} ${out} EEVL_OPAMP3 Aol=${f(aol)} GBW=${f(gbw)} SR=${f(v.sr)} Vsat=0 Rout=${f(rout)} Vos=${f(v.vos)} Ib=${f(v.ib)} Rin=${f(v.rin)} CMRR=${f(v.cmrr)}`,genericIcSubckt('EEVL_OPAMP3')]
    :[`${opampCardName(name)} ${inp} ${inn} ${vcc} ${vee} ${out} EEVL_OPAMP Aol=${f(aol)} GBW=${f(gbw)} SR=1e12 Vsat=0 Rout=${f(rout)}`,genericIcSubckt('EEVL_OPAMP')];
  if(!pins)lines.push(`V${name}_vp ${vcc} 0 DC ${f(v.vplus)}`,`V${name}_vn ${vee} 0 DC ${f(v.vminus)}`);
  return lines;
}
/** Name of the signal card of voltmeter `name` (E + name + `_o`): read back by the netlist parser. */
export const voltmeterSignalCard=(name)=>`E${name}_o`;
/**
 * Cards of an ammeter: the 0 V source `VAM<nome> p n DC 0` (its branch current is the reading: it enters p and leaves through n) and, when the
 * meter gives a signal (circle + output, hall, arrow), `H<nome>_o <sinal> 0 VAM<nome> 1`: an ideal CCVS of 1 ohm whose output node carries the
 * measured current as 1 V per A (the `out` node, or the node named after the signal for a named arrow / hall). The signal node is a signal,
 * not a power node: the source is ideal and nothing loads the circuit.
 */
function ammeterLines(name,nodes,v){
  const t=ammeterTraits(v),out=[`${name} ${nodes[0]} ${nodes[1]} DC 0`];
  const signal=t.named?v.name:t.output?nodes[2]:null;
  if(signal)out.push(`${ammeterSignalCard(name)} ${signal} 0 ${name} 1`);
  return out;
}
/** Name of the signal card of ammeter `name` (H + name + `_o`): read back by the netlist parser and by meter-signals.js. */
export const ammeterSignalCard=(name)=>`H${name}_o`;
// Parametros de capacitancia do modelo: so entram no `.model` quando diferem do padrao (netlists antigas ficam iguais).
const vzText=(v)=>v.vz>0?` VZ=${formatSpiceNumber(v.vz)}`:'';   // reverse breakdown (Zener) of the piecewise diode
const DIODE_EXTRA=Object.freeze([['CJO','cjo',0],['VJ','vj',1],['M','m',0.5],['TT','tt',0],['BV','bv',0],['IBV','ibv',1e-3]]);
const MOS_EXTRA=Object.freeze([['CGS','cgs',0],['CGD','cgd',0]]);
const BJT_CHARGE_EXTRA=Object.freeze([['CJE','cje',0],['VJE','vje',0.75],['MJE','mje',0.33],['CJC','cjc',0],['VJC','vjc',0.75],['MJC','mjc',0.33],['CJS','cjs',0],['VJS','vjs',0.75],['MJS','mjs',0.33],['TF','tf',0],['TR','tr',0]]);
const BJT_GP_EXTRA=Object.freeze([...BJT_GP_PARAMETERS.map(k=>[k.toUpperCase(),k,0]),...BJT_CHARGE_EXTRA]);
function extras(v,list){return list.filter(([,k,d])=>v[k]!==undefined&&v[k]!==d).map(([K,k])=>` ${K}=${formatSpiceNumber(v[k])}`).join('');}

/** Regras de conexao do contrato: eletrica<->eletrica no mesmo dominio. */
export function connectionRules(a,b){
  if(a?.kind!=='electrical'||b?.kind!=='electrical')return {ok:false,reason:'kind-mismatch'};
  if(a.domain!==b.domain)return {ok:false,reason:'domain-mismatch'};
  return {ok:true};
}

/**
 * Documento -> netlist. Redes por uniao das conexoes; portas de simbolos de terra pertencem ao no 0.
 * Componentes visual-only geram diagnostico `unsupported-component` e sao omitidos. Portas soltas viram nos
 * unicos `nc_<componente>_<porta>` com diagnostico. Retorna {text,diagnostics:[{code,component?,port?}]}.
 */
function buildLegacyNetlist(doc,title,opts={}){
  const diagnostics=[],parent=new Map();
  const find=k=>{let r=k;while(parent.get(r)!==r)r=parent.get(r);while(parent.get(k)!==r){const n=parent.get(k);parent.set(k,r);k=n;}return r;};
  const key=(c,p)=>c+'\u0000'+p;
  const comps=doc.components;
  const portsOfComp=c=>{try{return descriptorPortsOf(BY_ID.get(c.type),c.params);}catch{return BY_ID.get(c.type).ports;}};
  for(const c of comps){const d=BY_ID.get(c.type);if(d)for(const p of portsOfComp(c))parent.set(key(c.id,p.id),key(c.id,p.id));}
  const names=new Map();
  for(const net of doc.connections??[]){
    const ends=net.ends.filter(e=>parent.has(key(e.component,e.port)));
    if(ends.length!==net.ends.length)diagnostics.push({code:'unknown-port',net:net.id});
    for(let i=1;i<ends.length;i++)parent.set(find(key(ends[i].component,ends[i].port)),find(key(ends[0].component,ends[0].port)));
    if(net.name&&ends.length)names.set(find(key(ends[0].component,ends[0].port)),net.name);
  }
  const groundRoots=new Set();
  for(const c of comps)if(BY_ID.get(c.type)?.netlist?.kind==='ground')for(const p of BY_ID.get(c.type).ports)groundRoots.add(find(key(c.id,p.id)));
  const label=new Map();let auto=0;
  const node=(c,p)=>{
    const r=find(key(c.id,p.id));
    if(groundRoots.has(r))return '0';
    if(!label.has(r)){
      const given=names.get(r);
      label.set(r,given&&/^[A-Za-z0-9_.$:-]{1,64}$/.test(given)&&given!=='0'?given.toLowerCase():'n'+(++auto));
    }
    return label.get(r);
  };
  const lines=[title.replace(/[\r\n]+/g,' ')],extra=[];
  for(const c of comps){
    const d=BY_ID.get(c.type);
    if(!d){diagnostics.push({code:'unknown-type',component:c.id});continue;}
    if(!d.simulatable){diagnostics.push({code:'unsupported-component',component:c.id});continue;}
    if(d.netlist.kind==='ground'||d.netlist.kind==='label')continue;
    const used=new Set((doc.connections??[]).flatMap(n=>n.ends.filter(e=>e.component===c.id).map(e=>e.port)));
    const nodes=portsOfComp(c).map(p=>{
      if(!used.has(p.id)){diagnostics.push({code:'floating-port',component:c.id,port:p.id});return `nc_${c.id}_${p.id}`.replace(/[^A-Za-z0-9_.$:-]/g,'_');}
      return node(c,p);
    });
    try{const [card,...more]=netlistLines(c.type,c.id,nodes,c.params,opts);lines.push(card);extra.push(...more);}
    catch(e){diagnostics.push({code:'invalid-component',component:c.id,message:e.message});}
  }
  return {text:[...lines,...extra,'.end',''].join('\n'),diagnostics};
}

/** Erro explicito do netlist de documento: `code` estavel e `component` (id) quando aplicavel. */
const NETLIST_ERROR=Symbol.for('eevl.editor.NetlistError');
export class NetlistError extends Error{
  static [Symbol.hasInstance](x){return x?.[NETLIST_ERROR]===true;}
  constructor(code,message,component){super(message);Object.defineProperty(this,NETLIST_ERROR,{value:true});this.name='NetlistError';this.code=code;if(component!==undefined)this.component=component;}
}
const isDocument=doc=>typeof doc?.nets==='function'&&doc.state&&Array.isArray(doc.state.components);
/**
 * Netlist de um documento real do editor (createDocument de editor/document.js): componentes em doc.state.components,
 * redes derivadas por doc.nets(). Portas de simbolos de terra -> no "0". Demais redes: N001, N002... na ordem da
 * primeira aparicao (ordem dos componentes emitidos, depois ordem das portas do tipo); depende so do estado, entao
 * e identico apos ida e volta em JSON. Portas sem fio: no unico `nc_<componente>_<porta>` com diagnostico.
 * Lanca NetlistError (code unsupported-component | unknown-type | invalid-component) citando o componente.
 */
/**
 * Coupled inductors that replace a transformer: [{params}] for `count` inductors (L_j of the coupled form, common k, polarity dots as the symbol had them).
 * Inductor j lists the later ones as its partners, so every pair is declared once; windings the transformer did not have get the first one's inductance.
 */
function splitTransformer(params,N,count,preset){
  const v=params.mode==='leakage'?{...params,...transformerToCoupled(params,N)}:params;
  if(preset==='choke'&&count===2)   // common-mode choke: two windings lying horizontally, one above the other, the Z between them
    return [0,1].map(t=>({value:v['l'+(t+1)]??v.l1,k:v.k,form:params.mode==='leakage'?'leakage':'coupled',showDots:params.showDots!==false,showFar:false,linkStyle:'z',rotation:90,mirror:t===1,offset:{x:0,y:80*t},...(t===0?{partnerIndexes:[1]}:{})}));
  return Array.from({length:count},(_,t)=>({value:v['l'+(t+1)]??v.l1,k:v.k,form:params.mode==='leakage'?'leakage':'coupled',showDots:params.showDots!==false,showFar:false,partnerIndexes:Array.from({length:count-t-1},(__,u)=>t+u+1)}));
}
/**
 * A group of coupled inductors seen as the transformer of the same number of windings (same fields, same two forms): the L of each inductor and the shared k
 * are the coupled form; the leakage form (lm, ll_j, n_j) is computed from them, so switching form fills the other one at once. The series resistances of the
 * leakage form do not exist in separate inductors (r_j = 0). Returns the parameters of that transformer.
 */
function groupToVirtual(members){
  const N=members.length,v={mode:members[0].form==='leakage'?'leakage':'coupled',showDots:members[0].showDots!==false,k:members[0].k};
  if(N===2){v.invert=false;v.core=members[0].linkStyle==='z'?'z':'bars';}
  members.forEach((m,t)=>{v['l'+(t+1)]=m.value;v['r'+(t+1)]=0;});
  return {...v,mut:mutualOf(v.k,v.l1,v.l2),...transformerToLeakage(v,N)};
}
/** Inverse: [{value,k,form}] of each inductor from the (possibly leakage-form) parameters of the equivalent transformer. */
function groupFromVirtual(v,N){
  const c=v.mode==='leakage'?transformerToCoupled(v,N):v;
  return Array.from({length:N},(_,t)=>({value:c['l'+(t+1)],k:c.k,form:v.mode==='leakage'?'leakage':'coupled'}));
}
/** Names listed in the `partner` field of a coupled inductor (separated by spaces or commas). */
export const partnerNames=(text)=>String(text??'').split(/[\s,;]+/).filter(Boolean);
/** Pares acoplados dos indutores acoplados de uma lista de componentes: [{a,b,k}] (a vem antes de b na ordem do documento; k do primeiro que declara o par). */
export function couplingPairs(comps){
  const by=new Map(comps.filter(c=>c.type==='cinductor').map(c=>[c.id.toLowerCase(),c])),pos=new Map(comps.map((c,i)=>[c.id,i])),seen=new Set(),out=[];
  for(const c of comps){
    if(c.type!=='cinductor')continue;
    for(const name of partnerNames(c.params.partner)){
      const o=by.get(name.toLowerCase());
      if(!o||o===c)continue;
      const [a,b]=pos.get(c.id)<pos.get(o.id)?[c,o]:[o,c],key=a.id+'\u0000'+b.id;
      if(seen.has(key))continue;
      seen.add(key);out.push({a:a.id,b:b.id,k:c.params.k});
    }
  }
  return out;
}
function buildDocumentNetlist(doc,title,opts={}){
  const diagnostics=[],comps=doc.state.components,nets=doc.nets();
  const netIndex=new Map();                                     // "comp\0porta" -> rede
  for(const n of nets)for(const p of n.ports)netIndex.set(p.componentId+'\u0000'+p.portId,n);
  const isGroundType=t=>BY_ID.get(t)?.netlist?.kind==='ground';
  const groundNets=new Set();
  for(const c of comps)if(isGroundType(c.type))for(const p of BY_ID.get(c.type).ports){const n=netIndex.get(c.id+'\u0000'+p.id);if(n)groundNets.add(n);}
  // Rotulos de rede: o nome da rede e o do primeiro rotulo (ordem dos componentes); '0' = terra.
  const label=new Map(),reserved=new Set();
  const order=new Map(comps.map((c,i)=>[c.id,i]));
  for(const c of comps)if(BY_ID.get(c.type)?.netlist?.kind==='label'&&typeof c.params?.name==='string')reserved.add(c.params.name.toLowerCase()); // floating labels too: auto names never collide
  // Named meters (voltmeter name / signs, ammeter arrow / named hall) act as automatic net labels: their signal name is a node of the netlist
  // (the E / H card of the meter drives it) and every net label with that name (without case, as the labels) is that node, so another component
  // is drawn connected to the signal through a label of the meter's name; a named Hall's `out` net is that node too. Collisions are errors:
  // two meters with one name, a name equal to a component id, the signal's net with a label of another name, on ground, or on the meter's own
  // measured pins. Automatic node names never take a signal name.
  const signalNames=new Map(),meterNet=new Map(),off=new Set(comps.filter(c=>c.disabled===true).map(c=>c.id));   // off: disabled components (document.js), out of the circuit
  const ids=new Map(comps.map(c=>[c.id.toLowerCase(),c.id]));
  const ERR=(c,m)=>new NetlistError('duplicate-signal',`Componente ${c.id}: ${m}`,c.id);
  for(const c of off.size?[...comps].sort((a,b)=>off.has(a.id)-off.has(b.id)):comps){   // a disabled meter gives its name up to one in the circuit
    if(!((c.type==='voltmeter'&&voltmeterTraits(c.params).named)||(c.type==='ammeter'&&ammeterTraits(c.params).named))||typeof c.params.name!=='string'||!c.params.name)continue;
    const name=c.params.name,k=name.toLowerCase();
    if(off.has(c.id)&&signalNames.has(k))continue;
    if(signalNames.has(k))throw ERR(c,`o sinal "${name}" ja e o nome do medidor ${signalNames.get(k)}; cada sinal precisa de um nome proprio.`);
    if(ids.has(k))throw ERR(c,`o sinal "${name}" tem o nome do componente ${ids.get(k)}; escolha outro nome.`);
    signalNames.set(k,c.id);
    const own=c.type==='ammeter'?netIndex.get(c.id+'\u0000out'):undefined;
    const reach=new Set(nets.filter(n=>n.labels?.some(l=>l.name.toLowerCase()===k)));
    if(own)reach.add(own);
    for(const n of reach){
      const other=(n.labels??[]).find(l=>l.name.toLowerCase()!==k);
      if(other)throw ERR(c,`o sinal "${name}" do medidor esta numa rede com o rotulo "${other.name}"; use o mesmo nome ou retire o rotulo.`);
      if(groundNets.has(n))throw ERR(c,`o sinal "${name}" do medidor esta ligado a terra.`);
      if(n.ports.some(p=>p.componentId===c.id&&p.portId!=='out'))throw ERR(c,`o sinal "${name}" do medidor esta ligado aos proprios terminais de medicao.`);
      if(meterNet.has(n))throw ERR(c,`o sinal "${name}" do medidor esta na mesma rede do sinal do medidor ${meterNet.get(n).id}.`);
      meterNet.set(n,c);
    }
  }
  for(const k of signalNames.keys())reserved.add(k);
  for(const n of nets){
    if(meterNet.has(n)){label.set(n,meterNet.get(n).params.name);continue;}
    if(!n.labels?.length)continue;
    const ls=[...n.labels].sort((a,b)=>order.get(a.componentId)-order.get(b.componentId));
    const distinct=[...new Set(ls.map(l=>l.name.toLowerCase()))];
    if(distinct.length>1)diagnostics.push({code:'label-conflict',net:n.id,labels:[...new Set(ls.map(l=>l.name))],used:distinct.includes('0')?'0':ls[0].name});
    if(distinct.includes('0'))groundNets.add(n);
    else{label.set(n,ls[0].name);reserved.add(ls[0].name.toLowerCase());}
    if(distinct.includes('gnd'))diagnostics.push({code:'label-looks-like-ground',net:n.id,hint:'Use o rotulo "0" para terra; "gnd" e um no comum.'});
  }
  let auto=0;
  const autoName=()=>{let name;do name='N'+String(++auto).padStart(3,'0');while(reserved.has(name.toLowerCase()));return name;};
  const lines=[title.replace(/[\r\n]+/g,' ')],extra=[],probes=[];
  const nodeOf=(n)=>groundNets.has(n)?'0':label.get(n);
  // the names a control can read: the nodes, and the signals of the meters in the circuit. The name of a disabled meter is only kept for its drawing.
  const offMeterNet=n=>meterNet.has(n)&&off.has(meterNet.get(n).id)&&!n.labels?.length;
  const knownSignals=()=>new Set([...[...label].filter(([n])=>!offMeterNet(n)).map(([,x])=>x),...[...signalNames].filter(([,id])=>!off.has(id)).map(([k])=>k)].map(x=>String(x).toLowerCase()));
  // Controlled sources written with a measurement I(X) need the 0 V source in series with X (the probe of `measureI`) even when the figures do not
  // ask for probes: it is the controlling branch of the F / H card. measured: id (lower case) -> {plus, minus, source?} of the two-terminal components.
  const needCurrent=new Set(),measured=new Map(),deferred=[],deferredOff=[],offCards=[];
  for(const c of comps)if(!off.has(c.id)&&BY_ID.get(c.type)?.netlist?.controlled&&controlledStyle(c.params)==='name'){const k=parseControlSignal(c.params.signal);if(k?.kind==='current')needCurrent.add(k.component.toLowerCase());}
  for(const c of comps){
    const d=BY_ID.get(c.type);
    if(!d)throw new NetlistError('unknown-type',`Componente ${c.id}: tipo "${c.type}" nao pertence ao dominio analogico.`,c.id);
    if(d.annotation||d.drawing)continue;
    if(!d.simulatable)throw new NetlistError('unsupported-component',`Componente ${c.id} (${c.type}) e apenas visual e nao tem modelo no solver; remova-o antes de gerar o netlist.`,c.id);
    if(d.netlist.kind==='ground')continue;
    const isOff=off.has(c.id),from=[lines.length,extra.length,probes.length,diagnostics.length];
    if(d.netlist.kind==='label'){
      const n=netIndex.get(c.id+'\u0000'+d.ports[0].id);
      if(!n)diagnostics.push({code:'floating-label',component:c.id});
      else if(opts.probes&&c.params?.measureV){if(!groundNets.has(n)&&!label.has(n))label.set(n,autoName());probes.push({id:`V(${nodeOf(n)})`,kind:'volt',plus:nodeOf(n).toLowerCase(),minus:'0',component:c.id});}
      continue;
    }
    let ports;
    try{ports=descriptorPortsOf(d,c.params);}catch(e){throw new NetlistError('invalid-component',`Componente ${c.id} (${c.type}): ${e.message}`,c.id);}
    const nodes=ports.map(p=>{
      const n=netIndex.get(c.id+'\u0000'+p.id);
      if(!n){if(!(d.netlist.meter&&p.id==='out'))diagnostics.push({code:'floating-port',component:c.id,port:p.id});return `nc_${c.id}_${p.id}`.replace(/[^A-Za-z0-9_.$:-]/g,'_');}   // a signal output needs no load
      if(groundNets.has(n))return '0';
      if(!label.has(n))label.set(n,autoName());
      return label.get(n);
    });
    if(!d.netlist.meter&&!d.netlist.controlled&&nodes.length===2){
      // V(id) = tensao entre os terminais (1o terminal e o positivo); I(id) = corrente do 1o para o 2o terminal, lida numa fonte de 0 V em serie
      const m={plus:nodes[0],minus:nodes[1],voltage:c.params?.measureV===true};
      if(opts.probes&&c.params?.measureV)probes.push({id:`V(${c.id})`,kind:'volt',plus:nodes[0].toLowerCase(),minus:nodes[1].toLowerCase(),component:c.id});
      if(c.params?.measureI&&(opts.probes||needCurrent.has(c.id.toLowerCase()))){
        const src=`VIP_${c.id}`,mid=`ip_${c.id}`.replace(/[^A-Za-z0-9_.$:-]/g,'_');
        if(opts.probes)probes.push({id:`I(${c.id})`,kind:'amp',source:src,component:c.id});
        extra.push(`${src} ${nodes[0]} ${mid} DC 0`);nodes[0]=mid;m.source=src;
      }
      measured.set(c.id.toLowerCase(),m);
    }
    if(d.netlist.controlled||(c.type==='switch'&&c.params?.control==='name')){   // the switch with its signal written inside is resolved like a controlled source
      try{validateParamsOrThrow(c.type,c.params);}catch(e){throw new NetlistError('invalid-component',`Componente ${c.id} (${c.type}): ${e.message}`,c.id);}
      if(isOff){extra.length=from[1];probes.length=from[2];diagnostics.length=from[3];deferredOff.push({c,d,nodes});continue;}
      deferred.push({c,d,nodes,at:lines.length});lines.push(null);continue;
    }
    try{const [card,...more]=netlistLines(c.type,c.id,nodes,c.params,opts);lines.push(card);extra.push(...more);}
    catch(e){throw new NetlistError('invalid-component',`Componente ${c.id} (${c.type}): ${e.message}`,c.id);}
    if(isOff){   // disabled: its nodes keep their names, its cards leave the circuit
      offCards.push(...lines.splice(from[0]),...extra.splice(from[1]));probes.length=from[2];diagnostics.length=from[3];measured.delete(c.id.toLowerCase());
    }
  }
  if(deferred.length)resolveControlledSources(deferred,{lines,extra,measured,ids,off,known:knownSignals(),opts});
  if(opts.layout)for(const x of deferredOff)offCards.push(...disabledControlledCards(x,{lines,extra,measured,ids,off,known:knownSignals(),opts}));
  const offIds=new Set([...off].map(x=>x.toLowerCase()));
  for(const p of couplingPairs(comps))(offIds.has(p.a.toLowerCase())||offIds.has(p.b.toLowerCase())?offCards:extra).push(`K${p.a}_${p.b} ${p.a} ${p.b} ${f(p.k)}`);
  // in the text of the editor, the cards of what is disabled are comments (`* @off <card>`): any SPICE leaves them out, and the editor reads them back
  const offLines=opts.layout?offCards.filter(Boolean).flatMap(x=>/^\./.test(x)?(extra.push(x),[]):String(x).replace(/\n\+\s*/g,' ').split('\n').map(y=>'* @off '+y)):[];
  const tail=opts.layout&&!opts.analysis?[...analysisLines(doc.state.meta?.analysis),...layoutLines(doc)]:[];
  const includes=new Set(),uniqueExtra=extra.filter(line=>{if(!/^\.(include|subckt)\s/i.test(line))return true;const key=line.toLowerCase();if(includes.has(key))return false;includes.add(key);return true;});   // one .include per file, one generated .subckt per parameter set
  const text=[...lines,...uniqueExtra,...offLines,...tail,'.end',''].join('\n');
  // Nodes without a DC path to ground (dc-path.js): a voltmeter's 1 TOhm does not count, or a broken wire would read ~1e9 V instead of being
  // reported. Unconnected ports (nc_*) already have their own diagnostic. The nets / wires let the editor point at the node in the drawing.
  const meterCards=comps.filter(c=>BY_ID.get(c.type)?.netlist?.meter==='volt').map(c=>c.id);
  const loose=nodesWithoutDcPath(text,{ignore:meterCards}).filter(x=>!/^nc_/i.test(x));
  if(loose.length){
    const netOfNode=new Map([...label].map(([n,name])=>[String(name).toLowerCase(),n]));
    const found=loose.map(x=>netOfNode.get(x.toLowerCase())).filter(Boolean);
    diagnostics.push({code:'no-dc-path',nodes:loose,nets:found.map(n=>n.id),wires:found.flatMap(n=>n.wires??[])});
  }
  return {text,diagnostics,...(opts.probes?{probes}:{})};
}
/** Cards of a disabled controlled source, only to be kept in the text: when its control cannot be resolved, it stands on a node of its own. */
function disabledControlledCards({c,nodes},ctx){
  const lines=[...ctx.lines,null],extra=[...ctx.extra];
  try{resolveControlledSources([{c,nodes,at:lines.length-1}],{...ctx,lines,extra});return [lines.at(-1),...extra.slice(ctx.extra.length)];}
  catch{
    const s=c.type==='switch'?{kind:'signal',name:String(c.params.signal??'')}:controlledStyle(c.params)==='pin'?{kind:'signal',name:nodes[2]}:parseControlSignal(c.params.signal);
    return netlistLines(c.type,c.id,nodes,c.params,{analysis:ctx.opts.analysis,control:{nodes:[s?.kind==='signal'&&s.name?s.name:`nc_${c.id}_u`,'0']}});
  }
}
const validateParamsOrThrow=(type,params)=>{const r=validateParams(type,params);if(!r.ok)throw new RangeError(r.errors[0]?.message??('Invalid parameters: '+r.errors.map(e=>e.param+':'+e.code).join(',')));return r.values;};
/**
 * Cards of the controlled sources of a document (decisions of docs/METERS-CONTROLLED-SOURCES-HANDOFF.md): the control is ALWAYS a node voltage
 * referred to ground: the node of the pin `u` or the signal written inside (a named meter, a net label), or a measurement of a component with
 * that measurement turned on (V(X): the voltage across X; I(X): the current through X, read by its series 0 V source). When that node is the
 * output of an ammeter (meter-signals.js currentMeterOf on the cards already written) or the signal is I(X), the source is written as `H` / `F`
 * straight on the 0 V source that measures the current: same numbers as current -> 1 V/A node -> E / G, without the extra conversion.
 * Fills the reserved slots of `lines`. Throws NetlistError with a stable code: missing-control, unknown-signal, invalid-control, duplicate-card.
 */
function resolveControlledSources(deferred,{lines,extra,measured,ids,off=new Set(),known,opts}){
  const text=[...lines.filter(x=>x!==null),...extra].join('\n'),cards=new Set(lines.filter(x=>x!==null).map(x=>x.split(/\s+/)[0].toLowerCase()));
  for(const {c,d,nodes,at} of deferred){
    const E=(code,msg)=>new NetlistError(code,`Componente ${c.id}: ${msg}`,c.id);
    let control;
    if(c.type==='switch'){   // control signal written beside the switch: a signal name (a named meter or a net label), referred to ground
      const sig=String(c.params.signal??'');
      if(!sig)throw E('missing-control','escreva o sinal de controle da chave (nome de um medidor ou de um rotulo de rede).');
      if(!known.has(sig.toLowerCase()))throw E('unknown-signal',`o sinal "${sig}" nao existe no circuito: use o nome de um medidor ou de um rotulo de rede.`);
      let card;
      try{card=netlistLines(c.type,c.id,nodes,c.params,{analysis:opts.analysis,control:{nodes:[sig,'0']}});}
      catch(e){throw E('invalid-component',e.message);}
      const head=card[0].split(/\s+/)[0].toLowerCase();
      if(cards.has(head)||(head!==c.id.toLowerCase()&&ids.has(head)))throw E('duplicate-card',`o cartao ${card[0].split(/\s+/)[0]} coincide com o nome de outro componente; renomeie ${c.id}.`);
      cards.add(head);lines[at]=card[0];extra.push(...card.slice(1));
      continue;
    }
    if(controlledStyle(c.params)==='pin'){
      if(nodes[2].startsWith('nc_'))throw E('missing-control','o pino de controle (u) nao esta ligado; ligue-o a um sinal (medidor, rotulo) ou escreva o sinal dentro da fonte.');
      control={nodes:[nodes[2],'0']};
    }else{
      const s=parseControlSignal(c.params.signal);
      if(s.kind==='signal'){
        if(!known.has(s.name.toLowerCase()))throw E('unknown-signal',`o sinal "${s.name}" nao existe no circuito: use o nome de um medidor ou de um rotulo de rede, ou I(componente) / V(componente).`);
        control={nodes:[s.name,'0']};
      }else{
        const k=s.component.toLowerCase(),m=measured.get(k),real=ids.get(k);
        if(real&&off.has(real))throw E('invalid-control',`o sinal ${c.params.signal} cita o componente ${real}, que esta desabilitado.`);
        if(!real)throw E('invalid-control',`o sinal ${c.params.signal} cita o componente ${s.component}, que nao existe.`);
        if(s.kind==='current'){
          if(!m?.source)throw E('invalid-control',`o sinal I(${real}) exige a medida de corrente de ${real} ativada (propriedades de ${real}).`);
          control={source:m.source};
        }else{
          if(!m?.voltage)throw E('invalid-control',`o sinal V(${real}) exige a medida de tensao de ${real} ativada (propriedades de ${real}).`);
          control={nodes:[m.plus,m.minus]};
        }
      }
    }
    if(control.nodes&&control.nodes[1]==='0'&&control.nodes[0]!=='0'){const am=currentMeterOf(control.nodes[0],text);if(am)control={source:am};}
    let card;
    try{card=netlistLines(c.type,c.id,nodes,c.params,{analysis:opts.analysis,control})[0];}
    catch(e){throw E('invalid-component',e.message);}
    const head=card.split(/\s+/)[0].toLowerCase();
    if(cards.has(head)||(head!==c.id.toLowerCase()&&ids.has(head)))throw E('duplicate-card',`o cartao ${card.split(/\s+/)[0]} coincide com o nome de outro componente; renomeie ${c.id}.`);
    cards.add(head);lines[at]=card;
  }
}
/**
 * Netlist SPICE. Aceita (a) documento real do editor (ver buildDocumentNetlist; lanca para componentes visual-only) ou
 * (b) grafo simples {components:[{id,type,params}],connections:[{id,ends:[{component,port}],name?}]} (modo tolerante:
 * visual-only viram diagnostico `unsupported-component` e sao omitidos). Retorna {text,diagnostics}.
 */
/**
 * opts.analysis: undefined (netlist completa) ou 'op' (ponto de operação: fontes PULSE/SIN/PWL viram `DC <valor em t=0>`,
 * fontes AC mantêm só o DC), aceita pelos solvers DC.
 */
/**
 * opts.layout (documentos do editor): acrescenta, antes de `.end`, as linhas de analise guardadas em meta.analysis
 * (.op/.ac/.tran) e os comentarios estruturados `* @pos|@label|@ground|@display|@params|@junction|@wire` (ver
 * analog-sync.js e docs/VISUAL-EDITOR.md secao 4). Continua SPICE valido; ignorado quando `analysis` e dado.
 * Titulo: opts.title, senao meta.title, senao 'EEVL analog netlist'.
 */
export const DEFAULT_TITLE='EEVL analog netlist';
/** The same document with plain numbers in place of some fields: `values` = {'R1.value': 2000}. Connectivity is unchanged, so the document's own methods still apply. */
function withValues(doc,values){
  const by=new Map();
  for(const [key,v] of Object.entries(values)){const i=key.lastIndexOf('.'),id=key.slice(0,i);if(!by.has(id))by.set(id,{});by.get(id)[key.slice(i+1)]=v;}
  const components=doc.state.components.map(c=>by.has(c.id)?{...c,params:{...c.params,...by.get(c.id)}}:c);
  return Object.create(doc,{state:{value:{...doc.state,components},enumerable:true}});
}
export function buildNetlist(doc,{title,analysis,layout=false,probes=false,values}={}){
  if(values&&isDocument(doc)&&Object.keys(values).length)doc=withValues(doc,values);
  const opts={analysis,layout:layout===true,probes:probes===true};
  title??=(isDocument(doc)?doc.state.meta?.title:undefined)??DEFAULT_TITLE;
  return isDocument(doc)?buildDocumentNetlist(doc,title,opts):buildLegacyNetlist(doc,title,opts);
}

/* ---------------- contrato DomainPackage de editor/document.js (types) ---------------- */
// document.js e o contrato canonico: types:{tipo:{prefix,label,ports,params}} com params number|integer|string|boolean|enum,
// default obrigatorio. Mapeamentos: enum.values->options; parametro opcional (ic) -> string, '' = ausente; pairs (PWL) -> texto
// "t1 v1 t2 v2"; os campos modes/optional/pairs ficam no parameterSchema nativo (usado por validateParams/netlistLines).
const ID_PREFIX={ground:'GND',netlabel:'LBL',note:'TXT'};
const VISUAL_PREFIX='X';
const fmtPairs=pts=>pts.flatMap(p=>p.map(f)).join(' ');
function contractParam(spec){
  const extra={...(spec.unique?{unique:true}:{}),...(typeof spec.suggest==='function'?{suggest:spec.suggest}:{}),...(spec.step!==undefined?{step:spec.step}:{}),...(spec.when?{when:spec.when}:{}),...(spec.sameSymbol?{sameSymbol:spec.sameSymbol}:{}),...(spec.hiddenInspector?{hidden:true}:{})};
  return {...contractParamBase(spec),...extra};
}
function contractParamBase(spec){
  if(spec.type==='enum')return {type:'enum',options:[...spec.values],default:spec.default};
  if(spec.type==='pairs')return {type:'string',default:fmtPairs(spec.default)};
  if(spec.type==='string')return {type:'string',default:spec.default,...(typeof spec.validate==='function'?{validate:spec.validate}:{})};
  if(spec.type==='boolean')return {type:'boolean',default:spec.default};
  if(spec.optional&&spec.default===undefined)return {type:'string',default:''};
  const out={type:spec.integer?'integer':'number',default:spec.default};
  for(const k of ['unit','min','max'])if(spec[k]!==undefined)out[k]=spec[k];
  return out;
}
const contractPort=p=>({id:p.id,kind:p.kind,domain:p.domain,offset:{...p.offset},...(p.side?{side:p.side}:{}),...(p.label?{label:p.label}:{})});
function contractType(d){
  if(d.annotation)return {...canvasNoteDescriptor,params:{...canvasNoteDescriptor.params,...(d.parameterSchema.role?{role:d.parameterSchema.role}:{})},pivot:{x:0,y:0}};   // Spice: `role` marks the initial / final script
  if(d.drawing)return canvasDrawingDescriptor;
  const out={
    prefix:d.simulatable?(d.netlist.prefix??ID_PREFIX[d.id]??d.id.toUpperCase()):d.annotation?ID_PREFIX[d.id]:VISUAL_PREFIX,
    label:d.name,
    ports:typeof d.portsFor==='function'?(params)=>d.portsFor(params).map(contractPort):d.ports.map(contractPort),
    params:Object.fromEntries(Object.entries(d.parameterSchema).map(([k,s])=>[k,{...contractParam(s),...(s.since?{since:true}:{})}])),   // since: added after documents existed (older files get the default)
    pivot:{...d.center}
  };
  if(d.netlist?.kind==='label')out.netLabel={param:'name',caseSensitive:false,pattern:NODE_NAME_PATTERN};
  if(!d.simulatable){out.status=d.status;out.hiddenByDefault=d.hiddenByDefault===true;}
  else if(d.hiddenByDefault)out.hiddenByDefault=true;
  if(d.variants)out.variants=d.variants;
  if(typeof d.derive==='function')out.derive=d.derive;
  if(typeof d.check==='function')out.check=d.check;   // cross-field rules (blocks), run by the inspector before Apply
  if(d.category)out.category=d.category;               // palette group (Math functions, Logic)
  if(d.link)out.link=d.link;
  if(d.annotation)out.annotation=true;
  if(d.modeGroups)out.modeGroups=d.modeGroups;         // waveform icons of the sources (inspector grid + sub-buttons)
  if(d.netlist?.meter==='volt')out.across=true;        // voltmeter: a wire under it stays between its pins (joinPortsToWires)
  return out;
}

/** Pacote no formato DomainPackage (docs/VISUAL-EDITOR.md, secao 3). `parse(text,{previousDoc?,registry?})`: ver analog-sync.js. */
export const analogDomain=Object.freeze({
  id:ANALOG_DOMAIN_ID,
  symbols:Object.freeze(Object.fromEntries(ANALOG_DESCRIPTORS.map(d=>[d.id,{ports:d.ports,draw:symbolImagePath(d)}]))),
  parameterSchema:Object.freeze(Object.fromEntries(ANALOG_DESCRIPTORS.map(d=>[d.id,d.parameterSchema]))),
  connectionRules,
  validateComponentName,
  legacy:LEGACY_GEOMETRY,
  serialize:doc=>buildNetlist(doc).text,
  parse:(text,opts)=>parseNetlistText(text,opts),
  descriptors:ANALOG_DESCRIPTORS,
  types:Object.freeze(Object.fromEntries(ANALOG_DESCRIPTORS.map(d=>[d.id,contractType(d)])))
});
