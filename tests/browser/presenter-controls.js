import { createPresenterHostControls, createPresenterViewControls } from '../../assets/js/presenter/controls.js';
import { presenterText } from '../../assets/js/presenter/messages.js';
import { createSizePicker } from '../../assets/js/size-picker.js';
import { createAnnotations } from '../../assets/js/annotations/view.js';
import { createAnnotationSession } from '../../assets/js/annotations/session.js';

const results = [], assert = (ok, message) => { if (!ok) throw Error(message); };
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
async function check(name, run) { try { await run(); results.push({ name, passed: true }); } catch (e) { results.push({ name, passed: false, error: String(e) }); } }
const button = document.getElementById('launch'), status = document.getElementById('status');

await check('host controls use callbacks, preserve focus and update translated status', async () => {
  const calls = [], notices = [];
  const controls = createPresenterHostControls({ button, open: () => calls.push('open'), close: () => calls.push('close'),
    previewUrl: () => new URL('about:blank'), refresh: force => calls.push(force), announce: text => notices.push(text) });
  try {
    assert(button.title === 'Modo do apresentador', 'initial translation');
    button.click();
    const dialog = document.querySelector('#presenter-preview');
    assert(dialog.open && calls[0] === 'open' && calls[1] === true, 'callback order or dialog');
    const closed = new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
    controls.closeAnnotations(); await closed;
    assert(!dialog.open && document.activeElement === button, 'focus not restored');
    assert(dialog.querySelector('iframe').src === 'about:blank', 'iframe not released');
    controls.sync(false);
    assert(notices.at(-1).includes('sincronizar'), 'invalid-state announcement');
    controls.sync(true); controls.setStatus('connected');
    assert(dialog.querySelector('[role=status]').textContent === 'Projeção conectada', 'status');
    document.documentElement.lang = 'en'; await flush();
    assert(button.title === 'Presenter mode', 'translation change');
  } finally { controls.destroy(); }
  const count = calls.length; button.click();
  assert(!document.querySelector('#presenter-preview') && calls.length === count, 'destroy left listeners');
});

await check('view commands use injected callbacks and can be destroyed and recreated', () => {
  const header = document.querySelector('header'), fullscreenButton = document.getElementById('fullscreen'), stageFrame = document.getElementById('stage');
  const calls = [], options = { header, fullscreenButton, stageFrame, statusElement: status, preview: true,
    translate: key => presenterText('es', key), onCommand: method => calls.push(method) };
  for (let n = 0; n < 2; n++) {
    const controls = createPresenterViewControls(options);
    assert(header.querySelectorAll('[data-presenter-command]').length === 3, 'duplicated commands');
    const open = header.querySelector('[data-presenter-command=openPresentation]');
    assert(open.getAttribute('aria-label') === 'Abrir presentación', 'accessible translated label');
    open.click(); assert(calls.length === n + 1 && calls[n] === 'open', 'injected callback');
    controls.destroy(); open.click();
    assert(calls.length === n + 1 && !header.querySelector('[data-presenter-command]'), 'destroy left commands');
  }
});

await check('fullscreen failure stays in the view and destruction removes keyboard handlers', async () => {
  const stageFrame = document.getElementById('stage'), fullscreenButton = document.getElementById('fullscreen');
  const original = document.documentElement.requestFullscreen;
  let requests = 0;
  document.documentElement.requestFullscreen = () => { requests++; return Promise.reject(Error('denied')); };
  const controls = createPresenterViewControls({ header: document.querySelector('header'), fullscreenButton, stageFrame,
    statusElement: status, preview: false, translate: key => presenterText('en', key) });
  try {
    stageFrame.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true })); await flush();
    assert(requests === 1 && status.textContent === presenterText('en', 'fullscreenFailed'), 'fullscreen fallback');
    controls.destroy(); stageFrame.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    assert(requests === 1, 'fullscreen listener not removed');
  } finally { controls.destroy(); document.documentElement.requestFullscreen = original; }
});

