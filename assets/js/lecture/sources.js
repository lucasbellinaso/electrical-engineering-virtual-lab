// Bibliographic sources of a lesson, and how they are written in the list of references. No DOM here.
// A source is { id, authors?, title, venue?, year?, link? }. Only what the person gave is written: nothing is completed.
import { bibtexAddress, bibtexNames, bibtexText, parseBibtex } from '../bibtex.js';

export const LECTURE_SOURCE_FIELDS = Object.freeze(['authors', 'title', 'venue', 'year', 'link']);
const WORDS = {
  pt: { references: 'Referências', section: 'seção', slide: 'slide', and: 'e' },
  en: { references: 'References', section: 'section', slide: 'slide', and: 'and' },
  es: { references: 'Referencias', section: 'sección', slide: 'diapositiva', and: 'y' },
};
/** Words written in the lesson, in the language of the lesson and not of the editor. */
export const lectureWords = lang => WORDS[lang.slice(0, 2).toLowerCase()] ?? WORDS.en;

const DOI = /^10\.\d{4,9}\/\S+$/;
const DOI_ADDRESS = /^https?:\/\/(?:dx\.|www\.)?doi\.org\/(10\..+)$/i;
export const isLectureAddress = value => typeof value === 'string' && /^https?:\/\//i.test(value) && !/\s/.test(value) && URL.canParse(value);

/** Address for what was typed as link or DOI: '' for nothing, null for something that is neither. */
export function lectureSourceLink(value) {
  const text = value.trim();
  if (!text) return '';
  const doi = text.replace(/^doi\s*:\s*/i, '');
  if (DOI.test(doi)) return `https://doi.org/${encodeURI(doi).replace(/[#?]/g, encodeURIComponent)}`;
  return isLectureAddress(text) ? text : null;
}

/** How an address is shown: a DOI without its site. */
function linkText(link) {
  const doi = DOI_ADDRESS.exec(link)?.[1];
  if (!doi) return link;
  try { return `doi: ${decodeURIComponent(doi)}`; } catch { return `doi: ${doi}`; }
}

/** Authors are separated by ";", as a comma can be part of a name. */
function authorsText(authors, { and }) {
  const names = authors.split(';').map(name => name.trim()).filter(Boolean);
  if (names.at(-1) === 'et al.') return `${names.slice(0, -1).join(', ')} et al.`;
  if (names.length < 3) return names.join(` ${and} `);
  return `${names.slice(0, -1).join(', ')}${and === 'and' ? ',' : ''} ${and} ${names.at(-1)}`;
}

/** The entry of the list, in the style of the IEEE, as inline nodes. */
export function lectureSourceNodes({ authors = '', title, venue = '', year = '', link = '' }, lang) {
  const words = lectureWords(lang);
  const more = !!(venue || year);
  const comma = more ? ',' : /[.?!]$/.test(title) ? '' : '.';
  // The comma goes inside of the quotes only in English.
  const quoted = words.and === 'and' ? `“${title}${comma}”` : `“${title}”${comma}`;
  const nodes = [`${authors.trim() ? `${authorsText(authors, words)}, ` : ''}${quoted}`];
  const add = text => { if (typeof nodes.at(-1) === 'string') nodes.push(nodes.pop() + text); else nodes.push(text); };
  if (venue) { add(' '); nodes.push({ tag: 'em', attrs: {}, children: [venue] }); }
  if (year) add(`${venue ? ',' : ''} ${year}`);
  if (more && !/\.$/.test(year || venue)) add('.');
  if (link) { add(' '); nodes.push({ tag: 'a', attrs: { href: link }, children: [linkText(link)] }); }
  return nodes;
}
export const lectureSourceText = (source, lang) => lectureSourceNodes(source, lang).map(node => typeof node === 'string' ? node : node.children[0]).join('');

const initials = given => given.split(/[\s\u00a0]+/).filter(Boolean).map(word =>
  word.split('-').map(part => /^\p{L}/u.test(part) ? `${[...part][0].toUpperCase()}.` : part).join('-')).join(' ');
const nameText = ({ given, family, name, others }) => others ? 'et al.' : name ?? [initials(given), family].filter(Boolean).join(' ');

/** Sources of a BibTeX text, without ids: { sources, problems }. An entry without a title is a problem. */
export function lectureSourcesFromBibtex(text) {
  const { entries, problems } = parseBibtex(text);
  const sources = [];
  for (const { type, key, fields } of entries) {
    const read = name => fields[name] ? bibtexText(fields[name]) : '';
    const title = read('title');
    if (!title) { if (!problems.includes(key || `@${type}`)) problems.push(key || `@${type}`); continue; }
    const authors = bibtexNames(fields.author || fields.editor || '').map(nameText).map(name => name.replaceAll(';', ',')).join('; ');
    const place = ['journal', 'journaltitle', 'booktitle', 'publisher', 'school', 'institution', 'organization'].find(read);
    const how = read('howpublished');
    const pages = read('pages').replace(/\s*[-–]+\s*/g, '–');
    const venue = [read(place) || (/\\url|https?:/i.test(fields.howpublished ?? '') ? '' : how),
      place === 'booktitle' ? read('publisher') : '',
      read('edition') && `${read('edition')} ed.`, read('volume') && `vol. ${read('volume')}`, read('number') && `no. ${read('number')}`,
      pages && `${/[–,]/.test(pages) ? 'pp.' : 'p.'} ${pages}`].filter(Boolean).join(', ');
    const address = ['doi', 'url', 'howpublished', 'note'].map(name => fields[name] && lectureSourceLink(bibtexAddress(fields[name]))).find(Boolean) ?? '';
    const year = read('year') || /^\d{4}/.exec(read('date'))?.[0] || '';
    sources.push(Object.fromEntries(Object.entries({ authors, title, venue, year, link: address }).filter(([, value]) => value)));
  }
  return { sources, problems };
}
