import { sha256Text } from '../evlm/sha256.js';
import { EEVL_SITE, isLectureApp, isLectureAppInside, lectureAppLink, lectureAppSource } from './app.js';
import { cropLectureImage } from './crop.js';
import { serializeLecture } from './document.js';
import { lectureAppElement } from './embedded-app.js';
import { hasLectureNarration, lectureNarrationSource } from './narration.js';
import { lecturePlayer } from './player.js';
import { isLectureQuestion, lectureAsksCode } from './question.js';
import { lectureQuestionsSource } from './question-view.js';
import { lectureReadingSource } from './reading.js';
import { lectureCodeSource } from './code.js';
import { LECTURE_SCORM_RULES, lectureScorm } from './scorm.js';
import { lectureShapeSource } from './shape.js';
import { isLectureSimPart, lectureSimulationSource } from './sim.js';
import { LECTURE_STAGE_RULES } from './stage-style.js';
import { lectureTableSource } from './table.js';
import { lectureThemeStylesheet } from './theme.js';

const READING = '[data-lecture-reading]';
// As specific as the player alone, so that the rules below for a narrow screen or for paper still win.
const SLIDES = `[data-lecture-player]:where(:not(${READING}))`;
// Everything but the drawings, which keep the plane of the slide.
const FREE = ':not(.drawing *)';
const READING_RULES = `.holder, .drawing-plane { display: contents; }
.reading-section { display: none; }
${SLIDES} [data-show="reading"], ${READING} [data-show="slides"] { display: none !important; }
${READING} main { background: var(--lecture-background); }
${READING} main > h1 { box-sizing: border-box; max-width: 48rem; margin: 0 auto; padding: 2.4rem 1.25rem .6rem; font-size: 2.1rem; }
${READING} main > section { display: block; padding: 1.1rem max(1.25rem, calc((100% - 45.5rem) / 2)); border: 0; margin: 0; }
${READING} main > section[data-continues] { padding-top: 0; }
${READING} main > section:is([data-theme-base], [data-theme-background]) { padding-block: 1.8rem; margin-block: 1.1rem; }
${READING} main > section:last-of-type { padding-bottom: 4rem; }
${READING} .reading-section { display: block; margin: 1.4rem 0 1.1rem; padding-top: 1.1rem; border-top: 1px solid var(--lecture-line); color: var(--lecture-heading); font: 700 1.8rem/1.2 var(--lecture-font); }
${READING} .sheet-frame { width: auto !important; height: auto !important; }
${READING} .sheet { width: auto; min-height: 0; padding: 0; background-color: transparent; font-size: 1.125rem; line-height: 1.65; transform: none !important; }
${READING} section:not([data-backdrop]) .sheet { background-image: none !important; }
${READING} section[data-backdrop] .sheet { padding: 1.6rem; border-radius: 8px; }
${READING} .sheet .sheet-title { position: static; display: block; width: auto !important; height: auto !important; margin: 0 0 .7rem; font-size: 1.45rem !important; text-align: start !important; rotate: none !important; }
${READING} .sheet[data-layout="cover"] .sheet-title { font-size: 2.1rem !important; }
${READING} [data-continues] .sheet-title { display: none; }
${READING} .sheet[data-slide-number]::after { right: 0; top: .5rem; bottom: auto; font-size: .85rem; }
${READING} [data-backdrop] .sheet[data-slide-number]::after { right: 1rem; top: 1rem; color: inherit; }
${READING} .sheet[data-slide-number] .sheet-title { padding-inline-end: 4rem; }
${READING} [data-continues] .sheet::after { display: none; }
${READING} .title-ghost${FREE}, ${READING} .object-ghost${FREE} { display: none; }
${READING} .blocks { gap: 1rem; min-height: 0 !important; }
${READING} :is(.blocks, .holder:not(.drawing) > .drawing-plane) > * { order: var(--order, 0); min-width: 0; }
${READING} .stage-object${FREE} { position: static; width: auto !important; height: auto !important; border: 0; }
${READING} .object-content${FREE} { height: auto; padding: 0; overflow: visible; }
${READING} .stage-object${FREE} [data-size] { font-size: inherit !important; }
${READING} .object-content${FREE} > [data-area="subtitle"] { font-size: 1.15em; text-align: start; }
${READING} .object-content${FREE} > :is([data-role="text"], blockquote) > * + * { margin-top: .75em; }
${READING} .object-content${FREE} > :is([data-role="text"], blockquote) > :is(p, h3, h4, h5):empty { display: none; }
${READING} .object-content${FREE} > :is([data-role="text"], blockquote) > * + :is(h3, h4, h5) { margin-top: 1.3em; }
${READING} .object-content${FREE} li + li, ${READING} .object-content${FREE} li > :is(ul, ol) { margin-top: .25em; }
${READING} .object-content${FREE}:has(> table) { overflow-x: auto; overflow-wrap: break-word; }
${READING} .object-content${FREE} img { width: min(100%, var(--width, 100%)); height: auto; max-height: 85vh; margin-inline: auto; object-fit: contain; }
${READING} .stage-object:not([data-positioned])${FREE} img { width: auto; }
${READING} .object-content${FREE}:has(> .crop-frame) { container-type: normal; display: block; }
${READING} .object-content${FREE} .crop-frame { margin-inline: auto; }
${READING} .stage-object[data-positioned]${FREE} .crop-frame { width: min(100%, var(--width)); }
${READING} .object-content${FREE} .crop-frame > img { width: auto; height: auto; max-height: none; margin: 0; object-fit: fill; }
${READING} .object-content${FREE} figcaption { margin-top: .4em; text-align: center; }
${READING} .object-content${FREE} > :is([data-app], [data-sim]) { height: min(35rem, 80vh); }
${READING} .drawing { display: block; position: relative; overflow: hidden; contain: size layout; margin-inline: auto; font: var(--lecture-size)/1.4 var(--lecture-font); }
${READING} .drawing > .drawing-plane { position: absolute; left: 0; top: 0; width: 874px; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--lecture-spacing); align-content: start; transform-origin: 0 0; }`;

