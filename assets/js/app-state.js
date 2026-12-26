// State of an application in an address: index.html#lecture-state=1.<JSON, deflate, base64url>, or 0.<JSON, base64url>
// It goes after the #, a part of the address that is not sent to the server. An application declares { id, version, check, read, write }:
// `check(state)` returns a clean copy of a state or throws, `read()` gives the state that is on the page, and `write(state)` puts one there.
// What comes in an address is data written by anyone: it is limited, checked, and never run. See docs/LESSON-VIEW.md.

import {lessonView, pageHash} from './lesson-view.js';

const PREFIX = '#lecture-state=';
/** How the JSON goes: as it is, or compressed with deflate-raw. */
const PLAIN = '0';
const PACKED = '1';
/** Characters after the prefix. */
export const STATE_LIMIT = 20000;
/** Bytes of the unpacked JSON: a few characters can grow a thousand times. */
const CONTENT_LIMIT = 200000;

const refuse = code => { throw Object.assign(new RangeError(code), {code}); };

async function through(bytes, stream, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { reader.cancel().catch(() => {}); refuse('STATE_INVALID'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

const toText = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const toBytes = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), character => character.charCodeAt(0));

const fragment = (packing, bytes) => {
  const text = `${packing}.${toText(bytes)}`;
  return text.length > STATE_LIMIT ? '' : PREFIX + text;
};

/**
 * Fragment for the present state: `now` is ready at once, and `short` is a promise of the shortest one, as the compression takes a
 * moment. Both open the same state. '' is a state too long for an address. `values` is what the lesson keeps in data-app-values.
 * Throws when the state is not valid.
 */
export function appStateHash({id, version, check, read}) {
  const values = {version, state: check(read())};
  const content = new TextEncoder().encode(JSON.stringify({app: id, ...values}));
  const now = fragment(PLAIN, content);
  const shorten = async () => {
    const packed = fragment(PACKED, await through(content, new CompressionStream('deflate-raw')));
    return packed && (!now || packed.length < now.length) ? packed : now;
  };
  return {now, short: shorten().catch(() => now), values};
}

/** For the application to say that its state changed, also when that was not at once, as after opening a file. */
export const appStateChanged = () => document.dispatchEvent(new Event('appstatechange'));

/** State of an address: null when it has none. Throws STATE_VERSION, or STATE_INVALID for anything that this application does not accept. */
export async function readAppState({id, version, check}, hash = '') {
  if (!hash.startsWith(PREFIX)) return null;
  const [text, packing, data] = /^(\d+)\.([A-Za-z0-9_-]+)$/.exec(hash.slice(PREFIX.length)) ?? refuse('STATE_INVALID');
  if (text.length > STATE_LIMIT) refuse('STATE_INVALID');
  if (![PLAIN, PACKED].includes(packing)) refuse('STATE_VERSION');
  let content;
  try {
    let bytes = toBytes(data);
    if (packing === PACKED) bytes = await through(bytes, new DecompressionStream('deflate-raw'), CONTENT_LIMIT);
    content = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
  } catch { refuse('STATE_INVALID'); }
  if (content?.app !== id || !Number.isInteger(content.version)) refuse('STATE_INVALID');
  if (content.version !== version) refuse('STATE_VERSION');
  if (!content.state || typeof content.state !== 'object') refuse('STATE_INVALID');
  try { return check(content.state); } catch { return refuse('STATE_INVALID'); }
}

/** In a slide, the state that the teacher left. */
let prepared = null;
/** For the button that restores the application: in a slide, back to the values of the teacher. Returns false when there are none. */
export function resetAppState({write}) {
  if (prepared) write(prepared);
  return Boolean(prepared);
}

const NOTES = {opened: 'stateOpened', STATE_VERSION: 'stateVersion', STATE_INVALID: 'stateInvalid'};

/**
 * Puts the state of the address on the page, now and when the address changes, and says so in a line below the introduction.
 * In a slide the values are part of the lesson, and only an error is said.
 * `translate` is `t` of i18n.js. The address keeps the state: a reload opens the same values. Returns whether it opened one.
 */
export async function openAppState(app, translate) {
  let last = 0, latest;
  const read = async turn => {
    let state, result = 'opened';
    try { state = await readAppState(app, pageHash()); } catch (error) { result = error.code; }
    // The address changed again in the meantime: the newer one decides.
    if (turn !== last) return latest;
    let note = document.getElementById('app-state-note');
    // Without a state, the values on the page stay and are of the reader: the note would speak of another address.
    if (state === null) { note?.remove(); return false; }
    // A state that passes the check and still fails in the application is a mistake of the application. The page says so and goes on.
    if (state) try { app.write(state); } catch (error) { console.error(error); result = 'STATE_INVALID'; }
    if (lessonView && result === 'opened') { prepared = state; return true; }
    if (!note) {
      note = document.createElement('p');
      note.id = 'app-state-note';
      note.className = 'notice';
      note.setAttribute('role', 'status');
      document.querySelector('.sim-wrapper > .intro').after(note);
    }
    // translate() of i18n.js follows data-i18n when the language changes.
    note.dataset.i18n = NOTES[result];
    note.textContent = translate(NOTES[result]);
    return result === 'opened';
  };
  const open = () => { latest = read(++last); return latest; };
  addEventListener('hashchange', open);
  return open();
}
