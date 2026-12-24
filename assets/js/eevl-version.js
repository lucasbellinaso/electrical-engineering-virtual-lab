/**
 * The version of EEVL a published model or paper names: the one released on GitHub and archived on Zenodo with its own DOI (README.md, "Como citar").
 * The page changes between releases, so a record of use is this number and the date. `package.json` has the same number (tests/eevl-version.test.mjs).
 * @module eevl-version
 */
export const EEVL_VERSION = '1.0.0';
export const EEVL_VERSION_DOI = '10.5281/zenodo.25506640';
/**
 * The releases of EEVL, the newest last. `url`: where that version still opens in the browser, when it does (docs/evlm/PESQUISA-REPRODUZIVEL.md, section 9): only a version published
 * as a milestone, in a place of its own and with its own names in the storage of the browser. The archive with the DOI has the files of each one.
 */
export const EEVL_RELEASES = Object.freeze([{ version: '1.0.0', doi: '10.5281/zenodo.25506640', url: '' }]);
/** Orders two versions by their numbers: negative when `a` is older. Text that is not a version is not ordered (NaN). */
export function compareVersions(a, b) {
  const parts = (v) => (/^\d+(\.\d+)*$/.test(String(v)) ? String(v).split('.').map(Number) : null), x = parts(a), y = parts(b); if (!x || !y) return NaN;
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d; }
  return 0;
}
/**
 * What to say of the version a model was tested with, on this page: null (the same, or none is said), or {kind, doi, url}: 'open' (that version still opens at `url`),
 * 'archived' (only its files, by the DOI), 'newer' (the page is older: reload) or 'unknown' (no release has that number).
 */
export function otherVersion(version, { current = EEVL_VERSION, releases = EEVL_RELEASES } = {}) {
  if (!version || version === current) return null;
  const r = releases.find((x) => x.version === version), doi = r?.doi ?? '', url = r?.url ?? '';
  return { kind: url ? 'open' : doi ? 'archived' : compareVersions(version, current) > 0 ? 'newer' : 'unknown', doi, url };
}
/** Day of `now` where the person is, as 2026-12-23. */
export const localDay = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
/** What a model tested here and now records: `tested = eevl(version='1.0.0', date='2026-12-23')`. */
export const testedNow = (now) => ({ version: EEVL_VERSION, date: localDay(now) });
/** `1.0.0 (2026-12-23)`, or '' when the model does not say. */
export const testedLabel = (tested) => (tested?.version ? `${tested.version}${tested.date ? ` (${tested.date})` : ''}` : '');
