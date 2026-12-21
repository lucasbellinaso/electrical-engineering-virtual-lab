import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const [bundle, output] = process.argv.slice(2);
if (!bundle || !output) throw new Error('Uso: node scripts/build-lecture-l2-offline.mjs bundle.js editor.html');
const source = new URL('../experiments/lecture-l2/', import.meta.url);
const [template, css, js, reference] = await Promise.all([
  new URL('index.html', source), new URL('editor.css', source), bundle,
  new URL('../lecture-l1/sistemas-arquivos.html', source),
].map(path => readFile(path, 'utf8').then(text => text.replace(/\r\n?/g, '\n'))));
const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
if (/<\/script/i.test(js)) throw new Error('O bundle contém um delimitador de script.');
const main = reference.match(/<main\b[\s\S]*<\/main>/)?.[0];
if (!main) throw new Error('Documento de referência inválido.');
const policy = `default-src 'none'; script-src ${hash(js)}; style-src ${hash(css)}; img-src data:; base-uri 'none'; form-action 'none'`;
const html = template.replace(/(<meta http-equiv="Content-Security-Policy" content=")[^"]+/, (_match, prefix) => prefix + policy)
  .replace('<link rel="stylesheet" href="./editor.css">', () => `<style>${css}</style>`)
  .replace('<script type="module" src="./editor.js"></script>',
    () => `<template id="lecture-reference">${main}</template>\n<script type="module">${js}</script>`);
await writeFile(output, html, 'utf8');
