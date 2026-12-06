// Fase 8: núcleo da depuração (breakpoints, passos, pilha, variáveis locais, Run Section/Selection).
// Roteiros: o teste define breakpoints, emite comandos a cada pausa e confere a sequência de pausas.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { translate } from '../assets/js/script/translate/translate.js';
import { validateGenerated } from '../assets/js/script/translate/validate.js';
import { Conductor } from '../assets/js/script/exec/conductor.js';
import { EMITTED_RT_FAST } from '../assets/js/script/translate/codegen-fast.js';
import { prepareRun, resolveBreakpoints, sectionRanges } from '../assets/js/script/exec/debug.js';

const rt = Object.freeze({ ...runtime, ...support });
const tick = () => new Promise((r) => setImmediate(r));

/** Valor legível de uma entrada de ws: número, texto ou lista de elementos. */
const show = (e) => {
  const v = e.value;
  if (v !== null && typeof v === 'object' && v.type === 'matrix') return Array.from(v.re);
  return v;
};
const varsOf = (vars) => Object.fromEntries(vars.map((e) => [e.name, show(e)]));

/**
 * Executa `source` no modo de depuração. `plan`: lista de ações, uma por pausa, na ordem: 'over' | 'into' | 'out' |
 * 'continue' | {select: n} (responde à seleção e fica parado) | {bp: [linhas]} (redefine os breakpoints e fica parado)
 * | {cmd: 'over', bp: [...]}. Sem ações, continua. Devolve as pausas, as mensagens e o ambiente.
 */
async function drive(source, { bps = [], plan = [], env = Object.create(null), decls = Object.create(null), name } = {}) {
  const tr = translate(source, { mode: 'debug', knownVariables: Object.keys(env) });
  if (!tr.ok) return { translateErrors: tr.errors, tr };
  const mod = await import(`data:text/javascript;base64,${Buffer.from(tr.code).toString('base64')}`);
  const msgs = [];
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls, now: () => 0, yieldFn: async () => {}, rt });
  c.setBreakpoints(bps);
  let finished = false;
  const done = c.run(mod.main(rt, env, c.io), { executableLines: tr.executableLines, name }).then(() => { finished = true; });
  const pauses = [];
  const frameReplies = [];
  let seen = 0;
  const queue = [...plan];
  while (!finished) {
    await tick();
    const ps = msgs.filter((m) => m.type === 'paused');
    if (ps.length === seen || c.state !== 'paused') continue;
    seen = ps.length;
    const p = ps[seen - 1];
    pauses.push({
      line: p.line, reason: p.reason,
      frames: p.frames.map((f) => `${f.name}:${f.line}`),
      vars: varsOf(p.vars),
    });
    // ações que não retomam (selecionar quadro, mudar breakpoints) e depois a que retoma
    for (;;) {
      const a = queue.shift() ?? 'continue';
      if (a && typeof a === 'object' && 'select' in a) {
        if (!c.selectFrame(a.select)) continue;
        const f = msgs.filter((m) => m.type === 'frame').at(-1);
        frameReplies.push({ selected: f.selected, line: f.line, vars: varsOf(f.vars) });
        continue;
      }
      if (a && typeof a === 'object' && 'bp' in a) {
        c.setBreakpoints(a.bp);
        if (!a.cmd) continue;
        c.handle(a.cmd === 'continue' ? 'continue' : 'step', { mode: a.cmd });
        break;
      }
      if (a === 'continue') c.handle('continue'); else c.handle('step', { mode: a });
      break;
    }
  }
  await done;
  const out = msgs.filter((m) => m.type === 'out' && m.kind !== 'warning').map((m) => m.text).join('');
  return { pauses, msgs, env, out, frameReplies, error: msgs.find((m) => m.type === 'error')?.error, tr };
}

const lines = (r) => r.pauses.map((p) => p.line);

// ---- breakpoints ------------------------------------------------------------------------------

const LOOP = ['s = 0;', 'for k = 1:3', '  s = s + k;', 'end', 'disp(s)'].join('\n');

