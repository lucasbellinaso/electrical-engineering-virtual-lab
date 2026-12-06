import test from 'node:test';
import assert from 'node:assert/strict';
import { createTabs, parseSession, validateName, withExtension, uniqueName, extensionOf, decodeFileBytes, FilesError, LIMITS } from '../experiments/script-studio/files-core.js';
import { createFilesStore } from '../experiments/script-studio/files-store.js';
import { formatChanges, applyChanges, lintDiagnostics } from '../experiments/script-studio/editor-core.js';
import { fakeIndexedDB } from './helpers/fake-indexeddb.mjs';

test('nomes: validação, extensão padrão e nomes únicos', () => {
  assert.equal(validateName('  a.evls ').name, 'a.evls');
  for (const [n, e] of [['', 'empty'], ['a/b', 'chars'], ['a:b', 'chars'], ['.oculto', 'dots'], ['x'.repeat(81), 'tooLong']]) assert.equal(validateName(n).error, e, n);
  assert.equal(withExtension('filtro'), 'filtro.evls');
  assert.equal(withExtension('f.M'), 'f.M');
  assert.equal(extensionOf('F.EVLM'), '.evlm');
  assert.equal(uniqueName('a.evls', ['A.evls', 'a-2.evls']), 'a-3.evls');
});

test('abas: novo, abrir, ativar, vizinhas cíclicas e fechar escolhe a vizinha', () => {
  const t = createTabs();
  const a = t.add({ name: 'a', text: '1' });
  const b = t.add({ name: 'b.m', text: '2' });
  const c = t.open('a.evls', '3'); // colide com a: vira a-2
  assert.deepEqual(t.tabs.map((x) => x.name), ['a.evls', 'b.m', 'a-2.evls']);
  assert.equal(t.activeId, c.id);
  assert.equal(t.neighbor(1).id, a.id);
  assert.equal(t.neighbor(-1, a.id).id, c.id);
  t.activate(b.id);
  assert.equal(t.close(b.id).id, b.id);
  assert.equal(t.activeId, c.id);
  t.close(c.id);
  assert.equal(t.activeId, a.id);
  t.close(a.id);
  assert.equal(t.active, null);
  assert.throws(() => { for (let i = 0; i <= LIMITS.maxTabs; i++) t.add({ name: `n${i}` }); }, (e) => e instanceof FilesError && e.code === 'tooManyTabs');
});

test('abas: modificado, salvar e renomear', () => {
  const t = createTabs();
  const a = t.add({ name: 'a', text: 'x' });
  const b = t.add({ name: 'b', text: '' });
  assert.equal(t.isModified(a.id), false);
  t.setText(a.id, 'xy');
  assert.equal(t.isModified(a.id), true);
  assert.deepEqual(t.modified().map((x) => x.id), [a.id]);
  t.setText(a.id, 'x');
  assert.equal(t.isModified(a.id), false, 'voltar ao texto salvo limpa o indicador');
  const n = t.add({ name: 'novo', text: 'z', saved: false });
  assert.equal(t.isModified(n.id), true);
  t.markSaved(n.id);
  assert.equal(t.isModified(n.id), false);
  assert.deepEqual(t.rename(a.id, 'b.evls'), { ok: false, error: 'duplicate', name: 'b.evls' });
  assert.equal(t.rename(a.id, 'raiz').name, 'raiz.evls');
  assert.equal(t.rename(a.id, 'x/y').error, 'chars');
  assert.ok(b);
});

test('sessão: ida e volta preserva texto, modificação, breakpoints, cursor e aba ativa; savedText só quando difere', () => {
  const t = createTabs();
  const a = t.add({ name: 'a', text: 'a = 1;\nb = 2;\n', breakpoints: [2, 1, 2], cursor: 4 });
  const b = t.add({ name: 'b.m', text: 'ç é α\n', saved: true });
  t.setText(a.id, 'a = 1;\nb = 3;\n');
  t.activate(a.id);
  const text = t.serialize();
  assert.equal(JSON.parse(text).data.tabs[1].savedText, undefined);
  const back = createTabs(parseSession(text));
  assert.equal(back.activeId, a.id);
  assert.deepEqual(back.tabs.map((x) => [x.name, x.text, back.isModified(x.id), x.breakpoints, x.cursor]), [
    ['a.evls', 'a = 1;\nb = 3;\n', true, [1, 2], 4], ['b.m', 'ç é α\n', false, [], 0]]);
  assert.equal(back.get(a.id).savedText, 'a = 1;\nb = 2;\n');
  assert.equal(back.add({ name: 'c' }).id, b.id + 1, 'nextId segue');
});

