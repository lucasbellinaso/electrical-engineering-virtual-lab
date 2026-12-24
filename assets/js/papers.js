import {initialize, siteRoot} from './common.js';
import {t, localized, formatNumber} from './i18n.js';
import {escapeHtml as escape} from './util.js?v=1.1.183';
import {doiUrl, filterPapers, modelPath, venueLine} from './papers-core.js';

const $ = (s) => document.querySelector(s);
let papers = [], categories = [];
const topicName = (id) => localized(categories.find((c) => c.id === id)?.name) || id;

function card(p) {
  const m = p.model;
  return `<article class="paper-card" data-paper="${escape(p.id)}"><div class="card-category">${p.topics.map((id) => escape(topicName(id))).join(' · ')}</div>
<h2>${escape(m.title)}</h2><p class="paper-authors">${m.authors.map(escape).join(' · ')}</p>
<p class="paper-venue">${escape(venueLine(m))} · <a href="${escape(doiUrl(m.doi))}" target="_blank" rel="noopener noreferrer">DOI ${escape(m.doi)}</a></p>
<ul class="paper-badges"><li class="${p.access === 'open' ? 'is-open' : ''}">${t(p.access === 'open' ? 'papersOpen' : 'papersClosed')}${p.license ? ` · ${escape(p.license)}` : ''}</li><li>${t(p.reproduces === 'full' ? 'papersFull' : 'papersPartial')}</li></ul>
<p>${escape(localized(p.summary))}</p>
<p><strong>${t('papersShows')}</strong> ${m.shows.map(escape).join(', ')}</p>
${localized(p.differences) ? `<details><summary>${t('papersDifferences')}</summary><p>${escape(localized(p.differences))}</p></details>` : ''}
<div class="paper-actions"><a class="button primary" href="${escape(new URL(modelPath(p), siteRoot).href)}" target="_blank" rel="noopener">${t('papersOpenModel')} <span aria-hidden="true">↗</span></a><button type="button" class="button" data-cite="${escape(p.id)}">${t('papersCite')}</button><span role="status" aria-live="polite"></span></div></article>`;
}
function render() {
  const topic = $('#topic').value, used = categories.filter((c) => papers.some((p) => p.topics.includes(c.id)));
  $('#topic').replaceChildren(...[['', t('papersAllTopics')], ...used.map((c) => [c.id, localized(c.name)])].map(([value, text]) => new Option(text, value, false, value === topic)));
  const shown = filterPapers(papers, {query: $('#search').value, topic, openOnly: $('#open-only').checked, sort: $('#sort').value, categories});
  $('#papers').innerHTML = shown.map(card).join('');
  $('#empty').hidden = shown.length > 0;
  $('#results-count').textContent = t('papersCount', {count: formatNumber(shown.length), total: formatNumber(papers.length)});
}
async function copyCitation(button) {
  const status = button.parentElement.querySelector('[role=status]'), paper = papers.find((p) => p.id === button.dataset.cite);
  try { await navigator.clipboard.writeText(paper.model.citation); status.textContent = t('papersCited'); }
  catch { status.textContent = paper.model.citation; }   // no permission: the text is shown, to be selected
}
async function start() {
  await initialize();
  const title = () => { document.title = `${t('papersTitle')} — EEVL`; };
  title(); document.addEventListener('languagechange', title);
  const [list, fields] = await Promise.all(['data/papers.json', 'data/categories.json'].map(async (path) => {
    const response = await fetch(new URL(path, siteRoot)); if (!response.ok) throw new Error(`${path} unavailable`); return response.json();
  }));
  papers = list.papers; categories = fields;
  $('#search').value = new URLSearchParams(location.search).get('q') ?? '';   // papers.html?q=…: a search that can be shared
  render(); document.addEventListener('languagechange', render);
  $('#filters').addEventListener('submit', (e) => e.preventDefault());
  $('#search').addEventListener('input', render);
  for (const id of ['topic', 'open-only', 'sort']) $(`#${id}`).addEventListener('change', render);
  $('#clear').addEventListener('click', () => { $('#filters').reset(); $('#search').value = ''; render(); $('#search').focus(); });
  $('#papers').addEventListener('click', (e) => { const b = e.target.closest('[data-cite]'); if (b) copyCitation(b); });
}
start().catch((error) => { console.error(error); const el = $('#load-error'); el.hidden = false; el.textContent = t('loadError') === 'loadError' ? 'Unable to load. Serve this folder over HTTP / Não foi possível carregar. Sirva esta pasta por HTTP.' : t('loadError'); });
