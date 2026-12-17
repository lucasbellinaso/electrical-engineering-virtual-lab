// Shared current meter (ammeter) of EEVL Spice and Fast Sim: geometry, texts, ports, netlist (H card, 1 V per A), round trip, names.
// docs/SHARED-COMPONENTS.md section 3.4; editor/meter-symbols.js; editor/domains/analog.js (ammeterLines); fastsim (canonical ammeter).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {AMMETER_STYLES, AMMETER_PARAM_STYLES, ORIENTATIONS, ammeterSymbol, ammeterTraits, validateAmmeterParams, textAnchorAt, textWidth} from '../assets/js/editor/meter-symbols.js';
import {uprightMatrix, labelAnchor} from '../assets/js/editor/upright-text.js';
import {createRegistry, createDocument, fromJSON, transformPoint, descriptorPorts, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, netlistLines, validateParams} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {metersOf, tranSignals, currentMeterOutputs, currentMeterOf} from '../assets/js/circuits/meter-signals.js';
import {fastsimDomain, normalizeComponent, canonicalMeterParams, FASTSIM_MODEL_TYPES} from '../assets/js/editor/domains/fastsim.js';
import {validateModel, flattenModel, compileModel, toNetlist, attachNamedMeters, portSpecs} from '../assets/js/fastsim/model.js';
import {buildDiagram} from '../assets/js/fastsim/netlist-diagram.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {parseModelText, printModelText} from '../assets/js/fastsim/text-model.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-ammeter-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const onGrid = (v) => Math.abs(v / 10 - Math.round(v / 10)) < 1e-9;
const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1e-12, Math.abs(b));
const VARIANTS = [{symbolStyle: 'circle', output: false}, {symbolStyle: 'circle', output: true}, {symbolStyle: 'arrow', name: 'i_L1'}, {symbolStyle: 'arrow', name: 'iload'},
  {symbolStyle: 'hall', name: ''}, {symbolStyle: 'hall', name: 'i_H'}];
const SIDE = {l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1]};
/** Local box of one upright text for one placement (what labelAnchor draws on the screen, mapped back to the local frame). */
function textLocalBox(t, rotation, mirror) {
  const w = textWidth(t.text, t.size, t.sub), h = t.size, {dir: d} = labelAnchor({rotation, mirror}, t.prefer);
  const xs = d.x > 0 ? [0, w] : d.x < 0 ? [-w, 0] : [-w / 2, w / 2], ys = d.y > 0 ? [0, h] : d.y < 0 ? [-h, 0] : [-h / 2, h / 2];
  const [a, b, c, e] = uprightMatrix({rotation, mirror}), at = textAnchorAt(t, rotation, mirror);
  const pts = xs.flatMap((X) => ys.map((Y) => ({x: at.x + a * X + c * Y, y: at.y + b * X + e * Y})));
  return {x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y))};
}

test('ammeter geometry: pins p / n / out on the 10 px grid in the 8 orientations, on the body edges; leads of one grid step', () => {
  assert.deepEqual([...AMMETER_STYLES], ['circle', 'arrow', 'hall']);
  for (const p of VARIANTS) {
    const geo = ammeterSymbol(p), t = ammeterTraits(p);
    assert.deepEqual(geo.pins.map((q) => q.id), t.output ? ['p', 'n', 'out'] : ['p', 'n'], JSON.stringify(p));
    assert.equal(geo.pins.find((q) => q.id === 'out')?.kind ?? 'signal', 'signal');
    for (const {rotation, mirror} of ORIENTATIONS) for (const q of geo.pins) {
      const w = transformPoint({x: q.x, y: q.y}, rotation, mirror, {x: 130, y: -70});
      assert.ok(onGrid(w.x) && onGrid(w.y), `${JSON.stringify(p)} ${q.id} r${rotation} m${mirror}`);
    }
    for (const q of geo.pins) { const B = geo.body; assert.ok(q.x === 0 || q.y === 0 || q.x === B.w || q.y === B.h, `pin ${q.id} on the body edge ${JSON.stringify(p)}`); }
  }
  assert.deepEqual(ammeterSymbol({}).pins.map((q) => [q.id, q.x, q.y]), [['p', 0, 10], ['n', 40, 10]]);
  assert.deepEqual(ammeterSymbol({output: true}).pins.map((q) => [q.id, q.x, q.y]), [['p', 0, 10], ['n', 40, 10], ['out', 20, 30]]);
  assert.deepEqual(ammeterSymbol({symbolStyle: 'arrow', name: 'i'}).pins.map((q) => [q.id, q.x, q.y]), [['p', 0, 10], ['n', 40, 10]]);
  assert.deepEqual(ammeterSymbol({symbolStyle: 'hall'}).pins.map((q) => [q.id, q.x, q.y]), [['p', 0, 10], ['n', 40, 10], ['out', 20, 30]]);   // same width as the others
  // circle r 10 between 10 px leads; Hall: small vertical oval on the wire and the open arrow after it, still on the wire
  const c = ammeterSymbol({}).strokes, h = ammeterSymbol({symbolStyle: 'hall'}).strokes;
  assert.deepEqual(c.find((s) => s.role === 'body').attrs, {cx: 20, cy: 10, r: 10, fill: 'none'});
  assert.equal(c[0].attrs.d, 'M0 10L10 10M30 10L40 10');
  const oval = h.find((s) => s.tag === 'ellipse').attrs, arrow = h.find((s) => s.attrs['data-part'] === 'arrow').attrs.d.match(/\d+/g).map(Number);
  assert.ok(oval.ry > oval.rx, 'vertical oval');
  for (let i = 0; i < arrow.length; i += 2) assert.ok(arrow[i] > oval.cx + oval.rx, 'the arrow is outside the oval');
  assert.ok(arrow.includes(10), 'the arrow tip is on the wire (y = 10)');
  for (const st of ['arrow', 'hall']) { const a = ammeterSymbol({symbolStyle: st, name: 'i'}).strokes.find((s) => s.attrs['data-part'] === 'arrow').attrs; assert.ok(a.fill === 'none' && !/Z/i.test(a.d), `open arrow (${st})`); }
});

