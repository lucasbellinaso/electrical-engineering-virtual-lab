// Pacote de dominio analogico para o editor visual generico (docs/VISUAL-EDITOR.md, secao 3).
// EXPERIMENTAL: sem consumidor no aplicativo e sem dependencia do nucleo do editor. Segue o contrato
// DomainPackage (symbols, parameterSchema, connectionRules, serialize) para encaixe futuro.
// Sem DOM, sem eval/Function. Numeros SPICE: o analisador e o do solver vendorizado (parseNumber).
import {parseNumber} from '../../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {DIODE_DEFAULTS} from '../../circuits/diode-model.js';
import {evalWaveform} from '../../circuits/linear-transient.js';
import {layoutLines, analysisLines, parseNetlistText} from './analog-sync.js?v=1.1.113';

export const ANALOG_DOMAIN_ID='analog';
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
const SCALES=[[1e12,'t'],[1e9,'g'],[1e6,'meg'],[1e3,'k'],[1,''],[1e-3,'m'],[1e-6,'u'],[1e-9,'n'],[1e-12,'p'],[1e-15,'f']];
/** Erro relativo maximo aceito entre v e parseSpiceNumber(formatSpiceNumber(v)): o analisador do solver usa pow10 e nao e exato (ex.: 0.3 -> 0.30000000000000004). */
export const SPICE_FORMAT_RELTOL=1e-14;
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
const WAVE_MODES=['dc','ac','pulse','sin','pwl'];
function sourceSchema(unit,dcDefault){
  const big=1e9;
  return {
    mode:{type:'enum',values:WAVE_MODES,default:'dc'},
    dc:num({unit,min:-big,max:big,default:dcDefault,modes:['dc','ac']}),
    acMag:num({unit,min:0,max:big,default:1,modes:['ac']}),
    acPhase:num({unit:'deg',min:-360,max:360,default:0,modes:['ac']}),
    v1:num({unit,min:-big,max:big,default:0,modes:['pulse']}),
    v2:num({unit,min:-big,max:big,default:1,modes:['pulse']}),
    td:num({unit:'s',min:0,max:1e6,default:0,modes:['pulse','sin']}),
    tr:num({unit:'s',min:0,max:1e6,default:1e-6,modes:['pulse']}),
    tf:num({unit:'s',min:0,max:1e6,default:1e-6,modes:['pulse']}),
    pw:num({unit:'s',min:0,max:1e6,default:5e-4,modes:['pulse']}),
    per:num({unit:'s',min:1e-15,max:1e6,default:1e-3,modes:['pulse']}),
    vo:num({unit,min:-big,max:big,default:0,modes:['sin']}),
    va:num({unit,min:-big,max:big,default:1,modes:['sin']}),
    freq:num({unit:'Hz',min:0,max:1e12,default:1e3,modes:['sin']}),
    theta:num({unit:'1/s',min:0,max:1e12,default:0,modes:['sin']}),
    phase:num({unit:'deg',min:-360,max:360,default:0,modes:['sin']}),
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
export const VGND_STYLES=Object.freeze(['tee','circle']);
/** Resistencia do voltimetro ideal (ohm). */
export const METER_RESISTANCE=1e12;
const NODE_NAME_PATTERN='^[A-Za-z0-9_.$:-]{1,64}$';

function descriptor(d){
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
    parameterSchema:{value:num({unit:'ohm',min:1e-6,max:1e12,default:1e3})},solver:sim(['dc','ac','tran'])}),
  descriptor({id:'capacitor',nameKey:'editor.analog.capacitor',name:'Capacitor',netlist:{kind:'card',prefix:'C',letter:'C'},
    ports:two('a','b',40),symbol:{renderer:'spice-ts',type:'C',horizontal:true,width:40,height:20,asset:'capacitor',shift:{x:0,y:0},extend:[],body:{x1:17.5,y1:1,x2:22.5,y2:19}},
    parameterSchema:{value:num({unit:'F',min:1e-15,max:1e3,default:1e-5}),ic:num({unit:'V',min:-1e9,max:1e9,optional:true})},solver:sim(['dc','ac','tran'])}),
  descriptor({id:'inductor',nameKey:'editor.analog.inductor',name:'Inductor',netlist:{kind:'card',prefix:'L',letter:'L'},
    ports:two('a','b',60),symbol:{renderer:'spice-ts',type:'L',horizontal:true,width:60,height:20,asset:'inductor',shift:{x:0,y:0},extend:[],body:{x1:10,y1:5,x2:50,y2:15}},
    parameterSchema:{value:num({unit:'H',min:1e-12,max:1e3,default:1e-3}),ic:num({unit:'A',min:-1e9,max:1e9,optional:true})},solver:sim(['dc','ac','tran'])}),
  descriptor({id:'vsource',nameKey:'editor.analog.vsource',name:'Voltage source',netlist:{kind:'card',prefix:'V',letter:'V'},
    // SPICE: V n+ n-. O simbolo spice-ts assume o terminal positivo no pino 0 (topo).
    ports:[port('plus','+','t',20,0),port('minus','-','b',20,60)],
    symbol:{renderer:'spice-ts',type:'V',horizontal:false,width:40,height:60,displayValueByMode:{ac:'AC',sin:'SIN'},shift:{x:0,y:10},extend:[[20,0,20,10],[20,50,20,60]],body:{x1:5,y1:15,x2:35,y2:45}},
    parameterSchema:sourceSchema('V',12),solver:sim(['dc','ac','tran'])}),
  descriptor({id:'isource',nameKey:'editor.analog.isource',name:'Current source',netlist:{kind:'card',prefix:'I',letter:'I'},
    // SPICE: I n+ n-; a corrente flui de n+ para n- DENTRO da fonte (stampDCCurrent). A seta do simbolo spice-ts aponta
    // para cima (pino 0), logo n+ fica embaixo (pino 1) e n- no topo, para a seta coincidir com a convencao.
    ports:[port('plus','+','b',20,60),port('minus','-','t',20,0)],
    symbol:{renderer:'spice-ts',type:'I',horizontal:false,width:40,height:60,asset:'current_source',shift:{x:0,y:10},extend:[[20,0,20,10],[20,50,20,60]],body:{x1:5,y1:15,x2:35,y2:45},
      note:'arrow-points-to-pin0'},
    parameterSchema:sourceSchema('A',1e-3),solver:sim(['dc','ac','tran'])}),
  descriptor({id:'diode',nameKey:'editor.analog.diode',name:'Diode',netlist:{kind:'card',prefix:'D',letter:'D',model:'D'},
    ports:[port('anode','A','l',0,10),port('cathode','K','r',30,10)],
    symbol:{renderer:'spice-ts',type:'D',horizontal:true,width:30,height:20,asset:'diode',shift:{x:0,y:0},extend:[],body:{x1:9,y1:3,x2:21,y2:17}},
    parameterSchema:{is:num({unit:'A',min:1e-30,max:1e-3,default:DIODE_DEFAULTS.Is}),n:num({unit:'',min:0.1,max:10,default:DIODE_DEFAULTS.n}),
      cjo:num({unit:'F',min:0,max:1,default:0}),vj:num({unit:'V',min:0.01,max:10,default:1}),m:num({unit:'',min:0.01,max:0.99,default:0.5}),tt:num({unit:'s',min:0,max:1,default:0})},
    solver:sim(['dc','ac','tran'])}),
  // Amp-op ideal de tres terminais (saida referida ao terra, sem alimentacao): VCVS de ganho finito `gain`,
  // cartao `E<nome> out 0 inp inn <gain>` (SPICE valido em qualquer simulador). Simbolo tscircuit opamp_no_power, pinos
  // identificados pelo desenho: left1 = entrada "+" (superior), left2 = entrada "-" (inferior), right1 = saida.
  descriptor({id:'opamp_no_power',nameKey:'editor.analog.opamp',name:'Op-amp (ideal)',netlist:{kind:'card',prefix:'E',letter:'E'},
    ports:[port('right1','out','r',40,0),port('left1','+','l',-40,-10),port('left2','-','l',-40,10)],center:{x:0,y:0},
    symbol:{renderer:'vector',vector:'opamp_no_power',bbox:{x:-40,y:-20,w:80,h:40}},
    parameterSchema:{gain:num({unit:'',min:1,max:1e12,default:1e6})},solver:sim(['dc','ac','tran'])}),
  // MOSFET nivel 1 (Shichman-Hodges), 3 terminais: o substrato fica ligado a fonte (cartao `M d g s s modelo W= L=`). Pinos do
  // simbolo tscircuit: top1 = dreno, left1 = porta, bottom1 = fonte (o terminal de baixo traz a seta do substrato). So ponto de operacao.
  ...[['n_channel_e_mosfet_transistor','NMOS','N-channel MOSFET',1,100e-6],['p_channel_e_mosfet_transistor','PMOS','P-channel MOSFET',-1,50e-6]].map(([id,model,name,vto,kp])=>
    descriptor({id,nameKey:'editor.analog.'+(model==='NMOS'?'nmos':'pmos'),name,netlist:{kind:'card',prefix:'M',letter:'M',model},
      ports:[port('top1','D','t',0,-30),port('left1','G','l',-30,0),port('bottom1','S','b',0,20)],center:{x:-10,y:0},
      symbol:{renderer:'vector',vector:id,bbox:{x:-30,y:-30,w:40,h:50}},
      parameterSchema:{w:num({unit:'m',min:1e-9,max:1,default:20e-6}),l:num({unit:'m',min:1e-9,max:1,default:2e-6}),
        vto:num({unit:'V',min:-100,max:100,default:vto}),kp:num({unit:'A/V^2',min:1e-9,max:100,default:kp}),lambda:num({unit:'1/V',min:0,max:10,default:0}),
        cgs:num({unit:'F',min:0,max:1,default:0}),cgd:num({unit:'F',min:0,max:1,default:0})},
      solver:sim(['dc','ac','tran'])})),
  // BJT Ebers-Moll (transporte), 3 terminais: cartao `Q c b e <nome>_m` e `.model <nome>_m NPN|PNP(IS= BF= BR=)`; sem efeito Early,
  // resistencias ou capacitancias. Pinos do simbolo tscircuit (verificados no desenho): top1 = coletor, left1 = base, bottom1 = emissor
  // (o terminal de baixo traz a seta). So ponto de operacao.
  ...[['npn_bipolar_transistor','NPN','NPN BJT'],['pnp_bipolar_transistor','PNP','PNP BJT']].map(([id,model,name])=>
    descriptor({id,nameKey:'editor.analog.'+model.toLowerCase(),name,netlist:{kind:'card',prefix:'Q',letter:'Q',model},
      ports:[port('top1','C','t',0,-20),port('left1','B','l',-30,0),port('bottom1','E','b',0,20)],center:{x:-10,y:0},
      symbol:{renderer:'vector',vector:id,bbox:{x:-30,y:-20,w:40,h:40}},
      parameterSchema:{is:num({unit:'A',min:1e-30,max:1,default:1e-14}),bf:num({unit:'',min:0.1,max:1e6,default:100}),br:num({unit:'',min:0.01,max:1e6,default:1}),
        cje:num({unit:'F',min:0,max:1,default:0}),vje:num({unit:'V',min:0.01,max:10,default:0.75}),mje:num({unit:'',min:0.01,max:0.99,default:0.33}),cjc:num({unit:'F',min:0,max:1,default:0}),vjc:num({unit:'V',min:0.01,max:10,default:0.75}),mjc:num({unit:'',min:0.01,max:0.99,default:0.33}),tf:num({unit:'s',min:0,max:1,default:0}),tr:num({unit:'s',min:0,max:1,default:0})},
      solver:sim(['dc','ac','tran'])})),
  // Fonte de tensao aterrada ("Grounded DC"): um unico terminal, o outro lado e o terra. Cartao `V<nome> <no> 0 ...`; a figura (T ou bolinha) e o parametro `style`.
  descriptor({id:'vgnd',nameKey:'editor.analog.vgnd',name:'Grounded DC',netlist:{kind:'card',prefix:'V',letter:'V',groundMinus:true,tag:true},
    ports:[port('p','+','b',10,30)],center:{x:10,y:20},
    symbol:{renderer:'vgnd',width:20,height:30},
    parameterSchema:{...sourceSchema('V',12),style:{type:'enum',values:VGND_STYLES,default:'tee'}},fixedLabel:true,solver:sim(['dc','ac','tran'])}),
  // Medidores (estilo PSIM). Saem como cartoes SPICE comuns: o amperimetro e uma fonte de 0 V em serie (`V.. a b DC 0`, corrente de + para -);
  // os voltimetros sao uma resistencia ideal de 1 TOhm (`R.. a b 1t`; o de "terra" liga o segundo no ao no 0). `* @kind` guarda o tipo no layout.
  // O terminal + (lead vermelho) e o primeiro pino; a leitura aparece no simbolo (ponto de operacao) ou no grafico (AC/transiente).
  descriptor({id:'voltmeter',nameKey:'editor.analog.voltmeter',name:'Voltmeter',netlist:{kind:'card',prefix:'RVM',letter:'R',meter:'volt',tag:true},
    ports:[port('plus','+','t',20,0),port('minus','-','b',20,60)],center:{x:20,y:30},
    symbol:{renderer:'meter',letter:'V',width:40,height:60},parameterSchema:{},fixedLabel:true,solver:sim(['dc','ac','tran'])}),
  descriptor({id:'vprobe',nameKey:'editor.analog.vprobe',name:'Voltmeter to ground',netlist:{kind:'card',prefix:'RVP',letter:'R',meter:'volt',groundMinus:true,tag:true},
    ports:[port('p','+','t',20,0)],center:{x:20,y:20},
    symbol:{renderer:'meter',letter:'V',width:40,height:40,single:true},parameterSchema:{},fixedLabel:true,solver:sim(['dc','ac','tran'])}),
  descriptor({id:'ammeter',nameKey:'editor.analog.ammeter',name:'Ammeter',netlist:{kind:'card',prefix:'VAM',letter:'V',meter:'amp',tag:true},
    ports:[port('plus','+','l',0,10),port('minus','-','r',60,10)],center:{x:30,y:10},
    symbol:{renderer:'meter',letter:'A',width:60,height:20,horizontal:true},parameterSchema:{},fixedLabel:true,solver:sim(['dc','ac','tran'])}),
  // Rotulo de rede: uma porta, sem cartao SPICE. Rotulos de mesmo nome (sem distinguir maiusculas, como os nos do solver)
  // formam uma unica rede, mesmo sem fio entre eles. Nome '0' = terra. Pino em (0,0); terminal de 10 px (uma grade) ate a bandeira, que fica a direita (corpo a partir de x=10).
  descriptor({id:'netlabel',nameKey:'editor.analog.netlabel',name:'Net label',netlist:{kind:'label',prefix:null,letter:null},
    ports:[port('p','p','l',0,0)],center:{x:0,y:0},
    symbol:{renderer:'spice-ts',symbol:'netlabel',width:60,height:20,shift:{x:0,y:0},extend:[[0,0,10,0]],body:{x1:10,y1:-8,x2:60,y2:8}},
    parameterSchema:{name:{type:'string',default:'NET',pattern:NODE_NAME_PATTERN}},solver:sim(['dc','ac','tran'])})
];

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
  symbol:Object.freeze({renderer:'note',width:0,height:0}),parameterSchema:{text:{type:'string',default:'Text'},size:num({min:8,max:96,default:16})},solver:null
});
export const NOTE_TYPE='note';
export const ANALOG_DESCRIPTORS=Object.freeze([...SIMULATABLE,...VISUAL_ONLY,NOTE]);
const BY_ID=new Map(ANALOG_DESCRIPTORS.map(d=>[d.id,d]));
export function getDescriptor(id){return BY_ID.get(id);}
export const simulatableTypes=()=>ANALOG_DESCRIPTORS.filter(d=>d.simulatable);
export const visualOnlyTypes=()=>ANALOG_DESCRIPTORS.filter(d=>!d.simulatable&&!d.annotation);
/** Caminho do recurso de imagem tscircuit (usar como <img>/resource; nunca markup inline). */
export function symbolImagePath(d){return d.symbol?.asset?TSCIRCUIT_DIR+d.symbol.asset+'.svg':null;}
export function symbolPinsPath(d){return d.symbol?.asset?TSCIRCUIT_DIR+'generated/'+d.symbol.asset+'.json':null;}
/** Valor de exibicao entregue a getSymbol do spice-ts (V muda de simbolo em AC/SIN). */
export function symbolDisplayValue(d,params={}){return d.symbol?.displayValueByMode?.[params.mode]??'';}

