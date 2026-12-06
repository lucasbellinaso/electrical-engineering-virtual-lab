import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parseLinearNetlist,assembleLinearNetlist,solveLinearDC} from '../assets/js/circuits/linear-netlist.js';
import {solveLinearAC,acFrequencyGrid,LINEAR_AC_LIMITS} from '../assets/js/circuits/linear-ac.js';
import {freqresp} from '../assets/js/core/analysis.js';
import {logspace} from '../assets/js/core/numeric.js';
import * as Z from '../assets/js/core/complex.js';

const TOL=1e-9,TWO_PI=2*Math.PI;
const phasorAt=(r,node,k)=>({re:r.phasors[node].re[k],im:r.phasors[node].im[k]});
function near(actual,expected,label,tol=TOL){
  const err=Math.hypot(actual.re-expected.re,actual.im-expected.im),scale=Math.hypot(expected.re,expected.im);
  assert.ok(err<=tol*Math.max(scale,1e-30),`${label}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)} (rel ${err/scale})`);
}
// Analytic reference through the shared core Bode/freqresp code (num/den in s, highest power first).
function compareToTf(result,node,tfSys,label,gain=Z.make(1,0)){
  const fr=freqresp(tfSys,result.omega);
  result.frequencies.forEach((f,k)=>near(phasorAt(result,node,k),Z.mul(gain,Z.make(fr.re[k],fr.im[k])),`${label} f=${f}`));
}
function assertResidual(r,label){r.residual.forEach((v,k)=>assert.ok(v<=1e-9*r.residualScale[k]+1e-300,`${label} residual ${v} scale ${r.residualScale[k]}`));}
const both=(text,opts,fn)=>{for(const solver of ['dense','sparse']){const r=solveLinearAC(text,{...opts,solver});assertResidual(r,solver);fn(r,solver);}};

const R=1e3,C=1e-6,RC=R*C,f0=1/(TWO_PI*RC);
const lowpass='rc low-pass\nV1 in 0 DC 1 AC 1 0\nR1 in out 1k\nC1 out 0 1u';
const highpass='rc high-pass\nV1 in 0 AC 1\nC1 in out 1u\nR1 out 0 1k';
const rlcL=1e-3,rlcR=10,rlcC=1e-6,w0=1/Math.sqrt(rlcL*rlcC),Q=w0*rlcL/rlcR;
const seriesRlc='series RLC\nV1 in 0 AC 1\nR1 in a 10\nL1 a out 1m\nC1 out 0 1u';
const parallelRlc='parallel RLC\nI1 0 n AC 1\nR1 n 0 1k\nL1 n 0 1m\nC1 n 0 1u';
const FREQS=[1,10,100,f0/3,f0,3*f0,1e4,1e5,1e6];

