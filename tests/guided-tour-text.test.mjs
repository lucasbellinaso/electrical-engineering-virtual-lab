import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, uiKeys, protectedSpans, renderText, TourTextError } from '../assets/js/ui/guided-tour-text.js?v=1.1.138';

// DOM mínimo: o suficiente para renderText (a verificação em navegador cobre o DOM real).
class N { constructor(t, tag, v) { this.nodeType = t; this.tag = tag; this.value = v; this.children = []; this.className = ''; this._text = ''; }
  appendChild(c) { this.children.push(c); return c; }
  set textContent(v) { this._text = v; } get textContent() { return this.nodeType === 3 ? this.value : this._text || this.children.map((c) => c.textContent).join(''); } }
const doc = { createDocumentFragment: () => new N(11, '#frag'), createTextNode: (v) => new N(3, '#text', v), createElement: (t) => new N(1, t) };
const html = (n) => (n.nodeType === 3 ? n.value : n.tag === '#frag' ? n.children.map(html).join('') : `<${n.tag}>${n.children.length ? n.children.map(html).join('') : n._text}</${n.tag}>`);

test('tokenize: text, code, math and ui references', () => {
  assert.deepEqual(tokenize('Defina `Vdc` e `R`; $\\tau = RC$ em {ui:tb.run}.'), [
    { type: 'text', value: 'Defina ' }, { type: 'code', value: 'Vdc' }, { type: 'text', value: ' e ' }, { type: 'code', value: 'R' },
    { type: 'text', value: '; ' }, { type: 'math', value: '\\tau = RC' }, { type: 'text', value: ' em ' }, { type: 'ui', value: 'tb.run' }, { type: 'text', value: '.' },
  ]);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize('só texto'), [{ type: 'text', value: 'só texto' }]);
});

test('tokenize: an escaped dollar is literal; unclosed marks and malformed {ui:} are rejected', () => {
  assert.deepEqual(tokenize('custa 5\\$ e 6\\$'), [{ type: 'text', value: 'custa 5$ e 6$' }]);
  assert.throws(() => tokenize('abre $x'), TourTextError);
  assert.throws(() => tokenize('abre `x'), TourTextError);
  assert.throws(() => tokenize('vazio $$'), TourTextError);
  assert.throws(() => tokenize('{ui:}'), TourTextError);
  assert.throws(() => tokenize('{ui:a b}'), TourTextError);
  assert.throws(() => tokenize('{ui:aberto'), TourTextError);
});

test('uiKeys and protectedSpans extract what must stay identical across languages', () => {
  assert.deepEqual(uiKeys('Use {ui:a.b} e {ui:c}'), ['a.b', 'c']);
  assert.deepEqual(protectedSpans('Defina `Vdc`, $R_1$ e {ui:x}'), ['code:Vdc', 'math:R_1']);
});

test('renderText: builds nodes, never markup; HTML in the text stays text', () => {
  const frag = renderText('<img src=x onerror=1> & `a<b` $x^2$ {ui:k}', doc, { tr: (k) => `[${k}]`, renderMath: (tex, d) => { const e = d.createElement('span'); e.textContent = `M(${tex})`; return e; } });
  assert.equal(html(frag), '<img src=x onerror=1> & <code>a<b</code> <span>M(x^2)</span> <strong>[k]</strong>');
  const text = frag.children[0];
  assert.equal(text.nodeType, 3, 'markup-looking input becomes a text node');
});

test('renderText: math falls back to code when there is no renderer or it fails; bad marks degrade to plain text', () => {
  assert.equal(html(renderText('$a$', doc)), '<code>a</code>');
  assert.equal(html(renderText('$a$', doc, { renderMath: () => { throw new Error('x'); } })), '<code>a</code>');
  assert.equal(html(renderText('$a$', doc, { renderMath: () => null })), '<code>a</code>');
  assert.equal(html(renderText('aberto $x', doc)), 'aberto $x');
});
