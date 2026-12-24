// Entrega de arquivos da pasta ao script (lado HOST): nomes literais no tradutor, sessão de arquivos do runtime, condutor
// (`files-out`), host (campos da mensagem `run`) e módulo da página (leitura da pasta e gravação). As funções de dados
// (readmatrix etc.) são de outra parte (chegam pelos ganchos readTextFile/writeTextFile de setSession); aqui o encanamento é testado com funções temporárias `testread`/`testwrite`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate, scanFileNames } from '../assets/js/script/translate/translate.js';
import { NO_FILES } from '../assets/js/script/translate/files.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { registry } from '../assets/js/script/runtime/registry.js';
import { entry } from '../assets/js/script/runtime/fnlib.js';
import { Conductor, FILES_FLUSH_MS } from '../assets/js/script/exec/conductor.js';
import { createSession } from '../assets/js/script/exec/host.js';
import { FILE_LIMITS, createFileSession, isValidFileName } from '../assets/js/script/exec/files-session.js';
import { readTextFile, writeTextFile } from '../assets/js/script/runtime/io.js';
import { prepareRunFiles, createFileWriter, downloadNames, needsFiles } from '../experiments/scripts/files-io.js';

const rt = Object.freeze({ ...runtime, ...support });
const scan = (src, kv = []) => scanFileNames(src, { knownVariables: kv });

// ---- tradutor: nomes literais ----

test('scan: literais de leitura e escrita em cada função (1.º argumento; writematrix, o 2.º)', () => {
  const r = scan(`A = readmatrix('a.csv'); B = csvread("b.csv", 1, 0); C = dlmread('c.txt', ';');
writematrix(A, 'sa.csv'); csvwrite('sb.csv', A); dlmwrite("sc.dat", A, ';');`);
  assert.deepEqual(r.read, ['a.csv', 'b.csv', 'c.txt']);
  assert.deepEqual(r.write, ['sa.csv', 'sb.csv', 'sc.dat']);
  assert.equal(r.dynamic, false);
});

test('scan: variável atribuída só com um texto literal vale como literal; qualquer outra ligação a torna dinâmica', () => {
  assert.deepEqual(scan("f = 'x.csv'; A = readmatrix(f);").read, ['x.csv']);
  assert.equal(scan("f = 'x.csv'; A = readmatrix(f);").dynamic, false);
  const two = scan("f = 'x.csv'; f = 'y.csv'; A = readmatrix(f);"); // as duas atribuições são candidatas
  assert.deepEqual(two.read, ['x.csv', 'y.csv']); assert.equal(two.dynamic, false);
  assert.equal(scan("f = 'x.csv'; f = [f 'a']; A = readmatrix(f);").dynamic, true);
  assert.equal(scan("f = 'x.csv'; for f = 1:2, end; A = readmatrix(f);").dynamic, true);
  assert.equal(scan("f = 'x.csv';\ng(f);\nfunction r = g(f)\n r = readmatrix(f);\nend").dynamic, true);
  assert.equal(scan("A = readmatrix(['d' num2str(1) '.csv']);").dynamic, true);
  assert.equal(scan("A = readmatrix(nome);", ['nome']).dynamic, true); // variável do workspace: valor desconhecido
  assert.equal(scan("A = csvread(g());\nfunction r = g()\n r = 'a';\nend").dynamic, true);
});

test('scan: nome de escrita não literal não torna a execução dinâmica; handle e feval sim', () => {
  const w = scan("n = 3; writematrix(1, ['m' num2str(n) '.csv']);");
  assert.equal(w.dynamic, false); assert.deepEqual(w.write, []);
  assert.equal(scan('f = @readmatrix;').dynamic, true);
  assert.equal(scan("A = feval('csvread', 'x.csv');").dynamic, true);
  assert.equal(scan('h = @(x) csvread(x);').dynamic, true);
});

test('scan: variável com o nome da função não conta; scripts sem as funções devolvem a constante NO_FILES', () => {
  const r = scan('readmatrix = [1 2 3]; y = readmatrix(2);');
  assert.deepEqual(r, { read: [], write: [], dynamic: false });
  assert.equal(scan('x = 1 + 2;'), NO_FILES);
  assert.equal(scan('x = ;'), NO_FILES); // erro de sintaxe: a execução relata o erro
  assert.equal(needsFiles('x = 1'), false);
  assert.equal(needsFiles("x = csvread('a')"), true);
});