/* ---------------- parametros ---------------- */
const isActive=(spec,values)=>!spec.modes||spec.modes.includes(values.mode);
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
    if(k==='mode'||!isActive(s,values))continue;
    const raw=input[k];
    if(raw===undefined||raw===''||raw===null){if(!s.optional)errors.push({param:k,code:'missing'});continue;}
    if(s.type==='enum'){if(!s.values.includes(raw))errors.push({param:k,code:'enum'});else values[k]=raw;continue;}
    if(s.type==='string'){
      if(typeof raw!=='string'||(s.pattern&&!new RegExp(s.pattern).test(raw)))errors.push({param:k,code:'invalid'});else values[k]=raw;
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
    if(v<s.min||v>s.max)errors.push({param:k,code:'range'});else values[k]=v;
  }
  return {ok:errors.length===0,errors,values};
}

/* ---------------- netlist ---------------- */
const NAME_RE=/^[A-Za-z][A-Za-z0-9_.$:-]{0,63}$/;
/** Nome de elemento valido para o tipo: comeca pela letra do prefixo e nao usa o prefixo reservado R__. */
export function validDesignator(typeId,name){
  const d=BY_ID.get(typeId),p=d?.netlist?.prefix;
  return Boolean(p)&&typeof name==='string'&&NAME_RE.test(name)&&name.toUpperCase().startsWith(p)&&!/^r__/i.test(name);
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
  return {ok:false,reason:`O nome de ${d.name} deve comecar por "${d.netlist.prefix}" (${name}) e usar so letras, digitos e _.$:- (ate 64 caracteres).`};
}
/**
 * Valor de uma fonte no instante t=0 (mesma regra do transiente, evalWaveform), usado pelo ponto de operação:
 * como no SPICE, uma fonte PULSE/SIN/PWL sem valor DC contribui com seu valor em t=0.
 */
