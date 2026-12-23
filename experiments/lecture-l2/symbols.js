import { SYMBOL_GROUPS } from '../../assets/js/math-notation/symbols.js';
import { makeElement } from './canvas.js';

// The slide stays in sight.
const MAX_HEIGHT = 400;

/**
 * Palette of special characters, opened by a button. It stays open for several characters in a row and never takes the text from the
 * person: the mouse does not move the focus, and with the keyboard the focus goes back after each character.
 * `insert(ch, origin)` receives the element that had the focus when the palette took it.
 */
export function createSymbols({ label, language, insert }) {
  const panel = makeElement('div', 'symbol-palette');
  panel.setAttribute('role', 'dialog');
  // The text that is open stays open while the focus is here.
  panel.dataset.keepsText = '';
  panel.hidden = true;
  document.body.append(panel);
  let button = null;
  let origin = null;
  const letters = () => [...panel.querySelectorAll('[data-symbol]')];

  function build() {
    const name = makeElement('p', 'symbol-name', label('symbols-hint'));
    name.setAttribute('aria-hidden', 'true');
    panel.setAttribute('aria-label', label('symbols'));
    const say = event => { const target = event.target.closest('[data-symbol]'); if (target) name.textContent = `${target.dataset.symbol}  ${target.title}`; };
    const scroll = makeElement('div', 'symbol-groups');
    for (const { id, items } of SYMBOL_GROUPS) {
      const row = makeElement('div', 'symbol-row');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', label(`symbols-${id}`));
      for (const { ch, names } of items) {
        const item = makeElement('button', '', ch);
        item.type = 'button';
        item.dataset.symbol = ch;
        item.tabIndex = -1;
        item.title = names[language()];
        item.setAttribute('aria-label', item.title);
        row.append(item);
      }
      scroll.append(makeElement('h3', '', label(`symbols-${id}`)), row);
    }
    scroll.addEventListener('pointerover', say);
    scroll.addEventListener('focusin', say);
    panel.replaceChildren(scroll, name);
    letters()[0].tabIndex = 0;
  }

  function close(refocus = false) {
    if (panel.hidden) return;
    panel.hidden = true;
    button.setAttribute('aria-pressed', 'false');
    if (refocus) (origin?.isConnected ? origin : button).focus({ preventScroll: true });
  }
  function open(from, keyboard) {
    close();
    build();
    button = from;
    origin = document.activeElement;
    panel.hidden = false;
    button.setAttribute('aria-pressed', 'true');
    const box = button.getBoundingClientRect();
    const { innerWidth, innerHeight } = window;
    const below = innerHeight - box.bottom - 12;
    const above = box.top - 12;
    // Where there is more room. A long palette scrolls.
    const down = below >= Math.min(panel.offsetHeight, MAX_HEIGHT, above) || below > above;
    panel.style.setProperty('max-height', `${Math.max(160, Math.min(MAX_HEIGHT, down ? below : above))}px`);
    panel.style.setProperty('left', `${Math.max(6, Math.min(box.left, innerWidth - panel.offsetWidth - 6))}px`);
    panel.style.setProperty('top', `${down ? box.bottom + 6 : Math.max(6, box.top - 6 - panel.offsetHeight)}px`);
    if (keyboard) letters()[0].focus();
  }

  panel.addEventListener('mousedown', event => event.preventDefault());
  panel.addEventListener('click', event => {
    const target = event.target.closest('[data-symbol]');
    if (!target) return;
    const keyboard = panel.contains(document.activeElement);
    const place = keyboard ? origin : document.activeElement;
    if (keyboard) close(true);
    insert(target.dataset.symbol, place);
  });
  panel.addEventListener('keydown', event => {
    event.stopPropagation();
    const all = letters();
    const at = all.indexOf(document.activeElement);
    if (at === -1) return;
    let next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[event.key];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      // The nearest one in the row that is seen above or below.
      const own = all[at].getBoundingClientRect();
      const way = event.key === 'ArrowDown' ? 1 : -1;
      const rows = all.map((item, index) => ({ index, box: item.getBoundingClientRect() })).filter(({ box }) => way * (box.top - own.top) > 2)
        .sort((a, b) => way * (a.box.top - b.box.top) || Math.abs(a.box.left - own.left) - Math.abs(b.box.left - own.left));
      next = rows[0]?.index;
    }
    if (next === undefined && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!all[next]) return;
    all[at].tabIndex = -1;
    all[next].tabIndex = 0;
    all[next].focus();
  });
  document.addEventListener('pointerdown', event => { if (!panel.contains(event.target) && !event.target.closest?.('[data-symbols]')) close(); });
  // Before the text that is open, which Escape would close too.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    close(panel.contains(document.activeElement));
  }, true);
  window.addEventListener('resize', () => close());

  return {
    close,
    /** Makes a button open and close the palette. */
    bind(from) {
      from.dataset.symbols = '';
      from.setAttribute('aria-haspopup', 'dialog');
      from.setAttribute('aria-pressed', 'false');
      from.addEventListener('mousedown', event => event.preventDefault());
      from.addEventListener('click', event => {
        if (!panel.hidden && button === from) close();
        else open(from, event.detail === 0);
      });
    },
  };
}

/** Types in a field, at the caret or over the selection. */
export function typeInField(field, text) {
  field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end');
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
