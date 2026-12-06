// Renderizador 3-D em SVG, parte pura (figure-3d-core.js): projeção ortográfica (convenção view(az, el) do MATLAB), marcas, mapas de cores,
// cena (faces, ordem do pintor, mesclagem), segurança do markup e datatip.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VIEW, cameraBasis, makeProjector, boxDims, niceStep, niceTicks, axisLimits, colorRange, viewOf, colormapColor, colormapTable, COLORMAP_NAMES,
  buildScene, nearestVertex, rotateCamera, markerPath, esc, safeColor, standaloneSvg, composeFigureSvg, cellFractions, hasAxes3d, allAxes3d, ZOOM_RANGE, tipText,
} from '../experiments/script-studio/figure-3d-core.js';
import { buildPlot } from '../experiments/script-studio/figures-plot.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function axes3(traces, extra = {}) {
  return { cell: { m: 1, n: 1, r0: 0, c0: 0, r1: 0, c1: 0 }, title: '', xlabel: 'x', ylabel: 'y', zlabel: 'z', xlim: null, ylim: null, zlim: null, tight: false, equal: false,
    grid: { x: true, y: true, minor: false }, legend: { show: false, labels: null, location: 'best' }, traces, dim3: true, view: null, colormap: 'parula', colorbar: false, ...extra };
}
function surf(nr, nc, f, extra = {}) {
  const x = []; const y = []; const z = [];
  for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { x.push(j); y.push(i); z.push(f(j, i)); }
  return { kind: 'surf', x, y, z, rows: nr, cols: nc, cvals: null, name: '', color: null, colorIndex: null, lineStyle: '-', lineWidth: 0.5, marker: 'none', markerSize: 6, markerFace: null, markerEdge: null,
    filled: false, sizes: null, crgb: null, faceColor: 'flat', edgeColor: '#000000', faceAlpha: 1, ...extra };
}
const line3 = (x, y, z, extra = {}) => ({ kind: 'line3', x, y, z, name: '', color: null, colorIndex: 0, lineStyle: '-', lineWidth: 1, marker: 'none', markerSize: 6, markerFace: null, markerEdge: null,
  filled: false, sizes: null, cvals: null, crgb: null, faceColor: null, edgeColor: null, faceAlpha: 1, ...extra });
const scat3 = (x, y, z, extra = {}) => line3(x, y, z, { kind: 'scatter3', lineStyle: 'none', marker: 'o', ...extra });
const SCENE = { width: 640, height: 480 };

test('câmera: base ortonormal, destra, e convenção do MATLAB (az = 0 olha de -y; az positivo gira a câmera para +x)', () => {
  for (const az of [-180, -37.5, 0, 12, 90, 135, 270]) for (const el of [-90, -30, 0, 30, 90]) {
    const { r, u, d } = cameraBasis(az, el);
    close(dot(r, r), 1); close(dot(u, u), 1); close(dot(d, d), 1); close(dot(r, u), 0); close(dot(r, d), 0); close(dot(u, d), 0);
    const c = cross(r, u); for (let k = 0; k < 3; k++) close(c[k], d[k]);
  }
  let b = cameraBasis(0, 0);
  const R = (v) => v.map((q) => Math.round(q) + 0);
  assert.deepEqual(R(b.d), [0, -1, 0]); assert.deepEqual(R(b.r), [1, 0, 0]); assert.deepEqual(R(b.u), [0, 0, 1]);
  b = cameraBasis(90, 0); // câmera em +x: y para a direita
  assert.deepEqual(R(b.d), [1, 0, 0]); assert.deepEqual(R(b.r), [0, 1, 0]);
  b = cameraBasis(0, 90); // vista de cima (view(2)): x para a direita, y para cima
  assert.deepEqual(R(b.d), [0, 0, 1]); assert.deepEqual(R(b.r), [1, 0, 0]); assert.deepEqual(R(b.u), [0, 1, 0]);
  // padrão: o vértice mais perto da câmera é (xmin, ymin, zmax)
  b = cameraBasis(DEFAULT_VIEW.az, DEFAULT_VIEW.el);
  assert.ok(b.d[0] < 0 && b.d[1] < 0 && b.d[2] > 0);
});