test('translate devolve r.files nos dois modos (e NO_FILES sem custo quando não há chamadas)', () => {
  const src = "A = readmatrix('a.csv');\nwritematrix(A, 'b.csv');";
  for (const mode of ['debug', 'fast']) {
    const r = translate(src, { mode, validate: false });
    assert.equal(r.ok, true);
    assert.deepEqual(r.files, { read: ['a.csv'], write: ['b.csv'], dynamic: false });
  }
  assert.equal(translate('x = 1', { mode: 'fast', validate: false }).files, NO_FILES);
  assert.equal(translate('x = ;', { validate: false }).ok, false);
});

test('sintaxe de comando: `readmatrix dados.csv` conta como leitura literal de \'dados.csv\' (nos dois modos)', () => {
  for (const mode of ['debug', 'fast']) {
    for (const fn of ['readmatrix', 'csvread', 'dlmread']) {
      const r = translate(`${fn} dados.csv`, { mode, validate: false });
      assert.equal(r.ok, true, `${mode} ${fn}`);
      assert.deepEqual({ ...r.files }, { read: ['dados.csv'], write: [], dynamic: false }, `${mode} ${fn}`);
    }
    const r = translate("x = 1;\nreadmatrix dados.csv\nB = readmatrix('b.csv');", { mode, validate: false });
    assert.deepEqual({ ...r.files }, { read: ['dados.csv', 'b.csv'], write: [], dynamic: false });
  }
});

// ---- runtime: sessão de arquivos ----

const code = (fn) => { try { fn(); } catch (e) { return e; } return null; };

test('nomes válidos: sem /, \\, .., :, vazio nem controle', () => {
  for (const n of ['a.csv', 'medidas 1.txt', 'sem_extensao', 'ç.dat', '.oculto']) assert.equal(isValidFileName(n), true, n);
  for (const n of ['', '.', '..', 'a/b.csv', 'a\\b.csv', '../x', 'a..b', 'C:x.csv', 'a:b', 'a\u0000b', 'a\nb', null, 5, undefined]) assert.equal(isValidFileName(n), false, String(n));
});

test('sessão de arquivos: leitura, escrita (o último vence), leitura do escrito e coleta do que mudou', () => {
  const f = createFileSession({ files: { 'a.csv': '1,2\n' }, folder: 'proj' });
  assert.equal(f.readTextFile('a.csv'), '1,2\n');
  f.writeTextFile('s.csv', 'um'); f.writeTextFile('s.csv', 'dois'); f.writeTextFile('a.csv', 'novo');
  assert.equal(f.readTextFile('s.csv'), 'dois');
  assert.equal(f.readTextFile('a.csv'), 'novo');
  assert.deepEqual({ ...f.take() }, { 's.csv': 'dois', 'a.csv': 'novo' });
  assert.equal(f.take(), null);
  f.writeTextFile('s.csv', 'tres');
  assert.deepEqual({ ...f.take() }, { 's.csv': 'tres' });
});

test('sessão de arquivos: erros fileNotFound (com e sem pasta), badFileName, problems, limites', () => {
  let f = createFileSession({ files: {}, folder: 'proj', problems: { 'g.csv': { code: 'fileTooLarge', params: { mb: 30, limit: 20 } }, 'h.csv': { code: 'fileNotSent', params: { limit: 20 } } } });
  let e = code(() => f.readTextFile('x.csv'));
  assert.equal(e.code, 'fileNotFound'); assert.equal(e.params.noFolder, false);
  assert.match(e.message, /^Arquivo 'x\.csv' não encontrado na pasta aberta\. Abra a pasta que contém o arquivo \(coluna Pasta\)\.$/);
  e = code(() => f.readTextFile('g.csv')); assert.equal(e.code, 'fileTooLarge'); assert.match(e.message, /30 MB.*20 MB/);
  e = code(() => f.readTextFile('h.csv')); assert.equal(e.code, 'fileNotSent');
  // nome inválido: validado só pelo runtime (io.js), antes dos ganchos; ver teste 'nome inválido' do condutor e tests/script-fileio
  f.writeTextFile('g.csv', 'agora existe'); // escrever o arquivo tira o problema
  assert.equal(f.readTextFile('g.csv'), 'agora existe');
  f = createFileSession({ files: {}, folder: null });
  e = code(() => f.readTextFile('x.csv'));
  assert.equal(e.code, 'fileNotFound'); assert.equal(e.params.noFolder, true); assert.match(e.message, /^Nenhuma pasta aberta/);
  assert.equal(code(() => createFileSession().readTextFile('x.csv')).params.noFolder, true); // sem configuração = sem pasta
  e = code(() => f.writeTextFile('big.csv', 'x'.repeat(FILE_LIMITS.maxFileBytes + 1)));
  assert.equal(e.code, 'fileTooLarge');
  assert.equal(code(() => f.writeTextFile('ok.csv', 'é'.repeat(FILE_LIMITS.maxFileBytes / 2 - 10))), null); // 2 bytes por caractere, cabe
  assert.equal(code(() => f.writeTextFile('ok2.csv', 'é'.repeat(FILE_LIMITS.maxFileBytes / 2 + 10))).code, 'fileTooLarge');
  f = createFileSession({});
  for (let i = 0; i < FILE_LIMITS.maxWrittenFiles; i++) f.writeTextFile(`f${i}.txt`, 'x');
  assert.equal(code(() => f.writeTextFile('mais.txt', 'x')).code, 'tooManyFiles');
  assert.equal(code(() => f.writeTextFile('f3.txt', 'y')), null); // reescrever um existente continua valendo
});