function sourceValueAtZero(v){
  if(v.mode==='pulse')return evalWaveform({kind:'PULSE',v1:v.v1,v2:v.v2,td:v.td,tr:v.tr,tf:v.tf,pw:v.pw,per:v.per},0);
  if(v.mode==='sin')return evalWaveform({kind:'SIN',vo:v.vo,va:v.va,freq:v.freq,td:v.td,theta:v.theta,phase:v.phase},0);
  if(v.mode==='pwl')return evalWaveform({kind:'PWL',t:v.points.map(p=>p[0]),v:v.points.map(p=>p[1])},0);
  return v.dc;
}
/**
 * Linhas SPICE de um componente: [cartao, ...extras]. nodes na ordem das portas do tipo. Lanca RangeError se os
 * parametros forem invalidos. O diodo emite o cartao `.model <nome>_m D(IS= N=)` como linha extra; o MOSFET, `.model <nome>_m NMOS|PMOS(VTO= KP= LAMBDA=)`; o amp-op, `E<nome> out 0 inp inn <ganho>`; o BJT, `Q<nome> c b e <nome>_m` e `.model <nome>_m NPN|PNP(IS= BF= BR=)`.
 */
export function netlistLines(typeId,name,nodes,params={},{analysis}={}){
  const d=BY_ID.get(typeId);
  if(!d||!d.simulatable||d.netlist.kind!=='card')throw new RangeError('Type has no netlist card: '+typeId);
  if(!validDesignator(typeId,name))throw new RangeError('Invalid element name: '+name);
  if(!Array.isArray(nodes)||nodes.length!==d.ports.length||nodes.some(n=>typeof n!=='string'||!/^[A-Za-z0-9_.$:-]{1,64}$/.test(n)))throw new TypeError('Invalid node list');
  const {ok,errors,values:v}=validateParams(typeId,params);
  if(!ok)throw new RangeError('Invalid parameters: '+errors.map(e=>e.param+':'+e.code).join(','));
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
      return [`${head} PWL(${v.points.flatMap(p=>p.map(f)).join(' ')})`];
    case 'D':{const model=`${name}_m`;return [`${head} ${model}`,`.model ${model} D(IS=${f(v.is)} N=${f(v.n)}${extras(v,DIODE_EXTRA)})`];}
    case 'E':return [`${name} ${nodes[0]} 0 ${nodes[1]} ${nodes[2]} ${f(v.gain)}`];
    case 'M':{const model=`${name}_m`;return [`${name} ${nodes[0]} ${nodes[1]} ${nodes[2]} ${nodes[2]} ${model} W=${f(v.w)} L=${f(v.l)}`,
      `.model ${model} ${d.netlist.model}(VTO=${f(v.vto)} KP=${f(v.kp)} LAMBDA=${f(v.lambda)}${extras(v,MOS_EXTRA)})`];}
    case 'Q':{const model=`${name}_m`;return [`${name} ${nodes[0]} ${nodes[1]} ${nodes[2]} ${model}`,
      `.model ${model} ${d.netlist.model}(IS=${f(v.is)} BF=${f(v.bf)} BR=${f(v.br)}${extras(v,BJT_EXTRA)})`];}
    default:throw new RangeError('Unsupported netlist letter');
  }
}

