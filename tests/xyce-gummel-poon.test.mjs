import test from 'node:test';
import assert from 'node:assert/strict';
import {GUMMEL_POON_XYCE_CASES as cases} from '../scripts/benchmarks/xyce-gummel-poon.mjs';
import {EQUIVALENT_XYCE_TEMPERATURE_C} from '../scripts/benchmarks/xyce-extended-dc.mjs';
import {loadXyceCases} from '../scripts/benchmarks/xyce-suite.mjs';

const fixture = name => cases.find(item => item.id === `bjt-gp-${name}`);

test('the shared loader selects Gummel–Poon, linear and extended fixtures by mode', async () => {
  const ids = fixtures => fixtures.map(item => item.id);
  const gp = ids(await loadXyceCases('gummel-poon'));
  assert.equal(gp.length, 9);
  assert.deepEqual(gp, ids(cases));

  const linear = ids(await loadXyceCases());
  assert.equal(linear.length, 7);
  assert.deepEqual(ids(await loadXyceCases(false)), linear);
  assert.deepEqual(ids(await loadXyceCases('linear')), linear);

  const extended = ids(await loadXyceCases(true));
  assert.equal(extended.length, 22);
  assert.deepEqual(ids(await loadXyceCases('extended')), extended);
  await assert.rejects(() => loadXyceCases('unknown'), /Unknown Xyce fixture suite/);
});

for (const item of cases) {
  test(`Gummel–Poon DC fixture: ${item.id} satisfies its independent reference and KCL`, () => {
    const output = item.runEEVL();
    const validation = item.validate(output);
    assert.equal(validation.valid, true, JSON.stringify(validation));
    assert.equal(validation.metrics.comparedPoints, item.metadata.points.length);
    assert.ok(validation.metrics.maxNormalized <= 1);
    assert.ok(validation.metrics.kclAmperes <= item.metadata.tolerances.kclAmperes);
  });
}

test('Xyce adapter isolates the intrinsic level-1 model at the fixed EEVL thermal voltage', () => {
  const temperature = EQUIVALENT_XYCE_TEMPERATURE_C;
  for (const item of cases) {
    assert.ok(item.xyceNetlist.includes('LEVEL=1'));
    assert.ok(item.xyceNetlist.includes('GMIN=0'));
    assert.ok(item.xyceNetlist.includes(`TNOM=${temperature}`));
    assert.ok(item.xyceNetlist.includes(`TEMP=${temperature}`));
    assert.doesNotMatch(item.eevlNetlist, /\b(?:LEVEL|TNOM|TEMP)=/);
    for (const key of ['vaf', 'var', 'ikf', 'ikr']) {
      const field = `${key.toUpperCase()}=${item.metadata.parameters[key]}`;
      assert.ok(item.xyceNetlist.includes(field));
      assert.ok(item.eevlNetlist.includes(field));
    }
  }
});

test('mirrored NPN and PNP operating points reverse all supply current signs', () => {
  const npn = fixture('op-npn').runEEVL().rows[0].values;
  const pnp = fixture('op-pnp').runEEVL().rows[0].values;
  assert.ok(npn[0] < 0 && npn[1] < 0 && npn[2] > 0);
  npn.forEach((value, channel) => assert.ok(Math.abs(value + pnp[channel]) < 1e-15));
});

test('separate Early fixtures vary output conductance and high injection fixtures exercise gain roll-off', () => {
  for (const [direction, channel] of [['forward', 0], ['reverse', 2]]) {
    const early = fixture(`early-${direction}`).runEEVL().rows;
    const [low, high] = direction === 'forward' ? [early[0], early.at(-1)] : [early.at(-1), early[0]];
    assert.ok(Math.abs(high.values[channel]) > 1.2 * Math.abs(low.values[channel]));
    assert.ok(Math.abs(high.values[1] - low.values[1]) < 1e-12);

    const injection = fixture(`injection-${direction}`).runEEVL().rows;
    const gain = row => Math.abs(row.values[channel] / row.values[1]);
    assert.ok(gain(injection.at(-1)) < gain(injection[0]) / 4);
  }
});

test('combined saturation samples include a collector current sign change', () => {
  const {rows} = fixture('combined-saturation').runEEVL();
  assert.equal(rows[0].x, 0);
  assert.ok(rows[0].values[0] > 0 && rows.at(-1).values[0] < 0);
});

test('Xyce CSV validation preserves the descending grid and rejects incomplete or invalid output', () => {
  const item = fixture('early-reverse');
  const output = item.runEEVL();
  const csvHeader = 'V(E),I(VC),I(VB),I(VE)\n';
  const csv = csvHeader + output.rows.map(({x, values}) => [x, ...values].join(',')).join('\n');
  const parsed = item.parseXyceCSV(csv);
  assert.deepEqual(parsed.rows, output.rows);
  assert.equal(item.validate(parsed).valid, true);
  assert.throws(() => item.parseXyceCSV('V(E),I(VC)\n1,0'), /Missing/);
  assert.throws(() => item.parseXyceCSV('V(E),I(VC),I(VB),I(VC)\n1,0,0,0'), /Duplicate/);
  assert.throws(() => item.parseXyceCSV(csvHeader + '1,0,,0'), /Malformed/);
  assert.throws(() => item.parseXyceCSV(csvHeader + '1,0,NaN,0'), /Nonfinite/);
  assert.throws(() => item.validate({...parsed, rows: parsed.rows.slice(1)}), /Incomplete/);
  assert.throws(() => item.validate({...parsed, rows: parsed.rows.toReversed()}), /grid mismatch/);
  const duplicated = [...parsed.rows];
  duplicated[1] = duplicated[0];
  assert.throws(() => item.validate({...parsed, rows: duplicated}), /grid mismatch/);
  assert.equal(item.validate({...output, converged: false, stats: {failed: [1]}}).valid, false);
});

test('collector load comparison rejects independent analytic error or a nonconverged operating point', () => {
  const item = fixture('op-collector-load');
  const output = item.runEEVL();
  const changed = structuredClone(output);
  changed.rows[0].values[0] += 0.01;
  assert.equal(item.validate(changed).valid, false);
  assert.equal(item.validate({...output, converged: false}).valid, false);
});