test('sessão inválida é rejeitada com FilesError', () => {
  const ok = { application: 'script-studio', kind: 'session', schemaVersion: 1, data: { active: 1, tabs: [{ id: 1, name: 'a.evls', text: '' }] } };
  assert.doesNotThrow(() => parseSession(JSON.stringify(ok)));
  const variants = [
    'não é json', JSON.stringify({ ...ok, application: 'outro' }), JSON.stringify({ ...ok, schemaVersion: 2 }),
    JSON.stringify({ ...ok, data: { tabs: [] } }), JSON.stringify({ ...ok, data: { tabs: [{ id: 1, name: 'a', text: 1 }] } }),
    JSON.stringify({ ...ok, data: { tabs: [{ id: 1, name: 'a', text: '' }, { id: 1, name: 'b', text: '' }] } }),
    JSON.stringify({ ...ok, data: { tabs: [{ id: 1, name: 'a', text: '' }, { id: 2, name: 'A', text: '' }] } }),
    JSON.stringify({ ...ok, data: { tabs: [{ id: 1, name: '../x', text: '' }] } }),
  ];
  for (const v of variants) assert.throws(() => parseSession(v), (e) => e instanceof FilesError && e.code === 'invalidSession');
  const odd = parseSession(JSON.stringify({ ...ok, data: { active: 99, tabs: [{ id: 3, name: 'a', text: 'ab', cursor: 50, breakpoints: ['x', -1, 2.5, 4] }] } }));
  assert.equal(odd.active, 3); assert.equal(odd.tabs[0].cursor, 2); assert.deepEqual(odd.tabs[0].breakpoints, [4]); assert.equal(odd.nextId, 4);
});

test('sessão grande demais não é serializada', () => {
  const t = createTabs();
  for (let i = 0; i < 3; i++) t.add({ name: `f${i}`, text: 'x'.repeat(LIMITS.maxChars - 10) });
  assert.throws(() => t.serialize(), (e) => e.code === 'sessionTooLarge');
});

test('arquivos do computador: UTF-8 estrito, BOM, CRLF, binário e tamanho', () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.deepEqual(decodeFileBytes(enc('τ = 1;\r\nb\r\n')), { ok: true, text: 'τ = 1;\nb\n' });
  assert.equal(decodeFileBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x61])).text, 'a');
  assert.equal(decodeFileBytes(new Uint8Array([0x61, 0xe9, 0x62])).error, 'encoding'); // latin-1
  assert.equal(decodeFileBytes(new Uint8Array([0x61, 0, 0x62])).error, 'binary');
  assert.equal(decodeFileBytes(new Uint8Array(LIMITS.maxBytes + 1)).error, 'size');
  assert.equal(decodeFileBytes(enc('')).text, '');
});

test('armazenamento: vazio, ida e volta, sessão corrompida guardada à parte, falha do IndexedDB', async () => {
  const api = fakeIndexedDB();
  const store = createFilesStore(api, 'teste');
  assert.deepEqual(await store.load(), { status: 'empty' });
  const t = createTabs();
  t.add({ name: 'a', text: 'x = 1;\n', saved: false, breakpoints: [1] });
  t.add({ name: 'b.m', text: 'y' });
  await store.save(t);
  const r = await store.load();
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.tabs.tabs.map((x) => [x.name, x.text, r.tabs.isModified(x.id)]), [['a.evls', 'x = 1;\n', true], ['b.m', 'y', false]]);
  api.values.set('session', '{quebrado');
  const bad = await store.load();
  assert.equal(bad.status, 'invalid');
  assert.equal(await store.readInvalid(), '{quebrado');
  api.fail(true);
  await assert.rejects(store.save(t), /quota/);
  await assert.rejects(store.load(), /quota/);
  assert.throws(() => createFilesStore(null));
});

