import test from 'node:test';
import assert from 'node:assert/strict';
import { bjtEval, validateBjtParams } from '../assets/js/circuits/bjt-model.js';
import { DIODE_MAX_EXPONENT } from '../assets/js/circuits/diode-model.js';
import { solveNonlinearDC } from '../assets/js/circuits/nonlinear-dc.js';

const ebersMoll = Object.freeze({
  type: 'npn', is: 3e-15, bf: 120, br: 3, vt: 0.025852, gmin: 0,
});
const gummelPoon = Object.freeze({
  ...ebersMoll, vaf: 18, var: 6, ikf: 0.8e-3, ikr: 1.1e-3, gmin: 2e-7,
});
const biases = [[0.67, -2.1], [-1.4, 0.65], [0.68, 0.60], [-0.3, -0.1]];
const chargeParameters = ['vaf', 'var', 'ikf', 'ikr'];
const jacobian = ['dIcDvbe', 'dIcDvbc', 'dIbDvbe', 'dIbDvbc'];

function near(actual, expected, label, relative = 3e-13, absolute = 2e-18) {
  const tolerance = absolute + relative * Math.abs(expected);
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);
}

test('Gummel-Poon DC terminal currents agree with the base-charge equations and conserve current', () => {
  const { is, vt, bf, br, vaf, var: reverseEarlyVoltage, ikf, ikr, gmin } = gummelPoon;
  for (const [vbe, vbc] of biases) {
    const forward = is * Math.expm1(vbe / vt) + gmin * vbe;
    const reverse = is * Math.expm1(vbc / vt) + gmin * vbc;
    const den = 1 - vbc / vaf - vbe / reverseEarlyVoltage, q2 = forward / ikf + reverse / ikr;
    const inverseCharge = q2 < 0 ? den : 2 * den / (1 + Math.sqrt(1 + 4 * q2));
    const beCurrent = forward / bf;
    const bcCurrent = reverse / br;
    const transport = (forward - reverse) * inverseCharge;
    const actual = bjtEval(vbe, vbc, gummelPoon);
    near(actual.ic, transport - bcCurrent, 'collector');
    near(actual.ib, beCurrent + bcCurrent, 'base');
    near(actual.ie, -transport - beCurrent, 'emitter');
    near(actual.ic + actual.ib + actual.ie, 0, 'KCL');
  }
});

test('Gummel-Poon DC Jacobian agrees with central differences at each junction', () => {
  const step = 1e-6;
  for (const [vbe, vbc] of biases) {
    const actual = bjtEval(vbe, vbc, gummelPoon);
    const bePlus = bjtEval(vbe + step, vbc, gummelPoon);
    const beMinus = bjtEval(vbe - step, vbc, gummelPoon);
    const bcPlus = bjtEval(vbe, vbc + step, gummelPoon);
    const bcMinus = bjtEval(vbe, vbc - step, gummelPoon);
    const slopes = [
      (bePlus.ic - beMinus.ic) / (2 * step),
      (bcPlus.ic - bcMinus.ic) / (2 * step),
      (bePlus.ib - beMinus.ib) / (2 * step),
      (bcPlus.ib - bcMinus.ib) / (2 * step),
    ];
    for (const [index, key] of jacobian.entries()) {
      near(actual[key], slopes[index], `${key} at (${vbe}, ${vbc})`, 2e-7, 2e-13);
    }
    assert.equal(actual.gm, actual.dIcDvbe);
  }
});

test('Gummel-Poon emission and recombination parameters produce consistent DC derivatives',()=>{
 const p={type:'npn',is:1e-14,bf:100,br:2,nf:1.08,nr:1.02,ise:2e-16,ne:1.7,isc:3e-16,nc:1.4,bjtModel:'gummel-poon',vaf:45,var:8,ikf:2e-3,ikr:4e-3};
 const h=1e-7;
 for(const [vbe,vbc] of [[0.62,-0.4],[0.12,-0.15]]){
  const e=bjtEval(vbe,vbc,p),be=bjtEval(vbe+h,vbc,p),bm=bjtEval(vbe-h,vbc,p),ce=bjtEval(vbe,vbc+h,p),cm=bjtEval(vbe,vbc-h,p);
  for(const [actual,fd,label] of [[e.dIcDvbe,(be.ic-bm.ic)/(2*h),'ic/be'],[e.dIcDvbc,(ce.ic-cm.ic)/(2*h),'ic/bc'],[e.dIbDvbe,(be.ib-bm.ib)/(2*h),'ib/be'],[e.dIbDvbc,(ce.ib-cm.ib)/(2*h),'ib/bc']])
   assert.ok(Math.abs(actual-fd)<2e-5*Math.max(1,Math.abs(fd)),`${label}: ${actual} != ${fd}`);
 }
});

