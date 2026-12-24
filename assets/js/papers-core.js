/**
 * The page of papers that can be simulated (papers.html): what is searched, filtered and linked. No DOM.
 * The data is data/papers.json. In each entry, `model` is written by scripts/build-papers.mjs from the .evlm; the rest is written by hand (docs/ARTIGOS.md).
 * @module papers-core
 */
import {normalizeText} from './catalog.js';

/** A DOI may have `#`, `?` or `%` in it: each part is encoded, the bars stay. */
export const doiUrl = (doi) => `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`;
/** Address of the model in FastSim, relative to the root of the site. */
export const modelPath = (paper) => `experiments/fast-sim/index.html?example=${encodeURIComponent(paper.example)}`;
/** 'IEEE Open Journal of Industry Applications, vol. 7, pp. 547-562, 2026' */
export function venueLine({venue, volume, number, pages, year}) {
  return [venue, volume && `vol. ${volume}`, number && `no. ${number}`, pages && `pp. ${pages}`, year].filter(Boolean).join(', ');
}
/** All the text of a paper that the search sees, in the three languages, whatever the language of the page. */
export function searchText(paper, categories = []) {
  const m = paper.model, all = (v) => Object.values(v ?? {}).flat();
  return normalizeText([m.title, ...m.authors, m.venue, m.year, m.doi, ...m.shows, ...all(paper.keywords), ...all(paper.summary),
    ...categories.filter((c) => paper.topics.includes(c.id)).flatMap((c) => all(c.name))].join(' '));
}
/** Papers with every word of `query`, in any order, the topic and the access asked for. `sort`: 'newest' (added to the page), 'year' or 'title'. */
export function filterPapers(papers, {query = '', topic = '', openOnly = false, sort = 'newest', categories = []} = {}) {
  const words = normalizeText(query.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')).split(/\s+/).filter(Boolean);
  const title = (a, b) => a.model.title.localeCompare(b.model.title, 'en');
  const order = {title, year: (a, b) => Number(b.model.year) - Number(a.model.year) || title(a, b), newest: (a, b) => b.added.localeCompare(a.added) || title(a, b)};
  return papers.filter((p) => (!topic || p.topics.includes(topic)) && (!openOnly || p.access === 'open') && words.every((w) => searchText(p, categories).includes(w))).sort(order[sort] ?? order.newest);
}
