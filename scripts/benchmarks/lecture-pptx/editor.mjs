// The end of the way, in the editor itself: each converted file is opened as a teacher opens it, presented, saved and opened again, with the network closed.
// node lesson.mjs … proprias && node editor.mjs: uses the work/*.html that lesson.mjs wrote, before any check of the trial, so that only the editor stands between the file and the page.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchPage } from '../../lib/browser-page.mjs';
import { openLesson } from '../../lib/lecture-scorm.mjs';
import { closedNetwork, proveTrap } from './net.mjs';
import { here, serve } from './server.mjs';

const net = await closedNetwork(); await proveTrap(launchPage, serve, net);
const files = readdirSync(join(here, 'work')).filter(name => /^(aula|mau)-.*\.html$/.test(name)), out = {};
const watch = `window.__blocked = []; addEventListener('securitypolicyviolation', event => __blocked.push(event.effectiveDirective + ' ' + event.blockedURI));`;
for (const file of files) {
  const start = net.asked.length, downloads = mkdtempSync(join(tmpdir(), 'lecture-pptx-')), page = await launchPage({ args: net.args }), { ev } = page, item = out[file.slice(0, -5)] = {};
  try {
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: watch }); await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }); await page.size(1440, 900);
    const look = 'document.querySelectorAll("#slide-list li").length', state = frame => ev(`(() => { const w = ${frame ? "document.querySelector('#presentation iframe').contentWindow" : 'window'}; return { ran: w.__mau === 1, blocked: [...(w.__blocked ?? [])], scripts: [...w.document.querySelectorAll('${frame ? 'main' : '#sheet'} script, ${frame ? 'main' : '#sheet'} [onerror], ${frame ? 'main' : '#sheet'} [onload], a[href^="javascript"]')].length }; })()`);
    await openLesson(page, readFileSync(join(here, 'work', file), 'utf8'), file); item.slides = await ev(look);
    for (let index = 0; index < item.slides; index++) { await ev(`(document.querySelectorAll('#slide-list li button')[${index}]?.click(), 1)`); await page.sleep(60); }
    item.editor = await state(false);
    await ev("(document.querySelector('#present').click(), 1)"); await page.wait(() => ev("document.querySelector('#presentation').open && !!document.querySelector('#presentation iframe').contentDocument.querySelector('main section')"), 'Apresentação'); await page.sleep(500);
    item.presentation = await state(true);
    await ev("(document.querySelector('#presentation').close(), 1)"); await ev('(window.confirm = () => true, 1)');
    await ev("(document.querySelector('#save-lesson').click(), 1)");
    const saved = await page.wait(() => { const name = readdirSync(downloads).find(entry => entry.endsWith('.html')); const text = name && readFileSync(join(downloads, name), 'utf8'); return text?.includes('</html>') && text; }, 'Aula salva');
    await openLesson(page, saved, 'volta.html'); item.again = await ev(look); item.reopened = await state(false);
  } catch (error) { item.error = String(error).replace(/\s+/g, ' ').slice(0, 200); }
  await page.sleep(200); item.network = net.since(start); await page.close();
  console.log(file, JSON.stringify(item));
}
net.close(); writeFileSync(join(here, 'work', 'editor.json'), JSON.stringify(out, null, 1));
