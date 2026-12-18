// Gráficos automáticos (fase 7): funções do registro que, no MATLAB, desenham quando chamadas SEM argumentos de saída
// (bode, step, impulse, lsim, initial, margin, nyquist, nichols, pzmap, rlocus, freqz, hist). `drawAuto(nome, args)` calcula os dados
// com a própria função do registro e desenha por figures.js. Chamado por rt.callStmt (translate/support.js).
// Estilo MATLAB: títulos e rótulos em inglês (como o MATLAB); a interface da página é que é traduzida.

import { poleCharacteristics } from '../../core/analysis.js';
import { fail } from './errors.js';
import { lookup, callFunction } from './registry.js';
import { toMatrix, rowVector } from './value.js';
import * as F from './figures.js';
import { parseLineSpec } from './fn-graphics.js';
import { computeSpectrum, computeThd } from './fn-analysis.js';
import { writeOutput } from './io.js';

const col = (v) => { const M = toMatrix(v); return Array.from(M.re); };
const colIm = (v) => { const M = toMatrix(v); return M.im ? Array.from(M.im) : new Array(M.re.length).fill(0); };
const db = (a) => a.map((m) => 20 * Math.log10(m));

function unwrapDeg(ph) {
  const out = []; let off = 0;
  for (let i = 0; i < ph.length; i++) {
    if (i > 0) { const d = ph[i] - ph[i - 1]; if (d > 180) off -= 360 * Math.ceil((d - 180) / 360); else if (d < -180) off += 360 * Math.ceil((-d - 180) / 360); }
    out.push(ph[i] + off);
  }
  return out;
}

const line = (x, y, o = {}) => F.addSeries({ kind: 'line', x, y, ...o });
function frame(title, xl, yl) { F.setTitle(title); F.setXLabel(xl); F.setYLabel(yl); F.setGrid('on'); }

// hold: com hold('on') nos eixos atuais, o gráfico automático ACUMULA (como o MATLAB); sem hold, substitui a figura atual (clf).
let held = false;
/** Nova figura-padrão do MATLAB: usa a figura atual e a substitui (hold off); sob hold('on') mantém o conteúdo. */
function fresh() { if (!held) F.clf(); F.setHold('on'); }
const sub = (m, n, p) => { F.subplot(m, n, [p]); F.setHold('on'); };

const isSysValue = (v) => v !== null && typeof v === 'object' && v.type === 'sys';

/**
 * Separa os argumentos de bode(G1, 'r', G2, ..., w): sistemas (cada um com LineSpec opcional logo depois) e os demais argumentos
 * (w, t, Tfinal, u...) que vão a TODOS os sistemas. `names[i]` é o nome simples do argumento i (tradutor) ou null.
 */
function splitSystems(name, args, names) {
  const systems = []; const extra = [];
  args.forEach((a, i) => {
    const last = systems[systems.length - 1];
    if (isSysValue(a)) {
      if (extra.length) fail('badArgument', { name, detail: 'os sistemas devem vir antes de w, t ou Tfinal.' });
      systems.push({ sys: a, name: (names && names[i]) || null, spec: null });
    } else if (typeof a === 'string' && last && !last.spec && !extra.length) {
      const spec = parseLineSpec(a);
      if (!spec) fail('badArgument', { name, detail: `'${a}' não é uma especificação de linha (LineSpec) válida.` });
      last.spec = spec;
    } else extra.push(a);
  });
  if (systems.length === 0) { callFunction(name, args, 1); fail('badArgument', { name, detail: 'faltou o sistema.' }); } // o erro da função (sysExpected...)
  return { systems, extra };
}

/** Opções de série de um sistema: nome (legenda) e LineSpec. Com um só sistema e sem hold não há nome (como antes). */
function sysOpts(systems, k, base, withName = true) {
  const s = systems[k];
  const o = {};
  if (withName && (systems.length > 1 || held)) o.name = s.name || `G${base + k + 1}`;
  if (s.spec) { if (s.spec.color) o.color = s.spec.color; if (s.spec.lineStyle) o.lineStyle = s.spec.lineStyle; if (s.spec.marker) { o.marker = s.spec.marker; } }
  return o;
}
/** Sob hold, séries anteriores sem nome (gráfico feito antes do hold) ganham G1, G2... para a legenda automática. */
function nameOld() {
  const tr = F.curAxes().traces;
  if (held && tr.length && tr.every((t) => !t.name)) tr.forEach((t, i) => { t.name = `G${i + 1}`; });
}
const baseCount = () => (held ? F.curAxes().traces.length : 0);

/**
 * Vários sistemas contínuos sem w: uma grade de frequências comum, do menor ao maior limite das grades automáticas de cada um (20 pontos por
 * década, como a grade de bode), para que todas as curvas cubram a mesma faixa (como o MATLAB). Com w dado, discreto ou um só sistema: [] (cada um usa a sua).
 */
