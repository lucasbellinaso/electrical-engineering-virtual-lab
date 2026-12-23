// Perfil SEP declarado por um componente personalizado (submodelo `sub.*`): conferido contra as peças, aceito pela região só nas combinações declaradas, e ida e volta no texto do modelo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compatibility, compatibleVariants, checkTransfer, setSepProfileProvider} from '../assets/js/editor/regions.js';
import {checkSepProfile, normalizeSepProfile, declaredPairs, sepProfileProviderFor} from '../assets/js/editor/sep-profile.js';
import {flowTerminals} from '../assets/js/fastsim/sep-flow-network.js';
import {printModelText, parseModelText} from '../assets/js/fastsim/text-model.js';

// peças trifásicas já ligadas (cada pino na rede de mesmo nome): as ligações são conferidas e o que se testa aqui são os tipos
const piece = (id, type, params = {}) => ({id, type, params, ports: Object.fromEntries((flowTerminals(type, params) ?? []).flat().map((pin) => [pin, pin]))});
const sub = (types, sep) => ({netlist: {components: [...types.map((t, i) => piece(`C${i}`, t))]}, external: {ports: [], symbol: {}}, ...(sep ? {sep} : {})});
const region = (analysis, representation = 'positive', mode = 'steady') => ({id: 'SEP1', analysis, representation, mode});
test.afterEach(() => setSepProfileProvider(null));

