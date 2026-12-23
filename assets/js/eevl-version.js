/**
 * The version of EEVL a published model or paper names: the one released on GitHub and archived on Zenodo with its own DOI (README.md, "Como citar").
 * The page changes between releases, so a record of use is this number and the date. `package.json` has the same number (tests/eevl-version.test.mjs).
 * @module eevl-version
 */
export const EEVL_VERSION = '1.0.0';
export const EEVL_VERSION_DOI = '10.5281/zenodo.25506640';
/** Day of `now` where the person is, as 2026-12-23. */
export const localDay = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
/** What a model tested here and now records: `tested = eevl(version='1.0.0', date='2026-12-23')`. */
export const testedNow = (now) => ({ version: EEVL_VERSION, date: localDay(now) });
/** `1.0.0 (2026-12-23)`, or '' when the model does not say. */
export const testedLabel = (tested) => (tested?.version ? `${tested.version}${tested.date ? ` (${tested.date})` : ''}` : '');
