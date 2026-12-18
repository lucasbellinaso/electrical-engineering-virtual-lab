import test from 'node:test';
import assert from 'node:assert/strict';
import { validMirror, safeUrl } from '../experiments/scripts/presenter-mirror-core.js';

const element = (tag = 'div') => ({ tag, ns: 'html', attrs: {}, styles: {}, children: [] });
const mirror = () => ({ width: 1366, height: 768, revision: 1, context: 1, root: { className: '', styles: {}, bodyStyles: {}, dataset: {} }, tree: [element()], sheets: ['body { margin: 0 }'], cursor: { x: 30, y: 50, visible: true } });
test('passive application mirror accepts DOM, shadow editor, SVG and scroll state', () => {
  const m = mirror();
  m.tree[0].shadow = { sheets: [], tree: [{ ...element(), scroll: { top: 300, left: 20 }, children: [{ text: 'x=42; % comentário' }] }] };
  m.tree.push({ ...element('path'), ns: 'svg', attrs: { d: 'M0 0L1 1' } });
  assert.equal(validMirror(m), true);
});
test('mirror rejects executable nodes, event attributes, malformed geometry and invalid shadow hosts', () => {
  for (const mutate of [m => m.tree.push(element('script')), m => m.tree[0].attrs.onclick = 'run()', m => m.width = Infinity, m => m.cursor.x = NaN, m => m.tree[0].scroll = { top: '4', left: 0 }, m => m.tree.push({ ...element('input'), shadow: { tree: [], sheets: [] } })]) {
    const m = mirror(); mutate(m); assert.equal(validMirror(m), false);
  }
});
test('mirror resource URLs stay within the application origin or raster data', () => {
  const url = value => safeUrl(value, 'https://example.org', 'https://example.org/studio/');
  assert.equal(url('../icon.svg'), 'https://example.org/icon.svg');
  assert.equal(url('#symbol'), '#symbol');
  assert.equal(url('data:image/png;base64,abc'), 'data:image/png;base64,abc');
  for (const value of ['javascript:alert(1)', 'https://other.org/image.png', 'data:text/html,abc', 'data:image/svg+xml,abc']) assert.equal(url(value), null);
});
test('mirror keeps the popover state: closed popovers stay hidden in the inert copy', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../assets/js/presenter/mirror.js', import.meta.url), 'utf8');
  assert.match(src, /\[':popover-open', 'mirror-popover-open'\]/);
  assert.match(src, /hasAttribute\('popover'\)/);
  assert.match(src, /\.replace\(\/:popover-open\\b\/g, '\.mirror-popover-open'\)/);
  assert.match(src, /\.mirror-popover:not\(\.mirror-popover-open\)\{display:none!important\}/);
});