test('breakpoint num laço pausa a cada iteração com as variáveis do script', async () => {
  const r = await drive(LOOP, { bps: [3] });
  assert.deepEqual(lines(r), [3, 3, 3]);
  assert.deepEqual(r.pauses.map((p) => p.reason), ['breakpoint', 'breakpoint', 'breakpoint']);
  assert.deepEqual(r.pauses.map((p) => p.vars.k), [1, 2, 3]);
  assert.deepEqual(r.pauses.map((p) => p.vars.s), [0, 1, 3]);
  assert.deepEqual(r.pauses[0].frames, ['script:3']);
  assert.equal(r.out, '6\n');
});

test('breakpoint em linha sem instrução vai para a próxima linha executável', async () => {
  // linha 4 é o `end` do laço: a próxima instrução é a 5; linha 99 está depois da última: ignorada
  const r = await drive(LOOP, { bps: [4, 99] });
  assert.deepEqual(lines(r), [5]);
  const rep = r.msgs.find((m) => m.type === 'breakpoints');
  assert.deepEqual(rep.breakpoints, [{ line: 4, resolved: 5 }, { line: 99, resolved: null }]);
  assert.deepEqual(resolveBreakpoints([1, 3, 5], [2, 3, 6, 0, 'x']), [{ line: 2, resolved: 3 }, { line: 3, resolved: 3 }, { line: 6, resolved: null }]);
  assert.deepEqual(resolveBreakpoints(null, [7]), [{ line: 7, resolved: 7 }]);
});

test('if/else: step over percorre só o ramo executado', async () => {
  const src = ['x = 5;', 'if x > 3', '  y = 1;', 'else', '  y = 2;', 'end', 'z = y + 1;'].join('\n');
  const r = await drive(src, { bps: [1], plan: ['over', 'over', 'over', 'over'] });
  assert.deepEqual(lines(r), [1, 2, 3, 7]);
  assert.deepEqual(r.pauses.map((p) => p.reason), ['breakpoint', 'step', 'step', 'step']);
  assert.deepEqual(r.pauses[3].vars, { x: 5, y: 1 });
  assert.equal(r.env.z, 2);
});

// ---- funções do usuário -----------------------------------------------------------------------

const FAT = [
  'a = fat(3);', // 1
  'disp(a)', // 2
  'function r = fat(n)', // 3
  '  if n <= 1', // 4
  '    r = 1;', // 5
  '  else', // 6
  '    r = n * fat(n - 1);', // 7
  '  end', // 8
  'end', // 9
].join('\n');

test('função recursiva: pilha e variáveis locais por quadro, seleção de quadro', async () => {
  const r = await drive(FAT, { bps: [5], plan: [{ select: 1 }, { select: 3 }, { select: 9 }, 'continue'] });
  assert.deepEqual(lines(r), [5]);
  assert.deepEqual(r.pauses[0].frames, ['fat:5', 'fat:7', 'fat:7', 'script:1']);
  assert.deepEqual(r.pauses[0].vars, { n: 1 }); // r ainda não foi atribuída
  assert.deepEqual(r.frameReplies.map((f) => [f.selected, f.line, f.vars]), [
    [1, 7, { n: 2 }],
    [3, 1, {}], // o script ainda não tem variáveis
  ]);
  assert.equal(r.frameReplies.length, 2); // índice 9 inexistente: sem resposta
  assert.equal(r.out, '6\n');
});

test('Step Out de recursão volta ao quadro chamador (no end da função)', async () => {
  const r = await drive(FAT, { bps: [5], plan: ['out', 'out', 'out', 'out'] });
  // base (n=1) -> end de fat(n=1) é só 9? não: sair do quadro n=1 para no `end` (9) do quadro n=2 depois de r = n * fat(...)
  assert.deepEqual(lines(r), [5, 9, 9, 2]);
  assert.deepEqual(r.pauses.map((p) => p.frames[0]), ['fat:5', 'fat:9', 'fat:9', 'script:2']);
  assert.deepEqual(r.pauses[1].vars, { n: 2, r: 2 });
  assert.deepEqual(r.pauses[2].vars, { n: 3, r: 6 });
  assert.equal(r.pauses[1].frames.length, 3);
  assert.equal(r.pauses[3].frames.length, 1);
});