test('normalização e combinações: só valores conhecidos; análise × representação que existem juntas numa região', () => {
  assert.equal(normalizeSepProfile(null), null); assert.equal(normalizeSepProfile({analyses: ['x']}), null);
  assert.deepEqual(normalizeSepProfile({analyses: ['power-flow', 'power-flow', 'zzz'], representations: ['positive']}), {analyses: ['power-flow'], representations: ['positive']});
  assert.deepEqual(declaredPairs({analyses: ['power-flow', 'rms-dynamics'], representations: ['positive', 'abc']}).map((p) => `${p.analysis}/${p.representation}`), ['power-flow/positive', 'power-flow/abc', 'rms-dynamics/positive']);
  assert.deepEqual(declaredPairs({analyses: ['short-circuit'], representations: ['positive', 'abc', '012']}).map((p) => p.representation), ['abc', '012'], 'short-circuit/positive é recusado pela região: não é oferecido');
  assert.deepEqual(declaredPairs({analyses: ['short-circuit'], representations: ['single']}), [], 'short-circuit/single: a região recusa');
  assert.deepEqual(declaredPairs({analyses: ['power-flow'], representations: ['positive']}).map((p) => p.representation), ['positive'], 'positive isolado vale em fluxo');
  assert.deepEqual(declaredPairs({analyses: ['short-circuit'], representations: ['single']}), [], 'short-circuit/single: a região recusa');
  assert.deepEqual(declaredPairs({analyses: ['power-flow'], representations: ['positive']}).map((p) => p.representation), ['positive'], 'positive isolado vale em fluxo');
  assert.equal(checkSepProfile(sub(['resistor3ph']), {}).issues[0].code, 'sep-profile-none');
  assert.equal(checkSepProfile(sub(['resistor3ph'], {analyses: ['rms-dynamics'], representations: ['abc']}), {}).issues[0].code, 'sep-profile-empty', 'rms só tem representação positiva');
});
test('a declaração é conferida: peças que a sustentam passam; um diodo não sustenta o fluxo de potência', () => {
  const ok = sub(['resistor3ph', 'inductor3ph', 'transformer3ph'], {analyses: ['power-flow', 'short-circuit'], representations: ['positive', 'abc']});
  assert.deepEqual(checkSepProfile(ok, {}).issues, []);
  const bad = checkSepProfile(sub(['resistor3ph', 'diode'], {analyses: ['power-flow'], representations: ['positive']}), {});
  assert.equal(bad.ok, false); assert.deepEqual(bad.issues.map((i) => [i.code, i.type, i.reason]), [['sep-profile-piece', 'diode', 'analysis-incompatible']]);
  assert.equal(checkSepProfile(sub(['diode', 'mosfet'], {analyses: ['transient'], representations: ['abc']}), {}).ok, true, 'em EMT as peças de chaveamento valem');
});
test('submodelo dentro de submodelo: precisa de perfil conferido que cubra a combinação; ciclo e ausente são recusados', () => {
  const inner = sub(['resistor3ph'], {analyses: ['power-flow'], representations: ['positive']});
  const subs = {inner, outer: sub(['sub.inner'], {analyses: ['power-flow'], representations: ['positive']}), wide: sub(['sub.inner'], {analyses: ['power-flow', 'short-circuit'], representations: ['positive', 'abc']}), lost: sub(['sub.nada'], {analyses: ['power-flow'], representations: ['positive']}), loop: sub(['sub.loop'], {analyses: ['power-flow'], representations: ['positive']}), plain: sub(['resistor3ph'])};
  assert.equal(checkSepProfile(subs.outer, subs).ok, true);
  assert.equal(checkSepProfile(subs.wide, subs).ok, false, 'o interno não declara short-circuit');
  assert.equal(checkSepProfile(subs.lost, subs).issues[0].code, 'sep-profile-missing-sub');
  assert.equal(checkSepProfile(subs.loop, subs).ok, false, 'ciclo: recusado sem laço infinito');
  assert.equal(checkSepProfile(subs.loop, subs, new Set(['loop'])).issues[0].code, 'sep-profile-cycle');
  assert.equal(checkSepProfile(sub(['sub.plain'], {analyses: ['power-flow'], representations: ['positive']}), subs).ok, false, 'peça sem declaração');
});
test('região: sem declaração fica de fora (D5); com declaração conferida entra só nas combinações declaradas, com o motivo certo nas demais', () => {
  const subs = {ok: sub(['resistor3ph'], {analyses: ['power-flow'], representations: ['positive']}), bad: sub(['diode'], {analyses: ['power-flow'], representations: ['positive']}), none: sub(['resistor3ph'])};
  assert.deepEqual(compatibility('sub.ok', region('power-flow')), {ok: false, reason: 'no-sep-profile'}, 'sem provedor');
  setSepProfileProvider(sepProfileProviderFor(() => subs));
  assert.deepEqual(compatibility('sub.ok', region('power-flow')), {ok: true});
  assert.deepEqual(compatibility('sub.ok', region('short-circuit')), {ok: false, reason: 'analysis-incompatible'});
  assert.deepEqual(compatibility('sub.ok', region('power-flow', 'abc')), {ok: false, reason: 'representation-incompatible'});
  assert.deepEqual(compatibility('sub.bad', region('power-flow')), {ok: false, reason: 'no-sep-profile'}, 'declaração não sustentada não vale');
  assert.deepEqual(compatibility('sub.none', region('power-flow')), {ok: false, reason: 'no-sep-profile'});
  assert.deepEqual(compatibility('sub.ok', null), {ok: true}, 'fora da região nada muda');
  assert.deepEqual(compatibleVariants('sub.ok', region('power-flow')), ['sub.ok']); assert.deepEqual(compatibleVariants('sub.ok', region('short-circuit')), []);
  assert.equal(checkTransfer([{id: 'X', type: 'sub.ok'}], region('power-flow')).ok, true);
  assert.equal(checkTransfer([{id: 'X', type: 'sub.bad'}], region('power-flow')).issues[0].code, 'no-sep-profile');
});
test('texto do modelo: o perfil SEP vai e volta (com hífen nas análises) e a ausência continua ausente', () => {
  const mk = (sep) => ({name: 't', netlist: {components: []}, submodels: {a: {netlist: {components: [piece('R1', 'resistor', {R: '1'}), piece('P1', 'port', {name: 'x', portKind: 'e'})]}, external: {ports: [], symbol: {}}, ...(sep ? {sep} : {})}}});
  const text = printModelText(mk({analyses: ['power-flow', 'steady-state'], representations: ['positive', 'abc']}));
  assert.match(text, /sep analyses power-flow steady-state/); assert.match(text, /sep representations positive abc/);
  const r = parseModelText(text);
  assert.equal(r.ok, true); assert.deepEqual(r.model.submodels.a.sep, {analyses: ['power-flow', 'steady-state'], representations: ['positive', 'abc']});
  assert.deepEqual(r.model.submodels.a.external, {ports: [], symbol: {}}, 'o perfil não fica duplicado em external');
  const none = parseModelText(printModelText(mk(null))); assert.equal(none.ok, true); assert.equal(none.model.submodels.a.sep, undefined);
});

