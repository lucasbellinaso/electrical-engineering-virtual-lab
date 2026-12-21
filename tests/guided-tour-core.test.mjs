import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toRect, unionRect, padRect, placePopover, resolveStepIndex, clampIndex, validateSteps, wordCount,
  parseRecord, serializeRecord, reduceRecord, inviteKind, parseTourLocation,
} from '../assets/js/ui/guided-tour-core.js?v=1.1.138';
import { ENGINE_LABELS } from '../assets/js/ui/guided-tour.js?v=1.1.138';

const VP = { width: 1000, height: 700 };
const SIZE = { width: 300, height: 180 };
const inside = (p, vp = VP, margin = 0) => p.left >= margin && p.top >= margin && p.left + p.width <= vp.width - margin + 1e-9 && p.top + p.height <= vp.height - margin + 1e-9;
const hits = (p, t) => p.left < t.left + t.width && t.left < p.left + p.width && p.top < t.top + t.height && t.top < p.top + p.height;

test('rects: toRect accepts both forms and rejects bad numbers; unionRect ignores invalid entries', () => {
  assert.deepEqual(toRect({ left: 1, top: 2, right: 11, bottom: 7 }), { left: 1, top: 2, width: 10, height: 5, right: 11, bottom: 7 });
  assert.equal(toRect({ left: NaN, top: 0, width: 1, height: 1 }), null);
  assert.equal(toRect({ left: 0, top: 0, width: -1, height: 1 }), null);
  assert.equal(unionRect([]), null);
  assert.equal(unionRect([null, { left: 'x' }]), null);
  const u = unionRect([{ left: 10, top: 10, width: 20, height: 10 }, null, { left: 100, top: 50, width: 5, height: 5 }]);
  assert.deepEqual([u.left, u.top, u.right, u.bottom], [10, 10, 105, 55]);
  const p = padRect({ left: 10, top: 10, width: 20, height: 10 }, 4);
  assert.deepEqual([p.left, p.top, p.width, p.height], [6, 6, 28, 18]);
});

test('placePopover: prefers the requested side and never covers the target when it fits', () => {
  const t = { left: 400, top: 300, width: 100, height: 40 };
  for (const prefer of ['bottom', 'top', 'right', 'left']) {
    const p = placePopover(t, SIZE, VP, { prefer });
    assert.equal(p.side, prefer);
    assert.ok(inside(p), prefer);
    assert.ok(!hits(p, t), prefer);
    assert.ok(p.arrow >= 16);
  }
});

test('placePopover: falls back to the opposite side, then to the side with room', () => {
  const nearBottom = { left: 400, top: 640, width: 100, height: 40 };
  const p = placePopover(nearBottom, SIZE, VP, { prefer: 'bottom' });
  assert.equal(p.side, 'top');
  assert.ok(inside(p) && !hits(p, nearBottom));
  const nearTop = { left: 400, top: 10, width: 100, height: 40 };
  assert.equal(placePopover(nearTop, SIZE, VP, { prefer: 'top' }).side, 'bottom');
  // tall target spanning the window height: only the sides have room
  const tall = { left: 20, top: 10, width: 100, height: 680 };
  const r = placePopover(tall, SIZE, VP, { prefer: 'bottom' });
  assert.equal(r.side, 'right');
  assert.ok(inside(r) && !hits(r, tall));
});

test('placePopover: clamps horizontally inside the window and keeps the arrow on the target', () => {
  const t = { left: 5, top: 300, width: 30, height: 30 };
  const p = placePopover(t, SIZE, VP, { prefer: 'bottom', margin: 8 });
  assert.equal(p.left, 8);
  assert.ok(p.arrow >= 16 && p.arrow <= p.width - 16);
  const far = placePopover({ left: 990, top: 300, width: 10, height: 30 }, SIZE, VP, { prefer: 'bottom', margin: 8 });
  assert.equal(far.left + far.width, VP.width - 8);
});

test('placePopover: target larger than the window gives a centred popover without arrow', () => {
  const huge = { left: 0, top: 0, width: 1000, height: 700 };
  const p = placePopover(huge, SIZE, VP);
  assert.equal(p.side, 'center');
  assert.equal(p.arrow, null);
  assert.ok(inside(p));
  assert.equal(p.left, (VP.width - SIZE.width) / 2);
});

test('placePopover: no target centres; a popover larger than the window is shrunk to fit', () => {
  const c = placePopover(null, SIZE, VP);
  assert.deepEqual([c.side, c.arrow], ['center', null]);
  const big = placePopover(null, { width: 5000, height: 5000 }, VP, { margin: 8 });
  assert.ok(inside(big, VP, 8));
  assert.equal(big.width, VP.width - 16);
});

