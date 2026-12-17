import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseNumber} from '../assets/vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {getSymbol,groundSymbol,GRID} from '../assets/vendor/spice-ts/schematic/symbols.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {parseLinearNetlist} from '../assets/js/circuits/linear-netlist.js';
import {parseTransientNetlist} from '../assets/js/circuits/linear-transient.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import * as A from '../assets/js/editor/domains/analog.js';
import {valueText} from '../assets/js/editor/domains/analog-view.js';
import {compareSymbol,listSymbols,parseSvg,parseTransform,samplePath} from '../scripts/verify-tscircuit-orientation.mjs';

const D=A.ANALOG_DESCRIPTORS.filter(d=>!d.annotation&&!d.drawing);   // portless graphics have separate contract tests
const ROT=[0,90,180,270];
const onGrid=v=>Number.isInteger(v/A.SNAP_GRID);

test('engineering UI distinguishes mega and milli without changing SPICE parsing',()=>{
  assert.equal(A.parseEngineeringNumber('1M'),1e6);
  assert.equal(A.parseEngineeringNumber('1MΩ'),1e6);
  assert.equal(A.parseEngineeringNumber('1m'),1e-3);
  assert.equal(A.parseEngineeringNumber('1M2'),1.2e6);
  assert.equal(A.parseEngineeringNumber('1meg'),1e6);
  for(const micro of ['u','μ','µ']) assert.ok(Math.abs(A.parseEngineeringNumber('10'+micro)-1e-5)<1e-19);
  assert.equal(A.formatEngineeringNumber(1e6),'1M');
  assert.equal(A.formatEngineeringNumber(1e-3),'0.001');
  assert.equal(A.formatEngineeringNumber(1e-6),'1e-6');
  assert.equal(A.formatEngineeringNumber(4700),'4.7k');
  assert.equal(valueText({type:'resistor',params:{value:1e6}}),'1 MΩ');
  assert.equal(valueText({type:'capacitor',params:{value:1e-6}}),'1e-6 F');
  assert.equal(A.parseSpiceNumber('1M'),1e-3);
  assert.equal(A.formatSpiceNumber(1e6),'1meg');
});

test('descriptor shape and unique ids', () => {
  assert.equal(new Set(D.map(d=>d.id)).size,D.length);
  assert.equal(A.analogDomain.id,'analog');
  for(const d of D){
    assert.equal(typeof d.id,'string'); assert.equal(d.domain,'analog');
    assert.ok(['simulatable','visual-only'].includes(d.status));
    assert.equal(d.simulatable,d.status==='simulatable');
    assert.ok(d.ports.length>=1);
    assert.equal(new Set(d.ports.map(p=>p.id)).size,d.ports.length);
    for(const p of d.ports){
      assert.equal(p.kind,'electrical'); assert.equal(p.domain,'analog');
      assert.ok(Number.isFinite(p.offset.x)&&Number.isFinite(p.offset.y));
      assert.ok(onGrid(p.offset.x)&&onGrid(p.offset.y),`${d.id}.${p.id} off grid`);
    }
    assert.deepEqual(d.pivot,d.ports[0].offset);
    assert.ok(Object.isFrozen(d)&&Object.isFrozen(d.ports));
    assert.ok(d.id in A.analogDomain.symbols&&d.id in A.analogDomain.parameterSchema);
  }
  assert.equal(D.length,8+30+28);   // + SPICE subcircuit (black box of a library `.subckt`)   // controlled sources: vcontrolled / icontrolled replace VCVS, VCCS, CCCS, CCVS   // + 21 Math functions / Logic blocks (4 dynamic LAPLACE blocks), the generic behavioral source, Latch and Flip-flop
  assert.deepEqual(D.filter(d=>d.simulatable).map(d=>d.id),['ground','resistor','capacitor','inductor','cinductor','vsource','isource','diode','opamp_no_power','n_channel_e_mosfet_transistor','p_channel_e_mosfet_transistor','igbt','npn_bipolar_transistor','pnp_bipolar_transistor','vgnd','voltmeter','ammeter','vcontrolled','icontrolled','transformer','transformer3','transformer4','transformer5','transformer6','switch','netlabel','math_gain','math_sum','math_product','math_divide','math_min','math_max','math_function','math_limiter','math_table','math_integrator','math_derivative','math_transfer_function','math_delay','logic_comparator','logic_and','logic_nand','logic_or','logic_nor','logic_xor','logic_xnor','logic_not','behavioral_source','behavioral_current_source','logic_latch','logic_flipflop','power_controller','spice_subckt']);
});

