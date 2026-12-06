// Gráficos 3-D no runtime (sem DOM): plot3, scatter3, surf, mesh, shading, zlabel, zlim, view, colorbar, colormap, axis de 6 limites;
// especificações geradas, paridade Run × Fast Run, rótulos automáticos, tamanhos incompatíveis, limites e subamostragem.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { takeOutput, takeWarnings } from '../assets/js/script/runtime/io.js';
import { FIGURE_LIMITS, adoptFigure, snapshotFigures, resetFigures } from '../assets/js/script/runtime/figures.js';
import { gridIndices } from '../assets/js/script/runtime/fn-graphics3d.js';

const rt = Object.freeze({ ...runtime, ...support });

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
  takeOutput();
  const warnings = takeWarnings();
  return { error, specs: runtime.snapshotFigures(), warnings };
}
const both = async (src) => {
  const d = await run(src, 'debug'); const f = await run(src, 'fast');
  assert.deepEqual(f.specs, d.specs, 'Run e Fast Run devem gerar a mesma figura');
  assert.equal(f.error && f.error.code, d.error && d.error.code);
  assert.deepEqual(f.warnings.map((w) => w.identifier), d.warnings.map((w) => w.identifier));
  return d;
};
const ax0 = (r) => r.specs[0].axes[0];
const GRID = "[X, Y] = meshgrid(-2:1:2); Z = X.^2 - Y.^2;\n";

test('plot3: hélice, LineSpec, pares e eixos 3-D com grade ligada e vista padrão', async () => {
  const r = await both("t = 0:0.5:3; plot3(cos(t), sin(t), t, '-r', 'LineWidth', 2, 'DisplayName', 'hélice');");
  assert.equal(r.error, null);
  const ax = ax0(r);
  assert.equal(ax.dim3, true);
  assert.equal(ax.traces.length, 1);
  const tr = ax.traces[0];
  assert.equal(tr.kind, 'line3');
  assert.equal(tr.x.length, 7); assert.equal(tr.z[6], 3);
  assert.equal(tr.color, '#ff0000'); assert.equal(tr.lineWidth, 2); assert.equal(tr.name, 'hélice');
  assert.deepEqual(ax.grid, { x: true, y: true, minor: false });
  assert.equal(ax.view, null); assert.equal(ax.zlim, null); assert.equal(ax.colormap, 'parula'); assert.equal(ax.colorbar, false);
});

test('plot3: vários trios, matrizes (uma curva por coluna), ordem de cores e só marcadores', async () => {
  const r = await both("plot3(1:3, 1:3, 1:3, 'o', 1:3, 3:-1:1, 1:3, 'k--'); hold('on'); plot3([1 2; 3 4], [1 2; 3 4], [5 6; 7 8]);");
  const t = ax0(r).traces;
  assert.equal(t.length, 4);
  assert.deepEqual([t[0].marker, t[0].lineStyle], ['o', 'none']);
  assert.deepEqual([t[1].color, t[1].lineStyle], ['#000000', '--']);
  assert.deepEqual(t[2].z, [5, 7]); assert.deepEqual(t[3].z, [6, 8]);
  assert.deepEqual(t.map((q) => q.colorIndex), [0, null, 1, 2]);
});

test('scatter3: tamanho, cor única, cor por valor, RGB por ponto e filled', async () => {
  let t = ax0(await both("scatter3(1:3, 1:3, 1:3, 50, 'r', 'filled');")).traces[0];
  assert.equal(t.kind, 'scatter3'); assert.equal(t.color, '#ff0000'); assert.equal(t.filled, true); assert.equal(t.markerSize, Math.sqrt(50)); assert.equal(t.cvals, null);
  t = ax0(await both('scatter3(1:4, 1:4, 1:4, [10 20 30 40], [4 3 2 1]);')).traces[0];
  assert.deepEqual(t.cvals, [4, 3, 2, 1]); assert.equal(t.colorIndex, null); assert.equal(t.sizes.length, 4);
  t = ax0(await both('scatter3(1:3, 1:3, 1:3, 36, [1 0 0; 0 1 0; 0 0 1]);')).traces[0];
  assert.deepEqual(t.crgb, ['#ff0000', '#00ff00', '#0000ff']);
  t = ax0(await both('scatter3(1:3, 1:3, 1:3);')).traces[0];
  assert.equal(t.markerSize, 6); assert.equal(t.colorIndex, 0);
});

