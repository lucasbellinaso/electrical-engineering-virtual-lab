// Real equations of Office: how many become LaTeX that KaTeX accepts. The files are not in this repository.
// node equations.mjs <src of PPTX2HTML> <folder of .docx>
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import katex from '../../../assets/vendor/katex/katex.mjs';
import { ommlToLatex } from './omml.js';

const [source, folder] = process.argv.slice(2), load = file => import(pathToFileURL(resolve(source, file)));
const [{ ZipArchive }, { parseXml }] = await Promise.all(['util/zip.js', 'util/xml.js'].map(load));
const sum = { equations: 0, accepted: 0, lost: {} };
const find = node => (node.name === 'm:oMath' ? [node] : (node.children ?? []).flatMap(find));
for (const file of readdirSync(folder).filter(name => name.endsWith('.docx'))) {
  for (const node of find(parseXml(new ZipArchive(readFileSync(join(folder, file))).text('word/document.xml')))) {
    const { latex, lost } = ommlToLatex(node); sum.equations += 1;
    for (const name of lost) sum.lost[name] = (sum.lost[name] ?? 0) + 1;
    try { katex.renderToString(latex, { throwOnError: true, strict: false, displayMode: true }); sum.accepted += 1; } catch (error) { console.log(file, latex, error.message); }
  }
}
console.log(sum);
