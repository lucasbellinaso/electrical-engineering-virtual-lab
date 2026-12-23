// BibTeX reader: plain data in, plain data out. It never executes TeX. What it does not know stays as text.
const MAX_SOURCE = 2_000_000;
const ACCENTS = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', '"': '\u0308', '=': '\u0304', '.': '\u0307',
  u: '\u0306', v: '\u030c', H: '\u030b', c: '\u0327', k: '\u0328', r: '\u030a', d: '\u0323', b: '\u0331' };
const LETTERS = { ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', i: 'i', j: 'j',
  textendash: '–', textemdash: '—', ldots: '…', dots: '…', textregistered: '®', texttrademark: '™', copyright: '©' };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Text of a field: accents of TeX become letters, and commands without a meaning here leave their argument. */
export function bibtexText(value) {
  return value
    .replace(/\\([´'`^~"=.])\s*(?:\{\s*(\\[ij](?![a-z])|\p{L})\s*\}|(\\[ij](?![a-z])|\p{L}))/gu, (_, sign, a, b) => (a ?? b).replace('\\', '') + ACCENTS[sign === '´' ? "'" : sign])
    .replace(/\\([uvHckrdb])(?:\s*\{\s*(\\[ij]|\p{L})\s*\}|\s+(\p{L}))/gu, (_, sign, a, b) => (a ?? b).replace('\\', '') + ACCENTS[sign])
    .replace(/\\([A-Za-z]+)(?:\s*\{\}|\s+|(?![A-Za-z]))/g, (all, name) => Object.hasOwn(LETTERS, name) ? LETTERS[name] : ' ')
    .replace(/\\([&%$#_{}])/g, (_, sign) => ({ '{': '\u0001', '}': '\u0002' }[sign] ?? sign))
    .replace(/[{}]/g, '').replace(/\u0001/g, '{').replace(/\u0002/g, '}')
    .replace(/---/g, '—').replace(/--/g, '–').replace(/~/g, '\u00a0').replace(/``|''/g, '"')
    .replace(/[\t\r\n ]+/g, ' ').trim().normalize('NFC');
}

/** Address of a field: only the escapes are taken away. */
export const bibtexAddress = value => (/\\url\s*\{([^}]*)\}/.exec(value)?.[1] ?? value).replace(/\\([&%$#_~{}])/g, '$1').replace(/[{}\s]/g, '');

/** Splits at a word or a sign outside of braces. */
function splitOutside(text, separator) {
  const parts = [''];
  let depth = 0;
  for (let at = 0; at < text.length; at++) {
    const found = depth ? null : separator.exec(text.slice(at));
    if (found) { parts.push(''); at += found[0].length - 1; continue; }
    if (text[at] === '{') depth++;
    else if (text[at] === '}') depth = Math.max(0, depth - 1);
    parts[parts.length - 1] += text[at];
  }
  return parts;
}

/**
 * Names of an author field, in the order of the text: { given, family } or, for an institution written in braces, { name }.
 * "and others" becomes { others: true }.
 */
export function bibtexNames(value) {
  return splitOutside(value.replace(/\s+/g, ' ').trim(), /^ and (?=\S)/i).map(part => part.trim()).filter(Boolean).map(part => {
    if (part.toLowerCase() === 'others') return { others: true };
    if (/^\{[^{}]*\}$/.test(part)) return { name: bibtexText(part) };
    const [first, ...rest] = splitOutside(part, /^,/).map(item => item.trim());
    // "von Last, Jr, First" has the suffix in the middle.
    if (rest.length) return { given: bibtexText(rest.at(-1)), family: bibtexText([first, ...rest.slice(0, -1)].join(' ')) };
    const words = splitOutside(part, /^ /).filter(Boolean);
    // The particles, in lower case, belong to the family name.
    const von = words.findIndex((word, index) => index && index < words.length - 1 && /^\p{Ll}/u.test(word));
    const at = von === -1 ? words.length - 1 : von;
    return { given: bibtexText(words.slice(0, at).join(' ')), family: bibtexText(words.slice(at).join(' ')) };
  });
}

/** A value: braces, quotes, a number or a name of @string, joined by #. Returns { value, end } or null when it never closes. */
function readValue(source, at, strings) {
  let value = '';
  for (;;) {
    while (/\s/.test(source[at] ?? '')) at++;
    const open = source[at];
    if (open === '{' || open === '"') {
      let depth = 0;
      let end = at + 1;
      for (; end < source.length; end++) {
        if (source[end] === '\\') { end++; continue; }
        if (!depth && source[end] === (open === '{' ? '}' : '"')) break;
        if (source[end] === '{') depth++;
        else if (source[end] === '}') { if (!depth) return null; depth--; }
      }
      if (end >= source.length) return null;
      value += source.slice(at + 1, end);
      at = end + 1;
    } else {
      const word = /^[^\s,#{}()"=]+/.exec(source.slice(at, at + 200))?.[0];
      if (!word) return null;
      value += strings.get(word.toLowerCase()) ?? word;
      at += word.length;
    }
    while (/\s/.test(source[at] ?? '')) at++;
    if (source[at] !== '#') return { value, end: at };
    at++;
  }
}

/**
 * Entries of a BibTeX text: { type, key, fields }, with the values as they are written and the names of the fields in lower case.
 * Text around the entries is ignored. `problems` has the key, or the start, of each entry that could not be read to the end;
 * what was read of it before the mistake is kept.
 */
export function parseBibtex(source) {
  if (source.length > MAX_SOURCE) return { entries: [], problems: ['…'] };
  const entries = [];
  const problems = [];
  const strings = new Map(MONTHS.map(month => [month, month]));
  const start = /@\s*([A-Za-z]+)\s*([{(])/g;
  for (let found; (found = start.exec(source));) {
    const type = found[1].toLowerCase();
    let at = start.lastIndex;
    if (type === 'comment' || type === 'preamble') {
      const skipped = readValue(source, at - 1, strings);
      if (skipped) start.lastIndex = skipped.end;
      continue;
    }
    const close = found[2] === '{' ? '}' : ')';
    const fields = {};
    let key = '';
    if (type !== 'string') {
      key = /^\s*([^\s,={}()"]*)\s*(?=[,})])/.exec(source.slice(at, at + 400))?.[0] ?? '';
      at += key.length;
      key = key.trim();
    }
    let whole = false;
    for (;;) {
      while (/[\s,]/.test(source[at] ?? '')) at++;
      if (source[at] === close) { whole = true; at++; break; }
      const name = /^([A-Za-z][\w:.+-]*)\s*=/.exec(source.slice(at, at + 200));
      const read = name && readValue(source, at + name[0].length, strings);
      if (!read) break;
      const field = name[1].toLowerCase();
      if (type === 'string') strings.set(field, read.value);
      else if (!Object.hasOwn(fields, field)) fields[field] = read.value;
      at = read.end;
      // Without the comma the next field is still read.
      if (!/[\s,}\])A-Za-z]/.test(source[at] ?? '')) break;
    }
    if (type === 'string') { start.lastIndex = Math.max(at, start.lastIndex); continue; }
    if (!whole) problems.push(key || `@${type}`);
    if (Object.keys(fields).length) entries.push({ type, key, fields });
    start.lastIndex = Math.max(at, start.lastIndex);
  }
  return { entries, problems };
}
