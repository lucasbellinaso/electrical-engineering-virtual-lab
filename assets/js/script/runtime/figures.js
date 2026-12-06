// Estado de figuras do Script Studio (fase 7): figura atual, eixos atuais, hold, subplot e as séries desenhadas.
// Módulo ESM puro, sem DOM, no Worker. Só guarda DADOS: a página (experiments/script-studio/figures.js) desenha com Plotly.
// Contrato: docs/SCRIPT-EXECUTION.md ("Figuras") e docs/SCRIPT-RUNTIME.md ("Gráficos").
//
// Fluxo: as funções gráficas (fn-graphics.js, figures-auto.js) alteram este estado; o condutor chama takeFigureOps()
// a cada lote e envia a mensagem `fig {ops, current}` à página. Cada op é {op:'reset'} | {op:'close', id} | {op:'set', id, spec}
// (a especificação COMPLETA da figura; várias alterações no mesmo lote viram uma só op `set`).
//
// Semântica (MATLAB): `plot` sobre eixos com séries e hold off SUBSTITUI o conteúdo e restaura as propriedades dos eixos
// (título, rótulos, limites, grade, legenda); sobre eixos vazios preserva o que foi definido antes (divergência: o MATLAB
// também as restauraria). A ordem de cores recomeça em 0 e avança só nas séries sem cor explícita.

import { fail } from './errors.js';
import { emitWarning } from './io.js';
import { figureStyleNames, resolveFigureStyle } from '../../graphics/figure-styles.js';
import { resolveVariableLatex } from '../../graphics/figure-text.js';

export const FIGURE_LIMITS = Object.freeze({
  maxFigures: 20, maxAxes: 16, maxTraces: 100, maxTracePoints: 20000, maxBarPoints: 5000, maxFigurePoints: 500000, maxContourCells: 100000,
  maxSurfFaces: 200, // surf/mesh: faces por direção (201 × 201 vértices); acima, subamostragem com aviso (fn-graphics3d.js)
});
/** Número de cores da ordem padrão (a paleta fica na página, por tema; ver docs/SCRIPT-EXECUTION.md). */
export const PALETTE_SIZE = 7;

const figs = new Map();
let current = 0;
let defaultPlotStyle = 'default';
let mathNotation = 'auto';
const latexNames = new Map();
export function variableNotation(name,value,mode=mathNotation){
  return resolveVariableLatex(name,value,mode,latexNames.get(name));
}
export function setLatexName(name, value){
  if(typeof name!=='string'||typeof value!=='string'||!value||value.length>1000)bad('latexname','Figura ou propriedade desconhecida.');
  if(value==='auto')latexNames.delete(name);else latexNames.set(name,value);
  for(const f of figs.values())touch(f);
}
export function notationState(){return {mode:mathNotation,names:[...latexNames]};}
export function restoreNotation(s){mathNotation=s?.mode==='none'?'none':'auto';latexNames.clear();for(const [n,v] of s?.names??[])latexNames.set(n,v);}

let ops = [];
let hook = null;
let exportsPending = [];
let exportCount = 0;
let exportPoints = 0;

const bad = (name, detail) => fail('badArgument', { name, detail });

/** Gancho chamado a cada alteração (o condutor do modo rápido o usa para descarregar por tempo). */
export function setFigureHook(fn) { hook = typeof fn === 'function' ? fn : null; }

function touch(fig) {
  if (!ops.some((o) => o.op === 'set' && o.id === fig.id)) ops.push({ op: 'set', id: fig.id });
  if (hook) hook();
}

/** Esquece todas as figuras (início de cada Run do editor). A página recebe {op:'reset'}. */
export function resetFigures() {
  figs.clear();
  defaultPlotStyle = 'default';
  restoreNotation(null);
  exportsPending = []; exportCount = 0; exportPoints = 0;
  current = 0;
  ops = [{ op: 'reset' }];
  if (hook) hook();
}

/** Operações pendentes com as especificações atuais, ou null se não houver. */
export function takeFigureOps() {
  if (ops.length === 0) return null;
  const out = ops.map((o) => (o.op === 'set' ? { op: 'set', id: o.id, spec: figureSpec(figs.get(o.id)) } : o)).filter((o) => o.op !== 'set' || o.spec);
  ops = [];
  return out.length ? { ops: out, current } : null;
}

/** Capture at the call, not when the UI eventually renders. */
export function requestFigureExport(id, options) {
  const fig = figs.get(id);
  if (!fig) bad('exportgraphics', 'A figura não existe.');
  const points = figurePoints(fig);
  if (exportCount >= 32 || exportPoints + points > 1000000) bad('exportgraphics', 'Limite de exportações excedido.');
  exportCount++; exportPoints += points;
  exportsPending.push({ ...options, spec: figureSpec(fig) });
  if (hook) hook();
}
export function takeFigureExports() {
  const requests = exportsPending; exportsPending = []; return requests;
}
export function resetFigureExportLimits() { exportsPending = []; exportCount = 0; exportPoints = 0; }

