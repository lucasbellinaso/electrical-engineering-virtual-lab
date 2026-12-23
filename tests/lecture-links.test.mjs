import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inlineOfUnits, unitsOfInline } from '../assets/js/lecture/rich-text.js';
import { inlineToMarkdown, markdownToInline } from '../assets/js/lecture/text.js';

const link = (text, href = text) => ({ tag: 'a', attrs: { href }, children: [text] });

test('Lecture: endereço de Internet vira link sozinho, sem a pontuação em volta', () => {
  assert.deepEqual(markdownToInline('Veja https://a.org/x_y?q=1~2, (www.b.com.br) e http://c.org/a_(b).'), [
    'Veja ', link('https://a.org/x_y?q=1~2'), ', (', link('www.b.com.br', 'https://www.b.com.br'), ') e ', link('http://c.org/a_(b)'), '.']);
  assert.deepEqual(markdownToInline('**https://a.org**'), [{ tag: 'strong', attrs: {}, children: [link('https://a.org')] }]);
  for (const source of ['a@www.b.com', 'xhttps://a.org', 'https://', 'www.', '`https://a.org`']) {
    assert.ok(markdownToInline(source).every(item => typeof item === 'string' || item.tag === 'code'), source);
  }
  // Signs of the address stay, also when a mark surrounds it.
  for (const address of ['https://a.org/wiki/C++', 'https://a.org/file~', 'https://a.org/?q=abc+', 'https://a.org/x[1]']) {
    assert.deepEqual(markdownToInline(`${address}.`), [link(address), '.'], address);
    assert.equal(inlineToMarkdown([link(address)]), address);
    assert.deepEqual(markdownToInline(`*${address}*`), [{ tag: 'em', attrs: {}, children: [link(address)] }], address);
  }
  assert.deepEqual(markdownToInline('~~https://a.org~~ (ver [https://b.org])'), [{ tag: 's', attrs: {}, children: [link('https://a.org')] }, ' (ver [', link('https://b.org'), '])']);
  assert.deepEqual(markdownToInline('[site](https://a.org)'), [link('site', 'https://a.org')]);
});

test('Lecture: o endereço volta como texto e o link acompanha a edição', () => {
  for (const source of ['Veja https://a.org/x_y e www.b.com.', '*https://a.org*', '[site](https://a.org)']) {
    assert.equal(inlineToMarkdown(markdownToInline(source)), source);
  }
  const glued = ['ver', link('https://a.org')];
  assert.deepEqual(markdownToInline(inlineToMarkdown(glued)), glued);
  const units = unitsOfInline([link('https://a.org')]);
  units.push({ text: '/', marks: [] }, { text: 'b', marks: [] });
  assert.deepEqual(inlineOfUnits(units), [link('https://a.org/b')]);
  // A plain address of an imported file can still be edited as text.
  assert.equal(inlineToMarkdown(['em https://a.org']), 'em https://a.org');
});
