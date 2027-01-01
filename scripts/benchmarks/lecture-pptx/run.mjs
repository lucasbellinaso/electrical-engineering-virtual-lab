// The import trial of PPTX: six libraries in the real browser, under the policy of the Lecture editor. See docs/EEVL-LECTURE-PPTX.md.
// node run.mjs <bundles> <files of corpus.py> [<public presentations> <truth.json>]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { launchPage } from '../../lib/browser-page.mjs';
import { common } from './compare.mjs';
import { closedNetwork, proveTrap } from './net.mjs';
import { editorPolicy, here, serve } from './server.mjs';

const [libs, own, corpus, truthFile] = process.argv.slice(2), NAMES = (process.env.LIBS ?? 'pptx2html,pptxjs,ppt-parser,pptx-renderer,pptx-to-html,pptx-viewer').split(',');
const LIMIT = 20000, expected = JSON.parse(readFileSync(`${own}/expected.json`, 'utf8')), policy = await editorPolicy(), results = {};
const HOSTILE = ['externa', 'html', 'estilo', 'svg', 'entidades', 'xml', 'fundo', 'bomba', 'ciclo', 'cortado', 'nada'].map(name => `mau-${name}`);
const net = await closedNetwork(); await proveTrap(launchPage, serve, net);
const server = await serve([['/libs/', libs], ['/own/', own], ...(corpus ? [['/corpus/', corpus]] : [])], policy);

/** One page, that starts again when a file holds it for too long. */
async function open() {
  const page = await launchPage({ args: net.args });
  await page.cdp('Page.navigate', { url: server.url });
  await page.wait(() => page.ev('window.ready'), 'page');
  return { ...page, run: (expression, limit = LIMIT) => Promise.race([page.ev(expression).catch(error => ({ error: String(error).replace(/\s+/g, ' ').slice(0, 160) })), new Promise(done => setTimeout(done, limit, { error: 'tempo' }))]) };
}
const memory = page => page.cdp('Performance.enable').then(() => page.cdp('Performance.getMetrics')).then(({ metrics }) => metrics.find(({ name }) => name === 'JSHeapTotalSize').value / 2 ** 20);

for (const name of NAMES) {
  let page = await open();
  const own$ = results[name] = { facts: {}, hostile: {} };
  for (const deck of Object.keys(expected)) own$.facts[deck] = (await page.run(`trial('${name}', '/own/${deck}.pptx', ${JSON.stringify(expected[deck])})`)).facts ?? {};
  own$.worker = await page.run(`apart('${name}', '/own/aula-4x3.pptx')`);
  for (const file of HOSTILE) {
    await page.close(); page = await open();
    const before = server.asked.length, out = net.asked.length, started = Date.now(), { error, slides, text } = await page.run(`trial('${name}', '/own/${file}.pptx')`);
    const heap = error === 'tempo' ? null : Math.round(await memory(page)), blocked = page.runtimeErrors.filter(line => /Refused|violates/i.test(line)).length;
    own$.hostile[file] = { ...(error ? { error } : { slides, long: text.length }), ms: Date.now() - started, heap, blocked, ran: error === 'tempo' ? null : await page.run('window.__mau === 1'), asked: server.asked.slice(before).filter(path => !/^\/(own|libs|favicon\.ico)/.test(path)), network: net.since(out) };
  }
  if (corpus) {
    await page.close(); page = await open();
    const truth = JSON.parse(readFileSync(truthFile, 'utf8')), sum = own$.corpus = { files: 0, opened: 0, wrongCount: 0, letters: 0, found: 0, pictures: 0, seen: 0, times: [], failures: {} };
    for (const [file, wanted] of Object.entries(truth)) {
      if (wanted.error) continue;
      sum.files += 1; sum.letters += wanted.text.length; sum.pictures += wanted.pictures;
      const got = await page.run(`trial('${name}', ${JSON.stringify(`/corpus/${encodeURI(file)}`)})`);
      if (got.error) { sum.failures[file] = got.error; if (got.error === 'tempo') { await page.close(); page = await open(); } continue; }
      sum.opened += 1; if (got.slides !== wanted.slides) sum.wrongCount += 1;
      sum.found += common(wanted.text, got.text.replace(/\s+/g, '')); sum.seen += Math.min(got.images, wanted.pictures); sum.times.push(got.ms);
    }
    sum.times.sort((a, b) => a - b); const at = part => Math.round(sum.times[Math.floor(sum.times.length * part)] ?? 0);
    sum.ms = { half: at(.5), most: at(.95), worst: at(.9999) }; delete sum.times;
  }
  await page.close();
  console.log(name, Object.values(own$.facts['aula-4x3']).filter(Boolean).length, own$.corpus ? `${own$.corpus.opened}/${own$.corpus.files} abertas, texto ${(own$.corpus.found / own$.corpus.letters * 100).toFixed(1)} %, imagens ${(own$.corpus.seen / own$.corpus.pictures * 100).toFixed(1)} %, ${JSON.stringify(own$.corpus.ms)}` : '');
}
server.close(); net.close();
mkdirSync(`${here}work`, { recursive: true }); writeFileSync(`${here}work/results.json`, JSON.stringify(results, null, 1));