function commonOmega(fname, systems, extra) {
  if (systems.length < 2 || extra.length || systems.some((s) => s.sys.Ts > 0)) return [];
  // união das grades automáticas de cada sistema (mantém a resolução em torno de ressonâncias, onde a fase muda ~180° entre amostras
  // vizinhas e o desenrolar da fase erraria numa grade uniforme); todas as curvas passam a cobrir a mesma faixa
  const all = [];
  for (const s of systems) all.push(...col(callFunction('bode', [s.sys], 3)[2]));
  all.sort((p, q) => p - q);
  const w = all.filter((v, i) => i === 0 || v > all[i - 1] * (1 + 1e-12));
  return w.length >= 2 ? [rowVector(w)] : [];
}

function bodeLike(args, name, withMargin, names) {
  if (withMargin) return marginPlot(args);
  const { systems, extra: given } = splitSystems('bode', args, names);
  const extra = [...given, ...commonOmega('bode', systems, given)];
  fresh();
  let base = 0;
  systems.forEach((s, k) => {
    const [mag, ph, w] = callFunction('bode', [s.sys, ...extra], 3);
    const wv = col(w);
    sub(2, 1, 1);
    if (k === 0) { base = baseCount(); nameOld(); }
    line(wv, db(col(mag)), { ...sysOpts(systems, k, base), dataTips: [{ label: 'Linear gain', values: col(mag) }] });
    F.setScale('log', null);
    sub(2, 1, 2);
    line(wv, col(ph), sysOpts(systems, k, base, false));
    F.setScale('log', null);
  });
  sub(2, 1, 1); frame('Bode Diagram', '', 'Magnitude (dB)');
  sub(2, 1, 2); frame('', 'Frequency (rad/s)', 'Phase (deg)');
}

function marginPlot(args) {
  const [mag, ph, w] = callFunction('bode', args.slice(0, 1), 3);
  const [gm, pm, wcg, wcp] = callFunction('margin', args, 4); // margin aceita um só sistema (como o MATLAB): erra antes de desenhar
  fresh();
  const wv = col(w);
  sub(2, 1, 1);
  line(wv, db(col(mag)), { dataTips: [{ label: 'Linear gain', values: col(mag) }] });
  F.setScale('log', null);
  frame('Bode Diagram', '', 'Magnitude (dB)');
  sub(2, 1, 2);
  line(wv, col(ph));
  F.setScale('log', null);
  frame('', 'Frequency (rad/s)', 'Phase (deg)');
  const g = (v) => (typeof v === 'number' ? v : toMatrix(v).re[0]);
  const fmt = (v) => (Number.isFinite(v) ? v.toPrecision(3) : 'Inf');
  sub(2, 1, 1);
  line([wv[0], wv[wv.length - 1]], [0, 0], { color: '#808080', lineStyle: '--' });
  F.setTitle(`Bode Diagram  Gm = ${Number.isFinite(g(gm)) ? fmt(20 * Math.log10(g(gm))) : 'Inf'} dB (at ${fmt(g(wcg))} rad/s), Pm = ${fmt(g(pm))} deg (at ${fmt(g(wcp))} rad/s)`);
  sub(2, 1, 2);
  line([wv[0], wv[wv.length - 1]], [-180, -180], { color: '#808080', lineStyle: '--' });
}

function timeResp(name, args, names) {
  const { systems, extra } = splitSystems(name, args, names);
  fresh();
  nameOld();
  const base = baseCount();
  const title = { step: 'Step Response', impulse: 'Impulse Response', lsim: 'Linear Simulation Results', initial: 'Initial Condition Results' }[name];
  systems.forEach((s, k) => {
    const [y, t] = callFunction(name, [s.sys, ...extra], 2);
    const discrete = s.sys.Ts > 0;
    const T = toMatrix(y); const tv = col(t);
    const o = sysOpts(systems, k, base);
    for (let j = 0; j < T.cols; j++) {
      const nm = o.name && T.cols > 1 ? { name: `${o.name}(${j + 1})` } : {};
      F.addSeries({ kind: discrete ? 'stairs' : 'line', shape: discrete ? 'hv' : null, x: tv, y: Array.from(T.re.subarray(j * T.rows, (j + 1) * T.rows)), ...o, ...nm });
    }
  });
  frame(title, 'Time (seconds)', 'Amplitude');
}

/** Cor do último traço igual à do anterior (ramo espelhado do Nyquist; polos e zeros do mesmo sistema). */
function sameColorAsPrev() {
  const ax = F.curAxes(); const tr = ax.traces;
  tr[tr.length - 1].colorIndex = tr[tr.length - 2].colorIndex; tr[tr.length - 1].color = tr[tr.length - 2].color;
  if (tr[tr.length - 1].colorIndex !== null) ax.nextColor -= 1;
}

