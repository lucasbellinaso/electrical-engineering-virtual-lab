import test from 'node:test';
import assert from 'node:assert/strict';
import {runScript} from './helpers/run-script.mjs';
import {renderHeadlessFigure} from '../experiments/script-studio/headless-figures.js';
test('headless SVG consumes actual export snapshot, preserves escaped labels and log axis',async()=>{
 const r=await runScript("semilogx([1 10 100],[2 4 6]); title('A & B < C'); exportgraphics(gcf,'figures/a.svg');",{mode:'fast'});
 assert.equal(r.ok,true,JSON.stringify(r.error));const svg=await renderHeadlessFigure(r.figureExports[0]).text();
 assert.match(svg,/A &amp; B &lt; C/);assert.match(svg,/<path d="M/);assert.match(svg,/clip-path/);assert.doesNotMatch(svg,/NaN|Infinity/);
});
test('unsupported plot and PNG fail explicitly',async()=>{
 const r=await runScript("bar([1 2 3]); exportgraphics(gcf,'a.svg');",{mode:'fast'});
 assert.equal(r.ok,true,JSON.stringify(r.error));assert.throws(()=>renderHeadlessFigure(r.figureExports[0]),/Unsupported/);
 assert.throws(()=>renderHeadlessFigure({...r.figureExports[0],format:'png'}),/PNG/);
});
