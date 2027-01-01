// EEVL Desktop: the portal of the site becomes the Launcher when it runs from the installed package (desktop/).
// Each card says whether its application is installed on this computer (it opens from the disk, without a network) or
// only online (it opens the site in a separate window and needs a connection), and the links open the application in a
// window of its own. On the web and in the PWA this module is never loaded (assets/js/app.js checks the desktop host).
import {t, formatNumber, language} from './i18n.js';

const sizeText = bytes => `${new Intl.NumberFormat(language, {maximumFractionDigits: 1}).format(bytes / 1048576)} MB`;

/**
 * Attach the desktop states to the catalogue rendered by assets/js/app.js.
 * `host` is window.eevlDesktop; `catalog` is data/simulators.json; `siteRoot` the root of the package.
 */
export async function attachDesktopCatalog({host = globalThis.eevlDesktop, catalog, siteRoot, root = document} = {}) {
  if (host?.host !== 'electron' || typeof host.catalog !== 'function') return null;
  const {apps} = await host.catalog();
  const idOf = new Map();
  for (const s of catalog) if (apps[s.id]) idOf.set(new URL(s.path, siteRoot).href, s.id);
  const idOfLink = a => { try { const u = new URL(a.href); u.search = ''; u.hash = ''; return idOf.get(u.href) ?? null; } catch { return null; } };
  const annotate = () => {
    for (const card of root.querySelectorAll('.sim-card')) {
      const link = card.querySelector('.open-link'), id = link && idOfLink(link);
      if (!id) continue;
      const app = apps[id], local = app.state === 'local';
      card.dataset.desktopId = id;
      card.dataset.desktopState = app.state;
      let badge = card.querySelector('.desktop-state');
      if (!badge) { badge = document.createElement('span'); badge.className = 'desktop-state'; card.querySelector('.card-tags')?.append(badge); }
      badge.textContent = local ? `${t('desktopLocal')}${app.bytes ? ` · ${sizeText(app.bytes)}` : ''}` : t('desktopOnline');
      badge.title = t(local ? 'desktopLocalHelp' : 'desktopOnlineHelp');
      link.firstChild.textContent = `${t(local ? 'desktopOpenLocal' : 'desktopOpenOnline')} `;
      link.title = badge.title;
    }
  };
  // Every link of the portal to an application (card, image, recent list, featured) opens it in a window of its own.
  root.addEventListener('click', event => {
    const a = event.target.closest?.('a[href]'), id = a && idOfLink(a);
    if (!id) return;
    event.preventDefault();
    (apps[id].state === 'local' ? host.openApp(id) : host.openOnline(id)).catch(error => console.warn('Desktop:', error));
  }, true);
  for (const target of root.querySelectorAll('#simulators')) new MutationObserver(annotate).observe(target, {childList: true});
  root.addEventListener('languagechange', annotate);
  annotate();
  return {apps, annotate, count: formatNumber(Object.values(apps).filter(a => a.state === 'local').length)};
}