/** Cópia (clonável) da figura: {id, sgtitle, current, axes:[...]}. */
export function figureSpec(fig) {
  if (!fig) return null;
  const spec = structuredClone({ id: fig.id, sgtitle: fig.sgtitle, current: fig.cur, axes: fig.axes, ...(fig.plotStyle !== 'default' ? {plotStyle:fig.plotStyle} : {}), ...(fig.heightMm!==undefined?{heightMm:fig.heightMm}:{}), ...(fig.mathNotation?{mathNotation:fig.mathNotation}:{}), ...(fig.sgtitleMode ? {sgtitleMode:fig.sgtitleMode} : {}) });
  for (const a of spec.axes) {
    autoLabels(a);
    const mode=fig.mathNotation??mathNotation;
    for(const k of ['x','y','z'])if(a[k+'labelAuto']){const n=a[k+'label'];const tr=a.traces[0];const latex=variableNotation(n,tr?.[k+'Shape'],mode);if(latex){a[k+'labelDisplay']=latex;}}
    for(const t of a.traces){
      if(t.nameAuto){const latex=variableNotation(t.name,t[a.dim3?'zShape':'yShape'],mode);if(latex)t.nameDisplay=latex;}
      for(const k of ['x','y','z'])if(t[k+'Name']){const latex=variableNotation(t[k+'Name'],t[k+'Shape'],mode);if(latex)t[k+'Display']=latex;}
    }
  }
  return spec;
}

/**
 * Rótulos automáticos, só na ESPECIFICAÇÃO (o estado guarda apenas o que o script definiu): aplicados aos eixos da cópia, desde que o
 * script não tenha definido o item (`explicit`, antes ou depois do plot) e sem eixos y duplos nem polares.
 *  - xlabel: todas as séries com o mesmo x simples (`xName`, nome da variável que o tradutor informa); plot(y) não gera;
 *  - ylabel: UMA série com y simples (`yName`);
 *  - legenda: MAIS de uma série e todas com nome (DisplayName ou `yName`); os nomes entram nas séries (`nameAuto`).
 * Itens automáticos recebem `xlabelAuto`/`ylabelAuto`/`legend.auto`; fora isso são iguais aos explícitos.
 */
function autoLabels(a) {
  const ex = a.explicit || {};
  const trs = a.traces;
  if (a.polar || a.yright || trs.length === 0) return;
  if (a.dim3) { // eixos 3-D: x, y e z são coordenadas; cada rótulo vale se todas as séries têm o mesmo nome simples
    const same = (k) => trs[0][k] && trs.every((t) => t[k] === trs[0][k]);
    if (!ex.x && !a.xlabel && same('xName')) { a.xlabel = trs[0].xName; a.xlabelAuto = true; }
    if (!ex.y && !a.ylabel && same('yName')) { a.ylabel = trs[0].yName; a.ylabelAuto = true; }
    if (!ex.z && !a.zlabel && same('zName')) { a.zlabel = trs[0].zName; a.zlabelAuto = true; }
    if (!ex.legend && trs.length > 1 && trs.every((t) => t.name || t.zName)) {
      for (const t of trs) if (!t.name) { t.name = t.zName; t.nameAuto = true; }
      a.legend.show = true; a.legend.auto = true;
    }
    return;
  }
  if (!ex.x && !a.xlabel && trs[0].xName && trs.every((t) => t.xName === trs[0].xName)) { a.xlabel = trs[0].xName; a.xlabelAuto = true; }
  if (!ex.y && !a.ylabel && trs.length === 1 && trs[0].yName) { a.ylabel = trs[0].yName; a.ylabelAuto = true; }
  if (!ex.legend && trs.length > 1 && trs.every((t) => t.name || t.yName)) {
    for (const t of trs) if (!t.name) { t.name = t.yName; t.nameAuto = true; }
    a.legend.show = true; a.legend.auto = true;
  }
}

/** Especificações de todas as figuras abertas, em ordem de número (testes e depuração). */
export function snapshotFigures() { return [...figs.keys()].sort((a, b) => a - b).map((id) => figureSpec(figs.get(id))); }
export const currentFigureId = () => current;

// ---- sincronização com a página (Stop recria o Worker; fechar/desfazer pela aba) ----------------------------
// As funções abaixo alteram o estado SEM gerar ops: a página já sabe o que aconteceu (ela é quem pediu).