test('ports follow SPICE order and match the vendored spice-ts symbol pins', () => {
  const order={resistor:['a','b'],capacitor:['a','b'],inductor:['a','b'],vsource:['plus','minus'],isource:['plus','minus'],diode:['anode','cathode'],ground:['gnd']};
  for(const [id,ids] of Object.entries(order))assert.deepEqual(A.getDescriptor(id).ports.map(p=>p.id),ids);
  for(const d of A.simulatableTypes().filter(t=>t.netlist.kind!=='label'&&t.symbol.renderer==='spice-ts')){
    const s=d.id==='ground'?groundSymbol():getSymbol(d.symbol.type,'',d.symbol.horizontal);
    // the body is shifted inside the symbol; each pin is either the natural spice-ts pin (shifted) or the far end of a lead extension
    const sh=d.symbol.shift,nat=new Set(s.pins.map(p=>`${p.dx+sh.x},${p.dy+sh.y}`));
    assert.ok(s.width+sh.x<=d.symbol.width&&s.height+sh.y<=d.symbol.height,d.id);
    for(const p of d.ports){
      const k=`${p.offset.x},${p.offset.y}`;
      const ext=d.symbol.extend.find(([x1,y1,x2,y2])=>(`${x1},${y1}`===k&&nat.has(`${x2},${y2}`))||(`${x2},${y2}`===k&&nat.has(`${x1},${y1}`)));
      assert.ok(nat.has(k)||ext,`${d.id}.${p.id} ${k}`);
    }
    assert.equal(d.ports.length,s.pins.length);
  }
  // V: + no pino 0 (topo). I: seta aponta ao pino 0 e a corrente SPICE vai de n+ para n-, entao n+ no pino 1.
  const v=A.getDescriptor('vsource'),i=A.getDescriptor('isource');
  assert.equal(v.ports[0].offset.y,0); assert.equal(i.ports[0].offset.y,v.ports[1].offset.y);
  assert.equal(GRID,A.SYMBOL_GRID);
});

test('pin positions stay on the grid for every rotation and mirror', () => {
  for(const d of D) for(const rot of ROT) for(const mirror of [false,true]){
    const inst={pos:{x:120,y:-60},rot,mirror},placed=A.placedPorts(d,inst);
    const first=placed[d.ports[0].id];
    assert.deepEqual(first,{x:120,y:-60},'pivot is the first port');
    for(const q of Object.values(placed)){assert.ok(onGrid(q.x)&&onGrid(q.y)); assert.ok(!Object.is(q.x,-0)&&!Object.is(q.y,-0));}
    // distancias entre portas preservadas
    if(d.ports.length>1){
      const [p0,p1]=d.ports,q1=placed[p1.id];
      assert.equal(Math.hypot(q1.x-120,q1.y+60),Math.hypot(p1.offset.x-p0.offset.x,p1.offset.y-p0.offset.y));
    }
  }
});

test('rotation is clockwise on screen; mirror flips x before rotating; composition laws', () => {
  const r=A.getDescriptor('resistor'),at=(rot,mirror=false)=>A.placedPorts(r,{pos:{x:0,y:0},rot,mirror}).b;
  assert.deepEqual(at(0),{x:60,y:0}); assert.deepEqual(at(90),{x:0,y:60});
  assert.deepEqual(at(180),{x:-60,y:0}); assert.deepEqual(at(270),{x:0,y:-60});
  assert.deepEqual(at(0,true),{x:-60,y:0}); assert.deepEqual(at(90,true),{x:0,y:-60});
  assert.throws(()=>at(45),RangeError);
  // quatro rotacoes de 90 voltam; matriz concorda com placePoint
  const v=A.getDescriptor('vsource');
  for(const rot of ROT) for(const mirror of [false,true]){
    const inst={pos:{x:30,y:50},rot,mirror},m=A.placementMatrix(v,inst);
    for(const p of v.ports){
      const w=A.placePoint(p.offset,v.pivot,inst);
      assert.deepEqual({x:m[0]*p.offset.x+m[2]*p.offset.y+m[4],y:m[1]*p.offset.x+m[3]*p.offset.y+m[5]},w);
    }
  }
  assert.ok(A.getDescriptor('vsource')); 
});

