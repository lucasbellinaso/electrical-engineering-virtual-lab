// Original MIT fixtures. Xyce is an external reference and development tool.
import {runCircuitAnalysis} from '../../assets/js/circuits/analysis-core.js';
import {DC_VALIDATION_OPTIONS, EQUIVALENT_XYCE_TEMPERATURE_C} from './xyce-extended-dc.mjs';

const VT = 0.025852;
const TEMPERATURE = EQUIVALENT_XYCE_TEMPERATURE_C;
const REFERENCE_GUIDE = 'https://xyce.sandia.gov/files/xyce/Xyce_Reference_Guide_7.6.pdf#page=240';
const BASE_MODEL = Object.freeze({is: 2e-16, bf: 120, br: 4, vaf: 0, var: 0, ikf: 0, ikr: 0});
const COMBINED = Object.freeze({vaf: 35, var: 12, ikf: 0.002, ikr: 0.0015});
const CURRENT_PROBES = Object.freeze(['I(VC)', 'I(VB)', 'I(VE)']);

// Closed-form level-1 reference in its exponential domain (Sandia guide §2.3.17.1).
// Mirrors PNP, then converts terminal currents to the signs of the supplying sources.
function supplyCurrents({b, c, e}, type, {is, bf, br, vaf, var: reverseEarly, ikf, ikr}) {
  const sign = type === 'PNP' ? -1 : 1;
  const vbe = sign * (b - e);
  const vbc = sign * (b - c);
  const forward = is * Math.expm1(vbe / VT);
  const reverse = is * Math.expm1(vbc / VT);
  const early = 1 - (vbc / (vaf || Infinity) + vbe / (reverseEarly || Infinity));
  const injection = forward / (ikf || Infinity) + reverse / (ikr || Infinity);
  const transport = 2 * early * (forward - reverse) / (1 + Math.sqrt(1 + 4 * injection));
  return [
    sign * (reverse / br - transport),
    -sign * (forward / bf + reverse / br),
    sign * (forward / bf + transport)
  ];
}

function parseDC(text, axis, probes) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const headers = header.split(',').map(value => value.trim().toUpperCase());
  if (new Set(headers).size !== headers.length) throw new Error('Duplicate DC CSV columns');
  const fields = (axis ? [axis, ...probes] : probes).map(field => headers.indexOf(field.toUpperCase()));
  if (!lines.length || fields.includes(-1)) throw new Error('Missing DC CSV columns/data');
  const rows = lines.map(line => {
    const cells = line.split(',');
    if (cells.length !== headers.length || cells.some(value => !value.trim())) throw new Error('Malformed DC CSV row');
    const numbers = cells.map(Number);
    if (!numbers.every(Number.isFinite)) throw new Error('Nonfinite DC CSV data');
    const values = fields.map(index => numbers[index]);
    return axis ? {x: values[0], values: values.slice(1)} : {x: 0, values};
  });
  return {rows, converged: true, residual: null, stats: null};
}