function adopt(spec) {
  if (!spec || !Number.isInteger(spec.id) || spec.id < 1 || !Array.isArray(spec.axes)) return null;
  const c = structuredClone(spec);
  for (const a of c.axes) { // desfaz os rótulos automáticos da especificação (são recalculados a cada envio)
    if (a.xlabelAuto) a.xlabel = '';
    if (a.ylabelAuto) a.ylabel = '';
    if (a.zlabelAuto) a.zlabel = '';
    if (a.legend && a.legend.auto) { a.legend.show = false; a.legend.auto = false; }
    delete a.xlabelAuto; delete a.ylabelAuto; delete a.zlabelAuto;
    delete a.xlabelDisplay; delete a.ylabelDisplay; delete a.zlabelDisplay;
    for (const t of a.traces || []) if (t.nameAuto) { t.name = ''; delete t.nameAuto; delete t.nameDisplay; }
    for(const t of a.traces||[])for(const k of ['x','y','z'])delete t[k+'Display'];
    if (!a.explicit) a.explicit = { x: !!a.xlabel, y: !!a.ylabel, z: !!a.zlabel, legend: !!(a.legend && (a.legend.show || a.legend.labels)) };
  }
  const cur = Number.isInteger(c.current) && c.axes[c.current] ? c.current : c.axes.length ? c.axes.length - 1 : -1;
  return { id: c.id, sgtitle: typeof c.sgtitle === 'string' ? c.sgtitle : '', sgtitleMode:c.sgtitleMode, plotStyle:figureStyleNames.includes(c.plotStyle)?c.plotStyle:'default', heightMm:c.heightMm, mathNotation:c.mathNotation, cur, axes: c.axes };
}

/**
 * Substitui as figuras pelas especificações dadas (as que a página mostra) e torna `cur` a figura atual
 * (se não existir, a de maior número). Usado no Worker novo depois de um Stop: hold('on') acrescenta e figure() escolhe número livre.
 * Aceita no máximo FIGURE_LIMITS.maxFigures figuras. Devolve a quantidade restaurada.
 */
export function restoreFigures(list, cur = 0) {
  figs.clear();
  ops = [];
  for (const spec of Array.isArray(list) ? list : []) {
    if (figs.size >= FIGURE_LIMITS.maxFigures) break;
    const f = adopt(spec);
    if (f) figs.set(f.id, f);
  }
  current = figs.has(cur) ? cur : figs.size ? Math.max(...figs.keys()) : 0;
  return figs.size;
}

/** close(n) pedido pela página (aba fechada): apaga as figuras sem avisar a página. Devolve quantas existiam. */
export function dropFigures(ids) {
  let n = 0;
  for (const id of ids === 'all' ? [...figs.keys()] : Array.isArray(ids) ? ids : []) {
    if (!figs.delete(id)) continue;
    n++;
    ops = ops.filter((o) => !(o.op === 'set' && o.id === id));
  }
  if (!figs.has(current)) current = figs.size ? Math.max(...figs.keys()) : 0;
  return n;
}

/** Desfazer do fechamento: devolve a figura ao runtime só se o número estiver livre e houver espaço. Torna-a atual. */
export function adoptFigure(spec) {
  const f = adopt(spec);
  if (!f || figs.has(f.id) || figs.size >= FIGURE_LIMITS.maxFigures) return false;
  figs.set(f.id, f);
  current = f.id;
  return true;
}

// ---- figuras ------------------------------------------------------------------------------------------

function newFigure(id) {
  if (figs.size >= FIGURE_LIMITS.maxFigures) fail('figureLimit', { what: 'figuras abertas', limit: FIGURE_LIMITS.maxFigures });
  const fig = { id, sgtitle: '', cur: -1, axes: [], plotStyle:defaultPlotStyle };
  figs.set(id, fig);
  return fig;
}

function lowestFreeId() { let n = 1; while (figs.has(n)) n++; return n; }

/** figure() cria a próxima figura livre; figure(n) torna n atual (cria se não existir). Devolve o número. */
export function figure(n, style, properties={}) {
  if(style!==undefined) style=validPlotStyle(style,'figure');
  if (n === undefined) n = lowestFreeId();
  if (!Number.isInteger(n) || n < 1) bad('figure', 'o número da figura deve ser um inteiro positivo.');
  let f = figs.get(n);
  if (!f) f = newFigure(n);
  current = n;
  if(style!==undefined)f.plotStyle=style;
  for(const [k,v] of Object.entries(properties))setGraphicsProperty(n,k,v);
  touch(f);
  return n;
}

