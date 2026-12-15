import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain, getSpec, sumLayout} from '../assets/js/editor/domains/fastsim.js';
import {BLOCK_SYMBOL_STYLES} from '../assets/js/editor/block-symbols.js';

test('Fast Sim gain and sum have the same graphic variants as the EEVL Spice blocks (default first, positional value stays first)', () => {
  const registry = createRegistry([fastsimDomain]);
  for (const [type, shape] of [['gain', 'gain'], ['sum', 'sum']]) {
    const d = registry.getType(type), s = d.params.symbolStyle;
    assert.deepEqual([...s.options].sort(), [...BLOCK_SYMBOL_STYLES[shape], ...(type === 'sum' ? ['circle-sigma'] : [])].sort(), type);   // the Σ circle with one vector input is Fast Sim only
    assert.equal(s.default, s.options[0]);
    assert.notEqual(Object.keys(d.params)[0], 'symbolStyle');
  }
});

test('Fast Sim sum: five layouts, the layout defines the inputs, old files get the nearest layout', () => {
  const ids = (p) => getSpec('sum', p).ports.filter((q) => q.kind === 'in' || q.id.startsWith('u')).map((q) => [q.id, q.offset.x, q.offset.y]);
  assert.deepEqual(ids({signs: '+-', symbolStyle: 'circle'}), [['u1', 0, 30], ['u2', 40, 60]]);
  assert.deepEqual(ids({signs: '+-', symbolStyle: 'circle-tb'}), [['u1', 40, 0], ['u2', 40, 60]]);
  assert.deepEqual(ids({signs: '+-+', symbolStyle: 'circle3'}), [['u1', 0, 30], ['u2', 40, 60], ['u3', 40, 0]]);
  assert.deepEqual(ids({signs: '+', over: 'elements', symbolStyle: 'circle-sigma'}), [['u1', 0, 30]]);
  // nearest layout for a count that does not fit
  assert.equal(sumLayout({signs: '+-+', symbolStyle: 'circle'}), 'circle3');
  assert.equal(sumLayout({signs: '+-+-', symbolStyle: 'circle'}), 'box');
  assert.equal(sumLayout({signs: '+', over: 'elements'}), 'circle-sigma');
  assert.equal(sumLayout({signs: '++', symbolStyle: 'box'}), 'box');
});

test('Fast Sim sum: choosing a layout sets the signs and `over`; changing them picks the layout', () => {
  const d = createRegistry([fastsimDomain]).getType('sum');
  assert.deepEqual(d.derive({signs: '+-+-', over: 'ports', symbolStyle: 'circle'}, 'symbolStyle'), {set: {signs: '+-', over: 'ports'}});
  assert.deepEqual(d.derive({signs: '+-', over: 'ports', symbolStyle: 'circle-sigma'}, 'symbolStyle'), {set: {signs: '+', over: 'elements'}});
  assert.deepEqual(d.derive({signs: '+', over: 'elements', symbolStyle: 'circle'}, 'over').set?.symbolStyle, 'circle-sigma');
});

test('Fast Sim sum: from the vector form (over = elements) the inspector can go back to scalar inputs, whatever the order its fields are applied in', async () => {
  const {createDocument} = await import('../assets/js/editor/document.js');
  const {createCommandStack} = await import('../assets/js/editor/commands.js');
  const orders = [['signs', 'over', 'symbolStyle'], ['over', 'symbolStyle', 'signs'], ['symbolStyle', 'signs', 'over']];
  const target = {signs: '+-', over: 'ports', symbolStyle: 'circle'};
  for (const order of orders) {
    const registry = createRegistry([fastsimDomain]), st = createCommandStack(createDocument({domain: 'fastsim', registry}));
    const id = st.addComponent({type: 'sum', position: {x: 0, y: 0}, params: {signs: '+', over: 'elements', symbolStyle: 'circle-sigma'}});
    for (const name of order) st.setParam(id, name, target[name]);
    const c = st.doc.getComponent(id);
    assert.deepEqual({signs: c.params.signs, over: c.params.over, symbolStyle: c.params.symbolStyle}, target, order.join(','));
    assert.equal(getSpec('sum', c.params).ports.filter((q) => q.id.startsWith('u')).length, 2);
  }
});