test('ammeter drawing: no red, polarity dot by p only on the circle (the arrow gives the direction), A in the circle, italic name of the arrow, optional name of the Hall sensor', () => {
  for (const p of VARIANTS) {
    const geo = ammeterSymbol(p), dot = geo.strokes.find((s) => s.role === 'polarity'), P = geo.pins.find((q) => q.id === 'p');
    assert.ok(geo.strokes.every((s) => !('class' in s.attrs) && !/red|#f00|#c62828/i.test(JSON.stringify(s.attrs))), JSON.stringify(p));
    if (ammeterTraits(p).style === 'circle') assert.ok(dot && Math.hypot(dot.attrs.cx - P.x, dot.attrs.cy - P.y) < 12, `polarity dot next to p ${JSON.stringify(p)}`);
    else assert.equal(dot, undefined, `no polarity dot with an arrow ${JSON.stringify(p)}`);
    assert.equal(geo.strokes.some((s) => s.role === 'signal-pin'), ammeterTraits(p).output);
  }
  assert.deepEqual(ammeterSymbol({}).texts.map((t) => [t.text, t.x, t.y, t.role]), [['A', 20, 10, 'letter']]);
  const n = ammeterSymbol({symbolStyle: 'arrow', name: 'i_L1'}).texts[0];
  assert.deepEqual([n.text, n.sub, n.italic, n.role], ['i', 'L1', true, 'name']);
  assert.equal(ammeterSymbol({symbolStyle: 'hall'}).texts.length, 0);
  assert.equal(ammeterSymbol({symbolStyle: 'hall', name: 'ih'}).texts[0].text, 'ih');
});

test('ammeter texts: upright, inside the box, never over the wires of the pins nor over each other, in the 8 orientations', () => {
  for (const p of VARIANTS) {
    const geo = ammeterSymbol(p), b = geo.bbox, inside = (x0, y0, x1, y1) => x0 >= b.x - 1e-6 && y0 >= b.y - 1e-6 && x1 <= b.x + b.w + 1e-6 && y1 <= b.y + b.h + 1e-6;
    for (const q of geo.pins) assert.ok(inside(q.x, q.y, q.x, q.y));
    for (const {rotation, mirror} of ORIENTATIONS) {
      const boxes = geo.texts.map((t) => textLocalBox(t, rotation, mirror));
      geo.texts.forEach((t, i) => {
        const tb = boxes[i];
        assert.ok(inside(tb.x0, tb.y0, tb.x1, tb.y1), `${t.role} of ${JSON.stringify(p)} r${rotation} m${mirror}`);
        for (const q of geo.pins) {
          const [dx, dy] = SIDE[q.side] ?? [0, 0];
          for (let k = 0; k <= 10; k++) { const x = q.x + dx * k, y = q.y + dy * k; assert.ok(!(x > tb.x0 && x < tb.x1 && y > tb.y0 && y < tb.y1), `${t.role} over the wire of ${q.id}, ${JSON.stringify(p)} r${rotation} m${mirror}`); }
        }
        // the name stays off the wire through the symbol (arrow / Hall: the meter sits on the wire)
        if (t.role === 'name') { const y = geo.pins[0].y; for (let x = 0; x <= geo.pins[1].x; x++) assert.ok(!(x > tb.x0 && x < tb.x1 && y > tb.y0 && y < tb.y1), `name over the wire ${JSON.stringify(p)} r${rotation} m${mirror}`); }
      });
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const A = boxes[i], B = boxes[j];
        assert.ok(!(Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) > 0.5 && Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0) > 0.5), `texts overlap ${JSON.stringify(p)}`);
      }
    }
  }
});

