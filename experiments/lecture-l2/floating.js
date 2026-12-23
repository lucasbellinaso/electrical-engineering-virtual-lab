import { placeMenu } from '../../assets/js/ui/figures/context-menu.js?v=1.1.57';
import { makeElement } from './canvas.js';

let opened = null;

function close(refocus = true) {
  if (!opened) return;
  const { panel, expands, returnFocus, stop } = opened;
  opened = null;
  stop();
  panel.remove();
  expands?.setAttribute('aria-expanded', 'false');
  if (refocus) returnFocus?.focus({ preventScroll: true });
}

/** Moves the focus among buttons in rows with the arrows, Home and End. Up and down go to the nearest one in the row that is seen there. */
function moveFocus(buttons, event) {
  const at = buttons.indexOf(document.activeElement);
  const way = { ArrowUp: -1, ArrowDown: 1 }[event.key];
  let next = { ArrowLeft: buttons[at - 1], ArrowRight: buttons[at + 1], Home: buttons[0], End: buttons.at(-1) }[event.key];
  if (way && at !== -1) {
    const own = buttons[at].getBoundingClientRect();
    [next] = buttons.map(button => ({ button, box: button.getBoundingClientRect() })).filter(({ box }) => way * (box.top - own.top) > 2)
      .sort((a, b) => way * (a.box.top - b.box.top) || Math.abs(a.box.left - own.left) - Math.abs(b.box.left - own.left)).map(({ button }) => button);
  }
  if (!way && !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  next?.focus();
}

/**
 * Panel with choices, one at a time: below `anchor` or at the point `x`, `y`. It closes with Escape, Tab, a press outside or a change of
 * the window. `buttons` are walked with the arrows, and `first` takes the focus. `expands` is the button that says that it is open.
 */
export function openFloating({ anchor = null, expands = anchor, x = 0, y = 0, title, className, role = 'menu', content, buttons, first = buttons[0], returnFocus = anchor }) {
  close(false);
  const panel = makeElement('div', `floating ${className}`);
  panel.setAttribute('role', role);
  panel.setAttribute('aria-label', title);
  const heading = makeElement('div', 'floating-title', title);
  heading.setAttribute('aria-hidden', 'true');
  panel.append(heading, ...content);
  document.body.append(panel);
  const { width, height } = panel.getBoundingClientRect();
  const { clientWidth: vw, clientHeight: vh } = document.documentElement;
  const place = placeMenu({ x, y, w: width, h: height, vw, vh, anchorRect: anchor?.getBoundingClientRect() ?? null });
  panel.style.left = `${place.left}px`;
  panel.style.top = `${place.top}px`;
  expands?.setAttribute('aria-expanded', 'true');

  panel.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); close(); return; }
    moveFocus(buttons, event);
  });
  panel.addEventListener('contextmenu', event => event.preventDefault());
  const outside = event => { if (!panel.contains(event.target) && !anchor?.contains(event.target)) close(false); };
  const resize = () => close(false);
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('resize', resize);
  opened = { panel, anchor, expands, returnFocus, stop() {
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('resize', resize);
  } };
  first.focus({ preventScroll: true });
  return { panel, heading };
}

export const closeFloating = close;
/** True when the open panel is the one of this button. */
export const isFloatingOf = anchor => !!opened && opened.anchor === anchor;
