import { findLectureApp, lectureAppContent, lectureAppTitle } from '../../assets/js/lecture/app.js';
import { makeElement } from './canvas.js';
import { lectureTextBox } from '../../assets/js/lecture/text.js';

const get = id => document.getElementById(id);
const plain = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

let catalog = null;
/** Catalog of the site. The single-file editor carries a copy. */
export function loadApps() {
  catalog ??= (async () => {
    const embedded = get('lecture-apps');
    if (embedded) return JSON.parse(embedded.textContent);
    const response = await fetch('../../data/simulators.json');
    if (!response.ok) throw new Error(response.statusText);
    return (await response.json()).filter(app => app.status === 'available');
  })().catch(error => { catalog = null; throw error; });
  return catalog;
}

/** Choice of an EEVL application, or of an external address, which becomes a link. */
export function createAppDialog({ label, language, lessonLanguage, say }) {
  const dialog = get('app-dialog');
  const [search, list, address, name] = ['app-search', 'app-list', 'app-address', 'app-name'].map(get);
  let done = null;
  let apps = [];
  const finish = content => {
    const callback = done;
    done = null;
    dialog.close();
    if (content) callback?.(content);
  };

  function render() {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    const found = apps.filter(app => {
      const text = plain([...Object.values(app.title), ...Object.values(app.description ?? {}), ...Object.values(app.keywords ?? {}).flat()].join(' '));
      return words.every(word => text.includes(word));
    });
    list.replaceChildren(...found.map(app => {
      const item = makeElement('li');
      const button = makeElement('button', 'app-choice');
      button.type = 'button';
      button.dataset.id = app.id;
      button.append(makeElement('strong', '', lectureAppTitle(app, language())), makeElement('span', '', app.description?.[language()] ?? app.description?.en ?? ''));
      button.addEventListener('click', () => finish(lectureAppContent(app, lessonLanguage())));
      item.append(button);
      return item;
    }));
    get('app-count').textContent = found.length ? `${found.length} / ${apps.length}` : label('app-none');
  }
  search.addEventListener('input', render);
  get('app-link-form').addEventListener('submit', event => {
    event.preventDefault();
    let url;
    try { url = new URL(address.value.trim()); } catch { url = null; }
    if (!url || !/^https?:$/.test(url.protocol)) { address.setCustomValidity(label('app-address-error')); address.reportValidity(); return; }
    const app = findLectureApp(url.href, apps);
    const content = app ? lectureAppContent(app, lessonLanguage()) : lectureTextBox([{ tag: 'p', attrs: {}, children: [
      { tag: 'a', attrs: { href: url.href }, children: [name.value.trim() || url.hostname + (url.pathname === '/' ? '' : url.pathname)] },
    ] }]);
    finish(content);
  });
  address.addEventListener('input', () => address.setCustomValidity(''));
  get('app-cancel').addEventListener('click', () => finish(null));
  dialog.addEventListener('close', () => { if (!dialog.open) done = null; });

  return {
    async open(callback) {
      try { apps = await loadApps(); } catch (error) { say('error-apps', error); return; }
      done = callback;
      search.value = address.value = name.value = '';
      render();
      dialog.showModal();
      list.scrollTop = 0;
      search.focus();
    },
  };
}