test('parameter defaults are within bounds and validate', () => {
  for(const d of D){
    for(const [k,s] of Object.entries(d.parameterSchema)){
      if(s.type==='number'&&s.default!==undefined){
        assert.ok(s.default>=s.min&&s.default<=s.max,`${d.id}.${k}`);
        assert.ok(s.min<=s.max);
      }
      if(s.type==='number'&&s.default===undefined)assert.ok(s.optional,`${d.id}.${k} needs default or optional`);
      if(s.modes)for(const m of s.modes)assert.ok(d.parameterSchema.mode.values.includes(m));
    }
    if(d.simulatable){
      const r=A.validateParams(d.id,{});
      assert.ok(r.ok,JSON.stringify(r.errors));
    }
  }
  assert.equal(A.validateParams('resistor',{value:'4.7k'}).values.value,4700);
  assert.deepEqual(A.validateParams('resistor',{value:0}).errors,[{param:'value',code:'range'}]);
  assert.deepEqual(A.validateParams('resistor',{value:'abc'}).errors,[{param:'value',code:'invalid'}]);
  assert.deepEqual(A.validateParams('resistor',{foo:1}).errors,[{param:'foo',code:'unknown-param'}]);
  assert.equal(A.validateParams('vsource',{mode:'xx'}).errors[0].code,'enum');
  assert.equal(A.validateParams('vsource',{mode:'pwl',points:[[0,0],[0,1]]}).errors[0].code,'order');
  assert.ok(A.validateParams('vsource',{mode:'pwl',points:[[0,0],['1m',2]]}).ok);
  assert.ok(A.validateParams('vsource',{mode:'sin',acMag:-5}).errors.some(e=>e.code==='unknown-param')===false,'inactive-mode params are ignored');
  assert.deepEqual(A.defaultParams('diode'),{symbolStyle:'automatic-diode',modelLevel:'spice-diode',vf:0.7,ron:1,vz:0,libraryFile:'',libraryModel:'',is:1e-14,n:1,cjo:0,vj:1,m:0.5,tt:0,bv:0,ibv:1e-3,measureV:false,measureI:false});
});

test('SPICE suffix formatting round-trips with the shared parser', () => {
  const samples=[1,1e3,4.7e3,2.2e-6,1e-12,1e-15,3.3e-9,1e6,2.5e6,1e9,1e12,-0.5,0.001,1e-14,1.234567e-7,0.1,0.3,1/3,6.02e23,1e-20,123456789,4e-4];
  for(const v of samples){
    const t=A.formatSpiceNumber(v),back=parseNumber(t);
    assert.ok(Math.abs(back-v)<=A.SPICE_FORMAT_RELTOL*Math.abs(v),`${v} -> ${t}`);
    assert.equal(A.parseSpiceNumber(t),back);
    assert.equal(A.formatSpiceNumber(back),t,'idempotent on the parser image');
  }
  assert.equal(A.formatSpiceNumber(4.7e-6),'4.7u'); assert.equal(A.formatSpiceNumber(1e6),'1meg');
  assert.equal(A.formatSpiceNumber(2200),'2.2k'); assert.equal(A.formatSpiceNumber(1e-3),'1m'); assert.equal(A.formatSpiceNumber(0),'0');
  assert.throws(()=>A.formatSpiceNumber(NaN),RangeError); assert.equal(A.formatSpiceNumber(4e-4),'400u'); assert.throws(()=>A.parseSpiceNumber('1μF'));
  assert.throws(()=>A.parseSpiceNumber(Infinity),RangeError);
});

