import {initialize, siteRoot} from './common.js';
import {t, localized, language, languageLabel, languageAvailability, formatNumber} from './i18n.js';
let catalog = [], categories = [], people = [], category = '';
const $ = s => document.querySelector(s);
import {escapeHtml as escape} from './util.js?v=1.1.183';
import {parsePeople, displayName} from './contributors.js';
import {categoryIds, matchesCategory, featuredSlides, normalizeText as normalize} from './catalog.js';
/** "Autor: Prof. Dr. Nome" ou "Autores: …", com os títulos de data/people.json. */
function authorsLine(s) {
  const names = s.authors || [];
  if (!names.length) return '';
  return `<p class="card-authors">${t(names.length > 1 ? 'cardAuthors' : 'cardAuthor')}: ${names.map((n) => escape(displayName(n, people, t))).join(' · ')}</p>`;
}
function categoryName(id) { return localized(categories.find(c => c.id === id)?.name) || id; }
function categoryNames(entry) { return categoryIds(entry).map(categoryName).join(' · '); }
function safePath(path) { if (!path || path.includes('..') || /^(?:[a-z]+:|\/|\\)/i.test(path)) return ''; return new URL(path, siteRoot).href; }
function categoryIcon(id) {
  const key = id || 'all';
  const sprite = safePath('assets/icons/categories.svg');
  return `<svg class="category-icon-svg" viewBox="0 0 24 24" focusable="false" aria-hidden="true"><use href="${sprite}#category-${escape(key)}"></use></svg>`;
}
function renderCategories() {
  const options = [{id:'',name:t('allFields')},...categories];
  $('#categories').innerHTML = options.map(c => `<button class="category ${category === c.id ? 'selected':''}" data-category="${escape(c.id)}" aria-pressed="${category === c.id}"><span class="category-icon" aria-hidden="true">${categoryIcon(c.id)}</span><span>${escape(localized(c.name))}</span><span class="category-count">${formatNumber(catalog.filter(s => matchesCategory(s, c.id)).length)}</span></button>`).join('');
  $('#categories').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { category = b.dataset.category; render(); }));
}
// Todo aplicativo aberto pela página principal abre em nova aba (pedido do autor, 19/12/2026): a página principal fica aberta.
function card(s) {
  const available = s.status === 'available' && safePath(s.path);
  const image = `<img src="${safePath(s.thumbnail)}" alt="" loading="lazy" width="480" height="230">`;
  const artwork = available ? `<a class="card-image-link" href="${available}" target="_blank" rel="noopener" aria-label="${escape(localized(s.title))}">${image}</a>` : image;
  return `<article class="sim-card ${available ? '':'is-planned'}"><div class="card-art">${artwork}<span class="status ${available ? 'available':''}">${available ? '<span class="live-dot"></span>':''}${t(s.status)}</span></div><div class="card-body"><div class="card-category">${escape(categoryNames(s))}</div><h3>${escape(localized(s.title))}</h3><p>${escape(localized(s.description))}</p>${authorsLine(s)}<div class="card-tags"><span>▥ ${t(s.difficulty)}</span><span>${s.languages.length ? s.languages.map(languageLabel).join(' / ') : t('notDefined')}</span></div><div class="card-footer">${available ? `<a class="open-link" href="${safePath(s.path)}" target="_blank" rel="noopener">${t('openSimulator')} <span aria-hidden="true">↗</span></a>` : `<span class="planned-label">${t('awaitingFiles')}</span>`}<span class="validation" title="${escape(t('experimentalHelp'))}">${t(s.validation[0] || 'noValidation')}</span></div>${available && !s.languages.includes(language) ? `<p class="language-note">${escape(languageAvailability(s.languages))}</p>` : ''}</div></article>`;
}
function render() {
  renderCategories();
  const query = normalize($('#search').value.trim());
  const filtered = catalog.filter(s => matchesCategory(s, category) && (!$('#difficulty').value || s.difficulty === $('#difficulty').value) && (!$('#status').value || s.status === $('#status').value) && normalize([...Object.values(s.title),...Object.values(s.description),...Object.values(s.keywords).flat(),categoryNames(s),...(s.authors||[])].join(' ')).includes(query));
  filtered.sort($('#sort').value === 'title' ? (a,b) => localized(a.title).localeCompare(localized(b.title),language) : (a,b) => (a.status === b.status ? b.updated.localeCompare(a.updated) : a.status === 'available' ? -1:1));
  $('#simulators').innerHTML = filtered.map(card).join(''); $('#empty').hidden = filtered.length > 0;
  $('#results-count').textContent = t('resultCount',{count:formatNumber(filtered.length),total:formatNumber(catalog.length)});
  $('#available-count').textContent = t('availableCount',{count:formatNumber(catalog.filter(s => s.status === 'available').length)});
  const recent = catalog.filter(s => s.status === 'available').sort((a,b) => b.created.localeCompare(a.created)).slice(0,3);
  $('#recent').innerHTML = recent.map(s => `<a class="recent-item" href="${safePath(s.path)}" target="_blank" rel="noopener"><img src="${safePath(s.thumbnail)}" alt="" width="150" height="85"><div><span class="eyebrow">${escape(categoryNames(s))}</span><h3>${escape(localized(s.title))}</h3><span>${new Intl.DateTimeFormat(language,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(s.created))} · ${t(s.validation[0] || 'noValidation')}</span></div><span aria-hidden="true">↗</span></a>`).join('');
}
function setupFeatured() {
  const slides = featuredSlides(catalog);
  if (!slides.length) return;
  const panel = $('.hero-visual'), controls = $('.featured-controls'), pause = $('#featured-pause');
  let index = 0, paused = matchMedia('(prefers-reduced-motion: reduce)').matches, hovered = false;
  const title = $('#featured-title'), categoryLabel = $('#featured-category');
  title.removeAttribute('data-i18n'); categoryLabel.removeAttribute('data-i18n');
  function show() {
    const slide = slides[index];
    title.textContent = localized(slide.title);
    const names = slide.authors || [];
    $('#featured-authors').textContent = names.length ? `${t(names.length > 1 ? 'cardAuthors' : 'cardAuthor')}: ${names.map((n) => displayName(n, people, t)).join(' · ')}` : '';
    categoryLabel.textContent = 'EEVL / ' + categoryName(slide.category).toLocaleUpperCase(language);
    $('#featured-image').src = safePath(slide.id === 'siso-design' ? 'assets/images/control-lab.svg' : slide.thumbnail);
    $('#featured-link').href = safePath(slide.path);
    $('#featured-image-link').href = safePath(slide.path);
    $('#featured-image-link').setAttribute('aria-label', localized(slide.title));
    pause.textContent = paused ? '▶' : 'Ⅱ';
    pause.setAttribute('aria-pressed', String(paused));
    pause.setAttribute('aria-label', t(paused ? 'featuredResume' : 'featuredPause'));
  }
  function move(delta) { index = (index + delta + slides.length) % slides.length; show(); }
  controls.hidden = slides.length < 2;
  $('#featured-prev').addEventListener('click', () => move(-1));
  $('#featured-next').addEventListener('click', () => move(1));
  pause.addEventListener('click', () => { paused = !paused; show(); });
  panel.addEventListener('mouseenter', () => { hovered = true; });
  panel.addEventListener('mouseleave', () => { hovered = false; });
  document.addEventListener('languagechange', show);
  show();
  if (slides.length > 1) setInterval(() => {
    if (!paused && !hovered && !panel.contains(document.activeElement) && !document.hidden) move(1);
  }, 8000);
}
async function start() {
  await initialize();
  const responses = await Promise.all(['data/simulators.json','data/categories.json','data/people.json'].map(p => fetch(new URL(p,siteRoot))));
  if (responses.slice(0, 2).some(r => !r.ok)) throw new Error('Catalog unavailable');
  let peopleData;
  [catalog,categories,peopleData] = await Promise.all(responses.map(r => (r.ok ? r.json() : null)));
  try { people = parsePeople(peopleData); } catch { people = []; }   // sem o cadastro, os nomes aparecem sem título
  render(); setupFeatured(); document.addEventListener('languagechange',render);
  // EEVL Desktop (desktop/): the portal of the installed package is the Launcher; on the web this never loads.
  if (globalThis.eevlDesktop?.host === 'electron') import('./desktop-catalog.js').then(m => m.attachDesktopCatalog({catalog, siteRoot})).catch(error => console.warn('Desktop catalogue:', error));
  $('#filters').addEventListener('submit',e => e.preventDefault());
  ['search','difficulty','status','sort'].forEach(id => $('#'+id).addEventListener(id === 'search' ? 'input':'change',render));
  $('#clear').addEventListener('click', () => { $('#filters').reset(); category = ''; render(); });
  document.addEventListener('keydown', e => { if (e.key === '/' && !e.ctrlKey && !e.metaKey && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)) { e.preventDefault(); $('#search').focus(); } });
}
start().catch(error => { console.error(error); const el = $('#load-error'); el.hidden = false; el.textContent = t('loadError') === 'loadError' ? 'Unable to load. Serve this folder over HTTP / Não foi possível carregar. Sirva esta pasta por HTTP.' : t('loadError'); });
