import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deflateRawSync} from 'node:zlib';
import {STATE_LIMIT, appStateHash, openAppState, readAppState, resetAppState} from '../assets/js/app-state.js';
import {LECTURE_APP_VALUES_LIMIT, lectureAppProblem, EEVL_SITE} from '../assets/js/lecture/app.js';
import * as entropy from '../simulators/digital-communications/entropy-coding/model.js';
import * as streaming from '../simulators/digital-communications/adaptive-streaming/model.js';
import * as modulation from '../simulators/digital-communications/digital-modulation/model.js';
import * as dct from '../simulators/signal-processing/image-compression-dct/model.js';

const app = (id, model, extra = {}) => ({id, version: 1, check: model.checkState, extra, presets: model.presets});
const apps = [
  app('entropy-coding', entropy),
  app('adaptive-streaming', streaming, {show: ['throughput', 'bola']}),
  app('digital-modulation', modulation, {show: ['boundaries', 'compare'], sample: 7}),
  app('image-compression-dct', dct, {block: {bx: 31, by: 0}}),
];
const [text, stream, digital, image] = apps;
const hashOf = (target, state) => appStateHash({...target, read: () => state});
/** Both forms of the fragment have to open the state. */
async function comesBack(target, state, expected = state) {
  const {now, short} = hashOf(target, state);
  for (const hash of [now, await short]) assert.deepEqual(await readAppState(target, hash), expected);
  return {now, short: await short};
}
/** The first problem of a lesson with these values, in data-app-values. */
const inLesson = (target, state) => lectureAppProblem({attrs: {'data-app': target.id, 'data-app-view': 'compact', 'data-app-values': JSON.stringify(hashOf(target, state).values)},
  children: [{tag: 'a', attrs: {href: `${EEVL_SITE}simulators/a/`}, children: ['t']}]});
/** An address written by hand, with any content. */
const forged = content => `#lecture-state=1.${deflateRawSync(typeof content === 'string' ? content : JSON.stringify(content)).toString('base64url')}`;
const refused = (target, hash, code = 'STATE_INVALID') => assert.rejects(readAppState(target, hash), {code}, hash.slice(0, 90));

