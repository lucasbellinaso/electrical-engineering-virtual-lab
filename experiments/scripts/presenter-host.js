// The teacher owns the presentation state. Projection windows never execute scripts.
import { createPresenterController } from '../../assets/js/presenter/controller.js?v=1.1.107';
import { validState, validAction } from './presenter-core.js?v=1.1.87';
export { PRESENTER_HOST_MESSAGES } from '../../assets/js/presenter/messages.js?v=1.1.86';

/** `getSource` supplies presentation data and optionally a passive application mirror. */
export function createPresenterControls({ button, getSource, onHover = () => {}, announce = () => {} }) {
  let lastState = null, consoleRevision = 0, previousConsole = '';
  const options = { layout: 'mirror', showConsole: false, fontSize: 22 };
  const documents = new Map();
  const figureIds = new WeakMap();
  let nextFigure = 1, nextFigureRevision = 1;
  let previousFigureKey = '', figureRevision = 0;
  function capture() {
    const source = getSource({ mirror: options.layout === 'mirror' });
    const doc = source.document;
    let tracked = documents.get(doc.id);
    if (!tracked) { tracked = { text: doc.text, revision: 0 }; documents.set(doc.id, tracked); }
    else if (tracked.text !== doc.text) { tracked.text = doc.text; tracked.revision++; }
    // The application already caps open tabs. Old document texts are not kept indefinitely.
    if (documents.size > 24) for (const key of documents.keys()) { if (key !== doc.id) { documents.delete(key); break; } }
    const documentState = { ...doc, revision: tracked.revision };
    let figure = null;
    const f = source.figure;
    if (f && !f.disposed && f.spec) {
      if (!figureIds.has(f)) figureIds.set(f, nextFigure++);
      const range = (div, axis) => {
        const value = div?._fullLayout?.[axis]?.range;
        return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) ? value.slice() : undefined;
      };
      const ranges = f.spec.axes.map((ax, i) => {
        if (f.mode === '3d') {
          const cell = f.cells?.find(c => c.i === i);
          const div = cell?.plotDiv;
          const x = range(div, 'xaxis'), y = range(div, 'yaxis');
          return { ...(x ? { x } : {}), ...(y ? { y } : {}) };
        }
        const suffix = i ? String(i + 1) : '';
        const x = range(f.div, `xaxis${suffix}`), y = range(f.div, `yaxis${suffix}`);
        return { ...(x ? { x } : {}), ...(y ? { y } : {}) };
      });
      const cameras = Array.from(f.cams || [], ([axes, camera]) => ({ axes, camera: { ...camera } }));
      const view = { ranges, cameras, pins: (f.pins || []).map(pin => ({ ...pin })) };
      const key = JSON.stringify([figureIds.get(f), f.rev, f.gridOverride, f.legendOverride, view]);
      if (key !== previousFigureKey) { previousFigureKey = key; figureRevision = nextFigureRevision++; }
      figure = { id: f.id, revision: figureRevision, spec: f.spec, gridOverride: f.gridOverride ?? null,
        legendOverride: f.legendOverride ?? null, view };
    } else previousFigureKey = '';
    if (source.consoleText !== previousConsole) { previousConsole = source.consoleText; consoleRevision++; }
    lastState = { document: documentState, figure, console: { text: source.consoleText, revision: consoleRevision },
      lang: source.lang, theme: source.theme, options: { ...options },
      mirror: source.mirror || null };
    return lastState;
  }
  return createPresenterController({ button, announce, onHover,
    presentationUrl: new URL('presenter.html?v=1.1.90', import.meta.url),
    getContent: capture, validateState: validState, validateAction: validAction,
    getContentSignature: s => [s.document.id, s.document.name, s.document.revision, s.document.selections, s.document.scroll, s.figure?.revision, s.console.revision],
  });
}
