import {language, setLanguage, t, storage, configureLanguagePicker} from './i18n.js';
import {setupOfflineButton} from './offline.js';
import {setupCiteButton} from './cite-button.js';
import {lessonView} from './lesson-view.js';
export const siteRoot = new URL('../../', import.meta.url);
export let config = {};
const system = matchMedia('(prefers-color-scheme: dark)');
function applyTheme(value) { document.documentElement.dataset.theme = value === 'auto' ? (system.matches ? 'dark' : 'light') : value; }
export function setupTheme() {
  if (lessonView?.theme) { applyTheme(lessonView.theme); return; }
  let theme = storage.get('eevl-theme') || 'auto';
  if (!['auto','light','dark'].includes(theme)) theme = 'auto';
  applyTheme(theme); system.addEventListener('change', () => { if (theme === 'auto') applyTheme(theme); });
  const themePicker = document.querySelector('#theme');
  if (themePicker) { themePicker.value = theme; themePicker.addEventListener('change', e => { theme = e.target.value; storage.set('eevl-theme',theme); applyTheme(theme); }); }
  window.addEventListener('storage', e => {
    if (e.key !== 'eevl-theme' && e.key !== null) return;
    const saved = storage.get('eevl-theme');
    theme = ['auto','light','dark'].includes(saved) ? saved : 'auto';
    if (themePicker) themePicker.value = theme;
    applyTheme(theme);
  });
}
export async function initialize() {
  setupTheme();
  configureLanguagePicker();
  await setLanguage(language);
  document.querySelector('#language')?.addEventListener('change', e => { setLanguage(e.target.value).catch(() => { e.target.value = language; alert(t('loadError')); }); });
  try { const res = await fetch(new URL('data/config.json',siteRoot)); if (res.ok) config = await res.json(); } catch { /* A repository link is optional. */ }
  document.querySelectorAll('[data-repository]').forEach(a => { if (config.repositoryUrl && /^https:\/\/github\.com\//.test(config.repositoryUrl)) { a.href = config.repositoryUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; } else a.hidden = true; });
  // An update reloads the page, which would lose what was done during the lesson.
  if (!lessonView) registerPWA();
  setupOfflineButton();
  setupCiteButton({before: document.querySelector('.offline-button') || document.querySelector('#language')}).catch(() => {});
}
export async function registerPWA() {
  if (!('serviceWorker' in navigator)) return;
  // An update takes over a page the old version controlled: reload, so page and cache are of the same version. On the first visit the worker
  // takes over a page that is already the current version; reloading it would only throw away what the person started to do.
  let controlled = Boolean(navigator.serviceWorker.controller), reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!navigator.serviceWorker.controller || reloading) return;
    if (!controlled) { controlled = true; return; }
    reloading = true; location.reload();
  });
  try {
    const registration = await navigator.serviceWorker.register(new URL('service-worker.js', siteRoot), {scope: siteRoot.pathname});
    const offer = () => { const bar = document.querySelector('#update'); if (bar) bar.hidden = false; };
    if (registration.waiting && navigator.serviceWorker.controller) offer();
    registration.addEventListener('updatefound', () => { registration.installing?.addEventListener('statechange', e => { if (e.target.state === 'installed' && navigator.serviceWorker.controller) offer(); }); });
    document.querySelector('#update-button')?.addEventListener('click', () => registration.waiting?.postMessage({type:'SKIP_WAITING'}));
  } catch (error) { console.warn('PWA:',error); }
}
