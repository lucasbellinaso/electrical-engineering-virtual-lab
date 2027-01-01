// From files to lessons, in the real browser and in a Worker, under the policy of the Lecture editor: is the lesson accepted, is the content the same, and how much of it is edited there?
// node lesson.mjs <folder with lesson.js> <folder of files> <truth.json of that folder> <name of the result>
// The merit of the library (XML → model) and the one of the adapter (model → lesson) are measured apart, slide by slide.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchPage } from '../../lib/browser-page.mjs';
import { clean, common, compared, origins, unpaired } from './compare.mjs';
import { closedNetwork, proveTrap } from './net.mjs';
import { editorPolicy, here, serve } from './server.mjs';

const [libs, folder, truthFile, name] = process.argv.slice(2), LIMIT = 20000, truth = JSON.parse(readFileSync(truthFile, 'utf8')), own = name === 'proprias';
const files = Object.keys(truth).filter(file => own || !truth[file].error), net = await closedNetwork(); await proveTrap(launchPage, serve, net);
const server = await serve([['/libs/', libs], ['/files/', folder]], await editorPolicy()), page = await launchPage({ args: net.args }), out = [], start = net.asked.length;
await page.cdp('Page.navigate', { url: server.url }); await page.wait(() => page.ev('window.ready'), 'page');
await page.ev(`(async () => {
  const [{ parseLectureHtml }, { serializeLecture, validateLecture }] = await Promise.all(['html', 'document'].map(file => import('/repo/assets/js/lecture/' + file + '.js')));
  window.blocked = []; addEventListener('securitypolicyviolation', ({ blockedURI, effectiveDirective }) => blocked.push(effectiveDirective + ' ' + blockedURI));
  const hash = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  window.lesson = async (path, title) => {
    const bytes = await (await fetch(path)).arrayBuffer(), worker = new Worker('/lesson-worker.js', { type: 'module' });
    const got = await new Promise(done => { worker.onmessage = ({ data }) => done(data); worker.onerror = ({ message }) => done({ error: message || 'worker' }); setTimeout(done, ${LIMIT}, { error: 'tempo' }); worker.postMessage({ bytes, title }, [bytes]); });
    worker.terminate(); if (got.error) return got;
    const begin = performance.now(); let refused = null, saved = '';
    try { const model = parseLectureHtml(got.html, document); validateLecture(model); saved = serializeLecture(model); if (serializeLecture(parseLectureHtml(saved, document)) !== saved) refused = 'não volta igual'; } catch (error) { refused = [error.code, error.path, error.message].join(' ').slice(0, 300); }
    const check = performance.now() - begin, read = new DOMParser().parseFromString(saved || got.html, 'text/html'), count = selector => read.querySelectorAll(selector).length, drawings = count('main img[src^="data:image/svg"]'), slides = [...read.querySelectorAll('main > section')];
    const shown = slides.map(slide => [...slide.querySelectorAll('h2:not([hidden]), [data-role="text"], [data-shape], td, th')].map(item => { const copy = item.cloneNode(true); for (const other of copy.querySelectorAll('code')) other.remove(); return copy.textContent; }));
    const pictures = await Promise.all(slides.map(slide => Promise.all([...slide.querySelectorAll('img')].map(image => /^data:image\\/[^,]*;base64,/.test(image.getAttribute('src')) ? hash(Uint8Array.from(atob(image.getAttribute('src').split(',')[1]), letter => letter.charCodeAt(0))) : 'outra'))));
    return { ms: got.ms, check, report: got.report, refused, html: got.html, size: (saved || got.html).length, model: got.model, shown, pictures, blocked: [...got.blocked, ...blocked.splice(0)], ran: got.ran || window.__mau === 1,
      counts: { textos: count('[data-role="text"]'), 'títulos': count('main h2:not([hidden])'), formas: count('[data-shape]:not([data-shape="line"], [data-shape="arrow"])'), linhas: count('[data-shape="line"], [data-shape="arrow"]'), tabelas: count('main table'), imagens: count('main img') - drawings, desenhos: drawings, 'equações': count('code[data-math]') } };
  };
})()`);
mkdirSync(`${here}work`, { recursive: true });
const VECTOR = new Set(['emf', 'wmf', 'svg', 'tif', 'tiff', 'bmp', 'pict', 'pct', 'wdp', 'emz', 'wmz']);
for (const file of files) {
  const before = net.asked.length, got = await page.ev(`lesson(${JSON.stringify(`/files/${encodeURI(file)}`)}, 'Aula')`).catch(error => ({ error: String(error).slice(0, 200) }));
  const { html, model, shown, pictures, ...item } = got, wanted = truth[file];
  item.network = net.since(before);
  if (html && own) writeFileSync(join(here, 'work', file.replace(/\.pptx$/, '.html')), html);
  if (model) {
    const flat = list => list.map(slide => slide.map(clean).filter(Boolean)), from = flat(model.map(slide => slide.map(lines => lines.join('')))), to = flat(shown), whole = slide => slide.join('');
    item.slides = model.length;
    item.adapter = { objects: from.flat().length, pairs: from.map((slide, index) => [whole(slide), whole(to[index] ?? [])]) , unpaired: from.map((slide, index) => ({ slide: index + 1, ...unpaired(slide, to[index] ?? []) })).filter(({ missing, extra }) => missing.length || extra.length) };
    if (wanted.slideTexts) {
      item.library = from.map((slide, index) => [clean(wanted.slideTexts[index] ?? ''), whole(slide)]); item.lesson = to.map((slide, index) => [clean(wanted.slideTexts[index] ?? ''), whole(slide)]); item.sameCount = wanted.slides === model.length;
      item.origins = model.map((slide, index) => origins(slide.flat().map(clean).filter(Boolean), clean(wanted.slideTexts[index] ?? ''), wanted.slideAround[index] ?? []));
      // A picture is the same when its file is the same, byte by byte, and it is in the same slide. What the library redraws as SVG, or has no file, is counted by its type.
      item.pictures = { web: 0, same: 0, lost: [], others: {} };
      wanted.slidePictures.forEach((slide, index) => { const left = [...pictures[index] ?? []]; for (const [type, hash] of slide) { if (!hash || VECTOR.has(type)) { item.pictures.others[type] = (item.pictures.others[type] ?? 0) + 1; continue; } item.pictures.web += 1; const at = left.indexOf(hash); if (at >= 0) { item.pictures.same += 1; left.splice(at, 1); } else item.pictures.lost.push(`${index + 1} ${type}`); } });
    }
  }
  out.push({ file, ...item });
}
const strange = server.asked.filter(path => !/^\/(libs|files|repo|lesson-worker\.js|page\.js|probes\.js|worker\.js|favicon\.ico|$)/.test(path)), network = net.since(start), services = net.services();
await page.close(); server.close(); net.close();
const good = out.filter(({ error }) => !error), times = good.map(({ ms, check }) => ms + check).sort((a, b) => a - b), at = part => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * part))] ?? 0), sum = (read, list = good) => list.reduce((total, item) => total + read(item), 0);
const codes = {}; for (const { report } of good) { const here$ = new Set(); for (const { code } of report) { codes[code] ??= { arquivos: 0, vezes: 0 }; codes[code].vezes += 1; if (!here$.has(code)) codes[code].arquivos += 1; here$.add(code); } }
const counts = {}; for (const item of good) for (const [key, value] of Object.entries(item.counts)) counts[key] = (counts[key] ?? 0) + value;
const known = good.filter(({ library }) => library), others = {}; for (const { pictures } of known) for (const [type, value] of Object.entries(pictures.others)) others[type] = (others[type] ?? 0) + value;
const part = key => sum(({ origins: list }) => list.reduce((total, item) => total + item[key], 0), known);
const summary = { arquivos: out.length, convertidos: good.length, recusados: good.filter(({ refused }) => refused).length, slides: sum(({ slides }) => slides), slidesEmNumeroDiferente: known.filter(({ sameCount }) => !sameCount).map(({ file }) => file),
  biblioteca: { ...compared(known.flatMap(({ library }) => library)), letrasDoProprioSlide: part('slide'), letrasDeOutrasPartes: part('around'), letrasDeOutraOrigem: part('other') }, adaptador: { ...compared(good.flatMap(({ adapter }) => adapter.pairs)), objetos: sum(({ adapter }) => adapter.objects), objetosSemPar: sum(({ adapter }) => sumOf(adapter.unpaired)) }, aula: compared(known.flatMap(({ lesson }) => lesson)),
  imagens: { arquivosDeImagem: sum(({ pictures }) => pictures.web, known), iguaisNoMesmoSlide: sum(({ pictures }) => pictures.same, known), outrosTipos: others }, objetos: counts, avisos: codes, ms: { metade: at(.5), 95: at(.95), pior: at(1) }, rede: { tentativas: network, doNavegador: services, servidorLocal: strange, bloqueiosCSP: out.flatMap(({ blocked }) => blocked ?? []) }, executouCodigo: out.filter(({ ran }) => ran).map(({ file }) => file) };
function sumOf(list) { return list.reduce((total, { missing, extra }) => total + Math.max(missing.length, extra.length), 0); }
for (const item of out) { item.differences = { library: (item.library ?? []).flatMap(([wanted, got], index) => ([...wanted].length === common(wanted, got) ? [] : [{ slide: index + 1, missing: [...wanted].length - common(wanted, got), wanted: wanted.slice(0, 120), got: got.slice(0, 120) }])), adapter: item.adapter?.unpaired ?? [] }; delete item.library; delete item.lesson; delete item.adapter; item.strange = (item.origins ?? []).flatMap(({ strange }, index) => strange.map(text => `${index + 1} ${text}`)); delete item.origins; }
writeFileSync(`${here}work/lesson-${name}.json`, JSON.stringify({ summary, files: out }, null, 1));
console.log(JSON.stringify(summary, null, 1)); for (const { file, error, refused } of out) if (error || refused) console.log(file, '→', error ?? refused);
