// Compact view of an application inside a slide of EEVL Lecture: ?lesson=1&lang=pt-BR&theme=light
// The teacher can also choose the part that opens first (part=…) and the controls that the student changes (controls=a,b),
// with limits for the numeric ones (limits=a=10:40:5).
// The page shows no header and one part at a time. An application takes part by declaring "lessonView": true in
// data/simulators.json, marking its sections with data-part and calling setupLessonParts. See docs/LESSON-VIEW.md.

import {fitLimit, limitWithin, parseLimits} from './lesson-limits.js';

/** Request of the address: null for the ordinary page. */
export function readLessonView(search = '') {
  const query = new URLSearchParams(search);
  if (query.get('lesson') !== '1') return null;
  const theme = query.get('theme');
  return {
    lang: query.get('lang') ?? '', theme: ['light', 'dark'].includes(theme) ? theme : '', part: query.get('part') ?? '',
    // null when the student changes all of them. An empty list is none.
    controls: query.get('controls')?.split(',').filter(Boolean) ?? null,
    limits: parseLimits((query.get('limits') ?? '').replaceAll(',', ' ')) ?? {},
    // Inside the editor, while the teacher prepares it: the application tells its values, and every control is free.
    setup: query.get('setup') === '1',
  };
}
/**
 * Inside the file of a lesson the application has no address of its own, and its style is already in the page. The page brings the
 * address on the site that it stands for: see assets/js/lecture/embedded-app.js.
 */
const embedded = globalThis.document?.documentElement?.dataset?.lessonPage;
const address = embedded ? new URL(embedded) : globalThis.location;
/** The ordinary page of the application. */
const page = embedded ? address.origin + address.pathname : address?.pathname;
// A page without parts has no compact view: it stays as it is, whatever the address says.
export const lessonView = globalThis.document?.querySelector('[data-part]') ? readLessonView(address?.search) : null;
/** What comes after the # in the address of the application. */
export const pageHash = () => (embedded ? address : globalThis.location).hash;

/**
 * The link always has the present state, for a click, for the keyboard, for another tab or to be copied: it changes in the same
 * event as the state, and gets its shorter form a moment later.
 */
function keepState(link, stateHash, tell) {
  let last = 0;
  const update = async () => {
    let hash;
    // A value that is not accepted does not change the results on the page, nor the link.
    try { hash = stateHash(); } catch { tell?.(null); return; }
    const turn = ++last;
    tell?.(hash.values);
    // Without an address for this state yet, the link waits: the one of another state would be wrong.
    if (hash.now) link.href = page + hash.now;
    else link.removeAttribute('href');
    const short = await hash.short;
    if (turn === last) link.href = page + short;
  };
  // The controls of the application answer first: these events reach the document after them. What changes later comes in appstatechange.
  for (const type of ['input', 'change', 'click', 'appstatechange']) document.addEventListener(type, update);
  update();
}

/** The controls that the page declares with data-control, each with the name that it shows, without the symbol in $…$. */
function readControls(text) {
  const controls = new Map();
  for (const element of document.querySelectorAll('[data-control]')) {
    const {control: name, mAria} = element.dataset;
    if (!controls.has(name)) controls.set(name, {name, label: text(mAria ?? element.querySelector('[data-m]').dataset.m).replace(/\s*\$[^$]*\$/g, ''), elements: []});
    controls.get(name).elements.push(element);
  }
  return [...controls.values()];
}

/** Leaves the student only the controls that the teacher chose. The others keep their value, out of the way: a button shows them. */
function fixControls(controls, free, title) {
  const panel = document.querySelector('.controls');
  const fixed = controls.filter(({name}) => !free.includes(name)).flatMap(({elements}) => elements);
  if (!fixed.length) return;
  for (const element of fixed) {
    element.dataset.fixed = '';
    // A fieldset also covers what the application writes in it later.
    for (const field of element.matches('fieldset, button') ? [element] : element.querySelectorAll('button, input, select, textarea')) field.disabled = true;
  }
  const inPanel = controls.filter(({elements}) => panel.contains(elements[0]));
  if (inPanel.every(({name}) => !free.includes(name))) panel.dataset.allFixed = '';
  // With nothing to change, there is nothing to restore.
  if (controls.every(({name}) => !free.includes(name))) panel.querySelector('.actions').hidden = true;
  if (!fixed.some(element => panel.contains(element))) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lesson-fixed';
  button.textContent = title;
  const show = on => { panel.toggleAttribute('data-show-fixed', on); button.setAttribute('aria-expanded', String(on)); };
  button.addEventListener('click', () => show(!panel.hasAttribute('data-show-fixed')));
  show(false);
  panel.querySelector('form').before(button);
}

/** A field without its own minimum, maximum and step has nothing that the limits could be compared with. */
const hasRange = field => ['min', 'max', 'step'].every(name => field.getAttribute(name) && Number.isFinite(Number(field[name]))) && Number(field.step) > 0;
/** The number that a control asks for, when it is only one and has a range. */
const numberOf = ({elements}) => {
  const fields = elements.flatMap(element => [...element.querySelectorAll('input[type="number"]')]);
  return fields.length === 1 && hasRange(fields[0]) ? fields[0] : null;
};
const rangeOf = field => ({min: Number(field.min), max: Number(field.max), step: Number(field.step)});