test('ammeter parameters: each one only in the styles that use it; the arrow requires a name; names are signal identifiers', () => {
  assert.deepEqual(AMMETER_PARAM_STYLES, {output: ['circle'], name: ['arrow', 'hall']});
  for (const [reg, fast] of [[createRegistry([analogDomain]), false], [createRegistry([fastsimDomain]), true]]) {
    const d = reg.getType('ammeter');
    const analyses = fast ? ['analysisIntegral', 'analysisIntegral2', 'analysisMean', 'analysisPeriod', 'analysisRms'] : [];   // Fast Sim: period analyses asked on the meter
    assert.deepEqual(Object.keys(d.params).sort(), [...analyses, 'name', 'output', 'symbolStyle'].sort());
    assert.deepEqual(d.params.output.when, {symbolStyle: ['circle']}); assert.deepEqual(d.params.name.when, {symbolStyle: ['arrow', 'hall']});
    assert.equal(d.params.name.unique, true);
    assert.equal(typeof d.check, 'function');
  }
  assert.equal(validateAmmeterParams({symbolStyle: 'circle', name: 'junk name'}), null);   // inactive
  assert.equal(validateAmmeterParams({symbolStyle: 'arrow', name: ''}).key, 'inspector.err.meterNameRequired');
  assert.equal(validateAmmeterParams({symbolStyle: 'hall', name: ''}), null);
  assert.equal(validateAmmeterParams({symbolStyle: 'hall', name: 'N001'}).key, 'inspector.err.meterNameInvalid');
  assert.equal(validateParams('ammeter', {symbolStyle: 'arrow', output: false, name: ''}).ok, false);
  assert.equal(validateParams('ammeter', {symbolStyle: 'hall', output: false, name: ''}).ok, true);
});

test('switching the ammeter style keeps the wires of p, n and out and is one undo step (Spice and Fast Sim)', () => {
  for (const [domain, dom] of [['analog', analogDomain], ['fastsim', fastsimDomain]]) {
    const reg = createRegistry([dom]), doc = createDocument({domain, registry: reg}), st = createCommandStack(doc);
    const r = st.addComponent({type: 'resistor', position: {x: -100, y: 0}}), r2 = st.addComponent({type: 'resistor', position: {x: 200, y: 0}});
    const m = st.addComponent({type: 'ammeter', position: {x: 60, y: 100}, params: {output: true}});
    const sig = domain === 'analog' ? 'out' : 'i';
    const k = st.addComponent({type: domain === 'analog' ? 'resistor' : 'probe', position: {x: 60, y: 300}});
    const pos = (c, id) => doc.ports(c).find((q) => q.id === id).position;
    const wire = (a, pa, b, pb) => { const A = pos(a, pa), B = pos(b, pb); return st.addWire({from: {componentId: a, portId: pa}, to: {componentId: b, portId: pb}, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]}); };
    const rp = doc.ports(r).at(-1).id, r2p = doc.ports(r2)[0].id, kp = doc.ports(k)[0].id;
    const wp = wire(r, rp, m, 'p'), wn = wire(m, 'n', r2, r2p), wo = wire(m, sig, k, kp);
    const before = JSON.stringify(doc.state);
    assert.equal(st.setParam(m, 'symbolStyle', 'hall'), true);                 // circle with output -> Hall: p, n and the signal pin keep their wires
    for (const w of [wp, wn, wo]) assert.ok(doc.state.wires.some((x) => x.id === w), `${domain} ${w}`);
    for (const x of doc.state.wires) assert.ok(doc.wirePoints(x.id).every(Boolean));
    st.undo(); assert.equal(JSON.stringify(doc.state), before, domain);
    st.setParam(m, 'name', 'ix'); st.setParam(m, 'symbolStyle', 'arrow');      // the arrow has no signal pin: only its wire goes
    assert.deepEqual(doc.ports(m).map((q) => q.id), ['p', 'n']);
    assert.ok(doc.state.wires.some((x) => x.id === wp) && doc.state.wires.some((x) => x.id === wn) && !doc.state.wires.some((x) => x.id === wo), domain);
  }
});

