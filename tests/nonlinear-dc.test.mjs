import test from 'node:test';
import assert from 'node:assert/strict';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {parseLinearNetlist,solveLinearDC} from '../assets/js/circuits/linear-netlist.js';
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
test('explicit failures and non-convergence reporting',()=>{
  const bad=(s,re,line)=>assert.throws(()=>solveNonlinearDC(s),e=>re.test(e.message)&&(line===undefined||e.lineNumber===line),s);
  bad('t\nV1 a 0 1\nD1 a 0 nope\n.end',/Unknown diode model "nope"/,3);
  bad('t\nV1 a 0 1\nD1 a 0\n.end',/Dname anode cathode modelName/,3);
  bad('t\nV1 a 0 1\nD1 a 0 m\n.model m NJF(IS=1e-14)\n.end',/Unsupported \.model type "NJF"/,4);
  bad('t\nV1 a 0 1\nD1 a 0 m\n.model m D(IS=1e-14 RS=1)\n.end',/parameter "RS"/,4);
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
