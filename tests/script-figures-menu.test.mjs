// Menu da figura sem DOM: contrato do item de alternância (context-menu.js), itens e traduções do menu da figura (figures.js)
// e regras de CSS do painel Figuras (sem barra no cabeçalho no computador; barra com alvos de 44 px no celular).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isRowEnabled, nextRowIndex } from '../assets/js/ui/figures/context-menu.js';

const dir = new URL('../assets/js/ui/figures/', import.meta.url);
const read = (n) => readFile(new URL(n, dir), 'utf8');

test('item de alternância (checked) é uma linha navegável comum; desativado é pulado', () => {
  const rows = [{ id: 'grid', checked: true }, { id: 'tip', checked: false, disabled: true }, { separator: true }, { id: 'x' }];
  assert.equal(isRowEnabled(rows[0]), true);
  assert.equal(isRowEnabled(rows[1]), false);
  assert.equal(nextRowIndex(rows, 0, 'ArrowDown'), 3);
  assert.equal(nextRowIndex(rows, 3, 'ArrowDown'), 0);
});

test('context-menu.js: checked vira menuitemcheckbox com aria-checked e ✓; ativação reconhece os dois papéis', async () => {
  const src = await read('context-menu.js');
  assert.match(src, /menuitemcheckbox/);
  assert.match(src, /aria-checked/);
  assert.match(src, /\\u2713/);
  assert.match(src, /\[role\^=menuitem\]/);
  assert.match(src, /startsWith\('menuitem'\)/);
  assert.match(src, /touch = true/);
});

test('figures.js: menu da figura com a ordem pedida e ligado ao gráfico sem toque longo', async () => {
  const src = await read('figures.js');
  const body = src.slice(src.indexOf('function tabMenuItems'), src.indexOf('function closeByUser'));
  const ids = [...src.slice(src.indexOf('function tabMenuItems'), src.indexOf('bindContextMenu(tabs')).matchAll(/id: '([\w-]+)'|\{ separator: true \}/g)].map((m) => m[1] || '|');
  assert.deepEqual(ids, ['grid', 'legend', 'tipmode', 'clear-tips', 'cursors', 'clear-cursors', '|', 'expand', 'window', 'edit', '|', 'png', 'svg', '|', 'close', 'close-others', 'close-all']);
  assert.match(body, /id: 'grid'[^\n]*checked:/);
  assert.match(body, /id: 'legend'[^\n]*checked:[^\n]*disabled: !\(f && f\.legendAvailable\(\)\)/);
  assert.match(body, /id: 'tipmode'[^\n]*checked: tipMode/);
  assert.match(body, /id: 'edit'[^\n]*disabled: true/);
  assert.match(body, /bindContextMenu\(body, '\.s-fig-plot', plotMenu/);
  assert.match(body, /touch: false/);
  assert.doesNotMatch(src, /\b10000\b/);
});

test('figures.css: barra do cabeçalho some no computador (> 820 px) e fica com 44 px no celular', async () => {
  const css = await read('figures.css');
  assert.match(css, /@media \(min-width:821px\)\{[^@]*\.s-fig-tools\{display:none\}/);
  assert.match(css, /has-figs \.s-panel-head\{position:absolute/);
  assert.match(css, /@media \(max-width:820px\)\{\.s-fig-btn\{min-width:44px;min-height:44px\}\}\s*$/);
});

test('figures-locales.json: rótulos do menu existem nos três idiomas', async () => {
  const L = JSON.parse(await read('figures-locales.json'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const k of ['grid', 'tipMode', 'clearTips', 'expand', 'newWindow', 'figMenuEdit', 'figSoon', 'exportPng', 'figMenuSvg', 'figMenuClose', 'figMenuCloseOthers', 'figMenuCloseAll', 'figMenuLabel', 'legend', 'legendNone', 'legendOnMsg', 'legendOffMsg', 'pinInsert', 'pinMenuTitle', 'pinDelete', 'pinDeleteAll']) assert.ok(L[lang][k], `${lang}.${k}`);
});
