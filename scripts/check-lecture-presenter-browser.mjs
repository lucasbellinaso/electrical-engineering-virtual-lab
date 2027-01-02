// Real-browser check of the presenter mode of the Lecture (experiments/lecture-l2/presenter.js): projection window and annotation
// screen; while editing, the projection mirrors the editor; once presented, the slide on the screen, the next slide beside it, the
// moves of the annotation screen and of the keyboard, one transparency per slide, and an application of the site in a slide.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-lecture-presenter-browser.mjs
import assert from 'node:assert/strict';
import { raceDeadline } from './lib/browser-deadline.mjs';
import { launchPage } from './lib/browser-page.mjs';

let page;
try {
  page = await launchPage();
  const { ev, cdp, wait } = page;
  await page.size(1440, 940);
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "try{localStorage.setItem('eevl-language','pt-BR')}catch{}" });
  // The policy of the editor forbids inline styles. Chromium 153 still reports the ones of a page read by DOMParser, only to the window, and
  // Chromium 158 no longer does: to be seen in any version, such a page is noted here too.
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__styles = [];
    addEventListener('securitypolicyviolation', event => __styles.push([event.violatedDirective, event.sourceFile, event.lineNumber].join(' ')));
    const read = DOMParser.prototype.parseFromString;
    DOMParser.prototype.parseFromString = function (text, type) { const page = read.call(this, text, type); if (type === 'text/html' && page.querySelector('style, [style]')) __styles.push('inline style in a page of DOMParser'); return page; };` });
  // First, on a page of its own (the lesson below asks before it is left): a frame changed, reloaded and removed. The copy
  // follows each page, and the capture keeps nothing of the old ones.
  await page.navigate('/tests/browser/mirror-frames.html');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'frame page');
  const within = (promise, label) => raceDeadline(promise, 60000, Error(`${label}: no answer in 60 s`));
  const steps = await within(ev('window.__mirrorFrames.run()'), 'frame changed, reloaded and removed');
  const at = name => steps.find(step => step.step === name);
  assert.deepEqual(at('open'), { step: 'open', heading: 'Page 1', value: '1', roots: 2, frames: 1 });
  assert.equal(at('typed').value, '42', 'a control changed in the frame reaches the copy');
  for (let n = 2; n <= 6; n++) assert.deepEqual(at(`reload ${n}`), { step: `reload ${n}`, heading: `Page ${n}`, value: String(n), roots: 2, frames: 1 }, `reload ${n}`);
  assert.equal(at('typed after reloads').value, '7', 'the reloaded page is followed');
  assert.deepEqual(at('unreadable'), { step: 'unreadable', closed: true, roots: 1, frames: 1 }, 'a page that cannot be read keeps only its place');
  assert.deepEqual(at('readable again'), { step: 'readable again', heading: 'Page 8', value: '8', roots: 2, frames: 1 });
  assert.deepEqual(at('removed'), { step: 'removed', heading: null, value: null, roots: 1, frames: 0 });
  assert.deepEqual(at('destroyed'), { step: 'destroyed', roots: 0, frames: 0 });
  console.log('PASS  frame changed, reloaded five times, made unreadable and readable again, and removed: the copy follows it and old pages are not kept');

  // Pictures that do not fit in one frame: only pictures are left out, never the application.
  const budget = await within(ev('window.__mirrorFrames.budget()'), 'frame with large pictures');
  const total = budget.each.reduce((n, chars) => n + chars, 0);
  assert.ok(total > 4000000 && total < 8000000, `pictures between 4 and 8 million characters (${total})`);
  assert.equal(budget.frame, '', 'the application is copied');
  assert.equal(budget.input, '3'); assert.equal(budget.button, true);
  assert.ok(budget.pictures >= 1 && budget.closed >= 1 && budget.pictures + budget.closed === 3, JSON.stringify(budget));
  assert.ok(budget.chars <= 3000000, `pictures of one frame stay in its room (${budget.chars})`);
  console.log(`PASS  frame with ${(total / 1e6).toFixed(1)} million characters of pictures: controls copied, ${budget.pictures} picture(s) shown, ${budget.closed} kept as place`);

  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'example lesson');
  const ids = await ev("[...document.querySelectorAll('#slide-list [data-slide]')].map(b => b.dataset.slide)");

  // The button stands where the other applications have it: presenter, offline, language.
  assert.equal(await ev("document.querySelector('.header-actions').firstElementChild.id"), 'presenter-btn');
  assert.equal(await ev("document.getElementById('presenter-btn').getAttribute('aria-label')"), 'Modo do apresentador');
  await ev("document.getElementById('presenter-btn').click(); true");
  await wait(() => ev("document.getElementById('presenter-preview')?.open"), 'annotation screen');

  // The windows of the presenter page: the projection is its own target, the annotation screen a frame of the editor.
  const projection = await wait(async () => (await cdp('Target.getTargets')).targetInfos.find(t => t.type === 'page' && t.url.includes('/experiments/lecture-l2/presenter.html') && !t.url.includes('preview=1')), 'projection window');
  const { sessionId } = await cdp('Target.attachToTarget', { targetId: projection.targetId, flatten: true });
  await cdp('Runtime.enable', {}, sessionId);
  const projected = expression => ev(expression, { sessionId });
  const preview = "document.querySelector('#presenter-preview iframe').contentWindow";
  // The expression reads the window of the annotation screen as `w` and its document as `document`.
  const inPreview = expression => ev(`((w) => ((document) => (${expression}))(w.document))(${preview})`);
  // Which part of the state the validators refuse, when the annotation screen does not connect.
  const diagnose = () => ev(`(async () => {
    const { validLectureSlides } = await import('./presenter-core.js');
    const { validPresentationState } = await import('../../assets/js/presenter/schema.js?v=1.1.90');
    const { validMirror } = await import('../../assets/js/presenter/mirror-schema.js?v=1.1.90');
    const host = window.__presenterHost.snapshot(), state = host.state, { slides, ...shared } = state;
    const find = (m, tree, path) => { for (const node of tree) { if (!validMirror({ ...m, tree: [node] })) {
      const inner = node.children && find(m, node.children, path + '>' + (node.tag || '#text'));
      return inner || path + '>' + (node.tag || '#text') + JSON.stringify(node.attrs || {}).slice(0, 200); } } return null; };
    const w = document.querySelector('#presenter-preview iframe')?.contentWindow;
    return JSON.stringify({ status: host.status, slides: validLectureSlides(slides), shared: validPresentationState(shared), mirror: validMirror(state.mirror),
      badNode: validMirror(state.mirror) ? null : find(state.mirror, state.mirror.tree, ''), sheets: state.mirror.sheets.length,
      chars: JSON.stringify(state.mirror).length, warning: document.querySelector('#presenter-preview [role=status]')?.textContent,
      preview: w ? { url: w.location.href, view: !!w.__presenter, status: w.__presenter?.snapshot().status } : null });
  })()`);
  try { await wait(() => inPreview("w.__presenter?.snapshot().status === 'connected' && !!w.__presenter.snapshot().state"), 'annotation screen connected'); }
  catch (error) { throw Error(`${error.message}\n${await diagnose().catch(e => e.message)}`); }
  await wait(() => projected("window.__presenter?.snapshot().status === 'connected'"), 'projection connected');

  // The projection shows the lesson at once, as the students see it, on the slide being edited: never the editor, and no button
  // to present on the annotation screen.
  const stage = "document.querySelector('iframe.lecture-stage')";
  const mirrored = expression => projected(`((document) => (${expression}))(document.getElementById('mirror-frame').contentDocument)`);
  const slideMirror = () => mirrored("document.querySelector('main section:not([hidden])')?.id ?? ''");
  await wait(() => inPreview("w.__presenter.snapshot().state.slides.presenting"), 'lesson on the projection');
  assert.equal(await ev("document.getElementById('presentation').open"), false, 'without presenting in the editor');
  assert.equal(await inPreview("!!document.getElementById('lecture-present')"), false, 'no button to present');
  const editing = ids.indexOf(await ev("document.querySelector('#slide-list [aria-current]').dataset.slide"));
  assert.equal(await inPreview("w.__presenter.snapshot().state.annotationContext"), `slide:${ids[editing]}`);
  await wait(async () => (await slideMirror()) === ids[editing], 'slide being edited in the projection');
  assert.equal(await mirrored("!!document.querySelector('#slide-list, .header-actions, #slide-title, .lecture-bar')"), false, 'nothing of the editor');
  assert.equal(await ev(`document.activeElement !== ${stage} && location.hash === ''`), true, 'the lesson behind takes neither the focus nor the address');
  console.log('PASS  presenter mode: the lesson projected at once, on the slide being edited, nothing of the editor');

  // Editing a slide in the editor during the presentation: the projection follows, as in a slide program.
  if (editing !== 0) await ev(`document.querySelector('#slide-list [data-slide="${ids[0]}"]').click(); true`);
  await wait(() => ev(`document.querySelector('#slide-list [aria-current]').dataset.slide === ${JSON.stringify(ids[0])}`), 'first slide in the editor');
  await inPreview("(document.getElementById('lecture-go-number').value = '1', document.getElementById('lecture-go').requestSubmit(), true)");
  await wait(async () => (await slideMirror()) === ids[0], 'first slide in the projection');
  const edited = 'Título mudado durante a aula';
  await ev(`(f => { f.value = ${JSON.stringify(edited)}; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })(document.getElementById('slide-title'))`);
  await wait(async () => (await mirrored("document.querySelector('main section:not([hidden])')?.textContent ?? ''")).includes(edited), 'edit in the projection');
  assert.equal(await slideMirror(), ids[0], 'on the same slide');
  await wait(async () => (await inPreview("w.__presenter.snapshot().state.slides.title")) === edited, 'new title on the annotation screen');
  await ev("document.getElementById('undo').click(); true");
  await wait(async () => !(await mirrored("document.body.textContent")).includes(edited), 'undo in the projection');
  console.log('PASS  a change in the editor reaches the projection on the same slide, and so does undo');

  // A slide added before the projected one: the projection, its position and its transparency stay on the same slide, also in
  // the moment before the stage is written again; undo takes it away.
  const state = () => inPreview("(s => ({ context: s.annotationContext, position: s.slides.position, total: s.slides.total }))(w.__presenter.snapshot().state)");
  await inPreview("(document.getElementById('lecture-go-number').value = '2', document.getElementById('lecture-go').requestSubmit(), true)");
  await wait(async () => (await slideMirror()) === ids[1], 'second slide in the projection');
  await wait(async () => (await state()).context === `slide:${ids[1]}`, 'transparency of the second slide');
  await ev("document.getElementById('add-slide').click(); true");
  assert.deepEqual(await state(), { context: `slide:${ids[1]}`, position: 2, total: 3 }, 'before the stage is written again');
  await wait(async () => (await state()).total === 4, 'new slide on the stage');
  assert.deepEqual(await state(), { context: `slide:${ids[1]}`, position: 3, total: 4 });
  assert.equal(await slideMirror(), ids[1], 'the same slide projected');
  await ev("document.getElementById('undo').click(); true");
  await wait(async () => (await state()).total === 3, 'undo on the stage');
  assert.deepEqual(await state(), { context: `slide:${ids[1]}`, position: 2, total: 3 });
  assert.equal(await slideMirror(), ids[1]);
  await inPreview("(document.getElementById('lecture-go-number').value = '1', document.getElementById('lecture-go').requestSubmit(), true)");
  await wait(async () => (await slideMirror()) === ids[0], 'first slide again');
  console.log('PASS  a slide added before the projected one and undone: same slide, position and transparency throughout');

  const slides = () => inPreview("w.__presenter.snapshot().state.slides");
  const first = await slides();
  assert.equal(first.total, 3);
  assert.ok(first.next, 'a picture of the next slide');
  assert.equal(await inPreview("document.getElementById('lecture-position').textContent"), `Slide ${first.position} de 3`);
  assert.equal(await inPreview("w.__presenter.snapshot().state.annotationContext"), `slide:${ids[first.position - 1]}`);
  // The miniature keeps its content in a shadow root, as in the editor.
  const nextText = "(document.getElementById('lecture-next-frame').contentDocument.body.firstElementChild?.shadowRoot?.textContent ?? '')";
  await wait(async () => (await inPreview(nextText)).includes(first.nextTitle), 'next slide drawn beside');
  assert.equal(await inPreview("document.getElementById('lecture-next-name').textContent"), first.nextTitle);
  // The projection shows the slide, without the bar that the teacher uses to move.
  await wait(async () => (await slideMirror()) === ids[first.position - 1], 'slide in the projection');
  assert.equal(await projected("!!document.getElementById('mirror-frame').contentDocument.querySelector('.lecture-bar')"), false);
  console.log('PASS  slide projected without the bar, position, next slide and its title beside');

  // A drawing on this slide, then forward: the next slide starts clean; back, the drawing is there again.
  const box = { type: 'box', color: '#ef4444', points: [{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.3 }] };
  const context = await inPreview("w.__presenter.snapshot().state.annotationContext");
  await inPreview(`w.__presenter.sendAction({ type: 'annotations', context: ${JSON.stringify(context)}, items: [${JSON.stringify(box)}] })`);
  await wait(() => projected(`(window.__presenter.snapshot().state.annotations[${JSON.stringify(context)}] || []).length === 1`), 'drawing projected');
  // A slide can show its parts one click at a time: forward until the next slide is on the screen.
  for (let i = 0; i < 12 && (await slides()).position === first.position; i++) {
    await inPreview("document.getElementById('lecture-forward').click(), true");
    await page.sleep(250);
  }
  const second = await slides();
  assert.equal(second.position, first.position + 1);
  await wait(async () => (await slideMirror()) === ids[second.position - 1], 'next slide in the projection');
  assert.equal(await projected("window.__presenter.snapshot().state.annotationContext"), `slide:${ids[second.position - 1]}`);
  assert.equal(await projected("Object.values(window.__presenter.snapshot().state.annotations).flat().length"), 0, 'a clean transparency on the next slide');
  assert.equal(await ev(`document.activeElement !== ${stage} && location.hash === ''`), true, 'moving the lesson takes neither the focus nor the address of the editor');
  // Page Up, as a presentation clicker sends it, in the projection window too.
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 }, sessionId);
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 }, sessionId);
  await wait(async () => (await slides()).position === first.position, 'back with Page Up');
  await wait(() => projected(`(window.__presenter.snapshot().state.annotations[${JSON.stringify(context)}] || []).length === 1`), 'drawing of the first slide again');
  console.log('PASS  moves from the annotation screen and the keyboard, one transparency per slide');

  // Black and white screen: the projection is covered, the annotation screen keeps the slide and says so, and a move shows the
  // slide again without changing it. W in the projection window, as a clicker sends it.
  const key = async (key, code, keyCode, text) => {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, ...(text ? { text } : {}) }, sessionId);
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode }, sessionId);
  };
  const cover = "(c => c.hidden ? '' : c.dataset.color)(document.getElementById('lecture-cover'))";
  await inPreview("document.getElementById('lecture-black').click(), true");
  await wait(async () => (await projected(cover)) === 'black', 'black screen in the projection');
  assert.equal(await ev(`!!${stage}.contentDocument.querySelector('.lecture-blank')`), true, 'the player covers the slide');
  assert.equal(await inPreview("document.getElementById('lecture-covered').hidden"), false, 'the annotation screen says so');
  assert.equal(await inPreview("document.getElementById('lecture-black').getAttribute('aria-pressed')"), 'true');
  assert.equal(await inPreview("getComputedStyle(document.getElementById('lecture-cover')).display"), 'none', 'the annotation screen keeps the slide');
  assert.equal(await inPreview("document.getElementById('mirror-frame').contentDocument.querySelector('main section:not([hidden])')?.id ?? ''"), ids[first.position - 1]);
  await key('w', 'KeyW', 87, 'w');
  await wait(async () => (await projected(cover)) === 'white', 'white screen from the projection keyboard');
  await inPreview("document.getElementById('lecture-forward').click(), true");
  await wait(async () => (await projected(cover)) === '', 'slide shown again');
  assert.equal((await slides()).position, first.position, 'a move only uncovers the slide');
  assert.equal(await ev(`!!${stage}.contentDocument.querySelector('.lecture-blank')`), false);
  console.log('PASS  black and white screen from the annotation screen and the keyboard; the annotation screen keeps the slide');

  // A slide by its number: from the field of the annotation screen, and typed then Enter in the projection window.
  await inPreview("(document.getElementById('lecture-go-number').value = '3', document.getElementById('lecture-go').requestSubmit(), true)");
  await wait(async () => (await slides()).position === 3, 'slide 3 by its number');
  await wait(async () => (await slideMirror()) === ids[2], 'slide 3 in the projection');
  for (const digit of String(first.position)) await key(digit, `Digit${digit}`, 48 + Number(digit), digit);
  await key('Enter', 'Enter', 13, '\r');
  await wait(async () => (await slides()).position === first.position, `slide ${first.position} typed in the projection`);
  console.log('PASS  a slide by its number, from the annotation screen and from the keyboard');

  // Lesson time and clock on the annotation screen; pausing stops the time.
  const times = () => inPreview("[document.getElementById('lecture-timer').textContent, document.getElementById('lecture-clock').textContent]");
  const [lessonTime, clock] = await times();
  assert.match(lessonTime, /^\d+:\d{2}$/); assert.match(clock, /\d{1,2}:\d{2}/);
  await inPreview("document.getElementById('lecture-timer-pause').click(), true");
  assert.equal(await inPreview("document.getElementById('lecture-timer-pause').getAttribute('aria-pressed')"), 'true');
  const paused = (await times())[0];
  await page.sleep(2200);
  assert.equal((await times())[0], paused, 'the paused time does not move');
  await inPreview("document.getElementById('lecture-timer-pause').click(), true");
  await page.sleep(2200);
  assert.notEqual((await times())[0], paused, 'the time goes on after Resume');
  console.log(`PASS  lesson time (${lessonTime}) and clock (${clock}) on the annotation screen, with pause`);

  // Presenting in the editor too: the projection follows that presentation, and the control in its bar brings the annotation
  // screen back. Leaving it, the projection keeps the lesson, from the slide where the presentation stopped.
  await ev("document.getElementById('presenter-preview').close(); true");
  await wait(() => ev("!document.getElementById('presenter-preview').open"), 'annotation screen closed');
  await ev("document.getElementById('present').click(); true");
  await wait(() => ev("document.getElementById('presentation').open"), 'presentation in the editor');
  const presented = await wait(async () => { const id = await ev("document.querySelector('#presentation iframe').contentDocument.querySelector('main section:not([hidden])')?.id ?? ''"); return id || false; }, 'slide presented in the editor');
  await wait(async () => (await slideMirror()) === presented, 'presentation of the editor in the projection');
  await ev("document.querySelector('#presentation iframe').contentDocument.querySelector('.lecture-bar [data-presenter]').click(); true");
  await wait(() => ev("document.getElementById('presenter-preview').open"), 'annotation screen from the bar of the presentation');
  await ev("document.getElementById('presenter-preview').close(); document.querySelector('#presentation iframe').contentDocument.querySelector('.lecture-bar [data-back]').click(); true");
  await wait(() => ev("!document.getElementById('presentation').open"), 'presentation closed');
  await wait(async () => (await slideMirror()) === presented, 'the lesson stays on the projection');
  assert.equal(await mirrored("!!document.querySelector('#slide-list, .header-actions, #slide-title')"), false, 'not the editor');
  assert.equal(await projected("window.__presenter.snapshot().state.slides.presenting"), true);
  console.log('PASS  presentation in the editor projected, control in its bar, and the lesson still projected after it');

  // An application of the site in a slide: the projection copies its frame, with the page that the teacher sees.
  await ev("document.getElementById('add-app').click(); true");
  await wait(() => ev("document.getElementById('app-dialog').open"), 'gallery of applications');
  await ev("document.querySelector('[data-id=\"entropy-coding\"]').click(); true");
  await wait(() => ev("!!document.querySelector('#blocks [data-app=\"entropy-coding\"]')"), 'application on the slide');
  // The slide with the application reaches the projection by itself; the annotation screen takes the projection to it.
  await ev("document.getElementById('presenter-btn').click(); true");
  await wait(() => ev("document.getElementById('presenter-preview').open"), 'annotation screen again');
  await wait(() => inPreview("!!w.__presenter?.snapshot().state?.slides.presenting"), 'annotation screen connected again');
  const appSlide = ids.indexOf(await ev("document.querySelector('#slide-list [aria-current]').dataset.slide"));
  await inPreview(`(document.getElementById('lecture-go-number').value = '${appSlide + 1}', document.getElementById('lecture-go').requestSubmit(), true)`);
  // The application itself, not the invisible copy that keeps its space in the flow of the slide.
  const app = `${stage}.contentDocument.querySelector(':not(.object-ghost) > .object-content > [data-app="entropy-coding"]')`;
  await wait(() => ev(`${app}?.dataset.appState === 'open' && !!${app}.querySelector('iframe').contentDocument?.querySelector('main')`), 'application open in the presentation', 30000);
  const host = "document.getElementById('mirror-frame').contentDocument.querySelector('[data-app=\"entropy-coding\"] [data-mirror-frame]')";
  await wait(() => projected(`${host}?.getAttribute('data-mirror-frame') === '' && (${host}.shadowRoot?.querySelectorAll('*').length ?? 0) > 30`), 'application copied into the projection', 20000);
  const sizes = await ev(`(() => { const f = ${app}.querySelector('iframe'); return [f.offsetWidth, f.offsetHeight]; })()`);
  const copied = await projected(`[${host}.offsetWidth, ${host}.offsetHeight]`);
  assert.deepEqual(copied, sizes, 'the copy has the size of the frame');
  // The heading of the application, as the teacher sees it.
  // The application may still be writing its texts (its language, for one) when it is first copied: the heading is read again
  // until the projection shows the one that the teacher sees.
  const teacherHeading = () => ev(`${app}.querySelector('iframe').contentDocument.querySelector('h1, h2, h3')?.textContent.trim() ?? ''`);
  let heading = await teacherHeading();
  if (heading) {
    try { await wait(async () => { heading = await teacherHeading(); return (await projected(`${host}.shadowRoot.textContent`)).includes(heading); }, 'heading of the application in the projection', 10000); }
    catch (error) { throw Error(`${error.message} ("${heading}"); the copy shows: ${JSON.stringify(await projected(`${host}.shadowRoot.querySelector('h1, h2, h3')?.textContent ?? ${host}.shadowRoot.textContent.slice(0, 200)`))}`); }
  }
  assert.deepEqual(page.runtimeErrors, [], `no runtime errors:\n${page.runtimeErrors.join('\n')}`);
  console.log(`PASS  application of the site in a slide, copied into the projection (${sizes.join(' × ')} px${heading ? `, "${heading}"` : ''})`);

  // Editing the lesson during the projection, here the title of the slide of the application: the application keeps running, with
  // what was done in it (a mark in its window would be gone if it opened again), and so it does after undo.
  assert.equal(await ev(`typeof ${stage}.contentDocument.body.moveBefore`), 'function', 'Element.moveBefore in this browser');
  await ev(`(f => (f.contentWindow.__kept = 'sim', f.__frame = 'sim', true))(${app}.querySelector('iframe'))`);
  const started = await ev(`${app}.querySelector('iframe').contentWindow.performance.timeOrigin`);
  const kept = () => ev(`${app}?.querySelector('iframe')?.contentWindow?.__kept ?? ''`);
  const retitled = 'Aplicativo durante a aula';
  await ev(`(f => { f.value = ${JSON.stringify(retitled)}; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })(document.getElementById('slide-title'))`);
  await wait(async () => (await mirrored("document.querySelector('main section:not([hidden])')?.textContent ?? ''")).includes(retitled), 'edit of the slide of the application in the projection');
  if (await kept() !== 'sim') {
    // Does this browser keep a frame running across moveBefore at all? A bare frame of the stage, moved once.
    const bare = await ev(`new Promise(done => { const page = ${stage}.contentDocument, from = page.createElement('div'), to = page.createElement('div');
      page.body.append(from, to); const frame = page.createElement('iframe'); frame.srcdoc = '<p>x</p>';
      frame.addEventListener('load', () => { frame.contentWindow.__x = 'sim'; to.moveBefore(frame, null);
        setTimeout(() => { const kept = frame.contentWindow?.__x ?? ''; from.remove(); to.remove(); done(kept); }, 500); }, { once: true });
      from.append(frame); })`);
    const facts = await ev(`JSON.stringify({ frame: ${app}?.querySelector('iframe')?.__frame ?? '', loadedAgain: ${app}?.querySelector('iframe')?.contentWindow?.performance.timeOrigin - ${started}, state: ${app}?.dataset.appState, frames: ${stage}.contentDocument.querySelectorAll('.app-frame').length, browser: navigator.userAgent.match(/Chrome\\/[\\d.]+/)?.[0] })`);
    const where = await ev(`JSON.stringify({ mains: ${stage}.contentDocument.querySelectorAll('main').length,
      frameIn: (f => f ? [...(function* up(n) { while (n && n.localName !== 'body') { yield n.localName + (n.className ? '.' + String(n.className).split(' ')[0] : '') + (n.dataset?.appState ? '[' + n.dataset.appState + ']' : ''); n = n.parentElement; } })(f)].join(' < ') : 'none')(${stage}.contentDocument.querySelector('.app-frame')) })`);
    assert.fail(`the application keeps running after the slide is edited (${facts}; ${where}; a bare frame moved with moveBefore keeps its window: ${JSON.stringify(bare)}; errors: ${JSON.stringify(page.runtimeErrors)})`);
  }
  assert.equal(await ev(`${stage}.contentDocument.querySelectorAll('.app-frame').length`), 1, 'no second frame of it, not even in the copy that keeps its space');
  assert.equal(await ev(`${app}.dataset.appState`), 'open');
  await wait(() => projected(`(${host}?.shadowRoot?.querySelectorAll('*').length ?? 0) > 30`), 'application still copied into the projection', 20000);
  await ev("document.getElementById('undo').click(); true");
  await wait(async () => !(await mirrored("document.body.textContent")).includes(retitled), 'undo in the projection');
  assert.equal(await kept(), 'sim', 'and after undo');
  assert.deepEqual(page.runtimeErrors, [], `no runtime errors:\n${page.runtimeErrors.join('\n')}`);
  console.log('PASS  editing the lesson during the projection keeps the application of the slide running, with its state');
  assert.deepEqual(await ev('window.__styles'), [], 'inline styles in the editor');
  console.log('PASS  the lesson projected, presented and written again without an inline style that the policy forbids');
} finally {
  await page?.close();
}