const PLAYER_RULES = `[hidden] { display: none !important; }
[data-lecture-measure] [data-lecture-live] { display: none; }
${READING_RULES}
main > section[data-skip] { display: none !important; }
@media screen {
[data-lecture-player] body { margin: 0; height: 100vh; height: 100dvh; display: grid; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr); background: #102a49; }
[data-lecture-player] main { min-height: 0; overflow: hidden; touch-action: pan-y pinch-zoom; }
${READING} main { overflow: hidden auto; touch-action: auto; outline: 0; }
${SLIDES} main > h1, .lecture-announcement { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
${READING} main[data-cover] > h1 { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); }
${SLIDES} main > section { box-sizing: border-box; height: 100%; padding: 0; border: 0; margin: 0; overflow: hidden auto; touch-action: pan-y pinch-zoom; display: grid; place-content: safe center; }
[data-lecture-player] .sheet-frame { margin: 0; }
[data-lecture-player]:not([data-lecture-measure]) [data-lecture-copy] { display: none; }
[data-lecture-flow] main > section { display: block; }
[data-lecture-flow] .sheet { width: auto; min-height: 100%; padding: 20px 14px; }
[data-lecture-flow] .sheet .sheet-title[data-positioned] { position: relative; left: 0 !important; top: 0 !important; width: auto !important; height: auto !important; margin-bottom: 22px; }
[data-lecture-flow] .title-ghost { display: none; }
[data-lecture-flow] .stage-object[data-positioned] { position: relative; left: 0 !important; top: 0 !important; width: auto !important; height: auto !important; }
[data-lecture-flow] .stage-object[data-positioned] > .object-content > img { height: auto; }
[data-lecture-flow] .stage-object[data-positioned] > .object-content:has(> .crop-frame) { container-type: normal; display: block; }
[data-lecture-flow] .stage-object[data-positioned] > .object-content > .crop-frame { width: min(100%, var(--crop-width, 100%), calc(440px * var(--crop-ratio, 1))); }
[data-lecture-flow] .blocks { min-height: 0 !important; }
[data-lecture-flow] .object-content > :is([data-app], [data-sim]) { height: 70vh !important; }
[data-lecture-flow] .object-ghost { display: none; }
/* What waits for its click. Only on the screen: paper and the reading show everything. */
${SLIDES} [data-lecture-waiting] { visibility: hidden !important; }
}
main .sheet:focus, main:focus { outline: none; }
main :focus-visible:not(.sheet) { outline: 3px solid var(--lecture-accent); outline-offset: 2px; }
.lecture-bar { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 6px 12px; background: #102a49; color: #f3f8ff; font: 16px/1.4 system-ui, sans-serif; }
.lecture-bar :is(button, select) { font: inherit; min-width: 44px; min-height: 40px; color: #f3f8ff; background: #1d3f68; border: 1px solid #7494b6; border-radius: 6px; cursor: pointer; }
.lecture-bar select { min-width: 0; max-width: 45vw; padding: 0 8px; text-overflow: ellipsis; }
.lecture-bar button:hover { background: #2a5688; }
.lecture-bar [aria-disabled="true"] { opacity: .5; cursor: default; }
.lecture-bar :focus-visible { outline: 3px solid #9fdcff; outline-offset: 2px; }
.lecture-name { margin-inline-end: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lecture-bar [data-mode] { padding: 0 14px; font-weight: 600; }
.lecture-bar { position: relative; }
.lecture-menu { position: absolute; z-index: 5; inset: auto 8px calc(100% + 6px) auto; display: grid; gap: 4px; width: min(20rem, calc(100vw - 16px)); box-sizing: border-box; padding: 8px; background: #17365a; border: 1px solid #7494b6; border-radius: 8px; box-shadow: 0 6px 24px #0008; }
.lecture-bar .lecture-menu button { text-align: start; padding: 0 12px; }
.lecture-menu p { margin: 0; padding: 2px 4px 4px; font-size: 14px; }
.lecture-bar [data-wide] { display: none; }
.lecture-position { white-space: nowrap; font-variant-numeric: tabular-nums; }
@media (max-width: 480px) { .lecture-bar { gap: 5px; padding: 6px; } .lecture-bar select { flex: 1; } .lecture-position { display: none; } .lecture-bar [data-mode] { padding: 0 9px; } .lecture-bar [data-fullscreen] { display: none; } .lecture-bar [data-wide] { display: block; } }
@media (max-width: 800px) { .lecture-name { display: none; } }
:fullscreen .lecture-bar { position: fixed; inset: auto 0 0; opacity: 0; }
:fullscreen .lecture-bar:is(:hover, :focus-within) { opacity: 1; }
/* While the pictures of the applications are taken: every slide is laid out, below a curtain. */
.lecture-curtain { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-content: center; justify-items: center; gap: 16px; padding: 20px; background: #102a49; color: #f3f8ff; font: 18px/1.4 system-ui, sans-serif; text-align: center; }
.lecture-curtain p { margin: 0; }
.lecture-curtain button { min-height: 44px; padding: 0 20px; font: inherit; color: #f3f8ff; background: #1d3f68; border: 1px solid #7494b6; border-radius: 6px; cursor: pointer; }
[data-lecture-still] main { position: relative; overflow: hidden; }
[data-lecture-still] main > section { position: absolute; inset: 0; display: block; overflow: hidden; }
[data-lecture-still] .sheet-frame { width: auto !important; height: auto !important; }
[data-lecture-still][data-lecture-player] [data-show="reading"]:has(> .object-content > :is([data-app], [data-sim])) { display: block !important; }
[data-lecture-still][data-lecture-player] [data-lecture-waiting] { visibility: visible !important; }
@page { size: 960px 540px; margin: 0; }
@page reading { size: A4; margin: 16mm 18mm; }
@media print {
* { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.lecture-bar, ${SLIDES} main > h1, ${READING} main[data-cover] > h1 { display: none !important; }
${SLIDES} main > section, [data-lecture-player] main > section[hidden] { display: block !important; padding: 0; border: 0; break-after: page; }
/* A slide that fits a page is one box of its size, that nothing divides. */
${SLIDES} main > section[data-lecture-page] { box-sizing: border-box; height: 539px; overflow: hidden; contain: size layout; break-inside: avoid; box-shadow: 0 2px 0 var(--lecture-background); }
${SLIDES} [data-lecture-page] .sheet { zoom: 1; min-height: calc(539px / var(--lecture-print, 1)); transform: scale(var(--lecture-print, 1)) !important; transform-origin: 50% 0 !important; }
[data-lecture-player] main > section:last-of-type { break-after: auto; }
[data-lecture-live], .app-status { display: none !important; }
/* The picture of an application takes its place (exportPaper in player.js). */
.object-content [data-app-still] > :not(.app-picture) { display: none !important; }
.lecture-curtain { display: none !important; }
${READING} .object-content${FREE} > [data-app-still] { height: auto !important; padding: 0; break-inside: avoid; }
${READING} .object-content${FREE} > [data-app-still] > .app-picture { position: static; width: 100% !important; height: auto !important; max-height: 230mm; }
/* An open application is printed as it is. The others leave their title and address. */
.object-content [data-app-state="open"] > a { visibility: hidden; }
.object-content :is([data-app], [data-sim]) > a::after { content: attr(href); display: block; font-size: .7em; font-weight: 400; overflow-wrap: anywhere; }
.sheet-frame { width: auto !important; height: auto !important; }
.sheet { transform: none !important; zoom: var(--lecture-print, 1); min-height: 539px; margin-inline: auto; }
/* All of the page, or what comes after the lesson would ask for another paper. Firefox divides a column between pages, and not a grid. */
${READING} body { page: reading; }
${READING} main { min-height: 0; }
${READING} .blocks { display: flex; flex-direction: column; }
${READING} .blocks > * { flex: none; }
${READING} main > h1 { max-width: none; padding: 0 0 .6rem; }
${READING} main > section { padding: .7rem 0 !important; }
${READING} main > section:is([data-theme-base], [data-theme-background]) { padding: 1rem !important; }
${READING} .sheet { min-height: 0; }
${READING} :is(.sheet-title, .reading-section) { break-after: avoid; }
${READING} .drawing { break-inside: avoid; }
${READING} .object-content${FREE} > :is([data-app], [data-sim]):not([data-app-state="open"]) { height: auto; }
.object-content :is(pre, tr, img, figure, table, blockquote, [data-role="question"]) { break-inside: avoid; }
.object-content caption { break-after: avoid; }
/* There is nothing to scroll on paper. */
.stage-object[data-positioned] > .object-content, ${READING} .object-content${FREE}:has(> table) { overflow: visible; }
}`;

