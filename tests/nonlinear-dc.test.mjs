import test from 'node:test';
import assert from 'node:assert/strict';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {parseLinearNetlist,solveLinearDC} from '../assets/js/circuits/linear-netlist.js';
import {diodeEval} from '../assets/js/circuits/diode-model.js';
const Is=1e-14,nVt=0.025852,TIGHT={reltol:1e-12,vntol:1e-13,abstol:1e-15,gmin:0,maxIter:200};
// Independent Lambert W (principal branch, argument exp(L)), Halley / Newton in the log domain.
function lambertWExp(L){
  if(L<-700)return Math.exp(L);
  if(L<1){let x=Math.exp(L),w=x<1?x:Math.log(1+x);for(let k=0;k<100;k++){const e=Math.exp(w),f=w*e-x,d=e*(w+1)-(w+2)*f/(2*w+2);w-=f/d;}return w;}
  let w=L-Math.log(L);for(let k=0;k<100;k++)w-=(w+Math.log(w)-L)/(1+1/w);return w;
}
const series=(Vs,R,n=1)=>{
  const a=n*0.025852,w=lambertWExp(Math.log(Is*R/a)+(Vs+Is*R)/a),I=a/R*w-Is;return {I,Va:Vs-I*R};
};
const net=(Vs,R,n=1)=>`t\nV1 in 0 DC ${Vs}\nR1 in a ${R}\nD1 a 0 dm\n.model dm D(IS=1e-14 N=${n})\n.end`;
test('parser records behavioral E/G and registers expression-only nodes without conductance',()=>{
  const text=`behavioral sources
V1 input 0 1
R1 out 0 1k
Gbehavioral__eevl_node in 0 input 0 0
Gctrl out 0 VALUE={LIMIT(2*V(input),V(lower),V(upper))}
Ectrl result 0 VALUE = {IF(V(upper)>0, V(input,lower), 0)}
R2 result 0 1k
.end`;
  const parsed=parseNetlist(text),linear=parseLinearNetlist(parsed.linearText);
  assert.deepEqual(parsed.behavioralSources.map(({name,type,p,n,nodes,lineNumber})=>({name,type,p,n,nodes,lineNumber})),[
    {name:'Gctrl',type:'G',p:'out',n:'0',nodes:['input','lower','upper'],lineNumber:5},
    {name:'Ectrl',type:'E',p:'result',n:'0',nodes:['upper','input','lower'],lineNumber:6}
  ]);
  assert.equal(parsed.behavioralSources[0].expression,'LIMIT(2*V(input),V(lower),V(upper))');
  assert.ok(parsed.nodes.includes('lower')&&parsed.nodes.includes('upper'));
  assert.ok(parsed.components.some(c=>c.name==='Gbehavioral__eevl_node'));
  assert.equal(parsed.components.filter(c=>/^Gbehavioral__eevl_node/i.test(c.name)).length,1);
  assert.ok(linear.components.filter(c=>/^Gbehavioral__eevl_node/i.test(c.name)).every(c=>c.value===0));
  assert.ok(linear.components.some(c=>c.name==='Ectrl'&&c.type==='E'&&c.value===0));
});

test('parser rejects malformed behavioral expressions and duplicate device names',()=>{
  for(const expr of ['NOPE(V(in))','V(in,)', 'V(in)+', 'LIMIT(V(in),0)'])
    assert.throws(()=>parseNetlist(`t\nG1 out 0 VALUE={${expr}}\nR1 out 0 1k\n.end`),{code:'PARSE_ERROR',lineNumber:2},expr);
  assert.throws(()=>parseNetlist('t\nG1 out 0 VALUE={V(in)}\nG1 out 0 0 0 1\n.end'),{code:'PARSE_ERROR'});
});

test('behavioral G contributes its current and analytic Jacobian to nonlinear DC',()=>{
  const current=solveNonlinearDC(`behavioral G source
V1 in 0 1
R1 out 0 1k
G1 out 0 VALUE={1m*V(in)+1m*V(out)}
.end`,TIGHT);
  assert.ok(current.converged,current.reason);
  assert.ok(Math.abs(current.nodeVoltages.out+0.5)<1e-10);
  assert.ok(Math.abs(current.behavioralSources[0].value-0.5e-3)<1e-10);
  assert.ok(current.maxKclResidual<1e-10);
});

