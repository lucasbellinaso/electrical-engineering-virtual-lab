// Menu "Exemplos" do EEVL Scripts: contrato de examples.js, código idêntico nos 3 idiomas (só comentários e textos
// impressos mudam) e execução de TODAS as fontes pelo caminho real (tradutor + condutor + runtime) em Run e Fast Run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, exampleSource } from '../experiments/scripts/examples.js';
import { tokenize } from '../assets/js/script/lexer.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import { runScript, showValue } from './helpers/run-script.mjs';
import { makeParforHost } from './helpers/parfor-host.mjs';

const host = makeParforHost();
test.after(() => host.dispose());

const LANGS = ['pt-BR', 'en', 'es'];
const FILES = { 'scientific-plot': 'exemplo_plot_cientifico.evls', exportgraphics: 'exemplo_exportgraphics.evls', 'fast-run': 'exemplo_fast_run.evls', filter: 'exemplo_filtro.evls', 'plane-fit': 'exemplo_plano_mmq.evls', 'classic-control': 'exemplo_controle_classico.evls', 'state-space': 'exemplo_espaco_estados.evls', 'system-identification': 'exemplo_identificacao_sistemas.evls', 'parameter-sweep': 'exemplo_varredura_parametros.evls', 'semiconductor-selection': 'exemplo_selecao_semicondutores.evls', 'experimental-comparison': 'exemplo_comparacao_ensaio.evls' };
// Figuras esperadas quando o exemplo roda inteiro.
const FIGURES = { 'scientific-plot': [1, 2], exportgraphics: [1], 'fast-run': [1], filter: [1, 2], 'plane-fit': [1, 2, 3, 4], 'classic-control': [1, 2, 3, 4], 'state-space': [3], 'system-identification': [1, 2, 3], 'parameter-sweep': [1], 'semiconductor-selection': [1], 'experimental-comparison': [1, 2] };
// Marcas de tamanho do fast-run: a fonte real usa N = 3000000 (Run leva segundos); o teste reduz N e dt (mantém a onda quadrada).
const shrink = (src) => src.replace(/^N = [^;]+;/m, 'N = 30000;').replace(/^dt = [^;]+;/m, 'dt = 1e-6;');

/** Código sem comentários e com strings neutras: o que precisa ser idêntico entre idiomas. */
const codeShape = (src) => {
  const { tokens, errors } = tokenize(src);
  assert.deepEqual(errors, [], 'erros de léxico');
  return tokens.map((t) => (t.type === 'str' || t.type === 'section' ? t.type : t.type === 'nl' ? 'NL' : `${t.type}:${t.value}`)).join(' ');
};

async function exec(src, mode) {
  runtime.resetFigures();
  const r = await runScript(src, { mode, parfor: host.parfor, evlm: host.evlm });
  const figs = runtime.snapshotFigures().map((f) => f.id);
  return { ...r, figs };
}
const byId = (id) => EXAMPLES.find((e) => e.id === id);
const prepared = (id, lang) => (id === 'fast-run' ? shrink(exampleSource(id, lang)) : exampleSource(id, lang));

test('contrato: 11 exemplos, ids e arquivos, títulos, resumos de uma linha e fontes nos 3 idiomas', () => {
  assert.deepEqual(EXAMPLES.map((e) => e.id), ['scientific-plot', 'exportgraphics', 'fast-run', 'filter', 'plane-fit', 'classic-control', 'state-space', 'system-identification', 'parameter-sweep', 'semiconductor-selection', 'experimental-comparison']);
  assert.ok(Object.isFrozen(EXAMPLES));
  for (const ex of EXAMPLES) {
    assert.equal(ex.file, FILES[ex.id]);
    for (const field of ['title', 'summary', 'source']) for (const lg of LANGS) assert.ok(typeof ex[field][lg] === 'string' && ex[field][lg].trim(), `${ex.id}.${field}.${lg}`);
    for (const lg of LANGS) { assert.ok(!ex.summary[lg].includes('\n')); assert.equal(exampleSource(ex.id, lg), ex.source[lg]); }
    assert.equal(exampleSource(ex.id, 'fr'), ex.source['pt-BR'], 'idioma desconhecido cai para pt-BR');
  }
  assert.equal(exampleSource('nao-existe', 'en'), '');
});

