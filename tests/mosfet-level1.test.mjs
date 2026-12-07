import test from 'node:test';
import assert from 'node:assert/strict';
import {mosfetEval,limitFetVoltage,validateMosfetParams} from '../assets/js/circuits/mosfet-model.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';

const near=(a,b,tol=1e-9,label='')=>assert.ok(Math.abs(a-b)<=tol*Math.max(1e-12,Math.abs(b))+1e-15,`${label} ${a} != ${b}`);
const N={type:'n',vto:1,kp:100e-6,w:20e-6,l:2e-6,lambda:0.02,gmin:0},beta=1e-3;

test('square-law equations: cutoff, triode, saturation with channel-length modulation',()=>{
  assert.deepEqual([mosfetEval(0.5,3,N).id,mosfetEval(0.5,3,N).region],[0,'cutoff']);
  const tri=mosfetEval(3,0.5,N);near(tri.id,beta*(2*0.5-0.125)*(1+0.02*0.5));assert.equal(tri.region,'triode');
  const sat=mosfetEval(3,4,N);near(sat.id,beta/2*4*(1+0.02*4));assert.equal(sat.region,'saturation');
});
test('gm and gds equal the numerical derivatives of id in every region, both signs of vds',()=>{
  for(const [vgs,vds] of [[3,0.5],[3,4],[2.2,1.1],[3,-0.5],[3,-4],[1.5,-1.2]]){
    const h=1e-6,e=mosfetEval(vgs,vds,N);
    const gm=(mosfetEval(vgs+h,vds,N).id-mosfetEval(vgs-h,vds,N).id)/(2*h),gds=(mosfetEval(vgs,vds+h,N).id-mosfetEval(vgs,vds-h,N).id)/(2*h);
    near(e.gm,gm,1e-5,`gm@${vgs},${vds}`);near(e.gds,gds,1e-5,`gds@${vgs},${vds}`);
  }
});
test('id, gm and gds are continuous across the triode/saturation boundary (vds = vov)',()=>{
  const vov=2,a=mosfetEval(3,vov-1e-9,N),b=mosfetEval(3,vov+1e-9,N);
  near(a.id,b.id,1e-7);near(a.gm,b.gm,1e-7);near(a.gds,b.gds,1e-6);
});
test('PMOS is the mirror of NMOS; the device is symmetric in source and drain',()=>{
  const P={...N,type:'p',vto:-1};
  for(const [vgs,vds] of [[3,2],[3,0.5],[2,5]]){
    const n=mosfetEval(vgs,vds,N),p=mosfetEval(-vgs,-vds,P);
    near(p.id,-n.id);near(p.gm,n.gm);near(p.gds,n.gds);
  }
  const fwd=mosfetEval(3,2,N),rev=mosfetEval(3-2,-2,N);   // swapping d and s: vgs' = vgd = vgs - vds, vds' = -vds
  near(rev.id,-fwd.id);
});
test('parameter validation and voltage limiting',()=>{
  assert.throws(()=>validateMosfetParams({type:'x',vto:1,kp:1,lambda:0,w:1,l:1}),RangeError);
  assert.throws(()=>validateMosfetParams({type:'n',vto:1,kp:-1,lambda:0,w:1,l:1}),/kp/);
  assert.throws(()=>validateMosfetParams({type:'n',vto:1,kp:1,lambda:-0.1,w:1,l:1}),/lambda/);
  assert.throws(()=>mosfetEval(NaN,0,N),RangeError);
  assert.deepEqual(limitFetVoltage(1.5,1),{v:1.5,limited:false});
  assert.deepEqual(limitFetVoltage(10,1),{v:3,limited:true});
  assert.deepEqual(limitFetVoltage(-10,6),{v:3,limited:true});
});

const MODEL='.model NM NMOS(VTO=1 KP=100u)\n.model PM PMOS(VTO=-1 KP=100u)\n';
const checks=r=>{assert.ok(r.converged,r.reason);assert.ok(r.maxKclResidual<1e-9,'KCL '+r.maxKclResidual);assert.ok(Math.abs(r.powerBalanceError)<1e-9,'power '+r.powerBalanceError);};