test('RC low-pass: -3.0103 dB and -45 degrees at 1/(2 pi RC); matches freqresp of 1/(RC s+1)',()=>{
  both(lowpass,{frequencies:FREQS},r=>{
    compareToTf(r,'out',{num:[1],den:[RC,1]},'LP');
    const k=FREQS.indexOf(f0);
    assert.ok(Math.abs(r.magnitudeDb.out[k]-20*Math.log10(Math.SQRT1_2))<1e-9);
    assert.ok(Math.abs(r.magnitudeDb.out[k]+3.0102999566398)<1e-9);
    assert.ok(Math.abs(r.phaseDeg.out[k]+45)<1e-9);
    r.frequencies.forEach((f,i)=>near(phasorAt(r,'in',i),{re:1,im:0},'input node'));
    assert.deepEqual(r.omega,r.frequencies.map(f=>TWO_PI*f));
  });
});
test('RC high-pass: sRC/(1+sRC), phase +45 degrees at the corner',()=>{
  both(highpass,{frequencies:FREQS},r=>{
    compareToTf(r,'out',{num:[RC,0],den:[RC,1]},'HP');
    assert.ok(Math.abs(r.phaseDeg.out[FREQS.indexOf(f0)]-45)<1e-9);
    assert.ok(Math.abs(r.magnitudeDb.out[FREQS.indexOf(f0)]+3.0102999566398)<1e-9);
  });
});
test('series RLC capacitor voltage 1/(1-w^2LC+jwRC): resonance gain Q, -90 degrees, branch currents',()=>{
  const f=[1e3,5e3,w0/TWO_PI/2,w0/TWO_PI,2*w0/TWO_PI,1e5];
  both(seriesRlc,{frequencies:f},r=>{
    compareToTf(r,'out',{num:[1],den:[rlcL*rlcC,rlcR*rlcC,1]},'RLC');
    const k=3;
    assert.ok(Math.abs(r.magnitude.out[k]-Q)<=1e-9*Q,`peak ${r.magnitude.out[k]} vs Q ${Q}`);
    assert.ok(Math.abs(r.phaseDeg.out[k]+90)<1e-7);
    // I(L1) = jwC Vc, and the source delivers the opposite current from + to - through V1.
    f.forEach((fk,i)=>{
      const iC=Z.mul(Z.make(0,r.omega[i]*rlcC),Z.make(r.phasors.out.re[i],r.phasors.out.im[i]));
      near({re:r.branchCurrents.l1?.re[i]??r.branchCurrents.L1.re[i],im:(r.branchCurrents.l1??r.branchCurrents.L1).im[i]},iC,'I(L1)');
      near({re:r.branchCurrents.V1.re[i],im:r.branchCurrents.V1.im[i]},Z.scale(iC,-1),'I(V1)');
    });
  });
});
test('parallel RLC driven by an AC current source: Z = 1/(1/R+1/(jwL)+jwC), anti-resonance Z=R',()=>{
  const fr0=w0/TWO_PI,f=[100,1e3,fr0/2,fr0,2*fr0,1e5];
  const Lr=1e-3,Rr=1e3,Cr=1e-6;
  both(parallelRlc,{frequencies:f},r=>{
    compareToTf(r,'n',{num:[Rr*Lr,0],den:[Rr*Lr*Cr,Lr,Rr]},'parallel');
    near(phasorAt(r,'n',3),{re:Rr,im:0},'Z at resonance',1e-6);
    assert.ok(Math.abs(r.phaseDeg.n[3])<1e-6);
    near(phasorAt(r,'n',0),(()=>{const w=r.omega[0];return Z.div(Z.make(1,0),Z.make(1/Rr,w*Cr-1/(w*Lr)));})(),'Z by admittance sum');
  });
});
test('AC phase argument, bare-value syntax and DC/AC card forms',()=>{
  const base=solveLinearAC(lowpass,{frequencies:FREQS});
  for(const card of ['V1 in 0 DC 1 AC 1 0','V1 in 0 1 AC 1','V1 in 0 AC 1 dc 5','V1 in 0 AC 1']){
    const r=solveLinearAC(`t\n${card}\nR1 in out 1k\nC1 out 0 1u`,{frequencies:FREQS});
    FREQS.forEach((_,k)=>near(phasorAt(r,'out',k),phasorAt(base,'out',k),card));
  }
  both('phase\nV1 in 0 AC 1 90\nR1 in out 1k\nC1 out 0 1u',{frequencies:FREQS},r=>{
    FREQS.forEach((_,k)=>near(phasorAt(r,'out',k),Z.mul(Z.make(0,1),phasorAt(base,'out',k)),'j*H'));
    // phase is offset by exactly +90 degrees after unwrapping
    FREQS.forEach((_,k)=>assert.ok(Math.abs(r.phaseDeg.out[k]-(base.phaseDeg.out[k]+90))<1e-9));
  });
  const mag=solveLinearAC('m\nV1 in 0 AC 2.5 -30\nR1 in out 1k\nC1 out 0 1u',{frequencies:[f0]});
  near(phasorAt(mag,'in',0),Z.fromPolarDeg(2.5,-30),'AC mag phase');
});
test('superposition of two AC sources matches analytic node equation and single-source runs',()=>{
  const net=(a,b)=>`two\nV1 a 0 ${a}\nV2 b 0 ${b}\nR1 a m 1k\nR2 b m 2k\nC1 m 0 1u`;
  both(net('AC 1 0','AC 0.5 90'),{frequencies:FREQS},(r,solver)=>{
    const s1=solveLinearAC(net('AC 1 0','DC 0'),{frequencies:FREQS,solver}),s2=solveLinearAC(net('DC 0','AC 0.5 90'),{frequencies:FREQS,solver});
    FREQS.forEach((f,k)=>{
      const w=TWO_PI*f,va=Z.make(1,0),vb=Z.make(0,0.5);
      const num=Z.add(Z.scale(va,1/1e3),Z.scale(vb,1/2e3)),den=Z.make(1/1e3+1/2e3,w*1e-6);
      near(phasorAt(r,'m',k),Z.div(num,den),'analytic m');
      near(phasorAt(r,'m',k),Z.add(phasorAt(s1,'m',k),phasorAt(s2,'m',k)),'superposition');
    });
  });
});
test('dense and sparse agree to 1e-9 on every circuit above',()=>{
  for(const [text,f] of [[lowpass,FREQS],[highpass,FREQS],[seriesRlc,FREQS],[parallelRlc,FREQS]]){
    const d=solveLinearAC(text,{frequencies:f,solver:'dense'}),s=solveLinearAC(text,{frequencies:f,solver:'sparse'});
    for(const node of d.nodes)f.forEach((_,k)=>near(phasorAt(s,node,k),phasorAt(d,node,k),'sparse vs dense'));
    for(const name of Object.keys(d.branchCurrents))f.forEach((_,k)=>near({re:s.branchCurrents[name].re[k],im:s.branchCurrents[name].im[k]},{re:d.branchCurrents[name].re[k],im:d.branchCurrents[name].im[k]},'branch'));
  }
});
function ladder(stages,r=100,c=1e-9){ // parsed circuit bypasses text limits (128 nodes, 256 devices)
  const nodes=Array.from({length:stages},(_,i)=>'n'+(i+1)),components=[{name:'V1',type:'V',from:'n1',to:'0',value:0,ac:{mag:1,phaseDeg:0},lineNumber:2}];
  for(let i=1;i<stages;i++)components.push({name:'R'+i,type:'R',from:'n'+i,to:'n'+(i+1),value:r,lineNumber:2});
  for(let i=1;i<=stages;i++)components.push({name:'C'+i,type:'C',from:'n'+i,to:'0',value:c,lineNumber:2});
  return {nodes,components};
}
test('200-node RC ladder: sparse equals dense and an independent backward impedance recursion',()=>{
  const N=200,f=[1e3,3e5,2e6],circuit=ladder(N),dense=solveLinearAC(circuit,{frequencies:f,solver:'dense'}),sparse=solveLinearAC(circuit,{frequencies:f,solver:'sparse'});
  assertResidual(dense,'dense');assertResidual(sparse,'sparse');
  f.forEach((fk,k)=>{
    const s=Z.make(0,TWO_PI*fk);let zeq=Z.div(Z.make(1,0),Z.mul(s,Z.make(1e-9,0))); // last node: shunt C only
    const zs=new Array(N+1);zs[N]=zeq;
    for(let i=N-1;i>=1;i--){const y=Z.add(Z.mul(s,Z.make(1e-9,0)),Z.div(Z.make(1,0),Z.add(Z.make(100,0),zs[i+1])));zs[i]=Z.div(Z.make(1,0),y);}
    let v=Z.make(1,0);
    for(let i=2;i<=N;i++){v=Z.mul(v,Z.div(zs[i],Z.add(Z.make(100,0),zs[i])));
      if(i%40===0||i===N){near(phasorAt(dense,'n'+i,k),v,'dense ladder n'+i,1e-8);near(phasorAt(sparse,'n'+i,k),v,'sparse ladder n'+i,1e-8);}}
    for(const node of dense.nodes)near(phasorAt(sparse,node,k),phasorAt(dense,node,k),'sparse vs dense '+node);
  });
});
test('text-driven 126-stage ladder honors the .ac card and the existing netlist limits',()=>{
  let text='ladder\nV1 n1 0 AC 1\n';
  for(let i=1;i<126;i++)text+=`R${i} n${i} n${i+1} 100\n`;
  for(let i=1;i<=126;i++)text+=`C${i} n${i} 0 1n\n`;
  text+='.ac dec 5 1k 1meg\n';
  const d=solveLinearAC(text,{solver:'dense'}),s=solveLinearAC(text,{solver:'sparse'});
  assert.equal(d.frequencies.length,16);
  for(const node of ['n2','n60','n126'])d.frequencies.forEach((_,k)=>near(phasorAt(s,node,k),phasorAt(d,node,k),'text ladder'));
});
test('.ac cards: grids come from core logspace/linspace; frequencies option and sweep option',()=>{
  const r=solveLinearAC(lowpass+'\n.ac dec 10 1 1e5\n.end');
  const expected=logspace(0,5,51);
  assert.deepEqual(r.frequencies,expected);
  assert.deepEqual(solveLinearAC(lowpass+'\n.ac oct 3 100 800').frequencies,logspace(2,Math.log10(800),10));
  assert.deepEqual(solveLinearAC(lowpass+'\n.AC LIN 5 100 500').frequencies,[100,200,300,400,500]);
  assert.deepEqual(solveLinearAC(lowpass+'\n.ac dec 10 1 1e5',{sweep:{sweep:'lin',points:2,fstart:10,fstop:20}}).frequencies,[10,20]);
  assert.deepEqual(solveLinearAC(lowpass+'\n.ac dec 10 1 1e5',{frequencies:[7]}).frequencies,[7]);
  assert.deepEqual(parseLinearNetlist(lowpass+'\n.ac dec 10 1 1e5').ac,{sweep:'dec',points:10,fstart:1,fstop:1e5,lineNumber:5});
  assert.deepEqual(solveLinearAC(parseLinearNetlist(lowpass+'\n.ac lin 3 1 3')).frequencies,[1,2,3]);
  assert.equal(acFrequencyGrid({sweep:'dec',points:7,fstart:5,fstop:5}).length,1);
});
test('parser keeps the stimulus on the component and stays unchanged without AC',()=>{
  const p=parseLinearNetlist('t\nV1 a 0 DC 2 AC 3 45\nI1 0 a AC 1\nR1 a 0 1k');
  assert.deepEqual(p.components[0].ac,{mag:3,phaseDeg:45});assert.equal(p.components[0].value,2);
  assert.deepEqual(p.components[1].ac,{mag:1,phaseDeg:0});assert.equal(p.components[1].value,0);
  const plain=parseLinearNetlist('t\nV1 a 0 DC 2\nR1 a 0 1k');
  assert.equal('ac' in plain,false);assert.equal('ac' in plain.components[0],false);
  assert.equal(parseLinearNetlist('t\nV1 a 0 2\nR1 a 0 1k').components[0].value,2);
});
test('DC solution and assembled system ignore AC stimulus and .ac cards',()=>{
  const withAc='t\nV1 in 0 DC 5 AC 2 30\nR1 in out 1k\nR2 out 0 1k\nC1 out 0 1u\n.ac dec 5 1 1k\n.op',without='t\nV1 in 0 DC 5\nR1 in out 1k\nR2 out 0 1k\nC1 out 0 1u\n.op';
  const a=solveLinearDC(withAc),b=solveLinearDC(without);
  assert.deepEqual(a.nodes,b.nodes);
  assert.deepEqual(a.components.map(c=>[c.name,c.voltageDrop,c.current,c.power]),b.components.map(c=>[c.name,c.voltageDrop,c.current,c.power]));
  const sa=assembleLinearNetlist(withAc),sb=assembleLinearNetlist(without);
  assert.deepEqual([sa.G,sa.C,sa.b],[sb.G,sb.C,sb.b]);
  assert.equal(a.nodes.find(n=>n.name==='out').voltage,2.5);
});
test('invalid AC and .ac cards fail with explicit codes and line numbers',()=>{
  const bad=[
    ['V1 a 0 AC',3,'PARSE_ERROR'],['V1 a 0 AC x',3,'PARSE_ERROR'],['V1 a 0 AC -1',3,'PARSE_ERROR'],['V1 a 0 AC 1 y',3,'PARSE_ERROR'],
    ['V1 a 0 DC AC 1',3,'PARSE_ERROR'],['V1 a 0 AC 1 AC 2',3,'PARSE_ERROR'],['V1 a 0 1 DC 2',3,'PARSE_ERROR'],['V1 a 0 AC 1 0 7',3,'NETLIST_UNSUPPORTED'],
    ['V1 a 0 AC 1 μ',3,'PARSE_ERROR'],['V1 a 0 AC 1 0 AC',3,'PARSE_ERROR'],
    ['.ac dec 10 1',3,'PARSE_ERROR'],['.ac foo 10 1 10',3,'PARSE_ERROR'],['.ac dec 0 1 10',3,'PARSE_ERROR'],['.ac dec 1.5 1 10',3,'PARSE_ERROR'],
    ['.ac dec 10 0 10',3,'PARSE_ERROR'],['.ac dec 10 10 1',3,'PARSE_ERROR'],['.ac dec 10 1 zz',3,'PARSE_ERROR'],['.ac dec 10 -1 10',3,'PARSE_ERROR'],
  ];
  for(const [card,line,code] of bad)assert.throws(()=>parseLinearNetlist(`t\nR1 a 0 1k\n${card}`),{code,lineNumber:line},card);
  assert.throws(()=>parseLinearNetlist('t\nR1 a 0 1k\n.ac dec 10 1 10\n.ac dec 10 1 10'),{code:'PARSE_ERROR',lineNumber:4});
  assert.throws(()=>parseLinearNetlist('t\nR1 a 0 1k AC 1'),{code:'NETLIST_UNSUPPORTED',lineNumber:2}); // AC only on V/I
  assert.throws(()=>parseLinearNetlist('t\nR1 a 0 1k\n.ac dec 10 1 10\n+ 5'),{code:'PARSE_ERROR'});
  assert.throws(()=>parseLinearNetlist('t\nR1 a 0 1k\n.tran 1u 1m'),{code:'NETLIST_UNSUPPORTED'});
});
test('solveLinearAC input errors: missing sweep/source, invalid frequencies, maxPoints, singular matrix',()=>{
  assert.throws(()=>solveLinearAC(lowpass),{code:'AC_NO_SWEEP'});
  assert.throws(()=>solveLinearAC('t\nV1 a 0 DC 1\nR1 a 0 1k\n.ac dec 2 1 10'),{code:'AC_NO_SOURCE'});
  for(const bad of [[],[0],[-5],[NaN],[Infinity],['1']])assert.throws(()=>solveLinearAC(lowpass,{frequencies:bad}),{code:'AC_SWEEP'});
  assert.throws(()=>solveLinearAC(lowpass,{frequencies:[1],solver:'lu'}),TypeError);
  assert.throws(()=>solveLinearAC(lowpass,{frequencies:[1],maxPoints:0}),RangeError);
  assert.throws(()=>solveLinearAC(lowpass+'\n.ac dec 100 1 1e9',{maxPoints:100}),{code:'AC_LIMIT'});
  assert.throws(()=>solveLinearAC(lowpass+'\n.ac lin 10001 1 1e9'),{code:'AC_LIMIT'});
  assert.throws(()=>solveLinearAC(lowpass,{frequencies:[1,2,3],maxPoints:2}),{code:'AC_LIMIT'});
  assert.equal(solveLinearAC(lowpass+'\n.ac lin 10000 1 1e4',{solver:'sparse'}).frequencies.length,LINEAR_AC_LIMITS.maxPoints);
  for(const solver of ['dense','sparse']){
    assert.throws(()=>solveLinearAC('float\nI1 0 a AC 1\nR1 b 0 1k',{frequencies:[10,20],solver}),e=>e.code==='SINGULAR_MATRIX'&&e.frequency===10&&/10 Hz/.test(e.message));
  }
});
test('AC solver vendoring: manifest, preserved sources and emitted JS are pinned, existing manifests untouched',async()=>{
  const root=new URL('../assets/vendor/spice-ts/solver/',import.meta.url),ac=JSON.parse(await readFile(new URL('AC.json',root),'utf8'));
  const sha=b=>createHash('sha256').update(b).digest('hex');
  assert.equal(ac.commit,'21159f75ea841530c8cdcaf64e5a98a844d79d47');
  assert.equal(sha(await readFile(new URL('UPSTREAM.json',root))),ac.baseSha256);
  assert.equal(sha(await readFile(new URL('FOUNDATION.json',root))),ac.foundationSha256);
  for(const f of ac.files){
    const bytes=await readFile(new URL('source/'+f.path,root));
    assert.equal(sha(bytes),f.sha256);assert.equal(f.license,'MIT');
    assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),f.gitBlob);
  }
  for(const f of ac.emitted)assert.equal(sha(await readFile(new URL('dist/'+f.path,root))),f.sha256);
});
