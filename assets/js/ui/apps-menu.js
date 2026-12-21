import {openContextMenu} from './figures/context-menu.js?v=1.1.57';

// Only thumbnails belong to this app's offline package. Each destination has its own.
const apps = [
  { id: 'script-studio', label: 'EEVL Scripts', summary: 'scriptsAppSummary',
    image: new URL('../../images/script-studio.svg', import.meta.url).href,
    path: '../../../experiments/scripts/index.html' },
  { id: 'siso', label: 'SisoApp', summary: 'sisoAppSummary',
    image: new URL('../../images/siso.svg', import.meta.url).href,
    path: '../../../simulators/control-systems/siso/?full=1' },
  { id: 'mrac-design', label: 'MRAC Design', summary: 'mracAppSummary',
    image: new URL('../../images/mrac-design.svg', import.meta.url).href,
    path: '../../../simulators/control-systems/mrac-design/index.html' },
  { id: 'fast-sim', label: 'FastSim', summary: 'fastsimAppSummary',
    image: new URL('../../images/fast-sim.webp', import.meta.url).href,
    path: '../../../experiments/fast-sim/index.html' },
];

/** Shared anchored header menu: click/ArrowDown, outside click, Escape and focus restoration. */
export function bindHeaderMenu(btn, getItems, getLabel) {
  const open = (anchor = btn) => {
    const items = getItems();
    if (anchor === btn) btn.setAttribute('aria-expanded', 'true');
    openContextMenu({label: getLabel(), items, anchor, returnFocus: anchor, focusFirst: true,
      onClose: () => btn.setAttribute('aria-expanded', 'false')});
  };
  // The outside pointerdown closes the popup before the toggle click arrives.
  let wasOpen = false;
  document.addEventListener('pointerdown', e => {
    wasOpen = btn.contains(e.target) && btn.getAttribute('aria-expanded') === 'true';
  }, true);
  btn.addEventListener('click', e => {
    const closing = e.detail > 0 && wasOpen;
    wasOpen = false;
    if (!closing) open();
  });
  btn.addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (btn.getAttribute('aria-expanded') !== 'true') open();
  });
  return open;
}

export function bindAppsMenu(btn, current, tr) {
  return bindHeaderMenu(btn, () => apps.filter(app => app.id !== current).map(({path, summary, ...item}) => ({
    ...item, detail: tr(summary), hint: '↗',
    onSelect: () => window.open(new URL(path, import.meta.url).href, '_blank', 'noopener'),
  })), () => tr('appsMenu'));
}
