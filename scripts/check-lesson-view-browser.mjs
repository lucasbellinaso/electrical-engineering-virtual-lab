// Compact view of the applications that declare "lessonView" in the catalog, and their ordinary page.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchPage} from './lib/browser-page.mjs';

const apps = JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8')).filter(app => app.lessonView);
const page = await launchPage({shots: process.env.SHOTS});
const {ev} = page;
const shown = selector => ev(`!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`);
try {
  for (const [index, app] of apps.entries()) {
    await page.size(874, 420);
    await page.navigate('/locales/es.json');
    await page.wait(() => ev("location.pathname === '/locales/es.json'"), 'Endereço do site');
    await ev("localStorage.setItem('eevl-language', 'es'); localStorage.setItem('eevl-theme', 'dark')");
    await page.navigate(`/${app.path}?lesson=1&lang=pt-BR&theme=dark`);
    await page.wait(() => ev("!!document.querySelector('.lesson-parts button')"), `${app.id} compacto`);
    await page.sleep(400);
    assert.equal(await ev('document.documentElement.lang'), 'pt-BR');
    assert.equal(await ev('document.documentElement.dataset.theme'), 'dark');
    assert.equal(await ev("localStorage.getItem('eevl-language')"), 'es', 'a escolha do leitor no site não muda');
    if (!index) assert.equal(await ev('navigator.serviceWorker.getRegistrations().then(list => list.length)'), 0, 'nada recarrega a página durante a aula');
    assert.equal(await shown('.sim-header'), false);
    await page.navigate(`/${app.path}?lesson=1&lang=pt-BR&theme=light`);
    await page.wait(() => ev("!!document.querySelector('.lesson-parts button')"), `${app.id} compacto`);
    await page.sleep(400);
    assert.deepEqual(await ev("[document.documentElement.dataset.theme, localStorage.getItem('eevl-theme')]"), ['light', 'dark'], 'nem o tema');
    const parts = await ev("[...document.querySelectorAll('.lesson-parts button')].map(button => button.dataset.show)");
    for (const width of [874, 360]) {
      await page.size(width, width === 874 ? 420 : 590, width < 500);
      for (const part of parts) {
        await ev(`document.querySelector('.lesson-parts [data-show="${part}"]').click()`);
        await page.sleep(80);
        assert.equal(await ev(`[...document.querySelectorAll('[data-part]')].every(section => section.hidden !== section.dataset.part.split(' ').includes('${part}'))`), true);
        assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight'), true, `${part} ${width}`);
        assert.equal(await ev("(area => [area, ...area.children].every(box => box.scrollWidth <= box.clientWidth))(document.querySelector('.sim-wrapper').lastElementChild)"), true, `${part} ${width}: largura`);
        await page.shot(`compacto-${app.id}-${part}-${width}`);
      }
    }
    assert.equal(await ev("[...document.querySelectorAll('a[href]')].every(link => link.target === '_blank')"), true);

    await page.size(1366, 768);
    await page.navigate(`/${app.path}`);
    // The first visit reloads when the service worker takes control.
    await page.wait(() => ev('!!navigator.serviceWorker.controller'), 'Service worker', 60000);
    await page.sleep(1000);
    await page.wait(() => ev("document.querySelector('h1').textContent.length > 3 && !!document.querySelector('.eevl-cite-btn')"), app.id);
    assert.equal(await shown('.sim-header'), true);
    assert.equal(await shown('.lesson-parts'), false);
    assert.equal(await ev("[...document.querySelectorAll('[data-part]')].every(section => !section.hidden)"), true);
    assert.equal(await ev('document.documentElement.lang'), 'es');
  }
  // Without parts, the page ignores the request and nothing is cut.
  await page.size(874, 420);
  for (const path of ['signal-processing/dft-spectrum', 'electrical-circuits/rl-rc']) {
    await page.navigate(`/simulators/${path}/index.html?lesson=1&lang=pt-BR&theme=light`);
    await page.wait(() => ev("document.querySelector('h1')?.textContent.length > 3"), path);
    await page.sleep(400);
    assert.deepEqual([await shown('.sim-header'), await ev("'lessonView' in document.documentElement.dataset"), await ev('getComputedStyle(document.body).overflow')], [true, false, 'visible'], path);
  }
  assert.deepEqual(page.runtimeErrors.filter(message => !/favicon\.ico/.test(message)), []);
  console.log(`OK: modo compacto de ${apps.map(app => app.id).join(', ')}, com idioma e tema da aula; página comum inalterada; sem partes, o pedido é ignorado.`);
} finally { await page.close(); }