/** Keeps the numbers inside the limits of the teacher, whatever changes them, and shows the limits below the name of the control. */
function limitControls(controls, limits) {
  const limited = new Map();
  for (const control of controls) {
    const field = numberOf(control);
    if (!field || !Object.hasOwn(limits, control.name)) continue;
    // A lesson written by hand can ask for more than the application accepts.
    const range = limitWithin(rangeOf(field), limits[control.name]);
    if (!range) continue;
    limited.set(field, range);
    const box = field.closest('[data-control]');
    for (const input of box.querySelectorAll('input[type="number"], input[type="range"]')) {
      input.min = range.min;
      input.max = range.max;
      input.step = range.step;
    }
    const note = document.createElement('small');
    note.className = 'lesson-range';
    note.id = `${field.id || control.name}-range`;
    note.textContent = [range.min, range.max].map(value => value.toLocaleString(document.documentElement.lang)).join(' – ');
    (box.querySelector('label') ?? field).after(note);
    field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), note.id].filter(Boolean).join(' '));
  }
  const fit = field => {
    const value = field.value === '' ? limited.get(field).min : Number(field.value), next = fitLimit(value, limited.get(field));
    if (field.value !== '' && next === value) return;
    field.value = next;
    field.dispatchEvent(new Event('input', {bubbles: true}));
  };
  // While someone types, 2 can be the start of 25: the application only knows a number that is accepted, and the field is corrected at the end.
  document.addEventListener('input', event => {
    const range = limited.get(event.target);
    if (range && (event.target.value === '' || fitLimit(Number(event.target.value), range) !== Number(event.target.value))) event.stopImmediatePropagation();
  }, true);
  document.addEventListener('change', ({target}) => { if (limited.has(target)) fit(target); }, true);
  const fitAll = () => { for (const field of limited.keys()) if (!field.disabled) fit(field); };
  // The buttons that write values: an experiment, the one that restores, a new seed. Any other click leaves alone what is being typed.
  document.addEventListener('click', ({target}) => { if (target.closest?.('.experiments button, .controls button')) fitAll(); });
  fitAll();
}

/**
 * Buttons that show one part at a time. A section may be in more than one part: data-part="source tree".
 * `label` gives the short name of a part. `fullPage` is the text of the link to the ordinary page, which opens with the
 * present values when `stateHash` gives them, as appStateHash of app-state.js does. `text` gives a text of the application, for the
 * names of its controls, and `fixed` is the name of the button with the values that the student does not change. Does nothing in the ordinary page.
 */
export function setupLessonParts({label, fullPage, stateHash, text, fixed}) {
  if (!lessonView) return;
  const sections = [...document.querySelectorAll('[data-part]')];
  const partsOf = section => section.dataset.part.split(' ');
  const parts = [...new Set(sections.flatMap(partsOf))];
  const controls = readControls(text);
  let shown = '';
  const bar = document.createElement('div');
  bar.className = 'lesson-parts';
  bar.setAttribute('role', 'group');
  const show = part => {
    shown = part;
    sections.forEach(section => { section.hidden = !partsOf(section).includes(part); });
    bar.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.show === part)));
  };
  for (const part of parts) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.show = part;
    button.textContent = label(part);
    button.addEventListener('click', () => show(part));
    bar.append(button);
  }
  const link = document.createElement('a');
  link.href = page;
  link.textContent = fullPage;
  bar.append(link);
  sections[0].before(bar);
  // The equations have a part of their own.
  document.querySelectorAll('details.equations-panel').forEach(panel => { panel.open = true; });
  // The slide keeps the application: its links open elsewhere.
  document.querySelectorAll('a[href]').forEach(anchor => { anchor.target = '_blank'; anchor.rel = 'noopener'; });
  show(parts.includes(lessonView.part) ? lessonView.part : parts[0]);
  if (lessonView.setup) document.documentElement.dataset.lessonSetup = '';
  else {
    if (lessonView.controls) fixControls(controls, lessonView.controls, fixed);
    limitControls(controls.filter(({name}) => lessonView.controls?.includes(name) ?? true), lessonView.limits);
  }
  // Only the page that holds this one gets the message, and the editor checks who sent it. The values are not private, and null is
  // for one that the application does not accept.
  const tell = values => parent.postMessage({eevlLessonApp: {values, part: shown, parts, controls: controls.map(control => {
    const field = numberOf(control);
    return {name: control.name, label: control.label, range: field && {...rangeOf(field), value: Number(field.value)}};
  })}}, '*');
  if (stateHash) keepState(link, stateHash, lessonView.setup && parent !== window ? tell : null);
}

if (lessonView && globalThis.document) {
  document.documentElement.dataset.lessonView = '';
  if (!embedded) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = new URL('../css/lesson-view.css', import.meta.url).href;
    document.head.append(style);
  }
}
