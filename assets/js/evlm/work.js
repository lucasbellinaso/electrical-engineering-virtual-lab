/**
 * What a model (or a library) says of itself for who reads or cites it (docs/evlm/README.md, section 2): `authors`, `version`, `license` and
 * `publication`. Information only: nothing here changes a simulation, and EEVL neither completes nor checks it.
 *
 *   readWork(items)     -> {authors?, version?, license?, publication?} of the lines of a model, or null when it has none
 *   workLines(work)     -> {authors, version, license, publication}: the text of each line, '' for one that is not written
 *   readPeople(node)    -> the people of `[person('Name', institution='...', orcid='...'), 'Other']`, or null when it is not such a list
 *   peopleText(list), personName(p), personLine(p), personFromLine(line)
 *   workIssues(name, node) -> what in the value of a line is not accepted: [{node, kind, params}]
 *
 * A person is the name alone, or {name, institution?, orcid?} when there is more to say.
 * @module evlm/work
 */
export const PERSON_ARGS = Object.freeze(['institution', 'orcid']);
export const PAPER_ARGS = Object.freeze(['authors', 'title', 'year', 'venue', 'volume', 'number', 'pages', 'doi', 'url', 'repository']);
export const WORK_LINES = Object.freeze({ authors: "['Nome', person('Nome', institution='...', orcid='...')]", version: "'1.0.0'", license: "'CC-BY-4.0'", publication: "paper(authors='Nome; Nome', title='...', year=2027, ...)" });

const quote = (s) => `'${String(s).replace(/\s+/g, ' ').trim().replace(/'/g, "''")}'`;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const isPerson = (n) => n.type === 'string' || (n.type === 'call' && n.callee === 'person' && n.args.length === 1 && n.args[0].type === 'string');
const items = (n) => (n?.type === 'list' ? n.rows.flat() : null);
const strings = (call, names) => Object.fromEntries(call.kwargs.filter((k) => names.includes(k.name) && (k.value.type === 'string' || (k.name === 'year' && k.value.type === 'number')) && clean(k.value.value)).map((k) => [k.name, clean(k.value.value)]));

export const personOf = (p) => (typeof p === 'string' ? { name: p } : p);
export const personName = (p) => personOf(p).name;
const personFrom = ({ name, institution, orcid }) => (institution || orcid ? { name, ...(institution ? { institution } : {}), ...(orcid ? { orcid } : {}) } : name);

/** The 16 characters of an ORCID iD with the check digit right (ISO 7064 11,2), as 0000-0002-1825-0097; '' for anything else. An address of orcid.org is accepted. */
export function orcidOf(text) {
  const m = /^(?:https?:\/\/orcid\.org\/)?(\d{4})-?(\d{4})-?(\d{4})-?(\d{3}[\dXx])$/.exec(clean(text));
  if (!m) return '';
  const id = m.slice(1).join('').toUpperCase(), sum = [...id.slice(0, 15)].reduce((s, d) => (s + Number(d)) * 2, 0), check = (12 - (sum % 11)) % 11;
  return id[15] === (check === 10 ? 'X' : String(check)) ? m.slice(1).join('-').toUpperCase() : '';
}
/** The DOI in `10.1234/abc`, `doi:10.1234/abc` or an address of doi.org; '' for anything else. */
export const doiOf = (text) => /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S+)$/i.exec(clean(text))?.[1] ?? '';

/** One person per line, as a window shows it: `Name; institution; ORCID`. */
export const personLine = (p) => { const { name, institution, orcid } = personOf(p); return [name, institution, orcid].filter(Boolean).join('; '); };
export function personFromLine(line) {
  const [name, ...rest] = String(line).split(';').map(clean).filter(Boolean);
  if (!name) return null;
  const looks = (t) => /^(?:https?:\/\/orcid\.org\/)?[\dXx-]{16,19}$/.test(t), id = rest.find(looks);
  return personFrom({ name, institution: rest.filter((t) => t !== id).join('; '), orcid: id ? orcidOf(id) || id : '' });
}

export function readPeople(node) {
  const all = items(node);
  if (!all || !all.every(isPerson)) return null;
  return all.map((n) => (n.type === 'string' ? clean(n.value) : personFrom({ name: clean(n.args[0].value), ...strings(n, PERSON_ARGS) }))).filter((p) => personName(p));
}
const args = (o, names) => names.filter((k) => clean(o?.[k])).map((k) => `${k}=${k === 'year' && /^[1-9]\d{0,3}$/.test(clean(o[k])) ? clean(o[k]) : quote(o[k])}`);
export const peopleText = (list) => `[${(list ?? []).filter((p) => clean(personName(p))).map((p) => { const a = args(personOf(p), PERSON_ARGS); return a.length ? `person(${[quote(personName(p)), ...a].join(', ')})` : quote(personName(p)); }).join(', ')}]`;

export function readWork(lines) {
  const of = (name) => lines.find((i) => i.type === 'statement' && i.name === name)?.value, work = {};
  const authors = readPeople(of('authors')), paper = of('publication');
  if (authors?.length) work.authors = authors;
  for (const f of ['version', 'license']) if (of(f)?.type === 'string' && clean(of(f).value)) work[f] = clean(of(f).value);
  if (paper?.type === 'call' && paper.callee === 'paper') { const p = strings(paper, PAPER_ARGS); if (Object.keys(p).length) work.publication = p; }
  return Object.keys(work).length ? work : null;
}
export function workLines(work) {
  const people = peopleText(work?.authors), paper = args(work?.publication, PAPER_ARGS), text = (t) => (clean(t) ? quote(t) : '');
  return { authors: people === '[]' ? '' : people, version: text(work?.version), license: text(work?.license), publication: paper.length ? `paper(${paper.join(', ')})` : '' };
}

export function workIssues(name, value) {
  const bad = (node) => [{ node, kind: 'workValue', params: { name, expected: WORK_LINES[name] } }];
  if (name === 'version' || name === 'license') return value?.type === 'string' ? [] : bad(value);
  const calls = name === 'authors' ? items(value)?.filter((n) => n.type === 'call') : value?.type === 'call' && value.callee === 'paper' && !value.args.length ? [value] : null, names = name === 'authors' ? PERSON_ARGS : PAPER_ARGS;
  if (!calls || (name === 'authors' && !readPeople(value))) return bad((name === 'authors' && items(value)?.find((n) => !isPerson(n))) || value);
  return calls.flatMap((c) => c.kwargs.flatMap((k) => (!names.includes(k.name) ? [{ node: k, kind: 'unknownArg', params: { arg: k.name, type: c.callee, available: names.join(', ') } }]
    : k.value.type === 'string' || (k.name === 'year' && k.value.type === 'number') ? [] : bad(k.value))));
}
