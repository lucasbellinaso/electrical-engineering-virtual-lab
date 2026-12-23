// Ctrl+R (or Cmd+R) asks before reloading, so that nobody loses work by pressing it by accident. F5 keeps its own use in each app.
const MESSAGES = {
  pt: 'Atualizar a página? O que não foi salvo pode ser perdido.',
  en: 'Reload the page? Unsaved work may be lost.',
  es: '¿Recargar la página? Lo que no se haya guardado puede perderse.',
};

let confirmed = false;

/** True right after the person accepted: the warnings on leaving the page do not ask a second time. */
export const reloadConfirmed = () => confirmed;

export const isReloadKey = event => (event.ctrlKey || event.metaKey) && !event.altKey && String(event.key).toLowerCase() === 'r';

/** Takes the key from the browser and reloads only after a yes. */
export function askReload(event) {
  event.preventDefault();
  if (event.repeat || !window.confirm(MESSAGES[document.documentElement.lang.slice(0, 2)] ?? MESSAGES.pt)) return;
  confirmed = true;
  window.location.reload();
  // If something else keeps the page open, the warnings work again.
  setTimeout(() => { confirmed = false; }, 1000);
}
