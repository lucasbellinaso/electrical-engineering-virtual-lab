/**
 * Máquinas síncronas de campo externo que controlam a tensão da sua barra no fluxo da Região SEP (docs/SEP-MACHINES.md, "Controle de tensão"): acha a corrente de campo de cada uma por um Newton externo ao
 * fluxo, com a mesma máquina e a mesma rede. Por isso vale em sequência positiva, ABC e 012, no Newton e na varredura. A tensão controlada é a de sequência positiva.
 * @module fastsim/sep-voltage-control
 */
import * as c from '../core/complex.js';

const TOL = 1e-8, MAX_PASSES = 40, SQRT3 = Math.sqrt(3);

/** Resolve o sistema real `A·x = b` (eliminação com pivô parcial); null se for singular. */
function solveReal(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    if (!(Math.abs(M[p][i]) > 1e-12)) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = 0; k < n; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** Corrente de campo com que a máquina, sozinha na tensão `V` de linha, não troca potência reativa: o ponto de partida. */
export function fieldAtUnityPower(machine, V) {
  const v = V / SQRT3, was = machine.field, delivers = (x) => { machine.setField(x); const at = machine.admittance(v); return !at.stalled && at.y.im > 0; };   // Q entregue = 3·v²·Im y
  let high = 1e-3;
  while (!delivers(high) && high < 1e9) high *= 2;
  let low = high / 2;
  if (high >= 1e9) high = was || 1; else for (let k = 0; k < 40; k++) { const m = (low + high) / 2; if (delivers(m)) high = m; else low = m; }
  machine.setField(was);
  return high;
}

/**
 * Ajusta `machine.setField` de cada elemento de `list` até a tensão da barra dele ser a pedida. No limite de potência reativa entregue (`qMin`, `qMax`) a máquina passa a manter esse limite, e volta a controlar
 * a tensão quando ela fica do outro lado do valor pedido. O campo não fica negativo: com campo nulo os limites continuam valendo, o mínimo pede campo e um máximo que nem assim se cumpre é erro. Máquinas na mesma barra dividem por igual a potência reativa.
 * @param {object[]} list elementos com `machine.regulator`
 * @param {function(): object} solve fluxo com os campos atuais (resultado de `solveRegionFlow`)
 * @returns {{diagnostics: object[], passes: number, failed?: object}} `failed`: o fluxo que não teve solução e impede o ajuste
 */
export function regulateVoltage(list, solve) {
  const busOf = (e) => e.terminals[0].bus, mode = list.map(() => 'V'), x = list.map((e) => fieldAtUnityPower(e.machine, e.machine.regulator.V)), lead = list.map((e, k) => list.findIndex((o) => busOf(o) === busOf(e)) === k);
  const clash = list.findIndex((e, k) => !lead[k] && Math.abs(e.machine.regulator.V / list.find((o) => busOf(o) === busOf(e)).machine.regulator.V - 1) > 1e-9);
  if (clash >= 0) return { passes: 0, diagnostics: [{ code: 'flow-machine-setpoints', severity: 'error', bus: busOf(list[clash]), components: list.filter((e) => busOf(e) === busOf(list[clash])).map((e) => e.id) }], failed: { ok: true, diagnostics: [], buses: [], elements: [] } };
  let passes = 0;
  const at = (fields) => { passes++; list.forEach((e, k) => e.machine.setField(fields[k])); const r = solve(); if (!r.ok) return { r };
    return { r, V: list.map((e) => r.buses.find((b) => b.id === busOf(e)).V), Q: list.map((e) => -r.elements.find((o) => o.id === e.id).terminals[0].Q) }; };
  /** Escala da potência reativa de cada máquina: a que ela troca sem campo nenhum na tensão pedida. */
  const size = list.map((e) => { const { machine } = e, v = machine.regulator.V, y = c.abs(machine.fault(0).Y1); return v * v * y; });
  const error = (s, fields) => list.map((e, k) => {
    const { V, qMin, qMax } = e.machine.regulator;
    if (mode[k] === 'zero') return fields[k];
    if (mode[k] !== 'V') return (s.Q[k] - (mode[k] === 'max' ? qMax : qMin)) / size[k];
    const first = list.findIndex((o, j) => busOf(o) === busOf(e) && mode[j] === 'V');
    return first === k ? s.V[k] / V - 1 : (s.Q[k] - s.Q[first]) / size[k];
  });
  let now = at(x);
  for (let k = 0; !now.V && k < 6; k++) now = at(x.forEach((v, j) => { x[j] = 1.25 * v; }) ?? x);   // rede fraca: a potência no eixo pode exigir mais campo que o de partida
  if (!now.V) return { failed: now.r, diagnostics: [], passes };
  const span = x.map((v) => Math.max(0.1 * Math.abs(v), 1e-3));   // menor variação de campo de cada máquina: uma que chegou a zero ainda pode voltar
  let J = null, r = error(now, x);
  for (let turn = 0, step = 0; step < MAX_PASSES; step++) {
    if (Math.max(...r.map(Math.abs)) <= TOL) {
      // limites: troca de papel só com o fluxo resolvido
      let changed = false;
      list.forEach((e, k) => {
        const { V, qMin, qMax } = e.machine.regulator, room = 1e-7 * size[k], was = mode[k];
        if (was === 'V') mode[k] = now.Q[k] > qMax + room ? 'max' : now.Q[k] < qMin - room ? 'min' : 'V';
        else if (was === 'zero' && now.Q[k] < qMin - room) mode[k] = 'min';   // sem campo a máquina absorve mais que o permitido: o limite mínimo pede campo
        else if (was === 'max' ? now.V[k] > V * (1 + 1e-7) : now.V[k] < V * (1 - 1e-7) && now.Q[k] <= qMax + room) mode[k] = 'V';
        changed ||= mode[k] !== was;
      });
      const over = list.findIndex((e, k) => mode[k] === 'zero' && now.Q[k] > e.machine.regulator.qMax + 1e-7 * size[k]);   // nem sem campo a potência reativa desce ao máximo permitido
      if (!changed && over >= 0) return { passes, diagnostics: [{ code: 'flow-machine-q-infeasible', severity: 'error', component: list[over].id, param: 'flowQmax' }], failed: now.r };
      if (changed && turn++ > 4 * list.length + 4) break;   // os limites continuam trocando de papel: não há solução a devolver
      if (!changed) return { passes, diagnostics: list.flatMap((e, k) => (mode[k] === 'V' ? [] : [{ code: mode[k] === 'zero' ? 'flow-machine-no-field' : 'flow-machine-q-limit', severity: 'warning', component: e.id, param: mode[k] === 'max' ? 'flowQmax' : 'flowQmin' }])) };
      J = null; r = error(now, x);
    }
    if (!J) {
      J = list.map(() => list.map(() => 0));
      for (let j = 0; j < list.length; j++) {
        const h = 1e-4 * Math.max(Math.abs(x[j]), span[j]), probe = x.map((v, k) => (k === j ? v + h : v)), s = at(probe);
        if (!s.V) return { failed: s.r, diagnostics: [], passes };
        error(s, probe).forEach((v, i) => { J[i][j] = (v - r[i]) / h; });
      }
    }
    const scale = x.map((v, j) => Math.max(Math.abs(v), span[j])), d = solveReal(J.map((row) => row.map((v, j) => v * scale[j])), r.map((v) => -v))?.map((v, j) => v * scale[j]);
    if (!d || d.some((v) => !Number.isFinite(v))) break;
    let t = Math.min(1, ...d.map((v, j) => 0.5 * scale[j] / Math.max(Math.abs(v), 1e-300))), next = null, y = null;
    for (let k = 0; k < 12 && !next?.V; k++, t /= 2) { y = x.map((v, j) => Math.max(0, v + t * d[j])); next = at(y); }
    if (!next.V) return { failed: next.r, diagnostics: [], passes };
    const after = error(next, y), dx = y.map((v, j) => v - x[j]), norm = dx.reduce((s, v) => s + v * v, 0);
    // campo nulo e a tensão ainda alta: não há como baixar mais
    const stuck = y.findIndex((v, k) => v === 0 && (mode[k] === 'V' || mode[k] === 'max') && after[k] > TOL && d[k] < 0);
    if (norm > 0) for (let i = 0; i < r.length; i++) { const miss = (after[i] - r[i] - J[i].reduce((s, v, j) => s + v * dx[j], 0)) / norm; for (let j = 0; j < r.length; j++) J[i][j] += miss * dx[j]; }   // Broyden
    if (step % 8 === 7) J = null;
    y.forEach((v, k) => { x[k] = v; }); now = next; r = after;
    if (stuck >= 0) { mode[stuck] = 'zero'; J = null; r = error(now, x); }
  }
  return { passes, diagnostics: [{ code: 'flow-machine-voltage', severity: 'error', component: list[r.reduce((m, v, k) => (Math.abs(v) > Math.abs(r[m]) ? k : m), 0)].id }], failed: now.r };
}