test('mensagens dos erros de arquivo em en e es', async () => {
  const { localizeError } = await import('../assets/js/script/messages/index.js');
  assert.match(localizeError('fileNotFound', { name: 'x.csv', noFolder: false }, 'en', ''), /File 'x\.csv' not found in the open folder/);
  assert.match(localizeError('fileNotFound', { name: 'x.csv', noFolder: true }, 'en', ''), /No folder is open/);
  assert.match(localizeError('fileNotFound', { name: 'x.csv', noFolder: false }, 'es', ''), /no encontrado en la carpeta abierta/);
  assert.match(localizeError('fileNotFound', { name: 'x.csv', noFolder: true }, 'es', ''), /No hay ninguna carpeta abierta/);
  for (const c of ['badFileName', 'fileTooLarge', 'fileReadError', 'fileNotSent', 'tooManyFiles']) {
    for (const l of ['en', 'es']) assert.notEqual(localizeError(c, { name: 'n', mb: 1, limit: 20 }, l, 'pt'), 'pt', `${c} ${l}`);
  }
});

// ---- condutor: sessão instalada e files-out ----

function withTempFns(fn) {
  // Como as funções reais: readTextFile/writeTextFile de runtime/io.js (validam o nome e chamam os ganchos da sessão).
  const read = entry({ name: 'testread', fn: (args) => [readTextFile(args[0]).length], minIn: 1, maxIn: 1, pure: false });
  const write = entry({ name: 'testwrite', fn: (args) => { writeTextFile(args[0], args[1]); return []; }, minIn: 2, maxIn: 2, maxOut: 0, pure: false });
  registry.set('testread', read); registry.set('testwrite', write);
  return Promise.resolve(fn()).finally(() => { registry.delete('testread'); registry.delete('testwrite'); });
}

function clockFn() { let t = 0; const f = () => t; f.advance = (ms) => { t += ms; }; return f; }

async function run(src, mode, cfg, now = clockFn()) {
  const r = translate(src, { mode, validate: true });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null); const msgs = [];
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls: Object.create(null), now, yieldFn: async () => {}, rt, files: cfg });
  if (mode === 'fast') c.runFast(() => mod.main(rt, env, c.io)); else await c.run(mod.main(rt, env, c.io));
  return { msgs, now };
}
const types = (msgs) => msgs.map((m) => m.type);
const outs = (msgs) => msgs.filter((m) => m.type === 'files-out').map((m) => ({ ...m.files }));

