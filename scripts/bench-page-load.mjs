// Page-load measurement of FastSim and EEVL Spice (docs/BIBLIOTECAS-COMPONENTES.md, PR 0): what a page transfers, when its palette and the
// page are ready, and what the palette and the type registry cost. The pages are not changed: everything is observed from outside.
//   CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/bench-page-load.mjs [--runs=20] [--cpu=1] [--libraries=0] [--json=<file>]
// --cpu=4 slows the processor four times (a phone); --libraries=N installs N libraries of 20 components before measuring FastSim.
// Every load has an empty HTTP cache and no service worker; the server is local, so the times hold no network delay.
import {readFile, writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {cpus} from 'node:os';
import {fileURLToPath} from 'node:url';
import {launchPage, sleep} from './lib/browser-page.mjs';

const opt = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const runs = Number(opt('runs', 20)), cpu = Number(opt('cpu', 1)), libraries = Number(opt('libraries', 0)), out = opt('json', '');
const root = new URL('../', import.meta.url);
const PAGES = [{app: 'fast-sim', url: '/experiments/fast-sim/index.html'}, {app: 'circuit-editor', url: '/experiments/circuit-editor/index.html'}];
const quantile = (v, q) => { const s = [...v].sort((a, b) => a - b), i = (s.length - 1) * q, a = Math.floor(i); return s[a] + (s[Math.min(a + 1, s.length - 1)] - s[a]) * (i - a); };
/** A missing measure stops the run and says where: a renamed selector or function must not become null or 0 in the report. */
const measured = (value, what, app, run) => { if (!Number.isFinite(value) || value <= 0) throw new Error(`${app}, load ${run + 1}: ${what} was not measured (${value}); has the page changed?`); return value; };
const stats = (v) => ({median: Math.round(quantile(v, 0.5) * 10) / 10, p95: Math.round(quantile(v, 0.95) * 10) / 10});

const page = await launchPage();
const {ev, wait, cdp} = page;
const result = {date: new Date().toISOString().slice(0, 10), node: process.version, cpu: cpus()[0]?.model ?? '?', cores: cpus().length, slowdown: cpu, runs, libraries, browser: (await cdp('Browser.getVersion')).product, pages: {}};
try {
  await page.size(1366, 850);
  await cdp('Network.enable'); await cdp('Network.setCacheDisabled', {cacheDisabled: true}); await cdp('Network.setBypassServiceWorker', {bypass: true});
  // the observer runs before the page: the first palette button and data-ready, in ms from the start of the navigation
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `performance.setResourceTimingBufferSize(2000);window.__load={};new MutationObserver(()=>{const l=window.__load;
    if(!l.palette&&document.querySelector('#palette .ce-pal'))l.palette=performance.now();
    if(!l.ready&&document.documentElement?.dataset.ready==='1')l.ready=performance.now();}).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['data-ready']})`});
  const load = async (url) => { await page.navigate('/data/categories.json'); await sleep(50); await page.navigate(url); await wait(() => ev('window.__load?.ready'), 'page ready', 60000); };
  if (libraries) {
    await load(PAGES[0].url);
    await ev(`(async()=>{const {createLibraryStore}=await import('/assets/js/component-library/store.js');const s=createLibraryStore();
      for(let i=0;i<${libraries};i++){let t="evlib 1\\nlibrary l"+i+"\\n  id = 'bench.l"+i+"'\\n  version = '1.0.0'\\n";
        for(let k=0;k<20;k++)t+="  model c"+k+"\\n    ports\\n      p = electrical()\\n      n = electrical()\\n    end\\n    netlist\\n      R1 = resistor(p=p, n=m, R=10)\\n      L1 = inductor(p=m, n=n, L=1e-3)\\n    end\\n  end\\n";
        await s.change('bench.l'+i,()=>({text:t+'end\\n',enabled:true,order:i}));}return true})()`);
  }
  await cdp('Emulation.setCPUThrottlingRate', {rate: cpu});
  for (const {app, url} of PAGES) {
    const palette = [], ready = [], build = [], registry = [];
    await load(url);   // the first load warms the disk and is not counted
    const files = await ev(`performance.getEntriesByType('resource').map(e=>new URL(e.name)).filter(u=>u.origin===location.origin).map(u=>u.pathname)`);
    let raw = 0, gzip = 0, js = 0;
    for (const f of new Set([url, ...files])) { const b = await readFile(fileURLToPath(new URL(`.${decodeURIComponent(f)}`, root))).catch(() => null); if (!b) continue; raw += b.length; gzip += gzipSync(b).length; if (/\.m?js$/.test(f)) js += b.length; }
    for (let i = 0; i < runs; i++) { await load(url); const l = await ev('window.__load'); palette.push(measured(l.palette, 'the first palette button', app, i)); ready.push(measured(l.ready, 'data-ready', app, i)); }
    // the profiler slows the page, so its loads are apart from the timed ones; the time is what passes between the samples under the function
    await cdp('Profiler.enable'); await cdp('Profiler.setSamplingInterval', {interval: 200});
    for (let i = 0; i < Math.min(runs, 10); i++) {
      await cdp('Profiler.start'); await load(url); await sleep(100);
      const {profile} = await cdp('Profiler.stop'), parent = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
      for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
      const under = (name) => { const memo = new Map(), has = (id) => { if (id === undefined) return false; if (memo.has(id)) return memo.get(id); const r = byId.get(id).callFrame.functionName === name || has(parent.get(id)); memo.set(id, r); return r; };
        return profile.samples.reduce((t, id, k) => t + (has(id) ? profile.timeDeltas[k] : 0), 0) / 1000; };
      build.push(measured(under('buildPalette'), 'buildPalette', app, i));
      const reg = app === 'fast-sim' ? 'createFastSimRegistry' : 'createRegistry'; registry.push(measured(under(reg), reg, app, i));
    }
    await cdp('Profiler.disable');
    result.pages[app] = {files: new Set([url, ...files]).size, bytes: raw, gzipBytes: gzip, jsBytes: js, paletteMs: stats(palette), readyMs: stats(ready), buildPaletteMs: stats(build), registryMs: stats(registry)};
  }
} finally { await page.close(); }
console.log(JSON.stringify(result, null, 1));
if (out) await writeFile(out, JSON.stringify(result, null, 1) + '\n');