function validPlotStyle(style,name){
  if(typeof style!=='string')bad(name,'PlotStyle deve ser um texto.');
  const v=style.toLowerCase();
  if(v!=='default'&&!figureStyleNames.includes(v))bad(name,'PlotStyle desconhecido: '+style);
  return v;
}
export function getGraphicsProperty(id,property){
  if(id===0&&property==='defaultfigureplotstyle')return defaultPlotStyle;
  if(id===0&&property==='mathnotation')return mathNotation;
  if(figs.has(id)&&property==='mathnotation')return figs.get(id).mathNotation??mathNotation;
  if(figs.has(id)&&property==='height'){const f=figs.get(id);return f.heightMm??(f.plotStyle==='default'?NaN:resolveFigureStyle(f.plotStyle).heightMm);}
  if(property!=='plotstyle'||!figs.has(id))bad('get','Figura ou propriedade desconhecida.');
  return figs.get(id).plotStyle;
}
export function setGraphicsProperty(id,property,value){
  if(id===0&&property==='defaultfigureplotstyle'){defaultPlotStyle=validPlotStyle(value,'set');return;}
  if(property==='mathnotation'&&(id===0||figs.has(id))){if(!['auto','none'].includes(value))bad('set','MathNotation deve ser auto ou none.');if(id===0){mathNotation=value;for(const f of figs.values())touch(f);}else{const f=figs.get(id);f.mathNotation=value;touch(f);}return;}
  if(property==='height'&&figs.has(id)){if(typeof value!=='number'||!Number.isFinite(value)||value<10||value>1000)bad('set','Height deve estar entre 10 e 1000 mm.');const f=figs.get(id);f.heightMm=value;touch(f);return;}
  if(property!=='plotstyle'||!figs.has(id))bad('set','Figura ou propriedade desconhecida.');
  const f=figs.get(id);f.plotStyle=validPlotStyle(value,'set');touch(f);
}
export function defaultExportResolution(id){
  const f=figs.get(id);return f&&f.plotStyle!=='default'?resolveFigureStyle(f.plotStyle).dpi:150;
}
export function closeFigure(n) {
  if (n === 'all') {
    for (const id of [...figs.keys()]) closeFigure(id);
    return;
  }
  const id = n === undefined ? current : n;
  if (!figs.has(id)) return;
  figs.delete(id);
  ops = ops.filter((o) => !(o.op === 'set' && o.id === id));
  ops.push({ op: 'close', id });
  if (current === id) current = figs.size ? Math.max(...figs.keys()) : 0;
  if (hook) hook();
}

function curFig() {
  if (current === 0 || !figs.has(current)) figure(current === 0 ? undefined : current);
  return figs.get(current);
}
export const gcf = () => curFig().id;

export function clf() {
  const f = curFig();
  f.axes = []; f.cur = -1; f.sgtitle = ''; delete f.sgtitleMode;
  touch(f);
}

// ---- eixos ----------------------------------------------------------------------------------------------

function defaultAxes(cell) {
  return {
    cell, title: '', xlabel: '', ylabel: '', xscale: 'linear', yscale: 'linear', xlim: null, ylim: null,
    grid: { x: true, y: true, minor: false }, equal: false, tight: false, barmode: 'group', hold: false,
    legend: { show: false, labels: null, location: 'best' }, traces: [], texts: [], nextColor: 0,
    // eixos y duplos (yyaxis): `yside` é o lado ativo; `yright` guarda as propriedades do lado direito (null = sem eixo direito).
    // `polar`: eixos polares (polarplot); xlabel/ylabel/limites/escalas não se aplicam.
    yside: 'left', yright: null, polar: false,
    // eixos 3-D (plot3, scatter3, surf, mesh): `dim3` é decidido pela primeira série; `view` {az, el} em graus (null = padrão do MATLAB:
    // az -37,5 e el 30; view(2) = 0, 90); `colormap` e `colorbar` valem para surf/mesh/scatter3 com cor por valor.
    dim3: false, zlabel: '', zlim: null, view: null, colormap: 'parula', colorbar: false,
    // o script definiu explicitamente xlabel/ylabel/zlabel/legend (desliga o rótulo automático daquele item; ver autoLabels)
    explicit: { x: false, y: false, z: false, legend: false },
  };
}
const FULL = { m: 1, n: 1, r0: 0, c0: 0, r1: 0, c1: 0 };
const rectOf = (c) => [c.c0 / c.n, c.r0 / c.m, (c.c1 + 1) / c.n, (c.r1 + 1) / c.m];
const overlaps = (a, b) => { const A = rectOf(a); const B = rectOf(b); const e = 1e-9; return A[0] < B[2] - e && B[0] < A[2] - e && A[1] < B[3] - e && B[1] < A[3] - e; };
const sameCell = (a, b) => { const A = rectOf(a); const B = rectOf(b); return A.every((v, i) => Math.abs(v - B[i]) < 1e-9); };

/** Eixos atuais (cria figura e eixos se preciso). */
export function curAxes() {
  const f = curFig();
  if (f.cur < 0 || !f.axes[f.cur]) { f.axes.push(defaultAxes({ ...FULL })); f.cur = f.axes.length - 1; touch(f); }
  return f.axes[f.cur];
}

