import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';

const [bundle, output] = process.argv.slice(2);
if (!bundle || !output) throw new Error('Uso: node scripts/build-lecture-l2-offline.mjs bundle.js editor.html');
const source = new URL('../experiments/lecture-l2/', import.meta.url);
const [template, css, js, reference] = await Promise.all([
  new URL('index.html', source), new URL('editor.css', source), bundle,
  new URL('../lecture-l1/sistemas-arquivos.html', source),
].map(path => readFile(path, 'utf8').then(text => text.replace(/\r\n?/g, '\n'))));
// Math fonts travel as data for FontFace. The KaTeX rules lose their addresses, which file:// cannot use.
const vendor = new URL('../assets/vendor/katex/', import.meta.url);
const katexCss = (await readFile(new URL('katex.min.css', vendor), 'utf8')).replace(/@font-face\{[^}]*\}/g, '');
const fontNames = (await readdir(new URL('fonts/', vendor))).filter(name => name.endsWith('.ttf')).sort();
const fonts = JSON.stringify(Object.fromEntries(await Promise.all(fontNames.map(async name =>
  [name, (await readFile(new URL(`fonts/${name}`, vendor))).toString('base64')]))));
const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
if (/<\/script/i.test(js)) throw new Error('O bundle contém um delimitador de script.');
const main = reference.match(/<main\b[\s\S]*<\/main>/)?.[0];
if (!main) throw new Error('Documento de referência inválido.');
const site = 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/';
const apps = JSON.stringify(JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8'))
  .filter(app => app.status === 'available').map(({ id, title, description, keywords, path, lessonView }) => ({ id, title, description, keywords, path, lessonView }))).replaceAll('<', '\\u003c');
const policy = `default-src 'none'; script-src ${hash(js)}; style-src ${hash(css)} ${hash(katexCss)}; img-src data: ${site}logoEEVL.svg; frame-src ${site}; base-uri 'none'; form-action 'none'`;
const html = template.replace(/(<meta http-equiv="Content-Security-Policy" content=")[^"]+/, (_match, prefix) => prefix + policy)
  .replace(/ *<link rel="icon"[^>]*>\n/, '')
  .replace('<link rel="stylesheet" href="./editor.css">', () => `<style>${css}</style>\n  <style>${katexCss}</style>`)
  .replace('<script type="module" src="./editor.js"></script>',
    () => `<template id="lecture-reference">${main}</template>\n<script type="application/json" id="lecture-apps">${apps}</script>\n<script type="application/json" id="lecture-math-fonts">${fonts}</script>\n<script type="module">${js}</script>`);
await writeFile(output, html, 'utf8');
