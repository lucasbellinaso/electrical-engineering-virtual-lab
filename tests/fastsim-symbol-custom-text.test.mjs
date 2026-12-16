// "Texto no símbolo" (display.text) of the blocks that accept it: rendering must not throw. A ReferenceError in this branch of the
// renderer made the whole editor stop responding after the text was applied to a Script block.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {fastsimSymbolRenderer} from '../assets/js/editor/domains/fastsim-view.js';
import {setScriptPinInfo} from '../assets/js/editor/domains/fastsim-script-pins.js?v=1.1.183';

const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }}; }};
const defaults = (type) => Object.fromEntries(Object.entries(fastsimDomain.types[type].params).map(([k, s]) => [k, s.default]));

// (same ?v= query as the renderer's import: the module instance must be the same one)
// the app registers where a script's functions text comes from; the labels of the pins are drawn only then (that is where the bug was)
setScriptPinInfo(() => ({functions: 'function [y1, y2] = myfn(u1, u2)\nend', widths: {}}));

for (const type of ['tf', 'ss', 'nlss', 'constant', 'mathfn', 'script', 'simple_c', 'expression']) {
  test(`${type}: the block draws with a custom text on the symbol`, () => {
    const component = {id: 'B1', type, params: defaults(type), rotation: 0, mirror: false, display: {text: 'resa'}};
    const r = fastsimSymbolRenderer(component, {document: dom});
    assert.ok(r.node, 'symbol node');
    const again = fastsimSymbolRenderer({...component, display: {text: '$G(s)$'}}, {document: dom});   // LaTeX text too
    assert.ok(again.node);
  });
}
