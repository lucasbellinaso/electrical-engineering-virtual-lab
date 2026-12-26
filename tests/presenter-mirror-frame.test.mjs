import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { FRAME_BASE_CSS, frameRulesCss, rewriteFrameSelector, rewriteFrameValues } from '../assets/js/presenter/mirror-frame-css.js';

test('html, :root and body of a frame become elements of the copy; other names stay', () => {
  assert.equal(rewriteFrameSelector('html'), '.mirror-frame-html');
  assert.equal(rewriteFrameSelector(':root, body > main'), '.mirror-frame-html, .mirror-frame-body > main');
  assert.equal(rewriteFrameSelector('html[data-theme="dark"] body .card'), '.mirror-frame-html[data-theme="dark"] .mirror-frame-body .card');
  assert.equal(rewriteFrameSelector(':is(html, body) p'), ':is(.mirror-frame-html, .mirror-frame-body) p');
  assert.equal(rewriteFrameSelector('.html-view, .body-text, #tbody, .htmlish'), '.html-view, .body-text, #tbody, .htmlish');
  assert.match(FRAME_BASE_CSS, /^\.mirror-frame-html\{all:initial;display:block/);
});

test('viewport units refer to the frame and addresses become absolute', () => {
  assert.equal(rewriteFrameValues('height: 100vh; min-height: 50dvh; width: 2.5vw', 'https://x.test/a/'),
    'height: calc(100 * var(--mirror-frame-vh, 1vh)); min-height: calc(50 * var(--mirror-frame-vh, 1vh)); width: calc(2.5 * var(--mirror-frame-vw, 1vw))');
  assert.equal(rewriteFrameValues('background: url("img/a.png")', 'https://x.test/app/style.css'), 'background: url("https://x.test/app/img/a.png")');
  assert.equal(rewriteFrameValues('background: url(data:image/png;base64,AA)', 'https://x.test/'), 'background: url(data:image/png;base64,AA)');
  assert.equal(rewriteFrameValues('margin: 4vmin', 'https://x.test/'), 'margin: 4vmin', 'vmin and vmax are left as they are');
});

test('media queries are decided by the frame window; the other rules are rewritten', () => {
  const rule = (selectorText, cssText) => ({ type: 1, selectorText, style: { cssText }, cssText: `${selectorText} { ${cssText} }` });
  const rules = [
    rule('body', 'margin: 0px;'),
    { type: 4, conditionText: '(max-width: 600px)', cssRules: [rule('.wide', 'display: none;')] },
    { type: 4, conditionText: '(min-width: 900px)', cssRules: [rule('.narrow', 'display: none;')] },
    { type: 12, conditionText: '(display: grid)', cssRules: [rule('main', 'height: 10vh;')] },
    { type: 5, cssText: '@font-face { src: url("f.woff2"); }' },
    rule('button:hover', 'color: red;'),
    { type: 1, get selectorText() { throw Error('unreadable'); } },
  ];
  const css = frameRulesCss(rules, { matches: condition => condition === '(max-width: 600px)', base: 'https://x.test/app/', states: text => text.replace(/:hover\b/g, '.mirror-hover') });
  assert.match(css, /^\.mirror-frame-body\{margin: 0px;\}/);
  assert.match(css, /\.wide\{display: none;\}/, 'the query that the frame matches applies always');
  assert.doesNotMatch(css, /\.narrow/, 'the query that the frame does not match is left out');
  assert.match(css, /@supports \(display: grid\)\{main\{height: calc\(10 \* var\(--mirror-frame-vh, 1vh\)\);\}/);
  assert.match(css, /@font-face \{ src: url\("https:\/\/x\.test\/app\/f\.woff2"\); \}/);
  assert.match(css, /button\.mirror-hover\{color: red;\}/);
});

test('the mirror copies a same-origin frame into a shadow root and keeps only the place of the others', async () => {
  const source = await readFile(new URL('../assets/js/presenter/mirror.js', import.meta.url), 'utf8');
  assert.match(source, /if \(!svg && tag === 'iframe'\) return snapshotFrame\(node, context\);/);
  assert.match(source, /try \{ doc = frame\.contentDocument; \} catch/);
  assert.match(source, /'data-mirror-frame': 'closed'/);
  assert.match(source, /shadow: \{ sheets: \[css\], tree: \[root\] \}/);
  // Its changes, reloads and the pointer over it reach the capture.
  assert.match(source, /observe\(doc\.documentElement\);/);
  assert.match(source, /element\.addEventListener\('load', mark\)/);
  assert.match(source, /else if \(el\.shadowRoot\?\.childNodes\.length\) el\.shadowRoot\.replaceChildren\(\);/);
  // iframe itself is never part of the passive vocabulary.
  const schema = await readFile(new URL('../assets/js/presenter/mirror-schema.js', import.meta.url), 'utf8');
  assert.doesNotMatch(schema.match(/HTML_TAGS = new Set\('([^']+)'/)[1], /\biframe\b/);
});

test('a canvas goes as a PNG picture of its pixels, checked again while the presenter is connected', async () => {
  const source = await readFile(new URL('../assets/js/presenter/mirror.js', import.meta.url), 'utf8');
  assert.match(source, /if \(!svg && tag === 'canvas'\) return snapshotCanvas\(node, context\);/);
  assert.match(source, /canvas\.toDataURL\('image\/png'\)/);
  assert.match(source, /const CANVAS_PIXELS = 3000000;/);
  assert.match(source, /const CANVAS_CHECK = 400, CANVAS_BUDGET = 8000000;/);
  assert.match(source, /checkCanvases\(\);/);
  // A canvas that cannot be read keeps its place, and the picture is an image the passive vocabulary accepts.
  assert.match(source, /'data-mirror-canvas': 'closed'/);
  const { encodeCanvas } = await import('../assets/js/presenter/mirror.js');
  assert.equal(encodeCanvas({ width: 0, height: 10 }), '');
  assert.equal(encodeCanvas({ width: 10, height: 10, toDataURL() { throw Error('tainted'); } }), '');
  assert.equal(encodeCanvas({ width: 10, height: 10, toDataURL: type => `data:${type};base64,AA` }), 'data:image/png;base64,AA');
  const { safeUrl } = await import('../assets/js/presenter/mirror-schema.js');
  assert.equal(safeUrl('data:image/png;base64,AA', 'https://x.test', 'https://x.test/'), 'data:image/png;base64,AA');
});

test('a WebGL canvas that reads empty is read from a stream, only while the capture lives', async () => {
  const source = await readFile(new URL('../assets/js/presenter/mirror.js', import.meta.url), 'utf8');
  assert.match(source, /element\.captureStream\(4\)/);
  assert.match(source, /picture !== blankOf\(element\)/, 'only for a canvas whose picture equals an empty one');
  assert.match(source, /const STREAMS = 8,/);
  assert.match(source, /destroy\(\) \{\s*stopStreams\(\);/, 'the streams end with the capture');
  assert.match(source, /track\.stop\(\)/);
  // Nothing is created on a canvas that has no context: the mirror never calls getContext on the page's canvases.
  assert.doesNotMatch(source.replace(/copy\.getContext\('2d'\)/g, '').replace(/context\.getContext/g, ''), /\belement\.getContext\(|canvas\.getContext\(/);
  const page = await readFile(new URL('./browser/mirror-webgl.js', import.meta.url), 'utf8');
  assert.match(page, /preserveDrawingBuffer/);
});
