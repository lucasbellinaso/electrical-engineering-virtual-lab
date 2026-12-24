import { LECTURE_STYLE_RULES } from './font.js';

// Slide rules shared by the editor and by the presentation. A slide is laid out in a 960 x 540 plane.
import { LECTURE_CODE_STYLE } from './code.js';

export const LECTURE_STAGE_RULES = `.sheet, .sheet * { box-sizing: border-box; }
.sheet { position: relative; width: 960px; min-height: 540px; padding: 38px 43px 40px; transform-origin: top left; background: var(--lecture-background) center / cover no-repeat; color: var(--lecture-text); font: var(--lecture-size)/1.4 var(--lecture-font); }
.sheet :is(.sheet-title, .title-ghost) { color: var(--lecture-heading); font-size: calc(var(--lecture-size) * 1.762); font-weight: 700; line-height: 1.2; margin: 0 0 22px; overflow-wrap: anywhere; }
.sheet .sheet-title[data-positioned] { position: absolute; display: grid; align-content: center; margin: 0; }
.sheet[data-layout="cover"] .sheet-title[data-positioned] { align-content: end; font-size: calc(var(--lecture-size) * 2.2); text-align: center; }
.sheet .title-ghost { visibility: hidden; margin-bottom: calc(22px - var(--lecture-spacing)); }
.blocks { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--lecture-spacing); align-content: start; }
.object-slot { min-width: 0; }
.object-ghost { visibility: hidden; }
.stage-object { position: relative; border: 2px solid transparent; border-radius: 4px; min-width: 0; }
.stage-object[data-positioned] { position: absolute; }
.object-content { padding: 3px 8px; overflow-wrap: anywhere; }
.stage-object[data-positioned] > .object-content { height: 100%; overflow: auto; }
.object-content :is(p, pre, ul, ol, blockquote, figure, aside, h3) { margin: 0; }
.object-content [data-role="text"] > :is(p, h3):empty::before { content: "\\200b"; }
.object-content h3 { color: var(--lecture-heading); font-size: 1.17em; line-height: 1.2; }
.object-content > [data-area="subtitle"] { color: var(--lecture-muted); font-size: 1.24em; text-align: center; }
.object-content :is(ul, ol) { padding-inline-start: 1.4em; }
.object-content ul { list-style-type: disc; }
.object-content ul ul { list-style-type: circle; }
.object-content ul ul ul { list-style-type: square; }
.object-content ol { list-style-type: decimal; }
.object-content ol ol { list-style-type: lower-alpha; }
.object-content ol ol ol { list-style-type: lower-roman; }
/* As in the presentations of PowerPoint and Google: each level of a list is visibly smaller than the one above. */
.object-content li > :is(ul, ol) { font-size: .85em; }
.object-content pre { background: var(--lecture-surface); border: 1px solid var(--lecture-line); padding: 7px; white-space: pre-wrap; }
.object-content code { font: .86em/1.35 ui-monospace, monospace; white-space: pre-wrap; }
${LECTURE_CODE_STYLE}
.object-content code[data-drawn] { font: inherit; font-size: 1.12em; white-space: normal; }
.object-content code[data-drawn] > svg { display: inline-block; max-width: 100%; overflow: visible; }
.object-content code[data-math="display"][data-drawn] { display: block; text-align: center; margin: .35em 0; }
.object-content code[data-math="display"][data-number]:not([data-number=""]) { display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr); align-items: center; column-gap: .4em; margin: .35em 0; }
.object-content code[data-number]:not([data-number=""])::before { content: ""; }
.object-content code[data-number]:not([data-number=""])::after { content: attr(data-number); justify-self: end; font-family: var(--lecture-font); font-size: .9em; }
.object-content :is(sub, sup) { line-height: 0; }
.object-content table { border-collapse: collapse; width: 100%; font: inherit; }
.object-content :is(table, th, td) { border: 0 solid var(--table-stroke, var(--lecture-line)); }
.object-content table[data-columns] { table-layout: fixed; }
.object-content table:is(:not([data-borders]), [data-borders="all"], [data-borders="inner"]) :is(th, td) { border-width: var(--table-weight, 1px); }
.object-content table[data-borders="inner"] { border-style: hidden; }
.object-content table[data-borders="outer"] { border-width: var(--table-weight, 1px); }
.object-content table[data-borders="horizontal"] :is(th, td) { border-block-width: var(--table-weight, 1px); }
.object-content table[data-borders="rules"], .object-content table[data-borders="rules"] > thead { border-block: var(--table-weight, 1px) solid var(--table-stroke, var(--lecture-line)); }
.object-content :is(th, td) { padding: 6px 9px; text-align: start; vertical-align: middle; }
.object-content :is(th, td)[data-valign="top"] { vertical-align: top; }
.object-content :is(th, td)[data-valign="bottom"] { vertical-align: bottom; }
.stage-object[data-positioned]:has(> .object-content > table) { height: auto !important; }
.stage-object[data-positioned] > .object-content:has(> table) { height: auto; overflow: visible; }
.object-content :is(th, td):empty::before { content: "\\200b"; }
.object-content th { background: var(--lecture-surface); }
.object-content :is(aside, blockquote) { border-inline-start: 4px solid var(--lecture-line); color: var(--lecture-muted); padding-inline-start: 10px; }
.object-content :is(caption, figcaption) { color: var(--lecture-muted); }
.object-content img { display: block; max-width: 100%; height: auto; max-height: 440px; }
.stage-object[data-positioned] > .object-content > img { width: 100%; height: 100%; max-height: none; object-fit: contain; }
.object-content [data-app] { position: relative; box-sizing: border-box; height: 380px; display: grid; place-content: center; justify-items: center; gap: 10px; padding: 16px; text-align: center; background: var(--lecture-surface); border: 1px solid var(--lecture-line); border-radius: 6px; overflow: hidden; }
.stage-object[data-positioned] > .object-content > [data-app] { height: 100%; }
.object-content [data-app] > :is(a, [data-link]) { font-size: 1.15em; font-weight: 600; }
.object-content .app-status { color: var(--lecture-muted); font-size: .85em; }
.object-content .app-status button { font: inherit; padding: 4px 12px; border: 1px solid var(--lecture-accent); border-radius: 6px; color: var(--lecture-accent); background: var(--lecture-background); cursor: pointer; }
.object-content .app-frame { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: #fff; }
.object-content [data-app]:not([data-app-state="open"]) > .app-frame { visibility: hidden; }
.crop-frame { display: block; position: relative; overflow: hidden; aspect-ratio: var(--crop-ratio, 1); width: min(100%, var(--crop-width, 100%), calc(440px * var(--crop-ratio, 1))); }
.crop-frame > img { position: absolute; display: block; max-width: none !important; max-height: none !important; }
.stage-object[data-positioned] > .object-content:has(> .crop-frame) { container-type: size; display: grid; place-items: center; overflow: hidden; }
.stage-object[data-positioned] > .object-content > .crop-frame { width: min(100cqw, calc(100cqh * var(--crop-ratio, 1))); }
.stage-object[data-free] { pointer-events: none; }
.stage-object[data-free] > .object-content { padding: 0; overflow: visible; }
.object-content [data-shape] { height: 100%; display: flex; align-items: center; justify-content: center; text-align: center; padding: 4px 10px; line-height: 1.25; }
.object-content [data-shape] > svg { position: absolute; left: -2px; top: -2px; overflow: visible; }
.object-content [data-shape] > svg > [data-hit] { fill: none; stroke: none; }
.object-content .shape-label { position: relative; min-width: 0; pointer-events: auto; }
.object-content [data-shape] > div.shape-label { max-width: 100%; }
.object-content [data-shape] > div.shape-label :is(ul, ol) { text-align: left; }
.object-content [data-shape] > div.shape-label h3 { color: inherit; }
.object-content :is([data-shape="line"], [data-shape="arrow"]) > .shape-label { background: var(--lecture-background); padding: 0 6px; }
.object-content :is(a, [data-link]) { color: var(--lecture-accent); text-decoration: underline; }
.object-content [data-ref] { color: var(--lecture-accent); text-decoration: none; white-space: nowrap; }
.object-content a[data-ref]:is(:hover, :focus-visible) { text-decoration: underline; }
.object-content [data-ref][data-missing] { padding: 0 .25em; border-radius: 3px; background: #ffd23f; color: #7a1020; font-weight: 700; }
.object-content [data-generated] > p { padding-inline-start: 2.2em; text-indent: -2.2em; margin-bottom: .45em; }
.sheet[data-slide-number]::after { content: attr(data-slide-number); position: absolute; right: 22px; bottom: 12px; z-index: 1; color: var(--lecture-muted); font-size: 14px; line-height: 1; pointer-events: none; }
${LECTURE_STYLE_RULES}`;