/** subplot(m, n, p): p escalar ou vetor de posições (por linha, a partir de 1). Reativa eixos iguais; remove os que se sobrepõem. */
export function subplot(m, n, p) {
  const ints = [m, n, ...p];
  if (!ints.every((v) => Number.isInteger(v) && v >= 1)) bad('subplot', 'm, n e p devem ser inteiros positivos.');
  if (p.some((v) => v > m * n)) bad('subplot', `p deve estar entre 1 e m*n (${m * n}).`);
  const cells = p.map((v) => [Math.floor((v - 1) / n), (v - 1) % n]);
  const cell = {
    m, n, r0: Math.min(...cells.map((c) => c[0])), c0: Math.min(...cells.map((c) => c[1])),
    r1: Math.max(...cells.map((c) => c[0])), c1: Math.max(...cells.map((c) => c[1])),
  };
  const f = curFig();
  const found = f.axes.findIndex((a) => sameCell(a.cell, cell));
  if (found >= 0) f.cur = found;
  else {
    f.axes = f.axes.filter((a) => !overlaps(a.cell, cell));
    if (f.axes.length >= FIGURE_LIMITS.maxAxes) fail('figureLimit', { what: 'eixos por figura', limit: FIGURE_LIMITS.maxAxes });
    f.axes.push(defaultAxes(cell));
    f.cur = f.axes.length - 1;
  }
  touch(f);
}

function mutate(fn) { const a = curAxes(); fn(a); touch(curFig()); return a; }

const labelMode=(a,key,mode)=>{if(mode&&mode!=='auto')a[key+'Mode']=mode;else delete a[key+'Mode'];};
export const setTitle = (s,mode) => mutate((a) => { a.title = s; labelMode(a,'title',mode); });
export const setXLabel = (s,mode) => mutate((a) => { a.xlabel = s; labelMode(a,'xlabel',mode); a.explicit.x = true; });
export const setYLabel = (s,mode) => mutate((a) => { if (a.yside === 'right' && a.yright) {a.yright.ylabel = s;labelMode(a.yright,'ylabel',mode);} else { a.ylabel = s; labelMode(a,'ylabel',mode); a.explicit.y = true; } });
export const setSgtitle = (s,mode) => { const f = curFig(); f.sgtitle = s; labelMode(f,'sgtitle',mode); touch(f); };
export const setScale = (xs, ys) => mutate((a) => { if (xs) a.xscale = xs; if (ys) { if (a.yside === 'right' && a.yright) a.yright.yscale = ys; else a.yscale = ys; } });
export const setXLim = (v) => mutate((a) => { a.xlim = v; if (v) a.tight = false; });
export const setZLabel = (s,mode) => mutate((a) => { a.zlabel = s; labelMode(a,'zlabel',mode); a.explicit.z = true; });
export const setZLim = (v) => mutate((a) => { a.zlim = v; if (v) a.tight = false; });
/** view(az, el) em graus; `null` volta ao padrão. */
export const setView = (az, el) => mutate((a) => { a.view = az === null ? null : { az, el }; });
export const setColorbar = (on) => mutate((a) => { a.colorbar = on; });
export const COLORMAPS = ['parula', 'jet', 'gray', 'viridis'];
export const setColormap = (name) => mutate((a) => { a.colormap = name; });
/** shading('flat'|'interp'|'faceted'): bordas das superfícies dos eixos atuais (flat e interp sem bordas; faceted, bordas pretas). */
export const setShading = (mode) => mutate((a) => { for (const t of a.traces) if (t.kind === 'surf') t.edgeColor = mode === 'faceted' ? '#000000' : 'none'; });
export const setYLim = (v) => mutate((a) => { if (a.yside === 'right' && a.yright) a.yright.ylim = v; else a.ylim = v; if (v) a.tight = false; });
export const setEqual = (on) => mutate((a) => { a.equal = on; });
export const setTight = (on) => mutate((a) => { a.tight = on; if (on) { a.xlim = null; a.ylim = null; a.zlim = null; if (a.yright) a.yright.ylim = null; } });
export function axisAuto() { mutate((a) => { a.xlim = null; a.ylim = null; a.zlim = null; if (a.yright) a.yright.ylim = null; a.equal = false; a.tight = false; }); }
/** yyaxis('left'|'right'): torna o lado ativo; o direito é criado (vazio) na primeira vez. */
export function setYSide(side) {
  mutate((a) => {
    if (a.polar) fail('badArgument', { name: 'yyaxis', detail: 'eixos polares não têm eixos y duplos.' });
    if (side === 'right' && !a.yright) a.yright = { ylabel: '', yscale: 'linear', ylim: null };
    a.yside = side;
  });
}
export function setGrid(mode) { // 'on' | 'off' | 'minor' | 'toggle'
  mutate((a) => {
    const on = mode === 'toggle' ? !(a.grid.x || a.grid.y) : mode !== 'off';
    a.gridExplicit = true;
    a.grid = { x: on, y: on, minor: mode === 'minor' ? true : mode === 'on' ? a.grid.minor : false };
  });
}
export function setHold(mode) { mutate((a) => { a.hold = mode === 'toggle' ? !a.hold : mode === 'on'; }); }
/** hold off em todos os eixos da figura atual (fim de um gráfico automático). */
export function releaseHold() { const f = curFig(); for (const a of f.axes) a.hold = false; touch(f); }
/** hold ligado nos eixos atuais? (gráficos automáticos acumulam em vez de substituir; ver figures-auto.js) */
export function isHold() { const f = current !== 0 ? figs.get(current) : null; const a = f && f.cur >= 0 ? f.axes[f.cur] : null; return !!(a && a.hold); }
/** Liga ou desliga hold em todos os eixos da figura atual (fim de um gráfico automático sob hold('on')). */
export function setHoldAll(on) { const f = current !== 0 ? figs.get(current) : null; if (!f) return; for (const a of f.axes) a.hold = !!on; touch(f); }
export function cla() { mutate((a) => { for(const key of ['titleMode','xlabelMode','ylabelMode','zlabelMode','gridExplicit'])delete a[key]; Object.assign(a, defaultAxes(a.cell)); }); }
export function addText(x, y, text, mode) { mutate((a) => { if (a.texts.length >= 200) fail('figureLimit', { what: 'textos por eixos', limit: 200 }); a.texts.push({ x, y, text, ...(mode&&mode!=='auto'?{mode}:{}) }); }); }

