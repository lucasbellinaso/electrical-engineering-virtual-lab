import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';

const get = id => document.getElementById(id);
const PRESS = 500;

/**
 * Toolbar of the editor, in the standard of the EEVL Canvas: shared icons, with the name as a tip.
 * On a narrow screen the groups marked with data-menu become menus with icon and name.
 */
export function createToolbar({ onLayout }) {
  const bar = get('toolbar');
  for (const button of document.querySelectorAll('[data-icon]')) button.prepend(strokeIcon(button.dataset.icon, { className: 'tool-icon' }));

  // Less used actions move to the More menu when there is no room for them.
  const compact = matchMedia('(max-width: 900px)');
  const homes = [...bar.querySelectorAll('[data-compact]')].map(button => {
    const place = document.createComment('');
    button.before(place);
    return { button, place };
  });
  const panels = { rail: get('rail'), inspector: get('inspector') };

  function showPanel(name, visible) {
    panels[name].hidden = !visible;
    get(`toggle-${name}`).setAttribute('aria-pressed', String(visible));
    // Two open panels would leave no room for the slide.
    if (visible && compact.matches) for (const other of Object.keys(panels)) if (other !== name) showPanel(other, false);
    onLayout();
  }

  function closeMenus(except) {
    for (const button of bar.querySelectorAll('[data-menu-button][aria-expanded="true"]')) if (button !== except) button.setAttribute('aria-expanded', 'false');
  }

  function arrange() {
    closeMenus();
    for (const { button, place } of compact.matches ? homes.toReversed() : homes) {
      if (compact.matches) get('more-items').prepend(button);
      else place.after(button);
    }
    for (const name of Object.keys(panels)) showPanel(name, !compact.matches);
  }

  for (const button of bar.querySelectorAll('[data-menu-button]')) button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    closeMenus();
    button.setAttribute('aria-expanded', String(open));
    if (open) button.nextElementSibling.querySelector('button:not(:disabled)')?.focus();
  });
  for (const menu of bar.querySelectorAll('.tool-items')) menu.addEventListener('click', event => {
    if (event.target.closest('button')) closeMenus();
  });
  document.addEventListener('pointerdown', event => { if (!event.target.closest?.('.tool-menu')) closeMenus(); });
  document.addEventListener('focusin', event => closeMenus(event.target.closest?.('.tool-menu')?.querySelector('[data-menu-button]')));
  bar.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const opened = bar.querySelector('[data-menu-button][aria-expanded="true"]');
    closeMenus();
    opened?.focus();
    // Also hides the tip that is covering something, until the next button.
    bar.dataset.quiet = '';
  });
  for (const type of ['pointerover', 'focusin']) bar.addEventListener(type, event => { if (event.target.closest('button')) delete bar.dataset.quiet; });

  // Without a mouse, a long press shows the name instead of running the action.
  let press = null;
  const endPress = () => {
    clearTimeout(press?.timer);
    press?.button.removeAttribute('data-tip');
  };
  bar.addEventListener('pointerdown', event => {
    endPress();
    press = null;
    const button = event.target.closest('button');
    if (event.pointerType !== 'touch' || !button || button.closest('.tool-items') && compact.matches) return;
    press = { button, shown: false, timer: setTimeout(() => { press.shown = true; button.dataset.tip = ''; }, PRESS) };
  });
  for (const type of ['pointerup', 'pointercancel']) bar.addEventListener(type, endPress);
  bar.addEventListener('contextmenu', event => { if (press?.shown) event.preventDefault(); });
  bar.addEventListener('click', event => {
    if (!press?.shown || event.target.closest('button') !== press.button) return;
    press = null;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  for (const name of Object.keys(panels)) get(`toggle-${name}`).addEventListener('click', () => showPanel(name, panels[name].hidden));
  compact.addEventListener('change', arrange);
  arrange();
  return { showPanel, get compact() { return compact.matches; } };
}