test('every simulatable type maps to a netlist letter accepted by the existing parsers', () => {
  const sim=A.simulatableTypes().filter(d=>d.netlist.kind==='card');
  assert.deepEqual(sim.map(d=>d.netlist.letter),['R','C','L','L','V','I','D','E','M','M','Z','Q','Q','V','R','V','E','G','K','K','K','K','K','S',...Array(22).fill('E'),'G','X','X','X','X']);   // Latch / Flip-flop / power converter controller / SPICE subcircuit: an X instance of the generated .subckt
  for(const d of sim){assert.ok(d.netlist.prefix.startsWith(d.netlist.letter)); assert.ok(A.validDesignator(d.id,A.designator(d.id,1)));}
  const classic=sim.filter(d=>'RCLVID'.includes(d.netlist.letter)&&!d.netlist.tag);
  const lines=['one of each'];
  const extra=[];
  const nodes={resistor:['a','b'],capacitor:['b','0'],inductor:['a','c'],vsource:['a','0'],isource:['0','c'],diode:['c','0']};
  for(const d of classic){const [c,...e]=A.netlistLines(d.id,A.designator(d.id,1),nodes[d.id],{});lines.push(c);extra.push(...e);}
  const text=[...lines,...extra,'.end'].join('\n');
  const nl=parseNetlist(text);
  assert.equal(nl.components.length,5); assert.equal(nl.diodes.length,1);
  assert.deepEqual(nl.diodes[0].anode,'c'); assert.equal(nl.diodes[0].cathode,'0');
  assert.ok(Math.abs(nl.diodes[0].Is-1e-14)<1e-28); assert.equal(nl.diodes[0].n,1);
  const lin=parseLinearNetlist(['linear',...lines.slice(1).filter(l=>!/^D/.test(l)),'.end'].join('\n'));
  assert.deepEqual(lin.components.map(c=>c.type),['R','C','L','V','I']);
  assert.equal(lin.components.find(c=>c.type==='R').value,1000);
  // ground has no card; visual-only types cannot produce one
  assert.throws(()=>A.netlistLines('ground','G1',['0']),RangeError);
  assert.throws(()=>A.netlistLines('led','X1',['a','b','c']),RangeError);
  assert.throws(()=>A.netlistLines('resistor','C1',['a','b']),RangeError);
  assert.throws(()=>A.netlistLines('resistor','R__1',['a','b']),RangeError);
  assert.throws(()=>A.netlistLines('resistor','R1',['a']),TypeError);
});

test('source modes, IC and non-default values generate parser-accepted cards', () => {
  const ac=A.netlistLines('vsource','V1',['a','0'],{mode:'ac',dc:'1',acMag:2,acPhase:90})[0];
  assert.equal(ac,'V1 a 0 DC 1 AC 2 90');
  const circuit=parseLinearNetlist(`t\n${ac}\nR1 a 0 1k\n.ac dec 5 1 1k\n.end`);
  assert.deepEqual(circuit.components[0].ac,{mag:2,phaseDeg:90});
  const tr=['.tran 1u 2m'];
  const cards=[
    A.netlistLines('vsource','V1',['a','0'],{mode:'pulse',v1:0,v2:5,td:'10u',tr:'1u',tf:'1u',pw:'0.4m',per:'1m'})[0],
    A.netlistLines('isource','I1',['0','b'],{mode:'sin',vo:0,va:'1m',freq:'1k',td:0,theta:0,phase:0})[0],
    A.netlistLines('vsource','V2',['c','0'],{mode:'pwl',points:[[0,0],['1m',3],['2m',0]]})[0],
    A.netlistLines('capacitor','C1',['a','b'],{value:'100n',ic:'2'})[0],
    A.netlistLines('inductor','L1',['b','c'],{value:'10m',ic:'5m'})[0],
    'R1 a 0 1k'
  ];
  assert.match(cards[0],/^V1 a 0 PULSE\(0 5 10u 1u 1u 400u 1m\)$/);
  assert.match(cards[3],/^C1 a b 100n IC=2$/);
  const t=parseTransientNetlist(['tran',...cards,'R2 b 0 1k','R3 c 0 1k',...tr,'.end'].join('\n'));
  assert.deepEqual(t.sources.map(s=>s.wave.kind),['PULSE','SIN','PWL']);
  assert.deepEqual(Object.keys(t.ics),['C1','L1']); assert.equal(t.ics.C1.value,2); assert.ok(Math.abs(t.ics.L1.value-0.005)<1e-15);
  assert.ok(Math.abs(t.sources[0].wave.pw-4e-4)<1e-18);
});

