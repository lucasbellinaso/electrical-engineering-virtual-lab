// Estado de figuras do Script Studio (sem DOM): sequência de comandos -> especificação da figura; paridade Run × Fast Run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { takeOutput, takeWarnings } from '../assets/js/script/runtime/io.js';
import { FIGURE_LIMITS, decimate } from '../assets/js/script/runtime/figures.js';
import { readFile } from 'node:fs/promises';
import { Conductor } from '../assets/js/script/exec/conductor.js';

const rt = Object.freeze({ ...runtime, ...support });

/** Executa o script no modo pedido e devolve {error, specs, ops}. */
async function run(source, mode = 'debug') {
  runtime.resetFigures();
  const r = translate(source, { mode, validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
  const env = Object.create(null);
  const io = { env, decls: Object.create(null), write() {}, display() {}, publish() {}, format: 'short', lang: 'pt-BR' };
  let error = null;
  try {
    if (mode === 'debug') { const g = mod.main(rt, env, io); while (!g.next().done); } else mod.main(rt, env, io);
  } catch (e) { error = e; }
  takeOutput(); takeWarnings();
  const specs = runtime.snapshotFigures();
  return { error, specs, ops: runtime.takeFigureOps() };
}
const both = async (src) => {
  const d = await run(src, 'debug'); const f = await run(src, 'fast');
  assert.deepEqual(f.specs, d.specs, 'Run e Fast Run devem gerar a mesma figura');
  assert.equal(f.error && f.error.code, d.error && d.error.code);
  return d;
};

test('plot com LineSpec, hold, título, rótulos, grade e legenda', async () => {
  const { specs, error } = await both("x = 0:3;\nplot(x, x.^2, 'o--r');\nhold('on');\nplot(x, x, 'LineWidth', 2, 'DisplayName', 'reta');\ntitle('t'); xlabel('x'); ylabel('y'); grid('on'); legend('a', 'b');");
  assert.equal(error, null);
  assert.equal(specs.length, 1);
  const ax = specs[0].axes[0];
  assert.equal(ax.traces.length, 2);
  const [a, b] = ax.traces;
  assert.deepEqual(a.y, [0, 1, 4, 9]);
  assert.equal(a.color, '#ff0000'); assert.equal(a.colorIndex, null);
  assert.equal(a.lineStyle, '--'); assert.equal(a.marker, 'o');
  assert.equal(b.colorIndex, 0); assert.equal(b.lineWidth, 2);
  assert.deepEqual([a.name, b.name], ['a', 'b']);
  assert.deepEqual([ax.title, ax.xlabel, ax.ylabel], ['t', 'x', 'y']);
  assert.deepEqual(ax.grid, { x: true, y: true, minor: false });
  assert.equal(ax.legend.show, true); assert.equal(ax.hold, true);
});

test('ordem de cores avança só nas séries sem cor; hold off substitui o conteúdo e restaura propriedades', async () => {
  const { specs } = await both("hold('on'); plot(1:3); plot(1:3, 'k'); plot(1:3);\ntitle('x');\nhold('off'); plot(1:2);");
  const ax = specs[0].axes[0];
  assert.equal(ax.traces.length, 1);
  assert.equal(ax.traces[0].colorIndex, 0);
  assert.equal(ax.title, '');
  const two = await both("hold('on'); plot(1:3); plot(1:3, 'k'); plot(1:3);");
  assert.deepEqual(two.specs[0].axes[0].traces.map((t) => t.colorIndex), [0, null, 1]);
});

test('plot sobre eixos vazios preserva grade e rótulos definidos antes', async () => {
  const { specs } = await both("grid('on'); xlabel('t'); plot(1:3);");
  assert.equal(specs[0].axes[0].xlabel, 't');
  assert.equal(specs[0].axes[0].grid.x, true);
});

test('subplot: reativa eixos iguais, remove sobrepostos e aceita mnp e vetor de posições', async () => {
  const { specs } = await both("subplot(2, 1, 1); plot(1:3); subplot(2, 1, 2); plot(1:2); subplot(2, 1, 1); title('topo');\nfigure(2); subplot(221); plot(1); subplot(2, 2, [3 4]); plot(2); subplot(1, 2, 1); plot(3);");
  const f1 = specs[0];
  assert.equal(f1.axes.length, 2);
  assert.equal(f1.axes[0].title, 'topo');
  assert.deepEqual(f1.axes[1].cell, { m: 2, n: 1, r0: 1, c0: 0, r1: 1, c1: 0 });
  const f2 = specs[1];
  // subplot(1,2,1) ocupa a metade esquerda: remove as de baixo e a 221
  assert.equal(f2.axes.length, 1);
  assert.deepEqual(f2.axes[0].cell, { m: 1, n: 2, r0: 0, c0: 0, r1: 0, c1: 0 });
});

test('escalas, limites, axis, texto, stem, stairs, bar, scatter e area', async () => {
  const { specs } = await both("semilogx([1 10 100], [1 2 3]);\nxlim([1 1000]); ylim([0 4]);\ntext(10, 2, 'p');\nfigure; axis([0 5 -1 1]); axis('equal'); stem([1 2 3], 'filled');\nfigure; stairs([1 2 3]); hold('on'); bar([1 2 3]); scatter([1 2], [3 4], 50, 'g', 'filled'); area([1 2 3]);\nfigure; loglog([1 10], [1 100]); ylim('auto');");
  const a = specs[0].axes[0];
  assert.equal(a.xscale, 'log'); assert.deepEqual(a.xlim, [1, 1000]); assert.deepEqual(a.ylim, [0, 4]);
  assert.deepEqual(a.texts, [{ x: 10, y: 2, text: 'p' }]);
  const b = specs[1].axes[0];
  assert.deepEqual(b.xlim, [0, 5]); assert.equal(b.equal, true);
  assert.equal(b.traces[0].kind, 'stem'); assert.equal(b.traces[0].filled, true); assert.deepEqual(b.traces[0].x, [1, 2, 3]);
  const c = specs[2].axes[0];
  assert.deepEqual(c.traces.map((t) => t.kind), ['stairs', 'bar', 'scatter', 'area']);
  assert.equal(c.traces[0].shape, 'hv');
  assert.equal(c.traces[2].color, '#00ff00'); assert.equal(c.traces[2].markerSize, Math.sqrt(50));
  const d = specs[3].axes[0];
  assert.deepEqual([d.xscale, d.yscale], ['log', 'log']); assert.equal(d.ylim, null);
});

test('dados complexos, matrizes e vários pares', async () => {
  const { specs } = await both("plot(1 + 2i);\nfigure; plot([1 2 3]', [1 2; 3 4; 5 6]);\nfigure; plot(1:2, 3:4, 'r', 1:2, 5:6, 'b--');");
  assert.deepEqual([specs[0].axes[0].traces[0].x, specs[0].axes[0].traces[0].y], [[1], [2]]);
  assert.equal(specs[1].axes[0].traces.length, 2);
  assert.deepEqual(specs[1].axes[0].traces[1].y, [2, 4, 6]);
  assert.equal(specs[2].axes[0].traces[1].lineStyle, '--');
});

test('figure, gcf, clf, close e numeração', async () => {
  const { specs } = await both("figure; plot(1); figure; plot(2); figure(5); plot(3);\nn = gcf();\nclose(2); clf(); plot(9); close('all'); figure(); plot(7);");
  assert.equal(specs.length, 1);
  assert.equal(specs[0].id, 1);
  const r = await run('figure(3); plot(1); figure(1); plot(2); close(3); n = figure();');
  assert.deepEqual(r.specs.map((s) => s.id), [1, 2]); // o número livre mais baixo
});

test('erros: pares incompletos, LineSpec, tamanho, comando, handle, limites', async () => {
  for (const [src, code] of [
    ['plot(1:3, 1:2)', 'badArgument'], ["plot(1:3, 'Q')", 'badArgument'], ["plot(1:3, 'LineWidth')", 'badArgument'],
    ['h = plot(1:3)', 'noOutput'], ["legend(1)", 'badArgument'], ['subplot(2, 2, 5)', 'badArgument'], ['xlim([2 1])', 'badArgument'],
    ["hold('talvez')", 'badArgument'], ["plot(1:3, 'Marker', 'zz')", 'badArgument'], ['bar(1:6000)', 'figureLimit'],
  ]) {
    const r = await run(src);
    assert.equal(r.error && r.error.code, code, src);
  }
  assert.equal(translate('hold on', { mode: 'debug' }).ok, true, 'sintaxe de comando é aceita (docs/SCRIPT-GRAMMAR.md, regra 7)');
  const many = await run(`for k = 1:${FIGURE_LIMITS.maxFigures + 1}\n figure(k);\nend`);
  assert.equal(many.error.code, 'figureLimit');
});

test('decimação preserva o envelope e avisa; o gráfico fica com no máximo maxTracePoints pontos', async () => {
  const n = 100000;
  const x = Array.from({ length: n }, (_, i) => i);
  const y = x.map((i) => Math.sin(i / 100));
  y[54321] = 5; y[77777] = -5;
  const d = decimate(x, y);
  assert.ok(d.y.length <= FIGURE_LIMITS.maxTracePoints + 2);
  assert.ok(d.y.includes(5) && d.y.includes(-5));
  assert.equal(d.x[0], 0); assert.equal(d.x[d.x.length - 1], n - 1);
  runtime.resetFigures();
  const r = await run(`plot(1:${n}, sin((1:${n})/100));`);
  assert.equal(r.error, null);
  const tr = r.specs[0].axes[0].traces[0];
  assert.ok(tr.y.length <= FIGURE_LIMITS.maxTracePoints + 2);
  assert.equal(tr.decimated, n);
});

test('funções automáticas: bode, step, impulse, margin, nyquist, nichols, pzmap, rlocus, freqz, hist', async () => {
  const pre = 'G = tf(10, [1 2 10]); L = tf(5, [1 3 3 1]);\n';
  const bode = await both(`${pre}bode(G);`);
  const f = bode.specs[0];
  assert.equal(f.axes.length, 2);
  assert.deepEqual(f.axes.map((a) => a.xscale), ['log', 'log']);
  assert.equal(f.axes[0].ylabel, 'Magnitude (dB)'); assert.equal(f.axes[1].ylabel, 'Phase (deg)');
  assert.equal(f.axes[0].title, 'Bode Diagram');
  assert.ok(Math.abs(f.axes[0].traces[0].y[0] - 20 * Math.log10(1)) < 0.1); // |G(0)| = 1
  assert.equal(f.axes.every((a) => a.hold === false), true);
  const step = await both(`${pre}step(G);`);
  assert.equal(step.specs[0].axes[0].title, 'Step Response');
  assert.ok(Math.abs(step.specs[0].axes[0].traces[0].y.at(-1) - 1) < 0.05);
  const disc = await both(`${pre}step(c2d(G, 0.1));`);
  assert.equal(disc.specs[0].axes[0].traces[0].kind, 'stairs');
  await both(`${pre}impulse(G);`);
  const mar = await both(`${pre}margin(L);`);
  assert.match(mar.specs[0].axes[0].title, /Gm = .* dB.*Pm = /);
  const ny = await both(`${pre}nyquist(G);`);
  const nt = ny.specs[0].axes[0].traces;
  assert.equal(nt.length, 3);
  assert.deepEqual(nt[1].y, nt[0].y.map((v) => -v).reverse()); // ramo ω < 0 espelhado
  assert.equal(nt[1].colorIndex, nt[0].colorIndex);
  const pz = await both(`${pre}pzmap(G);`);
  const pt = pz.specs[0].axes[0].traces;
  assert.equal(pt[0].marker, 'x'); assert.equal(pt.length, 1);
  const pz2 = await both('pzmap(tf([1 1], [1 2 3]));');
  assert.deepEqual(pz2.specs[0].axes[0].traces.map((t) => t.marker), ['x', 'o']);
  const rl = await both(`${pre}rlocus(G);`);
  assert.ok(rl.specs[0].axes[0].traces.length >= 3);
  assert.equal(rl.specs[0].axes[0].title, 'Root Locus');
  await both(`${pre}nichols(G);`);
  const fz = await both('freqz([1 1], 1, 64);');
  assert.equal(fz.specs[0].axes.length, 2);
  assert.equal(fz.specs[0].axes[0].traces[0].x[0], 0);
  const h = await both('hist([1 2 2 3 3 3 9], 4);');
  const bt = h.specs[0].axes[0].traces[0];
  assert.equal(bt.kind, 'bar'); assert.equal(bt.y.reduce((p, q) => p + q, 0), 7);
  // com saída não desenha
  const none = await run(`${pre}[y, t] = step(G); [m, p, w] = bode(G); [c, xc] = hist([1 2 3]);`);
  assert.equal(none.specs.length, 0);
});

test('mensagens fig do condutor: ops coalescidas por lote, na ordem out, ws, fig; Run e Fast Run iguais', async () => {
  for (const mode of ['debug', 'fast']) {
    const sent = [];
    const c = new Conductor({ post: (m) => sent.push(m), env: Object.create(null), decls: Object.create(null), rt, now: () => 0 });
    const r = translate("fprintf('a\\n'); plot(1:3); plot(1:4); figure(2); plot(5); close(2);", { mode, validate: true });
    const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
    runtime.resetFigures();
    if (mode === 'debug') await c.run(mod.main(rt, c.env, c.io)); else c.runFast(() => mod.main(rt, c.env, c.io));
    const figs = sent.filter((m) => m.type === 'fig');
    assert.equal(figs.length, 1, mode);
    assert.deepEqual(figs[0].ops.map((o) => o.op), ['reset', 'set', 'close'], mode);
    assert.equal(figs[0].ops[1].id, 1);
    assert.deepEqual(figs[0].ops[1].spec.axes[0].traces[0].y, [1, 2, 3, 4].slice(0, 4).length === 4 ? [1, 2, 3, 4] : []);
    assert.ok(sent.findIndex((m) => m.type === 'out') < sent.findIndex((m) => m.type === 'fig'));
  }
});

// ---- depuração (fase 8): pausa, Run Section e Run Selection ------------------------------------------------
const tickFig = () => new Promise((r) => setImmediate(r));

async function conduct(source, { bps = [], env = Object.create(null) } = {}) {
  const tr = translate(source, { mode: 'debug', knownVariables: Object.keys(env) });
  assert.ok(tr.ok, JSON.stringify(tr.errors));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(tr.code).toString('base64')}`);
  const msgs = [];
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls: Object.create(null), now: () => 0, yieldFn: async () => {}, rt });
  c.setBreakpoints(bps);
  let finished = false;
  const done = c.run(mod.main(rt, env, c.io), { executableLines: tr.executableLines }).then(() => { finished = true; });
  let seen = 0;
  while (!finished) {
    await tickFig();
    const ps = msgs.filter((m) => m.type === 'paused');
    if (ps.length > seen && c.state === 'paused') { seen = ps.length; c.handle('continue'); }
  }
  await done;
  return msgs;
}

test('em pausa as figuras pendentes saem antes de `paused` (ordem out, ws, fig, paused)', async () => {
  runtime.resetFigures();
  const msgs = await conduct("fprintf('a\\n');\nx = 1;\nplot(1:3);\ny = 2;\n", { bps: [4] });
  const types = msgs.map((m) => m.type);
  const iFig = types.indexOf('fig'); const iPaused = types.indexOf('paused');
  assert.ok(iFig >= 0 && iPaused >= 0 && iFig < iPaused, types.join(','));
  assert.deepEqual(msgs[iFig].ops.map((o) => o.op), ['reset', 'set']);
  assert.equal(types.filter((t) => t === 'fig').length, 1); // nada novo depois da pausa
});

test('Run Section e Run Selection continuam as figuras da sessão (sem reset); só o Run do editor as recomeça', async () => {
  runtime.resetFigures();
  await conduct("plot(1:3);\n");
  runtime.takeFigureOps();
  // trecho (Run Section/Selection): o Worker não chama resetFigures; hold off substitui o conteúdo dos mesmos eixos da figura 1
  const sec = await conduct("hold('on'); plot(4:6);\n");
  const fig = sec.find((m) => m.type === 'fig');
  assert.ok(fig && !fig.ops.some((o) => o.op === 'reset'));
  const spec = fig.ops.find((o) => o.op === 'set').spec;
  assert.equal(spec.id, 1);
  assert.deepEqual(spec.axes[0].traces.map((t) => t.y), [[1, 2, 3], [4, 5, 6]]);
  const worker = await readFile(new URL('../assets/js/script/exec/runtime-worker.js', import.meta.url), 'utf8');
  assert.match(worker, /wholeScript && typeof rt\.resetFigures === 'function'/);
  assert.equal((worker.match(/rt\.resetFigures\(\)/g) || []).length, 2); // Run (depuração) e Fast Run
});

// ---- novos gráficos: histogram, errorbar, polarplot, yyaxis, fill, contour ----------------------------------

test('histogram: contagem de histcounts, normalizações, BinWidth, bordas e paridade Run × Fast Run', async () => {
  const x = '[1 2 2 3 3 3 4 4 5 5 5 5]';
  const c = (await both(`histogram(${x}, 4);`)).specs[0].axes[0].traces[0];
  assert.equal(c.kind, 'bar'); assert.deepEqual(c.y, [1, 2, 3, 6]); assert.equal(c.faceAlpha, 0.6);
  assert.deepEqual(c.x, [1.5, 2.5, 3.5, 4.5]); assert.equal(c.barWidth, 1);
  const p = (await both(`histogram(${x}, 4, 'Normalization', 'probability');`)).specs[0].axes[0].traces[0];
  assert.ok(Math.abs(p.y.reduce((a, b) => a + b) - 1) < 1e-12);
  const pdf = (await both(`histogram(${x}, 4, 'Normalization', 'pdf');`)).specs[0].axes[0].traces[0];
  assert.ok(Math.abs(pdf.y.reduce((a, b) => a + b) * 1 - 1) < 1e-12); // largura 1: área = 1
  const cdf = (await both(`histogram(${x}, 4, 'Normalization', 'cdf');`)).specs[0].axes[0].traces[0];
  assert.equal(cdf.y[3], 1);
  const bw = (await both(`histogram(${x}, 'BinWidth', 2);`)).specs[0].axes[0].traces[0];
  assert.deepEqual(bw.y, [3, 9]); assert.equal(bw.barWidth, 2);
  const ed = (await both(`histogram(${x}, [0 2 6]);`)).specs[0].axes[0].traces[0];
  assert.deepEqual(ed.y, [1, 11]); assert.deepEqual(ed.barWidth, [2, 4]); // bordas irregulares: largura por barra
  const auto = (await both(`histogram(${x});`)).specs[0].axes[0].traces[0];
  assert.ok(auto.y.length >= 1 && auto.y.reduce((a, b) => a + b) === 12);
  const bad = await run("histogram([1 2 3], 'Normalization', 'foo');");
  assert.equal(bad.error.code, 'badArgument');
  assert.equal((await run("histogram([1 2 3], 'Orientation', 'h');")).error.code, 'badArgument');
  assert.equal((await run("histogram([1 2 3], 'BinWidth', 1e-9);")).error.code, 'figureLimit');
});

test('errorbar: formas (y, err), (x, y, err), (x, y, neg, pos), LineSpec e erros', async () => {
  let t = (await both('errorbar([1 2 3], [0.1 0.2 0.3]);')).specs[0].axes[0].traces[0];
  assert.equal(t.kind, 'errorbar'); assert.deepEqual(t.x, [1, 2, 3]); assert.deepEqual(t.errPos, t.errNeg);
  t = (await both("errorbar([0 1 2], [1 2 3], 0.5, 'o');")).specs[0].axes[0].traces[0];
  assert.deepEqual(t.errNeg, [0.5, 0.5, 0.5]); assert.equal(t.marker, 'o'); assert.equal(t.lineStyle, 'none');
  t = (await both("errorbar([0 1 2], [1 2 3], [0.1 0.1 0.1], [0.3 0.3 0.3], '-r', 'LineWidth', 2);")).specs[0].axes[0].traces[0];
  assert.deepEqual(t.errPos, [0.3, 0.3, 0.3]); assert.equal(t.color, '#ff0000'); assert.equal(t.lineWidth, 2);
  assert.equal((await run('errorbar([1 2 3], [0.1 0.2]);')).error.code, 'badArgument');
  assert.equal((await run("errorbar(1:3, 'r');")).error.code, 'badArgument');
  assert.equal((await run('errorbar(1:3, 1:3, 1:3, 1:3, 1:3, 1:3);')).error.code, 'badArgument');
  assert.equal((await run(`errorbar(1:6000, 1:6000, 1);`)).error.code, 'figureLimit');
});

test('polarplot e polar: eixos polares, rho único, grade padrão, mistura recusada', async () => {
  const ax = (await both("th = 0:0.5:3; polarplot(th, 1 + th, '--r'); title('p'); legend('a');")).specs[0].axes[0];
  assert.equal(ax.polar, true); assert.equal(ax.traces[0].kind, 'polar'); assert.equal(ax.traces[0].lineStyle, '--');
  assert.equal(ax.grid.x, true); assert.equal(ax.title, 'p'); assert.equal(ax.legend.show, true);
  const one = (await both('polarplot([1 2 3]);')).specs[0].axes[0].traces[0];
  assert.ok(Math.abs(one.x[2] - 2 * Math.PI) < 1e-12);
  const leg = (await both('polar(0:1, 1:2);')).specs[0].axes[0];
  assert.equal(leg.polar, true);
  const hold = await run("polarplot(0:1, 1:2); hold('on'); plot(1:3);");
  assert.equal(hold.error.code, 'badArgument');
  const swap = await both("polarplot(0:1, 1:2); plot(1:3);"); // hold off: substitui
  assert.equal(swap.specs[0].axes[0].polar, false);
  assert.equal((await run("polarplot(0:1, 1:2); yyaxis('right');")).error.code, 'badArgument');
});

test('yyaxis: lado direito, propriedades por lado e substituição só do lado ativo', async () => {
  const ax = (await both("plot(1:3); ylabel('e'); ylim([0 5]); yyaxis('right'); plot(1:3, [10 20 30]); ylabel('d'); set1 = 1; yyaxis('left'); title('t');")).specs[0].axes[0];
  assert.deepEqual(ax.traces.map((t) => t.yside), ['left', 'right']);
  assert.deepEqual([ax.ylabel, ax.yright.ylabel], ['e', 'd']); assert.deepEqual(ax.ylim, [0, 5]); assert.equal(ax.yright.ylim, null);
  assert.equal(ax.yside, 'left');
  const rep = (await both("plot(1:3); yyaxis('right'); plot(1:3); plot(3:-1:1); yyaxis('left'); plot(2:4);")).specs[0].axes[0];
  assert.deepEqual(rep.traces.map((t) => t.yside), ['right', 'left']); // o lado direito foi substituído pelo último plot, o esquerdo pelo novo
  const sl = (await both("yyaxis('right'); semilogy(1:3, [1 10 100]);")).specs[0].axes[0];
  assert.equal(sl.yright.yscale, 'log'); assert.equal(sl.yscale, 'linear');
  assert.equal((await run("yyaxis('up');")).error.code, 'badArgument');
});

test('fill: polígonos, cor, FaceAlpha, erros', async () => {
  const t = (await both("fill([0 1 1 0], [0 0 1 1], 'r', 'FaceAlpha', 0.5, 'EdgeColor', 'none');")).specs[0].axes[0].traces[0];
  assert.equal(t.kind, 'fill'); assert.equal(t.color, '#ff0000'); assert.equal(t.faceAlpha, 0.5); assert.equal(t.edge, 'none');
  const two = (await both("fill([0 1 1 0; 2 3 3 2]', [0 0 1 1; 0 0 1 1]', [0 0.5 0]);")).specs[0].axes[0].traces;
  assert.equal(two.length, 2); assert.equal(two[0].color, '#008000');
  assert.equal((await run("fill([0 1], [0 1], 'r');")).error.code, 'badArgument');
  assert.equal((await run('fill([0 1 1], [0 0 1], 3);')).error.code, 'badArgument');
});

test('contour e contourf: grade, níveis (automáticos, n, vetor), erros e limite de células', async () => {
  const src = '[X, Y] = meshgrid(-2:1:2); Z = X.^2 + Y.^2;';
  let t = (await both(`${src} contour(X, Y, Z);`)).specs[0].axes[0].traces[0];
  assert.equal(t.kind, 'contour'); assert.equal(t.filled, false); assert.deepEqual(t.x, [-2, -1, 0, 1, 2]); assert.equal(t.z.length, 5); assert.equal(t.z[0][0], 8);
  assert.ok(t.levels.length >= 3 && t.levels.every((v) => v > 0 && v < 8));
  t = (await both(`${src} contour(Z, 3);`)).specs[0].axes[0].traces[0];
  assert.deepEqual(t.x, [1, 2, 3, 4, 5]); assert.deepEqual(t.levels, [2, 4, 6]);
  t = (await both(`${src} contour(X, Y, Z, [1 5 7]);`)).specs[0].axes[0].traces[0];
  assert.deepEqual(t.levels, [1, 5, 7]);
  t = (await both(`${src} contour(X, Y, Z, [3 3]);`)).specs[0].axes[0].traces[0];
  assert.deepEqual(t.levels, [3]);
  t = (await both(`${src} contourf(X, Y, Z, 4);`)).specs[0].axes[0].traces[0];
  assert.equal(t.filled, true); assert.deepEqual(t.levels, [0, 2, 4, 6, 8]);
  assert.equal((await run(`${src} contourf(X, Y, Z, [1 2 5]);`)).error.code, 'badArgument');
  assert.equal((await run('contour([1 2 3]);')).error.code, 'badArgument');
  assert.equal((await run(`${src} contour(X, Y, Z(1:3, :));`)).error.code, 'badArgument');
  assert.equal((await run('contour(zeros(400, 400));')).error.code, 'figureLimit');
  const hold = (await both(`${src} contour(X, Y, Z); hold('on'); plot(0, 0, 'ro');`)).specs[0].axes[0];
  assert.deepEqual(hold.traces.map((q) => q.kind), ['contour', 'line']);
});

test('3-D: contour3 e surfc continuam indefinidas (fora do escopo; ver tests/script-figures3d.test.mjs)', async () => {
  for (const f of ['contour3(1:3)', 'surfc(1:3)', 'meshc(1:3)']) assert.equal((await run(`${f};`)).error.code, 'undefinedFunction', f);
});

test('scientific PlotStyle root and per figure, in both modes',async()=>{
 const {specs,error}=await both("set(groot, 'DefaultFigurePlotStyle', 'ieee-single'); figure(1); plot(1:3); figure(2, 'PlotStyle', 'ieee-double'); plot(1:3); set(groot, 'DefaultFigurePlotStyle', 'nature'); figure(3); plot(1:3); assert(strcmp(get(1, 'PlotStyle'), 'ieee-single')); set(1, 'PlotStyle', 'science'); assert(strcmp(get(1, 'PlotStyle'), 'science')); assert(strcmp(get(groot, 'DefaultFigurePlotStyle'), 'nature'));");
 assert.equal(error,null);assert.deepEqual(specs.map(s=>s.plotStyle),['science','ieee-double','nature']);
});
test('explicit interpreters survive spec and both modes',async()=>{
 const {specs,error}=await both("plot(1:3, 'DisplayName', 'i_L', 'Interpreter', 'latex'); title('Response $x^2$'); xlabel('t', 'Interpreter', 'latex'); ylabel('$literal$', 'Interpreter', 'none'); text(1,2,'x_1','Interpreter','latex'); legend('show');");
 assert.equal(error,null);const a=specs[0].axes[0];assert.equal(a.xlabelMode,'latex');assert.equal(a.ylabelMode,'none');assert.equal(a.texts[0].mode,'latex');assert.equal(a.traces[0].nameMode,'latex');
});