test('forward Early voltage gives a collector slope at constant vbe', () => {
  const model = { ...ebersMoll, vaf: 18 };
  const vbe = 0.67;
  const first = bjtEval(vbe, -1.5, model);
  const second = bjtEval(vbe, -4.8, model);
  // The reverse junction currents are at their saturation limit at both biases.
  const expected = model.is * Math.exp(vbe / model.vt) / model.vaf;
  near((second.ic - first.ic) / 3.3, expected, 'output slope');
  near(-first.dIcDvbc, expected, 'output conductance');
  assert.equal(first.ib, second.ib);
});

test('the forward knee current rolls off beta at high injection', () => {
  const model = { ...ebersMoll, ikf: 0.8e-3 };
  const beta = (forwardCurrent) => {
    const vbe = model.vt * Math.log1p(forwardCurrent / model.is);
    const { ic, ib } = bjtEval(vbe, -2.5, model);
    return ic / ib;
  };
  const low = beta(0.001 * model.ikf);
  const high = beta(100 * model.ikf);
  near(low, model.bf, 'low-injection beta', 0.002);
  const expectedHigh = 2 * model.bf / (1 + Math.sqrt(401));
  near(high, expectedHigh, 'high-injection beta', 2e-10);
});

test('Gummel-Poon DC retains the junction exponential continuation and its slope', () => {
  const model = { ...ebersMoll, is: 3e-34, ikf: 0.02 };
  const cutoff = DIODE_MAX_EXPONENT * model.vt;
  const vbe = cutoff + 1.5 * model.vt;
  const vbc = -1;
  const conductance = model.is * Math.exp(DIODE_MAX_EXPONENT) / model.vt;
  const forward = model.is * Math.expm1(DIODE_MAX_EXPONENT) + conductance * (vbe - cutoff);
  const reverse = model.is * Math.expm1(vbc / model.vt);
  const charge = (1 + Math.sqrt(1 + 4 * forward / model.ikf)) / 2;
  const actual = bjtEval(vbe, vbc, model);
  near(actual.ic, (forward - reverse) / charge - reverse / model.br, 'limited collector');
  near(actual.ib, forward / model.bf + reverse / model.br, 'limited base');
  near(actual.dIbDvbe, conductance / model.bf, 'continued base slope');

  const step = 1e-6;
  const plus = bjtEval(vbe + step, vbc, model);
  const minus = bjtEval(vbe - step, vbc, model);
  near(actual.dIcDvbe, (plus.ic - minus.ic) / (2 * step), 'continued collector slope', 2e-7);
});

test('Gummel-Poon DC preserves PNP mirroring and emitter-collector exchange', () => {
  const pnp = { ...gummelPoon, type: 'pnp' };
  const reverseModel = {
    ...gummelPoon,
    bf: gummelPoon.br,
    br: gummelPoon.bf,
    vaf: gummelPoon.var,
    var: gummelPoon.vaf,
    ikf: gummelPoon.ikr,
    ikr: gummelPoon.ikf,
  };
  for (const [vbe, vbc] of biases) {
    const forward = bjtEval(vbe, vbc, gummelPoon);
    const mirrored = bjtEval(-vbe, -vbc, pnp);
    for (const key of ['ic', 'ib', 'ie']) assert.equal(mirrored[key], -forward[key], key);
    for (const key of jacobian) assert.equal(mirrored[key], forward[key], key);
    assert.equal(mirrored.region, forward.region);

    const reversed = bjtEval(vbc, vbe, reverseModel);
    near(reversed.ic, forward.ie, 'collector becomes emitter');
    near(reversed.ie, forward.ic, 'emitter becomes collector');
    near(reversed.ib, forward.ib, 'base stays the same');
  }
});