test('diode model card carries IS and N and the netlist solves', () => {
  const [card,model]=A.netlistLines('diode','D1',['a','0'],{is:'1e-12',n:1.5});
  assert.equal(card,'D1 a 0 D1_m'); assert.match(model,/^\.model D1_m D\(IS=1p N=1\.5\)$/);
  const text=['d','V1 s 0 DC 5','R1 s a 1k',card,model,'.end'].join('\n');
  const parsed=parseNetlist(text);
  assert.ok(Math.abs(parsed.diodes[0].Is-1e-12)<1e-26); assert.equal(parsed.diodes[0].n,1.5);
  const r=solveNonlinearDC(text);
  assert.ok(r.converged);
  assert.ok(r.nodeVoltages.a>0.3&&r.nodeVoltages.a<1);
});

test('buildNetlist: ground nets, shared names, diagnostics and DomainPackage serialize', () => {
  const doc={version:1,domain:'analog',components:[
    {id:'V1',type:'vsource',params:{dc:5},pos:{x:0,y:0},rot:0,mirror:false},
    {id:'R1',type:'resistor',params:{value:'2.2k'},pos:{x:0,y:0},rot:0,mirror:false},
    {id:'D1',type:'diode',params:{},pos:{x:0,y:0},rot:0,mirror:false},
    {id:'G1',type:'ground',params:{},pos:{x:0,y:0},rot:0,mirror:false},
    {id:'X1',type:'led',params:{},pos:{x:0,y:0},rot:0,mirror:false}],
  connections:[
    {id:'n1',name:'vin',ends:[{component:'V1',port:'plus'},{component:'R1',port:'a'}]},
    {id:'n2',ends:[{component:'R1',port:'b'},{component:'D1',port:'anode'}]},
    {id:'n3',ends:[{component:'D1',port:'cathode'},{component:'G1',port:'gnd'},{component:'V1',port:'minus'}]}]};
  const {text,diagnostics}=A.buildNetlist(doc);
  assert.deepEqual(diagnostics,[{code:'unsupported-component',component:'X1'}]);
  assert.match(text,/^V1 vin 0 DC 5$/m); assert.match(text,/^R1 vin n1 2\.2k$/m); assert.match(text,/^D1 n1 0 D1_m$/m);
  assert.equal(A.analogDomain.serialize(doc),text);
  const solved=solveNonlinearDC(text);
  assert.ok(solved.converged);
  doc.connections.pop();
  const floating=A.buildNetlist(doc).diagnostics.map(d=>d.code);
  assert.ok(floating.includes('floating-port'));
});

test('unsupported (visual-only) types are flagged and expose pins as grid offsets', () => {
  const v=A.visualOnlyTypes();
  assert.equal(v.length,13);
  for(const d of v){
    assert.equal(d.status,'visual-only'); assert.equal(d.simulatable,false); assert.equal(d.netlist,null);
    assert.equal(d.unsupportedReason,'no-solver-model'); assert.equal(d.hiddenByDefault,true);
  }
  for(const id of ['opamp_with_power','njfet_transistor','pjfet_transistor'])
    assert.ok(A.getDescriptor(id)&&!A.getDescriptor(id).simulatable,id);
  assert.equal(A.getDescriptor('ground').hiddenByDefault,undefined);
  // y do JSON e para cima: top1 (y>0) vira y negativo (para cima na tela)
  const npn=A.getDescriptor('npn_bipolar_transistor');
  assert.ok(npn.ports.find(p=>p.id==='top1').offset.y<0);
  assert.ok(npn.ports.find(p=>p.id==='bottom1').offset.y>0);
  assert.deepEqual(A.fromTscircuitPin([-0.47,0.04]),{x:-20,y:0});
});