await check('shared size picker supports keyboard and preserves editable focus', () => {
  const input = document.createElement('input'), button = document.createElement('button');
  document.body.append(input, button); let value = 24;
  const picker = createSizePicker({ button, options: [24, 32, 44].map(value => ({ value, label: String(value) })), value,
    label: 'Text size', preserveFocus: true, onChange: next => { value = next; } });
  try {
    input.focus(); button.dispatchEvent(new MouseEvent('click', { detail: 1 }));
    const menu = document.getElementById(button.getAttribute('aria-controls'));
    menu.children[1].click(); assert(value === 32 && document.activeElement === input, 'editable focus');
    button.focus(); button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    assert(document.activeElement === menu.children[1], 'keyboard menu focus');
    menu.children[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    menu.children[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert(value === 44 && button.getAttribute('aria-expanded') === 'false', 'keyboard selection');
  } finally { picker.destroy(); input.remove(); button.remove(); }
});

function mountAnnotations(doc, container, session = createAnnotationSession(), views = []) {
  const root = doc.createElement('div'), toolbar = doc.createElement('div'), host = doc.createElement('div');
  Object.assign(host.style, { position: 'relative', width: '640px', height: '360px' });
  root.append(toolbar, host); container.append(root);
  const paint = () => { const state = session.snapshot(); for (const view of views) {
    view.setContext(state.annotationContext); view.setPreferences(state.toolPrefs);
    view.setDocument(state.annotations[state.annotationContext]); view.setPointer(state.pointer);
  } };
  const view = createAnnotations({ host, toolbar,
    onChange(items) { session.apply({ type: 'annotations', context: 'screen', items }); paint(); },
    onUndo() { session.apply({ type: 'annotation-undo', context: 'screen' }); paint(); },
    onPointer(point) { session.apply({ type: 'pointer', context: 'screen', point }); },
    onAction(action) { if (['tool', 'color', 'text-size'].includes(action.type)) { session.apply(action); paint(); } },
  });
  views.push(view); paint();
  return { view, toolbar, host, session, paint,
    destroy() { views.splice(views.indexOf(view), 1); view.destroy(); root.remove(); } };
}

await check('shared renderer and two annotation views preserve geometry, literal text and shared undo', () => {
  const session = createAnnotationSession(), views = [];
  const first = mountAnnotations(document, document.getElementById('stage'), session, views);
  const second = mountAnnotations(document, document.getElementById('stage'), session, views);
  try {
    const items = [
      { type: 'pen', color: '#ef4444', points: [{ x: .1, y: .2 }, { x: .9, y: .8 }] },
      { type: 'circle', color: '#22c55e', points: [{ x: .25, y: .25 }, { x: .75, y: .75 }] },
      { type: 'text', color: '#000000', points: [{ x: .2, y: .3 }], text: '<img src=x> Δ', size: 32 },
    ];
    session.apply({ type: 'annotations', context: 'screen', items }); first.paint();
    assert(first.host.querySelector('polyline').getAttribute('points') === '160,180 1440,720', 'normalized geometry');
    const circle = first.host.querySelector('circle');
    assert(circle.getAttribute('cx') === '625' && circle.getAttribute('cy') === '450' && circle.getAttribute('r') === '225', 'circle geometry changed');
    assert(first.host.querySelector('.presenter-annotation-label').textContent === '<img src=x> Δ' && !first.host.querySelector('img'), 'text became HTML');
    first.view.setTool('eraser');
    first.host.querySelector('.presenter-erase-hit[data-annotation-index="1"]').dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
    assert(second.view.getDocument().length === 2, 'eraser not synchronized');
    second.toolbar.querySelector('[data-annotation-action=undo]').click();
    assert(first.view.getDocument().length === 3 && second.view.getDocument().length === 3, 'undo not shared');
    first.view.setLanguage('es');
    assert(first.toolbar.querySelector('[data-annotation-action=pen]').getAttribute('aria-label') === 'Pluma', 'annotation translation');
  } finally { first.destroy(); second.destroy(); }
});

await check('annotation shortcuts stay local, invalid replacement preserves the document and destroy releases events', () => {
  const root = document.createElement('div'), toolbar = document.createElement('div'), host = document.createElement('div');
  root.append(toolbar, host); document.body.append(root); let changes = 0, actions = 0;
  const view = createAnnotations({ host, toolbar, onChange: () => changes++, onAction: () => actions++ });
  const surface = host.querySelector('svg'), pen = toolbar.querySelector('[data-annotation-action=pen]');
  try {
    view.setContext('screen');
    const item = { type: 'line', color: '#ef4444', points: [{ x: .1, y: .2 }, { x: .9, y: .8 }] };
    view.setDocument([item]); view.setTool('pen');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true }));
    assert(view.getTool() === 'pen', 'global shortcut captured');
    view.setDocument([{ ...item, points: [{ x: 2, y: 0 }] }]);
    assert(view.getDocument().length === 1 && !!toolbar.querySelector('[role=status]').textContent, 'invalid replacement applied');
    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    assert(view.getDocument().length === 0, 'local clear shortcut');
    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    assert(view.getDocument().length === 1, 'local undo shortcut');
    view.setTool('text');
    surface.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
    const oldInput = host.querySelector('.presenter-annotation-text'); oldInput.textContent = 'first';
    oldInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    surface.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
    const newInput = host.querySelector('.presenter-annotation-text');
    oldInput.dispatchEvent(new FocusEvent('blur'));
    assert(newInput && host.querySelector('.presenter-annotation-text') === newInput, 'old text listener affected new draft');
    view.destroy(); const before = [changes, actions].join();
    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); pen.click();
    assert([changes, actions].join() === before && !host.querySelector('svg'), 'detached listeners still active');
  } finally { view.destroy(); root.remove(); }
});

await check('annotation view and size picker use the supplied host document, including another iframe', async () => {
  const frame = document.createElement('iframe');
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
  frame.src = 'about:blank'; document.body.append(frame); await loaded;
  let mounted;
  try {
    const doc = frame.contentDocument;
    mounted = mountAnnotations(doc, doc.body);
    assert(mounted.host.querySelector('svg').ownerDocument === doc, 'renderer used parent document');
    const size = mounted.toolbar.querySelector('[data-annotation-action=size]');
    assert(doc.getElementById(size.getAttribute('aria-controls'))?.ownerDocument === doc, 'picker used parent document');
    mounted.destroy();
    assert(!doc.querySelector('.s-size-options') && !doc.querySelector('.presenter-annotation-surface'), 'iframe controls leaked');
  } finally { mounted?.destroy(); frame.remove(); }
});

// The browser driver draws here with real mouse events, without EEVL Scripts or its runtime.
window.__annotationDemo = mountAnnotations(document, document.getElementById('stage'));
window.__sharedPresenterChecks = results;
