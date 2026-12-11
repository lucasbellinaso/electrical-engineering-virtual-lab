import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {acBodeSpec,tranWaveformSpec,MAX_DEFAULT_SIGNALS} from '../assets/js/circuits/analysis-figures.js';
import {buildPlot} from '../experiments/scripts/figures-plot.js';
import {renderHeadlessFigure} from '../experiments/scripts/headless-figures.js';

const RC_AC='rc\nV1 in 0 DC 0 AC 1 0\nR1 in out 1k\nC1 out 0 159.15494309189535n\n.ac dec 10 10 100k\n.end\n';
const RC_TRAN='rc step\nV1 in 0 PULSE(0 1 0 1p 1p 1 2)\nR1 in out 1k\nC1 out 0 1u\n.tran 10u 5m\n.end\n';

test('Bode spec: two linked axes (dB and degrees) with the -3 dB / -45 deg point at fc, drawn by the EEVL Scripts plot builder',()=>{
  const ac=runCircuitAnalysis({kind:'ac',netlist:RC_AC}).result;
  const {spec,shown}=acBodeSpec(ac,{signals:['out']});
  assert.deepEqual(shown,['out']);
  assert.equal(spec.axes.length,2);assert.equal(spec.axes[0].xscale,'log');
  assert.deepEqual(spec.axes.map(a => a.xunit), ['Hz','Hz']);
  const k=ac.frequencies.findIndex(f=>Math.abs(f-1000)<1e-6);
  assert.ok(Math.abs(spec.axes[0].traces[0].y[k]+10*Math.log10(2))<1e-6);
  assert.ok(Math.abs(spec.axes[1].traces[0].y[k]+45)<1e-6);
  const {data,layout}=buildPlot(spec);
  assert.equal(data.length,2);assert.equal(layout.xaxis.type,'log');assert.equal(layout.xaxis2.type,'log');
});
test('waveform spec: V(out) follows 1-exp(-t/RC) and renders to headless SVG with the shared renderer',async()=>{
  const tr=runCircuitAnalysis({kind:'tran',netlist:RC_TRAN}).result;
  const {spec}=tranWaveformSpec(tr,{signals:['out','in'],label:n=>n.toUpperCase()});
  assert.equal(spec.axes[0].xunit, 's');
  assert.equal(tranWaveformSpec(tr,{xunit:null}).spec.axes[0].xunit, null);
  const out=spec.axes[0].traces[0];assert.equal(out.name,'OUT');
  const i=out.x.findIndex(t=>t>=1e-3);assert.ok(Math.abs(out.y[i]-(1-Math.exp(-out.x[i]/1e-3)))<5e-3);
  const blob=renderHeadlessFigure({format:'svg',spec});
  const svg=await blob.text();assert.match(svg,/^<svg /);assert.match(svg,/<path /);
});
test('defaults cap the number of traces and report what was hidden; unknown signals are ignored',()=>{
  const nodes=Array.from({length:12},(_,i)=>'n'+i);
  const fake={nodes:['0',...nodes],time:[0,1],nodeVoltages:Object.fromEntries(nodes.map(n=>[n,[0,1]]))};
  const r=tranWaveformSpec(fake);assert.equal(r.shown.length,MAX_DEFAULT_SIGNALS);assert.equal(r.hidden,12-MAX_DEFAULT_SIGNALS);
  assert.deepEqual(tranWaveformSpec(fake,{signals:['n1','zzz']}).shown,['n1']);
});