test('SPICE: VAM p n DC 0 plus H<id>_o <signal> 0 VAM<id> 1 when the meter gives a signal; V(out) = I(VAM) in OP, AC and transient (1e-9 relative)', () => {
  assert.deepEqual(netlistLines('ammeter', 'VAM1', ['a', 'b'], {symbolStyle: 'circle', output: false, name: ''}), ['VAM1 a b DC 0']);
  const circle = netlistLines('ammeter', 'VAM1', ['b', 'c', 'sig'], {symbolStyle: 'circle', output: true, name: ''});
  const arrow = netlistLines('ammeter', 'VAM2', ['c', 'd'], {symbolStyle: 'arrow', output: false, name: 'iC'});
  const hall = netlistLines('ammeter', 'VAM3', ['e', '0', 'ih'], {symbolStyle: 'hall', output: false, name: ''});
  assert.deepEqual(circle, ['VAM1 b c DC 0', 'HVAM1_o sig 0 VAM1 1']);
  assert.deepEqual(arrow, ['VAM2 c d DC 0', 'HVAM2_o iC 0 VAM2 1']);
  assert.deepEqual(hall, ['VAM3 e 0 DC 0', 'HVAM3_o ih 0 VAM3 1']);
  const body = `R1 a b 1k\n${circle.join('\n')}\nR2 c 0 2k\nC1 c 0 1u\n${arrow.join('\n')}\nL1 d e 10m\nR3 d 0 3k\n${hall.join('\n')}\n`;
  const net = `ammeter out\nV1 a 0 DC 12 AC 1 0\n${body}`, sine = `ammeter out\nV1 a 0 SIN(0 5 1k)\n${body}`;
  const op = runCircuitAnalysis({kind: 'op', netlist: net + '.end\n'}).result, V = op.nodeVoltages, I = op.branchCurrents;
  for (const [node, src] of [['sig', 'VAM1'], ['ic', 'VAM2'], ['ih', 'VAM3']]) assert.ok(close(V[node], I[src]), `${node} ${V[node]} ${I[src]}`);
  assert.ok(Math.abs(I.VAM1 - 12 / 1e3) < 1e-9, 'the inductor shorts node d: all 12 mA enter p of VAM1');
  const tr = runCircuitAnalysis({kind: 'tran', netlist: sine + '.tran 10u 2m\n.end\n'}).result;
  for (let i = 0; i < tr.time.length; i += 7) for (const [node, src] of [['sig', 'VAM1'], ['ic', 'VAM2'], ['ih', 'VAM3']]) assert.ok(close(tr.nodeVoltages[node][i], tr.branchCurrents[src][i]), `${node} t=${tr.time[i]}`);
  const ac = runCircuitAnalysis({kind: 'ac', netlist: net + '.ac dec 5 10 100k\n.end\n'}).result;
  for (let i = 0; i < ac.frequencies.length; i++) for (const [node, src] of [['sig', 'VAM1'], ['ic', 'VAM2'], ['ih', 'VAM3']]) {
    const P = ac.phasors[node], B = ac.branchCurrents[src];
    assert.ok(close(P.re[i], B.re[i]) && close(P.im[i], B.im[i]), `${node} f=${ac.frequencies[i]}`);
  }
  // the output node of a current meter is identifiable (for the current-controlled sources of the next stage)
  assert.deepEqual([...currentMeterOutputs(net)], [['sig', 'VAM1'], ['ic', 'VAM2'], ['ih', 'VAM3']]);
  assert.equal(currentMeterOf('IC', net), 'VAM2'); assert.equal(currentMeterOf('c', net), null);
  assert.equal(currentMeterOf('x', 't\nH1 x 0 VAM1 1\n'), null);   // an ordinary CCVS is not a meter output
  // the figures name a named meter's series by its signal
  const comps = [{id: 'VAM1', type: 'ammeter', params: {symbolStyle: 'circle', output: true}}, {id: 'VAM2', type: 'ammeter', params: {symbolStyle: 'arrow', name: 'iC'}}, {id: 'VAM3', type: 'ammeter', params: {symbolStyle: 'hall', name: ''}}];
  const ms = metersOf(comps, net);
  assert.deepEqual(ms.map((m) => [m.id, m.kind, m.plus, m.minus, m.signal]), [['VAM1', 'amp', 'b', 'c', undefined], ['VAM2', 'amp', 'c', 'd', 'iC'], ['VAM3', 'amp', 'e', '0', undefined]]);
  assert.deepEqual(tranSignals(tr, ms, 'amp').nodes, ['VAM1', 'iC', 'VAM3']);
});