function nyquist(args, names) {
  const { systems, extra: given } = splitSystems('nyquist', args, names);
  const extra = [...given, ...commonOmega('nyquist', systems, given)];
  fresh();
  const multi = systems.length > 1 || held;
  const base = held ? F.curAxes().traces.filter((t) => t.lineStyle !== '--' && t.marker !== '+').length : 0;
  systems.forEach((s, k) => {
    const [re, im, w] = callFunction('nyquist', [s.sys, ...extra], 3);
    const x = col(re); const y = col(im);
    const o = sysOpts(systems, k, base);
    // um só sistema: legenda ω > 0, ω < 0, -1 (como antes); vários: uma entrada por sistema (o ramo ω < 0 e o ponto -1 ficam fora da legenda)
    line(x, y, { ...(multi ? o : { ...o, name: 'ω > 0' }), dataTips: [{ label: 'ω', unit: 'rad/s', values: col(w) }] });
    F.addSeries({ kind: 'line', x: x.slice().reverse(), y: y.map((v) => -v).reverse(), dataTips: [{ label: 'ω', unit: 'rad/s', values: col(w).map((v) => -v).reverse() }], lineStyle: '--', name: multi ? o.name : 'ω < 0', ...(multi ? { noLegend: true } : {}), ...(o.color ? { color: o.color } : {}) });
    sameColorAsPrev();
  });
  if (!F.curAxes().traces.some((t) => t.marker === '+' && t.name === '-1')) {
    F.addSeries({ kind: 'line', x: [-1], y: [0], marker: '+', lineStyle: 'none', color: '#ff0000', markerSize: 9, name: '-1', ...(multi ? { noLegend: true } : {}) });
  }
  frame('Nyquist Diagram', 'Real Axis', 'Imaginary Axis');
}

function nichols(args, names) {
  const { systems, extra: given } = splitSystems('nichols', args, names);
  const extra = [...given, ...commonOmega('nichols', systems, given)];
  fresh();
  nameOld();
  const base = baseCount();
  systems.forEach((s, k) => {
    const [mag, ph, w] = callFunction('nichols', [s.sys, ...extra], 3);
    line(unwrapDeg(col(ph)), db(col(mag)), { ...sysOpts(systems, k, base), dataTips: [{ label: 'ω', unit: 'rad/s', values: col(w) }] });
  });
  frame('Nichols Chart', 'Open-Loop Phase (deg)', 'Open-Loop Gain (dB)');
}

/** Polos (x) e zeros (o). Um sistema: azul fixo, "poles"/"zeros"; vários: uma cor por sistema (da paleta ou da LineSpec) e uma entrada de legenda. */
function markers(p, z, o = null) {
  const own = o && o.color ? { color: o.color } : o ? {} : { color: '#1264a2' };
  const nm = o ? o.name : null;
  if (p.x.length) F.addSeries({ kind: 'line', x: p.x, y: p.y, marker: 'x', lineStyle: 'none', markerSize: 8, name: nm || 'poles', ...own, ...(o ? {} : { markerEdge: '#1264a2' }) });
  if (z.x.length) {
    F.addSeries({ kind: 'line', x: z.x, y: z.y, marker: 'o', lineStyle: 'none', markerSize: 8, name: nm || 'zeros', markerFace: 'none', ...own, ...(nm ? { noLegend: true } : {}) });
    if (o && !own.color && p.x.length) sameColorAsPrev();
  }
}
const cplx = (v) => ({ x: col(v), y: colIm(v) });

function pzmap(args, names) {
  const { systems } = splitSystems('pzmap', args, names);
  fresh();
  const multi = systems.length > 1 || held;
  const base = held ? F.curAxes().traces.filter((t) => t.marker === 'x').length : 0;
  systems.forEach((s, k) => {
    const [p, z] = callFunction('pzmap', [s.sys], 2);
    const o = sysOpts(systems, k, base);
    markers(cplx(p), cplx(z), multi ? o : null);
  });
  frame('Pole-Zero Map', 'Real Axis', 'Imaginary Axis');
}