test('certificação pelo solucionador: bloco trifásico de R e L passa; monofásico em positiva e tipo elétrico sem adaptador são recusados; abc aceita o monofásico', () => {
  const flow = {analyses: ['power-flow'], representations: ['positive']};
  assert.equal(checkSepProfile(sub(['resistor3ph', 'inductor3ph', 'ground', 'voltmeter'], flow), {}).ok, true);
  const single = checkSepProfile(sub(['resistor'], flow), {});
  assert.deepEqual(single.issues.map((i) => [i.code, i.type, i.reason]), [['sep-profile-piece', 'resistor', 'flow-unsupported']], 'o resistor monofásico vira flow-unsupported em sequência positiva');
  assert.equal(checkSepProfile(sub(['resistor', 'inductor'], {analyses: ['power-flow'], representations: ['abc']}), {}).ok, true, 'por fase o monofásico é aceito');
  assert.equal(checkSepProfile(sub(['isine'], flow), {}).issues[0].reason, 'flow-unsupported', 'neutro elétrico (fonte de corrente) sem adaptador de fluxo');
  assert.equal(checkSepProfile(sub(['resistor'], {analyses: ['transient'], representations: ['abc']}), {}).ok, true, 'em EMT vale a permissão de tipos');
});

test('perfil misto: o par precisa ser uma região válida; o provedor entrega só os pares conferidos', () => {
  const subs = {mix: sub(['resistor3ph'], {analyses: ['power-flow', 'short-circuit'], representations: ['positive', 'abc']}), only: sub(['resistor3ph'], {analyses: ['short-circuit'], representations: ['single']})};
  assert.equal(checkSepProfile(subs.only, subs).issues[0].code, 'sep-profile-empty', 'short-circuit/single isolado não é conferido');
  setSepProfileProvider(sepProfileProviderFor(() => subs));
  assert.deepEqual(compatibility('sub.mix', region('power-flow', 'positive')), {ok: true});
  assert.deepEqual(compatibility('sub.mix', region('short-circuit', 'abc')), {ok: true});
  assert.equal(compatibility('sub.mix', region('short-circuit', 'positive')).ok, false, 'o cruzamento curto/positiva não foi declarado como par válido');
  assert.equal(compatibility('sub.only', region('short-circuit', 'single')).ok, false);
});

test('ligações do bloco: fase aberta, fase aterrada e ordem trocada são recusadas; bem ligado passa', () => {
  const p = (id, type, params, ports = {}) => ({id, type, params, ports, position: {x: 0, y: 0}});
  const ports = ['a', 'b', 'c'].map((n) => p('P' + n, 'port', {name: n, portKind: 'e'}, {p: n}));
  const mkSub = (...pieces) => ({netlist: {components: [...pieces, ...ports]}, external: {ports: [], symbol: {}}, sep: {analyses: ['power-flow'], representations: ['abc']}});
  const codes = (s) => checkSepProfile(s, {}).issues.map((i) => i.reason);
  assert.deepEqual(codes(mkSub(p('R1', 'resistor3ph', {R: '1'}, {a: 'a', b: 'b', c: 'c'}))), []);
  assert.deepEqual(codes(mkSub(p('R1', 'resistor3ph', {R: '1'}, {a: 'a', b: 'b', c: 'gnd'}))), ['flow-phase-grounded']);
  assert.deepEqual(codes(mkSub(p('R1', 'resistor3ph', {R: '1'}, {a: 'a', b: 'b'}))), ['flow-open-phase']);
  assert.deepEqual(codes(mkSub(p('R1', 'resistor3ph', {R: '1'}, {a: 'a', b: 'b', c: 'c'}), p('L1', 'inductor3ph', {L: '1e-3'}, {a: 'a', b: 'c', c: 'b'}))), ['flow-phase-order']);
  assert.equal(checkSepProfile({...mkSub(p('R1', 'resistor3ph', {R: '1'}, {a: 'a', b: 'b', c: 'gnd'})), sep: {analyses: ['transient'], representations: ['abc']}}, {}).ok, true, 'em EMT as ligações não se conferem pelo fluxo');
});

