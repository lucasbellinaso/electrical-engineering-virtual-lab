// UI only. The consumer connects these controls to its manager and session.
import { presenterIcon } from './icons.js?v=1.1.107';
import { PRESENTER_HOST_MESSAGES } from './messages.js?v=1.1.86';
import { validPresenterCommand } from './commands.js?v=1.1.90';

export function createPresenterHostControls({ button, open, close, previewUrl, refresh,
  announce = () => {}, id = 'presenter-preview' }) {
  const doc = button.ownerDocument, source = doc.defaultView;
  const node = (tag, text) => { const el = doc.createElement(tag); if (text) el.textContent = text; return el; };
  const tr = key => (PRESENTER_HOST_MESSAGES[doc.documentElement.lang] || PRESENTER_HOST_MESSAGES.en)[key] || key;
  let status = 'waiting', warning = '';
  const dialog = node('dialog'); dialog.id = id; dialog.className = 's-presenter-dialog';
  const heading = node('h2'); heading.id = `${id}-title`;
  dialog.setAttribute('aria-labelledby', heading.id);
  const bar = node('div'); bar.className = 's-presenter-controls';
  const launch = node('button'), closeProjection = node('button'), closePreview = node('button');
  for (const el of [launch, closeProjection, closePreview]) el.type = 'button';
  closePreview.id = `${id}-close`;
  const connection = node('span'); connection.role = 'status'; connection.setAttribute('aria-live', 'polite');
  const notice = node('p'); notice.className = 's-presenter-notice';
  const frame = node('iframe'); frame.title = tr('preview'); frame.className = 's-presenter-frame';
  bar.append(launch, closeProjection, closePreview, connection);
  heading.hidden = true; bar.hidden = true; notice.hidden = true;
  const hadTriggerClass = button.classList.contains('presenter-trigger');
  button.classList.add('presenter-trigger'); button.replaceChildren(presenterIcon('presenter', doc));
  dialog.append(heading, bar, notice, frame); doc.body.append(dialog);
  function retext() {
    button.title = tr('open'); button.setAttribute('aria-label', tr('open'));
    heading.textContent = tr('preview'); frame.title = tr('preview');
    launch.textContent = tr('openWindow'); closeProjection.textContent = tr('closeWindow');
    closePreview.textContent = tr('close'); notice.textContent = tr('notice');
    connection.textContent = tr(warning || status);
  }
  function setWarning(key) { warning = key; retext(); if (key) announce(tr(key)); }
  function preview() {
    const url = previewUrl();
    if (!url) return;
    if (frame.src !== url.href) frame.src = url.href;
    if (!dialog.open) dialog.showModal();
    refresh(true);
  }
  const launchClick = () => open(), closeClick = () => close();
  const buttonClick = () => { open(); preview(); };
  const closeAnnotations = () => dialog.close();
  // A dialog closed and shown again at once (raise) is still open when its close event arrives: nothing to end then.
  const dialogClose = () => { if (dialog.open) return; frame.src = 'about:blank'; button.focus(); };
  /** Brings the open annotation screen above a dialog that the application showed after it, without reloading it. */
  const raise = () => { if (!dialog.open) return; dialog.close(); dialog.showModal(); };
  const command = event => {
    const detail = event.detail;
    if (!validPresenterCommand(detail) || detail.source !== frame.contentWindow || !frame.src) return;
    const session = new URL(frame.src).searchParams.get('session');
    if (detail.session !== session) return;
    if (detail.command === 'open') open();
    else if (detail.command === 'close') close();
    else closeAnnotations();
  };
  source.addEventListener('eevl-presenter-command', command);
  button.addEventListener('click', buttonClick);
  launch.addEventListener('click', launchClick); closeProjection.addEventListener('click', closeClick);
  closePreview.addEventListener('click', closeAnnotations); dialog.addEventListener('close', dialogClose);
  const observer = new source.MutationObserver(() => { retext(); refresh(true); });
  observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['lang', 'data-theme'] });
  retext();
  return {
    preview, closeAnnotations, raise, isOpen: () => dialog.open,
    setStatus(next) { status = next; retext(); }, setWarning,
    sync(valid) { if (!valid) setWarning('invalid'); else if (warning === 'invalid') setWarning(''); },
    destroy() {
      observer.disconnect(); button.removeEventListener('click', buttonClick);
      launch.removeEventListener('click', launchClick); closeProjection.removeEventListener('click', closeClick);
      closePreview.removeEventListener('click', closeAnnotations); dialog.removeEventListener('close', dialogClose);
      source.removeEventListener('eevl-presenter-command', command);
      dialog.remove(); if (!hadTriggerClass) button.classList.remove('presenter-trigger');
    },
  };
}