test('Step Into entra na função; Step Over passa pela chamada', async () => {
  const into = await drive(FAT, { bps: [1], plan: ['into', 'into', 'into'] });
  assert.deepEqual(lines(into), [1, 4, 7, 4]); // chamada, if, r = n * fat(n-1), if do quadro seguinte
  assert.deepEqual(into.pauses.map((p) => p.frames.length), [1, 2, 2, 3]);
  const over = await drive(FAT, { bps: [1], plan: ['over', 'over', 'over'] });
  assert.deepEqual(lines(over), [1, 2]); // 2 é o disp; depois o script termina
  assert.equal(over.out, '6\n');
  assert.deepEqual(over.pauses[1].vars, { a: 6 });
});

test('Step Over dentro da recursão fica no mesmo quadro', async () => {
  const r = await drive(FAT, { bps: [7], plan: ['over', 'over'] });
  // bp na linha 7 do quadro n=3 (1ª pausa); over passa por fat(2) e fat(1) sem parar nelas, mas o bp 7 vale nas chamadas internas
  assert.deepEqual(r.pauses.map((p) => p.reason).slice(0, 2), ['breakpoint', 'breakpoint']);
  assert.deepEqual(r.pauses.slice(0, 2).map((p) => p.frames.length), [2, 3]);
});

test('função local chamada com saída e breakpoint no end', async () => {
  const src = ['y = dobro(4);', 'disp(y)', 'function r = dobro(x)', '  r = 2 * x;', 'end'].join('\n');
  const r = await drive(src, { bps: [5] }); // `end` da função
  assert.deepEqual(lines(r), [5]);
  assert.deepEqual(r.pauses[0].vars, { x: 4, r: 8 });
  assert.deepEqual(r.pauses[0].frames, ['dobro:5', 'script:1']);
});

test('breakpoint adicionado durante a pausa vale na mesma execução', async () => {
  const src = ['a = 1;', 'b = 2;', 'c = 3;', 'd = 4;'].join('\n');
  const r = await drive(src, { bps: [1], plan: [{ bp: [1, 4], cmd: 'continue' }, 'continue'] });
  assert.deepEqual(lines(r), [1, 4]);
  // remover durante a pausa também
  const r2 = await drive(src, { bps: [1, 3], plan: [{ bp: [], cmd: 'continue' }] });
  assert.deepEqual(lines(r2), [1]);
});

test('função anônima: o corpo é uma expressão e não tem quadro próprio', async () => {
  const src = ['f = @(x) x.^2 + 1;', 'y = f(3);', 'disp(y)'].join('\n');
  const r = await drive(src, { bps: [2], plan: ['into', 'into'] });
  assert.deepEqual(lines(r), [2, 3]); // into não entra na anônima: segue para a próxima linha
  assert.equal(r.out, '10\n');
  // função do usuário chamada de dentro de uma anônima: Step Into entra nela
  const src2 = ['g = @(x) dobro(x);', 'y = g(3);', 'function r = dobro(x)', '  r = 2 * x;', 'end'].join('\n');
  const r2 = await drive(src2, { bps: [2], plan: ['into'] });
  assert.deepEqual(r2.pauses[1].frames, ['dobro:4', 'script:2']);
});

test('funções chamadas por ode45/fzero (callSync) não pausam passo a passo', async () => {
  const src = ['x = fzero(@f, [0 3]);', 'disp(round(x))', 'function y = f(t)', '  y = t - 2;', 'end'].join('\n');
  const r = await drive(src, { bps: [4] });
  assert.deepEqual(lines(r), []);
  assert.equal(r.out, '2\n');
});

test('erro dentro de função: linha do erro e pilha de chamadas', async () => {
  const src = ['a = 1;', 'b = f(2);', 'function y = f(x)', '  z = g(x);', '  y = z;', 'end', 'function w = g(x)', '  v = [1 2 3]; w = v(x + 5);', 'end'].join('\n');
  const r = await drive(src, { name: 'meu.m' });
  assert.ok(r.error);
  assert.equal(r.error.line, 8);
  assert.equal(r.error.func, 'g');
  assert.deepEqual(r.error.stack, [
    { name: 'g', kind: 'function', line: 8 },
    { name: 'f', kind: 'function', line: 4 },
    { name: 'meu.m', kind: 'script', line: 2 },
  ]);
});

