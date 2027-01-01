// The criteria of an essay: written in the form of the editor, evaluated by the student in the saved lesson, and kept. See docs/EEVL-LECTURE-QUESTIONS.md.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp } = page, js = JSON.stringify;
const folder = mkdtempSync(join(tmpdir(), 'eevl-rubric-'));
const F = path => `document.querySelector('#question-fields [data-field=${js(path)}]')`;
const type = async (path, text) => { await ev(`(() => { const x = ${F(path)}; x.focus(); x.select(); })()`); await cdp('Input.insertText', { text }); };
const click = selector => ev(`document.querySelector(${js(selector)}).click()`);
const wrong = () => ev("[document.querySelector('#question-wrong').textContent, document.activeElement.dataset.field ?? null]");
const saved = async () => {
  const count = await ev('window.savedFiles.length');
  await click('#save-lesson');
  await wait(() => ev(`window.savedFiles.length > ${count}`), 'Salvar');
  return ev('window.savedFiles.at(-1).text()');
};

const Q = "document.querySelector('main [data-question=\"essay\"]')";
const open = async (name, html) => {
  const file = join(folder, name);
  writeFileSync(file, html);
  await cdp('Page.navigate', { url: 'about:blank' });
  await wait(() => ev("location.href === 'about:blank'"), 'Página vazia');
  await cdp('Page.navigate', { url: pathToFileURL(file).href });
  await wait(() => ev(`document.documentElement.hasAttribute('data-lecture-player') && ${Q}?.hasAttribute('data-ready')`), 'Aula salva');
};
/** Of the marks when `index` is given, or the answer. */
const write = (text, index, selector = 'input') => ev(`(() => { const x = ${index === undefined ? `${Q}.querySelector(':scope > textarea')` : `${Q}.querySelectorAll('.question-marks ${selector}')[${index}]`}; x.focus(); x.value = ${js(text)}; x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const press = name => ev(`[...${Q}.querySelectorAll('.question-tools > button')].find(x => !x.hidden && x.textContent === ${js(name)}).click()`);
const seen = () => ev(`(() => { const q = ${Q}, r = q.querySelector('.question-rubric'), shown = x => x.getClientRects().length > 0;
  return { title: r.querySelector('.question-title').textContent, told: shown(r.querySelector('.question-rated')) ? r.querySelector('.question-rated').textContent : null, after: r.previousElementSibling.dataset.part ?? r.previousElementSibling.className,
    marks: [...r.querySelectorAll('.question-marks input')].filter(shown).map(x => x.value), notes: [...r.querySelectorAll('.question-marks textarea')].map(x => x.value), wrong: [...r.querySelectorAll('.question-beyond')].map(x => x.textContent),
    invalid: [...r.querySelectorAll('[aria-invalid="true"]')].length, teacher: [...r.querySelectorAll('.question-teacher')].filter(shown).length, answer: q.querySelector(':scope > textarea').value }; })()`);

try {
  await page.size(1366, 800);
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("document.readyState === 'complete' && !!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev(`(() => { window.confirm = () => true; const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true }));
    window.showSaveFilePicker = undefined; window.savedFiles = []; const make = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); return make.call(URL, blob); }; })()`);
  await click('#new-lesson');
  await click('#add-question');
  await wait(() => ev("document.querySelector('#question-dialog').open"), 'Janela');
  await ev("(() => { const x = document.querySelector('#question-kind'); x.value = 'essay'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await type('statement', 'Explique por que o filtro vem antes da amostragem.');
  await type('solution', 'Depois, as duas componentes não se separam.');
  const add = () => ev("[...document.querySelectorAll('#question-fields [data-action=\"add\"]')].find(x => x.textContent === '+ Critério').click()");
  await add();
  assert.equal(await ev('document.activeElement.dataset.field'), 'rubric.0.text');
  await type('rubric.0.text', 'Explica o *aliasing*');
  await click('#question-use');
  assert.deepEqual(await wrong(), ['Use pontos maiores que 0 e até 100, com até duas casas decimais.', 'rubric.0.points']);
  await type('rubric.0.points', '2,5');
  await add();
  await type('rubric.1.text', 'Clareza');
  await type('rubric.1.points', '1');
  await wait(() => ev("document.querySelector('#question-preview .question-rubric')?.innerText.includes('3,5 pontos')"), 'Prévia');
  await page.shot('rubrica-formulario');
  await click('#question-use');
  const html = await saved();
  const [rubric] = html.match(/<ul data-part="rubric">[^]*?<\/ul>/);
  assert.match(rubric.replace(/>\s+</g, '><'), /<li data-points="2\.5"><p>Explica o <em>aliasing<\/em><\/p><\/li><li data-points="1"><p>Clareza<\/p><\/li>/);
  console.log('OK: os critérios escritos no formulário, na prévia e no arquivo.');

  await page.size(1280, 720);
  await open('aula.html', html);
  let now = await seen();
  assert.deepEqual([now.title, now.after, now.marks, now.told, now.teacher], ['Critérios de avaliação · 3,5 pontos', 'statement', [], null, 0], 'Before the answer: what it is evaluated by, and no points.');
  await write('O filtro tira o que está acima.');
  await press('Ver resposta comentada');
  now = await seen();
  assert.deepEqual([now.title, now.after, now.marks], ['Autoavaliação · 3,5 pontos', 'question-solution', ['', '']]);
  assert.match(now.told, /fica pendente, e não vale zero/);
  await write('0', 1);
  assert.match((await seen()).told, /^Autoavaliação: 0 de 3,5 pontos\. Critérios sem pontos: 1\. .*não entra na nota/);
  await write('2,6', 0);
  now = await seen();
  assert.deepEqual([now.wrong, now.invalid], [['Use de 0 a 2,5.', ''], 1]);
  assert.match(now.told, /: 0 de 3,5 pontos\. Critérios sem pontos: 1\./, 'What is over the limit does not count.');
  await write('dois', 0);
  assert.deepEqual((await seen()).wrong, ['Escreva um número, como 1,5.', '']);
  await write('0,004', 0);
  now = await seen();
  assert.deepEqual([now.wrong, now.invalid], [['Use até duas casas decimais.', ''], 1]);
  assert.match(now.told, /: 0 de 3,5 pontos\. Critérios sem pontos: 1\./, 'Neither a zero nor a rounded value.');
  await write('1.25', 0);
  assert.match((await seen()).told, /: 1,25 de 3,5 pontos\./, 'The point is read as the comma is.');
  await write('1,25', 0);
  await write('Faltou o nome.', 0, 'textarea');
  now = await seen();
  assert.deepEqual([now.wrong, now.invalid, now.told], [['', ''], 0, 'Autoavaliação: 1,25 de 3,5 pontos. A autoavaliação é sua, e não entra na nota.']);
  await page.shot('rubrica-aluno');
  console.log('OK: a autoavaliação vem depois da resposta comentada, e um critério sem pontos fica pendente, e não zero.');

  // The same points in the reading, on paper with the place of the teacher, and when the lesson opens again.
  await ev("document.querySelector('.lecture-bar [data-mode]').click()");
  assert.deepEqual((await seen()).marks, ['1,25', '0']);
  await cdp('Emulation.setEmulatedMedia', { media: 'print' });
  assert.deepEqual(await ev(`[${Q}.querySelector('.question-said').innerText, ${Q}.querySelector('.question-marks textarea').getClientRects().length]`), ['Faltou o nome.', 0]);
  assert.equal((await seen()).teacher, 3);
  await cdp('Emulation.setEmulatedMedia', { media: '' });
  await open('aula.html', html);
  now = await seen();
  assert.deepEqual([now.answer, now.marks, now.notes, now.title], ['O filtro tira o que está acima.', ['1,25', '0'], ['Faltou o nome.', ''], 'Autoavaliação · 3,5 pontos']);

  // The teacher changes a criterion: what the student wrote stays, and the points, that were of the other ones, do not.
  await open('aula.html', html.replace('<p>Clareza</p>', '<p>Clareza e ordem</p>'));
  now = await seen();
  assert.deepEqual([now.answer, now.marks, now.title], ['O filtro tira o que está acima.', ['', ''], 'Autoavaliação · 3,5 pontos']);
  await write('1', 1);
  await press('Recomeçar');
  await press('Apagar as respostas?');
  now = await seen();
  assert.deepEqual([now.answer, now.title, now.after, now.marks], ['', 'Critérios de avaliação · 3,5 pontos', 'statement', []]);
  assert.equal(await ev(`document.activeElement === ${Q}.querySelector(':scope > textarea')`), true, 'And not a field of the criteria, that is hidden.');
  await press('Ver resposta comentada');
  await write('Outra.');
  await press('Ver resposta comentada');
  assert.deepEqual((await seen()).marks, ['', ''], 'Starting again takes the points too.');
  console.log('OK: os pontos voltam ao reabrir, saem com outros critérios ou ao recomeçar, e a resposta escrita fica.');

  // An essay without criteria is as before.
  await ev('localStorage.clear()');
  await open('antiga.html', html.replace(rubric, ''));
  await write('Uma resposta.');
  await press('Ver resposta comentada');
  assert.deepEqual(await ev(`[!!${Q}.querySelector('.question-rubric, .question-marks'), ${Q}.querySelector('.question-message').textContent]`), [false, 'Compare a sua resposta com a comentada.']);
  await ev('localStorage.clear()');
  await page.size(375, 700);
  await open('aula.html', html);
  await write('No celular.');
  await press('Ver resposta comentada');
  assert.equal(await ev(`${Q}.scrollWidth <= ${Q}.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1`), true);
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: a dissertativa sem critérios não muda, e a autoavaliação cabe no celular.');
} finally { await page.close(); rmSync(folder, { recursive: true, force: true }); }
