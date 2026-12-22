// The page reloads when an update takes over, and not when the service worker takes over the first visit (assets/js/common.js, registerPWA).
import test from 'node:test';
import assert from 'node:assert/strict';

async function visit(controller) {
  let reloads = 0, change = null;
  const sw = {controller, addEventListener: (type, fn) => { if (type === 'controllerchange') change = fn; }, register: async () => ({addEventListener() {}})};
  const define = (name, value) => Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  define('navigator', {serviceWorker: sw, languages: ['en']});
  define('location', {href: 'http://localhost/', reload: () => { reloads++; }});
  define('document', {querySelector: () => null, addEventListener() {}, documentElement: {}});
  define('matchMedia', () => ({matches: false, addEventListener() {}})); define('localStorage', {getItem: () => null, setItem() {}}); define('addEventListener', () => {});
  const {registerPWA} = await import('../assets/js/common.js');
  await registerPWA();
  return {take: (next = {}) => { sw.controller = next; change(); }, reloads: () => reloads};
}

test('first visit: the worker takes over and the page stays as it is; the next update reloads', async () => {
  const page = await visit(null);
  page.take(); assert.equal(page.reloads(), 0);
  page.take(); assert.equal(page.reloads(), 1);
});
test('a page already controlled reloads once when the new version takes over', async () => {
  const page = await visit({});
  page.take(); page.take(); assert.equal(page.reloads(), 1);
});
test('losing the worker does not reload', async () => {
  const page = await visit({});
  page.take(null); assert.equal(page.reloads(), 0);
});
