// Libraries from a link (assets/js/component-library/link.js): the addresses accepted, the limits of the download, and the CSP of the two pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LINK_ORIGINS, parseLink, fetchLibrary} from '../assets/js/component-library/link.js';
import {LIBRARY_LIMITS} from '../assets/js/component-library/format.js';
import {sha256Text} from '../assets/js/evlm/sha256.js';

const RAW = 'https://raw.githubusercontent.com/ana/bibs/main/conv%20a.evlib';
const answer = (body, {status = 200, url = RAW, headers = {}} = {}) => { const r = new Response(body, {status, headers}); Object.defineProperty(r, 'url', {value: url}); return r; };

test('addresses: the three origins, the pages of GitHub and Gist, nothing else', () => {
  assert.deepEqual(parseLink(` ${RAW} `), {url: RAW, sha256: '', name: 'conv a.evlib'});
  assert.equal(parseLink('https://github.com/ana/bibs/blob/main/x/c.evlib').url, 'https://raw.githubusercontent.com/ana/bibs/main/x/c.evlib');
  assert.equal(parseLink('https://gist.github.com/ana/0123abcd').url, 'https://gist.githubusercontent.com/ana/0123abcd/raw');
  assert.equal(parseLink('https://cdn.jsdelivr.net/gh/ana/bibs@1/c.evlib').name, 'c.evlib');
  assert.equal(parseLink(`${RAW}#sha256=${'A'.repeat(64)}`).sha256, 'a'.repeat(64));
  for (const bad of ['', 'x.evlib', RAW.replace('https', 'http'), RAW.replace('https://', 'https://u:p@'), RAW.replace('.com/', '.com:8443/'), `${RAW}#sha256=12`, 'javascript:alert(1)', 'data:text/plain,evlib 1', 'file:///etc/passwd']) assert.throws(() => parseLink(bad), {kind: 'linkBad'}, bad);
  assert.equal(parseLink(`${RAW}#SHA256=${'b'.repeat(64)}`).sha256, 'b'.repeat(64));
  assert.equal(parseLink('https://github.com/ana/bibs/blob/main/c.evlib#L10').sha256, '', 'a line of the page of GitHub is not a pin');
  for (const [i, pin] of ['#SHA256=abc', '#Sha256=12', '#sHa256', '#sha256:' + 'a'.repeat(64), '#sha-256=' + 'a'.repeat(64), '#x&sha256=' + 'a'.repeat(64), '#sha256=' + 'a'.repeat(65)].entries()) assert.throws(() => parseLink(RAW + pin), {kind: 'linkBad'}, `${i}: ${pin}`);
  for (const other of ['https://example.com/a.evlib', 'https://raw.githubusercontent.com.evil.com/a', 'https://github.com/ana/bibs', 'https://evil.com/raw.githubusercontent.com']) assert.throws(() => parseLink(other), {kind: 'linkOrigin'}, other);
});

test('download: private request, pinned content, and every failure with its reason', async () => {
  let asked = null;
  const r = await fetchLibrary(`${RAW}#sha256=${sha256Text('evlib 1 é')}`, {fetch: async (url, o) => { asked = {url, ...o}; return answer('evlib 1 é'); }});
  assert.deepEqual(r, {text: 'evlib 1 é', name: 'conv a.evlib'});
  assert.deepEqual([asked.url, asked.credentials, asked.referrerPolicy, asked.cache], [RAW, 'omit', 'no-referrer', 'no-store']);
  let calls = 0;
  await assert.rejects(fetchLibrary(`${RAW}#SHA256=abc`, {fetch: async () => { calls++; return answer('evlib 1'); }}), {kind: 'linkBad'});
  assert.equal(calls, 0, 'a pin that cannot be read stops before the download');
  const fails = (kind, reply, link = RAW, o = {}) => assert.rejects(fetchLibrary(link, {fetch: async (_, q) => reply(q), ...o}), {kind});
  await fails('linkHash', () => answer('other'), `${RAW}#sha256=${sha256Text('x')}`);
  assert.equal((await fetchLibrary(`${RAW}#sha256=${sha256Text('\uFEFFevlib 1')}`, {fetch: async () => answer(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('evlib 1')]))})).text, '\uFEFFevlib 1', 'the hash is the one of the file, with its BOM');
  await fails('linkMissing', () => answer('', {status: 404}));
  await fails('linkHttp', () => answer('', {status: 500}));
  await fails('linkOrigin', () => answer('evlib 1', {url: 'https://example.com/a'}));
  await fails('linkNetwork', () => { throw new TypeError('Failed to fetch'); });
  await fails('linkNetwork', () => answer(new Uint8Array([0xff, 0xfe, 0x00])));   // not UTF-8 text
  await fails('tooBig', () => answer('x', {headers: {'content-length': String(LIBRARY_LIMITS.bytes + 1)}}));
  await fails('linkTimeout', (q) => new Promise((_, no) => q.signal.addEventListener('abort', () => no(new Error('aborted')))), RAW, {timeout: 20});
  let sent = 0;
  const endless = new ReadableStream({pull(c) { sent += 65536; c.enqueue(new Uint8Array(65536)); }});
  await fails('tooBig', () => answer(endless));
  assert.ok(sent < LIBRARY_LIMITS.bytes + 4 * 65536, `stopped at ${sent} bytes`);
});

test('the pages may connect to the origins of the links only; the rest of the CSP is the same as before', () => {
  const csp = (page) => /Content-Security-Policy" content="([^"]+)"/.exec(readFileSync(new URL(`../experiments/${page}/index.html`, import.meta.url), 'utf8'))[1];
  const connect = `connect-src 'self' ${LINK_ORIGINS.join(' ')}`, tail = "object-src 'none'; base-uri 'none'; style-src 'self'; img-src 'self' data:";
  assert.equal(csp('fast-sim'), `default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; ${connect}; ${tail}`);
  assert.equal(csp('circuit-editor'), `default-src 'self'; script-src 'self'; worker-src 'self'; ${connect}; ${tail}`);
});
