import { sha256Text } from '../evlm/sha256.js';
import { EEVL_SITE, isLectureApp, lectureAppSource } from './app.js';
import { cropLectureImage } from './crop.js';
import { serializeLecture } from './document.js';
import { lecturePlayer } from './player.js';
import { lectureReadingSource } from './reading.js';
import { lectureCodeSource } from './code.js';
import { lectureShapeSource } from './shape.js';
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
${READING} .object-content${FREE} > :is([data-role="text"], blockquote) > :is(p, h3):empty { display: none; }
${READING} .object-content${FREE} > :is([data-role="text"], blockquote) > * + h3 { margin-top: 1.3em; }
${READING} .object-content${FREE} li + li, ${READING} .object-content${FREE} li > :is(ul, ol) { margin-top: .25em; }
${READING} .object-content${FREE}:has(> table) { overflow-x: auto; overflow-wrap: break-word; }
${READING} .object-content${FREE} img { width: min(100%, var(--width, 100%)); height: auto; max-height: 85vh; margin-inline: auto; object-fit: contain; }
${READING} .stage-object:not([data-positioned])${FREE} img { width: auto; }
${READING} .object-content${FREE}:has(> .crop-frame) { container-type: normal; display: block; }
${READING} .object-content${FREE} .crop-frame { margin-inline: auto; }
${READING} .stage-object[data-positioned]${FREE} .crop-frame { width: min(100%, var(--width)); }
${READING} .object-content${FREE} .crop-frame > img { width: auto; height: auto; max-height: none; margin: 0; object-fit: fill; }
${READING} .object-content${FREE} figcaption { margin-top: .4em; text-align: center; }
${READING} .object-content${FREE} > [data-app] { height: min(35rem, 80vh); }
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
[data-lecture-flow] .object-content > [data-app] { height: 70vh !important; }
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
.lecture-position { white-space: nowrap; font-variant-numeric: tabular-nums; }
@media (max-width: 480px) { .lecture-bar { gap: 5px; padding: 6px; } .lecture-bar select { flex: 1; } .lecture-position { display: none; } .lecture-bar [data-mode] { padding: 0 9px; } }
@media (max-width: 800px) { .lecture-name { display: none; } }
:fullscreen .lecture-bar { position: fixed; inset: auto 0 0; opacity: 0; }
:fullscreen .lecture-bar:is(:hover, :focus-within) { opacity: 1; }
@page { size: 960px 540px; margin: 0; }
@page reading { size: A4; margin: 16mm 18mm; }
@media print {
* { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.lecture-bar, ${SLIDES} main > h1, ${READING} main[data-cover] > h1 { display: none !important; }
${SLIDES} main > section, [data-lecture-player] main > section[hidden] { display: block !important; padding: 0; border: 0; break-after: page; }
[data-lecture-player] main > section:last-of-type { break-after: auto; }
[data-lecture-live], .app-status { display: none !important; }
/* An open application is printed as it is. The others leave their title and address. */
.object-content [data-app-state="open"] > a { visibility: hidden; }
.object-content [data-app] > a::after { content: attr(href); display: block; font-size: .7em; font-weight: 400; overflow-wrap: anywhere; }
.sheet-frame { width: auto !important; height: auto !important; }
.sheet { transform: none !important; zoom: var(--lecture-print, 1); min-height: 539px; margin-inline: auto; }
${READING} main { page: reading; min-height: 0; }
${READING} main > h1 { max-width: none; padding: 0 0 .6rem; }
${READING} main > section { padding: .7rem 0 !important; }
${READING} main > section:is([data-theme-base], [data-theme-background]) { padding: 1rem !important; }
${READING} .sheet { min-height: 0; }
${READING} :is(.sheet-title, .reading-section) { break-after: avoid; }
${READING} .drawing { break-inside: avoid; }
${READING} .object-content${FREE} > [data-app]:not([data-app-state="open"]) { height: auto; }
.object-content :is(pre, tr, img) { break-inside: avoid; }
}`;

const cspHash = text => {
  const bytes = sha256Text(text).match(/../g).map(pair => parseInt(pair, 16));
  return `'sha256-${btoa(String.fromCharCode(...bytes))}'`;
};

/**
 * Lesson file for the student: the canonical HTML plus the presentation engine, under its own CSP.
 * `equations` are the drawings of createLectureMath. An equation without one is shown as LaTeX.
 * `site` is where the applications open: the EEVL site, or a local copy in the checks.
 * `views` is the source of a project function (document) => views for the engine. Never pass user text.
 */
export function buildLecturePage(document, { views = '', equations = [], site = EEVL_SITE } = {}) {
  // Only a lesson with applications can reach the site, and only for them.
  const apps = document.slides.some(({ objects }) => objects.some(({ content }) => isLectureApp(content)));
  const lesson = serializeLecture(document);
  const theme = `\n${lectureThemeStylesheet(document, true)}\n`;
  const rules = `\n${LECTURE_STAGE_RULES}\n${PLAYER_RULES}\n`;
  const script = `(${lecturePlayer})(document, ${views ? `(${views})(document)` : '{}'}, ${lectureShapeSource()}, ${cropLectureImage}, ${apps ? lectureAppSource(site) : 'null'}, ${lectureTableSource()}, ${lectureReadingSource()}, ${lectureCodeSource()});`;
  if (/<\/script|<!-{2}/i.test(script)) throw new Error('O motor contém um delimitador de HTML.');
  const policy = ["default-src 'none'", "base-uri 'none'", "form-action 'none'", `img-src 'self' data:${apps ? ` ${site}logoEEVL.svg` : ''}`, ...(apps ? [`frame-src ${site}`] : []),
    `script-src ${cspHash(script)}`, `style-src ${cspHash(theme)} ${cspHash(rules)}`].join('; ');
  const styles = `<style data-eevl-lecture-theme>${theme}</style>\n<style data-eevl-lecture-player>${rules}</style>\n`;
  const [, start, end] = /^([\s\S]*?<title>[^<]*<\/title>\n)(?:<style[\s\S]*?<\/style>\n)?([\s\S]*)<\/body>\n<\/html>\n$/.exec(lesson);
  const drawings = equations.filter(({ svg }) => svg).map(({ svg }) => svg).join('\n');
  const math = drawings && `<template data-eevl-lecture-math>\n${drawings}\n</template>\n`;
  return `${start.replace('<meta charset="utf-8">\n', () => `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy}">\n`)
  }${styles}${end}${math}<script data-eevl-lecture-player>${script}</script>\n</body>\n</html>\n`;
}