test('placePopover: phone sheet is full width, sits above the bottom inset and honours the safe area', () => {
  const t = { left: 100, top: 100, width: 50, height: 50 };
  const p = placePopover(t, { width: 360, height: 200 }, { width: 390, height: 844 }, { sheet: true, insets: { bottom: 56 }, margin: 0 });
  assert.equal(p.side, 'sheet');
  assert.equal(p.left, 0);
  assert.equal(p.width, 390);
  assert.equal(p.top + p.height, 844 - 56);
  const tall = placePopover(t, { width: 360, height: 5000 }, { width: 390, height: 844 }, { sheet: true, insets: { bottom: 56 }, margin: 0 });
  assert.equal(tall.top + tall.height, 844 - 56);
  assert.ok(!hits(tall, t), 'a sheet taller than the screen shrinks below the target instead of covering it');
});

test('placePopover: landscape phone, no position clears the target: the sheet shrinks to the larger free band and never covers it', () => {
  const vp = { width: 844, height: 390 }, size = { width: 360, height: 262 }, o = { sheet: true, insets: { bottom: 50 }, margin: 8 };
  const topRow = { left: 0, top: 41, width: 844, height: 53 };
  const p = placePopover(topRow, size, vp, o);
  assert.ok(!hits(p, topRow), JSON.stringify(p));
  assert.ok(p.height < size.height && p.height >= 96);
  assert.equal(p.side, 'sheet');
  assert.ok(p.top + p.height <= 390 - 50 - 8 + 0.5);
  const mid = { left: 0, top: 150, width: 844, height: 60 };
  const q = placePopover(mid, size, vp, o);
  assert.ok(!hits(q, mid), JSON.stringify(q));
});

test('placePopover: phone sheet moves to the top when it would cover a target in the lower part of the screen', () => {
  const vp = { width: 390, height: 844 }, size = { width: 360, height: 280 }, o = { sheet: true, insets: { bottom: 56 }, margin: 0 };
  const low = { left: 100, top: 700, width: 80, height: 40 };
  const p = placePopover(low, size, vp, o);
  assert.equal(p.side, 'sheet-top');
  assert.equal(p.top, 0);
  assert.ok(!hits(p, low));
  const high = { left: 100, top: 60, width: 80, height: 40 };
  assert.equal(placePopover(high, size, vp, o).side, 'sheet', 'target at the top: sheet stays at the bottom');
  const huge = { left: 0, top: 0, width: 390, height: 800 };
  assert.equal(placePopover(huge, size, vp, o).side, 'sheet', 'covered either way: stays at the bottom');
  assert.equal(placePopover(null, size, vp, o).side, 'sheet', 'no target: bottom');
});

test('resolveStepIndex and clampIndex', () => {
  const steps = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(resolveStepIndex(steps, 'c'), 2);
  assert.equal(resolveStepIndex(steps, 'zzz'), 0, 'unknown id: back to the start');
  assert.equal(resolveStepIndex(steps, undefined), 0);
  assert.equal(clampIndex(-3, 3), 0);
  assert.equal(clampIndex(9, 3), 2);
  assert.equal(clampIndex(1.7, 3), 1);
  assert.equal(clampIndex(NaN, 3), 0);
  assert.equal(clampIndex(0, 0), null);
});

test('validateSteps: accepts a good list and names each problem', () => {
  const ok = [{ id: 'welcome' }, { id: 'palette', view: 'parts', target: '#x', advanceOn: 'component:added', phone: { view: 'diagram', target: ['#a', '#b'] } }, { id: 'fn', target: () => null, before() {}, doIt() {}, extra() {} }];
  assert.deepEqual(validateSteps(ok), []);
  const bad = validateSteps([
    { id: 'a' }, { id: 'a' }, { id: 'Bad Id' }, { id: 'v', view: 'nowhere' }, { id: 'e', advanceOn: 'nothing' },
    { id: 't', target: '' }, { id: 't2', target: [] }, { id: 'b', before: 1 }, { id: 'd', doIt: 'x' }, { id: 'x', extra: 1 }, { id: 'p', phone: { view: 'x' } },
  ]);
  for (const m of ['id repetido', 'id inválido', 'view desconhecida «nowhere»', 'advanceOn desconhecido', 'target inválido', 'before deve ser função', 'doIt deve ser função', 'extra deve ser função', 'phone.view']) {
    assert.ok(bad.some((e) => e.includes(m)), m);
  }
  assert.deepEqual(validateSteps([]), ['a lista de passos está vazia']);
  assert.ok(validateSteps([{ id: 'x', view: 'custom' }], { views: ['custom'] }).length === 0, 'the app may declare its own views');
});

