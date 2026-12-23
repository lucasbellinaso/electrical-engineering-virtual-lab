import { sha256Text } from '../evlm/sha256.js';
import { EEVL_SITE, isLectureApp, lectureAppSource } from './app.js';
import { cropLectureImage } from './crop.js';
import { serializeLecture } from './document.js';
import { lecturePlayer } from './player.js';
import { lectureShapeSource } from './shape.js';
import { LECTURE_STAGE_RULES } from './stage-style.js';
import { lectureTableSource } from './table.js';
import { lectureThemeStylesheet } from './theme.js';

const PLAYER_RULES = `[hidden] { display: none !important; }
[data-lecture-measure] [data-lecture-live] { display: none; }
@media screen {
[data-lecture-player] body { margin: 0; height: 100vh; height: 100dvh; display: grid; grid-template-rows: minmax(0, 1fr) auto; background: #102a49; }
[data-lecture-player] main { min-height: 0; overflow: hidden; touch-action: pan-y pinch-zoom; }
[data-lecture-player] main > h1, .lecture-announcement { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
[data-lecture-player] main > section { box-sizing: border-box; height: 100%; padding: 0; border: 0; margin: 0; overflow: hidden auto; touch-action: pan-y pinch-zoom; display: grid; place-content: safe center; }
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
}
main .sheet:focus { outline: none; }
main :focus-visible:not(.sheet) { outline: 3px solid var(--lecture-accent); outline-offset: 2px; }
.lecture-bar { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 6px 12px; background: #102a49; color: #f3f8ff; font: 16px/1.4 system-ui, sans-serif; }
.lecture-bar :is(button, select) { font: inherit; min-width: 44px; min-height: 40px; color: #f3f8ff; background: #1d3f68; border: 1px solid #7494b6; border-radius: 6px; cursor: pointer; }
.lecture-bar select { min-width: 0; max-width: 45vw; padding: 0 8px; text-overflow: ellipsis; }
.lecture-bar button:hover { background: #2a5688; }
.lecture-bar [aria-disabled="true"] { opacity: .5; cursor: default; }
.lecture-bar :focus-visible { outline: 3px solid #9fdcff; outline-offset: 2px; }
.lecture-name { margin-inline-end: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lecture-position { white-space: nowrap; font-variant-numeric: tabular-nums; }
@media (max-width: 800px) { .lecture-name { display: none; } }
:fullscreen .lecture-bar { position: fixed; inset: auto 0 0; opacity: 0; }
:fullscreen .lecture-bar:is(:hover, :focus-within) { opacity: 1; }
@page { size: 960px 540px; margin: 0; }
@media print {
* { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.lecture-bar, [data-lecture-player] main > h1 { display: none !important; }
[data-lecture-player] main > section, [data-lecture-player] main > section[hidden] { display: block !important; padding: 0; border: 0; break-after: page; }
[data-lecture-player] main > section:last-of-type { break-after: auto; }
[data-lecture-live], .app-status { display: none !important; }
/* An open application is printed as it is. The others leave their title and address. */
.object-content [data-app-state="open"] > a { visibility: hidden; }
.object-content [data-app] > a::after { content: attr(href); display: block; font-size: .7em; font-weight: 400; overflow-wrap: anywhere; }
.sheet-frame { width: auto !important; height: auto !important; }
.sheet { transform: none !important; zoom: var(--lecture-print, 1); min-height: 539px; margin-inline: auto; }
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
  const script = `(${lecturePlayer})(document, ${views ? `(${views})(document)` : '{}'}, ${lectureShapeSource()}, ${cropLectureImage}, ${apps ? lectureAppSource(site) : 'null'}, ${lectureTableSource()});`;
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
