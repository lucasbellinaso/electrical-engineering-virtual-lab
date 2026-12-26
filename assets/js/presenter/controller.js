import { createPresenterManager } from './manager.js?v=1.1.83';
import { createPresenterHostControls } from './controls.js?v=1.1.107';
import { createPresenterPreferences } from './preferences.js?v=1.1.86';
import { validPresentationState, validPresentationAction } from './schema.js?v=1.1.90';
import { createAnnotationSession } from '../annotations/session.js?v=1.1.87';
import { toolPreferences } from '../annotations/core.js?v=1.1.87';

export function createPresenterController({ button, getContent, getContentSignature = () => null,
  validateState = validPresentationState, validateAction = validPresentationAction,
  presentationUrl = new URL('../../presenter/view.html?v=1.1.90', import.meta.url),
  source = button.ownerDocument.defaultView, preferenceKey = 'eevl-presenter-tools-v1',
  getAnnotationContext = () => 'screen', onAppAction = () => false, onIdle = () => {},
  onHover = () => {}, announce = () => {}, onDestroy = () => {} }) {
  if (typeof getContent !== 'function' || typeof getContentSignature !== 'function') throw new TypeError('Presentation content callbacks are required');
  if (typeof getAnnotationContext !== 'function' || typeof onAppAction !== 'function' || typeof onIdle !== 'function') throw new TypeError('Annotation context, application action and idle callbacks must be functions');
  const preferences = createPresenterPreferences({ key: preferenceKey, normalize: toolPreferences, storage: () => source.sessionStorage });
  // One transparency per context (one per slide, for example), each with its own undo history. Tools and colors are shared.
  const sessions = new Map();
  const contextOf = () => { const key = getAnnotationContext(); return typeof key === 'string' && key && key.length <= 512 ? key : 'screen'; };
  function annotationsOf(context) {
    if (!sessions.has(context)) sessions.set(context, createAnnotationSession({ context, preferences: preferences.get, onPreferences: preferences.set }));
    return sessions.get(context);
  }
  const capture = () => ({ ...getContent(), ...annotationsOf(contextOf()).snapshot(), toolPrefs: preferences.get() });
  const signature = state => JSON.stringify([getContentSignature(state), state.lang, state.theme, state.options,
    state.mirror?.revision, state.mirror?.cursor, state.annotationContext, annotationsOf(state.annotationContext).getRevision(), state.pointer, state.toolPrefs]);
  let manager, destroyed = false;
  const controls = createPresenterHostControls({ button, announce,
    open: () => manager.open(), close: () => manager.close(), previewUrl: () => manager.previewUrl(),
    refresh: force => manager.refresh(force),
  });
  manager = createPresenterManager({ presentationUrl, source, getState: capture, getSignature: signature,
    validateState, validateAction,
    // No projection and no annotation screen look at the content: the adapter may let go of what it holds for them (canvas streams).
    onStatus(status) { controls.setStatus(status); if (status !== 'connected') onIdle(); }, onWarning: controls.setWarning, onSync: controls.sync,
    onAction(value) {
      if (value.type === 'options') return true; // The current UI has one full-application composition.
      // Actions of the application (validated by its validateAction), such as going to the next slide.
      if (onAppAction(value) === true) { manager.refresh(true); return true; }
      const annotations = annotationsOf(contextOf());
      if (!annotations.apply(value)) return;
      if (value.type === 'pointer') {
        const mirror = capture().mirror;
        onHover(value.point && mirror ? { x: value.point.x * mirror.width, y: value.point.y * mirror.height } : null);
        return true;
      }
      manager.refresh(true); return true;
    },
  });
  return {
    open: () => manager.open(), close: () => manager.close(), preview: controls.preview, closeAnnotations: controls.closeAnnotations, raise: controls.raise,
    isPreviewOpen: controls.isOpen,
    refresh: force => manager.refresh(force),
    snapshot() {
      const { session, status } = manager.snapshot(), state = session ? capture() : null;
      // A look at the state with nobody connected lets go again of what the capture took for it.
      if (status !== 'connected') onIdle();
      return { session, status, options: state?.options || { layout: 'mirror', showConsole: false, fontSize: 22 }, state };
    },
    destroy() { if (destroyed) return; destroyed = true; manager.destroy(); controls.destroy(); onDestroy(); },
  };
}