export const LEGEND_LOCATIONS = ['best', 'north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest'];
/** legend: labels (array de textos) opcional; show true/false; location opcional. */
export function setLegend({ labels, show, location, mode }) {
  mutate((a) => {
    if (labels || show !== undefined) a.explicit.legend = true;
    if (labels) { labels.forEach((s, i) => { if (a.traces[i]) {a.traces[i].name = s;delete a.traces[i].nameMode;} }); a.legend.labels = labels.slice(); a.legend.show = true; }
    if (show !== undefined) a.legend.show = show;
    if (location) a.legend.location = location;
    if(mode!==undefined||labels)labelMode(a.legend,'text',mode);
  });
}

// ---- séries ----------------------------------------------------------------------------------------------

/** Reduz uma linha acima de maxTracePoints preservando o envelope (mínimo e máximo de cada faixa, mais NaN). */
export function decimate(x, y, maxPts = FIGURE_LIMITS.maxTracePoints, indices = null) {
  const n = y.length;
  if (n <= maxPts) return { x, y, decimated: 0 };
  const buckets = Math.floor(maxPts / 2);
  const size = n / buckets;
  const ox = [x[0]]; const oy = [y[0]];
  if (indices) indices.push(0);
  for (let b = 0; b < buckets; b++) {
    const lo = Math.max(1, Math.floor(b * size)); const hi = Math.min(n - 1, Math.floor((b + 1) * size));
    let imin = -1; let imax = -1; let nan = -1;
    for (let i = lo; i < hi; i++) {
      const v = y[i];
      if (Number.isNaN(v)) { if (nan < 0) nan = i; continue; }
      if (imin < 0 || v < y[imin]) imin = i;
      if (imax < 0 || v > y[imax]) imax = i;
    }
    const keep = [imin, imax, nan].filter((i) => i >= 0).sort((p, q) => p - q);
    for (const i of keep.filter((v, k) => k === 0 || v !== keep[k - 1])) { ox.push(x[i]); oy.push(y[i]); if (indices) indices.push(i); }
  }
  ox.push(x[n - 1]); oy.push(y[n - 1]);
  if (indices) indices.push(n - 1);
  return { x: ox, y: oy, decimated: n };
}

const DECIMABLE = new Set(['line', 'stairs', 'area', 'scatter', 'polar']);

const pointCount = (tr) => (tr.kind === 'contour' ? tr.x.length * tr.y.length : tr.y.length);
function figurePoints(fig) { let t = 0; for (const a of fig.axes) for (const tr of a.traces) t += pointCount(tr); return t; }

/** Início de um comando de gráfico: sem hold e com séries, substitui o conteúdo e restaura as propriedades dos eixos. */
export function beginPlot() {
  const ax = curAxes();
  if (ax.hold || ax.traces.length === 0) return;
  if (!ax.yright) { const cell=ax.cell; for(const key of ['titleMode','xlabelMode','ylabelMode','zlabelMode','gridExplicit'])delete ax[key]; Object.assign(ax, defaultAxes(cell)); return; }
  // eixos y duplos: só o lado ativo é substituído (com as suas propriedades de y); título, x e o outro lado ficam
  const right = ax.yside === 'right';
  if (!ax.traces.some((t) => (t.yside === 'right') === right)) return;
  ax.traces = ax.traces.filter((t) => (t.yside === 'right') !== right);
  if (right) ax.yright = { ylabel: '', yscale: 'linear', ylim: null }; else { ax.ylabel = ''; delete ax.ylabelMode; ax.yscale = 'linear'; ax.ylim = null; }
  ax.nextColor = ax.traces.reduce((m, t) => (t.colorIndex === null ? m : Math.max(m, t.colorIndex + 1)), 0);
  ax.legend.labels = null;
}

/**
 * Acrescenta uma série aos eixos atuais. t = {kind, x, y, name, color, lineStyle, lineWidth, marker, markerSize, markerFace,
 * markerEdge, filled, sizes, baseline, barWidth, shape, dataTips:[{label, unit?, values}]}. Ordem de cores, decimação e limites.
 */