test('SPICE text: `* @kind <id> ammeter` with the non-default options; text -> diagram -> text is a fixed point for every style', () => {
  const H = (node) => `HVAM1_o ${node} 0 VAM1 1\n`;
  const base = (extra, kind) => `rt\nV1 a 0 DC 12\nR1 a b 1k\nVAM1 b c DC 0\n${extra}R2 c 0 2k\n* @kind VAM1 ammeter${kind}\n.end\n`;
  const cases = [['', '', {symbolStyle: 'circle', output: false}], [H('s') + 'R3 s 0 1k\n', ' output=1', {symbolStyle: 'circle', output: true}],
    [H('iL'), ' style=arrow name=iL', {symbolStyle: 'arrow', name: 'iL'}], [H('s') + 'R3 s 0 1k\n', ' style=hall', {symbolStyle: 'hall', name: ''}], [H('ih') + 'R3 ih 0 1k\n', ' style=hall name=ih', {symbolStyle: 'hall', name: 'ih'}]];
  const reg = createRegistry([analogDomain]);
  for (const [extra, kind, want] of cases) {
    const r = parseNetlistText(base(extra, kind));
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    assert.deepEqual(r.diagnostics.filter((d) => d.severity !== 'info'), [], kind);
    const m = r.state.components.find((c) => c.id === 'VAM1');
    for (const [k, v] of Object.entries(want)) assert.equal(m.params[k], v, `${k} of${kind}`);
    assert.ok(!r.state.components.some((c) => c.id === 'HVAM1_o'), 'the H card is part of the meter');
    const t1 = buildNetlist(fromJSON({format: FORMAT, ...r.state}, reg), {layout: true}).text;
    assert.ok(t1.includes(`* @kind VAM1 ammeter${kind}\n`), t1);
    assert.equal(/^HVAM1_o /m.test(t1), extra !== '');
    assert.ok(!/@params VAM1/.test(t1));
    const t2 = buildNetlist(fromJSON({format: FORMAT, ...parseNetlistText(t1).state}, reg), {layout: true}).text;
    assert.equal(t2, t1, kind);
    // the R3 consumer of the signal stays on the H node (the circle / Hall pin), and the named arrow's node is its name
    if (/R3/.test(extra)) assert.match(t1, new RegExp(`^HVAM1_o (\\S+) 0 VAM1 1$[\\s\\S]*`, 'm'));
  }
  // a missing or wrong H card: warning, the meter becomes a plain circle and the card stays a component
  const bad = parseNetlistText(base('HVAM1_o s 0 VAM1 2\nR3 s 0 1k\n', ' output=1'));
  assert.ok(bad.diagnostics.some((d) => d.severity === 'warning' && /HVAM1_o/.test(d.message)));
  assert.equal(bad.state.components.find((c) => c.id === 'VAM1').params.output, false);
  assert.ok(bad.diagnostics.some((d) => d.severity === 'error' && /HVAM1_o/.test(d.message)), 'the left-over H card cannot sense a meter: reported');
  assert.ok(parseNetlistText(base('', ' style=arrow')).diagnostics.some((d) => d.severity === 'warning' && /name/.test(d.message)));
  // a named meter is an automatic net label: another card on its node is drawn with a label of the meter's name (tests/meter-labels.test.mjs)
  const lab = parseNetlistText(base(H('iL') + 'R3 iL 0 1k\n', ' style=arrow name=iL'));
  assert.deepEqual(lab.diagnostics, []); assert.deepEqual(lab.state.components.filter((c) => c.type === 'netlabel').map((c) => c.params.name), ['iL']);
  // no old ports: plus / minus are gone
  assert.deepEqual(createRegistry([analogDomain]).getType('ammeter').ports.map((q) => q.id), ['p', 'n']);
});

test('SPICE document: the Hall pin with a name is the named node; signal names are unique across voltmeters and ammeters (case-insensitive)', () => {
  const reg = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry: reg}), st = createCommandStack(doc);
  const v1 = st.addComponent({type: 'vgnd', position: {x: 0, y: 0}});
  const a = st.addComponent({type: 'ammeter', position: {x: 100, y: -20}, params: {symbolStyle: 'hall', name: 'ih'}});
  const r = st.addComponent({type: 'resistor', position: {x: 300, y: 0}}), g = st.addComponent({type: 'ground', position: {x: 400, y: 100}});
  const rl = st.addComponent({type: 'resistor', position: {x: 200, y: 200}}), g2 = st.addComponent({type: 'ground', position: {x: 300, y: 300}});
  const pos = (c, id) => doc.ports(c).find((q) => q.id === id).position;
  const wire = (A, pa, B, pb) => { const P = pos(A, pa), Q = pos(B, pb); st.addWire({from: {componentId: A, portId: pa}, to: {componentId: B, portId: pb}, vertices: P.x === Q.x || P.y === Q.y ? [] : [{x: P.x, y: Q.y}]}); };
  wire(v1, doc.ports(v1)[0].id, a, 'p'); wire(a, 'n', r, 'a'); wire(r, 'b', g, 'gnd'); wire(a, 'out', rl, 'a'); wire(rl, 'b', g2, 'gnd');
  const text = buildNetlist(doc).text;
  assert.match(text, /^HVAM1_o ih 0 VAM1 1$/m); assert.match(text, /^R2 ih 0 1k$/m);
  const op = runCircuitAnalysis({kind: 'op', netlist: text}).result;
  assert.ok(close(op.nodeVoltages.ih, op.branchCurrents.VAM1) && close(op.branchCurrents.VAM1, 12e-3));
  // a voltmeter with the same name (other case) is refused by the netlist and by the Inspector rule (one space of names)
  st.addComponent({type: 'voltmeter', position: {x: 500, y: 0}, params: {symbolStyle: 'name', name: 'IH'}});
  assert.throws(() => buildNetlist(doc), /IH|ih/);
  const d = reg.getType('voltmeter'), da = reg.getType('ammeter');
  assert.ok(d.params.name.unique && da.params.name.unique, 'both meters mark the name unique (the Inspector compares across types)');
});

