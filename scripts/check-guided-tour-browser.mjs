// Real-browser check of the shared guided-tour engine (assets/js/ui/guided-tour.js) on tests/browser/guided-tour-demo.html:
// halo over the target and never blocking clicks, popover inside the window and not covering the target, focus, keyboard,
// missing target (centred, no halo), resume after reload, phone sheet, and no console errors or CSP violations.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-guided-tour-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
try {
  const goto = async (clear = true) => {
    await page.navigate('/tests/browser/guided-tour-demo.html');
    await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'demo ready');
    if (clear) await ev(`localStorage.removeItem('eevl-demo-tour');true`);
  };
  const R = (sel) => `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom}})()`;
  const state = () => ev(`(()=>{const q=s=>document.querySelector(s);const p=q('.gt-pop').getBoundingClientRect();const h=q('.gt-halo');
    return {id:__tour.stepId,idx:__tour.index,pop:{l:p.left,t:p.top,r:p.right,b:p.bottom},haloHidden:h.hidden,halo:h.hidden?null:(r=>({l:r.left,t:r.top,r:r.right,b:r.bottom}))(h.getBoundingClientRect()),
    title:q('.gt-title').textContent,count:q('.gt-count').textContent,note:q('.gt-note').textContent,side:q('.gt-pop').dataset.side,
    focus:document.activeElement===q('.gt-pop'),vw:innerWidth,vh:innerHeight}})()`);
  const inside = (s) => s.pop.l >= 0 && s.pop.t >= 0 && s.pop.r <= s.vw + 0.5 && s.pop.b <= s.vh + 0.5;
  const overlap = (a, c) => a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b;

  // 1) desktop: halo over the target, popover beside it, clicks pass through, advance on click is optional
  await size(1280, 800);
  await goto();
  await ev(`__tour.start();true`);
  await wait(() => ev(`!!document.querySelector('.gt-pop') && __tour.stepId==='one'`), 'step one');
  await sleep(250);
  let s = await state(), a = await ev(R('#btn-a'));
  assert.equal(s.count, 'Step 1 of 5'); assert.equal(s.title, 'Primeiro'); assert.ok(s.focus, 'focus on the popover');
  assert.ok(!s.haloHidden && s.halo.l <= a.l && s.halo.t <= a.t && s.halo.r >= a.r && s.halo.b >= a.b, 'halo covers the target');
  assert.ok(s.halo.l >= a.l - 8 && s.halo.t >= a.t - 8, 'halo hugs the target');
  assert.ok(inside(s) && !overlap(s.pop, a), 'popover inside the window and off the target');
  assert.equal(await ev(`document.querySelector('.gt-halo').getAttribute('aria-hidden')`), 'true');
  assert.equal(await ev(`getComputedStyle(document.querySelector('.gt-halo')).pointerEvents`), 'none');
  assert.equal(await ev(`document.elementFromPoint(${(a.l + a.r) / 2},${(a.t + a.b) / 2}).id`), 'btn-a', 'the target stays clickable');
  assert.equal(await ev(`document.querySelector('.gt-body code').textContent`), 'Vdc', 'code span');
  assert.equal(await ev(`document.querySelector('.gt-ui').textContent`), 'Botão A', '{ui:…} resolved by tr');
  assert.equal(await ev(`document.querySelector('.gt-pop').getAttribute('aria-modal')`), null, 'non-modal');
  await shot('desktop-1');
  await ev(`document.getElementById('btn-a').click();true`);
  await wait(() => ev(`document.querySelector('.gt-note').dataset.kind==='done'`), 'click marks done');
  console.log('PASS  desktop: halo over the target, popover beside it, target clickable, click marks the step done');

  // 2) keyboard and navigation
  await ev(`document.querySelector('.gt-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));true`);
  await wait(() => ev(`__tour.stepId==='two'`), 'ArrowRight');
  await sleep(250);
  s = await state();
  const b = await ev(R('#btn-b')); a = await ev(R('#btn-a'));
  assert.ok(s.halo.l <= a.l && s.halo.r >= b.r, 'halo covers the union of two targets');
  assert.equal(await ev(`document.querySelector('.gt-doit').hidden`), false, '"Do it for me" shown');
  await ev(`document.querySelector('.gt-doit').click();true`);
  await wait(() => ev(`window.__did===1 && document.querySelector('.gt-note').dataset.kind==='done'`), 'do it for me');
  await ev(`__emit('component:added');true`);
  // regression: a slow «Fazer por mim» that finishes after the student moved on must not mark the next step as done
  await ev(`window.__hold=true;__tour.goTo('two');true`);
  await wait(() => ev(`__tour.stepId==='two' && document.querySelector('.gt-note').dataset.kind===''`), 'step two fresh');
  await ev(`document.querySelector('.gt-doit').click();true`);
  await wait(() => ev(`typeof window.__release==='function'`), 'slow action started');
  await ev(`document.querySelector('.gt-next').click();true`);
  await wait(() => ev(`__tour.stepId==='three'`), 'moved on during the action');
  await ev(`window.__release();window.__hold=false;true`);
  await sleep(300);
  assert.equal(await ev(`document.querySelector('.gt-note').dataset.kind`), 'hidden', 'the slow action did not mark step three done (it only shows its own notice)');
  assert.notEqual(await ev(`document.querySelector('.gt-note').dataset.kind`), 'done');
  // regression: a «Fazer por mim» that reports no result (false: timeout, error) is not a success
  await ev(`window.__fail=true;__tour.goTo('two');true`);
  await wait(() => ev(`__tour.stepId==='two' && document.querySelector('.gt-note').dataset.kind===''`), 'step two fresh again');
  await ev(`document.querySelector('.gt-doit').click();true`);
  await wait(() => ev(`document.querySelector('.gt-note').dataset.kind==='failed'`), 'failed action is reported');
  await ev(`window.__fail=false;true`);
  // regression: the path the app switched to after opening is the one stored (not the one received at start)
  await ev(`window.__path='view';document.querySelector('.gt-next').click();true`);
  await wait(() => ev(`__tour.stepId==='three'`), 'next after the path change');
  await wait(() => ev(`JSON.parse(localStorage.getItem('eevl-demo-tour')).path==='view'`), 'record keeps the path chosen in the app');
  await ev(`window.__path=undefined;true`);
  await ev(`__tour.goTo('two');true`);
  await wait(() => ev(`__tour.stepId==='two'`), 'back to two');
  await ev(`document.querySelector('.gt-prev').click();true`);
  await wait(() => ev(`__tour.stepId==='one'`), 'back');
  await ev(`document.querySelector('.gt-next').click();true`);
  await wait(() => ev(`__tour.stepId==='two'`), 'next');
  await ev(`document.querySelector('.gt-next').click();true`);
  await wait(() => ev(`__tour.stepId==='three'`), 'step three');
  await sleep(350);
  s = await state();
  assert.ok(s.haloHidden, 'missing target: no halo');
  assert.equal(s.side, 'center', 'missing target: centred');
  assert.match(s.note, /not visible/, 'missing target: notice');
  assert.ok(inside(s));
  assert.ok((await ev(`window.__log||[]`)).some((l) => l.includes('three')), 'missing target is logged');
  await shot('desktop-3-missing');
  await ev(`document.querySelector('.gt-next').click();true`);
  await wait(() => ev(`__tour.stepId==='four'`), 'step four');
  await sleep(250);
  s = await state();
  assert.equal(s.side, 'left', 'preferred side honoured when it fits');
  assert.ok(inside(s) && !overlap(s.pop, await ev(R('#panel-d'))), 'popover off the target');
  console.log('PASS  desktop: union of targets, "do it for me", navigation, missing target centred without halo, function target');

  // 3) pause with Esc, resume after reload, focus returns
  await ev(`document.getElementById('btn-b').focus();true`);
  await ev(`__tour.pause();true`);
  assert.equal(await ev(`window.__closed`), 'paused');
  assert.equal(await ev(`document.querySelectorAll('.gt-root').length`), 0, 'closed removes the DOM');
  assert.equal(await ev(`document.activeElement.id`), 'btn-b', 'focus returns');
  const rec = JSON.parse(await ev(`localStorage.getItem('eevl-demo-tour')`));
  assert.deepEqual([rec.status, rec.step], ['paused', 'four']);
  await goto(false);
  assert.equal(JSON.parse(await ev(`localStorage.getItem('eevl-demo-tour')`)).step, 'four', 'record survives reload');
  await ev(`__tour.start({stepId: JSON.parse(localStorage.getItem('eevl-demo-tour')).step});true`);
  await wait(() => ev(`__tour.stepId==='four'`), 'resumed at four');
  await ev(`document.querySelector('.gt-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
  await wait(() => ev(`!document.querySelector('.gt-root')`), 'Escape closes');
  await ev(`__tour.start({stepId:'five'});true`);
  await wait(() => ev(`__tour.stepId==='five'`), 'last step');
  assert.equal(await ev(`document.querySelector('.gt-next').textContent`), 'Finish');
  await ev(`document.querySelector('.gt-next').click();true`);
  assert.equal(await ev(`window.__closed`), 'done');
  assert.equal(JSON.parse(await ev(`localStorage.getItem('eevl-demo-tour')`)).status, 'done');
  await ev(`__tour.start();true`);
  await wait(() => ev(`!!document.querySelector('.gt-skip')`), 'reopen');
  await ev(`document.querySelector('.gt-skip').click();true`);
  assert.equal(await ev(`document.querySelector('.gt-skiprow').hidden`), false, 'inline skip confirmation');
  await ev(`document.querySelector('.gt-skipok').click();true`);
  assert.equal(await ev(`window.__closed`), 'skipped');
  assert.equal(JSON.parse(await ev(`localStorage.getItem('eevl-demo-tour')`)).status, 'skipped');
  console.log('PASS  pause (Esc), resume by step id, finish, skip with confirmation, focus returns');

  // 4) phone: bottom sheet above the target, fits the window, phone text
  await size(390, 844, true);
  await goto();
  await ev(`__tour.start({stepId:'four'});true`);
  await wait(() => ev(`__tour.stepId==='four'`), 'phone step');
  await sleep(300);
  s = await state();
  assert.equal(s.side, 'sheet', 'phone: bottom sheet');
  assert.ok(inside(s) && s.pop.b >= s.vh - 12, 'sheet sits at the bottom edge');
  assert.equal(await ev(`document.querySelector('.gt-body').textContent`), 'Alvo por função (celular).', 'phone text');
  assert.ok(await ev(`document.querySelector('.gt-root').classList.contains('gt-phone')`));
  assert.ok((await ev(`document.querySelector('.gt-next').getBoundingClientRect().height`)) >= 44, 'touch target ≥ 44 px');
  await shot('phone-4');
  // crossing the 600 px breakpoint mid-tour re-renders the current step
  await size(1280, 800);
  await wait(() => ev(`!document.querySelector('.gt-root').classList.contains('gt-phone') && document.querySelector('.gt-body').textContent==='Alvo por função.'`), 'resize to desktop');
  await sleep(200);
  s = await state();
  assert.equal(s.id, 'four'); assert.ok(inside(s) && s.side !== 'sheet');
  console.log('PASS  phone: bottom sheet, phone text, 44 px targets; crossing the breakpoint keeps the step');

  assert.deepEqual(runtimeErrors, [], `no console errors or CSP violations:\n${runtimeErrors.join('\n')}`);
  console.log('PASS  no console errors');
} finally {
  await page.close();
}
