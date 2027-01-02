// IEEE 13 barras no fluxo trifásico desequilibrado do FastSim (motor puro), contra o OpenDSS com os mesmos dados.
// Dados: IEEE13Nodeckt.dss (OpenDSS, EPRI, BSD-3). Referência: dss_volts_si.json, gerado por ieee13-opendss.py (taps fixos dos resultados publicados).
// Reguladores: ramo ideal com tap por fase (matriz T). Trecho sem uma fase: a fase ausente tem impedância muito alta e nenhuma carga.
// Uso: node scripts/validacao-distribuicao/ieee13.mjs (TABLE=1 mostra a tabela por nó). tests/sep-ieee13-opendss.test.mjs usa compareIeee13().
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {solveThreePhaseFlow} from '../../assets/js/power-systems/three-phase-flow.js';

export const REG_TAPS = Object.freeze([1.0625, 1.05, 1.06875]);
export const readReference = (path = new URL('./dss_volts_si.json', import.meta.url)) => JSON.parse(readFileSync(path, 'utf8'));
/**
 * Monta o IEEE 13 no motor trifásico puro, resolve e compara as tensões de nó com a saída do OpenDSS.
 * `ref`: tensões do OpenDSS em V ({"bus.fase": [re, im]}); `taps`: tap de cada fase do regulador (padrão: publicados).
 * Devolve {converged, iterations, residual, nodes, maxMag (pu), maxAngDeg, worst, rows}.
 */
