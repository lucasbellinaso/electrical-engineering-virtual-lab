import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SPLITS, boundsPx, clampPx, pxToPct, pctToPx, keyTarget, parseLayout, serializeLayout, parseFont, FONT_SIZES, STEP_PX, BIG_STEP_PX } from '../experiments/script-studio/layout-core.js';

const dir = new URL('../experiments/script-studio/', import.meta.url);
const read = (name) => readFile(new URL(name, dir), 'utf8');

test('layout: limites em px nunca ficam abaixo do mínimo e o máximo respeita os outros painéis', () => {
  assert.deepEqual(boundsPx(160, 1000, 600), { min: 160, max: 400 });
  assert.deepEqual(boundsPx(160, 500, 600), { min: 160, max: 160 }); // janela pequena: o painel ainda não some
  assert.equal(clampPx(50, { min: 160, max: 400 }), 160);
  assert.equal(clampPx(900, { min: 160, max: 400 }), 400);
  assert.equal(clampPx(NaN, { min: 160, max: 400 }), 160);
  assert.equal(pxToPct(250, 1000), 25);
  assert.equal(pctToPx(25, 800), 200);
  assert.equal(pxToPct(10, 0), 0);
});

test('layout: teclado nas divisórias (setas, Shift, Home, End; sentido conforme o painel)', () => {
  const b = { min: 100, max: 500 };
  const folder = SPLITS.folder; // x, +1
  assert.equal(keyTarget('ArrowRight', 200, b, folder), 200 + STEP_PX);
  assert.equal(keyTarget('ArrowLeft', 200, b, folder), 200 - STEP_PX);
  assert.equal(keyTarget('ArrowRight', 200, b, folder, true), 200 + BIG_STEP_PX);
  assert.equal(keyTarget('Home', 200, b, folder), 100);
  assert.equal(keyTarget('End', 200, b, folder), 500);
  assert.equal(keyTarget('ArrowUp', 200, b, folder), null); // eixo errado
  const right = SPLITS.right; // x, -1: arrastar para a direita encolhe a coluna
  assert.equal(keyTarget('ArrowRight', 300, b, right), 300 - STEP_PX);
  const cons = SPLITS.console; // y, -1: arrastar para baixo encolhe a Command Window
  assert.equal(keyTarget('ArrowDown', 300, b, cons), 300 - STEP_PX);
  assert.equal(keyTarget('ArrowUp', 300, b, cons), 300 + STEP_PX);
  assert.equal(keyTarget('ArrowUp', 495, b, cons), 500); // limitado ao máximo
  assert.equal(keyTarget('a', 300, b, cons), null);
});

test('layout: parse e serialização do que fica no localStorage (valores inválidos voltam ao padrão)', () => {
  const def = parseLayout(null);
  for (const k of Object.keys(SPLITS)) assert.equal(def.sizes[k], SPLITS[k].def);
  assert.equal(def.collapsed, false);
  const st = { sizes: { folder: 22, right: 28.5, console: 40, ws: 60 }, collapsed: true };
  assert.deepEqual(parseLayout(serializeLayout(st)), st);
  const bad = parseLayout('{"sizes":{"folder":"x","right":-5,"console":500,"ws":null},"collapsed":"sim"}');
  assert.deepEqual(bad, { sizes: Object.fromEntries(Object.entries(SPLITS).map(([k, v]) => [k, v.def])), collapsed: false });
  assert.deepEqual(parseLayout('não é json').sizes.folder, SPLITS.folder.def);
});

test('fonte: quatro tamanhos, média (13 px) é o padrão e valores desconhecidos caem nela', () => {
  assert.deepEqual(Object.keys(FONT_SIZES), ['small', 'medium', 'large', 'xlarge']);
  assert.equal(FONT_SIZES.medium, 13);
  assert.ok(FONT_SIZES.small < FONT_SIZES.medium && FONT_SIZES.medium < FONT_SIZES.large && FONT_SIZES.large < FONT_SIZES.xlarge);
  assert.equal(parseFont('large'), 'large');
  assert.equal(parseFont('enorme'), 'medium');
  assert.equal(parseFont(null), 'medium');
  assert.equal(parseFont('__proto__'), 'medium');
});

test('index.html: divisórias acessíveis (role=separator, tabindex, aria-orientation), pasta e sem botões de breakpoint', async () => {
  const html = await read('index.html');
  for (const n of ['folder', 'right', 'console', 'ws']) {
    const m = html.match(new RegExp(`<div[^>]*id="split-${n}"[^>]*>`));
    assert.ok(m, `split-${n}`);
    assert.match(m[0], /role="separator"/);
    assert.match(m[0], /tabindex="0"/);
    assert.match(m[0], /aria-orientation="(vertical|horizontal)"/);
    assert.match(m[0], /data-m-aria="split\w+"/);
  }
  for (const id of ['panel-folder', 'folder-disk', 'folder-pick', 'folder-pick-big', 'folder-other', 'font-size', 'help-cursor', 'bp-clear-all']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.equal((html.match(/id="help-(top|menu|btn|cursor)"/g) || []).length, 1, 'um único botão de ajuda (#help-cursor); sem #help-top, #help-menu e #help-btn');
  assert.ok(!/id="bp-toggle"/.test(html) && !/id="bp-clear"/.test(html), 'botões Breakpoint/Limpar breakpoints removidos');
  assert.equal((html.match(/<option value="(small|medium|large|xlarge)"/g) || []).length, 4);
});

test('studio.css: fonte por variável CSS no editor, na Command Window e no Workspace; layout.js sem estilo inline', async () => {
  const css = await read('studio.css');
  for (const sel of ['.s-console{', '.s-gutter{', '.s-ws{', '.s-cmd-input{']) {
    const i = css.indexOf(sel);
    assert.ok(i >= 0 && /--s-fs/.test(css.slice(i, css.indexOf('}', i))), sel);
  }
  assert.match(await read('editor.js'), /fontSize: V\('--s-fs'/);
  const js = await read('layout.js');
  assert.ok(!/\.style\.cssText|setAttribute\('style'|\.style\.(width|height|left|top)\s*=/.test(js));
});