function rlocus(args) {
  const [r, gains] = callFunction('rlocus', args, 2);
  const [p, z] = callFunction('pzmap', [args[0]], 2);
  fresh();
  const R = toMatrix(r);
  const kv = col(gains);
  for (let i = 0; i < R.rows; i++) {
    const x = []; const y = [];
    for (let j = 0; j < R.cols; j++) { x.push(R.re[j * R.rows + i]); y.push(R.im ? R.im[j * R.rows + i] : 0); }
    const modes = x.map((re, j) => poleCharacteristics(re, y[j], args[0].Ts > 0 ? args[0].Ts : 0));
    F.addSeries({ kind: 'line', x, y, color: '#1264a2', dataTips: [
      { label: 'K', values: kv },
      { label: 'ζ', values: modes.map((m) => Number.isFinite(m.zeta) ? m.zeta : 'undefined') },
      { label: 'ωₙ', unit: 'rad/s', values: modes.map((m) => Number.isFinite(m.wn) ? m.wn : 'undefined') },
      { label: 'τ', unit: 's', values: modes.map((m) => m.tau ?? m.status) },
      { label: 'Overshoot (2nd order)', unit: '%', values: modes.map((m) => m.overshoot ?? 'not applicable') },
    ] });
  }
  markers(cplx(p), cplx(z));
  frame('Root Locus', 'Real Axis', 'Imaginary Axis');
}

function freqz(args) {
  const [h, w] = callFunction('freqz', args, 2);
  fresh();
  const hv = toMatrix(h); const wv = col(w).map((v) => v / Math.PI);
  const mag = []; const ph = [];
  for (let i = 0; i < hv.re.length; i++) { const im = hv.im ? hv.im[i] : 0; mag.push(20 * Math.log10(Math.hypot(hv.re[i], im))); ph.push((Math.atan2(im, hv.re[i]) * 180) / Math.PI); }
  sub(2, 1, 1);
  line(wv, mag); frame('', 'Normalized Frequency (×π rad/sample)', 'Magnitude (dB)');
  sub(2, 1, 2);
  line(wv, unwrapDeg(ph)); frame('', 'Normalized Frequency (×π rad/sample)', 'Phase (degrees)');
}

function hist(args) {
  const [counts, centers] = callFunction('hist', args, 2);
  fresh();
  const c = col(centers); const n = col(counts);
  const width = c.length > 1 ? c[1] - c[0] : 1;
  F.addSeries({ kind: 'bar', x: c, y: n, barWidth: width });
  F.setGrid('off');
}

const fmtHz = (v) => `${Number(v.toPrecision(5))} Hz`;

function fftplot(args) {
  const r = computeSpectrum('fftplot', args);
  fresh();
  let f = r.f; let A = r.A;
  if (r.scale === 'log') { f = f.slice(1); A = A.slice(1); } // o bin f = 0 não existe em escala log
  line(f, A, { color: '#1264a2' });
  if (r.scale === 'log') F.setScale('log', null);
  F.setTitle(`Single-Sided Amplitude Spectrum (${r.window} window, Δf = ${fmtHz(r.df)}, fs/2 = ${fmtHz(r.fs / 2)}, DC = ${Number(r.dc.toPrecision(5))})`);
  F.setXLabel('Frequency (Hz)'); F.setYLabel('Amplitude'); F.setGrid('on');
}

function thdDraw(args) {
  const r = computeThd('thd', args);
  fresh();
  const order = r.A.map((_, i) => i + 1);
  F.addSeries({ kind: 'bar', x: order, y: r.A, barWidth: 0.6 });
  F.setTitle(`Harmonics of ${fmtHz(r.f1)} (${r.periods} period${r.periods > 1 ? 's' : ''}): THD = ${Number(r.thd.toPrecision(5))} %`);
  F.setXLabel('Harmonic order'); F.setYLabel('Amplitude'); F.setGrid('on');
  const rows = r.A.map((a, i) => `${String(i + 1).padStart(6)}  ${fmtHz((i + 1) * r.f1).padStart(14)}  ${a.toPrecision(6).padStart(12)}  ${(r.A[0] > 0 ? (100 * a) / r.A[0] : NaN).toPrecision(5).padStart(11)}`);
  writeOutput(`THD = ${r.thd.toPrecision(6)} %   (DC = ${r.dc.toPrecision(6)})\n order       frequency     amplitude   % of fund.\n${rows.join('\n')}\n`);
}

const DRAWERS = {
  bode: (a, n) => bodeLike(a, 'bode', false, n), margin: (a) => bodeLike(a, 'margin', true),
  step: (a, n) => timeResp('step', a, n), impulse: (a, n) => timeResp('impulse', a, n), lsim: (a, n) => timeResp('lsim', a, n), initial: (a, n) => timeResp('initial', a, n),
  nyquist, nichols, pzmap, rlocus, freqz, hist, fftplot, thd: thdDraw,
};

/** Desenha o gráfico da função `name` chamada como instrução. */
export function drawAuto(name, args, names) {
  const e = lookup(name);
  const d = e && DRAWERS[e.name];
  if (!d) return fail('graphicsNotAvailable', { name, hint: e && e.plotsWithoutOutput ? e.plotsWithoutOutput : '' });
  held = F.isHold();
  try { d(args, names); } finally { F.setHoldAll(held); }
}
export const AUTO_DRAWN = Object.freeze(Object.keys(DRAWERS));
