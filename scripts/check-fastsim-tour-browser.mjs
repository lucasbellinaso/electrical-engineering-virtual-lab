// Real-browser check of the FastSim «Comece por aqui» tutorial (experiments/fast-sim/tour/): invitation, own tab with the RC model, every step
// shows its target (halo over it, popover inside the window and off the target), «Fazer por mim» builds the circuit and runs it, the result matches
// the analytic RC response, pause/resume, URL entry, and no console errors or CSP violations.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-tour-browser.mjs [--shots=<dir>] [--smoke|--full] (default: full)
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const modes = process.argv.slice(2).filter(arg => !arg.startsWith('--shots='));
assert.ok(modes.length <= 1 && modes.every(arg => ['--smoke', '--full'].includes(arg)), 'use --smoke or --full');
const smoke = modes.includes('--smoke');
console.log(`Tutorial mode: ${smoke ? 'smoke' : 'full'}`);

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const T = 'window.__fastSimTest';
const APP = '/experiments/fast-sim/index.html';
try {
  const open = async (query = '', hash = '', {clear = true} = {}) => {
    // A tutorial started by the URL saves its record while the app boots: clear the old record BEFORE loading that URL, not after.
    if (clear && hash) { await page.navigate(`${APP}?clear=1`); await ev(`localStorage.removeItem('eevl-fastsim-tour-v1');true`); }
    await page.navigate(`${APP}${query}${hash}`);
    await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
    assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
    await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
    if (clear && !hash) await ev(`localStorage.removeItem('eevl-fastsim-tour-v1');true`);   // with a hash the tour may have saved already: cleared above
  };
  const rect = (sel) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom}})()`);
  const state = () => ev(`(()=>{const q=s=>document.querySelector(s);const pop=q('.gt-pop');if(!pop)return null;const p=pop.getBoundingClientRect(),h=q('.gt-halo');
    return {pop:{l:p.left,t:p.top,r:p.right,b:p.bottom},haloHidden:h.hidden,halo:h.hidden?null:(r=>({l:r.left,t:r.top,r:r.right,b:r.bottom}))(h.getBoundingClientRect()),
    title:q('.gt-title').textContent,count:q('.gt-count').textContent,kind:q('.gt-note').dataset.kind,side:pop.dataset.side,vw:innerWidth,vh:innerHeight}})()`);
  const overlap = (a, c) => a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1;
  const step = () => ev(`document.querySelector('.gt-count').textContent`);
  const stepId = () => ev(`(JSON.parse(localStorage.getItem('eevl-fastsim-tour-v1')||'{}')).step||''`);
  const next = async () => { const before = await step(); await ev(`document.querySelector('.gt-next').click();true`); await wait(async () => (await step()) !== before || !(await ev(`!!document.querySelector('.gt-root')`)), 'next step'); await sleep(200); };

  await size(1366, 800);

  // 1) invitation: discreet banner on the first visit, dismissed for good; the menu entry is always there
  await open();
  assert.equal(await ev(`document.querySelector('#tour-banner').hidden`), false, 'banner on the first visit');
  assert.equal(await ev(`document.querySelector('#tour-banner').getAttribute('role')`), 'region');
  assert.equal(await ev(`document.activeElement===document.querySelector('#tour-banner-go')`), false, 'focus is not taken');
  await shot('banner');
  await ev(`document.querySelector('#tour-banner-no').click();true`);
  assert.equal(JSON.parse(await ev(`localStorage.getItem('eevl-fastsim-tour-v1')`)).status, 'seen');
  await open('', '', {clear: false});
  assert.equal(await ev(`document.querySelector('#tour-banner').hidden`), true, 'dismissed: no banner again');
  await open('?test=1');
  assert.equal(await ev(`document.querySelector('#tour-banner').hidden`), true, 'no banner under ?test=1');
  assert.equal(await ev(`typeof document.querySelector('#menu-tour')`), 'object');
  console.log('PASS  invitation: banner on the first visit, dismissed for good, never while testing');

  // 2) start from the menu: own tab with the RC model (build path: the R1-C1 wire and the probe are missing)
  await open('?test=1');
  await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
  await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'tour opens');
  await sleep(400);
  assert.equal(await ev(`${T}.projectTabs.activeName`), 'Tutorial', 'own tab');
  assert.deepEqual(await ev(`${T}.doc.state.components.map(c=>c.id).sort()`), ['C1', 'GND1', 'GND2', 'R1', 'V1']);
  assert.equal(await ev(`${T}.doc.state.wires.length`), 3, 'build path: one wire missing');
  assert.equal(await ev(`(${T}.model.probes||[]).length`), 0, 'build path: no probe yet');
  assert.equal(await ev(`document.querySelector('.gt-title').textContent`), 'Bem-vindo ao FastSim');
  assert.equal(await ev(`document.querySelectorAll('.gt-paths input').length`), 2, 'path chooser');
  await shot('welcome');
  console.log('PASS  menu opens the tutorial in its own tab with the RC model');

  // 3) every step: target visible (no «not visible» notice), halo over it, popover inside the window and off it
  const walk = async (label, expectedSteps) => {
    const seen = [];
    for (let guard = 0; guard < 40; guard++) {
      const s = await state();
      if (!s) break;
      const id = await stepId();
      seen.push(id);
      await shot(`${label}-step-${String(seen.length).padStart(2, '0')}-${id}`);
      assert.ok(s.pop.l >= 0 && s.pop.t >= 0 && s.pop.r <= s.vw + 0.5 && s.pop.b <= s.vh + 0.5, `${label}/${id}: popover inside the window ${JSON.stringify(s.pop)}`);
      if (!['welcome', 'end'].includes(id)) {
        assert.notEqual(s.kind, 'hidden', `${label}/${id}: target is visible`);
        assert.equal(s.haloHidden, false, `${label}/${id}: halo shown`);
        const halo = s.halo;
        assert.ok(halo.r - halo.l > 8 && halo.b - halo.t > 8, `${label}/${id}: halo has size`);
        assert.ok(halo.r > 0 && halo.l < s.vw && halo.b > 0 && halo.t < s.vh, `${label}/${id}: halo on screen ${JSON.stringify(halo)}`);
        assert.ok(!overlap(s.pop, halo), `${label}/${id}: popover off the target ${JSON.stringify([s.pop, halo])}`);
      }
      if (id === 'end') break;
      await next();
    }
    assert.deepEqual(seen, expectedSteps);
    console.log(`PASS  ${label}: ${seen.length} steps: target visible, halo over it, popover inside the window and off the target`);
  };
  const STEPS = ['welcome', 'layout-left', 'layout-center', 'layout-right', 'layout-console', 'toolbar', 'palette', 'variants', 'wiring', 'probe', 'simtype', 'init', 'run', 'workspace', 'figures', 'post', 'runs', 'widgets', 'files', 'help', 'end'];
  await walk('desktop', STEPS);

  // 4) «Fazer por mim» builds the missing wire and the probe, configures nothing by itself, runs init, the simulation, plots, runs post and saves the run
  const popClickable = () => ev(`(()=>{const n=document.querySelector('.gt-next').getBoundingClientRect();const e=document.elementFromPoint(n.left+n.width/2,n.top+n.height/2);return !!e&&e.closest('.gt-pop')!==null})()`);
  const waitNote = (kind, label) => wait(() => ev(`document.querySelector('.gt-note')?.dataset.kind===${JSON.stringify(kind)}`), label);
  await open('?test=1', '#tour=wiring');
  await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'tour opens at #tour=wiring');
  await sleep(300);
  assert.equal(await stepId(), 'wiring');
  assert.equal(await ev(`${T}.doc.state.wires.length`), 3);
  await ev(`document.querySelector('.gt-doit').click();true`);
  await waitNote('done', 'wire done');
  assert.equal(await ev(`${T}.doc.state.wires.length`), 4, 'wire R1.n - C1.p added');
  await ev(`${T}.stack.undo();true`);
  assert.equal(await ev(`${T}.doc.state.wires.length`), 3, 'one undo entry reverts it');
  await ev(`${T}.stack.redo();true`);
  await next();
  assert.equal(await stepId(), 'probe');
  await ev(`document.querySelector('.gt-doit').click();true`);
  await waitNote('done', 'probe done');
  assert.deepEqual(await ev(`${T}.model.probes.map(p=>p.name)`), ['vc']);
  await next();
  assert.equal(await stepId(), 'simtype');
  assert.equal(await ev(`document.querySelector('#sim-dialog').open`), true, 'dialog opened by the step');
  assert.equal(await ev(`document.querySelector('.gt-root').parentNode.id`), 'sim-dialog', 'overlay lives inside the modal dialog');
  assert.ok(await popClickable(), 'popover is clickable above the modal dialog');
  await shot('simtype-in-dialog');
  await next();
  assert.equal(await ev(`document.querySelector('#sim-dialog').open`), false, 'dialog closed when leaving the step');
  assert.equal(await ev(`document.querySelector('.gt-root').parentNode===document.body`), true);
  assert.equal(await stepId(), 'init');
  await ev(`document.querySelector('.gt-doit').click();true`);
  await waitNote('done', 'init script ran');
  await next();
  assert.equal(await stepId(), 'run');
  await ev(`document.querySelector('.gt-doit').click();true`);
  await waitNote('done', 'simulation finished');
  const vc = await ev(`(()=>{const r=window.__fastSimLastResult;const k=r.t.length-1;return {t:r.t[k],v:r.signals.vc[k],n:r.t.length}})()`);
  const exact = 5 * (1 - Math.exp(-vc.t / 1e-3));
  assert.ok(Math.abs(vc.v - exact) < 1e-6, `vc(${vc.t}) = ${vc.v}, analytic ${exact}`);
  await next(); // workspace
  assert.equal(await stepId(), 'workspace');
  assert.ok(await ev(`[...document.querySelectorAll('#ws-table tbody tr')].some(r=>r.textContent.includes('vc'))`), 'vc listed in the workspace');
  await next(); // figures
  await ev(`document.querySelector('.gt-doit').click();true`);
  await waitNote('done', 'figure created');
  await next(); // post
  assert.equal(await stepId(), 'post');
  await ev(`document.querySelector('.gt-doit').click();true`);
  await waitNote('done', 'post script ran');
  assert.match(await ev(`document.querySelector('#panel-console').textContent`), /reaches 63\.2% of Vdc at 1\.000 ms \(RC = 1\.000 ms\)/, 'post measured tau = RC');
  await next(); // runs
  await ev(`document.querySelector('.gt-doit').click();true`);
  await waitNote('done', 'run saved');
  console.log('PASS  «Fazer por mim»: wire (one undo entry), probe, dialog step, init, run (matches the analytic RC response), figure, post (tau = RC), save run');

  // 5) pause keeps the step; the banner offers to continue; the URL entry and the menu resume there; closing the tab pauses
  await ev(`document.querySelector('.gt-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
  assert.equal(await ev(`!!document.querySelector('.gt-root')`), false);
  assert.deepEqual(await ev(`(r=>[r.status,r.step])(JSON.parse(localStorage.getItem('eevl-fastsim-tour-v1')))`), ['paused', 'runs']);
  await open('', '', {clear: false});
  assert.equal(await ev(`document.querySelector('#tour-banner').hidden`), false, 'resume banner');
  assert.equal(await ev(`document.querySelector('#tour-banner-go').textContent`), 'Continuar');
  await ev(`document.querySelector('#tour-banner-go').click();true`);
  await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'resumed');
  assert.equal(await stepId(), 'runs', 'resumes at the saved step');
  await ev(`document.querySelector('.gt-x')?.click();true`);
  console.log('PASS  pause keeps the step; the banner and the menu resume there');

  if (smoke) {
    // Keep the complete desktop walkthrough, analytic RC simulation and resume checks above.
    // On a phone, verify the invitation, first target and responsive layout without repeating every scenario.
    await size(390, 844, true);
    await open('?test=1');
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'smoke: tutorial opens on phone');
    await sleep(400);
    assert.equal(await stepId(), 'welcome');
    assert.equal(await ev(`document.querySelector('.gt-pop').dataset.side`), 'sheet');
    await next();
    assert.equal(await stepId(), 'layout-left');
    const mobile = await state();
    assert.ok(mobile && !mobile.haloHidden && mobile.kind !== 'hidden', 'smoke: first mobile target visible');
    assert.ok(mobile.pop.l >= 0 && mobile.pop.t >= 0 && mobile.pop.r <= mobile.vw + 0.5 && mobile.pop.b <= mobile.vh + 0.5, 'smoke: mobile popover inside window');
    console.log('PASS  smoke: desktop walkthrough, RC result, resume, phone invitation and target');
  } else {
    // 5b) resuming in the same page goes back to the tutorial tab: the student's work and the undo history are not reloaded over
    await open('?test=1', '#tour=wiring');
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'tour opens at #tour=wiring');
    await sleep(300);
    await ev(`document.querySelector('.gt-doit').click();true`);
    await waitNote('done', 'wire done');
    const depth = await ev(`${T}.stack.undoDepth`);
    assert.equal(await ev(`${T}.doc.state.wires.length`), 4);
    await ev(`document.querySelector('.gt-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'resumed in the same page');
    await sleep(400);
    assert.equal(await stepId(), 'wiring', 'resumes at the saved step');
    assert.equal(await ev(`${T}.projectTabs.count`), 1, 'no second tutorial tab');
    assert.equal(await ev(`${T}.doc.state.wires.length`), 4, 'the student\'s wire survives the resume');
    assert.equal(await ev(`${T}.stack.undoDepth`), depth, 'the undo history survives the resume');
    // and once more
    await ev(`document.querySelector('.gt-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'resumed again');
    assert.equal(await ev(`${T}.doc.state.wires.length`), 4);
    console.log('PASS  resuming goes back to the tutorial tab: the work and the undo history are kept');

    // 5c) the path chosen in the first step is the one stored, so a resume does not load the incomplete circuit
    await open('?test=1');
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'tour opens');
    await sleep(300);
    await ev(`document.querySelector('.gt-paths input[value=view]').click();true`);
    await wait(() => ev(`${T}.doc.state.wires.length===4`), 'the view model is loaded');
    await next();
    assert.deepEqual(await ev(`(r=>[r.status,r.path])(JSON.parse(localStorage.getItem('eevl-fastsim-tour-v1')))`), ['paused', 'view'], 'the record keeps the path chosen in the app');
    await ev(`document.querySelector('.gt-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
    assert.equal(await ev(`JSON.parse(localStorage.getItem('eevl-fastsim-tour-v1')).path`), 'view');
    await open('?test=1', '', {clear: false});
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'resumed after a reload');
    await sleep(300);
    assert.equal(await ev(`${T}.doc.state.wires.length`), 4, 'the resume loads the complete circuit');
    console.log('PASS  the chosen path is stored and a resume loads that circuit');

    // 5d) «Fazer por mim» puts the wire and the probe in one undo step (the probe lives in the model, outside the document history)
    await open('?test=1', '#tour=run');
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'tour opens at #tour=run');
    await sleep(300);
    assert.equal(await ev(`${T}.doc.state.wires.length`), 3);
    await ev(`document.querySelector('.gt-doit').click();true`);
    await waitNote('done', 'simulation finished');
    assert.equal(await ev(`${T}.doc.state.wires.length`), 4);
    assert.deepEqual(await ev(`${T}.model.probes.map(p=>p.name)`), ['vc']);
    await ev(`${T}.stack.undo();true`);
    assert.equal(await ev(`${T}.doc.state.wires.length`), 3, 'undo takes the wire back');
    assert.deepEqual(await ev(`${T}.model.probes.map(p=>p.name)`), [], 'undo takes the probe back with it');
    await ev(`${T}.stack.redo();true`);
    assert.equal(await ev(`${T}.doc.state.wires.length`), 4);
    assert.deepEqual(await ev(`${T}.model.probes.map(p=>p.name)`), ['vc'], 'redo puts the probe back');
    console.log('PASS  undo and redo of the completed circuit carry the probe');

    // 6) the tour never touches the user's own tab: a project with content stays as it was, the tutorial opens beside it
    await open('?test=1');
    await ev(`${T}.openExample('rl-pi');true`);
    await wait(() => ev(`${T}.doc.state.components.length>0`), 'example open');
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
    await wait(() => ev(`!!document.querySelector('.gt-pop') && ${T}.projectTabs.activeName==='Tutorial'`), 'tour in its own tab');
    assert.equal(await ev(`${T}.projectTabs.count`), 2, 'the example tab is still there');
    console.log('PASS  the tutorial opens in a new tab and leaves the open project alone');

    // 7) phone (390x844): the same 21 steps, sheet above the bottom tab bar, views switched by the adapter
    await size(390, 844, true);
    await open('?test=1');
    await ev(`document.querySelector('#ce-menu-btn').click();true`);
    await wait(() => ev(`document.querySelector('#ce-menu').classList.contains('is-open')`), 'menu open');
    assert.equal(await ev(`getComputedStyle(document.querySelector('#menu-tour')).display!=='none'`), true, 'the entry is in the phone menu');
    await ev(`document.querySelector('#menu-tour').click();true`);
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'tour opens on the phone');
    await sleep(400);
    assert.equal(await ev(`document.querySelector('.gt-pop').dataset.side`), 'sheet');
    await walk('phone', STEPS);
    assert.ok(await ev(`document.querySelector('.gt-root').classList.contains('gt-phone')`));
    // the actions work on the phone too (views switch by themselves)
    await open('?test=1', '#tour=wiring');
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'phone tour at wiring');
    await sleep(300);
    await ev(`document.querySelector('.gt-doit').click();true`);
    await waitNote('done', 'phone: wire done');
    await next();
    await ev(`document.querySelector('.gt-doit').click();true`);
    await waitNote('done', 'phone: probe done');
    for (let i = 0; i < 2; i++) await next();   // simtype, init
    await next();
    assert.equal(await stepId(), 'run');
    await ev(`document.querySelector('.gt-doit').click();true`);
    await waitNote('done', 'phone: simulation finished');
    const pv = await ev(`(()=>{const r=window.__fastSimLastResult;const k=r.t.length-1;return {t:r.t[k],v:r.signals.vc[k]}})()`);
    assert.ok(Math.abs(pv.v - 5 * (1 - Math.exp(-pv.t / 1e-3))) < 1e-6, 'phone: same result as the analytic RC response');
    await next();
    assert.equal(await ev(`document.querySelector('#ce-layout').dataset.panel`), 'ws', 'workspace step shows the Workspace view');
    console.log('PASS  phone: «Fazer por mim» builds, runs and the views follow');
    // the phone simulation jumps to the Workspace by itself: the step that needs the scripts panel gets it back (post opened without a result)
    await open('?test=1', '#tour=post');
    await wait(async () => (await stepId()) === 'post', 'phone tour at post (it runs the simulation first)');
    await sleep(400);
    assert.equal(await stepId(), 'post');
    assert.equal(await ev(`${T}.mobile.isPhone()`), true);
    assert.equal(await ev(`${T}.runSimulation ? !!window.__fastSimLastResult : false`), true, 'the step ran the simulation by itself');
    assert.notEqual(await ev(`document.querySelector('#ce-layout').dataset.panel`), 'ws', 'the scripts panel is back after the automatic simulation');
    const postState = await state();
    assert.equal(postState.haloHidden, false, 'phone: the highlighted scripts control is visible');
    assert.notEqual(postState.kind, 'hidden');
    await ev(`document.querySelector('.gt-doit').click();true`);
    await waitNote('done', 'phone: post script ran');
    console.log('PASS  phone: after the automatic simulation the scripts panel of the step is restored');

    await open('', '', {clear: true});
    assert.equal(await ev(`document.querySelector('#tour-banner').hidden`), false, 'phone: the banner is offered');
    await shot('phone-banner');
    console.log('PASS  phone: invitation and menu entry');

    // 8) languages: English and Spanish texts, rendered with the app's own control names; switching language mid-step keeps the step
    await size(1366, 800);
    for (const [lang, title, menu] of [['en', 'Welcome to FastSim', 'Start here'], ['es', 'Bienvenido a FastSim', 'Empiece aquí']]) {
      await page.navigate(`${APP}?test=1`);
      await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'ready');
      await ev(`localStorage.setItem('eevl-language',${JSON.stringify(lang)});localStorage.removeItem('eevl-fastsim-tour-v1');true`);
      await page.navigate(`${APP}?test=1`);
      await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'ready');
      assert.equal(await ev(`document.querySelector('#menu-tour').textContent`), menu, `${lang}: menu entry`);
      await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
      await wait(() => ev(`!!document.querySelector('.gt-pop')`), `${lang}: tour opens`);
      assert.equal(await ev(`document.querySelector('.gt-title').textContent`), title);
      assert.ok(!(await ev(`document.querySelector('.gt-pop').textContent`)).includes('Bem-vindo'), `${lang}: no Portuguese`);
      if (lang === 'en') {
        await ev(`document.querySelector('.gt-next').click();true`);
        await wait(() => ev(`document.querySelector('.gt-title').textContent!==${JSON.stringify(title)}`), 'step 2');
        await ev(`(s=>{s.value='es';s.dispatchEvent(new Event('change',{bubbles:true}))})(document.querySelector('#language'));true`);
        await wait(() => ev(`document.querySelector('.gt-title').textContent==='Carpeta, componentes y scripts'`), 'language switch re-renders the current step');
        assert.equal(await stepId(), 'layout-left', 'same step after the switch');
      }
    }
    console.log('PASS  en and es: the tutorial reads in the app language; switching language keeps the step');

    // 9) other phone sizes (compact, large, landscape) and a rotation in the middle of the tutorial
    for (const [w, h] of [[360, 800], [412, 915], [844, 390]]) {
      await size(w, h, true);
      await open('?test=1');
      await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
      await wait(() => ev(`!!document.querySelector('.gt-pop')`), `tour opens at ${w}x${h}`);
      await sleep(400);
      await walk(`${w}x${h}`, STEPS);
      console.log(`PASS  ${w}x${h}: the 21 steps keep target, halo and popover inside the window`);
    }
    await size(390, 844, true);
    await open('?test=1', '#tour=variants');
    await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'tour opens before the rotation');
    await sleep(500);
    const before = await stepId();
    for (const [w, h] of [[844, 390], [390, 844], [360, 800]]) {
      await size(w, h, true);
      await sleep(600);
      assert.equal(await stepId(), before, `${w}x${h}: same step after rotating`);
      const r = await state();
      assert.ok(r && r.pop.l >= 0 && r.pop.t >= 0 && r.pop.r <= r.vw + 0.5 && r.pop.b <= r.vh + 0.5, `${w}x${h}: popover inside the window ${JSON.stringify(r?.pop)}`);
      assert.equal(r.haloHidden, false, `${w}x${h}: halo still on the target`);
      assert.notEqual(r.kind, 'hidden', `${w}x${h}: target still visible`);
    }
    console.log('PASS  rotating the phone in the middle of the tutorial keeps the step, the halo and the popover in the window');

    // a group the user hid from the palette: shown for the step that needs it, hidden again when the tutorial closes, and the choice is not touched
    {
      const KEY = 'eevl-fast-sim-hidden-groups', group = `document.querySelector('.ce-pal[data-type="wire-probe"]').closest('.fs-cat')`, saved = () => ev(`localStorage.getItem('${KEY}')`);
      await size(1366, 800); await open('?test=1');
      const id = await ev(`${group}.dataset.cat`), value = JSON.stringify([id]);
      await ev(`localStorage.setItem('${KEY}',${JSON.stringify(value)});true`); await open('?test=1');
      assert.equal(await ev(`${group}.hidden`), true, 'hidden before the tutorial');
      await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('#menu-tour').click();true`);
      await wait(() => ev(`!!document.querySelector('.gt-pop')`), 'tour opens'); await sleep(300);
      for (let i = 0; i < 12 && (await stepId()) !== 'probe'; i++) await next();
      assert.equal(await stepId(), 'probe'); await sleep(200);
      assert.equal(await ev(`${group}.hidden`), false, 'shown during its step');
      assert.equal(await ev(`document.querySelector('.ce-pal[data-type="wire-probe"]').getBoundingClientRect().height>0`), true, 'the target is on the screen');
      await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`); await wait(() => ev(`!document.querySelector('.gt-root')`), 'closed');
      assert.equal(await ev(`${group}.hidden`), true, 'hidden again when it closes'); assert.equal(await saved(), value, 'the choice was not written over');
      await open('?test=1', '', {clear: false}); assert.equal(await ev(`${group}.hidden`), true, 'and after a reload'); assert.equal(await saved(), value);
      await ev(`localStorage.removeItem('${KEY}');true`);
      console.log('PASS  a group hidden from the palette shows when a step needs it and goes back when the tutorial closes');
    }

  }

  assert.deepEqual(runtimeErrors, [], `no console errors or CSP violations:\n${runtimeErrors.join('\n')}`);
  console.log('PASS  no console errors');
} finally {
  await page.close();
}