/** Fast Sim diagram on the grid: components with default parameters, straight or one-corner wires between pins. */
function fastsimDiagram(reg, list, links) {
  const cs = list.map(([id, type, x, y, params = {}]) => ({id, type, domainId: 'fastsim', position: {x, y}, rotation: 0, mirror: false,
    params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, s]) => [k, s.default])), ...params}}));
  const pos = (ref) => { const [c, p] = ref.split('.'), cc = cs.find((x) => x.id === c), q = descriptorPorts(reg.getType(cc.type), cc.params).find((x) => x.id === p); return {x: cc.position.x + q.offset.x, y: cc.position.y + q.offset.y}; };
  const wires = links.map(([a, b], i) => { const A = pos(a), B = pos(b), [ci, pi] = a.split('.'), [cj, pj] = b.split('.');
    return {id: `W${i + 1}`, from: {componentId: ci, portId: pi}, to: {componentId: cj, portId: pj}, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]}; });
  const diagram = {format: FORMAT, version: 4, domain: 'fastsim', components: cs, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}};
  fromJSON(diagram, reg);
  return {format: 'eevl-fastsim-model', version: 1, name: 'm', diagram, simulation: {tStop: 1e-4, dt: 1e-6, decimation: 1}};
}
// 6 V over AM1 + 1k + 2k: 2 mA; VC1 = gain * (the published current) drives R3
const BASE = [['V1', 'vdc', 0, 0, {V: '6'}], ['AM1', 'ammeter', 100, -10, {symbolStyle: 'arrow', name: 'iload'}], ['R1', 'resistor', 200, 0, {R: '1000'}], ['R2', 'resistor', 400, 0, {R: '2000'}],
  ['G1', 'ground', 600, 200], ['VC1', 'vcontrolled', 800, 300, {gain: '1000'}], ['R3', 'resistor', 1000, 300, {R: '500'}], ['G2', 'ground', 900, 600], ['VM2', 'voltmeter', 1100, 500]];
const LINKS = [['V1.p', 'AM1.p'], ['AM1.n', 'R1.p'], ['R1.n', 'R2.p'], ['R2.n', 'G1.p'], ['V1.n', 'G1.p'], ['VC1.p', 'R3.p'], ['VC1.n', 'G2.p'], ['R3.n', 'G2.p'], ['VM2.p', 'VC1.p']];

test('Fast Sim: one canonical ammeter (p, n, i); i is a real signal (the current), optional on the circle; the arrow publishes to its labels', async () => {
  const reg = createRegistry([fastsimDomain]);
  assert.deepEqual(portSpecs('ammeter', {}).map((p) => [p.id, p.dir]), [['p', 'e'], ['n', 'e'], ['i', 'out']]);
  assert.deepEqual(FASTSIM_MODEL_TYPES.ammeter.ports.map((p) => p.id), ['p', 'n', 'i']);
  const d = reg.getType('ammeter'), defaults = Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default]));
  assert.ok(!('measure' in d.params), 'a meter has no measure option');
  assert.deepEqual(descriptorPorts(d, defaults).map((p) => p.id), ['p', 'n']);
  assert.deepEqual(descriptorPorts(d, {...defaults, output: true}).map((p) => [p.id, p.kind]), [['p', 'electrical'], ['n', 'electrical'], ['i', 'signal-out']]);
  assert.deepEqual(descriptorPorts(d, {...defaults, symbolStyle: 'hall'}).map((p) => p.id), ['p', 'n', 'i']);
  assert.deepEqual(normalizeComponent({id: 'AM1', type: 'ammeter', params: defaults}), {id: 'AM1', type: 'ammeter', params: {symbolStyle: 'circle'}});
  assert.deepEqual(normalizeComponent({id: 'AM1', type: 'ammeter', params: {...defaults, output: true}}).params, {symbolStyle: 'circle', output: 1});
  assert.deepEqual(normalizeComponent({id: 'AM1', type: 'ammeter', params: {...defaults, symbolStyle: 'arrow', name: 'ix'}}).params, {symbolStyle: 'arrow', name: 'ix'});
  assert.deepEqual(canonicalMeterParams('ammeter', {symbolStyle: 'arrow'}), {symbolStyle: 'circle', output: false});   // an arrow without its name: a circle
  const model = fastsimDiagram(reg, [...BASE, ['NL1', 'label', 700, 400, {name: 'iload'}]], [...LINKS, ['NL1.p', 'VC1.u']]);
  assert.ok(validateModel(model).ok, JSON.stringify(validateModel(model).errors));
  const nl = toNetlist(model), by = Object.fromEntries(nl.components.map((c) => [c.id, c]));
  assert.deepEqual([by.AM1.type, by.AM1.ports.i, by.VC1.ports.u], ['ammeter', 'iload', 'iload']);
  const names = compileModel(flattenModel(model)).records.flatMap((r) => r.names);
  assert.ok(names.includes('iload') && !names.includes('AM1') && !names.includes('AM1.i'), names.join());   // one name per signal: the given name
  const res = await runModel(model, {}, {loader});
  const last = (n) => res.signals[n].at(-1);
  assert.ok(close(last('iload'), 2e-3) && close(last('VM2'), 2), `${last('iload')} ${last('VM2')}`);
  // text: the net keeps the name; text -> diagram draws the consumer with a label and the arrow without a pin; same result
  const text = printModelText(model);
  assert.match(text, /AM1 = ammeter\(p=\w+, n=\w+, i=iload, name='iload', symbolStyle='arrow'\)/);
  const p = parseModelText(text);
  assert.ok(p.ok, JSON.stringify(p.errors));
  const {diagram, warnings} = buildDiagram({model: p.model});
  assert.deepEqual(warnings, []);
  const am = diagram.components.find((c) => c.id === 'AM1');
  assert.deepEqual([am.params.symbolStyle, am.params.name, am.params.output], ['arrow', 'iload', false]);
  assert.equal(diagram.components.filter((c) => c.type === 'label' && c.params.name === 'iload').length, 1);
  const lines = (t) => t.split('\n').filter((l) => /^\s+(AM1|VC1) =/.test(l)).join('\n');
  assert.equal(lines(printModelText({...model, diagram})), lines(text));
  assert.equal((await runModel({...model, diagram}, {}, {loader})).signals.VM2.at(-1), last('VM2'));
});

