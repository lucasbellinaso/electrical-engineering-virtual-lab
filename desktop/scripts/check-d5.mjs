// Check of EEVL Desktop D5: the other priority applications installed with FastSim, in the real Electron runtime, with a
// fresh profile and no network. Each opens from the package and does a known small case:
//   EEVL Scripts   a script runs (translator, Worker) and prints its answer
//   SisoApp        a plant through its API gives the gain margin, crossover and final value known analytically
//   MRAC Design    a run finishes and its results are exported
//   EEVL Lecture   the example lesson opens, an equation is drawn (KaTeX and its fonts) and the lesson is presented;
//                  FastSim simulates inside a slide frame and Scripts opens inside another
// and nothing outside the package is asked for. Usage:
//   node desktop/scripts/build-package.mjs fast-sim script-studio siso-design mrac-design lecture
//   xvfb-run -a node desktop/scripts/check-d5.mjs [--expect-no-network]
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {attachPage, defaultPackage, launch, networkReachable, readReport, repo, sleep} from './lib/harness.mjs';

const expectNoNetwork = process.argv.includes('--expect-no-network');
const results = [];
const pass = (name, detail = '') => { results.push({name, ok: true, detail}); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-d5-'));
const manifest = JSON.parse(await readFile(join(defaultPackage, 'eevl-package.json'), 'utf8'));
const installed = (manifest.apps ?? [{id: manifest.app}]).map(a => a.id);
const wanted = ['fast-sim', 'script-studio', 'siso-design', 'mrac-design', 'lecture'];
const summary = {date: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, installed, checks: results, apps: {}};
// The web has this one too (the same page in Chromium over http, 01/01/2027, reports experiments/lecture-l2/presentation.js:19):
// the Lecture presentation inserts an inline style. Chromium names only the scheme as the source under eevl:, hence the key.
// Kept out of the desktop verdict and listed in docs/EEVL-DESKTOP-D5.md so it is fixed in the web application.
const KNOWN_WEB_VIOLATIONS = new Set(['style-src-elem inline eevl:19']);
let app;
try {
  for (const id of wanted) assert.ok(installed.includes(id), `${id} is not in the package: node desktop/scripts/build-package.mjs ${wanted.join(' ')}`);
  summary.network = (await networkReachable()) ? 'reachable' : 'unreachable';
  if (expectNoNetwork) assert.equal(summary.network, 'unreachable', 'the machine can still reach the internet: run inside `unshare -n`');
  const reportFile = join(work, 'report.jsonl');
  await writeFile(reportFile, '');
  app = launch({profile: join(work, 'profile'), reportFile});
  const page = await attachPage(app, url => url === 'eevl://local/index.html', 'Launcher');
  const {ev, wait, navigate, send, errors} = page;
  await send('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light')}catch{};addEventListener('securitypolicyviolation',e=>{(window.__csp||(window.__csp=[])).push(e.violatedDirective+' '+e.blockedURI+' '+String(e.sourceFile).replace(/^.*\\/experiments\\//,'experiments/')+':'+e.lineNumber)})"});
  await wait(`document.querySelectorAll('.sim-card[data-desktop-state=local]').length===${wanted.filter(id => id !== 'lecture').length}`, 'Launcher with the installed applications');
  pass('Launcher shows the installed applications', installed.join(', '));
  const timed = async (id, fn) => {
    errors.length = 0;
    const t0 = performance.now();
    const detail = await fn();
    const csp = (await ev('window.__csp||[]').catch(() => [])).filter(v => !KNOWN_WEB_VIOLATIONS.has(v));
    assert.deepEqual(csp, [], `${id}: CSP violations`);
    assert.deepEqual(errors, [], `${id}: runtime errors`);
    summary.apps[id] = {ms: Math.round(performance.now() - t0), detail};
    pass(id, `${detail} (${summary.apps[id].ms} ms)`);
  };

  await timed('EEVL Scripts', async () => {
    const SH = "document.getElementById('cm-host').shadowRoot";
    await navigate('eevl://local/experiments/scripts/index.html');
    await wait(`document.body.dataset.ready==='1' && !!(${SH} && ${SH}.querySelector('.cm-editor'))`, 'Scripts ready', 60000);
    await ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js');const view=EditorView.findFromDOM(${SH}.querySelector('.cm-editor'));view.dispatch({changes:{from:0,to:view.state.doc.length,insert:'x = [1 2 3];\\ny = sum(x.^2)'}});return true})()`);
    await ev("document.getElementById('console').textContent='';document.getElementById('run').click();true");
    await wait("!document.getElementById('run').disabled && /y\\s*=\\s*14/.test(document.getElementById('console').textContent)", 'script answer', 60000);
    return 'y = sum([1 2 3].^2) printed 14';
  });

  await timed('SisoApp', async () => {
    await navigate('eevl://local/simulators/control-systems/siso/index.html');
    await wait('!!window.siso', 'SisoApp API', 30000);
    const r = await ev("(()=>{window.siso.setPlant({num:'1',den:'(s + 1)^3'});window.siso.setGain(1);const r=window.siso.getResults();return JSON.parse(JSON.stringify(r))})()");
    // The default controller is a PI K (s+1)/s; with the plant 1/(s+1)^3 and K = 1, L(s) = 1/(s (s+1)^2). The phase is -180 degrees at w = 1,
    // where |L| = 1/2: a gain margin of 20 log10(2) dB. Type 1 with Kv = 1, so the step settles at 1.
    assert.equal(r.ok, true);
    assert.deepEqual(r.controller.den, [1, 0], 'the default PI controller');
    assert.equal(r.stability, 'stable');
    assert.ok(Math.abs(r.margins.phaseCrossover - 1) < 0.005, `phase crossover ${r.margins.phaseCrossover}`);
    assert.ok(Math.abs(r.margins.gainDb - 20 * Math.log10(2)) < 0.05, `gain margin ${r.margins.gainDb} dB`);
    assert.ok(Math.abs(r.steadyState.kv - 1) < 1e-9, `Kv ${r.steadyState.kv}`);
    assert.ok(Math.abs(r.step.finalValue - 1) < 0.01, `final value ${r.step.finalValue}`);
    summary.apps.siso = {gainMarginDb: r.margins.gainDb, phaseCrossover: r.margins.phaseCrossover, finalValue: r.step.finalValue};
    return `plant 1/(s+1)^3 with the default PI and K = 1: gain margin ${r.margins.gainDb.toFixed(2)} dB at ${r.margins.phaseCrossover.toFixed(3)} rad/s (exact 6.02 at 1), step settles at ${r.step.finalValue.toFixed(3)}`;
  });

  await timed('MRAC Design', async () => {
    await navigate('eevl://local/simulators/control-systems/mrac-design/index.html');
    await wait("!document.getElementById('run').disabled", 'MRAC ready', 30000);
    await ev("document.getElementById('run').click();true");
    await wait("!document.getElementById('csv').disabled", 'MRAC run', 90000);
    return 'default run finished, export enabled';
  });

  await timed('EEVL Lecture', async () => {
    await navigate('eevl://local/experiments/lecture-l2/index.html?example=sistemas-arquivos');
    await wait("document.querySelectorAll('#slide-list li').length===3", 'example lesson', 60000);
    const drawn = await ev(`(async()=>{const {createLectureMath}=await import('../../assets/js/lecture/math.js');const r=await createLectureMath(document).request({latex:'v(t) = V_0 e^{-t/\\\\tau}',mode:'display'});return !!r.svg&&r.svg.includes('<svg')&&!r.error})()`);
    assert.equal(drawn, true, 'equation');
    await ev("document.getElementById('present').click();true");
    await wait("document.getElementById('presentation').open && !!document.querySelector('#presentation iframe').contentDocument.querySelector('main section:not([hidden])')", 'presentation', 30000);
    // FastSim and Scripts inside the lesson, as a slide holds them (frames of the same origin, the start message of
    // assets/js/lesson-start.js): FastSim simulates in its frame, Scripts says it is ready.
    const model = await readFile(resolve(repo, 'experiments/fast-sim/examples/anti-windup.evlm'), 'utf8');
    await ev(`(()=>{window.__said=[];addEventListener('message',e=>__said.push({from:[...document.querySelectorAll('iframe[data-check]')].find(f=>f.contentWindow===e.source)?.dataset.check,type:e.data?.type}));
      for(const [id,src] of [['fast','../fast-sim/index.html?lesson=1&part=circuit&lang=en&test=1'],['scripts','../scripts/index.html?lesson=1&lang=en']]){const f=document.createElement('iframe');f.dataset.check=id;f.style.cssText='width:700px;height:380px';f.src=src;document.body.append(f)}return true})()`);
    await wait("__said.some(m=>m.from==='fast'&&m.type==='eevl-lesson-ready')", 'FastSim ready in the lesson', 60000);
    await ev(`document.querySelector('iframe[data-check=fast]').contentWindow.postMessage({type:'eevl-lesson-start',state:{version:1,app:'fast-sim',model:${JSON.stringify(model)}}},'*');true`);
    const inFast = "document.querySelector('iframe[data-check=fast]').contentWindow";
    await wait(`${inFast}.__fastSimTest?.doc.state.components.length>0`, 'model in the slide', 30000);
    await ev(`${inFast}.__fastSimLastResult=null;${inFast}.__fastSimTest.runSimulation();true`);
    await wait(`!!${inFast}.__fastSimLastResult`, 'simulation in the slide', 60000);
    const points = await ev(`${inFast}.__fastSimLastResult.t.length`);
    assert.ok(points > 10, `points in the slide: ${points}`);
    await wait("__said.some(m=>m.from==='scripts'&&m.type==='eevl-lesson-ready')", 'Scripts ready in the lesson', 60000);
    return `example lesson, equation with KaTeX fonts, presentation; FastSim simulates in a slide (anti-windup example, ${points} points) and Scripts opens in a slide`;
  });

  await sleep(2500);
  const events = await readReport(reportFile);
  summary.misses = [...new Set(events.filter(e => e.type === 'miss').map(e => e.path ?? e.url))];
  summary.blocked = [...new Set(events.filter(e => e.type === 'blocked').map(e => e.url))];
  const metrics = events.filter(e => e.type === 'metrics').at(-1);
  summary.memoryMiB = metrics ? Math.round(metrics.peakKB / 1024) : null;
  summary.packageMiB = +(manifest.files.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(1);
  assert.deepEqual(summary.misses, [], 'files the applications asked for that the package lacks');
  assert.deepEqual(summary.blocked, [], 'requests to the network');
  pass('nothing outside the package was needed', `${manifest.files.length} files, ${summary.packageMiB} MiB for the five applications`);

  // Unsaved changes: the page that asks before leaving gets the question; answered "stay" it stays, "leave" it goes.
  // The checks answer through EEVL_DESKTOP_UNLOAD (honoured only in report mode); a person gets the system dialog.
  const unloadCase = async (answer, name) => {
    const file = join(work, `${name}.jsonl`);
    await writeFile(file, '');
    // A runtime answering "stay" refuses to quit while a page asks (that is the point), so it is stopped hard.
    app.child.kill('SIGKILL'); await app.exited;
    app = launch({profile: join(work, `profile-${name}`), reportFile: file, unload: answer, extra: ['--eevl-app=fast-sim']});
    const fast = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/index.html'), `FastSim (${answer})`);
    await fast.wait("document.documentElement.dataset.ready==='1'", 'FastSim ready', 60000);
    await fast.ev("window.addEventListener('beforeunload',e=>{e.preventDefault();e.returnValue=''});document.body.click();true");
    await fast.ev("setTimeout(()=>{location.href='help.html'},0);true");
    await sleep(1500);
    const url = (await app.cdp.send('Target.getTargets')).targetInfos.find(t => t.targetId === fast.target.targetId)?.url ?? '';
    const asked = (await readReport(file)).filter(e => e.type === 'unload-question');
    return {url, asked};
  };
  const stay = await unloadCase('stay', 'unload-stay');
  assert.deepEqual(stay.asked.map(e => e.leave), [false], 'asked once, answered stay');
  assert.match(stay.url, /fast-sim\/index\.html/, 'the page stayed');
  const leave = await unloadCase('leave', 'unload-leave');
  assert.deepEqual(leave.asked.map(e => e.leave), [true], 'asked once, answered leave');
  assert.match(leave.url, /fast-sim\/help\.html/, 'the page left');
  pass('unsaved changes question', 'answered stay, FastSim stayed; answered leave, it went to the help page');
  summary.ok = true;
} catch (error) {
  summary.ok = false;
  summary.error = String(error?.stack || error);
  const events = await readReport(join(work, 'report.jsonl')).catch(() => []);
  summary.misses = [...new Set(events.filter(e => e.type === 'miss').map(e => e.path ?? e.url))];
  summary.blocked = [...new Set(events.filter(e => e.type === 'blocked').map(e => e.url))];
  if (app) summary.log = app.log().slice(-4000);
  console.error(`FAIL  ${error?.message || error}`);
  if (summary.misses.length) console.error(`      missing: ${summary.misses.join(', ')}`);
  if (summary.blocked.length) console.error(`      network: ${summary.blocked.join(', ')}`);
  process.exitCode = 1;
} finally {
  if (app) { app.child.kill(); await app.exited; }
  await mkdir(resolve(repo, 'artifacts/desktop'), {recursive: true});
  await writeFile(resolve(repo, 'artifacts/desktop/d5-report.json'), JSON.stringify(summary, null, 2) + '\n');
  await rm(work, {recursive: true, force: true}).catch(() => {});
  if (summary.ok) console.log('\nD5: ok. Report: artifacts/desktop/d5-report.json');
}
