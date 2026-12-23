import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {readLessonView} from '../assets/js/lesson-view.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('Modo compacto: só com o pedido no endereço, com idioma e tema conferidos', () => {
  for (const search of ['', '?lang=en', '?lesson=0', '?embed=1']) assert.equal(readLessonView(search), null);
  assert.deepEqual(readLessonView('?lesson=1&lang=pt-BR&theme=dark'), {lang: 'pt-BR', theme: 'dark'});
  assert.deepEqual(readLessonView('?lesson=1&theme=x'), {lang: '', theme: ''});
});

test('Modo compacto: quem o declara no catálogo tem as partes e os nomes em três idiomas', async () => {
  const apps = JSON.parse(await read('data/simulators.json')).filter(app => app.lessonView !== undefined);
  assert.ok(apps.some(app => app.id === 'entropy-coding'));
  for (const app of apps) {
    assert.equal(app.lessonView, true, app.id);
    const folder = app.path.replace('index.html', '');
    const parts = new Set([...(await read(app.path)).matchAll(/data-part="([^"]+)"/g)].flatMap(match => match[1].split(' ')));
    assert.ok(parts.size > 1, app.id);
    const locales = JSON.parse(await read(`${folder}locales.json`));
    for (const lang of ['pt-BR', 'en', 'es']) for (const part of parts) assert.ok(locales[lang][`part-${part}`], `${app.id} ${lang} ${part}`);
  }
});