test('Fast Sim gain and sum: same drawing as EEVL Spice, arrowheads touch the body (mux / demux included)', async () => {
  const {blockSymbol} = await import('../assets/js/editor/block-symbols.js');
  const view = await import('../assets/js/editor/domains/fastsim-view.js');
  const registry = createRegistry([fastsimDomain]);
  const fake = {createElementNS: (ns, tag) => ({tag, attrs: {}, children: [], style: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }})};
  const draw = (type, over = {}) => {
    const d = registry.getType(type), params = {...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...over};
    const out = view.fastsimSymbolRenderer({id: 'P', type, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params}, {document: fake});
    const all = []; const walk = (n) => { all.push(n); for (const c of n.children ?? []) walk(c); }; walk(out.node);
    return {all, params};
  };
  const body = (nodes) => nodes.filter((n) => n.tag === 'path' || n.tag === 'circle').map((n) => n.attrs.d ?? `circle${n.attrs.r}`);
  // gain: the Spice figure (body 10..50 x -20..20) (rectangles and squares have rx 5 like the other blocks; the triangle stays sharp)
  const sq = draw('gain', {symbolStyle: 'square'}).all.find((n) => n.tag === 'rect');
  assert.deepEqual([sq.attrs.x, sq.attrs.y, sq.attrs.width, sq.attrs.height, sq.attrs.rx].map(Number), [10, -20, 40, 40, 5], 'square gain: Spice box, rounded');
  assert.ok(draw('gain').all.some((n) => n.tag === 'path' && n.attrs.d === blockSymbol('gain', {inputs: 1}).elements.find((e) => !e.arrow && /Z$/.test(e.attrs.d ?? '')).attrs.d), 'triangle gain: exactly the Spice triangle (not rounded)');
  assert.ok(draw('sum', {signs: '+-+-', symbolStyle: 'box'}).all.some((n) => n.tag === 'rect' && Number(n.attrs.rx) === 5), 'sum box rounded');
  // sum circle: same circle radius as Spice
  const r = blockSymbol('sum', {inputs: 2, signs: '+-', style: 'circle'}).elements.find((e) => e.tag === 'circle').attrs.r;
  assert.ok(draw('sum', {signs: '+-', symbolStyle: 'circle'}).all.some((n) => n.tag === 'circle' && String(n.attrs.r) === String(r) && !String(n.attrs.class ?? '').includes('fs-port')), 'sum circle radius = Spice');
  // arrowhead tips (the point of "M.. L<tip> .. L..") sit on the body: mux / demux bar at W/2 - 5, gain at 20 (Spice body at 10, moved by 10)
  const tipX = (n) => Number(/L([-\d.]+) /.exec(n.attrs.d)[1]);
  const arrows = (type, over) => draw(type, over).all.filter((n) => String(n.attrs?.class ?? '').includes('fs-arrow') && n.tag === 'path');
  for (const t of ['mux', 'demux']) { const spec = getSpec(t, registry.getType(t).params ? Object.fromEntries(Object.entries(registry.getType(t).params).map(([k, s]) => [k, s.default])) : {}); assert.ok(arrows(t).every((n) => tipX(n) === spec.W / 2 - 5), `${t} arrow on the bar`); }
  assert.ok(arrows('gain').every((n) => tipX(n) === 10), 'gain arrow on the triangle (tip x = 10 in the Spice drawing, which Fast Sim moves by 10)');
});

test('Sistemas Lineares: os símbolos de integrator (layouts, domínios) e de tf / ss discretizados desenham sem erro e com os pinos certos', async () => {
  const {createRegistry} = await import('../assets/js/editor/document.js');
  const view = await import('../assets/js/editor/domains/fastsim-view.js');
  const registry = createRegistry([fastsimDomain]);
  const fake = {createElementNS: (ns, tag) => ({tag, attrs: {}, children: [], style: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }})};
  const draw = (type, over = {}) => {
    const d = registry.getType(type), params = {...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...over};
    const out = view.fastsimSymbolRenderer({id: 'P', type, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params}, {document: fake});
    const all = []; const walk = (n) => { all.push(n); for (const c of n.children ?? []) walk(c); }; walk(out.node);
    return all;
  };
  for (const layout of ['normal', 'reset', 'reset-pause']) for (const domain of ['continuous', 'discretized', 'discrete']) assert.ok(draw('integrator', {layout, domain, imethod: 'trapezoidal'}).length > 3, `${layout} ${domain}`);
  for (const t of ['tf', 'ss']) for (const domain of ['continuous', 'discretized', 'discrete']) assert.ok(draw(t, {domain}).length > 3, `${t} ${domain}`);
  const pins = (layout) => getSpec('integrator', {layout}).ports.map((q) => `${q.id}@${q.offset.x},${q.offset.y}`);
  assert.deepEqual(pins('normal'), ['u@0,20', 'y@80,20']);
  assert.deepEqual(pins('reset'), ['u@0,20', 'r@40,60', 'y@80,20']);
  assert.deepEqual(pins('reset-pause'), ['u@0,20', 'r@30,60', 'h@50,60', 'y@80,20']);
  assert.deepEqual(pins('wrap-pause'), ['u@0,20', 'h@40,60', 'y@80,20']);   // all commands below the box, which is 60 px tall with them (40 without)
  assert.equal(getSpec('integrator', {layout: 'reset'}).H, 60); assert.equal(getSpec('integrator', {layout: 'normal'}).H, 40);
});
