import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain, getSpec, sumLayout, productLayout} from '../assets/js/editor/domains/fastsim.js';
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
  assert.deepEqual(ids({signs: '+-', symbolStyle: 'circle'}), [['u1', 0, 30], ['u2', 30, 60]]);   // 60 x 60 frame, circle of diameter 30 (3 grid steps)
  assert.deepEqual(ids({signs: '+-', symbolStyle: 'circle-tb'}), [['u1', 30, 0], ['u2', 30, 60]]);
  assert.deepEqual(ids({signs: '+-+', symbolStyle: 'circle3'}), [['u1', 0, 30], ['u2', 30, 60], ['u3', 30, 0]]);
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
  // sum circle: diameter 3 grid steps (r = 15) in the 60 x 60 frame
  assert.ok(draw('sum', {signs: '+-', symbolStyle: 'circle'}).all.some((n) => n.tag === 'circle' && String(n.attrs.r) === '15' && !String(n.attrs.class ?? '').includes('fs-port')), 'sum circle: diameter 30');
  // arrowhead tips (the point of "M.. L<tip> .. L..") sit on the body: mux / demux bar at W/2 - 5, gain at 10 (the Spice body, not moved)
  const tipX = (n) => Number(/L([-\d.]+) /.exec(n.attrs.d)[1]);
  const arrows = (type, over) => draw(type, over).all.filter((n) => String(n.attrs?.class ?? '').includes('fs-arrow') && n.tag === 'path');
  for (const t of ['mux', 'demux']) { const spec = getSpec(t, registry.getType(t).params ? Object.fromEntries(Object.entries(registry.getType(t).params).map(([k, s]) => [k, s.default])) : {}); assert.ok(arrows(t).every((n) => tipX(n) === spec.W / 2 - 5), `${t} arrow on the bar`); }
  assert.ok(arrows('gain').every((n) => tipX(n) === 10), 'gain arrow on the triangle (tip x = 10, leads of one grid step)');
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

test('Fast Sim product and divide: rounded square / rectangle layouts, the layout defines the inputs, leads of one grid step', () => {
  const pins = (type, p) => getSpec(type, p).ports.map((q) => [q.id, q.offset.x, q.offset.y]);
  assert.deepEqual(pins('product', {n: 2, symbolStyle: 'square'}), [['u1', 0, 30], ['u2', 30, 60], ['y', 60, 30]]);
  assert.deepEqual(pins('product', {n: 3, symbolStyle: 'square3'}), [['u1', 0, 30], ['u2', 30, 60], ['u3', 30, 0], ['y', 60, 30]]);
  assert.deepEqual(pins('product', {n: 2, symbolStyle: 'rect'}), [['u1', 0, 20], ['u2', 0, 40], ['y', 60, 30]]);   // rectangle (4 grid steps wide): every input on the left
  assert.deepEqual(pins('product', {n: 4, symbolStyle: 'rect'}).map((q) => q[1]), [0, 0, 0, 0, 60]);
  assert.deepEqual(pins('divide', {symbolStyle: 'square'}), [['n', 0, 30], ['d', 30, 60], ['y', 60, 30]]);
  assert.deepEqual(pins('divide', {symbolStyle: 'rect'}), [['n', 0, 20], ['d', 0, 40], ['y', 60, 30]]);
  assert.deepEqual(pins('product', {n: 2}), pins('product', {n: 2, symbolStyle: 'square'}), 'older files (no style) take the square');
  assert.equal(productLayout({n: 5, symbolStyle: 'square'}), 'rect');
  assert.equal(productLayout({n: 3, symbolStyle: 'square'}), 'square3');
  assert.equal(productLayout({n: 3, symbolStyle: 'rect'}), 'rect');
  const d = createRegistry([fastsimDomain]).getType('product');
  assert.deepEqual(d.derive({n: 2, symbolStyle: 'square3'}, 'symbolStyle'), {set: {n: 3}});
  assert.deepEqual(d.derive({n: 3, symbolStyle: 'square'}, 'symbolStyle'), {set: {n: 2}});
  assert.deepEqual(d.derive({n: 4, symbolStyle: 'square'}, 'n'), {set: {symbolStyle: 'rect'}});
  assert.deepEqual(d.derive({n: 2, symbolStyle: 'rect'}, 'n'), {set: {symbolStyle: 'rect'}});
});