test('embedded tscircuit pin table equals generated/*.json and covers all 24 assets', () => {
  const dir=new URL('../assets/vendor/tscircuit/schematic-symbols/',import.meta.url);
  const names=listSymbols();
  assert.equal(names.length,24);
  assert.deepEqual(Object.keys(A.TSCIRCUIT_PINS).sort(),names);
  for(const n of names){
    const json=JSON.parse(readFileSync(new URL(`generated/${n}.json`,dir),'utf8'));
    const mine=A.TSCIRCUIT_PINS[n];
    assert.deepEqual(Object.keys(mine).sort(),Object.keys(json.refblocks).sort(),n);
    for(const [k,p] of Object.entries(json.refblocks)){
      assert.ok(Math.abs(mine[k][0]-p.x)<=0.0051&&Math.abs(mine[k][1]-p.y)<=0.0051,`${n}.${k}`);
    }
  }
  for(const d of A.ANALOG_DESCRIPTORS){
    if(d.symbol.asset){
      assert.ok(A.symbolImagePath(d).endsWith('.svg')); readFileSync(new URL(`${d.symbol.asset}.svg`,dir));
      assert.ok(A.symbolPinsPath(d).endsWith('.json'));
    }
  }
});

test('tscircuit JSON y axis is up relative to the SVG (y down): every discriminating symbol agrees', () => {
  const rows=listSymbols().map(n=>compareSymbol(n));
  const decided=rows.filter(r=>!r.ambiguous);
  assert.ok(decided.length>=10,'enough symbols discriminate');
  assert.ok(decided.every(r=>r.jsonYUp===true),JSON.stringify(decided.filter(r=>!r.jsonYUp).map(r=>r.name)));
  for(const n of ['resistor','ground','inductor','npn_bipolar_transistor','zener_diode','led','spdt_switch'])
    assert.equal(rows.find(r=>r.name===n).jsonYUp,true,n);
  assert.equal(rows.filter(r=>r.poorFit).length,2); // opamp_no_power e potentiometer: ajuste ruim, sem veredito
});

test('verifier helpers: transforms and path sampling', () => {
  const m=parseTransform('rotate(90)');
  assert.ok(Math.abs(m[0])<1e-12&&Math.abs(m[1]-1)<1e-12);
  const pts=samplePath('M0 0 h1 v1 z');
  assert.ok(pts.length>4); assert.deepEqual(pts.at(-1),{x:0,y:0});
  assert.throws(()=>samplePath('M0 0 X1'));
  const svg=parseSvg('<svg viewBox="0 0 10 10"><g transform="translate(5,0)"><path d="M0 0 L1 0"/><circle id="refblock-1" cx="1" cy="2" r="1"/></g></svg>');
  assert.deepEqual(svg.refblocks.map(r=>[r.x,r.y]),[[6,2]]);
  assert.equal(svg.paths[0][0].x,5);
});

