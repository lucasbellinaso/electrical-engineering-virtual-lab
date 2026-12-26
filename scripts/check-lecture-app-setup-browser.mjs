// What the teacher prepares in an application of the lesson: the values, the part that opens first and the controls that the student changes.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const repository = new URL('../', import.meta.url);
const artifacts = fileURLToPath(new URL('artifacts/', repository));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-app-setup-'));
const apps = JSON.parse(await readFile(new URL('data/simulators.json', repository), 'utf8')).filter(app => app.lessonView);
const set = (selector, value) => `(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.value = ${JSON.stringify(value)}; x.dispatchEvent(new Event('input', { bubbles: true })); })()`;
const press = selector => `document.querySelector(${JSON.stringify(selector)}).click()`;
/**
 * In each application: what the teacher does, the part that he leaves open, the controls of the student, a value of the teacher in one of
 * them and another one of the student, a value of the teacher that stays fixed, and the limits of the ones that the student changes.
 */
const CASES = {
  'entropy-coding': { teacher: [press('[data-preset="skewed"]'), set('#length', '730'), set('#seed', '12')], part: 'tree', free: ['length'], limits: 'length=50:900:20', own: ['#length', '730', '90'], fixed: ['#seed', '12'], results: '#metrics' },
  'adaptive-streaming': { teacher: [press('[data-preset="mobile"]'), set('#mean-number', '4.2'), set('#duration', '240')], part: 'timeline', free: ['mean', 'buffer'], limits: 'mean=2:10:0.2 buffer=20:', own: ['#mean-number', '4.2', '9'], fixed: ['#duration', '240'], results: '#metrics-rows' },
  'digital-modulation': { teacher: [press('[data-preset="qam16"]'), set('#ebn0-input', '13.5'), set('#seed-input', '12')], part: 'ber', free: ['ebn0'], limits: 'ebn0=4:16', own: ['#ebn0-input', '13.5', '9'], fixed: ['#seed-input', '12'], results: '#m-ber' },
  'image-compression-dct': { teacher: [press('[data-preset="ringing"]'), set('#quality-number', '37'), press('input[name="table"][value="uniform"]')], part: 'block', free: ['quality'], limits: 'quality=20:90', own: ['#quality-number', '37', '80'], fixed: ['input[name="table"]:checked', 'uniform'], results: '#metrics' },
};

