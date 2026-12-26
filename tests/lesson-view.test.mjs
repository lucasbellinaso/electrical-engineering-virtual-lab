import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {readLessonView} from '../assets/js/lesson-view.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('Modo compacto: só com o pedido no endereço, com idioma e tema conferidos', () => {
  for (const search of ['', '?lang=en', '?lesson=0', '?embed=1']) assert.equal(readLessonView(search), null);
  const plain = {lang: '', theme: '', part: '', controls: null, limits: {}, setup: false};
  assert.deepEqual(readLessonView('?lesson=1&lang=pt-BR&theme=dark'), {...plain, lang: 'pt-BR', theme: 'dark'});
  assert.deepEqual(readLessonView('?lesson=1&theme=x'), plain);
  // Without the list, the student changes every control. An empty list is none.
  assert.deepEqual(readLessonView('?lesson=1&part=tree&controls=mean,buffer'), {...plain, part: 'tree', controls: ['mean', 'buffer']});
  assert.deepEqual(readLessonView('?lesson=1&controls=&setup=1'), {...plain, controls: [], setup: true});
  assert.deepEqual(readLessonView('?lesson=1&limits=buffer%3D10%3A40%3A5%2Cmean%3D%3A8').limits, {buffer: {min: 10, max: 40, step: 5}, mean: {max: 8}});
  assert.deepEqual(readLessonView('?lesson=1&limits=buffer').limits, {});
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

test('Modo compacto: cada aplicativo declara os controles que o professor pode deixar fixos, com nome em três idiomas', async () => {
  for (const app of JSON.parse(await read('data/simulators.json')).filter(app => app.lessonView)) {
    const page = await read(app.path);
    const locales = JSON.parse(await read(`${app.path.replace('index.html', '')}locales.json`));
    // The name is the text that the control shows: its own, or the first one in it.
    const controls = [...page.matchAll(/<[^>]*\bdata-control="([^"]*)"[^>]*>/g)].map(({0: tag, 1: name, index}) =>
      ({name, text: /data-m(?:-aria)?="([^"]+)"/.exec(page.slice(tag.includes('data-m') ? index : index + tag.length))[1]}));
    assert.ok(new Set(controls.map(({name}) => name)).size > 2, app.id);
    for (const {name, text} of controls) {
      assert.match(name, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, app.id);
      for (const lang of ['pt-BR', 'en', 'es']) assert.ok(locales[lang][text], `${app.id} ${lang} ${name}: ${text}`);
    }
  }
  for (const lang of ['pt-BR', 'en', 'es']) assert.ok(JSON.parse(await read(`locales/${lang}.json`)).fixedValues, lang);
});

test('Modo compacto: todo campo numérico de um controle tem faixa, passo e nome, para poder ser limitado', async () => {
  for (const app of JSON.parse(await read('data/simulators.json')).filter(app => app.lessonView)) {
    const page = await read(app.path);
    const fields = [...page.matchAll(/<input\b[^>]*\btype="number"[^>]*>/g)].map(([tag]) => name => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]);
    assert.ok(fields.length, app.id);
    for (const field of fields) {
      const [min, max, step] = ['min', 'max', 'step'].map(name => Number.parseFloat(field(name)));
      assert.ok(min < max && step > 0, `${app.id} ${field('id')}: ${min} ${max} ${step}`);
      assert.ok(page.includes(`<label for="${field('id')}"`), `${app.id} ${field('id')}: sem label`);
    }
  }
});
