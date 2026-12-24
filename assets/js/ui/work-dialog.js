/**
 * «Dados do trabalho»: who made the model, its version, license and the paper it goes with (docs/evlm/README.md, section 2). Everything is optional
 * and only what is typed is written: the window checks the form of an ORCID, a DOI, a year and an address, never who the authors are.
 *   createWorkDialog({tr, onSave}) -> {show({title, work})}; onSave({title, work}) gets the texts trimmed and `work` null when all is empty
 * @module ui/work-dialog
 */
import { PAPER_ARGS, doiOf, orcidOf, personFromLine, personLine, personOf } from '../evlm/work.js';

const web = (t) => { try { return /^https?:$/.test(new URL(t).protocol); } catch { return false; } };
/** What the fields give: {ok, title, work} or {ok: false, field, error: {key, params}}. `values`: the text of each field. */
export function workFromFields(values) {
  const v = Object.fromEntries(Object.entries(values).map(([k, t]) => [k, k === 'authors' ? String(t) : String(t).replace(/\s+/g, ' ').trim()])), fail = (field, key, params = {}) => ({ ok: false, field, error: { key, params } });
  const authors = v.authors.split('\n').map(personFromLine).filter(Boolean), work = {}, publication = {};
  const wrong = authors.map(personOf).find((p) => p.orcid && !orcidOf(p.orcid));
  if (wrong) return fail('authors', 'work.err.orcid', { orcid: wrong.orcid });
  if (v.year && !/^[1-9]\d{3}$/.test(v.year)) return fail('year', 'work.err.year');
  if (v.doi && !doiOf(v.doi)) return fail('doi', 'work.err.doi');
  for (const f of ['url', 'repository']) if (v[f] && !web(v[f])) return fail(f, 'work.err.url');
  if (authors.length) work.authors = authors;
  for (const f of ['version', 'license']) if (v[f]) work[f] = v[f];
  for (const f of PAPER_ARGS) { const t = f === 'title' ? v.paperTitle : f === 'authors' ? v.paperAuthors : f === 'doi' ? doiOf(v.doi) : v[f]; if (t) publication[f] = t; }
  if (Object.keys(publication).length) work.publication = publication;
  return { ok: true, title: v.title, work: Object.keys(work).length ? work : null };
}

export function createWorkDialog({ tr, onSave, document: doc = document }) {
  let dlg = null;
  const mk = (tag, attrs = {}, ...kids) => { const n = doc.createElement(tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
  function show({ title = '', work = null } = {}) {
    dlg?.remove();
    const p = work?.publication ?? {}, inputs = {};
    const field = (id, value, attrs = {}, hint = '') => {
      const input = inputs[id] = mk(id === 'authors' ? 'textarea' : 'input', { id: `work-${id}`, autocomplete: 'off', ...(id === 'authors' ? { rows: '3' } : { type: 'text' }), ...(hint ? { 'aria-describedby': `work-${id}-hint` } : {}), ...attrs });
      input.value = value ?? '';
      return [mk('label', { for: input.id }, tr(`work.${id}`)), input, ...(hint ? [mk('p', { class: 'ce-hint', id: `work-${id}-hint` }, hint)] : [])];
    };
    const status = mk('p', { role: 'status', class: 'ce-hint' }), close = mk('button', { type: 'button', class: 'ce-btn' }, tr('work.cancel')), save = mk('button', { type: 'submit', class: 'ce-btn', 'data-act': 'save' }, tr('work.save'));
    const form = mk('form', { class: 'fs-link-form fs-work-form', novalidate: '' }, mk('p', { class: 'ce-hint' }, tr('work.hint')),
      ...field('title', title), ...field('authors', (work?.authors ?? []).map(personLine).join('\n'), {}, tr('work.authorsHint')), ...field('version', work?.version, { placeholder: '1.0.0' }), ...field('license', work?.license, { placeholder: 'CC-BY-4.0' }),
      mk('h3', {}, tr('work.publication')), ...field('paperTitle', p.title), ...field('paperAuthors', p.authors, { placeholder: 'Ana Souza; João Silva' }, tr('work.paperAuthorsHint')), ...field('venue', p.venue), ...field('volume', p.volume), ...field('number', p.number), ...field('pages', p.pages, { placeholder: '547-562' }), ...field('year', p.year, { inputmode: 'numeric' }), ...field('doi', p.doi, { placeholder: '10.1234/abc' }),
      ...field('url', p.url, { inputmode: 'url', placeholder: 'https://' }), ...field('repository', p.repository, { inputmode: 'url', placeholder: 'https://github.com/…' }), status, mk('div', { class: 'fs-link-actions' }, close, save));
    const own = dlg = mk('dialog', { class: 'ce-win fs-link-win fs-work-win', 'aria-labelledby': 'work-dialog-title' }, mk('header', { class: 'ce-win-head' }, mk('h2', { id: 'work-dialog-title' }, tr('work.title.window'))), form);
    close.addEventListener('click', () => own.close());
    own.addEventListener('close', () => { own.remove(); if (dlg === own) dlg = null; });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      for (const i of Object.values(inputs)) i.removeAttribute('aria-invalid');
      const r = workFromFields(Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])));
      if (!r.ok) { status.textContent = tr(r.error.key, r.error.params); status.classList.add('is-error'); inputs[r.field].setAttribute('aria-invalid', 'true'); inputs[r.field].focus(); return; }
      own.close(); onSave(r);
    });
    doc.body.append(own); own.showModal(); inputs.authors.focus();
  }
  return { show };
}