export function addSeries(t) {
  const fig = curFig();
  const ax = curAxes();
  if (ax.traces.length >= FIGURE_LIMITS.maxTraces) fail('figureLimit', { what: 'séries por eixos', limit: FIGURE_LIMITS.maxTraces });
  const isPolar = t.kind === 'polar';
  if (ax.dim3 && ax.traces.length) fail('badArgument', { name: t.kind, detail: 'eixos 3-D e 2-D não podem ser misturados (use hold("off") ou outros eixos).' });
  if (ax.traces.length === 0) { ax.dim3 = false; ax.polar = isPolar; if (isPolar) ax.grid = { x: true, y: true, minor: false }; } else if (ax.polar !== isPolar) fail('badArgument', { name: isPolar ? 'polarplot' : t.kind, detail: 'eixos polares e cartesianos não podem ser misturados (use hold("off") ou outros eixos).' });
  if ((isPolar || t.kind === 'contour') && ax.yside === 'right') fail('badArgument', { name: isPolar ? 'polarplot' : t.kind, detail: 'este gráfico não pode usar o eixo y direito (yyaxis).' });
  let { x, y } = t;
  let dataTips = t.dataTips ?? null;
  if (dataTips !== null && (!Array.isArray(dataTips) || dataTips.length > 16 || dataTips.some((d) =>
    !d || typeof d.label !== 'string' || (d.unit !== undefined && typeof d.unit !== 'string') ||
    !Array.isArray(d.values) || d.values.length !== y.length ||
    d.values.some((v) => typeof v !== 'number' && typeof v !== 'string')))) bad(t.kind, 'metadados por ponto inválidos.');
  let decimated = 0;
  if (t.kind === 'contour') {
    if (x.length * y.length > FIGURE_LIMITS.maxContourCells) fail('figureLimit', { what: 'células em contour', limit: FIGURE_LIMITS.maxContourCells });
  } else if (y.length > FIGURE_LIMITS.maxTracePoints) {
    if (!DECIMABLE.has(t.kind)) {
      if (y.length > FIGURE_LIMITS.maxBarPoints) fail('figureLimit', { what: `pontos em ${t.kind}`, limit: FIGURE_LIMITS.maxBarPoints });
    } else if (t.kind === 'scatter') {
      const step = Math.ceil(y.length / FIGURE_LIMITS.maxTracePoints);
      x = x.filter((_, i) => i % step === 0); y = y.filter((_, i) => i % step === 0);
      if (dataTips) dataTips = dataTips.map((d) => ({ ...d, values: d.values.filter((_, i) => i % step === 0) }));
      if (t.cvalues) t = { ...t, cvalues: t.cvalues.filter((_, i) => i % step === 0) };
      if (t.pointColors) t = { ...t, pointColors: t.pointColors.filter((_, i) => i % step === 0) };
      decimated = t.y.length;
    } else {
      const indices = [];
      ({ x, y, decimated } = decimate(x, y, FIGURE_LIMITS.maxTracePoints, indices));
      if (dataTips) dataTips = dataTips.map((d) => ({ ...d, values: indices.map((i) => d.values[i]) }));
    }
  } else if (!DECIMABLE.has(t.kind) && y.length > FIGURE_LIMITS.maxBarPoints) fail('figureLimit', { what: `pontos em ${t.kind}`, limit: FIGURE_LIMITS.maxBarPoints });
  if (figurePoints(fig) + (t.kind === 'contour' ? x.length * y.length : y.length) > FIGURE_LIMITS.maxFigurePoints) fail('figureLimit', { what: 'pontos por figura', limit: FIGURE_LIMITS.maxFigurePoints });
  if (decimated) emitWarning(`série com ${decimated} pontos reduzida a ${y.length} para o gráfico (os valores do workspace não mudam).`, 'Graphics:decimated', { decimated, kept: y.length });
  const explicit = typeof t.color === 'string';
  const tr = {
    kind: t.kind, x, y, dataTips, name: t.name || '', ...(t.nameMode?{nameMode:t.nameMode}:{}), styleIndex:ax.nextColor, lineStyleExplicit:t.lineStyle!==undefined, lineWidthExplicit:t.lineWidth!==undefined, markerSizeExplicit:t.markerSize!==undefined, color: explicit ? t.color : null, colorIndex: explicit ? null : ax.nextColor % PALETTE_SIZE,
    lineStyle: t.lineStyle ?? '-', lineWidth: t.lineWidth ?? 1, marker: t.marker ?? 'none', markerSize: t.markerSize ?? 6,
    markerFace: t.markerFace ?? null, markerEdge: t.markerEdge ?? null, filled: !!t.filled, sizes: t.sizes ?? null,
    baseline: t.baseline ?? 0, barWidth: t.barWidth ?? null, shape: t.shape ?? null, decimated,
    // novos tipos: errorbar (errNeg/errPos), contour (z em linhas, levels, filled), fill/histogram (faceAlpha, edge), yyaxis (yside)
    errNeg: t.errNeg ?? null, errPos: t.errPos ?? null, z: t.z ?? null, levels: t.levels ?? null, faceAlpha: t.faceAlpha ?? null, edge: t.edge ?? null,
    yside: ax.yside === 'right' ? 'right' : 'left',
    // scatter com cor por valor (cvalues + cmin/cmax, mapa de cores na página) ou por ponto (pointColors, '#rrggbb'); noLegend: fora da legenda
    cvalues: t.cvalues ?? null, cmin: t.cmin ?? null, cmax: t.cmax ?? null, pointColors: t.pointColors ?? null, noLegend: !!t.noLegend,
    xName: t.xName ?? null, yName: t.yName ?? null, xShape:t.xShape, yShape:t.yShape, // nomes simples dos argumentos (rótulos automáticos; ver autoLabels)
  };
  if (!explicit && t.kind !== 'contour') ax.nextColor += 1; // contour usa a escala de cores, não a ordem de cores
  ax.traces.push(tr);
  touch(fig);
  return tr;
}