test('behavioral E enforces a nonlinear voltage constraint with its Jacobian',()=>{
  const op=solveNonlinearDC(`behavioral E source
R1 out 0 1k
E1 out 0 VALUE={1+0.1*V(out)}
.end`,TIGHT);
  assert.ok(op.converged,op.reason);
  assert.ok(Math.abs(op.nodeVoltages.out-1/0.9)<1e-10);
  assert.ok(op.maxVoltageConstraintResidual<1e-10);
});
test('behavioral macromodels retry with source stepping unless explicitly disabled',()=>{
  const netlist=`bounded follower\nVin in 0 2.5\nE1 out 0 VALUE={LIMIT(100*(V(in)-V(out)),0,5)}\nR1 out 0 10k\n.end`;
  const op=solveNonlinearDC(netlist,{maxIter:10});
  assert.ok(op.converged,op.reason);
  assert.ok(Math.abs(op.nodeVoltages.out-250/101)<1e-9);
  assert.ok(op.maxVoltageConstraintResidual<1e-9);
  const disabled=solveNonlinearDC(netlist,{maxIter:10,sourceStepping:false});
  assert.equal(disabled.converged,false);
});
test('diode vendor ratings and soft-recovery parameter are parsed without changing DC physics',()=>{
  const deck=`vendor diode\nV1 a 0 0.8\nD1 a 0 dm\nR1 a 0 1k\n.model dm D(IS=1e-14 VP=.5 VPK=30 IAVE=.1 MFG=Diotec TYPE=Schottky)\n.end`;
  const parsed=parseNetlist(deck),d=parsed.diodes[0],model=parsed.models.get('dm');
  assert.equal(d.vp,0.5);
  assert.deepEqual(d.vendorParams,{vpk:30,iave:0.1,mfg:'Diotec',type:'Schottky'});
  assert.equal(model.vp,0.5);
  const dc=solveNonlinearDC(deck,TIGHT);
  assert.ok(dc.converged,dc.reason);
});
test('diode+resistor matches Lambert-W closed form',()=>{
  for(const Vs of [-5,0,0.3,0.7,5,50])for(const [R,n] of [[1000,1],[10,1],[4700,1.8]]){
    const r=solveNonlinearDC(net(Vs,R,n),TIGHT),ref=series(Vs,R,n);
    assert.ok(r.converged,`${Vs} ${R}`);
    const d=r.diodes[0];
    assert.ok(Math.abs(d.i-ref.I)<=1e-9*Math.max(Math.abs(ref.I),1e-14),`I ${Vs} ${R}: ${d.i} vs ${ref.I}`);
    assert.ok(Math.abs(r.nodeVoltages.a-ref.Va)<=1e-9*Math.max(Math.abs(ref.Va),1e-3),`V ${Vs} ${R}`);
    assert.ok(r.residual<=1e-9*Math.max(Math.abs(Vs)/R,1e-12));
    const pscale=r.components.reduce((s,c)=>s+Math.abs(c.power),Math.abs(d.v*d.i));
    assert.ok(Math.abs(r.powerBalanceError)<=1e-9*Math.max(pscale,Vs*Vs/R),`power ${Vs}`);
  }
});
test('result shape mirrors solveLinearDC; reverse bias ~ -Is; zero bias',()=>{
  const r=solveNonlinearDC(net(-5,1000),TIGHT);
  assert.ok(Math.abs(r.diodes[0].i+Is)<1e-20);assert.equal(r.nodes[0].name,'0');assert.ok('V1' in r.branchCurrents);
  assert.ok(Math.abs(solveNonlinearDC(net(0,1000),TIGHT).diodes[0].v)<1e-12);
  assert.ok(r.history.length>=2&&r.reason==='converged'&&r.x instanceof Float64Array);
  assert.equal(solveNonlinearDC(parseNetlist(net(5,1000))).converged,true);
});
test('100 V across 1 ohm converges (log limiting); fallbacks also work',()=>{
  const r=solveNonlinearDC(net(100,1),TIGHT),ref=series(100,1);
  assert.ok(r.converged&&r.history.some(h=>h.limited));assert.ok(Math.abs(r.diodes[0].i-ref.I)<=1e-9*ref.I);
  for(const f of [{gminStepping:true},{sourceStepping:true}])assert.ok(solveNonlinearDC(net(20,10),{...TIGHT,...f}).converged);
  const r2=solveNonlinearDC(net(20,10),{...TIGHT,maxIter:3,gminStepping:true,sourceStepping:true});assert.equal(typeof r2.converged,'boolean');
});
test('anti-parallel diodes',()=>{
  const t=v=>`ap\nV1 in 0 DC ${v}\nR1 in a 100\nD1 a 0 dm\nD2 0 a dm\n.model dm D(IS=1e-14)\n.end`;
  const p=solveNonlinearDC(t(0.5),TIGHT),m=solveNonlinearDC(t(-0.5),TIGHT);
  assert.ok(p.converged&&m.converged);
  assert.ok(Math.abs(p.diodes[0].i-m.diodes[1].i)<=1e-9*p.diodes[0].i);assert.ok(Math.abs(p.diodes[1].i+Is)<1e-18);
  assert.ok(Math.abs(p.nodeVoltages.a+m.nodeVoltages.a)<1e-9);assert.ok(p.residual<1e-9*0.005);
});
test('diode bridge rectifier DC point',()=>{
  const r=solveNonlinearDC('bridge\nV1 a b DC 10\nD1 a p dm\nD2 b p dm\nD3 0 a dm\nD4 0 b dm\nR1 p 0 1k\n.model dm D(IS=1e-14 N=1)\n.end',{...TIGHT,gmin:1e-12,gminStepping:true});
  assert.ok(r.converged);const v=r.nodeVoltages,[d1,d2,d3,d4]=r.diodes;
  assert.ok(v.p>8&&v.p<9,`vp=${v.p}`);assert.ok(d1.i>7e-3&&d4.i>7e-3);assert.ok(d2.v<0&&d3.v<0&&Math.abs(d2.i)<1e-9);
  assert.ok(Math.abs(d1.i-d4.i)<1e-9&&Math.abs(d1.i-v.p/1000)<1e-9);assert.ok(r.residual<1e-9*0.01);
});
test('diode model RS is an explicit series resistor and preserves intrinsic junction voltage',()=>{
  const R=100,rs=23,vs=1.2;
  const r=solveNonlinearDC(`rs\nV1 in 0 DC ${vs}\nR1 in a ${R}\nD1 a 0 dm\n.model dm D(IS=${Is} N=1 RS=${rs})\n.end`,TIGHT);
  const ref=series(vs,R+rs);
  assert.ok(r.converged,r.reason);assert.ok(Math.abs(r.diodes[0].i-ref.I)<1e-10*ref.I);
  assert.ok(Math.abs(r.diodes[0].v-ref.Va)<1e-10);
  assert.ok(Math.abs(r.nodeVoltages.a-(ref.Va+ref.I*rs))<1e-9);
  const resistor=r.components.find(c=>c.name.startsWith('Rint__eevl_D1_rs'));
  assert.ok(resistor);assert.ok(Math.abs(resistor.power-ref.I*ref.I*rs)<1e-12);
  const zero=solveNonlinearDC(`zero\nV1 in 0 DC ${vs}\nR1 in a ${R}\nD1 a 0 dm\n.model dm D(IS=${Is} RS=0)\n.end`,TIGHT);
  const old=solveNonlinearDC(`old\nV1 in 0 DC ${vs}\nR1 in a ${R}\nD1 a 0 dm\n.model dm D(IS=${Is})\n.end`,TIGHT);
  assert.deepEqual(zero.nodeVoltages,old.nodeVoltages);assert.equal(zero.components.length,old.components.length);
  assert.throws(()=>parseNetlist(`bad\nD1 a 0 dm\n.model dm D(RS=-1)\n.end`),/RS must be finite and >= 0/);
  assert.throws(()=>parseNetlist(`bad\nD1 a 0 dm\n.model dm D(RS=1e-320)\n.end`),/RS must be finite and >= 0/);
  assert.throws(()=>parseNetlist(`bad\nD1 a 0 dm\n.model dm D(FC=1)\n.end`),/FC must be finite and in \(0, 1\)/);
});
test('diode instance area matches parallel junctions and keeps the shared model unchanged',()=>{
  const common='.model dm D(IS=2e-9 N=1.4 ISR=5e-9 NR=2 RS=3 CJO=4p BV=40 IBV=1u)';
  const one=solveNonlinearDC(`area\nV1 in 0 DC 2\nR1 in a 10\nD1 a 0 dm 2\n${common}\n.end`,TIGHT);
  const two=solveNonlinearDC(`parallel\nV1 in 0 DC 2\nR1 in a 10\nD1 a 0 dm\nD2 a 0 dm\n${common}\n.end`,TIGHT);
  assert.ok(one.converged&&two.converged);
  assert.ok(Math.abs(one.nodeVoltages.a-two.nodeVoltages.a)<1e-9);
  assert.ok(Math.abs(one.branchCurrents.V1-two.branchCurrents.V1)<1e-10);
  assert.equal(parseNetlist(`area\nV1 in 0 1\nD1 in 0 dm 2\n${common}\n.end`).models.get('dm').rs,3);
  for(const area of ['0','-1','Infinity'])assert.throws(()=>parseNetlist(`bad\nD1 a 0 dm ${area}\n.model dm D()\n.end`),{code:'PARSE_ERROR',lineNumber:2});
});
test('PSPICE NBV is parsed and controls reverse-breakdown current',()=>{
  const txt=`zener NBV\nV1 src 0 5.7\nR1 src out 100\nD1 0 out dz\n.model dz D(BV=5 IBV=1m NBV=2)\n.end`;
  const p=parseNetlist(txt);assert.equal(p.models.get('dz').nbv,2);assert.equal(p.diodes[0].nbv,2);
  const r=solveNonlinearDC(txt,TIGHT);assert.ok(r.converged,r.reason);
  assert.ok(r.diodes[0].i < -1e-3);
  assert.throws(()=>parseNetlist(`bad\nD1 a 0 dz\n.model dz D(NBV=0)\n.end`),{code:'PARSE_ERROR'});
});
test('diode ISR and NR add a separate recombination branch and derivative',()=>{
  const v=0.4,params={Is:2e-12,n:1.5,isr:3e-9,nr:2.2,Vt:0.025852,gmin:0},e=diodeEval(v,params),x=v/(params.n*params.Vt),y=v/(params.nr*params.Vt);
  const expectedI=params.Is*Math.expm1(x)+params.isr*Math.expm1(y),expectedG=params.Is*Math.exp(x)/(params.n*params.Vt)+params.isr*Math.exp(y)/(params.nr*params.Vt);
  assert.ok(Math.abs(e.i-expectedI)<1e-12*expectedI);assert.ok(Math.abs(e.g-expectedG)<1e-12*expectedG);
});
test('MOSFET model RS/RD are explicit terminal resistors and match a level-1 device in series',()=>{
  const wrapper=`series\nVDD vdd 0 5\nVG g 0 2\nRLOAD vdd d 1k\nM1 d g 0 0 mn\n.model mn NMOS(VTO=1 KP=1m LAMBDA=0.02 RS=10 RD=20)\n.end`;
  const explicit=`explicit\nVDD vdd 0 5\nVG g 0 2\nRLOAD vdd d 1k\nRDS d di 20\nRSS si 0 10\nM1 di g si 0 mn\n.model mn NMOS(VTO=1 KP=1m LAMBDA=0.02)\n.end`;
  const a=solveNonlinearDC(wrapper,TIGHT),b=solveNonlinearDC(explicit,TIGHT);
  assert.ok(a.converged&&b.converged);assert.ok(Math.abs(a.nodeVoltages.d-b.nodeVoltages.d)<1e-9);
  assert.ok(Math.abs(a.branchCurrents.VDD-b.branchCurrents.VDD)<1e-10);
  assert.ok(a.components.some(c=>c.name.startsWith('Rint__eevl_M1_rd'))&&a.components.some(c=>c.name.startsWith('Rint__eevl_M1_rs')));
  assert.throws(()=>parseNetlist('bad\nM1 d g 0 0 mn\n.model mn NMOS(RS=-1)\n.end'),{code:'PARSE_ERROR',lineNumber:3});
});
test('MOSFET IS enables bulk junction diodes with polarity matching NMOS and PMOS',()=>{
  const fet=`fet\nV1 vdd 0 0.8\nR1 vdd d 100k\nM1 d 0 0 0 mp\n.model mp PMOS(VTO=-1 KP=1u IS=1e-10)\n.end`;
  const explicit=`diode\nV1 vdd 0 0.8\nR1 vdd d 100k\nD1 d 0 dm\n.model dm D(IS=1e-10)\n.end`;
  const a=solveNonlinearDC(fet,TIGHT),b=solveNonlinearDC(explicit,TIGHT);
  assert.ok(a.converged&&b.converged);assert.ok(Math.abs(a.nodeVoltages.d-b.nodeVoltages.d)<1e-9);
  assert.ok(Math.abs(a.branchCurrents.V1-b.branchCurrents.V1)<1e-12);
  assert.equal(parseNetlist(fet).diodes.length,1);
});
test('explicit failures and non-convergence reporting',()=>{
  const bad=(s,re,line)=>assert.throws(()=>solveNonlinearDC(s),e=>re.test(e.message)&&(line===undefined||e.lineNumber===line),s);
  bad('t\nV1 a 0 1\nD1 a 0 nope\n.end',/Unknown diode model "nope"/,3);
  bad('t\nV1 a 0 1\nD1 a 0\n.end',/Dname anode cathode modelName/,3);
  bad('t\nV1 a 0 1\nD1 a 0 m\n.model m NJF(IS=1e-14)\n.end',/Unsupported \.model type "NJF"/,4);
  bad('t\nV1 a 0 1\nD1 a 0 m\n.model m D(TEMP=27)\n.end',/parameter "TEMP"/,4);
  bad('t\nV1 a 0 1\nD1 a 0 m\n.model m D(IS=-1)\n.end',/Is must be/,4);
  bad('t\nV1 a 0 1\nD1 a 0 m\n.model m D(N=0)\n.end',/n must be/,4);
  bad('t\nV1 a 0 1\nD1 a 0 m\n.model m D(IS=1e-14)\n.model m D(N=1)\n.end',/Duplicate \.model/,5);
  bad('t\nV1 a 0 1\nD1 a 0 m\nD1 a 0 m\n.model m D()\n.end',/Duplicate device name/,4);
  bad('t\nV1 a 0 1\nR1 a b 1k\nD1 c d m\n.model m D()\n.end',/No DC reference/);
  assert.throws(()=>solveNonlinearDC(net(1,1),{reltol:0}),RangeError);
  const r=solveNonlinearDC(net(5,1000),{maxIter:2});
  assert.equal(r.converged,false);assert.equal(r.reason,'max-iterations');assert.equal(r.history.length,2);
});
test('existing linear API unchanged and still rejects diodes',()=>{
  assert.throws(()=>parseLinearNetlist('t\nV1 a 0 1\nD1 a 0 m\n.end'),{code:'NETLIST_UNSUPPORTED'});
  assert.ok(Math.abs(solveLinearDC('t\nV1 a 0 10\nR1 a b 1k\nR2 b 0 1k').nodes[2].voltage-5)<1e-12);
  const l=solveNonlinearDC('t\nV1 a 0 10\nR1 a b 1k\nR2 b 0 1k\n.end');assert.ok(l.converged&&Math.abs(l.nodeVoltages.b-5)<1e-9&&l.diodes.length===0);
});
test('reserved R__ element-name prefix is rejected with code and line number',()=>{
  for(const name of ['R__D1','r__d1','R__x']){
    const text=`t\nV1 a 0 5\n${name} a b 1k\nD1 b 0 dm\n.model dm D(IS=1e-14 N=1)\n.end`;
    assert.throws(()=>parseNetlist(text),e=>e.code==='NETLIST_RESERVED_NAME'&&e.lineNumber===3&&/R__.*reserved/.test(e.message));
    assert.throws(()=>solveNonlinearDC(text),{code:'NETLIST_RESERVED_NAME'});
  }
  assert.ok(parseNetlist('t\nV1 a 0 5\nR1 a b 1k\nD1 b 0 dm\n.model dm D(IS=1e-14 N=1)\n.end').diodes.length===1);
});

test('zero-TCE resistor model accepts the vendor T_ABS metadata',()=>{
  const parsed=parseNetlist('vendor resistor\nV1 a 0 1\nR1 a 0 R_NOISELESS 1k\n.model R_NOISELESS RES(TCE=0 T_ABS=-273.15)\n.end');
  assert.equal(parsed.components.find(c=>c.name==='R1').value,1000);
  assert.throws(()=>parseNetlist('bad resistor\nV1 a 0 1\nR1 a 0 rm 1k\n.model rm RES(TCE=0.01 T_ABS=-273.15)\n.end'),{code:'NETLIST_UNSUPPORTED'});
});