export function compareIeee13({ref = readReference(), taps = REG_TAPS} = {}) {
  const Sb = 5e6, VLL = 4160, Vph = VLL / Math.sqrt(3), Zb = VLL * VLL / Sb, W = 2 * Math.PI * 60, MI = 5280;
  const z0 = {re: 0, im: 0}, OPEN = 1e7 / Zb, id = 'abc';
  const mat = (lo) => { const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; lo.forEach((row, i) => row.forEach((v, j) => { m[i][j] = v; m[j][i] = v; })); return m; };
  // matrizes por milha do OpenDSS (triângulo inferior), na ordem das fases da linha
  const LC = {
    601: {r: [[0.3465], [0.1560, 0.3375], [0.1580, 0.1535, 0.3414]], x: [[1.0179], [0.5017, 1.0478], [0.4236, 0.3849, 1.0348]], ph: [0, 1, 2]},
    602: {r: [[0.7526], [0.1580, 0.7475], [0.1560, 0.1535, 0.7436]], x: [[1.1814], [0.4236, 1.1983], [0.5017, 0.3849, 1.2112]], ph: [0, 1, 2]},
    603: {r: [[1.3238], [0.2066, 1.3294]], x: [[1.3569], [0.4591, 1.3471]], ph: [2, 1]},    // fases C, B
    604: {r: [[1.3238], [0.2066, 1.3294]], x: [[1.3569], [0.4591, 1.3471]], ph: [0, 2]},    // A, C (671.1.3)
    605: {r: [[1.3292]], x: [[1.3475]], ph: [2]},
    606: {r: [[0.791721], [0.318476, 0.781649], [0.28345, 0.318476, 0.791721]], x: [[0.438352], [0.0276838, 0.396697], [-0.0184204, 0.0276838, 0.438352]], c: [[383.948], [0, 383.948], [0, 0, 383.948]], ph: [0, 1, 2]},
    607: {r: [[1.3425]], x: [[0.5124]], c: [[236]], ph: [0]},
  };
  function lineBranch(idn, from, to, code, ft) {
    const L = LC[code], n = L.ph.length, k = ft / MI, Z = Array.from({length: 3}, (_, i) => Array.from({length: 3}, (_, j) => (i === j ? {re: OPEN, im: 0} : z0)));
    const Y = Array.from({length: 3}, () => Array.from({length: 3}, () => z0));
    for (let a = 0; a < n; a++) for (let b = 0; b <= a; b++) {
      const i = L.ph[a], j = L.ph[b], zz = {re: L.r[a][b] * k / Zb, im: L.x[a][b] * k / Zb}; Z[i][j] = zz; Z[j][i] = zz;
      if (L.c) { const y = {re: 0, im: W * L.c[a][b] * 1e-9 * k * Zb}; Y[i][j] = y; Y[j][i] = y; }
    }
    // as entradas da fase ausente são só a diagonal grande; as fases presentes ficam acopladas entre si
    return {id: idn, from, to, z: Z, ...(L.c ? {yShunt: Y} : {})};
  }
  const tapT = (t) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? {re: 1 / t[i], im: 0} : z0)));
  const diag = (x) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? x : z0)));
  // cargas: p, q em pu da base trifásica; v0 é a tensão nominal de fase do dado (kV/√3 ou kV de fase) em pu
  const pu = (kw) => kw * 1e3 / Sb, rel = (kv) => kv * 1e3 / Vph, relLL = (kv) => kv * 1e3 / VLL;
  const Y1 = (id, ph, kw, kvar, kv, zip) => { const p = [0, 0, 0], q = [0, 0, 0]; p[ph] = pu(kw); q[ph] = pu(kvar); return {id, conn: 'Y', p, q, v0: rel(kv), ...(zip ? {zip} : {})}; };
  const ZZ = {p: [1, 0, 0], q: [1, 0, 0]}, II = {p: [0, 1, 0], q: [0, 1, 0]};
  const loads = {
    '632': [], '633': [],
    '634': [],
    '645': [Y1('645', 1, 170, 125, 2.4)],
    '646': [{id: '646', conn: 'delta', p: [0, pu(230), 0], q: [0, pu(132), 0], v0: relLL(4.16), zip: ZZ}],
    '652': [Y1('652', 0, 128, 86, 2.4, ZZ)],
    '611': [Y1('611', 2, 170, 80, 2.4, II), Y1('Cap2', 2, 0, -100, 2.4, ZZ)],
    '670': [Y1('670a', 0, 17, 10, 2.4), Y1('670b', 1, 66, 38, 2.4), Y1('670c', 2, 117, 68, 2.4)],
    '671': [{id: '671', conn: 'delta', p: [pu(385), pu(385), pu(385)], q: [pu(220), pu(220), pu(220)], v0: relLL(4.16)}],
    '692': [{id: '692', conn: 'delta', p: [0, 0, pu(170)], q: [0, 0, pu(151)], v0: relLL(4.16), zip: II}],
    '675': [Y1('675a', 0, 485, 190, 2.4), Y1('675b', 1, 68, 60, 2.4), Y1('675c', 2, 290, 212, 2.4),
      ...[0, 1, 2].map((k) => Y1(`Cap1${k}`, k, 0, -200, 4.16 / Math.sqrt(3), ZZ))],
    '680': [], '684': [], 'rg60': [],
  };
  loads['634'] = [Y1('634a', 0, 160, 110, 0.277), Y1('634b', 1, 120, 90, 0.277), Y1('634c', 2, 120, 90, 0.277)];
  // 634 é o lado de 0,48 kV: a base de tensão dele é 0,48/4,16 da base de média, então a tensão de referência em pu é 0,277/(0,48/√3)
  for (const l of loads['634']) l.v0 = 0.277 * 1e3 / (480 / Math.sqrt(3));
  const buses = Object.entries(loads).map(([n, l]) => ({id: n, type: 'pq', ...(l.length ? {loads: l} : {})}));
  const nodeV = (bus) => [1, 2, 3].map((k) => { const v = ref[`${bus}.${k}`]; return v ? {re: v[0] / Vph, im: v[1] / Vph} : null; });
  const v650 = nodeV('650');
  const vbase = (bus) => (bus === '634' ? 480 / Math.sqrt(3) : Vph);
  buses.unshift({id: 'src', type: 'slack', voltage: v650});
  const reg = taps, zr = {re: 1e-4, im: 1e-4};
  const branches = [
    {id: 'reg', from: 'src', to: 'rg60', z: diag(zr), tap: tapT(reg)},
    lineBranch('650632', 'rg60', '632', 601, 2000), lineBranch('632670', '632', '670', 601, 667), lineBranch('670671', '670', '671', 601, 1333),
    lineBranch('671680', '671', '680', 601, 1000), lineBranch('632633', '632', '633', 602, 500), lineBranch('632645', '632', '645', 603, 500),
    lineBranch('645646', '645', '646', 603, 300), lineBranch('692675', '692', '675', 606, 500), lineBranch('671684', '671', '684', 604, 300),
    lineBranch('684611', '684', '611', 605, 300), lineBranch('684652', '684', '652', 607, 800),
    {id: '671692', from: '671', to: '692', z: diag({re: 1e-4 / Zb, im: 0})},
    // transformador 633-634: 500 kVA, 4,16/0,48 kV, ΔZ = 2·0,55 % + j2 %, em pu da base de 5 MVA
    {id: 'XFM1', from: '633', to: '634', z: diag({re: 0.011 * Sb / 500e3, im: 0.02 * Sb / 500e3})},
  ];
  const net = {buses, branches};
  const r = solveThreePhaseFlow(net);
  let maxMag = 0, maxAng = 0, worst = '', n = 0; const rows = [];
  for (const b of r.buses) {
    if (b.id === 'src') continue;
    const ref3 = nodeV(b.id === 'rg60' ? 'rg60' : b.id);
    for (let k = 0; k < 3; k++) {
      if (!ref3[k]) continue;
      const base = b.id === '634' ? (480 / Math.sqrt(3)) / Vph : 1;     // a referência do OpenDSS está em V; a do motor, em pu da base de cada lado
      const vr = {re: ref3[k].re / base, im: ref3[k].im / base}, v = b.voltage[k];
      const dm = Math.abs(Math.hypot(v.re, v.im) - Math.hypot(vr.re, vr.im)), da = Math.abs(Math.atan2(v.im, v.re) - Math.atan2(vr.im, vr.re)) * 180 / Math.PI;
      rows.push({bus: b.id, ph: 'abc'[k], motor: Math.hypot(v.re, v.im).toFixed(5), opendss: Math.hypot(vr.re, vr.im).toFixed(5), dmag: dm.toExponential(2), dang_deg: da.toFixed(4)});
      n++; if (dm > maxMag) { maxMag = dm; worst = `${b.id}.${'abc'[k]}`; } if (da > maxAng) maxAng = da;
    }
  }
  return {converged: r.converged, iterations: r.iterations, residual: r.residual, nodes: n, maxMag, maxAngDeg: maxAng, worst, rows};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = compareIeee13({ref: readReference(process.env.REF ? new URL(process.env.REF, import.meta.url) : undefined)});
  console.log('convergiu', out.converged, 'iter', out.iterations, 'resíduo', out.residual);
  if (process.env.TABLE) console.table(out.rows);
  console.log(`nós comparados: ${out.nodes}; maior erro de módulo ${out.maxMag.toExponential(2)} pu (${out.worst}); maior erro de ângulo ${out.maxAngDeg.toFixed(4)}°`);
}