/**
 * Série 3-D (plot3, scatter3, surf, mesh). `t.kind`: 'line3' | 'scatter3' | 'surf' | 'mesh'; `t.x/y/z` são arrays planos de mesmo tamanho
 * (surf/mesh: por linhas, com `rows` e `cols`); linhas e dispersão acima de maxTracePoints são subamostradas por passo (com aviso).
 * Campos além dos 2-D: zName, rows, cols, cvals (cor por valor), crgb (cor por ponto), faceColor, edgeColor, faceAlpha.
 */
export function addSeries3(t) {
  const fig = curFig();
  const ax = curAxes();
  if (ax.traces.length >= FIGURE_LIMITS.maxTraces) fail('figureLimit', { what: 'séries por eixos', limit: FIGURE_LIMITS.maxTraces });
  if (ax.traces.length && !ax.dim3) fail('badArgument', { name: t.fname, detail: 'eixos 3-D e 2-D não podem ser misturados (use hold("off") ou outros eixos).' });
  if (ax.yside === 'right') fail('badArgument', { name: t.fname, detail: 'este gráfico não pode usar o eixo y direito (yyaxis).' });
  let { x, y, z } = t;
  let { cvals, crgb, sizes } = t;
  let decimated = 0;
  const grid = t.kind === 'surf' || t.kind === 'mesh';
  if (!grid && y.length > FIGURE_LIMITS.maxTracePoints) {
    const step = Math.ceil(y.length / FIGURE_LIMITS.maxTracePoints);
    const n0 = y.length;
    const keep = (_, i) => i % step === 0 || i === n0 - 1;
    decimated = n0;
    x = x.filter(keep); y = y.filter(keep); z = z.filter(keep);
    if (cvals) cvals = cvals.filter(keep);
    if (crgb) crgb = crgb.filter(keep);
    if (sizes) sizes = sizes.filter(keep);
  } else if (grid) decimated = t.decimated || 0;
  if (figurePoints(fig) + y.length > FIGURE_LIMITS.maxFigurePoints) fail('figureLimit', { what: 'pontos por figura', limit: FIGURE_LIMITS.maxFigurePoints });
  if (decimated && !grid) emitWarning(`série com ${decimated} pontos reduzida a ${y.length} para o gráfico (os valores do workspace não mudam).`, 'Graphics:decimated', { decimated, kept: y.length });
  const explicit = typeof t.color === 'string';
  const colored = t.kind === 'line3' || (t.kind === 'scatter3' && !cvals && !crgb);
  ax.dim3 = true;
  const tr = {
    kind: t.kind, x, y, z, name: t.name || '', ...(t.nameMode?{nameMode:t.nameMode}:{}), styleIndex:ax.nextColor, lineStyleExplicit:t.lineStyle!==undefined, lineWidthExplicit:t.lineWidth!==undefined, markerSizeExplicit:t.markerSize!==undefined, color: explicit ? t.color : null, colorIndex: explicit || !colored ? null : ax.nextColor % PALETTE_SIZE,
    lineStyle: t.lineStyle ?? '-', lineWidth: t.lineWidth ?? (grid ? 0.5 : 1), marker: t.marker ?? 'none', markerSize: t.markerSize ?? 6,
    markerFace: t.markerFace ?? null, markerEdge: t.markerEdge ?? null, filled: !!t.filled, sizes: sizes ?? null,
    rows: t.rows ?? 0, cols: t.cols ?? 0, cvals: cvals ?? null, crgb: crgb ?? null,
    faceColor: t.faceColor ?? (grid ? 'flat' : null), edgeColor: t.edgeColor ?? (grid ? '#000000' : null), faceAlpha: t.faceAlpha ?? 1,
    decimated, yside: 'left', xName: t.xName ?? null, yName: t.yName ?? null, zName: t.zName ?? null, zShape:t.zShape,
  };
  if (!explicit && colored) ax.nextColor += 1;
  ax.traces.push(tr);
  touch(fig);
  return tr;
}