for (const mode of ['debug', 'fast']) {
  test(`condutor (${mode}): lê os arquivos enviados e escreve; files-out sai antes do done`, () => withTempFns(async () => {
    const { msgs } = await run("n = testread('a.csv');\ntestwrite('s.csv', 'ola');\ntestwrite('s.csv', 'tchau');\nm = testread('s.csv');\nprint(n, m)", mode, { files: { 'a.csv': 'abc\n' }, folder: 'proj' });
    assert.equal(msgs.filter((m) => m.type === 'out').map((m) => m.text).join(''), '4 5\n');
    assert.deepEqual(Object.assign({}, ...outs(msgs)), { 's.csv': 'tchau' }); // o 1.º write sai na hora, o último vence no fim
    assert.ok(types(msgs).indexOf('files-out') < types(msgs).indexOf('done'));
    assert.equal(msgs.at(-1).type, 'done'); assert.equal(msgs.at(-1).stats.ok, true);
  }));

  test(`condutor (${mode}): erro depois de escrever ainda envia o escrito; arquivo ausente com e sem pasta`, () => withTempFns(async () => {
    let r = await run("testwrite('s.csv', '1');\nx = testread('nao.csv');", mode, { files: {}, folder: 'proj' });
    assert.deepEqual(outs(r.msgs), [{ 's.csv': '1' }]);
    let err = r.msgs.find((m) => m.type === 'error').error;
    assert.equal(err.code, 'fileNotFound'); assert.equal(err.line, 2); assert.equal(err.params.noFolder, false);
    assert.ok(types(r.msgs).indexOf('files-out') < types(r.msgs).indexOf('error') || types(r.msgs).indexOf('files-out') < types(r.msgs).indexOf('done'));
    r = await run("x = testread('nao.csv');", mode, { files: {}, folder: null });
    err = r.msgs.find((m) => m.type === 'error').error;
    assert.match(err.message, /^Nenhuma pasta aberta/);
    assert.deepEqual(outs(r.msgs), []);
    r = await run("x = testread('nao.csv');", mode, undefined); // sem configuração (host antigo)
    assert.equal(r.msgs.find((m) => m.type === 'error').error.params.noFolder, true);
  }));

  test(`condutor (${mode}): problems vira erro só quando o script pede o arquivo; nome inválido`, () => withTempFns(async () => {
    const cfg = { files: { 'ok.csv': 'z' }, folder: 'p', problems: { 'g.csv': { code: 'fileTooLarge', params: { mb: 25, limit: 20 } } } };
    let r = await run("a = testread('ok.csv');", mode, cfg);
    assert.equal(r.msgs.some((m) => m.type === 'error'), false);
    r = await run("a = testread('g.csv');", mode, cfg);
    assert.equal(r.msgs.find((m) => m.type === 'error').error.code, 'fileTooLarge');
    r = await run("testwrite('../x.csv', 'a');", mode, cfg);
    assert.equal(r.msgs.find((m) => m.type === 'error').error.code, 'badFileName');
    assert.deepEqual(outs(r.msgs), []);
  }));
}

test('condutor: Run e Fast Run dão as mesmas mensagens de arquivo', () => withTempFns(async () => {
  const src = "testwrite('a.csv', 'x');\ntestwrite('b.csv', 'y');\ntestwrite('a.csv', 'z');\nv = testread('in.csv');";
  const cfg = () => ({ files: { 'in.csv': '12345' }, folder: 'p' });
  const a = await run(src, 'debug', cfg()); const b = await run(src, 'fast', cfg());
  assert.deepEqual(outs(a.msgs), outs(b.msgs));
  assert.deepEqual(Object.assign({}, ...outs(a.msgs)), { 'a.csv': 'z', 'b.csv': 'y' });
}));

test('condutor: envio parcial limitado por tempo (um Stop perderia o que ficou em memória); o fim envia o resto', () => withTempFns(async () => {
  const now = clockFn();
  const r = await run("testwrite('a.csv', '1');\ntestwrite('b.csv', '2');\ntestwrite('c.csv', '3');", 'fast', { files: {}, folder: 'p' }, now);
  // relógio parado: o 1.º write sai na hora (último envio = -Infinity), os outros esperam o fim
  assert.deepEqual(outs(r.msgs), [{ 'a.csv': '1' }, { 'b.csv': '2', 'c.csv': '3' }]);
  const c2 = clockFn();
  const mod = await import(`data:text/javascript;base64,${Buffer.from(translate("testwrite('a.csv', 'x');", { mode: 'fast', validate: true }).code).toString('base64')}`);
  const msgs = []; const env = Object.create(null);
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls: Object.create(null), now: c2, rt, files: { files: {}, folder: 'p' } });
  c.runFast(() => { mod.main(rt, env, c.io); c2.advance(FILES_FLUSH_MS + 1); mod.main(rt, env, c.io); });
  assert.equal(outs(msgs).length, 2); // passado o intervalo, o 2.º write também sai durante a execução (sem esperar o fim)
}));

// ---- host: campos da mensagem run ----

class FakeWorker {
  constructor() { this.sent = []; this.terminated = false; FakeWorker.all.push(this); }
  postMessage(m) { this.sent.push(m); }
  terminate() { this.terminated = true; }
  say(m) { if (this.onmessage) this.onmessage({ data: m }); }
}
FakeWorker.all = [];

