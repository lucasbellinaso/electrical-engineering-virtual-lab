import { createPresenterClient } from './channel.js?v=1.1.83';
import { createAnnotations } from '../annotations/view.js?v=1.1.107';
import { presenterText } from './messages.js?v=1.1.86';
import { createPresenterViewControls } from './controls.js?v=1.1.107';
import { validPresentationState, validPresentationAction } from './schema.js?v=1.1.90';
import { dispatchPresenterCommand } from './commands.js?v=1.1.90';

/** `onState(state, { preview, lang })` lets a page of an application paint what it adds to the shared view (validated by validateState). */
export function createPresenterView({ validateState = validPresentationState, validateAction = validPresentationAction, source = window, onState = () => {} } = {}) {
const document = source.document, location = source.location, parent = source.parent;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const preview = params.get('preview') === '1';
$('preview-label').hidden = true;
const root = document.documentElement;
let lang = 'pt-BR'; let status = 'waiting'; let state = null;
let client; let annotationContext = '';
const tr = (key) => presenterText(lang, key);
const mirrorUrl = new URL('../../presenter/mirror.html?v=1.1.90', import.meta.url);
mirrorUrl.searchParams.set('session', params.get('session') || '');
function sendMirror() {
  if (state?.options.layout !== 'mirror' || !state.mirror) return;
  $('mirror-frame').contentWindow?.postMessage({ type: 'mirror-state', session: params.get('session'), snapshot: state.mirror, lang, theme: state.theme }, location.origin);
}
$('mirror-frame').addEventListener('load', sendMirror);
const mirrorReady = event => {
  if (event.origin === location.origin && event.source === $('mirror-frame').contentWindow && event.data?.type === 'mirror-ready' && event.data.session === params.get('session')) sendMirror();
};
source.addEventListener('message', mirrorReady);
$('mirror-frame').src = mirrorUrl.href;

function retext() {
  root.lang = lang;
  document.querySelectorAll('[data-presenter]').forEach((el) => { el.textContent = tr(el.dataset.presenter); });
  document.title = `EEVL · ${tr(preview ? 'preview' : 'title')}`;
  $('status').textContent = tr(status);
  viewControls.retext();
  annotations.setLanguage(lang);
}
const annotations = createAnnotations({ host: $('annotation-host'), toolbar: $('annotation-toolbar'), lang,
  onChange(items) { if (client && annotationContext) client.sendAction({ type: 'annotations', context: annotationContext, items }); },
  onUndo() { if (client && annotationContext) client.sendAction({ type: 'annotation-undo', context: annotationContext }); },
  onPointer(point) { if (client && annotationContext) client.sendAction({ type: 'pointer', context: annotationContext, point }); },
  onAction(action) { if (client && ['tool','color','text-size'].includes(action.type)) client.sendAction(action); },
});
const viewControls = createPresenterViewControls({
  header: document.querySelector('.presenter-bar'), statusElement: $('status'),
  fullscreenButton: $('fullscreen'), stageFrame: $('stage-frame'), preview, translate: tr,
  onCommand(command) { if (parent !== source) dispatchPresenterCommand({ target: parent, source, session: params.get('session'), command }); },
});
function stageSize() {
  const width = state?.mirror?.width || 1600;
  const height = state?.mirror?.height || 900;
  const frame = $('stage-frame'); const scale = Math.min(frame.clientWidth / width, frame.clientHeight / height);
  const content = $('content');
  content.style.width = `${width}px`; content.style.height = `${height}px`;
  content.style.transform = `scale(${scale})`;
  content.style.left = `${(frame.clientWidth - width * scale) / 2}px`;
  content.style.top = `${(frame.clientHeight - height * scale) / 2}px`;
}
const observer = new source.ResizeObserver(stageSize); observer.observe($('stage-frame'));

function applyState(next) {
  state = next;
  const previousLang = lang;
  lang = ['pt-BR', 'en', 'es'].includes(next.lang) ? next.lang : 'en';
  const theme = next.theme === 'dark' ? 'dark' : 'light';
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  if (previousLang !== lang) retext();
  stageSize(); sendMirror();
  annotationContext = next.annotationContext || '';
  annotations.setContext(annotationContext);
  if (next.toolPrefs) annotations.setPreferences(next.toolPrefs);
  annotations.setPointer(next.pointer || null);
  const items = (next.annotations || {})[annotationContext] || [];
  if (JSON.stringify(items) !== JSON.stringify(annotations.getDocument())) annotations.setDocument(items);
  onState(next, { preview, lang });
}

client = createPresenterClient({ validateState, validateAction, session: params.get('session'), onState: applyState, onStatus(next) {
  status = next; $('status').textContent = tr(status);
  $('annotation-host').inert = !preview || status !== 'connected';
  $('annotation-toolbar').inert = !preview || status !== 'connected';
} });
client.requestState();
let destroyed = false;
function destroy() {
  if (destroyed) return; destroyed = true;
  client.destroy(); annotations.destroy(); viewControls.destroy(); observer.disconnect();
  source.removeEventListener('message', mirrorReady); source.removeEventListener('pagehide', destroy);
  $('mirror-frame').removeEventListener('load', sendMirror);
}
source.addEventListener('pagehide', destroy);
retext(); stageSize();
// Actions of the application go through the same validated channel; the teacher decides what each one does.
const api = { snapshot: () => ({ status, lang, theme: root.dataset.theme, state, preview }), sendAction: action => !!client?.sendAction(action), destroy };
source.__presenter = api;
return api;
}