function makeCase({id, type, model, bias, body, sweep, opValue, probes = CURRENT_PROBES, reference, kcl}) {
  const parameters = {...BASE_MODEL, ...model};
  const parameterCard = Object.entries(parameters).map(([key, value]) => `${key.toUpperCase()}=${value}`).join(' ');
  const card = sweep ? `.dc ${sweep.source} ${sweep.start} ${sweep.stop} ${sweep.step}` : '.op';
  const node = sweep?.source.slice(1).toLowerCase();
  const axis = sweep ? `V(${node})` : null;
  const points = sweep
    ? Array.from({length: Math.round((sweep.stop - sweep.start) / sweep.step) + 1}, (_, index) => sweep.start + index * sweep.step)
    : [0];
  const kind = sweep ? 'dc' : 'op';
  const eevlNetlist = [
    id, body, `.model DUT ${type}(${parameterCard})`, card, '.end', ''
  ].join('\n');
  const xyceNetlist = [
    id, body,
    `.model DUT ${type}(LEVEL=1 ${parameterCard} NF=1 NR=1 NKF=0.5 ISE=0 ISC=0 RB=0 RC=0 RE=0 CJE=0 CJC=0 CJS=0 TF=0 TR=0 TNOM=${TEMPERATURE})`,
    // Xyce's single-point DC sweep writes the same OP to a DC CSV.
    sweep ? card : `.dc VC ${opValue} ${opValue} 1`,
    `.options device GMIN=0 TEMP=${TEMPERATURE}`,
    '.options nonlin RELTOL=1e-10 ABSTOL=1e-15',
    `.print dc format=csv precision=16 ${(axis ? [axis, ...probes] : probes).join(' ')}`,
    '.end', ''
  ].join('\n');
  const units = probes.map(probe => probe.startsWith('V') ? 'V' : 'A');
  const tolerances = {
    absolute: units.map(unit => unit === 'V' ? 1e-10 : 1e-12),
    relative: 1e-8, gridRelative: 1e-12, kclAmperes: 1e-11
  };
  const metadata = {
    category: 'gummel-poon-dc', units, probes, axis, axisUnit: sweep ? 'V' : null, points, tolerances,
    parameters: {type, ...parameters}, bias, sweep,
    reference: kcl ? 'Level-1 current equations and independent bisection of the collector load line' : 'Closed-form level-1 current equations',
    referenceGuide: REFERENCE_GUIDE,
    thermalContract: {eevlFixedVt: VT, xyceTempC: TEMPERATURE, xyceTnomC: TEMPERATURE},
    currentSign: 'Current into each ideal source from its positive terminal',
    modelLimits: 'Ideal intrinsic device, unit area, GMIN=0, positive Early denominator and ordinary exponential range. No temperature sweep or reverse leakage equivalence implied.'
  };
  const expected = (x) => reference
    ? reference(parameters)
    : supplyCurrents(sweep ? {...bias, [node]: x} : bias, type, parameters);
  const kclError = (values) => kcl ? kcl(values) : Math.abs(values.reduce((sum, value) => sum + value, 0));
  const channels = probes.map(probe => [probe[0] === 'V' ? 'nodeVoltages' : 'branchCurrents', probe.slice(2, -1)]);
  function runEEVL() {
    const {result} = runCircuitAnalysis({
      kind, netlist: eevlNetlist, options: sweep ? {options: DC_VALIDATION_OPTIONS} : DC_VALIDATION_OPTIONS
    });
    const grid = sweep ? Array.from(result.sweep) : [0];
    const rows = grid.map((x, index) => ({
      x, values: channels.map(([category, name]) => sweep ? result[category][name][index] : result[category][name])
    }));
    const stats = sweep ? {failed: result.failed} : {iterations: result.iterations, reason: result.reason};
    return {rows, converged: result.converged, stats, residual: sweep ? null : result.maxKclResidual};
  }
  function validate(output) {
    if (!output.converged) {
      return {valid: false, metrics: {stats: output.stats}, reason: 'DC operating point did not converge'};
    }
    if (output.rows.length !== points.length) throw new Error('Incomplete DC comparison grid');
    let maxNormalized = 0;
    let kclAmperes = 0;
    const perChannelAbsolute = probes.map(() => 0);
    for (const [index, {x, values}] of output.rows.entries()) {
      const point = points[index];
      if (!Number.isFinite(x) || Math.abs(x - point) > tolerances.gridRelative * Math.max(1, Math.abs(point))) {
        throw new Error('DC grid mismatch');
      }
      if (values.length !== probes.length || !values.every(Number.isFinite)) throw new Error('Invalid DC values');
      const target = expected(point);
      values.forEach((value, channel) => {
        const error = Math.abs(value - target[channel]);
        const limit = tolerances.absolute[channel] + tolerances.relative * Math.abs(target[channel]);
        maxNormalized = Math.max(maxNormalized, error / limit);
        perChannelAbsolute[channel] = Math.max(perChannelAbsolute[channel], error);
      });
      kclAmperes = Math.max(kclAmperes, kclError(values));
    }
    const residual = output.residual;
    const residualOK = residual === null || Number.isFinite(residual) && residual <= tolerances.kclAmperes;
    return {
      valid: maxNormalized <= 1 && kclAmperes <= tolerances.kclAmperes && residualOK,
      metrics: {
        maxAbsolute: Math.max(...perChannelAbsolute), maxNormalized, perChannelAbsolute,
        kclAmperes, residual, comparedPoints: points.length, stats: output.stats
      },
      reason: 'Analytic error, KCL, or residual exceeded fixed tolerance'
    };
  }
  return Object.freeze({id, kind, metadata, eevlNetlist, xyceNetlist, runEEVL, parseXyceCSV: text => parseDC(text, axis, probes), validate});
}

