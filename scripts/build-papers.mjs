#!/usr/bin/env node
// Writes in data/papers.json what the page of papers takes from each model (title, authors, journal, DOI, citation and the figures of its scenarios),
// so the page does not load the .evlm and the two never disagree. The rest of each entry is written by hand: docs/ARTIGOS.md.
//   node scripts/build-papers.mjs            # writes the file
//   node scripts/build-papers.mjs --check    # writes nothing (exit 1 if it is out of date)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {workCitations} from '../assets/js/citation.js';

const at = (path) => new URL(`../${path}`, import.meta.url), FILE = at('data/papers.json');
/** The part of an entry that comes from the text of the model. Throws, with what is missing, when the model cannot be on the page. */
export function modelPart(text, id = 'model') {
  const m = createEvlmDocument(text).view.model, p = m.work?.publication ?? {};
  const authors = String(p.authors ?? '').split(';').map((a) => a.trim()).filter(Boolean), shows = [...new Set((m.scenarios ?? []).flatMap((s) => s.shows ?? []))].sort((a, b) => a.localeCompare(b, 'en', {numeric: true}));
  const missing = [...['title', 'year', 'venue', 'doi'].filter((k) => !p[k]).map((k) => `publication: ${k}`), ...(authors.length ? [] : ['publication: authors']), ...(shows.length ? [] : ['scenario with shows=[...]'])];
  if (missing.length) throw new Error(`${id}: missing ${missing.join(', ')}`);
  const {paper} = workCitations({title: p.title, work: {...m.work, authors: (m.work.authors ?? []).map((a) => a.name ?? a)}, references: m.references});
  return {title: p.title, authors, venue: p.venue, volume: p.volume, number: p.number, pages: p.pages, year: String(p.year), doi: p.doi, citation: paper.text || paper.abnt, shows};
}
export function buildPapers(data = JSON.parse(readFileSync(FILE, 'utf8'))) {
  return {...data, papers: data.papers.map(({model, ...entry}) => ({...entry, model: modelPart(readFileSync(at(`experiments/fast-sim/examples/${entry.example}.evlm`), 'utf8'), entry.id)}))};
}
/** Lists of texts stay on one line. */
export const papersJson = (data) => JSON.stringify(data, null, 2).replace(/\[\s+("(?:[^"\\]|\\.)*"(?:,\s+"(?:[^"\\]|\\.)*")*)\s+\]/g, (_, inner) => `[${inner.replace(/",\s+"/g, '", "')}]`) + '\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = papersJson(buildPapers());
  if (!process.argv.includes('--check')) writeFileSync(FILE, text);
  else if (text !== readFileSync(FILE, 'utf8')) { console.error('data/papers.json is out of date: run node scripts/build-papers.mjs'); process.exitCode = 1; }
}