test('pause pedida em execução: pausa, mostra a pilha e continua', async () => {
  const src = ['k = 0;', 'while k < 3000', '  k = k + 1;', 'end', 'disp(k)'].join('\n');
  const tr = translate(src, { mode: 'debug' });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(tr.code).toString('base64')}`);
  const env = Object.create(null);
  const msgs = [];
  let t = 0;
  const c = new Conductor({
    post: (m) => msgs.push(m), env, decls: Object.create(null), now: () => (t += 1), sliceMs: 5, checkEvery: 4,
    yieldFn: () => new Promise((r) => setImmediate(r)), rt,
  });
  const done = c.run(mod.main(rt, env, c.io), { executableLines: tr.executableLines });
  await tick();
  c.handle('pause');
  for (let i = 0; i < 200 && c.state !== 'paused'; i++) await tick();
  assert.equal(c.state, 'paused');
  const p = msgs.find((m) => m.type === 'paused');
  assert.equal(p.reason, 'pause');
  assert.equal(p.frames.length, 1);
  assert.ok(p.vars.some((v) => v.name === 'k'));
  c.handle('continue');
  await done;
  assert.equal(msgs.filter((m) => m.type === 'out').map((m) => m.text).join(''), '3000\n');
});

// ---- Run Section e Run Selection ---------------------------------------------------------------

const SECS = ['a = 1;', '%% primeira', 'b = a + 1;', 'disp(b)', '%% segunda', 'c = naoExiste + 1;', 'd = 4;', 'function r = h(x)', '  r = x;', 'end'].join('\n');

test('seções: limites pelo marcador %% (a mesma regra do lexer)', () => {
  const rs = sectionRanges(SECS);
  assert.deepEqual(rs.map((s) => [s.startLine, s.endLine, s.title, s.marker]), [
    [1, 1, '', false], [2, 4, 'primeira', true], [5, 10, 'segunda', true],
  ]);
  assert.equal(sectionRanges('x = 1;').length, 1);
  // %% dentro de bloco não separa seções
  assert.equal(sectionRanges('for k = 1:2\n%% dentro\nx = k;\nend').length, 1);
});

test('Run Section: executa a seção no workspace atual; erro na segunda seção com a linha original', async () => {
  const env = Object.create(null);
  const first = prepareRun({ source: SECS, kind: 'section', line: 3 });
  assert.equal(first.ok, true);
  assert.equal(first.source.length, SECS.length);
  assert.equal(first.source.split('\n').length, SECS.split('\n').length);
  // `a` não foi atribuída (seção 0 não rodou): erro na linha 3 original
  const r0 = await drive(first.source, { env });
  assert.equal(r0.error.code, 'undefinedFunction');
  assert.equal(r0.error.line, 3);
  // roda a seção 0 e depois a primeira: usa o workspace da sessão
  const s0 = prepareRun({ source: SECS, kind: 'section', line: 1 });
  await drive(s0.source, { env });
  assert.equal(env.a, 1);
  const r1 = await drive(first.source, { env });
  assert.equal(r1.error, undefined);
  assert.equal(r1.out, '2\n');
  assert.equal(env.b, 2);
  const second = prepareRun({ source: SECS, kind: 'section', index: 2 });
  const r2 = await drive(second.source, { env });
  assert.equal(r2.error.line, 6); // linha no arquivo original
  assert.equal(env.d, undefined);
  // breakpoints valem no Run Section, com a linha original
  const r3 = await drive(first.source, { env, bps: [4] });
  assert.deepEqual(lines(r3), [4]);
});

test('Run Section mantém as funções locais do arquivo disponíveis', async () => {
  const src = ['%% a', 'y = h(7);', '%% b', 'z = 1;', 'function r = h(x)', '  r = x + 1;', 'end'].join('\n');
  const env = Object.create(null);
  const r = await drive(prepareRun({ source: src, kind: 'section', line: 2 }).source, { env });
  assert.equal(r.error, undefined);
  assert.equal(env.y, 8);
  assert.equal(env.z, undefined);
});

test('Run Selection: trecho de texto, linhas e colunas originais, funções fora da seleção disponíveis', async () => {
  const src = ['x = 10;', 'y = 20;', 'z = x + y + w;', 'function r = h(x)', '  r = x;', 'end'].join('\n');
  const env = Object.create(null);
  const from = src.indexOf('x = 10;');
  const p = prepareRun({ source: src, kind: 'selection', from, to: from + 'x = 10;\ny = 20;'.length });
  assert.equal(p.ok, true);
  assert.equal(p.startLine, 1);
  assert.equal(p.endLine, 2);
  await drive(p.source, { env });
  assert.deepEqual([env.x, env.y, env.z], [10, 20, undefined]);
  // seleção só da linha 3: erro (w não existe) na linha 3 original, lendo x e y do workspace
  const from3 = src.indexOf('z = x');
  const p3 = prepareRun({ source: src, kind: 'selection', from: from3, to: from3 + 'z = x + y + w;'.length });
  const r3 = await drive(p3.source, { env });
  assert.equal(r3.error.line, 3);
  // seleção no meio da linha: coluna preservada
  const mid = src.indexOf('y + w');
  const p4 = prepareRun({ source: 'a = 1; b = [1 2', kind: 'selection', from: 0, to: 6 });
  assert.equal(p4.source, 'a = 1;         '.slice(0, 15));
  void mid;
  // vazia e inválida
  assert.equal(prepareRun({ source: src, kind: 'selection', from: 3, to: 3 }).error.code, 'emptySelection');
  assert.equal(prepareRun({ source: src, kind: 'selection', from: 5, to: 2 }).error.code, 'badSelection');
  // seleção dentro de uma função: roda como script solto (a função não entra)
  const f = src.indexOf('r = x;');
  const p5 = prepareRun({ source: src, kind: 'selection', from: f, to: f + 6 });
  assert.equal(p5.startLine, 5);
  const r5 = await drive(p5.source, { env });
  assert.equal(r5.error, undefined);
  assert.equal(env.r, 10); // `x` veio do workspace da sessão
  assert.ok(!p5.source.includes('function'));
});

// ---- paridade e segurança ------------------------------------------------------------------------

test('sem breakpoints: nenhuma pausa e o mesmo resultado do modo rápido', async () => {
  const src = [FAT.split('\n').slice(0, 2).join('\n'), ...FAT.split('\n').slice(2)].join('\n');
  const dbg = await drive(src);
  assert.deepEqual(dbg.pauses, []);
  const fastTr = translate(src, { mode: 'fast' });
  assert.equal(fastTr.ok, true);
  assert.equal(fastTr.code.includes('enterFrame'), false);
  assert.deepEqual(fastTr.executableLines, []);
  assert.equal(dbg.out, '6\n');
});

test('Fast Run: pause e breakpoints são ignorados', async () => {
  const src = 'for k = 1:3\n  disp(k)\nend';
  const tr = translate(src, { mode: 'fast' });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(tr.code).toString('base64')}`);
  const env = Object.create(null);
  const msgs = [];
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls: Object.create(null), now: () => 0, yieldFn: async () => {}, rt });
  c.setBreakpoints([2]);
  c.handle('pause');
  c.runFast(() => mod.main(rt, env, c.io));
  assert.equal(msgs.filter((m) => m.type === 'paused').length, 0);
  assert.equal(msgs.filter((m) => m.type === 'out').map((m) => m.text).join(''), '1\n2\n3\n');
});

