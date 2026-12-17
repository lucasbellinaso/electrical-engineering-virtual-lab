import {strokeIcon} from './icons.js?v=1.1.183';

// The public path points to a static entry page. The editor stays in its own
// directory so relative assets, local fragment links and workers keep working.
export function exampleURL(page, id) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || typeof id !== 'string') throw new Error('Invalid example ID');
  const path = './examples/' + id + '/';
  return new URL(path, page).href;
}

export function requestedExample(page, catalog) {
  const id = new URL(page).searchParams.get('example');
  return catalog.some(item => item.id === id) ? id : null;
}

export function createExampleLinks({anchor, className, tr, notify}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'copy-example-link';
  button.className = className;
  button.append(strokeIcon('link', {size: 20}));
  function label() {
    button.title = tr('copyExampleLink');
    button.setAttribute('aria-label', button.title);
  }
  label();
  document.addEventListener('languagechange', label);
  let current;
  async function copy() {
    if (!current) return;
    const url = exampleURL(location.href, current);
    try { await navigator.clipboard.writeText(url); }
    catch { window.prompt(tr('copyExampleLink'), url); return; }
    notify('exampleLinkCopied');
  }
  button.addEventListener('click', copy);
  function select(id) {
    current = id;
    if (id) {
      if (!button.isConnected) anchor.after(button);
    } else button.remove();
    const page = new URL(location.href);
    if (id) page.searchParams.set('example', id);
    else page.searchParams.delete('example');
    if (page.href !== location.href) history.replaceState(history.state, '', page);
  }
  return {select, copy, get active() { return !!current; }};
}