test('connection rules and no dynamic code', () => {
  const e={kind:'electrical',domain:'analog'};
  assert.deepEqual(A.connectionRules(e,e),{ok:true});
  assert.equal(A.connectionRules(e,{kind:'signal-in',domain:'analog'}).ok,false);
  assert.equal(A.connectionRules(e,{kind:'electrical',domain:'x'}).reason,'domain-mismatch');
  for(const f of ['assets/js/editor/domains/analog.js','scripts/verify-tscircuit-orientation.mjs']){
    const src=readFileSync(new URL('../'+f,import.meta.url),'utf8');
    assert.ok(!/\beval\s*\(|new\s+Function\b|\bFunction\s*\(/.test(src),f);
  }
});

test('operating-point netlist: waveform sources contribute their t=0 value as DC (SPICE rule)', async () => {
  const {netlistLines} = await import('../assets/js/editor/domains/analog.js');
  const {solveNonlinearDC} = await import('../assets/js/circuits/nonlinear-dc.js');
  const op = (params) => netlistLines('vsource', 'V1', ['a', '0'], params, {analysis: 'op'})[0];
  assert.equal(op({mode: 'pulse', v1: 2, v2: 5}), 'V1 a 0 DC 2');
  assert.equal(op({mode: 'sin', vo: 1.5, va: 1}), 'V1 a 0 DC 1.5');
  assert.equal(op({mode: 'pwl', points: [[0, 3], [1e-3, 1]]}), 'V1 a 0 DC 3');
  assert.equal(op({mode: 'ac', dc: 0.7}), 'V1 a 0 DC 700m');
  // Without analysis:'op' the full card is kept.
  assert.match(netlistLines('vsource', 'V1', ['a', '0'], {mode: 'pulse', v1: 2, v2: 5})[0], /^V1 a 0 PULSE\(/);
  // The DC solver accepts the op netlist and gives v1 across the source.
  const r = solveNonlinearDC(`t\n${op({mode: 'pulse', v1: 2, v2: 5})}\nR1 a 0 1k\n.end`);
  assert.equal(r.converged, true);
  assert.ok(Math.abs(r.nodeVoltages.a - 2) < 1e-12, JSON.stringify(r.nodeVoltages));
});

test('op-amp and MOSFET descriptors: pins on the grid, cards accepted by the engine parsers and solved', async () => {
  const {VECTOR_SYMBOLS,vectorElements,vectorPin}=await import('../assets/js/editor/domains/analog-vector.js');
  const ids=['opamp_no_power','n_channel_e_mosfet_transistor','p_channel_e_mosfet_transistor','npn_bipolar_transistor','pnp_bipolar_transistor'];
  for(const id of ids){
    const d=A.getDescriptor(id); assert.ok(d.simulatable&&d.symbol.renderer==='vector',id);
    assert.ok(VECTOR_SYMBOLS[id]);
    // lead ends of the vendored JSON land within 1.5 px of the grid pins (the rest is a drawn lead extension)
    const els=vectorElements(id,A.TSCIRCUIT_PINS[id],Object.fromEntries(d.ports.map(p=>[p.id,p.offset])));
    assert.ok(els.length>=4); for(const e of els)assert.ok(['path','circle'].includes(e.tag));
    for(const p of d.ports){const pin=vectorPin(id,A.TSCIRCUIT_PINS[id][p.id]); assert.ok(Math.abs(pin.x-p.offset.x)<=10&&Math.abs(pin.y-p.offset.y)<=10,`${id}.${p.id}`);}
  }
  // numeric geometry equals the vendored generated JSON
  for(const id of ids){
    const j=JSON.parse(readFileSync(new URL(`../assets/vendor/tscircuit/schematic-symbols/generated/${id}.json`,import.meta.url),'utf8'));
    const v=VECTOR_SYMBOLS[id];
    assert.deepEqual(v.lines,Object.values(j.paths).filter(p=>!p.fill).map(p=>p.points.map(q=>[q.x,q.y])));
    assert.deepEqual(v.filled,Object.values(j.paths).filter(p=>p.fill).map(p=>p.points.map(q=>[q.x,q.y])));
    assert.deepEqual(v.circles,Object.values(j.circles).map(c=>[c.x,c.y,c.radius]));
  }
  // common-source stage: netlist from the editor lines is solved by the native engine (beta=KP*W/L=1m, Vgs-VTO=1V, triode: 5v^2-11v+5=0 -> v=(11-sqrt(21))/10)
  const m=A.netlistLines('n_channel_e_mosfet_transistor','M1',['d','g','0'],{});
  const text=['cs','V1 vdd 0 DC 5','V2 g 0 DC 2','R1 vdd d 10k',...m.filter(l=>!l.startsWith('.')),...m.filter(l=>l.startsWith('.')),'.end'].join('\n');
  const r=solveNonlinearDC(parseNetlist(text));
  assert.ok(Math.abs(r.nodeVoltages.d-(11-Math.sqrt(21))/10)<1e-6,String(r.nodeVoltages.d));
  const e=A.netlistLines('opamp_no_power','E1',['out','inp','inn'],{gain:1000});
  assert.deepEqual(e,['E1 out 0 inp inn 1k']);
  assert.throws(()=>A.netlistLines('opamp_no_power','E1',['out','inp']),TypeError);
});