test('Estado no endereço: cada experimento dos aplicativos volta igual', async () => {
  for (const target of apps) for (const [preset, input] of Object.entries(target.presets)) {
    const state = {...input, ...target.extra, preset};
    const {now, short} = await comesBack(target, state);
    assert.match(now, /^#lecture-state=0\.[A-Za-z0-9_-]+$/);
    assert.match(short, /^#lecture-state=1\.[A-Za-z0-9_-]+$/);
    assert.ok(short.length < now.length && short.length < 300, `${target.id} ${preset}: ${short.length}`);
    assert.deepEqual(hashOf(target, state).values, {version: 1, state});
    assert.equal(inLesson(target, state), null);
  }
});

test('Estado no endereço: os valores vão como foram digitados, sem o que não é do estado', async () => {
  const typed = {mode: 'memoryless', symbols: ['A', 'é', '😀'], probabilities: [5, 3, 0.1], length: 1000, seed: 9, preset: 'dyadic'};
  await comesBack(text, typed);
  await comesBack(text, {...typed, preset: 'constructor', other: 1}, {...typed, preset: ''});
  assert.deepEqual(entropy.checkState({mode: 'text', text: 'a\n"<b>', seed: 1}), {mode: 'text', text: 'a\n"<b>', preset: ''});
  const custom = {image: 'custom', table: 'jpeg', quality: 40, preset: ''};
  await comesBack(image, {...custom, block: {bx: 60, by: 60}}, custom);
  assert.throws(() => hashOf(image, {...custom, quality: 0}), {code: 'QUALITY'});
});

test('Estado no endereço: o maior estado aceito por cada aplicativo cabe', async () => {
  const random = (n, first, size) => Array.from({length: n}, (_, i) => String.fromCodePoint(first + (Math.imul(i + 1, 2654435761) >>> 0) % size)).join('');
  // A control character takes six bytes in JSON: no message is longer.
  for (const long of [random(2000, 0x4e00, 20000), random(2000, 0x1f300, 700), 'ação '.repeat(400), '\u0001'.repeat(2000)]) {
    const state = {mode: 'text', text: long, preset: 'text'};
    const {now} = await comesBack(text, state);
    assert.ok(now.length <= STATE_LIMIT + 15, String(now.length));
    assert.equal(inLesson(text, state), null, 'na aula também');
  }
  // What the lesson accepts always fits in the address that opens the application.
  const space = JSON.stringify({app: 'x'.repeat(80), version: 1, state: {}}).length + LECTURE_APP_VALUES_LIMIT;
  assert.ok(Math.ceil(space * 4 / 3) + 2 <= STATE_LIMIT, String(space));
  // A state that does not fit gives no fragment, and never one that is cut.
  const any = {id: 'any', version: 1, check: state => state};
  const tooLong = hashOf(any, {text: random(20000, 0x4e00, 20000)});
  assert.deepEqual([tooLong.now, await tooLong.short], ['', '']);
  // One that only fits compressed has no address until then.
  const packed = hashOf(any, {text: 'a'.repeat(STATE_LIMIT)});
  assert.equal(packed.now, '');
  assert.equal((await readAppState(any, await packed.short)).text.length, STATE_LIMIT);
});

test('Estado no endereço: a forma imediata não espera a compactação nem depende dela', async context => {
  const Real = globalThis.CompressionStream;
  context.after(() => { globalThis.CompressionStream = Real; });
  globalThis.CompressionStream = undefined;
  const state = {mode: 'text', text: 'abc', preset: ''};
  const {now, short} = await comesBack(text, state);
  assert.equal(short, now);
});

test('Estado no endereço: sem estado, nada muda; de outra versão ou malformado, é recusado', async () => {
  for (const hash of ['', '#', '#main', '#c=abc', '#lecture-stat=1.x']) assert.equal(await readAppState(text, hash), null);
  const good = {app: 'entropy-coding', version: 1, state: {mode: 'text', text: 'abc'}};
  assert.equal((await readAppState(text, forged(good))).text, 'abc');
  await refused(text, forged({...good, version: 2}), 'STATE_VERSION');
  await refused(text, forged(good).replace('=1.', '=2.'), 'STATE_VERSION');
  const plain = `#lecture-state=0.${Buffer.from(JSON.stringify(good)).toString('base64url')}`;
  assert.equal((await readAppState(text, plain)).text, 'abc');
  // Only the two known forms, whole, with the characters of base64url.
  for (const hash of [plain, forged(good)]) {
    for (const start of ['=xx', '=', '=.', '=1', '=1,', '=-1.', '= 1.', '=1.1.']) await refused(text, hash.replace(/=\d\./, start));
    for (const end of ['=', ' ', '\n', '+', '/', '%20', '&x=1', '#', 'é', '.']) await refused(text, hash + end);
  }
  await refused(text, plain.replace('=0.', '=1.'));
  await refused(text, forged(good).replace('=1.', '=0.'));
  for (const content of [{...good, app: 'adaptive-streaming'}, {...good, version: '1'}, {...good, version: undefined}, {...good, state: null}, {...good, state: 'x'}, {app: good.app, version: 1}, [], null, 7, '{', '']) {
    await refused(text, forged(content));
  }
  for (const hash of ['#lecture-state=', '#lecture-state=1.', '#lecture-state=1.%%%', '#lecture-state=1.AAAA', '#lecture-state=abc', forged(good).slice(0, -6), `#lecture-state=1.${'A'.repeat(STATE_LIMIT)}`]) await refused(text, hash);
  // A few characters that unpack to many megabytes.
  const bomb = forged(`{"app":"entropy-coding","version":1,"state":{"mode":"text","text":"${'a'.repeat(4e6)}"}}`);
  assert.ok(bomb.length < STATE_LIMIT);
  await refused(text, bomb);
});

test('Estado no endereço: valores fora do que o aplicativo aceita são recusados', async () => {
  const send = (target, state) => refused(target, forged({app: target.id, version: 1, state}));
  const memoryless = {...entropy.presets.dyadic};
  for (const state of [{mode: 'text', text: ''}, {mode: 'text', text: 'a'.repeat(2001)}, {mode: 'text', text: 3}, {mode: 'x"]'}, {...memoryless, symbols: ['A', 'A', 'B', 'C']},
    {...memoryless, probabilities: [1, 1, 1, null]}, {...memoryless, length: 9}, {...memoryless, seed: 1.5}, {...memoryless, symbols: 'ABCD'}]) await send(text, state);
  const drop = {...streaming.presets.drop, show: []};
  for (const change of [{trace: 'drop"]'}, {ladder: 'toString'}, {meanMbps: '3'}, {bufferMax: 7}, {segmentDuration: 3}, {show: undefined}, {show: 'bba'}]) await send(stream, {...drop, ...change});
  assert.deepEqual(streaming.checkState({...drop, show: ['x', 'bola', 'bba']}).show, ['bba', 'bola']);
  const qpsk = {...modulation.presets.qpsk, show: [], sample: 0};
  for (const change of [{modulation: '32-QAM'}, {modulation: undefined}, {ebN0Db: '8'}, {ebN0Db: 24.5}, {symbolCount: 150.5}, {phaseOffsetDeg: -46}, {seed: 0}, {show: undefined}, {show: 'ser'}, {sample: 12}, {sample: -1}, {sample: 1.5}, {sample: undefined}]) await send(digital, {...qpsk, ...change});
  assert.deepEqual(modulation.checkState({...qpsk, show: ['x', 'ser', 'labels'], other: 1}), {...qpsk, show: ['labels', 'ser'], preset: ''});
  const typical = {...dct.presets.typical, block: {bx: 1, by: 2}};
  for (const change of [{image: 'x'}, {image: undefined}, {quality: 0}, {quality: 50.5}, {quality: '50'}, {table: 'x'}, {block: undefined}, {block: {bx: 32, by: 0}}, {block: {bx: -1, by: 0}}]) await send(image, {...typical, ...change});
});

test('Estado no endereço: um erro do aplicativo ao abrir vira aviso, e o aviso sai com os valores', async t => {
  const names = ['document', 'location', 'addEventListener'];
  const saved = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  let note = null, changed;
  const put = (name, value) => Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  put('document', {
    getElementById: () => note,
    createElement: () => ({dataset: {}, setAttribute() {}, remove() { note = null; }}),
    querySelector: () => ({after(element) { note = element; }}),
  });
  put('addEventListener', (_type, listener) => { changed = listener; });
  t.after(() => names.forEach((name, i) => { if (saved[i]) Object.defineProperty(globalThis, name, saved[i]); else delete globalThis[name]; }));
  const logged = t.mock.method(console, 'error', () => {});
  const state = {...entropy.presets.dyadic, preset: 'dyadic'};
  let fails = true;
  put('location', {hash: hashOf(text, state).now});
  assert.equal(await openAppState({...text, write() { if (fails) throw new Error('falha do aplicativo'); }}, key => key), false);
  assert.equal(note.textContent, 'stateInvalid');
  assert.equal(logged.mock.callCount(), 1);
  fails = false;
  assert.equal(await changed(), true);
  assert.equal(note.textContent, 'stateOpened');
  location.hash = '#main';
  assert.equal(await changed(), false);
  assert.equal(note, null);
  // Two addresses in a row: the first one is packed and arrives later, and both answers are the one of the second.
  const {short} = hashOf(text, state);
  location.hash = await short;
  const written = [];
  const first = openAppState({...text, write: value => { written.push(value.length); }}, key => key);
  location.hash = hashOf(text, {...state, length: 77}).now;
  assert.deepEqual([await changed(), await first, written], [true, true, [77]]);
  // Only in a slide the button of the application goes back to the values that it opened with.
  assert.equal(resetAppState({write() { throw new Error('fora do slide'); }}), false);
});