export function createPresenterViewControls({ header, statusElement, fullscreenButton, stageFrame,
  preview, translate, onCommand = () => {} }) {
  const doc = header.ownerDocument;
  const children = Array.from(header.childNodes), heading = header.querySelector('strong');
  const previous = { preview: doc.body.classList.contains('is-preview'), hidden: header.hidden,
    tabIndex: stageFrame.getAttribute('tabindex'), heading: heading.getAttribute('data-presenter'),
    fullscreenClass: fullscreenButton.classList.contains('presenter-fullscreen'), statusClass: statusElement.classList.contains('presenter-status') };
  fullscreenButton.classList.add('presenter-fullscreen'); statusElement.classList.add('presenter-status');
  const bindings = [], commands = [];
  const listen = (node, type, handler) => { node.addEventListener(type, handler); bindings.push(() => node.removeEventListener(type, handler)); };
  doc.body.classList.toggle('is-preview', preview);
  header.hidden = !preview;
  if (preview) {
    header.querySelector('strong').dataset.presenter = 'preview';
    const left = doc.createElement('div'); left.className = 'presenter-left-controls';
    const right = doc.createElement('div'); right.className = 'presenter-right-controls';
    const windowControls = doc.createElement('span'); windowControls.className = 'presenter-window-controls';
    for (const [key, method, icon] of [['openPresentation','open','open'],['closePresentation','close','close'],['closeAnnotations','closeAnnotations','dismiss']]) {
      const button = doc.createElement('button'); button.type = 'button'; button.dataset.presenterCommand = key;
      button.append(presenterIcon(icon, doc)); listen(button, 'click', () => onCommand(method));
      commands.push(button); (key === 'closeAnnotations' ? right : windowControls).append(button);
    }
    const identification = doc.createElement('span'); identification.className = 'presenter-identification';
    identification.append(header.querySelector('strong'), statusElement);
    left.append(identification); header.prepend(left);
    right.prepend(windowControls, fullscreenButton); header.append(right);
  }
  function retext() {
    const label = translate(doc.fullscreenElement ? 'exitFullscreen' : 'fullscreen');
    fullscreenButton.title = label; fullscreenButton.setAttribute('aria-label', label);
    fullscreenButton.setAttribute('aria-pressed', String(!!doc.fullscreenElement));
    for (const button of commands) { const text = translate(button.dataset.presenterCommand); button.title = text; button.setAttribute('aria-label', text); }
  }
  async function toggleFullscreen() {
    try { if (doc.fullscreenElement) await doc.exitFullscreen(); else await doc.documentElement.requestFullscreen(); }
    catch { statusElement.textContent = translate('fullscreenFailed'); }
  }
  listen(fullscreenButton, 'click', toggleFullscreen);
  if (!preview) {
    stageFrame.tabIndex = 0;
    listen(stageFrame, 'dblclick', toggleFullscreen);
    listen(stageFrame, 'keydown', event => {
      if (event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); toggleFullscreen(); }
    });
  }
  listen(doc, 'fullscreenchange', retext);
  retext();
  return { retext, destroy() {
    for (const unbind of bindings.splice(0)) unbind();
    header.replaceChildren(...children); header.hidden = previous.hidden;
    doc.body.classList.toggle('is-preview', previous.preview);
    if (!previous.fullscreenClass) fullscreenButton.classList.remove('presenter-fullscreen');
    if (!previous.statusClass) statusElement.classList.remove('presenter-status');
    if (previous.tabIndex === null) stageFrame.removeAttribute('tabindex'); else stageFrame.setAttribute('tabindex', previous.tabIndex);
    if (previous.heading === null) heading.removeAttribute('data-presenter'); else heading.setAttribute('data-presenter', previous.heading);
  } };
}