// Between the slide and the bar. Only a lesson with narration has it.
const NARRATION_RULES = `@media screen { [data-lecture-player] body { grid-template-rows: minmax(0, 1fr) auto auto; } .lecture-bar { grid-row: 3; } }
.lecture-narration { grid-row: 2; padding: 6px 12px; background: #17365a; color: #f3f8ff; font: 16px/1.45 system-ui, sans-serif; }
.narration-caption { max-width: 60rem; max-height: min(7.25em, 26vh); overflow: hidden auto; margin: 0 auto 4px; }
.narration-caption p { margin: 0; }
.narration-caption p + p { margin-top: .4em; }
.narration-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; max-width: 60rem; margin: 0 auto; }
.narration-row input { flex: 1 1 8rem; min-width: 0; height: 32px; margin: 0; accent-color: #9fdcff; }
.narration-time { white-space: nowrap; font-variant-numeric: tabular-nums; }
.narration-note:empty { display: none; }
.lecture-narration button { font: inherit; min-height: 40px; padding: 0 12px; color: #f3f8ff; background: transparent; border: 1px solid #7494b6; border-radius: 6px; cursor: pointer; }
.lecture-narration button[aria-pressed="true"] { background: #2a5688; }
.lecture-narration :focus-visible { outline: 3px solid #9fdcff; outline-offset: 2px; }
@media print { .lecture-narration { display: none !important; } }`;