test('projeção: eixos alinhados, ajuste à área, centralização e zoom', () => {
  const area = { x: 100, y: 50, w: 400, h: 300 };
  let P = makeProjector({ az: 0, el: 0, box: [1, 1, 1], area });
  let a = P.project(-0.5, 0, -0.5); let b = P.project(0.5, 0, 0.5);
  assert.ok(b[0] > a[0] && b[1] < a[1], 'x cresce para a direita e z para cima (Y de pixel diminui)');
  close(b[0] - a[0], b[1] - a[1] < 0 ? a[1] - b[1] : 0, 1e-6); // escala uniforme
  assert.ok(P.project(0, 0.5, 0)[2] < P.project(0, -0.5, 0)[2], 'y maior fica mais longe (profundidade menor)');
  P = makeProjector({ az: 0, el: 90, box: [1, 1, 1], area });
  a = P.project(-0.5, -0.5, 0); b = P.project(0.5, 0.5, 0);
  assert.ok(b[0] > a[0] && b[1] < a[1]);
  P = makeProjector({ az: -37.5, el: 30, box: [1, 1, 1], area });
  const xs = []; const ys = [];
  for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) { const q = P.project(sx, sy, sz); xs.push(q[0]); ys.push(q[1]); }
  assert.ok(Math.min(...xs) >= area.x - 1e-6 && Math.max(...xs) <= area.x + area.w + 1e-6 && Math.min(...ys) >= area.y - 1e-6 && Math.max(...ys) <= area.y + area.h + 1e-6, 'a caixa cabe na área');
  close((Math.min(...xs) + Math.max(...xs)) / 2, area.x + area.w / 2, 1e-6); close((Math.min(...ys) + Math.max(...ys)) / 2, area.y + area.h / 2, 1e-6);
  const P2 = makeProjector({ az: -37.5, el: 30, box: [1, 1, 1], area, zoom: 2 });
  close(P2.scale, 2 * P.scale, 1e-9);
  const c0 = P.project(0, 0, 0); const c2 = P2.project(0, 0, 0); close(c0[0], c2[0], 1e-9); close(c0[1], c2[1], 1e-9);
  // ortográfica: pontos alinhados com a direção da câmera caem no mesmo pixel
  const { d } = P.basis; const q1 = P.project(0, 0, 0); const q2 = P.project(0.2 * d[0], 0.2 * d[1], 0.2 * d[2]);
  close(q1[0], q2[0], 1e-9); close(q1[1], q2[1], 1e-9);
});

test('marcas redondas e limites: automático arredonda, manual e tight ficam exatos', () => {
  assert.equal(niceStep(10, 5), 2); assert.equal(niceStep(1, 5), 0.2); assert.equal(niceStep(0.07, 5), 0.01); assert.equal(niceStep(1000, 5), 200);
  let t = niceTicks(0, 9.3);
  assert.deepEqual([t.lo, t.hi, t.step], [0, 10, 2]); assert.deepEqual(t.ticks, [0, 2, 4, 6, 8, 10]);
  t = niceTicks(-6.5, 8.1);
  assert.ok(t.lo <= -6.5 && t.hi >= 8.1); assert.deepEqual(t.ticks, [-10, -5, 0, 5, 10]);
  t = niceTicks(0, 1);
  assert.deepEqual(t.ticks, [0, 0.2, 0.4, 0.6, 0.8, 1]); // sem erro de ponto flutuante (0.6000000001)
  t = niceTicks(1, 1);
  assert.ok(t.hi > t.lo && t.ticks.length >= 2);
  t = niceTicks(0.3, 4.7, { round: false });
  assert.deepEqual([t.lo, t.hi], [0.3, 4.7]); assert.ok(t.ticks.every((v) => v >= 0.3 && v <= 4.7));
  t = niceTicks(NaN, Infinity); assert.ok(t.hi > t.lo);
  const ax = axes3([line3([0, 1, 2, 9.3], [0, 1, 2, 3], [-1, 0, 1, 2])]);
  let L = axisLimits(ax);
  assert.deepEqual([L.x.lo, L.x.hi], [0, 10]);
  L = axisLimits({ ...ax, xlim: [1, 3], zlim: [0, 5] });
  assert.deepEqual([L.x.lo, L.x.hi, L.z.lo, L.z.hi], [1, 3, 0, 5]);
  L = axisLimits({ ...ax, tight: true });
  assert.deepEqual([L.x.lo, L.x.hi, L.z.lo, L.z.hi], [0, 9.3, -1, 2]);
  assert.deepEqual(axisLimits(axes3([])).x.ticks.length > 1, true);
  const bd = boxDims({ x: { lo: 0, hi: 10 }, y: { lo: 0, hi: 5 }, z: { lo: 0, hi: 1 } }, true);
  assert.deepEqual([bd[0], bd[1]], [1, 0.5]); assert.ok(bd[2] >= 0.05);
  assert.deepEqual(boxDims({ x: { lo: 0, hi: 10 }, y: { lo: 0, hi: 5 }, z: { lo: 0, hi: 1 } }, false), [1, 1, 1]);
});