const CODE = 'x = 1;\nif x\n  y = 2;\n      z = 3;\nend\nfor k = 1:3\nx = x + k;\nend\n';
test('formatador: só indentação; arquivo todo', () => {
  const r = formatChanges(CODE);
  assert.ok(r.ok && r.changedLines > 0);
  const out = applyChanges(CODE, r.changes);
  assert.equal(out, 'x = 1;\nif x\n    y = 2;\n    z = 3;\nend\nfor k = 1:3\n    x = x + k;\nend\n');
  const strip = (s) => s.split('\n').map((l) => l.trimStart()).join('\n');
  assert.equal(strip(out), strip(CODE), 'o texto fora da indentação não muda');
  assert.equal(formatChanges(out).changedLines, 0, 'idempotente');
});

test('formatador: seleção limita as linhas; erro de sintaxe não formata; unicode e comentário intactos', () => {
  const sel = formatChanges(CODE, { fromLine: 3, toLine: 3 });
  assert.equal(applyChanges(CODE, sel.changes).split('\n')[2], '    y = 2;');
  assert.equal(applyChanges(CODE, sel.changes).split('\n')[3], '      z = 3;');
  const err = formatChanges('if x\n  y = (1;\n');
  assert.equal(err.ok, false);
  assert.ok(lintDiagnostics('if x\n  y = (1;\n').length > 0);
  const uni = 'if 1\n  τ = 2; % ação  com   espaços\nend\n';
  assert.equal(applyChanges(uni, formatChanges(uni).changes), 'if 1\n    τ = 2; % ação  com   espaços\nend\n');
});

test('abas: move reordena, limita o destino, mantém a ativa e persiste na ordem nova', () => {
  const t = createTabs();
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((n) => t.add({ name: n, text: n }));
  t.activate(b.id);
  const order = () => t.tabs.map((x) => x.name.replace('.evls', '')).join('');
  assert.equal(t.move(a.id, 2), true);
  assert.equal(order(), 'bcad');
  assert.equal(t.activeId, b.id);
  assert.equal(t.move(d.id, -5), true); // limitado ao início
  assert.equal(order(), 'dbca');
  assert.equal(t.move(d.id, 99), true); // limitado ao fim
  assert.equal(order(), 'bcad');
  assert.equal(t.move(c.id, 1), false); // já está lá
  assert.equal(t.move(999, 0), false);
  assert.equal(t.move(a.id, NaN), false);
  const again = createTabs(parseSession(t.serialize()));
  assert.equal(again.tabs.map((x) => x.name.replace('.evls', '')).join(''), 'bcad');
});

test('abas: insert devolve a aba fechada na posição original (desfazer), sem breakpoints, e respeita limites', () => {
  const t = createTabs();
  const a = t.add({ name: 'a', text: '1' });
  const b = t.add({ name: 'b', text: '2', breakpoints: [1] });
  t.add({ name: 'c', text: '3' });
  t.activate(b.id);
  b.text = 'editado';
  const snap = { id: b.id, name: b.name, text: b.text, savedText: b.savedText, cursor: 3, rt: { handle: { h: 1 }, folderName: 'b.evls' } };
  t.close(b.id);
  const back = t.insert(snap, 1, { activate: true });
  assert.deepEqual(t.tabs.map((x) => x.id), [a.id, b.id, t.tabs[2].id]);
  assert.equal(t.activeId, b.id);
  assert.equal(back.text, 'editado');
  assert.equal(t.isModified(b.id), true); // savedText preservado
  assert.deepEqual(back.breakpoints, []);
  assert.equal(back.rt.handle.h, 1);
  assert.equal(back.rt.state, null);
  assert.throws(() => t.insert(snap, 0), (e) => e.code === 'duplicateId');
  const x = createTabs();
  for (let i = 0; i < LIMITS.maxTabs; i++) x.add({ name: `t${i}`, text: '' });
  assert.throws(() => x.insert({ id: 500, name: 'z', text: '' }), (e) => e.code === 'tooManyTabs');
  // nome que colidiu enquanto a aba estava fechada ganha sufixo
  const y = createTabs();
  const p = y.add({ name: 'p', text: '' });
  const snapP = { id: p.id, name: p.name, text: '', savedText: '', rt: {} };
  y.close(p.id);
  y.add({ name: 'p', text: '' });
  assert.equal(y.insert(snapP, 0).name, 'p-2.evls');
});