let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  const click = selector => ev(press(selector));
  const compact = async (app, query, width = 874) => {
    await page.size(width, width < 500 ? 590 : 420, width < 500);
    await page.navigate('/locales/es.json');
    await page.navigate(`/${app.path}?lesson=1&lang=pt-BR&theme=light${query}`);
    await page.wait(() => ev("document.querySelectorAll('.lesson-parts button').length > 0"), app.id);
    await page.sleep(300);
  };
  const names = "[...new Set([...document.querySelectorAll('[data-control]')].map(x => x.dataset.control))]";
  /** The fields that the student can use, by control. The button that restores is apart, and the compact view has none that calculates. */
  const usable = "[...new Set([...document.querySelectorAll('.experiments button, #parameters :is(input, select, textarea, button):not(#reset, [type=submit])')].filter(x => !x.matches(':disabled')).map(x => x.closest('[data-control]')?.dataset.control ?? x.outerHTML))]";
  const visible = selector => ev(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(x => x.getClientRects().length).length`);
  const fits = "document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight";

  for (const app of apps) {
    assert.ok(CASES[app.id], `${app.id}: sem caso neste roteiro`);
    await compact(app, '');
    const controls = await ev(names);
    assert.deepEqual((await ev(usable)).sort(), [...controls].sort(), 'sem escolha, tudo livre, e todo campo é de um controle');
    assert.equal(await visible('.lesson-fixed'), 0);
    for (const width of [874, 360]) {
      await compact(app, '&controls=', width);
      assert.deepEqual(await ev(usable), [], 'nenhum controle');
      assert.equal(await visible('.experiments, #reset, #parameters :is(input, select, textarea, button)'), 0);
      assert.equal(await ev(fits), true);
      await page.shot(`preparo-${app.id}-nenhum-${width}`);
      await click('.lesson-fixed');
      assert.ok(await visible('#parameters :is(input, select, textarea)') > 0, 'os valores fixos aparecem quando pedidos');
      assert.equal(await visible('#parameters :is(input, select, textarea):enabled, #parameters button, .experiments'), 0);
      assert.equal(await ev("document.querySelector('.lesson-fixed').getAttribute('aria-expanded')"), 'true');
      assert.equal(await ev(fits), true);
      await page.shot(`preparo-${app.id}-valores-${width}`);
    }
    for (const name of controls) {
      await compact(app, `&controls=${name}`);
      assert.deepEqual(await ev(usable), [name]);
      assert.equal(await visible('#reset'), 1, 'o que muda pode ser restaurado');
      assert.equal(await visible('.experiments') > 0, name === 'experiments');
    }
    // The limits hold for what is typed, for the experiments and for the button that restores. The ones of the application still count.
    const [name] = CASES[app.id].free, field = CASES[app.id].own[0];
    const range = await (async () => { await compact(app, ''); return ev(`(x => [Number(x.min), Number(x.max), Number(x.step)])(document.querySelector('${field}'))`); })();
    const unit = range.pop();
    // A guided experiment that writes a number out of the steps of its field would change when the control is limited.
    for (const preset of await ev("[...document.querySelectorAll('[data-preset]')].map(x => x.dataset.preset)")) {
      await ev(press(`[data-preset="${preset}"]`));
      assert.deepEqual(await ev("[...document.querySelectorAll('[data-control] input[type=\"number\"]')].filter(x => x.id && x.validity.stepMismatch).map(x => x.id)"), [], `${app.id} ${preset}`);
    }
    const [low, high] = [range[0] + 2 * unit, range[0] + 6 * unit].map(x => Number(x.toFixed(3)));
    await compact(app, `&limits=${name}=${low}:${high}`);
    assert.equal(await ev(`(x => x.value !== '' && !x.validity.rangeOverflow && !x.validity.rangeUnderflow)(document.querySelector('${field}'))`), true, 'o valor inicial entra na faixa');
    await ev(CASES[app.id].teacher[0]);
    const now = () => ev(`(x => [Number(x.value), Number(x.min), Number(x.max), !x.validity.rangeOverflow && !x.validity.rangeUnderflow])(document.querySelector('${field}'))`);
    const leave = () => ev(`document.querySelector('${field}').dispatchEvent(new Event('change', { bubbles: true }))`);
    await ev(set(field, '99999'));
    await leave();
    assert.deepEqual(await now(), [high, low, high, true], 'o digitado também');
    assert.equal(await ev(`document.getElementById(document.querySelector('${field}').getAttribute('aria-describedby').split(' ').at(-1)).textContent`), [low, high].map(x => x.toLocaleString('pt-BR')).join(' – '));
    await page.sleep(400);
    const link = () => ev("document.querySelector('.lesson-parts a').href");
    const before = await link();
    await ev(set(field, String(high * 10)));
    await page.sleep(400);
    assert.equal(await link(), before, 'fora da faixa, enquanto digita, nada muda');
    await leave();
    assert.equal((await now())[0], high);
    await ev(set(field, ''));
    // Whoever erases the field and clicks in it again is still going to type.
    await ev(`(x => { x.focus(); x.click(); })(document.querySelector('${field}'))`);
    assert.equal(await ev(`document.querySelector('${field}').value`), '', 'o campo em edição espera');
    await ev("document.querySelector('.lesson-parts button').click()");
    assert.equal(await ev(`document.querySelector('${field}').value`), '');
    await leave();
    assert.equal((await now())[0], low);
    await page.sleep(400);
    assert.notEqual(await link(), before);
    for (const button of [...await ev("[...document.querySelectorAll('[data-preset]')].map(x => `[data-preset=\"${x.dataset.preset}\"]`)"), '#reset']) {
      await ev(press(button));
      const [value, , , inside] = await now();
      assert.ok(inside && value >= low && value <= high, `${button}: ${value}`);
    }
    assert.equal(await ev("document.querySelector('#error-box').hidden"), true);
    // Numbers that the field does not reach, in a lesson written by hand: the range closes to the ones that it does.
    await compact(app, `&limits=${name}=${Number((range[0] + unit / 2).toFixed(6))}:${high}:${Number((unit * 1.25).toFixed(6))}`);
    await ev(set(field, String(range[0])));
    await leave();
    const closed = await now();
    assert.deepEqual(closed.map(x => typeof x === 'number' ? Number(((x - range[0]) / unit).toFixed(6)) : x), [1, 1, 6, true], JSON.stringify(closed));
    await page.sleep(400);
    assert.equal(await ev("document.querySelector('#error-box').hidden"), true, 'o aplicativo aceita');
    await compact(app, `&limits=${name}=${range[0] - 1}:${range[1] + 1}`);
    assert.deepEqual((await now()).slice(1, 3), range, 'a faixa do aplicativo continua valendo');
    // Values that the application refuses, a part and a control that it does not have.
    await compact(app, `&part=nada#lecture-state=0.${Buffer.from(JSON.stringify({ app: app.id, version: 1, state: {} })).toString('base64url')}`);
    assert.match(await ev("document.querySelector('#app-state-note').textContent"), /não aceita/);
    assert.equal(await ev("document.querySelector('.lesson-parts button').getAttribute('aria-pressed')"), 'true');
    console.log(`OK: ${app.id} deixa livres só os controles escolhidos, entre ${controls.length}, mostra os valores dos outros e respeita a faixa.`);
  }

  await page.size(1366, 768);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await page.cdp('Network.enable');
  const offline = on => page.cdp('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: on ? 0 : -1, uploadThroughput: on ? 0 : -1 });
  const element = () => ev("(x => x && Object.fromEntries([...x.attributes].filter(({ name }) => name.startsWith('data-app')).map(({ name, value }) => [name, value])))(new DOMParser().parseFromString(window.saved ?? '', 'text/html').querySelector('[data-app]'))");
  /** The lesson as it goes to the file. */
  const save = async () => {
    await ev("window.saved = null");
    await click('#save-lesson');
    return page.wait(() => ev('window.saved'), 'Aula salva');
  };
  const editor = async language => {
    await page.navigate('/locales/es.json');
    await page.wait(() => ev("location.pathname === '/locales/es.json'"), 'Outra página');
    await page.navigate('/experiments/lecture-l2/');
    await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1 && !!document.querySelector('#add-app .tool-icon')"), 'Editor');
    // The file is taken from the editor itself: another check covers the download.
    await ev(`(() => { window.confirm = () => true; delete window.showSaveFilePicker; const make = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) blob.text().then(text => { window.saved = text; }); return make.call(URL, blob); };
      const x = document.querySelector('#language'); x.value = '${language}'; x.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#new-lesson').click(); })()`);
  };
  const add = async id => {
    await click('#add-app');
    await page.wait(() => ev("document.querySelector('#app-dialog').open"), 'Galeria');
    await click(`.app-choice[data-id="${id}"]`);
    await page.wait(() => ev("!!document.querySelector('[data-setup]')?.getClientRects().length"), 'Botão de preparo');
  };
  const prepare = async () => {
    await click('[data-setup]');
    await page.wait(() => ev("document.querySelector('#app-setup').open && !document.querySelector('#app-setup-use').disabled"), 'Janela de preparo');
  };
  /** Runs in the application of the dialog, or in the one of the preview. */
  const inside = (place, expression) => ev(`(async () => { const frame = ${place}; return frame.contentWindow.eval(${JSON.stringify(expression)}); })()`);
  const DIALOG = "document.querySelector('#app-setup-place iframe')";
  const PREVIEW = "document.querySelector('#presentation iframe').contentDocument.querySelector('.app-frame')";
  const choose = free => ev(`document.querySelectorAll('#app-setup-list input').forEach(x => { if (x.checked !== ${JSON.stringify(free)}.includes(x.value)) x.click(); })`);
  const chosen = () => ev("[...document.querySelectorAll('#app-setup-list input')].filter(x => x.checked).map(x => x.value)");
  const value = selector => `document.querySelector(${JSON.stringify(selector)}).value`;
  const open = "document.querySelector('.lesson-parts [aria-pressed=\"true\"]').dataset.show";

  /** Writes limits in the dialog, as "mean=2:10:0.2". */
  const limit = async text => {
    for (const [name, numbers] of text.split(' ').map(item => item.split('='))) {
      const keys = ['min', 'max', 'step'];
      for (const [i, number] of (numbers + '::').split(':').slice(0, 3).entries()) await ev(set(`.app-setup-row[data-name="${name}"] [data-key="${keys[i]}"]`, number));
    }
  };
  const wrong = () => ev("[document.querySelector('#app-setup-wrong').textContent, document.querySelector('#app-setup-use').disabled]");
  /** Without the equations: the ones in the file are drawings. */
  const textOf = selector => `(x => { x.querySelectorAll('.katex, .lesson-equation').forEach(y => y.remove()); return x.textContent; })(document.querySelector('${selector}').cloneNode(true))`;
  /** The application in the lesson, for the student. `run` evaluates in it. */
  async function check({ part, free, own, fixed, results, limits }, run, expected) {
    assert.equal(await run("document.querySelectorAll('.lesson-range').length"), limits.split(' ').length);
    assert.equal(await run(open), part);
    assert.deepEqual(await run(usable), free);
    assert.deepEqual([await run(value(own[0])), await run(value(fixed[0]))], [own[1], fixed[1]]);
    assert.equal(await run("document.querySelector('#app-state-note')"), null);
    const text = textOf(results);
    await page.wait(async () => await run(text) === expected, 'Resultados do professor');
    await run(set(own[0], own[2]));
    await page.wait(async () => await run(text) !== expected, 'Resultados do aluno');
    await run(press('#reset'));
    assert.deepEqual([await run(value(own[0])), await run(value(fixed[0]))], [own[1], fixed[1]], 'restaurar volta aos valores do professor');
    await page.wait(async () => await run(text) === expected, 'Resultados restaurados');
    assert.deepEqual(await run(usable), free);
  }

  for (const app of apps) {
    const use = CASES[app.id];
    await editor('pt-BR');
    await add(app.id);
    // Without a change, nothing goes in the lesson.
    await prepare();
    assert.deepEqual(await chosen(), await inside(DIALOG, names), 'todos os controles, com os nomes do aplicativo');
    assert.equal(await ev("[...document.querySelectorAll('#app-setup-list label')].every(x => /^[A-ZÁ-Ú][^$]*$/.test(x.textContent))"), true);
    await click('#app-setup-use');
    await page.wait(() => ev("!document.querySelector('#app-setup-place').childElementCount"), 'O aplicativo não continua aberto');
    await save();
    assert.deepEqual(await element(), { 'data-app': app.id, 'data-app-view': 'compact' });

    await prepare();
    for (const step of use.teacher) await inside(DIALOG, step);
    await inside(DIALOG, press(`[data-show="${use.part}"]`));
    await choose(use.free);
    // A value that the application refuses does not go in the lesson, nor the last one that it accepted in its place.
    await inside(DIALOG, set(use.own[0], '999999'));
    await page.wait(() => ev("document.querySelector('#app-setup-use').disabled"), 'Valor recusado');
    assert.match(await ev("document.querySelector('#app-setup-refused').textContent"), /não aceita/);
    await click('#app-setup-use');
    assert.equal(await ev("document.querySelector('#app-setup').open"), true);
    await page.shot(`preparo-${app.id}-recusado`);
    await inside(DIALOG, set(use.own[0], use.own[1]));
    await page.wait(() => ev("!document.querySelector('#app-setup-use').disabled && !document.querySelector('#app-setup-refused').textContent"), 'Valor corrigido');
    await page.sleep(400);
    const expected = await inside(DIALOG, textOf(use.results));
    // Only the controls that the student changes have limits, and the value of the teacher is inside them.
    assert.deepEqual(await ev("[...document.querySelectorAll('.app-setup-row')].filter(x => !x.hidden).map(x => x.dataset.name)"), use.free);
    const [first] = use.free, teacher = Number(use.own[1]);
    const unit = Number(await ev(`document.querySelector('.app-setup-row[data-name="${first}"] [data-key="step"]').placeholder`));
    const next = steps => Number((teacher + steps * unit).toFixed(6));
    for (const [text, reason] of [[`${first}=99999:`, /faixa entre/], [`${first}=${teacher}:${teacher}`, /faixa entre/], [`${first}=::-1`, /faixa entre/], [`${first}=${next(-1.5)}:`, /faixa entre/], [`${first}=:${next(1.5)}`, /faixa entre/], [`${first}=::${unit * 2.5}`, /faixa entre/], [`${first}=${next(1)}:`, /valor atual/]]) {
      await limit(text);
      const [message, disabled] = await wrong();
      assert.match(message, reason, text);
      assert.equal(disabled, true);
    }
    await page.shot(`preparo-${app.id}-faixa-errada`);
    await limit(use.limits);
    assert.deepEqual(await wrong(), ['', false]);
    await page.shot(`preparo-${app.id}-janela`);
    await click('#app-setup-use');
    assert.equal(await ev("document.activeElement === document.querySelector('[data-setup]')"), true);
    assert.match(await ev("document.querySelector('.inspector').textContent"), /Abre com os valores que você definiu\. Abre na parte que você escolheu\. O aluno muda só os controles que você escolheu\. Com faixa limitada\./);
    await save();
    const kept = await element();
    assert.equal(kept['data-app-limits'], use.limits);
    assert.deepEqual([kept['data-app-part'], kept['data-app-controls'], JSON.parse(kept['data-app-values']).version], [use.part, use.free.join(' '), 1]);

    await click('#present');
    await page.wait(() => inside(PREVIEW, "document.querySelectorAll('.lesson-parts button').length > 0"), 'Prévia');
    await page.sleep(300);
    await page.shot(`preparo-${app.id}-previa`);
    await check(use, expression => inside(PREVIEW, expression), expected);
    await ev("document.querySelector('#presentation iframe').contentDocument.querySelector('[data-back]').click()");
    const at = await ev("(b => ({ x: b.left + b.width / 2, y: b.top + 20 }))(document.querySelector('[data-object=\"aplicativo-1\"]').getBoundingClientRect())");
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 });
    await page.wait(() => ev("!!document.querySelector('[data-setup]')?.getClientRects().length"), 'Aplicativo selecionado');

    // Cancel changes nothing, the dialog opens as it was left, and undo goes back one choice at a time.
    await prepare();
    assert.deepEqual([await chosen(), await inside(DIALOG, open), await inside(DIALOG, value(use.own[0])), await inside(DIALOG, value(use.fixed[0]))], [use.free, use.part, use.own[1], use.fixed[1]]);
    assert.deepEqual((await inside(DIALOG, usable)).sort(), (await inside(DIALOG, names)).sort(), 'o professor muda tudo');
    assert.deepEqual(await ev("[document.querySelector('#app-setup-ranges').open, document.querySelector('.app-setup-row:not([hidden]) [data-key=\"min\"]').value]"), [true, use.limits.split(/[=:]/)[1]]);
    await choose([]);
    assert.equal(await ev("document.querySelector('#app-setup-ranges').hidden"), true);
    await click('#app-setup-cancel');
    await save();
    assert.deepEqual(await element(), kept);
    await prepare();
    await click('#app-setup-original');
    await page.wait(() => ev("!document.querySelector('#app-setup-use').disabled"), 'Original');
    assert.notDeepEqual(await chosen(), use.free);
    await click('#app-setup-use');
    await save();
    assert.deepEqual(await element(), { 'data-app': app.id, 'data-app-view': 'compact' });
    await click('#undo');
    await save();
    assert.deepEqual(await element(), kept);

    // In the file of the lesson, without the site.
    await click('[data-app-inside]');
    await page.wait(() => ev("document.querySelector('[data-app-inside]')?.checked"), 'Guardar na aula');
    const html = await save();
    const path = join(folder, `${app.id}.html`);
    await writeFile(path, html);
    await offline(true);
    await page.cdp('Page.navigate', { url: pathToFileURL(path).href });
    await page.wait(() => ev("document.querySelector('[data-app]')?.dataset.appState === 'open'"), 'Aula aberta');
    const frame = await page.frame();
    await page.wait(() => frame.ev("document.querySelectorAll('.lesson-parts button').length > 0"), 'Aplicativo pronto');
    await page.shot(`preparo-${app.id}-aula`);
    assert.equal(await frame.ev("document.querySelector('.lesson-fixed').textContent"), 'Valores fixos');
    await check(use, frame.ev, expected);
    await offline(false);
    await editor('pt-BR');
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [path] });
    await page.wait(() => ev("!!document.querySelector('#blocks [data-app]')"), 'Aula reaberta');
    assert.ok(await save() === html, 'a aula salva de novo mudou');
    console.log(`OK: ${app.id} abre com os valores do professor na prévia e na aula sem internet, o aluno muda só o que foi liberado, e restaurar volta a eles.`);
  }

  // The whole page has no such choices: they leave with the compact view, and come back together with undo.
  await editor('es');
  await add(apps[0].id);
  await prepare();
  assert.equal(await inside(DIALOG, 'document.documentElement.lang'), 'es', 'no idioma da aula');
  await choose([]);
  await click('#app-setup-use');
  await save();
  assert.equal((await element())['data-app-controls'], '');
  assert.match(await ev("document.querySelector('.inspector').textContent"), /El alumno no cambia los controles\./);
  await click('[data-app-compact]');
  await page.wait(() => ev("!document.querySelector('[data-setup]').getClientRects().length"), 'Página inteira');
  await save();
  assert.deepEqual(await element(), { 'data-app': apps[0].id });
  await click('#undo');
  await save();
  assert.equal((await element())['data-app-controls'], '');
  // The same application again, as it is: one package in the file, and each slide with its own choices.
  await click('[data-app-inside]');
  await page.wait(() => ev("document.querySelector('[data-app-inside]')?.checked"), 'Guardar na aula');
  await click('#add-slide');
  await add(apps[0].id);
  await click('[data-app-inside]');
  await page.wait(() => ev("document.querySelector('[data-app-inside]')?.checked"), 'Guardar na aula');
  const both = join(folder, 'dois.html');
  await writeFile(both, await save());
  await page.cdp('Page.navigate', { url: pathToFileURL(both).href });
  await page.wait(() => ev("document.querySelector('[data-app]')?.dataset.appState === 'open'"), 'Primeiro slide');
  await ev("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))");
  await page.wait(() => ev("[...document.querySelectorAll('[data-app]')].every(x => x.dataset.appState === 'open')"), 'Segundo slide');
  assert.deepEqual(await ev("[...document.querySelectorAll('.app-frame')].map(x => /data-lesson-page=\"([^\"]*)\"/.exec(x.srcdoc)[1].split('?')[1])"),
    ['lesson=1&amp;lang=es&amp;theme=light&amp;controls=', 'lesson=1&amp;lang=es&amp;theme=light']);
  assert.equal(await ev("document.querySelectorAll('template[data-eevl-lecture-app]').length"), 1);
  await editor('es');
  await add(apps[0].id);
  // A lesson with changes would ask before the next page.
  await save();

  // Another page cannot speak for the application.
  await click('[data-setup]');
  await ev("window.postMessage({ eevlLessonApp: { values: {}, part: 'x', parts: ['x'], controls: [{ name: 'x', label: 'x' }] } }, '*')");
  await page.sleep(50);
  assert.notDeepEqual(await chosen(), ['x']);
  await page.size(390, 780, true);
  await page.wait(() => ev("!document.querySelector('#app-setup-use').disabled"), 'Janela no celular');
  await page.sleep(300);
  assert.equal(await ev("(x => x.scrollWidth <= x.clientWidth)(document.querySelector('#app-setup'))"), true);
  await page.shot('preparo-janela-celular');
  console.log('OK: na página inteira as escolhas saem, desfazer as traz de volta, cada slide tem as suas, e a janela cabe no celular.');

  // Without internet, the dialog says so and opens as soon as the site answers.
  await page.size(1366, 768);
  await editor('pt-BR');
  await add(apps[0].id);
  await page.cdp('Network.setBlockedURLs', { urls: ['*logoEEVL.svg*'] });
  await click('[data-setup]');
  await page.wait(() => ev("/precisa de internet/.test(document.querySelector('#app-setup-place .app-status')?.textContent)"), 'Aviso sem internet');
  assert.equal(await ev("document.querySelector('#app-setup-use').disabled && document.querySelector('#app-setup-controls').disabled"), true);
  await page.cdp('Network.setBlockedURLs', { urls: [] });
  await click('#app-setup-place .app-status button');
  await page.wait(() => ev("!document.querySelector('#app-setup-use').disabled"), 'De volta');
  console.log('OK: sem o site, a janela avisa e abre quando ele volta.');
} catch (error) {
  // In GitHub the reason goes with the result, for who cannot open the log.
  if (process.env.GITHUB_ACTIONS) console.log(`::error::${String(error.stack).slice(0, 1500).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  throw error;
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