test('surf: X, Y, Z de meshgrid, vetores x e y com Z matriz, só Z e C; mesh tem faces de fundo e arestas por Z', async () => {
  let t = ax0(await both(`${GRID}surf(X, Y, Z);`)).traces[0];
  assert.equal(t.kind, 'surf'); assert.equal(t.rows, 5); assert.equal(t.cols, 5);
  assert.equal(t.x.length, 25); assert.deepEqual(t.x.slice(0, 5), [-2, -1, 0, 1, 2]); assert.deepEqual(t.y.slice(0, 6), [-2, -2, -2, -2, -2, -1]);
  assert.equal(t.z[0], 0); assert.equal(t.z[2], -4);
  assert.deepEqual([t.faceColor, t.edgeColor, t.faceAlpha], ['flat', '#000000', 1]);
  t = ax0(await both('surf(-1:1, 10:11, [1 2 3; 4 5 6]);')).traces[0];
  assert.deepEqual([t.rows, t.cols], [2, 3]); assert.deepEqual(t.x, [-1, 0, 1, -1, 0, 1]); assert.deepEqual(t.y, [10, 10, 10, 11, 11, 11]);
  t = ax0(await both('surf([1 2; 3 4]);')).traces[0];
  assert.deepEqual(t.x, [1, 2, 1, 2]); assert.deepEqual(t.y, [1, 1, 2, 2]); assert.deepEqual(t.z, [1, 2, 3, 4]);
  t = ax0(await both('surf([1 2; 3 4], [9 8; 7 6]);')).traces[0];
  assert.deepEqual(t.cvals, [9, 8, 7, 6]);
  t = ax0(await both(`${GRID}surf(X, Y, Z, X);`)).traces[0];
  assert.equal(t.cvals.length, 25);
  t = ax0(await both(`${GRID}mesh(X, Y, Z);`)).traces[0];
  assert.deepEqual([t.kind, t.faceColor, t.edgeColor], ['mesh', 'background', 'flat']);
});

test('surf: pares FaceAlpha, EdgeColor, FaceColor, DisplayName, LineWidth e shading', async () => {
  let t = ax0(await both(`${GRID}surf(X, Y, Z, 'FaceAlpha', 0.5, 'EdgeColor', 'none', 'FaceColor', 'b', 'DisplayName', 'sela', 'LineWidth', 2);`)).traces[0];
  assert.deepEqual([t.faceAlpha, t.edgeColor, t.faceColor, t.name, t.lineWidth], [0.5, 'none', '#0000ff', 'sela', 2]);
  t = ax0(await both(`${GRID}surf(X, Y, Z, 'FaceColor', 'interp', 'EdgeColor', 'flat');`)).traces[0];
  assert.deepEqual([t.faceColor, t.edgeColor], ['flat', 'flat']);
  t = ax0(await both(`${GRID}surf(X, Y, Z); shading('flat');`)).traces[0];
  assert.equal(t.edgeColor, 'none');
  t = ax0(await both(`${GRID}surf(X, Y, Z); shading('interp'); shading('faceted');`)).traces[0];
  assert.equal(t.edgeColor, '#000000');
});

test('zlabel, zlim, view, colorbar, colormap, axis de 6 limites e axis equal/tight', async () => {
  let ax = ax0(await both(`${GRID}surf(X, Y, Z); zlabel('z (m)'); zlim([-5 5]); view(45, 20); colorbar(); colormap('jet'); title('t');`));
  assert.deepEqual([ax.zlabel, ax.zlim, ax.view, ax.colorbar, ax.colormap, ax.title], ['z (m)', [-5, 5], { az: 45, el: 20 }, true, 'jet', 't']);
  assert.equal(ax.explicit.z, true);
  ax = ax0(await both(`${GRID}surf(X, Y, Z); zlim([-5 5]); zlim('auto'); view(2); colorbar(); colorbar('off');`));
  assert.deepEqual([ax.zlim, ax.view, ax.colorbar], [null, { az: 0, el: 90 }, false]);
  assert.deepEqual(ax0(await both('plot3(1:3, 1:3, 1:3); view(3);')).view, { az: -37.5, el: 30 });
  assert.deepEqual(ax0(await both('plot3(1:3, 1:3, 1:3); view([100 -20]);')).view, { az: 100, el: -20 });
  assert.deepEqual(ax0(await both('plot3(1:3, 1:3, 1:3); view(190, 0);')).view, { az: -170, el: 0 });
  ax = ax0(await both('plot3(1:3, 1:3, 1:3); axis([0 4 0 5 0 6]);'));
  assert.deepEqual([ax.xlim, ax.ylim, ax.zlim], [[0, 4], [0, 5], [0, 6]]);
  ax = ax0(await both('plot3(1:3, 1:3, 1:3); axis([0 4 0 5 0 6]); axis(\'auto\'); axis(\'equal\');'));
  assert.deepEqual([ax.xlim, ax.zlim, ax.equal], [null, null, true]);
  ax = ax0(await both("plot3(1:3, 1:3, 1:3); zlim([0 9]); axis('tight');"));
  assert.deepEqual([ax.zlim, ax.tight], [null, true]);
});

