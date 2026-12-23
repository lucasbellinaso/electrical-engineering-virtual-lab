// Ctrl+R (or Cmd+R) asks before reloading, so that nobody loses work by pressing it by accident. F5 keeps its own use in each app.
const MESSAGES = {
  pt: 'Atualizar a página? O que não foi salvo pode ser perdido.',
  en: 'Reload the page? Unsaved work may be lost.',
  es: '¿Recargar la página? Lo que no se haya guardado puede perderse.',
};

let confirmed = false;

/** True right after the person accepted: the warnings on leaving the page do not ask a second time. */
export const reloadConfirmed = () => confirmed;

const isReloadKey = event => (event.ctrlKey || event.metaKey) && !event.altKey && String(event.key).toLowerCase() === 'r';

function askReload(event) {
  event.preventDefault();
  if (event.repeat || !window.confirm(MESSAGES[document.documentElement.lang.slice(0, 2)] ?? MESSAGES.pt)) return;
  confirmed = true;
  window.location.reload();
  // If something else keeps the page open, the warnings work again.
  setTimeout(() => { confirmed = false; }, 1000);
}

/**
 * Takes the key from the browser and reloads only after a yes. Ctrl+R is read before any field of the page, which
 * could keep the event to itself. Ctrl+Shift+R belongs to the app first (alignment to the right in a text): it only
 * asks when nothing used it.
 */
export function guardReload() {
  window.addEventListener('keydown', event => {
    if (!isReloadKey(event) || event.shiftKey) return;
    event.stopPropagation();
    askReload(event);
  }, true);
  window.addEventListener('keydown', event => {
    if (isReloadKey(event) && event.shiftKey && !event.defaultPrevented) askReload(event);
  });
}