// Parametros de capacitancia do modelo: so entram no `.model` quando diferem do padrao (netlists antigas ficam iguais).
const DIODE_EXTRA=Object.freeze([['CJO','cjo',0],['VJ','vj',1],['M','m',0.5],['TT','tt',0]]);
const MOS_EXTRA=Object.freeze([['CGS','cgs',0],['CGD','cgd',0]]);
const BJT_EXTRA=Object.freeze([['CJE','cje',0],['VJE','vje',0.75],['MJE','mje',0.33],['CJC','cjc',0],['VJC','vjc',0.75],['MJC','mjc',0.33],['TF','tf',0],['TR','tr',0]]);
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
  for(const c of comps){const d=BY_ID.get(c.type);if(d)for(const p of d.ports)parent.set(key(c.id,p.id),key(c.id,p.id));}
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
    const nodes=d.ports.map(p=>{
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
  for(const n of nets){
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
  const lines=[title.replace(/[\r\n]+/g,' ')],extra=[];
  for(const c of comps){
    const d=BY_ID.get(c.type);
    if(!d)throw new NetlistError('unknown-type',`Componente ${c.id}: tipo "${c.type}" nao pertence ao dominio analogico.`,c.id);
    if(d.annotation)continue;                                   // text notes are drawing only
    if(!d.simulatable)throw new NetlistError('unsupported-component',`Componente ${c.id} (${c.type}) e apenas visual e nao tem modelo no solver; remova-o antes de gerar o netlist.`,c.id);
    if(d.netlist.kind==='ground')continue;
    if(d.netlist.kind==='label'){if(!netIndex.has(c.id+'\u0000'+d.ports[0].id))diagnostics.push({code:'floating-label',component:c.id});continue;}
    const nodes=d.ports.map(p=>{
      const n=netIndex.get(c.id+'\u0000'+p.id);
      if(!n){diagnostics.push({code:'floating-port',component:c.id,port:p.id});return `nc_${c.id}_${p.id}`.replace(/[^A-Za-z0-9_.$:-]/g,'_');}
      if(groundNets.has(n))return '0';
      if(!label.has(n))label.set(n,autoName());
      return label.get(n);
    });
    try{const [card,...more]=netlistLines(c.type,c.id,nodes,c.params,opts);lines.push(card);extra.push(...more);}
    catch(e){throw new NetlistError('invalid-component',`Componente ${c.id} (${c.type}): ${e.message}`,c.id);}
  }
  const tail=opts.layout&&!opts.analysis?[...analysisLines(doc.state.meta?.analysis),...layoutLines(doc)]:[];
  return {text:[...lines,...extra,...tail,'.end',''].join('\n'),diagnostics};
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
export function buildNetlist(doc,{title,analysis,layout=false}={}){
  const opts={analysis,layout:layout===true};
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
  if(spec.type==='enum')return {type:'enum',options:[...spec.values],default:spec.default};
  if(spec.type==='pairs')return {type:'string',default:fmtPairs(spec.default)};
  if(spec.type==='string')return {type:'string',default:spec.default};
  if(spec.optional&&spec.default===undefined)return {type:'string',default:''};
  const out={type:'number',default:spec.default};
  for(const k of ['unit','min','max'])if(spec[k]!==undefined)out[k]=spec[k];
  return out;
}
function contractType(d){
  const out={
    prefix:d.simulatable?(d.netlist.prefix??ID_PREFIX[d.id]??d.id.toUpperCase()):d.annotation?ID_PREFIX[d.id]:VISUAL_PREFIX,
    label:d.name,
    ports:d.ports.map(p=>({id:p.id,kind:p.kind,domain:p.domain,offset:{...p.offset},...(p.side?{side:p.side}:{}),...(p.label?{label:p.label}:{})})),
    params:Object.fromEntries(Object.entries(d.parameterSchema).map(([k,s])=>[k,contractParam(s)])),
    pivot:{...d.center}
  };
  if(d.netlist?.kind==='label')out.netLabel={param:'name',caseSensitive:false,pattern:NODE_NAME_PATTERN};
  if(!d.simulatable){out.status=d.status;out.hiddenByDefault=d.hiddenByDefault===true;}
  if(d.annotation)out.annotation=true;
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