test('fast-run: fonte real com N = 3000000 e marcas de tamanho que o teste substitui', () => {
  for (const lg of LANGS) {
    const src = exampleSource('fast-run', lg);
    assert.match(src, /^N = 3000000;/m);
    assert.match(src, /^dt = 1e-8;/m);
    assert.match(src, /tic/); assert.match(src, /toc/);
  }
});

test('código sem comentários e sem strings é idêntico nos 3 idiomas; textos e comentários mudam', () => {
  for (const ex of EXAMPLES) {
    const base = codeShape(ex.source['pt-BR']);
    for (const lg of ['en', 'es']) {
      assert.equal(codeShape(ex.source[lg]), base, `${ex.id}: código difere em ${lg}`);
      assert.notEqual(ex.source[lg], ex.source['pt-BR'], `${ex.id}: ${lg} sem tradução`);
    }
  }
});

test('exemplos do autor (controle clássico e espaço de estados) mantêm o código original, sem adaptações', () => {
  const cc = exampleSource('classic-control', 'en');
  for (const piece of ['bode(GatrasoPWM*Gnom, GatrasoPWM*GRmax)', 'step(Gcl1, Gcl2)', 'tf([1/wz2, 1], [0, 1])']) assert.ok(cc.includes(piece), piece);
  assert.ok(/^\s*format long\b/m.test(exampleSource('state-space', 'en')), 'format long como comando');
  assert.ok(exampleSource('state-space', 'en').includes('colab.research.google.com/drive/1M0gTI-YfUmmsHvnHdkk-c351l2APqOk7'));
  assert.match(exampleSource('state-space', 'es'), /^%\s+Ke = acker\(G', C', Pobs\)'/m, 'observador continua comentado');
});

// ---- execução completa: Run e Fast Run, 3 idiomas ----------------------------------------------------------------
for (const ex of EXAMPLES) {
  for (const lang of LANGS) {
    test(`${ex.id} (${lang}): roda sem erro em Run e Fast Run e cria as figuras esperadas`, async () => {
      const src = prepared(ex.id, lang);
      for (const mode of ['debug', 'fast']) {
        const r = await exec(src, mode);
        assert.equal(r.error, null, `${mode}: ${JSON.stringify(r.error)}`);
        assert.deepEqual(r.figs, FIGURES[ex.id], `${mode}: figuras`);
      }
    });
  }
}

test('fast-run: mesma saída numérica em Run e Fast Run e figura decimada (1000 pontos)', async () => {
  for (const lang of LANGS) {
    const src = prepared('fast-run', lang);
    const a = await exec(src, 'debug');
    const energia = (txt) => txt.split('\n').filter((l) => /\d J/.test(l))[0].match(/[\d.e+-]+ J/)[0];
    const b = await exec(src, 'fast');
    assert.equal(energia(b.text), energia(a.text));
    const spec = runtime.snapshotFigures()[0];
    assert.ok(spec.axes.every((ax) => ax.traces[0].x.length === 1000));
  }
});

// ---- conteúdo das figuras ------------------------------------------------------------------------------------------
const figsOf = () => runtime.snapshotFigures();
const kinds = (ax) => ax.traces.map((t) => t.kind);

test('filter: figura 1 (tempo e espectro, ruidoso × filtrado) e figura 2 (freqz)', async () => {
  for (const lang of LANGS) for (const mode of ['debug', 'fast']) {
    const r = await exec(exampleSource('filter', lang), mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const f = figsOf();
    assert.equal(f.length, 2, `${lang}/${mode}`);
    assert.ok(f[0].axes.length === 2 && f[0].axes.every((ax) => ax.traces.length >= 2), 'ruidoso × filtrado no tempo e no espectro');
    assert.ok(f[1].axes[0].traces.length >= 1, 'resposta em frequência');
  }
});

test('plane-fit: figura 4 tem eixos 3-D com scatter3 e surf (FaceColor/FaceAlpha) e zlabel; figura 1 tem contorno e scatter com cor', async () => {
  for (const lang of LANGS) for (const mode of ['debug', 'fast']) {
    const r = await exec(exampleSource('plane-fit', lang), mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    assert.match(r.text, /θ/);
    const f = figsOf();
    const a4 = f.find((x) => x.id === 4).axes[0];
    assert.equal(a4.dim3, true, `${lang}/${mode}: eixos 3-D`);
    assert.deepEqual(kinds(a4).sort(), ['scatter3', 'surf'], `${lang}/${mode}`);
    assert.equal(a4.zlabel, 'Y'); assert.equal(a4.xlabel, 'x1');
    const surf = a4.traces.find((t) => t.kind === 'surf');
    assert.equal(surf.faceAlpha, 0.3); assert.ok(surf.faceColor);
    const a1 = f.find((x) => x.id === 1).axes[0];
    assert.ok(kinds(a1).includes('contour') || a1.traces.length >= 2);
    assert.ok(a1.traces.some((t) => t.cvalues), 'scatter com cor por valor');
    assert.ok(!f.filter((x) => x.id < 4).some((x) => x.axes.some((ax) => ax.dim3)));
  }
});

test('classic-control: bode e step com dois sistemas (duas séries cada) e margens', async () => {
  for (const lang of LANGS) for (const mode of ['debug', 'fast']) {
    const r = await exec(exampleSource('classic-control', lang), mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const f = figsOf();
    const bode = f.find((x) => x.id === 1);
    assert.ok(bode.axes.length >= 2 && bode.axes[0].traces.length >= 2, 'bode com 2 sistemas');
    const step = f.find((x) => x.id === 4);
    assert.ok(step.axes[0].traces.length >= 2, 'step com 2 sistemas');
  }
});

test('state-space: figura 3 com título, ylabel e sgtitle', async () => {
  for (const lang of LANGS) for (const mode of ['debug', 'fast']) {
    const r = await exec(exampleSource('state-space', lang), mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const f = figsOf()[0];
    assert.ok(f.sgtitle && f.axes[0].title && f.axes[0].ylabel === 'iL2 (A)');
  }
});

test('produto de tf mal escalada mantém o grau (classic-control: Gc*GatrasoPWM*Gnom)', async () => {
  const r = await exec("Gc = tf([7.96e-11 9.547e-07 0.003794 5], [4.336e-5 1 0]); P = tf([-1 2e4], [1 2e4]); G = tf(300, [4.7e-8 2e-4 1]);\nL = Gc*P*G; [n, d] = tfdata(L, 'v'); ok = numel(n) == 5 && numel(d) == 6;", 'debug');
  assert.equal(r.error, null);
  assert.equal(showValue(r.env.ok), '1');
});

test('runtime: cor em texto no lugar de S em scatter(x, y, "g") e scatter3(x, y, z, "g") (como o MATLAB)', async () => {
  for (const mode of ['debug', 'fast']) {
    const r = await exec("x = 1:4; scatter(x, x, 'g'); figure(2); scatter3(x, x, x, 'r', 'filled');", mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const [a, b] = figsOf();
    assert.match(a.axes[0].traces[0].color, /^#[0-9a-f]{6}$/i); assert.notEqual(a.axes[0].traces[0].color, b.axes[0].traces[0].color);
    assert.ok(a.axes[0].traces[0].color && b.axes[0].traces[0].color && b.axes[0].traces[0].filled);
  }
});

test('classic-control: fase do bode com dois sistemas é contínua (sem salto de ~180° na ressonância da planta Rmax)', async () => {
  const r = await exec(exampleSource('classic-control', 'en'), 'debug');
  assert.equal(r.error, null);
  const bode = figsOf().find((x) => x.id === 1);
  for (const t of bode.axes[1].traces) {
    const jumps = t.y.slice(1).map((v, i) => Math.abs(v - t.y[i]));
    assert.ok(Math.max(...jumps) < 150, `maior salto de fase ${Math.max(...jumps).toFixed(1)}°`);
  }
});