test('Fast Sim: circle with output and Hall sensor (with and without a name) read the same current; the text keeps the style', async () => {
  const reg = createRegistry([fastsimDomain]);
  for (const params of [{symbolStyle: 'circle', output: true}, {symbolStyle: 'hall'}, {symbolStyle: 'hall', name: 'ih'}]) {
    const list = BASE.map((c) => (c[0] === 'AM1' ? [...c.slice(0, 4), params] : c));
    const model = fastsimDiagram(reg, [...list, ['NL1', 'label', 700, 400, {name: 'feed'}], ['NL2', 'label', 300, 300, {name: 'feed'}]], [...LINKS, ['NL1.p', 'VC1.u'], ['NL2.p', 'AM1.i']]);
    const v = validateModel(model);
    if (params.name) { assert.equal(v.ok, false); assert.match(v.errors.join(), /AM1: a saída do amperímetro tem o rótulo 'feed', diferente do seu nome 'ih'/); continue; }
    assert.ok(v.ok, JSON.stringify(v.errors));
    const res = await runModel(model, {}, {loader});
    assert.ok(close(res.signals.AM1.at(-1), 2e-3) && close(res.signals.VM2.at(-1), 2), JSON.stringify(params));
    const text = printModelText(model), line = text.split('\n').find((l) => l.trim().startsWith('AM1 ='));
    assert.equal(/symbolStyle='hall'/.test(line), params.symbolStyle === 'hall', line); assert.ok(!/output=/.test(line), line);   // i is wired: no output=1
    const back = buildDiagram({model: parseModelText(text).model}).diagram;
    const am = back.components.find((c) => c.id === 'AM1');
    assert.deepEqual([am.params.symbolStyle, am.params.output], [params.symbolStyle, params.symbolStyle === 'circle']);
    const lines = (t) => t.split('\n').filter((l) => /^\s+(AM1|VC1) =/.test(l)).join('\n');
    assert.equal(lines(printModelText({...model, diagram: back})), lines(text));
  }
  // a named Hall sensor: its pin's net takes the name (labels with the name reach it too)
  const list = BASE.map((c) => (c[0] === 'AM1' ? [...c.slice(0, 4), {symbolStyle: 'hall', name: 'ih'}] : c));
  const model = fastsimDiagram(reg, [...list, ['NL1', 'label', 700, 400, {name: 'ih'}], ['PRB1', 'probe', 300, 300, {name: 'pp'}]], [...LINKS, ['NL1.p', 'VC1.u'], ['PRB1.u', 'AM1.i']]);
  assert.ok(validateModel(model).ok, JSON.stringify(validateModel(model).errors));
  const by = Object.fromEntries(toNetlist(model).components.map((c) => [c.id, c]));
  assert.deepEqual([by.AM1.ports.i, by.VC1.ports.u, by.PRB1.ports.u], ['ih', 'ih', 'ih']);
  const res = await runModel(model, {}, {loader});
  assert.ok(close(res.signals.ih.at(-1), 2e-3) && close(res.signals.pp.at(-1), 2e-3) && close(res.signals.VM2.at(-1), 2));
  const text = printModelText(model);
  assert.match(text, /AM1 = ammeter\(p=\w+, n=\w+, i=ih, name='ih', symbolStyle='hall'\)/);
  const lines = (t) => t.split('\n').filter((l) => /^\s+(AM1|VC1|PRB1) =/.test(l)).join('\n');
  assert.equal(lines(printModelText({...model, diagram: buildDiagram({model: parseModelText(text).model}).diagram})), lines(text));
});

