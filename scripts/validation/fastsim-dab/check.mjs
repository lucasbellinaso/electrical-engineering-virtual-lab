// Capture the last accepted off-state endpoint, before the gate changes.
// Node-only, isolated copies of the two modules. No writes to the browser runtime.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir = mkdtempSync(join(tmpdir(), 'eevl-dab-'));
const model = JSON.parse(readFileSync('experiments/fast-sim/examples/dab-battery.json'));
for (const c of model.diagram.components) {   // the example asks for no analysis: ask AM3 (mean per period) and the eight switch commands
  if (c.id === 'AM3') Object.assign(c.params, {analysisMean: true, analysisPeriod: '2e-05'});
  if (c.type === 'mosfet') c.params.analysisSwitch = true;
}
function copy(name, change) {
  const path = resolve('assets/js/fastsim',name);
  const text = readFileSync(path,'utf8').replace(/from '([.][^']+)'/g, (_,target) =>
    "from '" + (target === './engine.js' ? './engine.mjs' : new URL(target,pathToFileURL(path)).href) + "'");
  writeFileSync(join(dir,name.replace('.js','.mjs')),change(text));
}
try {
  copy('engine.js', text => {
    const marker = 'if (gt && !q.gPrev) { if (i0 > 0)';
    assert.ok(text.includes(marker));
    return text.replace(marker, 'if (gt && !q.gPrev) { globalThis.dabEdge(qq.id, q.vEnd, q.iEnd); if (i0 > 0)');
  });
  copy('runner.js', text => text);
  const {runModel} = await import(pathToFileURL(join(dir,'runner.mjs')));
  const loader = src => import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
  for (const dt of [50e-9,25e-9]) {
    const edges = new Map();
    globalThis.dabEdge = (id,v,i) => {
      if (!edges.has(id)) edges.set(id,[]);
      edges.get(id).push({v,i});
    };
    model.simulation.dt = dt;
    const result = await runModel(model, {}, {loader});
    const avg = result.signals.analysis_AM3_mean;
    assert.equal(edges.size,8);
    const last = [];
    for (const [id, rows] of edges) {
      assert.equal(rows.length,200,id);
      last.push(...rows.slice(-20));
    }
    const v = last.map(r=>r.v), i = last.map(r=>r.i);
    console.log({dt, count:last.length, vds:[Math.min(...v),Math.max(...v)],
      idrain:[Math.min(...i),Math.max(...i)], finalMeanA:avg.slice(-10).reduce((a,b)=>a+b,0)/10,
      maxPeriodErrorA:Math.max(...avg.map((a,k)=>Math.abs(a-Math.min(15,(k+.5)*.15))))});
    assert.ok(last.every(r=>r.v<0 && r.v>-2 && r.i<0));
  }
} finally {
  delete globalThis.dabEdge;
  rmSync(dir,{recursive:true,force:true});
}
