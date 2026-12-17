// Compare locally regenerated runs with the immutable #316 study.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const study = '980a37e6d80422c7ef19d82568e6e396a2f4eda8';
const dir = 'scripts/validation/fastsim-diode-merged';
const before = name => execFileSync('git', ['show', study + ':' + dir + '/' + name]);
const after = name => readFileSync(dir + '/' + name);
const matrix = read => [0, 1].flatMap(i => JSON.parse(read('matrix-final-' + i + '.json')).results);
assert.deepEqual(after('boundaries.json'), before('boundaries.json'));
const original = matrix(before), current = matrix(after);
assert.equal(original.length, 45);
assert.equal(current.length, 45);
let recovered = 0;
for (const row of original) {
  const match = current.filter(r => r.mode === row.mode && r.dt === row.dt && r.roff === row.roff);
  assert.equal(match.length, 1);
  const [r] = match;
  assert.ok(!r.error && r.stats.steps === 1e6/r.dt);
  assert.ok([...r.phaseRms, r.meanVab, r.rmsPeriodMeanVab, r.torqueFinal, r.speedFinal, r.lossMeanW].every(Number.isFinite));
  if (row.error) {
    assert.equal(r.mode, 'precise');
    assert.ok(r.stats.recoverySplits > 0);
    console.log(r.dt, r.roff, r.stats.recoverySplits, r.speedFinal, r.torqueFinal);
    recovered++;
  } else {
    for (const entry of [row,r]) {
      delete entry.wallMs;
      delete entry.stats.wallMs;
    }
    assert.deepEqual(r,row);
  }
}
assert.equal(recovered,7);
