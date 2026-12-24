// A model and the files beside it in one text (assets/js/evlm/pack.js), and the address of a file beside a link (assets/js/remote-file.js): the same result from a link and from a folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packModel } from '../assets/js/evlm/pack.js';
import { collectFiles } from '../assets/js/evlm/files.js';
import { parseEvlm } from '../assets/js/evlm/parser.js';
import { runEvlm } from '../assets/js/evlm/run.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { besideFixed, besideLink, linkPath } from '../assets/js/remote-file.js';

const loader = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`), run = (m, p) => runModel(m, p, { loader });
const PORTS = '  ports\n    p = electrical()\n    n = electrical()\n  end\n';
const MAIN = `evlm 1
% o circuito
model carga
  parameters
    Load = param(component('../cargas/rl.evlm', R=4), choices=[component('../cargas/rl.evlm'), component('../cargas/varias.evlm#par')])
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=s, n=gnd, V=10)   % a fonte
    AM = ammeter(p=s, n=a, i=i)
    Z1 = Load(p=a, n=gnd)
    X1 = rl(p=a, n=gnd)
  end
  model rl
${PORTS.replace(/^/gm, '  ').trimEnd()}
    netlist
      R1 = resistor(p=p, n=n, R=100)
    end
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
end
`;
const FILES = {
  'cargas/rl.evlm': `evlm 1\nmodel rl\n  authors = ['Ana Souza']\n  parameters\n    R = param(5)\n    Coil = param(component('pecas/l.evlm'))\n  end\n${PORTS}  netlist\n    R1 = resistor(p=p, n=m, R=R)\n    L1 = Coil(p=m, n=n)\n  end\n  simulation = transient(tStop=1,\n    dt=1e-3)\nend\n`,
  'cargas/pecas/l.evlm': `evlm 1\nmodel rl\n${PORTS}  netlist\n    L1 = inductor(p=p, n=n, L=1e-3)\n  end\nend\n`,
  'cargas/varias.evlm': `evlm 1\nmodel varias\n${PORTS}  netlist\n    P1 = par(p=p, n=n)\n  end\n  model um\n${PORTS}    netlist\n      R1 = resistor(p=p, n=n, R=8)\n    end\n  end\n  model par\n${PORTS}    netlist\n      A = um(p=p, n=n)\n      B = um(p=p, n=n)\n    end\n  end\nend\n`,
};
const path = 'modelos/carga.evlm', read = (p) => FILES[p] ?? null;

test('packed, the model gives the same signals as with its files, for each choice', async () => {
  const files = collectFiles(MAIN, { path, read }).files; assert.equal(Object.keys(files).length, 3);
  const p = packModel(MAIN, { path, files }); assert.deepEqual(parseEvlm(p.text).errors, []); assert.deepEqual([p.packed.length, p.left], [3, []]); assert.doesNotMatch(p.text, /component\('[^#']/);
  const names = Object.fromEntries(p.packed.map((x) => [x.path, x.name])); assert.equal(new Set(Object.values(names)).size, 3);
  for (const [byFile, byName] of [[null, null], ['../cargas/varias.evlm#par', names['cargas/varias.evlm']]]) {
    const a = await runEvlm(MAIN, { run, files, path, values: byFile ? { Load: { source: 'file', ref: byFile } } : {} }), b = await runEvlm(p.text, { run, values: byName ? { Load: { source: 'local', ref: byName } } : {} });
    assert.equal(a.ok, true, JSON.stringify(a.problems)); assert.equal(b.ok, true, JSON.stringify(b.problems)); assert.ok(a.signals.AM.length > 10); assert.deepEqual(b.signals.AM, a.signals.AM);
  }
});

test('it is an edit of the text: the rest stays, and what only a main model has becomes a comment', () => {
  const p = packModel(MAIN, { path, files: FILES }); assert.ok(p.text.startsWith(MAIN.slice(0, MAIN.indexOf('Load =')))); assert.match(p.text, /% a fonte/); assert.match(p.text, /authors = \['Ana Souza'\]/); assert.match(p.text, /% simulation = transient\(tStop=1,\n\s*% dt=1e-3\)/); assert.match(p.text, /% cargas\/rl\.evlm sha256=[0-9a-f]{64}/);
  assert.equal(packModel(p.text, { path, files: FILES }).text, p.text, 'again: nothing to join');
  const crlf = packModel(MAIN.replace(/\n/g, '\r\n'), { path, files: FILES }).text; assert.equal(crlf.replace(/\r\n/g, '\n'), p.text); assert.doesNotMatch(crlf, /[^\r]\n/);
});

test('a missing file, one outside the folder and one with an error stay as they were, and are said', () => {
  const one = (ref) => MAIN.replace(/param\(component.*\n/, `param(component('${ref}'))\n`);
  for (const [ref, files] of [['falta.evlm', {}], ['../../fora.evlm', { 'fora.evlm': FILES['cargas/rl.evlm'] }], ['erro.evlm', { 'modelos/erro.evlm': 'evlm 1\nmodel x\n' }], ['../cargas/varias.evlm#nada', FILES]]) { const t = one(ref), r = packModel(t, { path, files }); assert.deepEqual([r.text, r.packed, r.left], [t, [], [ref]], ref); }
});

test('beside a link: the same repository and the same revision, never another place', () => {
  const c = 'a'.repeat(40), raw = `https://raw.githubusercontent.com/ana/pesquisa/${c}/modelos/carga.evlm`;
  assert.equal(linkPath(raw), 'modelos/carga.evlm'); assert.equal(besideLink(raw, 'cargas/rl 1.evlm'), `https://raw.githubusercontent.com/ana/pesquisa/${c}/cargas/rl%201.evlm`);
  assert.equal(linkPath('https://raw.githubusercontent.com/ana/p/refs/heads/main/x.m'), 'x.m'); assert.equal(besideLink('https://raw.githubusercontent.com/ana/p/refs/heads/main/x.m', 'd/a.csv'), 'https://raw.githubusercontent.com/ana/p/refs/heads/main/d/a.csv');
  assert.equal(besideLink('https://cdn.jsdelivr.net/gh/ana/p@1.0/a/x.m', 'b.csv'), 'https://cdn.jsdelivr.net/gh/ana/p@1.0/b.csv'); assert.equal(linkPath('https://cdn.jsdelivr.net/npm/@ana/p@1/a/x.m'), 'a/x.m');
  assert.equal(besideLink(`https://gist.githubusercontent.com/ana/12ab/raw/${c}/x.m`, 'b.csv'), 'https://gist.githubusercontent.com/ana/12ab/raw/b.csv'); assert.equal(besideLink('https://gist.githubusercontent.com/ana/12ab/raw/x.m', 'd/b.csv'), null);
  assert.deepEqual([raw, `https://gist.githubusercontent.com/ana/12ab/raw/${c}/x.m`, 'https://raw.githubusercontent.com/ana/p/main/x.m', 'https://cdn.jsdelivr.net/gh/ana/p@1.0/x.m'].map(besideFixed), [true, false, false, false], 'a commit fixes what is beside it; the revision of a Gist is of one file');
  for (const p of ['../x', 'a/../../x', '', 'a//b', '..\\x']) assert.equal(besideLink(raw, p), null, p); assert.equal(new URL(besideLink(raw, 'https:%2f%2fevil.org')).origin, 'https://raw.githubusercontent.com');
});