const cspHash = text => {
  const bytes = sha256Text(text).match(/../g).map(pair => parseInt(pair, 16));
  return `'sha256-${btoa(String.fromCharCode(...bytes))}'`;
};

/**
 * Lesson file for the student: the canonical HTML plus the presentation engine, under its own CSP.
 * `equations` are the drawings of createLectureMath. An equation without one is shown as LaTeX.
 * `site` is where the applications open: the EEVL site, or a local copy in the checks.
 * `packages` are the applications that go inside the file, from buildLectureApp. One that asks for it and has no package opens from the site.
 * The parts of a simulation (sim.js) open from the site too.
 * `engine` is the one of data/lecture-script-engine.json, for a lesson with scripts: it goes as text, and only then the policy accepts a Worker.
 * `scorm`: the page is for a SCORM activity (scorm.js), and the questions keep their answers there.
 * `views` is the source of a project function (document) => views for the engine. Never pass user text.
 */
export function buildLecturePage(document, { views = '', equations = [], packages = [], engine = '', site = EEVL_SITE, scorm = false } = {}) {
  // Only a lesson with applications can reach the site, and only for the ones that are not in the file.
  const contents = document.slides.flatMap(({ objects }) => objects.map(({ content }) => content)).filter(isLectureApp);
  const asks = document.slides.some(({ objects }) => objects.some(({ content }) => isLectureQuestion(content)));
  const speaks = hasLectureNarration(document);
  const apps = contents.length > 0;
  const sims = document.slides.some(({ objects }) => objects.some(({ content }) => isLectureSimPart(content)));
  const folder = address => address.replace(/index\.html$/, '');
  const packageOf = content => isLectureAppInside(content) && packages.find(({ id, page }) => id === content.attrs['data-app'] && folder(EEVL_SITE + page) === folder(lectureAppLink(content).attrs.href));
  const inside = [...new Set(contents.map(packageOf).filter(Boolean))];
  const outside = sims || contents.some(content => !packageOf(content));
  const lesson = serializeLecture(document);
  const theme = `\n${lectureThemeStylesheet(document, true)}\n`;
  const rules = `\n${LECTURE_STAGE_RULES}\n${PLAYER_RULES}\n${speaks ? `${NARRATION_RULES}\n` : ''}${scorm ? `${LECTURE_SCORM_RULES}\n` : ''}`;
  // A part of a simulation and an application open in their elements in the same way.
  const mount = sims ? `element => (element.hasAttribute('data-sim') ? ${lectureSimulationSource(site)} : ${apps ? lectureAppSource(site) : '() => {}'})(element)` : apps ? lectureAppSource(site) : 'null';
  const questions = asks && lectureQuestionsSource(!!engine, lectureAsksCode(document));
  const player = `(${lecturePlayer})(document, ${views ? `(${views})(document)` : '{}'}, ${lectureShapeSource()}, ${cropLectureImage}, ${mount}, ${lectureTableSource()}, ${lectureReadingSource()}, ${lectureCodeSource()}${asks ? `, ${scorm ? `(document, lang, options) => (${questions})(document, lang, { ...options, storage: session.storage })` : questions}` : speaks ? ', null' : ''}${speaks ? `, ${lectureNarrationSource()}` : ''});`;
  const script = scorm ? `{ const session = (${lectureScorm})(window);\n${player} }` : player;
  if (/<\/script|<!-{2}/i.test(script)) throw new Error('O motor contém um delimitador de HTML.');
  const policy = ["default-src 'none'", "base-uri 'none'", "form-action 'none'", `img-src 'self' data:${outside ? ` ${site}logoEEVL.svg` : ''}`, ...(outside ? [`frame-src ${site}`] : []), ...(engine ? ['worker-src blob:'] : []), ...(speaks ? ['media-src blob: data:'] : []),
    // A frame with its content in the lesson follows the policy of the lesson.
    `script-src ${[script, ...inside.map(app => app.script)].map(cspHash).join(' ')}`, `style-src ${[theme, rules, ...inside.map(app => app.style)].map(cspHash).join(' ')}`].join('; ');
  const styles = `<style data-eevl-lecture-theme>${theme}</style>\n<style data-eevl-lecture-player>${rules}</style>\n`;
  const [, start, end] = /^([\s\S]*?<title>[^<]*<\/title>\n)(?:<style[\s\S]*?<\/style>\n)?([\s\S]*)<\/body>\n<\/html>\n$/.exec(lesson);
  const drawings = equations.filter(({ svg }) => svg).map(({ svg }) => svg).join('\n');
  const math = drawings && `<template data-eevl-lecture-math>\n${drawings}\n</template>\n`;
  if (/[^A-Za-z0-9+/=]/.test(engine)) throw new Error('O motor de scripts não está em Base64.');
  const scripts = engine && `<template data-eevl-lecture-engine>${engine}</template>\n`;
  return `${start.replace('<meta charset="utf-8">\n', () => `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy}">\n`)
  }${styles}${end}${math}${inside.map(lectureAppElement).join('')}${scripts}<script data-eevl-lecture-player>${script}</script>\n</body>\n</html>\n`;
}
