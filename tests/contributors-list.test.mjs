import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// The site's contributors table counts apps by exact name match (assets/js/document.js), so a name spelled two ways in
// data/simulators.json splits one person into two rows (or hides the apps of one of them).
test('every author and contributor of the catalog is listed in the contributors table, spelled the same way', async () => {
  const source = await readFile(new URL('../assets/js/document.js', import.meta.url), 'utf8');
  const people = JSON.parse(/const people = (\[[^\]]*\])/.exec(source)[1].replace(/'/g, '"'));
  const raw = JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8'));
  const catalog = Array.isArray(raw) ? raw : (raw.simulators ?? raw.apps);
  const unlisted = new Set();
  for (const app of catalog) for (const name of [...(app.authors ?? []), ...(app.contributors ?? [])]) if (!people.includes(name)) unlisted.add(`${name} (${app.id})`);
  assert.deepEqual([...unlisted], [], 'add the person to `people` in assets/js/document.js or use the spelling already listed');
});

import {countContributions, rankContributors} from '../assets/js/contributors.js';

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
  const source = await readFile(new URL('../assets/js/document.js', import.meta.url), 'utf8');
  const people = JSON.parse(/const people = (\[[^\]]*\])/.exec(source)[1].replace(/'/g, '"'));
  const rows = rankContributors(people, catalog);
  assert.equal(rows.find((r) => r.name === 'Bruno Boessio Vizzotto').count, 3);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].count >= rows[i].count);
});
