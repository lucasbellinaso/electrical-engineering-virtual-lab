// Arquivos abertos por link (assets/js/remote-file.js): o link que vem no endereço da página e o texto baixado para qualquer aplicativo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LINK_ORIGINS, LinkError, fetchLinkedText, linkRevision, linkSource, pageLink, parseLink, shareLink} from '../assets/js/remote-file.js';
import {sha256Text} from '../assets/js/evlm/sha256.js';

const PAGE = 'https://x.github.io/eevl/experiments/fast-sim/', SHA = 'a'.repeat(40), RAW = `https://raw.githubusercontent.com/ana/pesquisa/${SHA}/research.evlm`;
const kind = (k) => (e) => e instanceof LinkError && e.kind === k;
const answer = (body, url = RAW, status = 200) => { const r = new Response(body, {status}); Object.defineProperty(r, 'url', {value: url}); return r; };

test('?model= com o link codificado chega inteiro, com o resumo', () => {
  const u = new URL(PAGE), link = `${RAW}#sha256=${'b'.repeat(64)}`;
  u.searchParams.set('model', link);
  assert.equal(pageLink(u.href), link);
  assert.deepEqual(parseLink(pageLink(u.href)), {url: RAW, sha256: 'b'.repeat(64), name: 'research.evlm'});
  assert.equal(pageLink(PAGE), null); assert.equal(pageLink(`${PAGE}?model=`), null); assert.equal(pageLink(`${PAGE}?example=rl-pi#x`), null);
});
test('de quem é o arquivo, nas três origens', () => {
  assert.equal(linkSource(RAW), 'ana/pesquisa'); assert.equal(linkSource('https://cdn.jsdelivr.net/gh/ana/bibs@1/c.evlm'), 'ana/bibs');
  assert.equal(linkSource('https://gist.githubusercontent.com/ana/0123/raw'), 'ana');
});
test('um commit não muda; ramo, tag, versão e Gist sem revisão podem mudar', () => {
  const H = 'https://raw.githubusercontent.com/ana/p/', J = 'https://cdn.jsdelivr.net/gh/ana/p', G = 'https://gist.githubusercontent.com/ana/0123abcd/raw';
  for (const u of [`${H}${SHA}/a.evlm`, `${J}@${SHA}/a.evlm`, `${G}/${SHA}/a.evlm`]) assert.deepEqual(linkRevision(u), {fixed: true, ref: SHA}, u);
  assert.deepEqual([`${H}main/a.evlm`, `${H}refs/heads/aula-1/a.evlm`, `${H}v1.0/a.evlm`, `${J}@1.2/a.evlm`, `${J}/a.evlm`, G].map((u) => linkRevision(u)).map((r) => [r.fixed, r.ref]),
    [[false, 'main'], [false, 'aula-1'], [false, 'v1.0'], [false, '1.2'], [false, ''], [false, '']]);
  assert.equal(linkRevision(`${H}${SHA.slice(1)}/a.evlm`).fixed, false, 'um commit abreviado não é aceito como fixo');
});
test('o link compartilhado volta a ser o mesmo endereço, com e sem resumo', () => {
  const file = RAW.replace('research', 'pasta%20com%20espa%C3%A7o/a&b'), sha256 = 'c'.repeat(64), page = `${PAGE}index.html?test=1&model=x#y`;
  assert.deepEqual(parseLink(pageLink(shareLink(page, file, {sha256}))), {url: file, sha256, name: 'a&b.evlm'});
  assert.equal(pageLink(shareLink(page, file)), file);
  assert.ok(shareLink(page, file).startsWith(`${PAGE}?model=https%3A%2F%2F`));
});
test('sem codificar, o resumo cairia fora do link: é recusado, e um # de outra coisa não', () => {
  assert.throws(() => pageLink(`${PAGE}?model=${RAW}#sha256=${'b'.repeat(64)}`), kind('linkUncoded'));
  assert.throws(() => pageLink(`${PAGE}?model=${RAW}#SHA-256=12`), kind('linkUncoded'));
  assert.equal(pageLink(`${PAGE}?model=${RAW}#passo`), RAW);
});
test('o texto baixado traz de onde veio; conteúdo diferente do fixado e limite são recusados', async () => {
  const text = 'evlm 1\nmodel a\nend\n', get = async () => answer(text);
  assert.deepEqual(await fetchLinkedText(`${RAW}#sha256=${sha256Text(text)}`, {fetch: get}), {text, name: 'research.evlm', url: RAW, sha256: sha256Text(text)});
  await assert.rejects(fetchLinkedText(`${RAW}#sha256=${'0'.repeat(64)}`, {fetch: get}), kind('linkHash'));
  await assert.rejects(fetchLinkedText(RAW, {fetch: get, max: 5}), kind('tooBig'));
  await assert.rejects(fetchLinkedText(RAW, {fetch: async () => answer('x', 'https://evil.example/a')}), kind('linkOrigin'));
  await assert.rejects(fetchLinkedText('https://evil.example/a.evlm', {fetch: () => assert.fail('não deve baixar')}), kind('linkOrigin'));
});
test('as origens são as da CSP do FastSim, e cada motivo tem texto nos três idiomas', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const csp = /connect-src ([^;"]+)/.exec(read('../experiments/fast-sim/index.html'))[1].split(' ');
  assert.deepEqual(csp, ["'self'", ...LINK_ORIGINS]);
  const L = JSON.parse(read('../experiments/fast-sim/locales.json')), used = [...read('../assets/js/remote-file.js').matchAll(/new LinkError\((?:r\.status === 404 \? )?(?:late \? )?'(\w+)'(?: : '(\w+)')?/g)].flatMap((m) => [m[1], m[2]].filter(Boolean));
  assert.ok(used.length >= 8, used.join());
  for (const lang of ['pt-BR', 'en', 'es']) for (const k of [...used, 'linkNotModel']) assert.ok(L[lang][`link.err.${k}`], `${lang} ${k}`);
});