test('host: run leva folder/files/fileProblems quando informados; sem eles, a mensagem não muda', () => {
  FakeWorker.all = [];
  const got = [];
  const s = createSession({ workerUrl: 'http://x/runtime-worker.js', onMessage: (m) => got.push(m), createWorker: () => new FakeWorker() });
  const w = FakeWorker.all[0];
  w.say({ type: 'ready' });
  s.run('x = 1');
  assert.deepEqual(Object.keys(w.sent[0]).sort(), ['breakpoints', 'format', 'kind', 'lang', 'source', 'type']);
  w.say({ type: 'done', stats: {} });
  s.run("A = readmatrix('a.csv')", { folder: 'proj', files: { 'a.csv': '1,2' }, fileProblems: { 'g.csv': { code: 'fileTooLarge', params: { mb: 30, limit: 20 } } } });
  const m = w.sent[1];
  assert.equal(m.folder, 'proj'); assert.deepEqual(m.files, { 'a.csv': '1,2' }); assert.equal(m.fileProblems['g.csv'].code, 'fileTooLarge');
  w.say({ type: 'files-out', files: { 's.csv': '1' } });
  w.say({ type: 'done', stats: {} });
  assert.deepEqual(got.find((x) => x.type === 'files-out').files, { 's.csv': '1' }); // entregue à página sem alteração
  s.run('x', { folder: null, files: {} });
  assert.equal(w.sent[2].folder, null); assert.deepEqual(w.sent[2].files, {});
  s.dispose();
});

test('host: Fast Run leva os mesmos campos ao Worker rápido e repassa files-out', () => {
  FakeWorker.all = [];
  const got = [];
  const s = createSession({ workerUrl: 'http://x/runtime-worker.js', onMessage: (m) => got.push(m), createWorker: () => new FakeWorker() });
  s.run('y', { mode: 'fast', folder: 'proj', files: { 'a.csv': 'q' } });
  const fw = FakeWorker.all[1];
  fw.say({ type: 'ready' });
  assert.equal(fw.sent[0].mode, 'fast'); assert.equal(fw.sent[0].folder, 'proj'); assert.deepEqual(fw.sent[0].files, { 'a.csv': 'q' });
  fw.say({ type: 'files-out', files: { 'o.csv': '9' } });
  assert.deepEqual(got.find((x) => x.type === 'files-out').files, { 'o.csv': '9' });
  s.dispose();
});

// ---- página: leitura da pasta (files-io.js) ----

class FakeFile { constructor(data, size) { this.data = data; this.size = size ?? Buffer.byteLength(data); } async text() { return this.data; } }
class FakeHandle {
  constructor(dir, name, data, size) { this.kind = 'file'; this.dir = dir; this.name = name; this.data = data; this.size = size; }
  async getFile() { if (this.dir.failRead.has(this.name)) throw new DOMException('x', 'NotAllowedError'); return new FakeFile(this.data, this.size); }
  async createWritable() {
    const h = this; let buf = '';
    if (h.dir.failWrite.has(h.name)) return { async write() { throw new Error('disco cheio'); }, async close() {}, async abort() { h.dir.aborted.push(h.name); } };
    return { async write(x) { buf += x; }, async close() { h.data = buf; h.dir.log.push(h.name); }, async abort() { h.dir.aborted.push(h.name); } };
  }
}
class FakeDir {
  constructor(name = 'proj') { this.kind = 'directory'; this.name = name; this.map = new Map(); this.failRead = new Set(); this.failWrite = new Set(); this.log = []; this.aborted = []; }
  put(n, data, size) { this.map.set(n, new FakeHandle(this, n, data, size)); return this; }
  sub(n) { const d = new FakeDir(n); this.map.set(n, d); return d; }
  async getDirectoryHandle(n, o) { const d = this.map.get(n); if (d?.kind === 'directory') return d; if (d) throw new DOMException('x', 'TypeMismatchError'); if (!o?.create) throw new DOMException('x', 'NotFoundError'); return this.sub(n); }
  async *entries() { for (const e of [...this.map]) yield e; }
  async getFileHandle(n, o) {
    if (!this.map.has(n)) { if (!(o && o.create)) throw new DOMException('x', 'NotFoundError'); this.put(n, '', 0); }
    return this.map.get(n);
  }
}

test('página: sem pasta aberta ou sem chamadas de arquivo nada é lido', async () => {
  const d = new FakeDir().put('a.csv', '1');
  assert.deepEqual(await prepareRunFiles({ source: "readmatrix('a.csv')", dirHandle: null }), { folder: null, files: {}, fileProblems: undefined, all: false, sentCount: 0, sentBytes: 0 });
  const r = await prepareRunFiles({ source: 'x = 1', dirHandle: d });
  assert.equal(r.folder, 'proj'); assert.deepEqual(r.files, {}); assert.equal(r.sentCount, 0);
});