test('Fast Sim product and divide are drawn as rounded rectangles (no circle), leads end on the body, pins on the 10 px grid', async () => {
  const view = await import('../assets/js/editor/domains/fastsim-view.js');
  const registry = createRegistry([fastsimDomain]);
  const fake = {createElementNS: (ns, tag) => ({tag, attrs: {}, children: [], style: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }})};
  for (const [type, over] of [['product', {n: 2, symbolStyle: 'square'}], ['product', {n: 3, symbolStyle: 'square3'}], ['product', {n: 3, symbolStyle: 'rect'}], ['product', {n: 2, symbolStyle: 'rect'}], ['product', {n: 5, symbolStyle: 'rect'}], ['divide', {symbolStyle: 'square'}], ['divide', {symbolStyle: 'rect'}]]) {
    const d = registry.getType(type), params = {...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...over};
    const out = view.fastsimSymbolRenderer({id: 'P', type, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params}, {document: fake});
    const all = []; const walk = (n) => { all.push(n); for (const c of n.children ?? []) walk(c); }; walk(out.node);
    const body = all.find((n) => n.tag === 'rect');
    assert.ok(body && Number(body.attrs.rx) === 5, `${type} ${over.symbolStyle}: rounded body`);
    assert.ok(!all.some((n) => n.tag === 'circle' && !String(n.attrs.class ?? '').includes('fs-port')), `${type}: no circle`);
    const spec = getSpec(type, params), x0 = Number(body.attrs.x), x1 = x0 + Number(body.attrs.width), y0 = Number(body.attrs.y), y1 = y0 + Number(body.attrs.height);
    assert.equal(x1 - x0, 40, `${type} ${over.symbolStyle}: body 4 grid steps wide`);
    assert.equal(spec.W, 60, `${type} ${over.symbolStyle}: frame = body + one lead on each side`);
    assert.equal(x0, 10, `${type}: body starts one lead from the left edge`);
    for (const q of spec.ports) {
      assert.ok(q.offset.x % 10 === 0 && q.offset.y % 10 === 0, `${type}: pin ${q.id} on the grid`);
      if (q.id === 'y') assert.equal(q.offset.x, x1 + 10, `${type} ${over.symbolStyle}: the output pin is at the tip of its lead, outside the right edge`);
      if (q.offset.x === 0) assert.equal(x0 - q.offset.x, 10, `${type}: left pin ${q.id} one grid step outside the body`);
      const dist = Math.min(Math.abs(q.offset.x - x0), Math.abs(q.offset.x - x1), Math.abs(q.offset.y - y0), Math.abs(q.offset.y - y1));
      assert.equal(dist, 10, `${type} ${over.symbolStyle}: the lead of ${q.id} is one grid step`);
    }
  }
});

test('Fast Sim: comparator output on the apex row; join / split leads of one grid step; pins on the 10 px grid', () => {
  const registry = createRegistry([fastsimDomain]), defaults = (t) => Object.fromEntries(Object.entries(registry.getType(t).params ?? {}).map(([k, s]) => [k, s.default]));
  const cmp = getSpec('compare', defaults('compare'));
  assert.equal(cmp.ports.find((q) => q.id === 'y').offset.y, cmp.H / 2, 'compare: output centred between a and b (the apex of the triangle), no jog');
  for (const t of ['mux', 'demux']) {
    for (const n of [2, 3, 5]) {
      const spec = getSpec(t, {...defaults(t), n});
      assert.equal(spec.W, 30, `${t} n=${n}: body bar 10 px wide + one grid step of lead each side`);
      for (const q of spec.ports) assert.ok(q.offset.x % 10 === 0 && q.offset.y % 10 === 0, `${t} n=${n} ${q.id} on the grid`);
    }
  }
});
