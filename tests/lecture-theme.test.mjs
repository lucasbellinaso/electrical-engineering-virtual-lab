import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import {
  combineLectureThemes, LECTURE_THEMES, lectureComponentTheme, lectureContrast, lectureThemeContrastIssues, lectureThemeFromText,
  lectureThemeProblem, parseLectureTheme, resolveLectureTheme, serializeLectureTheme,
} from '../assets/js/lecture/theme.js';

const lesson = () => blankLecture('pt-BR', 'Aula', 'Início');

test('Lecture L2b: a camada mais específica vence e um tema de base substitui as camadas abaixo', () => {
  const layers = [{ base: 'eevl-light' }, { base: 'eevl-dark' }, { base: 'paper', accent: '#123456' }, { size: 24 }, { text: '#000000' }];
  const theme = resolveLectureTheme(layers);
  assert.equal(theme.background, LECTURE_THEMES.paper.background);
  assert.deepEqual([theme.accent, theme.size, theme.text, theme.font], ['#123456', 24, '#000000', 'serif']);
  assert.equal(resolveLectureTheme([...layers, { base: 'board' }]).accent, LECTURE_THEMES.board.accent);
  assert.deepEqual(resolveLectureTheme([null, undefined]), resolveLectureTheme([{ base: 'eevl-light' }]));
  assert.deepEqual(resolveLectureTheme([combineLectureThemes(layers)]), theme);
  assert.deepEqual(['eevl-light', 'eevl-dark', 'board', 'paper'].map(base => resolveLectureTheme([{ base }]).scheme),
    ['light', 'dark', 'dark', 'light']);
  assert.equal(resolveLectureTheme([{ background: '#000000' }]).scheme, 'dark');
});

test('Lecture L2b: contraste conferido com valores de referência e em todos os temas', () => {
  assert.equal(lectureContrast('#000000', '#ffffff'), 21);
  assert.equal(lectureContrast('#777777', '#777777'), 1);
  // #767676 is the lightest gray that reaches AA on white; #777777 does not.
  assert.ok(lectureContrast('#767676', '#ffffff') >= 4.5);
  assert.ok(lectureContrast('#ffffff', '#777777') < 4.5);
  for (const base of Object.keys(LECTURE_THEMES)) {
    const theme = resolveLectureTheme([{ base }]);
    assert.deepEqual(lectureThemeContrastIssues(theme), [], base);
    for (const color of lectureComponentTheme(theme).series) assert.ok(lectureContrast(color, theme.background) >= 3, `${base} ${color}`);
  }
  assert.deepEqual(lectureThemeContrastIssues(resolveLectureTheme([{ text: '#dddddd' }])).map(({ front, back }) => [front, back]),
    [['text', 'background'], ['text', 'surface']]);
});

test('Lecture L2b: recusa campos, cores, fontes e tamanhos fora do contrato', () => {
  for (const [theme, field] of [
    [{}, ''], [null, ''], [{ base: 'toString' }, 'base'], [{ font: 'https://fonts.example/a' }, 'font'], [{ size: 15 }, 'size'],
    [{ size: 20.5 }, 'size'], [{ spacing: 41 }, 'spacing'], [{ accent: 'red;} body{display:none' }, 'accent'], [{ shadow: '#000000' }, 'shadow'],
  ]) assert.equal(lectureThemeProblem(theme)?.field, field);
  assert.deepEqual(lectureThemeFromText({ accent: '#ABCDEF', size: '24', base: 'paper' }), { accent: '#abcdef', size: 24, base: 'paper' });
  assert.equal(lectureThemeProblem(lectureThemeFromText({ size: '1e1' })).field, 'size');
  assert.throws(() => validateLecture({ ...lesson(), theme: { size: 99 } }), { code: 'invalid-theme', path: 'aula.theme.size' });
  const data = lesson();
  data.slides[0].theme = { base: 'outro' };
  assert.throws(() => validateLecture(data), { code: 'invalid-theme', path: 'aula.slides[0].theme.base' });
});

test('Lecture L2b: o tema fica em atributos e a folha derivada não altera o conteúdo', () => {
  const plain = serializeLecture(lesson());
  assert.doesNotMatch(plain, /<style|data-theme/);
  const data = { ...lesson(), theme: { size: 24, base: 'eevl-dark' } };
  data.slides[0].theme = { base: 'paper' };
  const html = serializeLecture(data);
  assert.match(html, /<main data-eevl-lecture-version="1" lang="pt-BR" data-theme-base="eevl-dark" data-theme-size="24">/);
  assert.match(html, /<section id="slide-1" data-theme-base="paper">/);
  assert.match(html, /^main \{ --lecture-background: #101c25;.*--lecture-size: 24px;/m);
  assert.match(html, /^#slide-1 \{ --lecture-background: #fbf7ee;.*--lecture-size: 21px;/m);
  assert.doesNotMatch(html, / style=|url\(|@import|@font-face/);
  assert.equal(html.replace(/<style[\s\S]*<\/style>\n/, '').replace(/ data-theme-[a-z]+="[^"]*"/g, ''), plain);
});

test('Lecture L2b: arquivo de tema do professor com ida e volta e entradas inválidas', () => {
  const theme = { accent: '#0b5394', base: 'paper' };
  const text = serializeLectureTheme('Telecom', theme);
  assert.deepEqual(parseLectureTheme(text), { name: 'Telecom', theme });
  assert.equal(serializeLectureTheme('Telecom', { base: 'paper', accent: '#0b5394' }), text);
  for (const change of [{ version: 2 }, { format: 'outro' }, { name: '' }, { theme: { size: '21' } }, { extra: 1 }]) {
    assert.throws(() => parseLectureTheme(JSON.stringify({ ...JSON.parse(text), ...change })), TypeError);
  }
});

test('Lecture L2b: contrato para componentes traz apenas dados e os tokens do EEVL', () => {
  const contract = lectureComponentTheme(resolveLectureTheme([{ base: 'eevl-dark' }]));
  assert.deepEqual(structuredClone(contract), contract);
  assert.equal(contract.scheme, 'dark');
  assert.equal(contract.tokens['--ink'], LECTURE_THEMES['eevl-dark'].text);
});
