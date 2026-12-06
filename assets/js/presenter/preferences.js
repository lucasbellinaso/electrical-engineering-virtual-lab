// Storage is optional; the application supplies its schema and storage key.
export function createPresenterPreferences({ key, normalize, storage = () => globalThis.sessionStorage } = {}) {
  if (typeof key !== 'string' || !key || typeof normalize !== 'function' || typeof storage !== 'function') throw new TypeError('Preference key, normalizer and storage getter are required');
  let stored;
  try { stored = JSON.parse(storage()?.getItem(key) || '{}'); } catch { stored = {}; }
  let value = structuredClone(normalize(stored || {}));
  const copy = () => structuredClone(value);
  return {
    get: copy,
    set(next) {
      value = structuredClone(normalize(next || {}));
      try { storage()?.setItem(key, JSON.stringify(value)); } catch { /* Keep preferences in memory. */ }
      return copy();
    },
  };
}