test('ligações do bloco desenhado no editor (diagrama): fase aterrada é recusada, bem ligado passa', async () => {
  const {createRegistry, createDocument} = await import('../assets/js/editor/document.js');
  const {createCommandStack} = await import('../assets/js/editor/commands.js');
  const {fastsimDomain} = await import('../assets/js/editor/domains/fastsim.js');
  const build = (grounded) => {
    const registry = createRegistry([fastsimDomain]), doc = createDocument({domain: fastsimDomain.id, registry}), s = createCommandStack(doc);
    const r = s.addComponent({type: 'resistor3ph', position: {x: 200, y: 100}}), g = s.addComponent({type: 'ground', position: {x: 200, y: 300}});
    const ps = ['a', 'b', 'c'].map((n, i) => s.addComponent({type: 'port', position: {x: 20, y: 60 + 40 * i}, params: {name: n, portKind: 'e'}}));
    const pin = (comp, id) => ({componentId: comp, portId: id});
    ['a', 'b', 'c'].forEach((n, i) => { if (grounded && n === 'c') s.addWire({from: pin(r, 'c'), to: pin(g, 'p')}); else s.addWire({from: pin(r, n), to: pin(ps[i], 'p')}); });
    return {diagram: doc.toJSON(), sep: {analyses: ['power-flow'], representations: ['abc']}};
  };
  assert.equal(checkSepProfile(build(false), {}).ok, true, 'bem ligado');
  assert.deepEqual(checkSepProfile(build(true), {}).issues.map((i) => i.reason), ['flow-phase-grounded']);
});

test('ligações: submodelo irmão chamado probe, curto entre duas fases e bloco que não se achata', () => {
  const p = (id, type, params, ports = {}) => ({id, type, params, ports, position: {x: 0, y: 0}});
  const ports = ['a', 'b', 'c'].map((n) => p('P' + n, 'port', {name: n, portKind: 'e'}, {p: n}));
  const sep = {analyses: ['power-flow'], representations: ['abc']};
  const leaf = (c) => ({netlist: {components: [p('R1', 'resistor3ph', {R: '1'}, {a: 'a', b: 'b', c}), ...ports]}, external: {ports: [], symbol: {}}, sep});
  const parent = (name, c) => ({netlist: {components: [p('X', 'sub.' + name, {}, {a: 'a', b: 'b', c}), ...ports]}, external: {ports: [], symbol: {}}, sep});
  for (const name of ['probe', 'filho']) {   // o nome do filho não pode confundir a instância de prova
    const subs = {[name]: leaf('c'), grupo: parent(name, 'gnd')};
    assert.equal(checkSepProfile(subs[name], subs).ok, true, `${name} isolado: três fases corretas`);
    assert.deepEqual(checkSepProfile(subs.grupo, subs).issues.map((i) => i.reason), ['flow-phase-grounded'], `${name}: a fase aterrada do pai aparece`);
  }
  assert.deepEqual(checkSepProfile(leaf('b'), {}).issues.map((i) => i.reason), ['flow-phase-short'], 'curto entre duas fases');
  const loop = {netlist: {components: [p('X', 'sub.laco', {}, {a: 'a', b: 'b', c: 'c'}), ...ports]}, external: {ports: [], symbol: {}}, sep};
  const r = checkSepProfile(loop, {laco: loop});
  assert.equal(r.ok, false, 'laço: não aprova');
  // tipos aceitos e ligações do bloco que não se achatam: a recusa vem da prova (flatten-failed), não da checagem de tipos
  const broken = {diagram: {components: [{id: 'R1', type: 'resistor3ph', params: {}}], wires: 'inválido'}, external: {ports: [], symbol: {}}, sep};
  assert.deepEqual(checkSepProfile(broken, {}).issues.map((i) => i.reason), ['flatten-failed'], 'diagrama inválido com tipos aceitos');
});