function voltageBiased(id, {type = 'NPN', model, bias, sweep}) {
  const {b, c, e} = bias;
  const body = `VC c 0 DC ${c}\nVB b 0 DC ${b}\nVE e 0 DC ${e}\nQ1 c b e DUT`;
  return makeCase({id, type, model, bias, body, sweep, opValue: c});
}

const load = Object.freeze({b: 0.765, e: 0, supply: 4.5, resistance: 750});
const loadCase = makeCase({
  id: 'bjt-gp-op-collector-load', type: 'NPN', model: COMBINED, bias: load, opValue: load.supply,
  body: `VC supply 0 DC ${load.supply}\nR1 supply c ${load.resistance}\nVB b 0 DC ${load.b}\nVE e 0 DC ${load.e}\nQ1 c b e DUT`,
  probes: ['V(c)', ...CURRENT_PROBES],
  reference(parameters) {
    const currents = c => supplyCurrents({b: load.b, c, e: load.e}, 'NPN', parameters);
    let lower = 0;
    let upper = load.supply;
    // Current through the resistor must agree with current into the collector.
    const loadResidual = c => (load.supply - c) / load.resistance + currents(c)[0];
    if (!(loadResidual(lower) > 0 && loadResidual(upper) < 0)) throw new Error('Missing collector load-line bracket');
    for (let i = 0; i < 60; i++) {
      const mid = (lower + upper) / 2;
      if (loadResidual(mid) > 0) lower = mid;
      else upper = mid;
    }
    const collector = (lower + upper) / 2;
    return [collector, ...currents(collector)];
  },
  kcl([collector, supplyCurrent, baseCurrent, emitterCurrent]) {
    return Math.max(
      Math.abs(supplyCurrent + (load.supply - collector) / load.resistance),
      Math.abs(supplyCurrent + baseCurrent + emitterCurrent)
    );
  }
});

export const GUMMEL_POON_XYCE_CASES = Object.freeze([
  voltageBiased('bjt-gp-op-npn', {model: COMBINED, bias: {b: 1.105, c: 3.35, e: 0.35}}),
  voltageBiased('bjt-gp-op-pnp', {type: 'PNP', model: COMBINED, bias: {b: -1.105, c: -3.35, e: -0.35}}),
  voltageBiased('bjt-gp-op-ebers-moll-limit', {bias: {b: 0.73, c: 1.4, e: 0}}),
  voltageBiased('bjt-gp-early-forward', {
    model: {vaf: 35}, bias: {b: 0.715, c: 0.9, e: 0}, sweep: {source: 'VC', start: 0.9, stop: 10.9, step: 0.5}
  }),
  voltageBiased('bjt-gp-early-reverse', {
    model: {var: 12}, bias: {b: 0.715, c: 0, e: 10.9}, sweep: {source: 'VE', start: 10.9, stop: 0.9, step: -0.5}
  }),
  voltageBiased('bjt-gp-injection-forward', {
    model: {ikf: 0.002}, bias: {b: 0.58, c: 2, e: 0}, sweep: {source: 'VB', start: 0.58, stop: 0.88, step: 0.025}
  }),
  voltageBiased('bjt-gp-injection-reverse', {
    model: {ikr: 0.0015}, bias: {b: 0.58, c: 0, e: 2}, sweep: {source: 'VB', start: 0.58, stop: 0.88, step: 0.025}
  }),
  voltageBiased('bjt-gp-combined-saturation', {
    model: COMBINED, bias: {b: 0.79, c: 0, e: 0}, sweep: {source: 'VC', start: 0, stop: 0.22, step: 0.02}
  }),
  loadCase
]);