test('view antes do gráfico vale; um novo gráfico com hold off restaura o padrão', async () => {
  assert.deepEqual(ax0(await both('view(2); plot3(1:3, 1:3, 1:3);')).view, { az: 0, el: 90 });
  const r = await both("plot3(1:3, 1:3, 1:3); view(2); zlabel('a'); hold('off'); plot3(1:3, 1:3, 1:3);");
  assert.deepEqual([ax0(r).view, ax0(r).zlabel], [null, '']);
});

test('rótulos automáticos em 3-D: x, y e z comuns às séries; legenda por zName; explícitos prevalecem', async () => {
  const r = await both("x = 1:3; y = 1:3; z = 1:3; plot3(x, y, z);");
  const a = ax0(r);
  assert.deepEqual([a.xlabel, a.ylabel, a.zlabel, a.xlabelAuto, a.ylabelAuto, a.zlabelAuto], ['x', 'y', 'z', true, true, true]);
  const s = ax0(await both(`${GRID}surf(X, Y, Z);`));
  assert.deepEqual([s.xlabel, s.ylabel, s.zlabel], ['X', 'Y', 'Z']);
  const sz = ax0(await both('Z = [1 2; 3 4]; surf(Z);'));
  assert.deepEqual([sz.xlabel, sz.ylabel, sz.zlabel], ['', '', 'Z']);
  const lg = ax0(await both("x = 1:3; z = 1:3; w = 3:-1:1; plot3(x, x, z); hold('on'); plot3(x, x, w);"));
  assert.equal(lg.legend.show, true); assert.equal(lg.legend.auto, true); assert.deepEqual(lg.traces.map((t) => t.name), ['z', 'w']);
  const ex = ax0(await both("x = 1:3; y = 1:3; z = 1:3; plot3(x, y, z); xlabel('t'); zlabel('altura');"));
  assert.deepEqual([ex.xlabel, ex.ylabel, ex.zlabel], ['t', 'y', 'altura']);
  const lit = ax0(await both('plot3(1:3, 1:3, 1:3);'));
  assert.deepEqual([lit.xlabel, lit.zlabel], ['', '']);
});

test('subplot com eixos 3-D e 2-D separados; hold on com 2-D em eixos 3-D é erro', async () => {
  const r = await both("subplot(1, 2, 1); plot(1:3); subplot(1, 2, 2); plot3(1:3, 1:3, 1:3);");
  assert.deepEqual(r.specs[0].axes.map((a) => a.dim3), [false, true]);
  assert.equal((await run("plot3(1:3, 1:3, 1:3); hold('on'); plot(1:3);")).error.code, 'badArgument');
  assert.equal((await run("plot(1:3); hold('on'); plot3(1:3, 1:3, 1:3);")).error.code, 'badArgument');
  assert.equal((await run("plot3(1:3, 1:3, 1:3); hold('on'); contour([1 2; 3 4]);")).error.code, 'badArgument');
  const ok = await both("plot(1:3); hold('off'); plot3(1:3, 1:3, 1:3); hold('off'); plot(1:3);");
  assert.equal(ax0(ok).dim3, false);
});

test('erros de tamanho incompatível e argumentos inválidos', async () => {
  for (const src of [
    'plot3(1:3, 1:3, 1:4);', 'plot3(1:3, 1:3);', 'plot3([1 2; 3 4], [1 2; 3 4], 1:4);', 'plot3(1:3, 1:3, 1:3, 5);', "plot3(1:3, 1:3, 1:3, 'LineWidth');", 'plot3(1:3, 1:3, [1 2 3] + 1i);',
    'scatter3(1:3, 1:3, 1:4);', 'scatter3(1:3, 1:3, 1:3, [1 2]);', 'scatter3(1:3, 1:3, 1:3, 5, [1 2]);', 'scatter3(1:3, 1:3);',
    'surf(1:3);', 'surf([1 2 3]);', 'surf(1:2, 1:2, [1 2 3; 4 5 6]);', 'surf(1:3, 1:3, [1 2 3; 4 5 6]);', 'surf([1 2; 3 4], [1 2 3]);', "surf([1 2; 3 4], 'FaceAlpha', 2);",
    "surf([1 2; 3 4], 'Foo', 1);", "surf([1 2; 3 4], 'FaceAlpha');", 'surf([1 2; 3 4] + 1i);', 'surf(1, 2, 3, 4, 5);',
    "zlim([2 1]);", 'zlim(1);', 'view(5);', 'view(1, 2, 3);', 'view(0, 95);', "colormap('foo');", "colorbar('maybe');", "shading('x');", 'axis([1 2 3 4 5 6 7]);',
  ]) {
    const r = await run(src);
    assert.ok(r.error, `${src} deveria falhar`);
    assert.ok(['badArgument', 'tooFewInputs', 'tooManyInputs'].includes(r.error.code), `${src}: ${r.error.code}`);
  }
});