test('mapas de cores: extremos, monotonicidade do cinza, formato e tabela de 256', () => {
  assert.equal(colormapColor('parula', 0), '#3e26a8'); assert.equal(colormapColor('parula', 1), '#f9fb15');
  assert.equal(colormapColor('jet', 0), '#000080'); assert.equal(colormapColor('jet', 1), '#800000');
  assert.equal(colormapColor('gray', 0.5), '#808080'); assert.equal(colormapColor('viridis', 0), '#440154'); assert.equal(colormapColor('viridis', 1), '#fde725');
  assert.equal(colormapColor('parula', -5), '#3e26a8'); assert.equal(colormapColor('parula', 7), '#f9fb15'); assert.equal(colormapColor('parula', NaN), '#3e26a8');
  for (const n of COLORMAP_NAMES) { const tb = colormapTable(n); assert.equal(tb.length, 256); assert.ok(tb.every((c) => /^#[0-9a-f]{6}$/.test(c))); assert.equal(colormapTable(n), tb); }
  const g = colormapTable('gray').map((c) => parseInt(c.slice(1, 3), 16)); assert.ok(g.every((v, i) => i === 0 || v >= g[i - 1]));
  assert.equal(colormapTable('nao-existe')[0], colormapTable('parula')[0]);
});

test('vista efetiva: câmera do usuário > view() > padrão; zoom limitado', () => {
  assert.deepEqual(viewOf({}, null), { ...DEFAULT_VIEW, zoom: 1 });
  assert.deepEqual(viewOf({ view: { az: 10, el: 20 } }, null), { az: 10, el: 20, zoom: 1 });
  assert.deepEqual(viewOf({ view: { az: 10, el: 20 } }, { az: 50, el: 60, zoom: 2 }), { az: 50, el: 60, zoom: 2 });
  assert.equal(viewOf({}, { az: 0, el: 0, zoom: 100 }).zoom, ZOOM_RANGE[1]);
  assert.equal(viewOf({}, { az: 0, el: 200, zoom: 1 }).el, 90);
  const c = rotateCamera({ az: 170, el: 80, zoom: 1 }, 20, 30, 2);
  assert.deepEqual([c.az, c.el, c.zoom], [-170, 90, 2]);
});

test('cena de surf: uma face por quadrilátero, cor por Z do mapa, bordas pretas, NaN pula a face', () => {
  const ax = axes3([surf(5, 5, (j, i) => j * j - i * i)]);
  const sc = buildScene(ax, SCENE);
  assert.equal(sc.info.faces, 16);
  assert.match(sc.markup, /<path d="M[^"]+Z" fill="#[0-9a-f]{6}" stroke="#000000" stroke-width="0\.5"/);
  const nanAx = axes3([surf(3, 3, (j, i) => (j === 1 && i === 1 ? NaN : 1))]);
  assert.equal(buildScene(nanAx, SCENE).info.faces, 0, 'o vértice central pertence às 4 faces');
  const half = axes3([surf(3, 3, (j, i) => (j === 2 && i === 2 ? NaN : 1))]);
  assert.equal(buildScene(half, SCENE).info.faces, 3);
  // faixa de cor: mínimo e máximo de Z viram as pontas do mapa
  const two = axes3([surf(2, 3, (j) => j, { edgeColor: 'none' })]);
  const m = buildScene(two, SCENE).markup;
  assert.ok(m.includes(`fill="${colormapTable('parula')[64]}"`) && m.includes(`fill="${colormapTable('parula')[191]}"`), 'duas faixas (média de Z 0,5 e 1,5 em [0, 2])');
});

test('cena: mesclagem de faces vizinhas da mesma cor em um só <path> e bordas ocultas em células minúsculas', () => {
  const flat = axes3([surf(41, 41, () => 1, { edgeColor: 'none' })]);
  const s1 = buildScene(flat, SCENE);
  assert.equal(s1.info.faces, 1600);
  assert.equal(s1.info.elements, 1, 'todas as faces têm a mesma cor: um elemento');
  const big = axes3([surf(201, 201, (j, i) => Math.sin(j / 9) * Math.cos(i / 9))]);
  const s2 = buildScene(big, SCENE);
  assert.equal(s2.info.faces, 200 * 200);
  assert.ok(s2.info.elements < 40000);
  assert.match(s2.markup, /shape-rendering="crispEdges"/, 'modo denso: sem bordas, coordenadas inteiras e sem antialiasing');
  assert.ok(!/stroke="#000000"/.test(s2.markup.split('Z"')[3] || ''), 'sem bordas pretas nas faces densas');
  const coarse = buildScene(axes3([surf(6, 6, (j, i) => j + i)]), SCENE);
  assert.match(coarse.markup, /stroke="#000000" stroke-width="0\.5"/);
});

test('ordem do pintor: o mais distante é pintado antes (e inverte quando a câmera passa para baixo)', () => {
  const low = surf(2, 2, () => 0, { faceColor: '#ff0000', edgeColor: 'none' });
  const high = surf(2, 2, () => 1, { faceColor: '#00ff00', edgeColor: 'none' });
  const above = buildScene(axes3([low, high], { view: { az: 0, el: 30 } }), SCENE).markup;
  assert.ok(above.indexOf('fill="#ff0000"') < above.indexOf('fill="#00ff00"'), 'de cima, z = 1 está mais perto');
  const below = buildScene(axes3([low, high], { view: { az: 0, el: -30 } }), SCENE).markup;
  assert.ok(below.indexOf('fill="#00ff00"') < below.indexOf('fill="#ff0000"'), 'de baixo, z = 0 está mais perto');
  const front = surf(2, 2, () => 0, { faceColor: '#0000ff', edgeColor: 'none' });
  const back = { ...surf(2, 2, () => 0, { faceColor: '#ffff00', edgeColor: 'none' }), y: [3, 3, 4, 4] };
  const a = buildScene(axes3([front, back], { view: { az: 0, el: 0 } }), SCENE).markup; // az 0: y maior fica ao fundo
  assert.ok(a.indexOf('fill="#ffff00"') < a.indexOf('fill="#0000ff"'));
});

test('mesh: faces na cor de fundo e arestas coloridas; FaceAlpha vira opacidade', () => {
  const m = buildScene(axes3([surf(4, 4, (j, i) => j + i, { kind: 'mesh', faceColor: 'background', edgeColor: 'flat' })], { }), { ...SCENE, theme: { paper: '#fafafa' } }).markup;
  assert.match(m, /fill="#fafafa" stroke="#[0-9a-f]{6}" stroke-width="1"/);
  const t = buildScene(axes3([surf(3, 3, (j) => j, { faceAlpha: 0.4 })]), SCENE).markup;
  assert.match(t, /fill-opacity="0\.4" stroke-opacity="0\.4"/);
});

test('linhas, marcadores e dispersão: trechos, estilos, cor por valor e RGB por ponto', () => {
  const n = 100; const t = Array.from({ length: n }, (_, i) => i / 10);
  const sc = buildScene(axes3([line3(t.map(Math.cos), t.map(Math.sin), t, { colorIndex: 0, lineStyle: '--' })]), SCENE);
  assert.ok(sc.info.chunks >= Math.ceil((n - 1) / 16));
  assert.match(sc.markup, /stroke="#1264a2" stroke-width="1\.5"[^>]*stroke-dasharray="6 3"/);
  const dark = buildScene(axes3([line3(t.map(Math.cos), t.map(Math.sin), t, { colorIndex: 0 })]), { ...SCENE, theme: { dark: true } }).markup;
  assert.match(dark, /stroke="#78beee"/);
  const sp = buildScene(axes3([scat3([1, 2, 3], [1, 2, 3], [1, 2, 3], { cvals: [0, 5, 10], colorIndex: null, filled: true })]), SCENE);
  assert.equal(sp.info.points, 3);
  assert.ok(sp.markup.includes(`fill="${colormapTable('parula')[0]}"`) && sp.markup.includes(`fill="${colormapTable('parula')[255]}"`));
  const rgb = buildScene(axes3([scat3([1, 2], [1, 2], [1, 2], { crgb: ['#ff0000', '#00ff00'], colorIndex: null, filled: true })]), SCENE).markup;
  assert.ok(rgb.includes('fill="#ff0000"') && rgb.includes('fill="#00ff00"'));
  const open = buildScene(axes3([scat3([1, 2], [1, 2], [1, 2])]), SCENE).markup;
  assert.match(open, /fill="none" stroke="#1264a2" stroke-width="1\.2"/);
  const only = buildScene(axes3([line3([1, 2, 3], [1, 2, 3], [1, 2, 3], { lineStyle: 'none', marker: 's' })]), SCENE);
  assert.equal(only.info.chunks, 0); assert.equal(only.info.points, 3);
  for (const m of ['o', '.', 's', 'd', '^', 'v', '<', '>', '+', 'x', '*', 'p', 'h']) assert.match(markerPath(m, 10, 20, 4), /^M[-\d. ]/);
  const gaps = buildScene(axes3([line3([1, NaN, 3, 4], [1, 2, 3, 4], [1, 2, 3, 4])]), SCENE).markup;
  assert.ok(!/NaN/.test(gaps));
});

test('limites manuais omitem os pontos de fora (sem recorte parcial) e a escala de cor usa C quando existe', () => {
  const ax = axes3([scat3([1, 2, 30], [1, 2, 3], [1, 2, 3])], { xlim: [0, 5] });
  assert.equal(buildScene(ax, SCENE).info.points, 2);
  assert.deepEqual(colorRange(axes3([surf(2, 2, (j, i) => j + i)])), [0, 2]);
  assert.deepEqual(colorRange(axes3([surf(2, 2, (j, i) => j + i, { cvals: [10, 20, 30, 40] })])), [10, 40]);
  assert.deepEqual(colorRange(axes3([line3([1], [1], [1])])), null);
  assert.deepEqual(colorRange(axes3([surf(2, 2, () => 5)])), [4.5, 5.5]);
  assert.deepEqual(colorRange(axes3([scat3([1, 2], [1, 2], [1, 2], { cvals: [3, 7] })])), [3, 7]);
});

test('eixos, rótulos, título, grade, barra de cores e legenda aparecem; grade desligada some', () => {
  const tr = surf(4, 4, (j, i) => j * i, { name: 'sela' });
  const ax = axes3([tr], { title: 'Sela', xlabel: 'x (m)', ylabel: 'y (m)', zlabel: 'z (m)', colorbar: true, legend: { show: true, labels: null, location: 'best' } });
  const sc = buildScene(ax, { ...SCENE, fmt: (v) => v.toFixed(1), uid: 'q' });
  for (const s of ['Sela', 'x (m)', 'y (m)', 'z (m)', 'sela', 'linearGradient id="cbq"', 'url(#cbq)']) assert.ok(sc.markup.includes(s), s);
  assert.ok(sc.info.hasCbar);
  const withGrid = buildScene(ax, { ...SCENE, gridOn: true }).markup;
  const noGrid = buildScene(ax, { ...SCENE, gridOn: false }).markup;
  assert.ok(withGrid.length > noGrid.length);
  assert.ok(!buildScene({ ...ax, colorbar: false }, SCENE).markup.includes('linearGradient'));
  assert.ok(!buildScene(ax, { ...SCENE, legendOn: false }).markup.includes('>sela<'));
  const none = buildScene(axes3([surf(3, 3, () => 1)], { xlabel: '', ylabel: '', zlabel: '' }), SCENE).markup;
  assert.ok(!/font-weight="600"/.test(none));
});

test('rótulos nas arestas externas: x e y na borda mais baixa, z na mais à esquerda (vista padrão)', () => {
  const ax = axes3([surf(4, 4, (j, i) => j + i)], { zlabel: 'ZZ', xlabel: 'XX', ylabel: 'YY' });
  const m = buildScene(ax, SCENE).markup;
  const pos = (s) => { const r = new RegExp(`<text x="([\\d.-]+)" y="([\\d.-]+)"[^>]*>${s}</text>`).exec(m); return [Number(r[1]), Number(r[2])]; };
  const [zx] = pos('ZZ'); const [xx, xy] = pos('XX'); const [yx, yy] = pos('YY');
  assert.ok(zx < xx && zx < yx, 'z à esquerda');
  assert.ok(xy > 240 && yy > 240, 'x e y abaixo do centro');
  assert.ok(xx > yx, 'x à direita de y (az -37,5: x vai para a direita, y para a esquerda)');
});

test('todas as vistas geram coordenadas finitas e markup bem formado (sem NaN, undefined ou Infinity)', () => {
  const ax = axes3([surf(6, 7, (j, i) => Math.sin(j) * i), line3([0, 1, 2], [0, 1, 0], [0, 1, 2]), scat3([1, 2], [2, 3], [1, 3])], { colorbar: true, title: 'T' });
  for (const az of [-180, -90, -37.5, 0, 45, 90, 180]) for (const el of [-90, -45, 0, 45, 90]) for (const zoom of [0.3, 1, 5]) {
    const { markup } = buildScene(ax, { ...SCENE, cam: { az, el, zoom } });
    assert.ok(!/NaN|undefined|Infinity/.test(markup), `az ${az} el ${el}`);
    assert.equal((markup.match(/<g>/g) || []).length, (markup.match(/<\/g>/g) || []).length);
  }
  const tiny = buildScene(ax, { width: 120, height: 90 });
  assert.ok(!/NaN|undefined/.test(tiny.markup));
});

test('segurança do markup: texto escapado e cores só #rrggbb', () => {
  assert.equal(esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(safeColor('red"onload="alert(1)'), '#000000'); assert.equal(safeColor('#ABCDEF'), '#abcdef'); assert.equal(safeColor(undefined, '#123456'), '#123456');
  const evil = '</text><script>alert(1)</script>';
  const tr = surf(3, 3, (j) => j, { faceColor: 'red" onload="x', edgeColor: '#000000', name: evil });
  const m = buildScene(axes3([tr], { title: evil, xlabel: evil, legend: { show: true, labels: null, location: 'best' } }), SCENE).markup;
  assert.ok(!m.includes('<script') && !m.includes('onload'), m.slice(0, 200));
  assert.ok(m.includes('&lt;script&gt;'));
  const sv = standaloneSvg('<g/>', 100, 50, { paper: '#ffffff' });
  assert.match(sv, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="100" height="50" viewBox="0 0 100 50"><rect[^>]*fill="#ffffff"\/><g\/><\/svg>$/);
  const fig = composeFigureSvg({ width: 400, height: 200, theme: {}, sgtitle: evil, cells: [{ x: 0, y: 30, w: 200, h: 170, inner: '<g/>' }, { x: 200, y: 30, w: 200, h: 170, inner: '<g/>' }] });
  assert.equal((fig.match(/<svg /g) || []).length, 3); assert.ok(!fig.includes('<script'));
});

test('datatip: vértice mais próximo dentro da tolerância; entre os próximos, o mais perto da câmera', () => {
  const ax = axes3([scat3([0, 5, 10], [0, 5, 10], [0, 5, 10])]);
  const sc = buildScene(ax, SCENE);
  const p = sc.pts[0];
  const hit = nearestVertex(sc, ax, p.sx[1] + 3, p.sy[1] - 2);
  assert.equal(hit.index, 1); assert.deepEqual([hit.x, hit.y, hit.z], [5, 5, 5]);
  assert.equal(nearestVertex(sc, ax, p.sx[1] + 200, p.sy[1] + 200), null);
  assert.match(tipText(hit, (v) => v.toFixed(1)), /x: 5\.0\ny: 5\.0\nz: 5\.0/);
  // dois pontos no mesmo pixel (alinhados com a câmera): vence o de maior profundidade
  const { d } = cameraBasis(DEFAULT_VIEW.az, DEFAULT_VIEW.el);
  const ax2 = axes3([scat3([0, 1, 2, 10], [0, 1, 2, 10], [0, 1, 2, 10])]);
  const s2 = buildScene(ax2, SCENE); const q = s2.pts[0];
  const near = nearestVertex(s2, ax2, (q.sx[1] + q.sx[2]) / 2, (q.sy[1] + q.sy[2]) / 2, 40);
  assert.ok(near && near.index >= 1);
  assert.ok(d[2] > 0);
  const pin = buildScene(ax, { ...SCENE, pins: [{ x: 5, y: 5, z: 5 }, { x: NaN, y: 1, z: 1 }] }).markup;
  assert.ok(pin.includes('x: 5  y: 5  z: 5'));
});

test('LOD (arrasto): menos faces; equal e tight mudam a caixa', () => {
  const ax = axes3([surf(101, 101, (j, i) => Math.sin(j / 10) * Math.cos(i / 10))]);
  const full = buildScene(ax, SCENE).info.faces; const lod = buildScene(ax, { ...SCENE, lod: 2 }).info.faces;
  assert.equal(full, 10000); assert.ok(lod <= 2600 && lod >= 2400, String(lod));
  const lon = Array.from({ length: 20001 }, (_, i) => i / 1000);
  const big = axes3([line3(lon, lon, lon)]);
  assert.ok(buildScene(big, { ...SCENE, lod: 3 }).info.chunks < buildScene(big, SCENE).info.chunks);
  const eq = buildScene(axes3([line3([0, 10], [0, 1], [0, 1])], { equal: true }), SCENE).info.box;
  assert.deepEqual([eq[0], eq[1] < 0.2, eq[2] < 0.2], [1, true, true]);
});

test('figura: detecção de eixos 3-D, retângulos de subplot iguais aos do Plotly e SVG composto', () => {
  const spec = { id: 1, sgtitle: '', axes: [axes3([]), { dim3: false }] };
  assert.equal(hasAxes3d(spec), true); assert.equal(allAxes3d(spec), false); assert.equal(hasAxes3d({ axes: [{ dim3: false }] }), false); assert.equal(hasAxes3d(null), false);
  for (const cell of [{ m: 1, n: 1, r0: 0, c0: 0, r1: 0, c1: 0 }, { m: 2, n: 2, r0: 0, c0: 1, r1: 0, c1: 1 }, { m: 2, n: 2, r0: 1, c0: 0, r1: 1, c1: 1 }, { m: 3, n: 1, r0: 1, c0: 0, r1: 2, c1: 0 }]) {
    const f = cellFractions(cell);
    const { layout } = buildPlot({ id: 1, sgtitle: '', current: 0, axes: [{ cell, title: '', xlabel: '', ylabel: '', xscale: 'linear', yscale: 'linear', xlim: null, ylim: null, grid: { x: true, y: true, minor: false },
      equal: false, tight: false, barmode: 'group', hold: false, legend: { show: false, labels: null, location: 'best' }, traces: [], texts: [], yside: 'left', yright: null, polar: false, explicit: {} }] });
    const d = layout.xaxis.domain; const yd = layout.yaxis.domain;
    close(d[0], f.x0); close(d[1], f.x1); close(yd[0], f.y0); close(yd[1], f.y1);
  }
});

test('desempenho (informativo): 50×50 e 200×200 faces; limites folgados para não falhar em máquinas lentas', () => {
  const t50 = axes3([surf(51, 51, (j, i) => Math.sin(j / 6) * Math.cos(i / 6))]);
  const t200 = axes3([surf(201, 201, (j, i) => Math.sin(j / 25) * Math.cos(i / 25))]);
  const time = (ax, n) => { buildScene(ax, SCENE); const t0 = performance.now(); for (let k = 0; k < n; k++) buildScene(ax, SCENE); return (performance.now() - t0) / n; };
  const a = time(t50, 20); const b = time(t200, 3);
  console.log(`# buildScene 50x50: ${a.toFixed(2)} ms; 200x200: ${b.toFixed(1)} ms`);
  assert.ok(a < 100, `50x50: ${a} ms`); assert.ok(b < 1500, `200x200: ${b} ms`);
});

test('mapas de cores: fonte única compartilhada entre 2-D e 3-D (colormaps.js)', async () => {
  const cm = await import('../experiments/script-studio/colormaps.js');
  const core = await import('../experiments/script-studio/figure-3d-core.js');
  assert.equal(core.colormapColor, cm.colormapColor); assert.equal(core.colormapTable, cm.colormapTable); assert.equal(core.COLORMAP_NAMES, cm.COLORMAP_NAMES);
  const sc = cm.colormapScale('parula');
  assert.equal(sc[0][1], cm.colormapColor('parula', 0)); assert.equal(sc.at(-1)[1], cm.colormapColor('parula', 1));
  assert.ok(sc.every(([t, c], i) => c === cm.colormapColor('parula', t) && (i === 0 || t > sc[i - 1][0])));
  const plot = await import('../experiments/script-studio/figures-plot.js');
  assert.equal(plot.PARULA_SCALE, undefined); assert.deepEqual([...plot.CONTOUR_SCALE], [...cm.VIRIDIS_COLORS]);
});
