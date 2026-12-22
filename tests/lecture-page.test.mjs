import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import vm from 'node:vm';
import { serializeLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';

const lesson = () => blankLecture('pt-BR', 'Preço em $& e $1', 'Início');
const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

test('Lecture L3: a CSP autoriza só o motor e as folhas incorporadas, por hash', () => {
  const html = buildLecturePage(lesson());
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(match => hash(match[1]));
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(match => hash(match[1]));
  assert.equal(scripts.length, 1);
  assert.equal(styles.length, 2);
  assert.ok(policy.includes(`script-src ${scripts[0]}; style-src ${styles.join(' ')}`));
  assert.match(policy, /^default-src 'none'/);
  assert.doesNotMatch(policy, /unsafe|https?:|\*/);
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<style'));
  assert.doesNotMatch(html, /reveal|<link|src="http/i);
});

test('Lecture L3: o motor não altera o conteúdo canônico da aula', () => {
  const data = lesson();
  const main = html => /<main[\s\S]*<\/main>/.exec(html)[0];
  assert.equal(main(buildLecturePage(data)), main(serializeLecture(data)));
  assert.match(buildLecturePage(data), /<title>Preço em \$&amp; e \$1<\/title>/);
  assert.equal(buildLecturePage(data), buildLecturePage(data));
  data.theme = { base: 'board' };
  assert.equal(buildLecturePage(data).match(/<style/g).length, 2);
  assert.match(buildLecturePage(data), /^main \{ --lecture-background: #173a2f/m);
});

test('Lecture L3: o motor incorporado é autocontido', () => {
  const [, script] = /<script[^>]*>([\s\S]*?)<\/script>/.exec(buildLecturePage(lesson()));
  // Without a lesson the engine stops before touching anything. A module reference would throw here.
  const document = { documentElement: {}, querySelector: () => null };
  assert.equal(vm.runInNewContext(script, { document }), null);
  assert.doesNotMatch(script, /\bimport\b|\beval\b|new Function|localStorage|fetch\(/);
});