test('NaN e Inf em Z permanecem na especificação (o renderizador pula as faces)', async () => {
  const t = ax0(await both('Z = [1 2 3; 4 NaN 6; 7 8 Inf]; surf(Z);')).traces[0];
  assert.ok(Number.isNaN(t.z[4])); assert.equal(t.z[8], Infinity);
});

test('gridIndices: passo inteiro, sempre com a última linha/coluna, no máximo 200 faces', () => {
  assert.deepEqual(gridIndices(5), [0, 1, 2, 3, 4]);
  assert.equal(gridIndices(201).length, 201);
  const g = gridIndices(1000);
  assert.ok(g.length - 1 <= FIGURE_LIMITS.maxSurfFaces);
  assert.equal(g[0], 0); assert.equal(g[g.length - 1], 999);
  assert.deepEqual(gridIndices(401).slice(0, 3), [0, 2, 4]);
});

test('surf 200×200 faces cabe; 500×300 é subamostrada com aviso e os dados do workspace não mudam', async () => {
  let r = await both('Z = cumsum(ones(201, 201)); surf(Z);');
  assert.equal(r.error, null);
  let t = ax0(r).traces[0];
  assert.deepEqual([t.rows, t.cols, t.decimated], [201, 201, 0]);
  assert.equal(r.warnings.length, 0);
  r = await both('Z = zeros(500, 300); Z(1, 1) = 7; surf(Z); n = size(Z);');
  t = ax0(r).traces[0];
  assert.ok(t.rows - 1 <= 200 && t.cols - 1 <= 200, `${t.rows}x${t.cols}`);
  assert.equal(t.decimated, 150000);
  assert.equal(t.z.length, t.rows * t.cols);
  assert.equal(t.z[0], 7);
  assert.deepEqual(r.warnings.map((w) => w.identifier), ['Graphics:decimated3']);
  assert.deepEqual([r.warnings[0].params.rows, r.warnings[0].params.cols], [500, 300]);
});

test('plot3 e scatter3 acima de 20 000 pontos são subamostrados com aviso; limite por figura', async () => {
  let r = await both('t = linspace(0, 10, 50000); plot3(t, t, t);');
  let t = ax0(r).traces[0];
  assert.ok(t.x.length <= FIGURE_LIMITS.maxTracePoints + 1 && t.x.length > 10000);
  assert.equal(t.decimated, 50000); assert.equal(t.x[t.x.length - 1], 10);
  assert.deepEqual(r.warnings.map((w) => w.identifier), ['Graphics:decimated']);
  r = await both('t = linspace(0, 10, 30000); scatter3(t, t, t, 10, t);');
  t = ax0(r).traces[0];
  assert.equal(t.cvals.length, t.x.length);
  const big = await run("hold('on'); for k = 1:3, surf(cumsum(ones(201, 201))); end; hold('off'); n = 1;");
  assert.equal(big.error, null); // 3 × 40401 vértices < 500 000
  const over = await run("hold('on'); for k = 1:13, surf(cumsum(ones(201, 201))); end;");
  assert.equal(over.error.code, 'figureLimit');
});

test('Run = Fast Run no conjunto, e a especificação sobrevive a restore/adopt (Stop e Desfazer)', async () => {
  const r = await both(`${GRID}surf(X, Y, Z); zlabel('z'); view(30, 40); colorbar(); hold('on'); plot3(-2:2, -2:2, [0 0 0 0 0]);`);
  const spec = r.specs[0];
  runtime.restoreFigures([spec], 1);
  assert.deepEqual(snapshotFigures()[0], spec);
  resetFigures();
  assert.equal(adoptFigure(spec), true);
  assert.deepEqual(snapshotFigures()[0], spec);
  // hold('on') depois do restore acrescenta (continua 3-D)
  assert.equal(ax0({ specs: snapshotFigures() }).traces.length, 2);
});

test('as especificações 3-D são clonáveis (postMessage) e serializáveis em JSON', async () => {
  const r = await run(`${GRID}surf(X, Y, Z); hold('on'); scatter3(1:3, 1:3, 1:3, 9, [1 2 3]);`);
  const copy = structuredClone(r.specs);
  assert.deepEqual(copy, r.specs);
  assert.doesNotThrow(() => JSON.stringify(r.specs));
});
