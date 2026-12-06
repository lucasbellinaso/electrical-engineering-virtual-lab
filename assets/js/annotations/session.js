// Authoritative overlay state. It knows neither application content nor transport.
import { ANNOTATION_LIMITS, toolPreferences } from './core.js?v=1.1.87';
import { validAnnotationAction } from './schema.js?v=1.1.87';

export function createAnnotationSession({ context = 'screen', preferences, onPreferences = () => {} } = {}) {
  if (typeof context !== 'string' || context.length > 512) throw new TypeError('Invalid annotation context');
  let items = [], history = [], pointer = null, revision = 0;
  let prefs = toolPreferences(preferences || {});
  const copy = value => structuredClone(value);
  const weight = document => document.reduce((n, item) => n + item.points.length, 0);
  function savePreferences(value) {
    prefs = toolPreferences(value);
    onPreferences(copy(prefs));
  }
  return {
    snapshot: () => ({ annotations: { [context]: copy(items) }, annotationContext: context, pointer: copy(pointer), toolPrefs: copy(prefs) }),
    getRevision: () => revision,
    apply(action) {
      if (!validAnnotationAction(action)) return false;
      if (action.type === 'tool') { savePreferences({ ...prefs, tool: action.tool }); return true; }
      if (action.type === 'color') { savePreferences({ ...prefs, colors: { ...prefs.colors, [action.tool]: action.color } }); return true; }
      if (action.type === 'text-size') { savePreferences({ ...prefs, textSize: action.size }); return true; }
      if (action.context !== context) return false;
      if (action.type === 'pointer') { pointer = copy(action.point); return true; }
      if (action.type === 'annotation-undo') {
        if (history.length) { items = history.pop(); revision++; }
        return true;
      }
      if (JSON.stringify(items) === JSON.stringify(action.items)) return false;
      history.push(items);
      if (history.length > ANNOTATION_LIMITS.historySteps) history.shift();
      let retained = history.reduce((n, document) => n + weight(document), 0);
      while (retained > ANNOTATION_LIMITS.historyPoints && history.length) retained -= weight(history.shift());
      items = copy(action.items); revision++;
      return true;
    },
  };
}
