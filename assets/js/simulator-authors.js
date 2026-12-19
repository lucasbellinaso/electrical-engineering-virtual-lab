import {siteRoot} from './common.js';
import {t} from './i18n.js';
import {parsePeople, displayName} from './contributors.js';

const target = document.querySelector('[data-simulator-id]');
if (target) {
  let authors = [], people = [];
  const render = () => {
    if (!authors.length) return;
    target.textContent = `${t(authors.length > 1 ? 'cardAuthors' : 'cardAuthor')}: ${authors.map((n) => displayName(n, people, t)).join(' · ')}`;
    target.hidden = false;
  };
  document.addEventListener('languagechange', render);
  fetch(new URL('data/people.json', siteRoot)).then(r => (r.ok ? r.json() : null)).then(d => { try { people = parsePeople(d); } catch { people = []; } render(); }).catch(() => {});
  fetch(new URL('data/simulators.json', siteRoot))
    .then(response => {
      if (!response.ok) throw new Error('Catalog unavailable');
      return response.json();
    })
    .then(catalog => {
      authors = catalog.find(item => item.id === target.dataset.simulatorId)?.authors || [];
      render();
    })
    .catch(error => console.error('Unable to load simulator authors', error));
}