test('página: literais — só esses arquivos da raiz; BOM removido; ausente não é erro; nome inválido ignorado', async () => {
  const d = new FakeDir().put('a.csv', '﻿1,2\n').put('b.csv', '3').put('c.csv', '4');
  const r = await prepareRunFiles({ source: "A = readmatrix('a.csv'); B = csvread('naoexiste.csv'); C = dlmread('sub/x.csv'); D = readmatrix('..');", dirHandle: d });
  assert.deepEqual(r.files, { 'a.csv': '1,2\n' });
  assert.equal(r.fileProblems, undefined); assert.equal(r.all, false);
  assert.equal(r.sentCount, 1);
});

test('página: arquivo > 20 MB e arquivo ilegível viram fileProblems (o envio dos demais continua)', async () => {
  const d = new FakeDir().put('grande.csv', 'x', 21 * 1048576).put('ok.csv', '1').put('perm.csv', '2');
  d.failRead.add('perm.csv');
  const r = await prepareRunFiles({ source: "a = readmatrix('grande.csv'); b = readmatrix('ok.csv'); c = readmatrix('perm.csv');", dirHandle: d });
  assert.deepEqual(r.files, { 'ok.csv': '1' });
  assert.deepEqual(r.fileProblems['grande.csv'], { code: 'fileTooLarge', params: { mb: 21, limit: 20 } });
  assert.equal(r.fileProblems['perm.csv'].code, 'fileReadError');
});

test('página: nome não literal envia todos os arquivos da raiz sem extensão binária, em ordem, com orçamento de 20 MB', async () => {
  const d = new FakeDir().put('b.txt', 'B').put('a.csv', 'A').put('foto.PNG', 'x').put('plan.xlsx', 'x').put('sem_ext', 'S').put('dados.mat', 'x');
  let r = await prepareRunFiles({ source: 'f = input(); A = readmatrix(f);', dirHandle: d, knownVariables: [] });
  assert.equal(r.all, true);
  assert.deepEqual(Object.keys(r.files), ['a.csv', 'b.txt', 'sem_ext']);
  assert.equal(r.sentCount, 3);
  // orçamento: 3 arquivos de 9 MB; o terceiro não cabe nos 20 MB totais
  const m = 9 * 1048576;
  const g = new FakeDir().put('a.csv', 'A', m).put('b.csv', 'B', m).put('c.csv', 'C', m).put('d.csv', 'D', 21 * 1048576);
  r = await prepareRunFiles({ source: 'A = readmatrix(nome);', dirHandle: g, knownVariables: ['nome'] });
  assert.deepEqual(Object.keys(r.files), ['a.csv', 'b.csv']);
  assert.equal(r.fileProblems['c.csv'].code, 'fileNotSent');
  assert.equal(r.fileProblems['d.csv'].code, 'fileTooLarge');
  assert.match(code(() => createFileSession({ files: r.files, folder: 'p', problems: r.fileProblems }).readTextFile('c.csv')).message, /não foi enviado ao script/);
});

test('página: dados em subpastas, por nome literal ou não, com a raiz antes; o script lê, escreve e relê pelo caminho', async () => {
  const d = new FakeDir().put('r.csv', 'R'); d.sub('dados').put('a.csv', '1,2\n3,4\n').put('foto.png', 'x').sub('2026').put('b.csv', '5'); d.sub('vazia');
  let r = await prepareRunFiles({ source: "A = readmatrix('dados/a.csv'); B = readmatrix('dados/nao.csv'); C = readmatrix('nada/a.csv'); D = readmatrix('dados/../r.csv');", dirHandle: d });
  assert.deepEqual(r.files, { 'dados/a.csv': '1,2\n3,4\n' }); assert.equal(r.fileProblems, undefined);
  r = await prepareRunFiles({ source: 'A = readmatrix(nome);', dirHandle: d, knownVariables: ['nome'] }); assert.deepEqual(Object.keys(r.files), ['r.csv', 'dados/a.csv', 'dados/2026/b.csv']);
  for (const mode of ['debug', 'fast']) {
    const { runScript } = await import('./helpers/run-script.mjs');
    const x = await runScript("A = readmatrix(['dados/' 'a.csv']); writematrix(2*A, 'saida/2026/dobro.csv'); B = readmatrix('saida/2026/dobro.csv');", { mode, files: r }); assert.equal(x.ok, true, JSON.stringify(x.error)); assert.deepEqual([...x.env.B.re], [2, 6, 4, 8]);
    const w = createFileWriter({ dirHandle: d }); w.add(x.filesOut); assert.deepEqual((await w.finish()).names, ['saida/2026/dobro.csv']);
    assert.equal(d.map.get('saida').map.get('2026').map.get('dobro.csv').data.trim(), '2,4\n6,8');
    for (const bad of ['../x.csv', '/x.csv', 'a\\\\b.csv', 'a//b.csv', 'dados/']) assert.equal((await runScript(`writematrix(1, '${bad}');`, { mode, files: r })).error.code, 'badFileName', bad);
  }
  const down = []; const w = createFileWriter({ download: (n) => down.push(n) }); w.add({ 'saida/a.csv': '1' }); await w.finish(); assert.deepEqual(down, ['saida__a.csv'], 'sem pasta, um download');
});