test('NMOS common source in saturation: Vd = VDD - RD beta/2 (Vgs-VTO)^2',()=>{
  const r=solveNonlinearDC(`cs\nVDD vdd 0 10\nVG g 0 3\nRD vdd d 2k\nM1 d g 0 0 NM W=20u L=2u\n${MODEL}.end\n`);
  checks(r);near(r.nodeVoltages.d,6,1e-7);   // 1e-7: the solver's default gmin (1e-12 S across d-s) shifts Vd by ~1e-8 V
  const m=r.mosfets[0];assert.equal(m.region,'saturation');near(m.id,2e-3,1e-7);near(m.gm,beta*2,1e-7);near(m.vgs,3);
});
test('with LAMBDA the saturation solution satisfies Vd = (VDD - RD I0)/(1 + RD I0 lambda)',()=>{
  const r=solveNonlinearDC(`cs\nVDD vdd 0 10\nVG g 0 3\nRD vdd d 2k\nM1 d g 0 0 NL W=20u L=2u\n.model NL NMOS(VTO=1 KP=100u LAMBDA=0.05)\n.end\n`);
  const I0=2e-3;checks(r);near(r.nodeVoltages.d,(10-2e3*I0)/(1+2e3*I0*0.05),1e-7);
});
test('NMOS in triode: 5 v^2 - 41 v + 5 = 0 for RD = 10k, Vgs = 5, VDD = 5',()=>{
  const r=solveNonlinearDC(`tri\nVDD vdd 0 5\nVG g 0 5\nRD vdd d 10k\nM1 d g 0 0 NM W=20u L=2u\n${MODEL}.end\n`);
  checks(r);near(r.nodeVoltages.d,(41-Math.sqrt(1681-100))/10,1e-9);assert.equal(r.mosfets[0].region,'triode');
});
test('PMOS high-side switch (source at VDD, bulk at VDD): Vd = RD I with I = beta/2 (Vsg+VTO)^2',()=>{
  const r=solveNonlinearDC(`pmos\nVDD vdd 0 10\nVG g 0 7\nM1 d g vdd vdd PM W=20u L=2u\nRD d 0 2k\n${MODEL}.end\n`);
  checks(r);near(r.nodeVoltages.d,4,1e-7);assert.equal(r.mosfets[0].region,'saturation');
});
test('diode-connected NMOS carries a 1 mA source: Vgs = VTO + sqrt(2 I / beta)',()=>{
  const r=solveNonlinearDC(`dc\nI1 0 d 1m\nM1 d d 0 0 NM W=20u L=2u\n${MODEL}.end\n`);
  checks(r);near(r.nodeVoltages.d,1+Math.sqrt(2e-3/beta),1e-9);
});
test('CMOS inverter: rails at Vin = 0 and VDD, switching threshold VDD/2 for matched devices',()=>{
  const inverter=vin=>solveNonlinearDC(`inv\nVDD vdd 0 5\nVIN in 0 ${vin}\nM1 out in 0 0 NL W=20u L=2u\nM2 out in vdd vdd PL W=20u L=2u\n.model NL NMOS(VTO=1 KP=100u LAMBDA=0.02)\n.model PL PMOS(VTO=-1 KP=100u LAMBDA=0.02)\n.end\n`);
  const lo=inverter(0),hi=inverter(5),mid=inverter(2.5);
  checks(lo);checks(hi);checks(mid);
  near(lo.nodeVoltages.out,5,1e-6);assert.ok(Math.abs(hi.nodeVoltages.out)<1e-6);near(mid.nodeVoltages.out,2.5,1e-9);
});
test('drain and source are interchangeable: a reversed NMOS conducts the same current the other way',()=>{
  const fwd=solveNonlinearDC(`f\nV1 a 0 5\nVG g 0 4\nM1 a g b 0 NM W=20u L=2u\nR1 b 0 1k\n${MODEL}.end\n`);
  const rev=solveNonlinearDC(`r\nV1 a 0 5\nVG g 0 4\nM1 b g a 0 NM W=20u L=2u\nR1 b 0 1k\n${MODEL}.end\n`);
  checks(fwd);checks(rev);near(rev.nodeVoltages.b,fwd.nodeVoltages.b,1e-9);
});
test('a bulk node that differs from the source is registered and has no effect (no body effect in level 1)',()=>{
  const a=solveNonlinearDC(`b1\nVDD vdd 0 10\nVG g 0 4\nM1 vdd g s s NM W=20u L=2u\nRS s 0 1k\n${MODEL}.end\n`);
  const b=solveNonlinearDC(`b2\nVDD vdd 0 10\nVG g 0 4\nM1 vdd g s 0 NM W=20u L=2u\nRS s 0 1k\n${MODEL}.end\n`);
  checks(a);checks(b);near(b.nodeVoltages.s,a.nodeVoltages.s,1e-12);
});
test('dependent sources and MOSFETs share one system: op-amp inverting stage biasing a NMOS gate',()=>{
  const r=solveNonlinearDC(`mix\nVDD vdd 0 10\nV1 in 0 -0.6\nRin in m 1k\nRf m g 5k\nE1 g 0 0 m 1e6\nRD vdd d 2k\nM1 d g 0 0 NM W=20u L=2u\n${MODEL}.end\n`);
  checks(r);near(r.nodeVoltages.g,3,1e-4);near(r.nodeVoltages.d,6,1e-4);
});
test('parser errors: codes, line numbers, unsupported parameters, reserved names',()=>{
  const base='t\nV1 a 0 1\nR1 a 0 1k\n';
  assert.throws(()=>parseNetlist(base+'M1 a a 0 0 NOPE\n.end\n'),e=>e.code==='PARSE_ERROR'&&/Unknown MOSFET model/.test(e.message)&&e.lineNumber===4);
  assert.throws(()=>parseNetlist(base+'M1 a a 0 0 NM\n.model NM NMOS(VTO=1 GAMMA=0.4)\n.end\n'),e=>e.code==='NETLIST_UNSUPPORTED'&&/GAMMA/.test(e.message)&&e.lineNumber===5);
  assert.throws(()=>parseNetlist(base+'M1 a a 0 0 NM\n.model NM NMOS(LEVEL=3)\n.end\n'),e=>e.code==='NETLIST_UNSUPPORTED'&&/LEVEL/.test(e.message));
  assert.throws(()=>parseNetlist(base+'M1 a a 0 0 NM W=-1u\n.model NM NMOS()\n.end\n'),e=>e.code==='PARSE_ERROR'&&e.lineNumber===4);
  assert.throws(()=>parseNetlist(base+'M1 a a 0 0 NM AD=1p\n.model NM NMOS()\n.end\n'),e=>e.code==='NETLIST_UNSUPPORTED'&&/AD/.test(e.message));
  assert.throws(()=>parseNetlist(base+'D1 a 0 NM\n.model NM NMOS()\n.end\n'),e=>/not a diode model/.test(e.message));
  assert.throws(()=>parseNetlist(base+'M1 a a 0 0 DM\n.model DM D()\n.end\n'),e=>/not an NMOS\/PMOS model/.test(e.message));
  assert.throws(()=>parseNetlist(base+'M1 a a 0 0 NM\nM1 a a 0 0 NM\n.model NM NMOS()\n.end\n'),e=>e.code==='PARSE_ERROR'&&e.lineNumber===5);
  assert.throws(()=>parseNetlist(base+'G__x a 0 a 0 1\n.end\n'),e=>e.code==='NETLIST_RESERVED_NAME');
  assert.throws(()=>parseNetlist(base+'M1 a a 0 0\n.end\n'),e=>e.code==='NETLIST_UNSUPPORTED'&&e.lineNumber===4);
});
test('a MOSFET whose gate has no DC path is reported as a floating node, as SPICE does',()=>{
  assert.throws(()=>solveNonlinearDC(`fl\nVDD vdd 0 5\nRD vdd d 1k\nM1 d g 0 0 NM\n${MODEL}.end\n`),e=>e.code==='SINGULAR_MATRIX'&&/g/.test(e.message));
});
test('CGSO and CGDO scale from capacitance per width to the instance gate capacitances',()=>{
  const parsed=parseNetlist(`overlap\nV1 d 0 1\nM1 d g 0 0 NM W=10u L=2u\n.model NM NMOS(VTO=1 KP=100u CGS=1p CGD=2p CGSO=2u CGDO=1u)\n.end`);
  near(parsed.mosfets[0].cgs,21e-12,1e-12);
  near(parsed.mosfets[0].cgd,12e-12,1e-12);
  assert.equal(parsed.models.get('nm').mos.cgso,2e-6);
});
