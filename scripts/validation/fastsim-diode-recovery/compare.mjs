// Run from repository root with an unmodified base checkout as argv[2].
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createNetwork } from '../../../assets/js/fastsim/network.js';

const { createNetwork: original } = await import(pathToFileURL(resolve(process.argv[2], 'assets/js/fastsim/network.js')));
const { spec, cases } = JSON.parse(readFileSync('tests/fixtures/fastsim-diode-foc.json'));
for (const c of cases) {
  for (const e of spec.elements) if (e.kind === 'IGBTD') e.roff = c.roff;
  for (const create of [original, createNetwork]) {
    const net = create(spec), st = net.stepper(c.dt, {locateDiodes:true, preciseDiodes:true, tauQuant:1/256});
    const d = net.diodeIds.indexOf(c.id), i = net.outputIndex(c.id + '.i');
    const x = Float64Array.from(c.x);
    st.diodeStates.set(c.diodes);
    const rows = [];
    st.setSubStepHook((h, a, b, sw, offset) => {
      rows.push({end:offset+h, on:st.diodeStates[d], current:b[i]});
    }, {allOutputs:true});
    const run = () => st.stepEvents(x, c.u, c.sw, [], undefined, undefined, c.duration);
    if (create === original) {
      assert.throws(run, {code:'DIODE_REFINEMENT_FAILED'});
      assert.equal(rows.length, 0);
      assert.deepEqual([...x], c.x);
      assert.deepEqual([...st.diodeStates], c.diodes);
    } else {
      run();
      const crossing = rows.find((r, j) => r.on && rows[j+1]?.on === 0);
      console.log(c.id, c.dt*1e6, c.roff, {
        deltaFs:(crossing.end-c.referenceSeconds)*1e15,
        residualPA:crossing.current*1e12,
        retries:st.stats().recoverySplits
      });
    }
  }
}