test('subpastas: o limite de 20 MB é da soma, e uma pasta sem permissão ou um arquivo no lugar dela é um erro daquele arquivo', async () => {
  const m = 9 * 1048576, d = new FakeDir().put('r.csv', 'R', m); d.sub('dados').put('a.csv', 'A', m).put('b.csv', 'B', m).sub('fundo').put('c.csv', 'C', 1);
  const r = await prepareRunFiles({ source: 'A = readmatrix(nome);', dirHandle: d, knownVariables: ['nome'] }); assert.deepEqual(Object.keys(r.files), ['r.csv', 'dados/a.csv', 'dados/fundo/c.csv']); assert.deepEqual(Object.keys(r.fileProblems), ['dados/b.csv']); assert.equal(r.fileProblems['dados/b.csv'].code, 'fileNotSent');
  const out = new FakeDir().put('ocupado', 'x'), make = out.getDirectoryHandle.bind(out); out.getDirectoryHandle = async (n, o) => { if (n === 'negada') throw new DOMException('x', 'NotAllowedError'); return make(n, o); };
  const w = createFileWriter({ dirHandle: out }); w.add({ 'negada/a.csv': '1', 'ocupado/b.csv': '2', 'boa/c.csv': '3' }); const f = await w.finish(); assert.deepEqual([f.names, [...f.errors].sort()], [['boa/c.csv'], ['negada/a.csv', 'ocupado/b.csv']]); assert.equal(out.map.get('ocupado').data, 'x');
});

test('sem pasta, caminhos diferentes nunca baixam com o mesmo nome', async () => {
  const names = downloadNames(['saida/b.csv', 'saida__b.csv', 'saida/B.csv', 'saida__b (2).csv', 'a/b/c', 'a__b/c']); assert.deepEqual([...names], [['saida__b.csv', 'saida__b.csv'], ['saida__b (2).csv', 'saida__b (2).csv'], ['saida/b.csv', 'saida__b (3).csv'], ['saida/B.csv', 'saida__B (4).csv'], ['a/b/c', 'a__b__c'], ['a__b/c', 'a__b__c (2)']]);
  const got = {}, w = createFileWriter({ download: (n, t) => { got[n] = t; } }); w.add({ 'saida/b.csv': '1', 'saida__b.csv': '2' }); await w.finish(); assert.deepEqual(got, { 'saida__b (2).csv': '1', 'saida__b.csv': '2' });
});

// ---- página: gravação ----

test('gravador com pasta: cria/sobrescreve na raiz, o último texto de cada nome vence, avisa nomes', async () => {
  const d = new FakeDir().put('velho.csv', 'antigo');
  const w = createFileWriter({ dirHandle: d });
  w.add({ 'velho.csv': 'novo', 'n.csv': '1' });
  w.add({ 'n.csv': '2' });
  const r = await w.finish();
  assert.equal(r.mode, 'folder'); assert.deepEqual(r.errors, []);
  assert.deepEqual([...r.names].sort(), ['n.csv', 'velho.csv']);
  assert.equal(d.map.get('velho.csv').data, 'novo');
  assert.equal(d.map.get('n.csv').data, '2');
});

test('gravador: nomes inválidos e textos grandes demais são recusados sem tocar na pasta; falha de disco aborta e relata', async () => {
  const d = new FakeDir();
  d.failWrite.add('ruim.csv');
  const w = createFileWriter({ dirHandle: d });
  w.add({ '../fora.csv': 'x', 'a/../b.csv': 'x', '/b.csv': 'x', 'a//b.csv': 'x', 'ok.csv': 'ok', 'ruim.csv': 'y', 'enorme.csv': 'x'.repeat(FILE_LIMITS.maxFileBytes + 1) });
  const r = await w.finish();
  assert.deepEqual(r.names, ['ok.csv']);
  assert.deepEqual([...r.errors].sort(), ['../fora.csv', '/b.csv', 'a/../b.csv', 'a//b.csv', 'enorme.csv', 'ruim.csv']);
  assert.deepEqual([...d.map.keys()].sort(), ['ok.csv', 'ruim.csv']); // 'ruim.csv' foi criado vazio (getFileHandle create) e abortado
  assert.deepEqual(d.aborted, ['ruim.csv']);
});

