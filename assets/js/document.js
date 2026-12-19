import {initialize, siteRoot} from './common.js';
import {t, formatNumber, language} from './i18n.js';
import {rankContributors, parsePeople, displayName} from './contributors.js';
const updateTitle=()=> {const key=document.body.dataset.title;if(key)document.title=t(key)+' — EEVL';};
document.addEventListener('languagechange',updateTitle);
initialize().then(updateTitle).catch(error=>{console.error(error);const p=document.createElement('p');p.className='notice';p.textContent='Unable to load translations / Não foi possível carregar as traduções. Use HTTP.';document.querySelector('main')?.prepend(p);});

const list = document.querySelector('#contributors-list');
if (list) {
  let catalog = [], people = [];
  function renderContributors() {
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const key of ['contributorName', 'contributorInstitution', 'contributorApplications']) {
      const cell = document.createElement('th'); cell.scope = 'col'; cell.textContent = t(key); header.append(cell);
    }
    const body = table.createTBody();
    for (const {name, count} of rankContributors(people.map((p) => p.name), catalog, language)) {
      const row = body.insertRow();
      for (const value of [displayName(name, people, t), people.find((p) => p.name === name)?.institution ?? '', formatNumber(count)]) row.insertCell().textContent = value;
    }
    list.replaceChildren(table);
  }
  document.addEventListener('languagechange', renderContributors);
  Promise.all(['data/simulators.json', 'data/people.json'].map((path) => fetch(new URL(path, siteRoot)).then(response => {
    if (!response.ok) throw new Error('Catalog unavailable');
    return response.json();
  }))).then(([data, peopleData]) => { catalog = data; people = parsePeople(peopleData); renderContributors(); }).catch(error => {
    console.error(error); list.textContent = t('loadError');
  });
}

const copyPrompt = document.querySelector('#copy-ai-prompt');
if (copyPrompt) {
  const status = document.querySelector('#copy-ai-status');
  document.addEventListener('languagechange', () => { status.textContent = ''; });
  copyPrompt.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(document.querySelector('#ai-prompt').textContent);
      status.textContent = t('copyAiSuccess');
    } catch {
      status.textContent = t('copyAiFailure');
    }
  });
}
