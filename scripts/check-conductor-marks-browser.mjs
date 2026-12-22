// Real-browser check of the identified-bundle wire marks of FastSim (Etapa U2b): one oblique tick per conductor and the set label, the vertical label that
// does not cover the ticks, and the SVG export (selection only keeps the marks of the selected wires; the bundle wire keeps its thickness and colour).
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-conductor-marks-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot} = page;
const T = 'window.__fastSimTest';
const APP = '/experiments/fast-sim/index.html';
try {
  await size(1366, 800);
  await page.navigate(`${APP}?test=1`);
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');

  // two identified bundles: ABC on a long horizontal wire, ABCN on a wire whose longest segment is vertical
  await ev(`(()=>{const s=${T}.stack, add=(t,x,y,p)=>s.addComponent({type:t,position:{x,y},params:p});
    const b1=add('mux',200,100,{n:3,as:'bundle',conductors:'ABC'}), u1=add('demux',600,100,{n:3,as:'bundle',conductors:'ABC'});
    const b2=add('mux',200,300,{n:4,as:'bundle',conductors:'ABCN'}), u2=add('demux',260,600,{n:4,as:'bundle',conductors:'ABCN'});
    window.__w1=s.addWire({from:{componentId:b1,portId:'y'},to:{componentId:u1,portId:'u'}});
    window.__w2=s.addWire({from:{componentId:b2,portId:'y'},to:{componentId:u2,portId:'u'},vertices:[{x:260,y:350}]});return true})()`);
  await wait(() => ev(`document.querySelectorAll('.eev-conductor-tick').length===7`), 'marks drawn');
  const marks = await ev(`(()=>{const q=(w,c)=>[...document.querySelectorAll('.'+c+'[data-wire="'+w+'"]')];
    const r=(e)=>{const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom}};
    const out={};for(const [k,w] of [['h',window.__w1],['v',window.__w2]]){const ticks=q(w,'eev-conductor-tick'),lab=q(w,'eev-conductor-label')[0];
      out[k]={n:ticks.length,text:lab.textContent,anchor:lab.getAttribute('text-anchor'),lab:r(lab),ticks:ticks.map(r)}}return out})()`);
  assert.deepEqual([marks.h.n, marks.h.text, marks.h.anchor], [3, 'ABC', 'middle']);
  assert.deepEqual([marks.v.n, marks.v.text, marks.v.anchor], [4, 'ABCN', 'start']);
  const overlap = (a, c) => a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b;
  for (const k of ['h', 'v']) for (const t of marks[k].ticks) assert.ok(!overlap(marks[k].lab, t), `${k}: label does not cover a tick`);
  await shot('marks');
  console.log('PASS  one tick per conductor, set label, vertical label starts after the ticks');

  // export: selection keeps only the marks of the selected wire; the bundle wire is thick and coloured in the SVG
  const exp = await ev(`(async()=>{const m=await import('/assets/js/editor/view/canvas-export.js?v=1.1.183');
    ${T}.view.setSelection(['w:'+window.__w1]);const sel=m.canvasSvg(${T}.view,{selection:true}), all=m.canvasSvg(${T}.view);
    const d=(s)=>new DOMParser().parseFromString(s,'image/svg+xml');const a=d(sel),b=d(all);
    return {selTicks:a.querySelectorAll('.eev-conductor-tick').length,selLabels:[...a.querySelectorAll('.eev-conductor-label')].map(e=>e.textContent),
      allTicks:b.querySelectorAll('.eev-conductor-tick').length,allLabels:[...b.querySelectorAll('.eev-conductor-label')].map(e=>e.textContent),
      bundleWires:b.querySelectorAll('.eev-wire[data-bundle]').length,css:b.querySelector('style').textContent}})()`);
  assert.deepEqual([exp.selTicks, exp.selLabels], [3, ['ABC']], 'selection export: only the marks of the selected wire');
  assert.deepEqual([exp.allTicks, exp.allLabels.sort()], [7, ['ABC', 'ABCN']]);
  assert.equal(exp.bundleWires, 2);
  assert.match(exp.css, /\.eev-wire\[data-bundle\]\{stroke-width:5;color:#6b5b95\}/, 'export css keeps the bundle thickness and colour');
  console.log('PASS  SVG export: selection drops the marks of unselected wires; bundle style kept');
  assert.deepEqual(page.runtimeErrors, [], 'no console errors');
  console.log('PASS  no console errors');
} finally {
  await page.close();
}