test('Newton recovers when its trial junction voltage leaves the Early domain', () => {
  const supply = 5;
  const collector = 0.9;
  const resistance = 1e6;
  const is = 1e-14;
  const bf = 100;
  const vaf = 0.1;
  // The fixed collector voltage reduces base KCL to a scalar equation.
  const baseCurrent = (base) => is * Math.expm1(base / ebersMoll.vt) / bf +
    is * Math.expm1((base - collector) / ebersMoll.vt);
  let low = 0;
  let high = collector;
  for (let step = 0; step < 60; step++) {
    const middle = (low + high) / 2;
    if ((supply - middle) / resistance > baseCurrent(middle)) low = middle;
    else high = middle;
  }
  const base = (low + high) / 2;
  const forward = is * Math.expm1(base / ebersMoll.vt);
  const reverse = is * Math.expm1((base - collector) / ebersMoll.vt);
  const collectorCurrent = (forward - reverse) * (1 - (base - collector) / vaf) - reverse;

  for (const [type, polarity] of [['NPN', 1], ['PNP', -1]]) {
    const netlist = `Early domain
VB vcc 0 ${polarity * supply}
RB vcc b ${resistance}
VC c 0 ${polarity * collector}
Q1 c b 0 m
.model m ${type}(LEVEL=1 IS=${is} BF=${bf} BR=1 VAF=${vaf})
.end`;
    for (const sourceStepping of [false, true]) {
      const result = solveNonlinearDC(netlist, {
        sourceStepping, gmin: 0, reltol: 1e-10, vntol: 1e-12, abstol: 1e-15,
      });
      assert.ok(result.converged, `${type} Newton: ${result.reason}`);
      near(result.nodeVoltages.b, polarity * base, `${type} base voltage`, 2e-10);
      near(result.bjts[0].ib, polarity * baseCurrent(base), `${type} base current`, 2e-9);
      near(result.bjts[0].ic, polarity * collectorCurrent, `${type} collector current`, 2e-9);
      assert.ok(result.maxKclResidual < 1e-13, `${type} KCL: ${result.maxKclResidual}`);
    }
  }
});

test('zero charge parameters reproduce Ebers-Moll results exactly', () => {
  for (const type of ['npn', 'pnp']) {
    const model = { ...ebersMoll, type, gmin: 1e-12 };
    const disabled = { ...model, vaf: 0, var: 0, ikf: 0, ikr: 0 };
    const explicit = { ...disabled, bjtModel: 'gummel-poon' };
    const polarity = type === 'pnp' ? -1 : 1;
    for (const [vbe, vbc] of [...biases, [0, 0], [2.5, -1]]) {
      const expected = bjtEval(polarity * vbe, polarity * vbc, model);
      assert.deepEqual(bjtEval(polarity * vbe, polarity * vbc, disabled), expected);
      assert.deepEqual(bjtEval(polarity * vbe, polarity * vbc, explicit), expected);
    }
  }
});

test('Gummel-Poon DC rejects invalid parameters and points outside the base-charge domain', () => {
  for (const key of chargeParameters) {
    for (const value of [-1, Infinity, NaN, '1', null]) {
      assert.throws(
        () => validateBjtParams({ ...ebersMoll, [key]: value }),
        RangeError,
        `${key} = ${value}`,
      );
    }
  }
  const domainError = { name: 'RangeError', code: 'BJT_GP_DOMAIN' };
  assert.throws(() => bjtEval(0, 1, { ...ebersMoll, vaf: 1 }), domainError);
  assert.throws(() => bjtEval(1.1, 0, { ...ebersMoll, var: 1 }), domainError);
  // Xyce/SPICE uses qB=q1 for q2<0; it does not continue the square-root branch.
  for (const ikf of [4e-6, 3e-6]) {
    const result=bjtEval(-2.5, 0, { ...ebersMoll, is: 1e-6, ikf });
    assert.ok(Number.isFinite(result.ic));
  }
});
