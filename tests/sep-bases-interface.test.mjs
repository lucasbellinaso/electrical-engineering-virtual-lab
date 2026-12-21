// Etapa B3: modelo do painel de bases (relatório sobre a netlist do editor) e o painel de DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {regionFromComponent} from '../assets/js/editor/region-component.js';
import {basesReport, netlistForBases, formatVoltage, formatCurrent} from '../assets/js/editor/region-bases-model.js';
import {regionSummary} from '../assets/js/editor/view/region-view.js';

const reg = createRegistry([fastsimDomain]);
const isElectrical = (type, pin) => reg.getType(type)?.ports?.find?.((p) => p.id === pin)?.domain === 'electrical';
const text = (args) => ['evlm 1', 'model rede', '  netlist', '    G = vdc(p=a, n=gnd, V=1)', '    L1 = resistor(p=a, n=b, R=1)',
  '    T1 = transformer3ph(A=b, B=b, C=b, a=c, b=c, c=c, N=n1, n=n2, n1=230, n2=69)', '    R2 = resistor(p=c, n=gnd, R=1)', '  end', '  drawings',
  `    SEP1 = sep_region(members=['G', 'L1', 'T1', 'R2'], V_base=230e3, S_base=100e6, ${args}x=0, y=0)`, '  end', 'end', ''].join('\n');
const report = (args, lang = 'pt-BR') => {
  const model = {...createEvlmDocument(text(args)).view.model};
  const {region} = regionFromComponent(model.diagram.components.find((c) => c.id === 'SEP1'));
  return {region, report: basesReport(region, toNetlist(model, reg), {lang, isElectrical})};
};

test('the netlist is converted: ground nets become the reference and turns become numbers', () => {
  const nl = toNetlist({...createEvlmDocument(text('')).view.model}, reg), {comps, reference} = netlistForBases(nl);
  assert.ok(reference.size >= 1 && comps.every((c) => c.type !== 'ground'));
  assert.deepEqual(comps.find((c) => c.id === 'T1').params.n1, 230);
});

test('report: zones with Vb, Zb and Ib as text, one bus per net in the choices, nothing declared means no zones', () => {
  const none = report('');
  assert.equal(none.report.declared, false);
  assert.deepEqual(none.report.zones, []);
  assert.ok(none.report.choices.includes('G.p') && none.report.choices.includes('R2.p'));
  assert.equal(new Set(none.report.choices).size, none.report.choices.length);
  assert.ok(!none.report.choices.includes('T1.B'), 'T1.B shares the net of T1.A');
  const r = report("anchor='G.p', ").report;
  assert.equal(r.declared, true);
  assert.deepEqual(r.zones.map((z) => [z.text.Vb, z.text.Zb, z.source]), [['230 kV', '529 Ω', 'anchor'], ['69 kV', '47.61 Ω', 'propagated']]);
  assert.match(r.zones[1].text.Ib, /^836\.7/);
});

test('report: neutrals of a Y-Y transformer add no zone and no message; messages come in the chosen language', () => {
  const r = report("anchor='G.p', ").report;
  assert.equal(r.zones.length, 2);
  assert.deepEqual(r.messages, []);
  const warn = (lang) => report("anchor='G.p', bases=['R2.p=60e3'], ", lang).report.messages[0];
  assert.deepEqual([warn('pt-BR').severity, warn('en').severity], ['warning', 'warning']);
  assert.match(warn('en').text, /residual ratio/); assert.match(warn('es').text, /relación residual/);
  assert.equal(report("anchor='X.p', ").report.messages[0].severity, 'error');
});

test('formatting: kV or V as the region unit, and kA for large currents', () => {
  assert.equal(formatVoltage(13800, 'kV'), '13.8 kV');
  assert.equal(formatVoltage(13800, 'V'), '13800 V');
  assert.equal(formatCurrent(836.7395), '836.74 A');
  assert.equal(formatCurrent(12500), '12.5 kA');
});

test('region header: base voltage and single-phase mark only when set, so old headers are unchanged', () => {
  const {region} = report('');
  assert.equal(regionSummary(region, 'en'), 'Steady-state phasor · positive seq. · 60 Hz · 100 MVA · 230 kV');
  const single = report("phases=single, ").region;
  assert.equal(regionSummary(single, 'en'), 'Steady-state phasor · positive seq. · 60 Hz · 100 MVA · 230 kV · 1φ');
  const plain = {...region, Vbase: null};
  assert.equal(regionSummary(plain, 'en'), 'Steady-state phasor · positive seq. · 60 Hz · 100 MVA');
});