test('validador: aceita as formas de quadro e rejeita variações', () => {
  const tr = translate('y = f(1);\nfunction r = f(x)\n  r = x;\nend', { mode: 'debug' });
  assert.equal(validateGenerated(tr.code, { mode: 'debug' }).ok, true);
  const bad = (from, to) => validateGenerated(tr.code.replace(from, to), { mode: 'debug' }).ok;
  assert.equal(bad('() => [v_x, v_r]', '() => [v_x, eval]'), false);
  assert.equal(bad('() => [v_x, v_r]', '() => [v_x, rt.setLimits]'), false);
  assert.equal(bad('() => [v_x, v_r]', '() => [v_x,]'), false);
  assert.equal(bad('() => [v_x, v_r]', '() => [v_x, v_r][0]'), false);
  assert.equal(bad('rt.leaveFrame(io);', 'rt.setOutputSink(io);'), false);
  assert.equal(bad('rt.leaveFrame(io);', 'io.write("x"); rt.leaveFrame(io);'), false);
  // `finally` e a seta do leitor não existem no modo rápido
  assert.equal(validateGenerated(tr.code, { mode: 'fast' }).ok, false);
  assert.equal(validateGenerated(tr.code, { mode: 'debug', allowedRt: EMITTED_RT_FAST }).ok, false); // rt.enterFrame não é do modo rápido
  assert.equal(bad('rt.leaveFrame(io);', 'rt.leaveFrame(io); rt.leaveFrame(io);'), false);
});