test('gravador sem pasta: nada baixa até finish(); depois baixa cada arquivo uma vez, com o último texto', async () => {
  const got = [];
  const w = createFileWriter({ dirHandle: null, download: (n, t) => got.push([n, t]) });
  w.add({ 'a.csv': '1' }); w.add({ 'a.csv': '2', 'b.csv': '3' });
  assert.deepEqual(got, []);
  const r = await w.finish();
  assert.equal(r.mode, 'download');
  assert.deepEqual(Object.fromEntries(got), { 'a.csv': '2', 'b.csv': '3' });
  assert.deepEqual([...r.names].sort(), ['a.csv', 'b.csv']);
  assert.deepEqual((await w.finish()).names.length, 2); // finish repetido não baixa de novo
  assert.equal(got.length, 2);
});

test('ponta a ponta (sem o Worker): escaneia, lê da pasta, executa no condutor e grava o que o script escreveu', () => withTempFns(async () => {
  const d = new FakeDir().put('in.csv', '1,2,3\n');
  const src = "A = readmatrix('in.csv');\nB = testread('in.csv');\ntestwrite('out.csv', 'ok');";
  const prep = await prepareRunFiles({ source: src, dirHandle: d });
  assert.deepEqual(prep.files, { 'in.csv': '1,2,3\n' });
  const writer = createFileWriter({ dirHandle: d });
  // `readmatrix` ainda não existe no registro desta parte: troca por testread só para executar
  const { msgs } = await run(src.replace("A = readmatrix('in.csv');", 'A = 1;'), 'debug', { files: prep.files, folder: prep.folder });
  for (const m of msgs) if (m.type === 'files-out') writer.add(m.files);
  const res = await writer.finish();
  assert.deepEqual(res.names, ['out.csv']);
  assert.equal(d.map.get('out.csv').data, 'ok');
}));

test('a script of a link: only what its text names, beside it, and what it declares with a sha256', async () => {
  const F = { 'dados/a.csv': '1,2', 'f.m': "function y = f()\ny = readmatrix('dados/b.csv');\nend", 'dados/b.csv': '3', 'outro.csv': 'x', 'cargas/m.evlm': "evlm 1\nmodel m\n  parameters\n    L = param(component('l.evlm'))\n  end\nend", 'cargas/l.evlm': 'evlm 1\nmodel l\nend' }, asked = [];
  const beside = { folder: 'ana/p', read: async (p) => { asked.push(p); return p in F ? { text: F[p] } : { error: 'linkMissing' }; } }, run = (source) => prepareRunFiles({ source, dirHandle: null, beside });
  const r = await run("% @file f.m\n% @file outro.csv sha256=" + '0'.repeat(64) + "\nx = readmatrix('dados/a.csv'); y = f(); z = component('cargas/m.evlm'); w = readmatrix('falta.csv'); v = readmatrix('../fora.csv');\n");
  assert.equal(r.folder, 'ana/p'); assert.deepEqual(Object.keys(r.files).sort(), ['cargas/l.evlm', 'cargas/m.evlm', 'dados/a.csv', 'dados/b.csv', 'f.m']); assert.deepEqual(r.fileProblems, { 'outro.csv': { code: 'fileHash', params: {} } });
  assert.ok(!asked.includes('../fora.csv')); assert.equal(new Set(asked).size, asked.length, 'each once');
  assert.deepEqual([...r.unchecked].sort(), ['cargas/l.evlm', 'cargas/m.evlm', 'dados/a.csv', 'dados/b.csv', 'f.m', 'falta.csv'], 'what no sha256 of the script checks, a missing file too');
  const { sha256Text } = await import('../assets/js/evlm/sha256.js'), hash = (p) => `% @file ${p} sha256=${sha256Text(F[p])}\n`;
  assert.deepEqual((await run(`${hash('f.m')}y = f();\n`)).unchecked, ['dados/b.csv'], 'read by a function that is checked'); assert.deepEqual((await run(`${hash('f.m')}${hash('dados/b.csv')}y = f();\n`)).unchecked, []); assert.deepEqual((await run(`${hash('cargas/m.evlm')}z = component('cargas/m.evlm');\n`)).unchecked, ['cargas/l.evlm']);
  const many = await run(Array.from({ length: 40 }, (_, i) => `% @file d${i}.csv`).join('\n') + '\n'); assert.equal(Object.keys(many.fileProblems).length, 8); assert.equal(many.fileProblems['d39.csv'].code, 'fileLinkLimit');
});