test('validateSteps: texts are required and limited to 45 words', () => {
  const steps = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const long = Array.from({ length: 46 }, () => 'palavra').join(' ');
  const errs = validateSteps(steps, { texts: { a: { title: 'A', text: 'ok' }, b: { title: 'B', text: long } } });
  assert.equal(errs.length, 2);
  assert.ok(errs.some((e) => e.includes('46 palavras')));
  assert.ok(errs.some((e) => e.startsWith('passo 2 (c)') && e.includes('faltam')));
  assert.equal(wordCount('  um  dois\ttrês\n'), 3);
});

test('record: parse/serialize round trip and rejection of anything outside the schema', () => {
  const rec = { version: 2, status: 'paused', step: 'init', path: 'view', at: '2026-12-21T12:00:00Z' };
  assert.deepEqual(parseRecord(serializeRecord(rec)), rec);
  for (const bad of [null, '', 'x', '{', '[]', '{"version":"1","status":"done"}', '{"version":1,"status":"weird"}']) assert.equal(parseRecord(bad), null, String(bad));
  assert.equal(parseRecord('{"version":1,"status":"done","path":"zzz","step":5}').path, 'build');
  assert.equal(parseRecord('{"version":1,"status":"done","step":5}').step, '');
});

test('record: new → seen → paused → done/skipped, with the version rule', () => {
  const o = { version: 1, now: 'T' };
  let r = reduceRecord(null, 'invited', o);
  assert.equal(r.status, 'seen');
  r = reduceRecord(r, 'progress', { ...o, stepId: 'palette' });
  assert.deepEqual([r.status, r.step], ['paused', 'palette']);
  r = reduceRecord(r, 'pause', { ...o, stepId: 'init', path: 'view' });
  assert.deepEqual([r.status, r.step, r.path], ['paused', 'init', 'view']);
  assert.equal(reduceRecord(r, 'finish', o).status, 'done');
  assert.equal(reduceRecord(r, 'finish', o).step, '');
  assert.equal(reduceRecord(r, 'skip', o).status, 'skipped');
  assert.equal(reduceRecord(r, 'reset', o).status, 'new');
  // 'invited' never downgrades a started tutorial
  assert.equal(reduceRecord(r, 'invited', o).status, 'paused');
  // an older record is ignored when the version moves on
  const old = { version: 1, status: 'done', step: '', path: 'build', at: '' };
  assert.equal(reduceRecord(old, 'invited', { version: 2, now: 'T' }).status, 'seen');
});

test('inviteKind: banner on first visit, resume when paused, news after a new version, never when blocked', () => {
  assert.equal(inviteKind(null, 1), 'banner');
  assert.equal(inviteKind(null, 1, { blocked: true }), null, 'URL with a model, presenter mode or non-empty project');
  assert.equal(inviteKind({ version: 1, status: 'new' }, 1), 'banner');
  assert.equal(inviteKind({ version: 1, status: 'seen' }, 1), null, 'dismissed: no banner again');
  assert.equal(inviteKind({ version: 1, status: 'paused' }, 1), 'resume');
  assert.equal(inviteKind({ version: 1, status: 'skipped' }, 1), null);
  assert.equal(inviteKind({ version: 1, status: 'done' }, 1), null);
  assert.equal(inviteKind({ version: 1, status: 'done' }, 2), 'news');
  assert.equal(inviteKind({ version: 1, status: 'paused' }, 2), 'news', 'steps of an old version are not resumed');
  assert.equal(inviteKind({ version: 1, status: 'skipped' }, 2), null, 'skipped stays skipped');
});

test('parseTourLocation: ?tour=1, #tour and #tour=<step>', () => {
  assert.deepEqual(parseTourLocation('?tour=1', ''), { open: true, step: null });
  assert.deepEqual(parseTourLocation('', '#tour'), { open: true, step: null });
  assert.deepEqual(parseTourLocation('', '#tour=init'), { open: true, step: 'init' });
  assert.deepEqual(parseTourLocation('?a=1', '#other'), { open: false, step: null });
  assert.equal(parseTourLocation('', '#tour=<script>').open, false, 'only ids are accepted');
  assert.equal(parseTourLocation('?tour=0', '').open, false);
});

test('engine labels: every key the engine uses has an English default', () => {
  for (const k of ['label', 'prev', 'next', 'finish', 'pause', 'close', 'skip', 'skipAsk', 'skipOk', 'cancel', 'step', 'announce', 'doit', 'done', 'already', 'hidden']) {
    assert.ok(ENGINE_LABELS[`gt.${k}`], k);
  }
});
