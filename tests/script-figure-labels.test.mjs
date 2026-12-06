// Rótulos automáticos de eixos e legenda (nomes simples dos argumentos) e grade padrão; Run (depuração) = Fast Run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { takeOutput, takeWarnings } from '../assets/js/script/runtime/io.js';

const rt = Object.freeze({ ...runtime, ...support });

async function run(source, mode) {
  runtime.resetFigures();
  const r = translate(source, { mode, validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
  const env = Object.create(null);
  const io = { env, decls: Object.create(null), write() {}, display() {}, publish() {}, format: 'short', lang: 'pt-BR' };
  if (mode === 'debug') { const g = mod.main(rt, env, io); while (!g.next().done); } else mod.main(rt, env, io);
  takeOutput(); takeWarnings();
  return { specs: runtime.snapshotFigures(), code: r.code };
}
/** Roda nos dois modos, exige especificações idênticas e devolve os eixos da figura 1. */
async function axesOf(src) {
  const d = await run(`t = 0:3; y = t.^2; z = t + 1; Y = [t' t'];\n${src}`, 'debug');
  const f = await run(`t = 0:3; y = t.^2; z = t + 1; Y = [t' t'];\n${src}`, 'fast');
  assert.deepEqual(f.specs, d.specs, 'Run e Fast Run devem gerar a mesma figura');
  return d.specs[0].axes;
}
const names = (ax) => ax.traces.map((t) => t.name);

test('plot(t, y): xlabel e ylabel automáticos, sem legenda nem título; marcados como automáticos', async () => {
  const [ax] = await axesOf('plot(t, y);');
  assert.equal(ax.xlabel, 't'); assert.equal(ax.ylabel, 'y');
  assert.equal(ax.xlabelAuto, true); assert.equal(ax.ylabelAuto, true);
  assert.equal(ax.title, ''); assert.equal(ax.legend.show, false);
});

test('expressões, indexação, literais e plot(y) não geram nomes', async () => {
  for (const src of ['plot(t, y.^2);', 'plot(t, y(:,1:4));', 'plot(t, y(1:4));', 'plot(t, [1 2 3 4]);', 'plot(y);', 'plot(t * 2, y);']) {
    const [ax] = await axesOf(src);
    if (src === 'plot(t * 2, y);') { assert.equal(ax.xlabel, ''); assert.equal(ax.ylabel, 'y'); continue; }
    if (src === 'plot(y);') { assert.equal(ax.xlabel, ''); assert.equal(ax.ylabel, 'y'); continue; }
    assert.equal(ax.xlabel, 't', src); assert.equal(ax.ylabel, '', src);
  }
});

test('matriz Y (várias séries do mesmo argumento) não dá nome de y; plot(t, Y) gera só xlabel', async () => {
  const [ax] = await axesOf('plot(t, Y);');
  assert.equal(ax.traces.length, 2);
  assert.equal(ax.xlabel, 't'); assert.equal(ax.ylabel, ''); assert.equal(ax.legend.show, false);
});

test('hold on com 2 séries: legenda automática com os nomes; xlabel só se o x for o mesmo', async () => {
  let [ax] = await axesOf("plot(t, y);\nhold('on');\nplot(t, z);");
  assert.deepEqual(names(ax), ['y', 'z']);
  assert.equal(ax.legend.show, true); assert.equal(ax.legend.auto, true);
  assert.deepEqual(ax.traces.map((t) => t.nameAuto), [true, true]);
  assert.equal(ax.xlabel, 't'); assert.equal(ax.ylabel, '');
  [ax] = await axesOf("plot(t, y);\nhold('on');\nplot(z, y);");
  assert.equal(ax.xlabel, ''); assert.equal(ax.legend.show, true);
});

test('vários pares na mesma chamada e DisplayName', async () => {
  let [ax] = await axesOf('plot(t, y, t, z);');
  assert.deepEqual(names(ax), ['y', 'z']); assert.equal(ax.xlabel, 't');
  [ax] = await axesOf("plot(t, y, 'DisplayName', 'um');\nhold('on');\nplot(t, z);");
  assert.deepEqual(names(ax), ['um', 'z']); assert.equal(ax.legend.show, true);
  assert.equal(ax.traces[0].nameAuto, undefined);
});

test('série sem nome (expressão) impede a legenda automática; um DisplayName nela devolve', async () => {
  let [ax] = await axesOf("plot(t, y);\nhold('on');\nplot(t, y.^2);");
  assert.equal(ax.legend.show, false); assert.deepEqual(names(ax), ['', '']);
  [ax] = await axesOf("plot(t, y);\nhold('on');\nplot(t, y.^2, 'DisplayName', 'q');");
  assert.equal(ax.legend.show, true); assert.deepEqual(names(ax), ['y', 'q']);
});

test('explícitos (antes ou depois do plot) prevalecem; legend off e xlabel vazio também', async () => {
  let [ax] = await axesOf("xlabel('tempo'); ylabel('v'); plot(t, y);");
  assert.deepEqual([ax.xlabel, ax.ylabel, ax.xlabelAuto, ax.ylabelAuto], ['tempo', 'v', undefined, undefined]);
  [ax] = await axesOf("plot(t, y); xlabel('tempo'); ylabel('v');");
  assert.deepEqual([ax.xlabel, ax.ylabel], ['tempo', 'v']);
  [ax] = await axesOf("plot(t, y); xlabel('');");
  assert.equal(ax.xlabel, ''); assert.equal(ax.ylabel, 'y');
  [ax] = await axesOf("plot(t, y);\nhold('on');\nplot(t, z);\nlegend('off');");
  assert.equal(ax.legend.show, false); assert.deepEqual(names(ax), ['', '']);
  [ax] = await axesOf("legend('off');\nplot(t, y);\nhold('on');\nplot(t, z);");
  assert.equal(ax.legend.show, false);
  [ax] = await axesOf("plot(t, y);\nhold('on');\nplot(t, z);\nlegend('a', 'b');");
  assert.deepEqual(names(ax), ['a', 'b']); assert.equal(ax.legend.auto, undefined);
});

test('title não é automático; subplot trata cada eixo; hold off recomeça', async () => {
  const axes = await axesOf("subplot(2, 1, 1); plot(t, y);\nsubplot(2, 1, 2); plot(z, y); ylabel('w');");
  assert.equal(axes[0].xlabel, 't'); assert.equal(axes[0].ylabel, 'y'); assert.equal(axes[0].title, '');
  assert.equal(axes[1].xlabel, 'z'); assert.equal(axes[1].ylabel, 'w');
  const [ax] = await axesOf("plot(t, y);\nplot(z, y);");
  assert.equal(ax.traces.length, 1); assert.equal(ax.xlabel, 'z');
});

test('semilogx, loglog, stem, stairs e errorbar', async () => {
  for (const [src, x, y] of [['semilogx(t, y);', 't', 'y'], ['loglog(t, y);', 't', 'y'], ['stem(t, y);', 't', 'y'], ['stem(t, y, "filled");', 't', 'y'],
    ['stairs(t, z);', 't', 'z'], ['errorbar(t, y, z);', 't', 'y'], ['errorbar(y, z);', '', 'y']]) {
    const [ax] = await axesOf(src);
    assert.deepEqual([ax.xlabel, ax.ylabel], [x, y], src);
  }
});

test('outros gráficos (bar, scatter) não ganham rótulo; grade padrão ligada; grid off e on', async () => {
  let [ax] = await axesOf('bar(y); hold("on"); bar(z);');
  assert.equal(ax.xlabel, ''); assert.equal(ax.legend.show, false);
  [ax] = await axesOf('plot(t, y);');
  assert.deepEqual(ax.grid, { x: true, y: true, minor: false });
  [ax] = await axesOf("plot(t, y); grid('off');");
  assert.deepEqual(ax.grid, { x: false, y: false, minor: false });
  [ax] = await axesOf("grid('off'); plot(t, y); grid('on');");
  assert.equal(ax.grid.x, true);
  [ax] = await axesOf('plot(t, y); grid();');
  assert.equal(ax.grid.x, false);
});

test('y duplo e polar não recebem rótulos automáticos', async () => {
  let [ax] = await axesOf("yyaxis('left'); plot(t, y); yyaxis('right'); plot(t, z);");
  assert.equal(ax.xlabel, ''); assert.equal(ax.legend.show, false);
  [ax] = await axesOf('polarplot(t, y);');
  assert.equal(ax.xlabel, '');
});

test('chamada sem gráfico não recebe nomes no código; gráfico recebe e depuração = Run rápido', async () => {
  const d = await run('t = 1:3; y = t; max(t); plot(t, y);', 'debug');
  assert.ok(d.code.includes('rt.callStmt("plot", [env["t"], env["y"]]') || /callStmt\("plot".*\["t", "y"\]/.test(d.code), d.code);
  assert.ok(!/callStmt\("max".*\["t"\]\)/.test(d.code));
  const f = await run('t = 1:3; y = t; max(t); plot(t, y);', 'fast');
  assert.ok(/callStmt\("plot".*\["t", "y"\]/.test(f.code));
});

test('restoreFigures remove os rótulos automáticos (recalculados) e mantém os explícitos', async () => {
  const { specs } = await run("t = 0:3; y = t; z = t;\nplot(t, y); hold('on'); plot(t, z); ylabel('v');", 'fast');
  const spec = JSON.parse(JSON.stringify(specs[0]));
  assert.equal(spec.axes[0].legend.auto, true);
  runtime.restoreFigures([spec], 1);
  const back = runtime.snapshotFigures()[0].axes[0];
  assert.deepEqual([back.xlabel, back.ylabel, back.legend.show, names(back)], ['t', 'v', true, ['y', 'z']]);
});

test('MathNotation, latexname e altura por figura, Run e Fast Run', async()=>{
 const src="t=1:3; i_L=t; latexname(i_L, 'I'); figure(1, 'PlotStyle', 'ieee-single', 'Height', 100, 'MathNotation', 'none'); plot(t,i_L); assert(get(gcf,'Height')==100); figure(2); plot(t,i_L);";
 const d=await run(src,'debug');const f=await run(src,'fast');assert.deepEqual(d.specs,f.specs);
 assert.equal(d.specs[0].heightMm,100);assert.equal(d.specs[0].axes[0].xlabelDisplay,undefined);assert.equal(d.specs[0].axes[0].ylabelDisplay,'I');assert.equal(d.specs[1].axes[0].xlabelDisplay,'t');
});

 test('shared mathematical identifiers and datatip transport preserve overrides',async()=>{
  const {resolveVariableLatex,coordinateMath,decodeFigureText}=await import('../assets/js/graphics/figure-text.js');
  assert.equal(resolveVariableLatex('i_L',null),'i_{L}');
  assert.equal(resolveVariableLatex('theta',null,'none'),null);
  assert.equal(resolveVariableLatex('theta',null,'none','T'),'T');
  assert.equal(resolveVariableLatex('theta',null,'auto','none'),null);
  assert.equal(decodeFigureText(coordinateMath({xDisplay:'t'},'x','x','2')).value,'t\\mathrel{:}2');
  assert.equal(coordinateMath({},'x','x','2'),'x: 2');
 });