test('Fast Sim: name collisions of named meters (voltmeters and ammeters share the names, case-insensitive) are clear errors', () => {
  const reg = createRegistry([fastsimDomain]);
  const err = (model) => { const v = validateModel(model); assert.equal(v.ok, false); return v.errors.join(' | '); };
  // ammeter x voltmeter, other case
  assert.match(err(fastsimDiagram(reg, [...BASE, ['VM3', 'voltmeter', 300, 400, {symbolStyle: 'name', name: 'ILOAD'}]], [...LINKS, ['VM3.p', 'R1.p']])),
    /os medidores AM1 e VM3 publicam o mesmo sinal 'iload' \/ 'ILOAD' \(maiúsculas\/minúsculas não distinguem\)/);
  // ammeter x ammeter
  assert.match(err(fastsimDiagram(reg, [...BASE, ['AM2', 'ammeter', 300, 500, {symbolStyle: 'hall', name: 'iload'}], ['G3', 'ground', 400, 600]], [...LINKS, ['AM2.p', 'R1.n'], ['AM2.n', 'G3.p']])), /AM1 e AM2 publicam o mesmo sinal 'iload'/);
  // named after a component
  assert.match(err(fastsimDiagram(reg, BASE.map((c) => (c[0] === 'AM1' ? [...c.slice(0, 4), {symbolStyle: 'arrow', name: 'r3'}] : c)), LINKS)), /AM1: o sinal 'r3' do amperímetro tem o nome de um componente \(R3\)/);
  // label of a physical net; label driven by another output; label differing only in case
  assert.match(err(fastsimDiagram(reg, [...BASE, ['NL1', 'label', 1100, 200, {name: 'iload'}]], [...LINKS, ['NL1.p', 'R3.p']])), /AM1: o sinal 'iload' do amperímetro tem rótulos numa rede física/);
  assert.match(err(fastsimDiagram(reg, [...BASE.map((c) => (c[0] === 'VM2' ? [...c.slice(0, 4), {output: true}] : c)), ['NL1', 'label', 1300, 600, {name: 'iload'}]], [...LINKS, ['NL1.p', 'VM2.v']])),
    /AM1: o sinal 'iload' do amperímetro já é produzido por VM2\.v/);
  assert.match(err(fastsimDiagram(reg, [...BASE, ['NL1', 'label', 700, 400, {name: 'ILoad'}]], [...LINKS, ['NL1.p', 'VC1.u']])), /o rótulo 'ILoad' difere do sinal 'iload' do amperímetro só em maiúsculas/);
  // netlist form
  const am = (ports, params = {symbolStyle: 'arrow', name: 'ia'}) => ({id: 'AM1', type: 'ammeter', params, ports});
  assert.throws(() => attachNamedMeters([am({p: 'a', n: 'b', i: 'other'})]), /um medidor com nome não tem pino de sinal \(i = 'other'\)/);
  assert.throws(() => attachNamedMeters([am({p: 'a', n: 'b', i: 'other'}, {symbolStyle: 'hall', name: 'ia'})]), /sensor Hall com nome publica o sinal na rede com o seu nome/);
  assert.throws(() => attachNamedMeters([am({p: 'a', n: 'b'}), {id: 'VM1', type: 'voltmeter', params: {grounded: 1, symbolStyle: 'name', name: 'IA'}, ports: {p: 'a'}}]), /AM1 e VM1 publicam o mesmo sinal/);
  assert.throws(() => attachNamedMeters([am({p: 'a', n: 'b'}), {id: 'R1', type: 'resistor', params: {R: 1}, ports: {p: 'ia', n: '0'}}]), /ligado a uma porta física \(R1\.p\)/);
  assert.throws(() => attachNamedMeters([am({p: 'a', n: 'b'}), {id: 'VC1', type: 'vcontrolled', params: {gain: 1}, ports: {p: 'c', n: '0', u: 'IA'}}]), /a rede 'IA' \(VC1\.u\) difere do sinal 'ia'/);
});

test('examples: the Fast Sim ammeters with a used signal are circles with output; the Spice meters example keeps its plain ammeter', () => {
  for (const name of ['inverter-motor', 'buck-submodel']) {
    const m = JSON.parse(readFileSync(new URL(`../experiments/fast-sim/examples/${name}.json`, import.meta.url), 'utf8'));
    const all = [...m.diagram.components, ...Object.values(m.submodels ?? {}).flatMap((s) => s.diagram?.components ?? [])].filter((c) => c.type === 'ammeter');
    assert.ok(all.length > 0);
    for (const c of all) assert.equal(c.params.symbolStyle, 'circle', `${name} ${c.id}`);
    assert.ok(all.some((c) => c.params.output === true));
  }
});

test('i18n: the ammeter keys exist in pt-BR, en and es of both applications', () => {
  for (const app of ['circuit-editor', 'fast-sim']) {
    const L = JSON.parse(readFileSync(new URL(`../experiments/${app}/locales.json`, import.meta.url), 'utf8'));
    for (const k of ['param.ammeter.symbolStyle', 'opt.ammeter.circle', 'opt.ammeter.arrow', 'opt.ammeter.hall', 'param.ammeter.output', 'param.ammeter.name', 'inspector.ammeterSymbolHint'])
      for (const lang of ['pt-BR', 'en', 'es']) assert.ok(typeof L[lang][k] === 'string' && L[lang][k], `${app} ${lang} ${k}`);
    for (const lang of ['pt-BR', 'en', 'es']) assert.ok(!/volt/i.test(L[lang]['inspector.err.meterNameRequired']), 'the name rule is shared by both meters');
  }
});
