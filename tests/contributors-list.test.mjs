import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {countContributions, rankContributors, parsePeople, displayName} from '../assets/js/contributors.js';

// The site's contributors table counts apps by exact name match (data/people.json), so a name spelled two ways in
// data/simulators.json splits one person into two rows (or hides the apps of one of them).
test('every author and contributor of the catalog is listed in the contributors table, spelled the same way', async () => {
  const people = parsePeople(JSON.parse(await readFile(new URL('../data/people.json', import.meta.url), 'utf8'))).map((p) => p.name);
  const raw = JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8'));
  const catalog = Array.isArray(raw) ? raw : (raw.simulators ?? raw.apps);
  const unlisted = new Set();
  for (const app of catalog) for (const name of [...(app.authors ?? []), ...(app.contributors ?? [])]) if (!people.includes(name)) unlisted.add(`${name} (${app.id})`);
  assert.deepEqual([...unlisted], [], 'add the person to data/people.json or use the spelling already listed');
});


const app = (id, authors, contributors = [], status = 'available') => ({id, authors, contributors, status});

test('contributors are ranked by number of applications, then alphabetically', () => {
  const catalog = [app('a', ['Zélia', 'Ana']), app('b', ['Zélia']), app('c', ['Álvaro'], ['Beto']), app('d', ['Ana'], ['Zélia']), app('e', ['Beto'], [], 'planned')];
  assert.equal(countContributions('Zélia', catalog), 3);
  assert.equal(countContributions('Beto', catalog), 1, 'apps that are not available are not counted');
  const rows = rankContributors(['Beto', 'Álvaro', 'Zélia', 'Ana', 'Carla'], catalog);
  assert.deepEqual(rows.map((r) => `${r.name}:${r.count}`), ['Zélia:3', 'Ana:2', 'Álvaro:1', 'Beto:1', 'Carla:0']);
});

test('ties follow the alphabet of the page language, accents and case ignored', () => {
  const rows = rankContributors(['Édson', 'eduardo', 'Ederson'], []);
  assert.deepEqual(rows.map((r) => r.name), ['Ederson', 'Édson', 'eduardo']);
});

test('the real catalog: Bruno has the three apps and the table lists everyone with their count', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8'));
  const catalog = Array.isArray(raw) ? raw : (raw.simulators ?? raw.apps);
  const people = parsePeople(JSON.parse(await readFile(new URL('../data/people.json', import.meta.url), 'utf8'))).map((p) => p.name);
  const rows = rankContributors(people, catalog);
  assert.equal(rows.find((r) => r.name === 'Bruno Boessio Vizzotto').count, 3);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].count >= rows[i].count);
});

test('people registry: every person has a title and an institution; names get the title in front', async () => {
  const people = parsePeople(JSON.parse(await readFile(new URL('../data/people.json', import.meta.url), 'utf8')));
  for (const p of people) { assert.ok(p.title, `${p.name} sem título`); assert.ok(p.institution, `${p.name} sem instituição`); }
  const locales = Object.fromEntries(await Promise.all(['pt-BR', 'en', 'es'].map(async (l) => [l, JSON.parse(await readFile(new URL(`../locales/${l}.json`, import.meta.url), 'utf8'))])));
  for (const p of people) for (const l of Object.keys(locales)) assert.ok(locales[l][p.title], `título ${p.title} sem tradução em ${l}`);
  const tr = (l) => (key) => locales[l][key] ?? key;
  assert.equal(displayName('Lucas Vizzotto Bellinaso', people, tr('pt-BR')), 'Prof. Dr. Lucas Vizzotto Bellinaso');
  assert.equal(displayName('Lucas Vizzotto Bellinaso', people, tr('en')), 'Prof. Lucas Vizzotto Bellinaso');
  assert.equal(displayName('Lucas Vizzotto Bellinaso', people, tr('es')), 'Prof. Dr. Lucas Vizzotto Bellinaso');
  assert.equal(displayName('Lucas Vizzotto Bellinaso', people), 'Lucas Vizzotto Bellinaso', 'sem tradução, sem título');
  assert.equal(displayName('Pessoa Fora do Cadastro', people, tr('pt-BR')), 'Pessoa Fora do Cadastro');
  assert.equal(people.find((p) => p.name === 'Bruno Boessio Vizzotto').institution, 'Unipampa');
  assert.throws(() => parsePeople({schemaVersion: 1, people: [{name: 'A'}, {name: 'A'}]}), TypeError);
  assert.throws(() => parsePeople({schemaVersion: 2, people: []}), TypeError);
  assert.equal(displayName('A', parsePeople({schemaVersion: 1, people: [{name: 'A', title: ''}]})), 'A');
});
