/**
 * Máquinas trifásicas de indução e síncronas em regime fasorial (docs/SEP-MACHINES.md): a corrente que a rede vê com a potência mecânica do eixo dada, e o equivalente atrás da reatância transitória para o
 * curto-circuito. Os parâmetros são os da simulação temporal. Convenção de motor: corrente entrando, potência no eixo positiva saindo para a carga mecânica. Tensões e correntes de fase, RMS.
 * @module fastsim/sep-machine
 */
import * as c from '../core/complex.js';

const ONE = c.make(1), TAU = 2 * Math.PI, GOLD = (Math.sqrt(5) - 1) / 2;
const inv = (z) => c.div(ONE, z), num = (p, k, d = 0) => (p[k] === undefined || p[k] === '' ? d : Number(p[k]));
const fail = (param, value) => { throw Object.assign(new RangeError(param), { diag: { param, value } }); };

/** Ponto de máximo de `f` em [a, b] (um só máximo): varredura grossa e seção áurea. */
function argmax(f, a, b) {
  const n = 40, h = (b - a) / n; let best = 0;
  for (let k = 1; k <= n; k++) if (f(a + k * h) > f(a + best * h)) best = k;
  let lo = a + Math.max(0, best - 1) * h, hi = a + Math.min(n, best + 1) * h;
  for (let k = 0; k < 80 && hi - lo > 1e-13; k++) { const p = hi - GOLD * (hi - lo), q = lo + GOLD * (hi - lo); if (f(p) < f(q)) lo = p; else hi = q; }
  return (lo + hi) / 2;
}
/** Raiz de `f` crescente em [a, b]; fora do alcance devolve o extremo, com `stalled`. */
function balance(f, a, b) {
  if (f(b) < 0) return { x: b, stalled: true };
  if (f(a) > 0) return { x: a, stalled: true };
  for (let k = 0; k < 200 && b - a > 4e-16 * Math.max(Math.abs(a), Math.abs(b)); k++) { const m = (a + b) / 2; if (m === a || m === b) break; if (f(m) < 0) a = m; else b = m; }
  return { x: (a + b) / 2, stalled: false };
}

/**
 * @param {{type:string, params:object}} x `induction_motor`, `pmsm` ou `wfsm`, com os parâmetros avaliados
 * @param {number} fNom frequência da rede (Hz)
 * @returns {{admittance: function(number, number=): {y: object, x: number, stalled: boolean}, Y2: function(number): object, fault: function(number): {Y1: object, Y2: object}, state: string}}
 *   `admittance(V, V2)`: admitância aparente I1/V1 (S) com os módulos das tensões de sequência positiva V e negativa V2 (V RMS, fase; V2 só muda o equilíbrio do motor de indução) e o estado `x`: escorregamento (`state: 'slip'`) ou ângulo da tensão em relação à fem (`'angle'`, rad).
 *   `stalled`: a potência pedida no eixo passa do máximo; vale então o ponto de máximo. `Y2(x)`: admitância de sequência negativa. `fault(x)`: admitâncias transitórias.
 *   Na síncrona com Xq ≠ X'd, `salient`: V1 = E' + Z·I1 + j·X·conj(I1)·e^{2jγ}, com γ o ângulo da fem na referência da rede (o do rotor, que a falta não muda).
 */
export function phasorMachine({ type, params: p }, fNom) {
  const W = TAU * fNom, Rs = num(p, 'Rs'), poles = num(p, 'p', 1), B = num(p, 'B'), Rc = num(p, 'Rc'), Pm = num(p, 'flowPm'), sync = W / poles;
  for (const [k, ok] of [['Rs', Rs >= 0], ['p', poles > 0], ['B', B >= 0], ['Rc', Rc >= 0], ['flowPm', Number.isFinite(Pm)]]) if (!ok) fail(k, p[k]);
  return type === 'induction_motor' ? induction() : synchronous();

  function induction() {
    const Rr = num(p, 'Rr'), Ls = num(p, 'Ls'), Lr = num(p, 'Lr'), Lm = num(p, 'Lm'), Xr = W * Lr, zs = c.make(Rs, W * Ls);
    for (const [k, ok] of [['Rr', Rr > 0], ['Ls', Ls >= 0], ['Lr', Lr >= 0], ['Lm', Lm > 0]]) if (!ok) fail(k, p[k]);
    if (!(Ls + Lr > 0)) fail('Ls', p.Ls);
    const gap = (s) => c.add(c.make(Rc > 0 ? 1 / Rc : 0, -1 / (W * Lm)), c.div(c.make(s), c.make(Rr, s * Xr))), Y = (s) => inv(c.add(zs, inv(gap(s))));
    /** Potência convertida por V²; o atrito é descontado à parte. */
    const shaft = (s) => { const v = c.abs(c.div(Y(s), gap(s))); return 3 * v * v * (1 - s) * s * Rr / (Rr * Rr + s * s * Xr * Xr); };
    /** Potência útil no escorregamento s: a sequência negativa vê o rotor com 2 − s e freia o eixo. */
    const admittance = (V, V2 = 0) => {
      const net = (s) => V * V * shaft(s) + V2 * V2 * shaft(2 - s) - B * ((1 - s) * sync) ** 2, r = balance((s) => net(s) - Pm, argmax((s) => -net(s), -1, 0), argmax(net, 0, 1));
      return { ...r, y: Y(r.x) };
    };
    return { state: 'slip', admittance, Y2: (s) => Y(2 - s), fault: (s) => ({ Y1: inv(c.make(Rs, W * (Ls + (Lm * Lr) / (Lm + Lr)))), Y2: Y(2 - s) }) };
  }
  function synchronous() {
    const field = type === 'wfsm', L = num(p, 'Ls'), Ld = num(p, 'Ld') || L, Lq = num(p, 'Lq') || L, flux = num(p, 'lambda') + (field ? num(p, 'Maf') * num(p, 'flowIf') : 0);
    for (const [k, ok] of [['Ls', Ld > 0 && Lq > 0], ['flowIf', !field || Number.isFinite(num(p, 'flowIf'))]]) if (!ok) fail(k, p[k]);
    const Lt = field ? Ld - 1.5 * num(p, 'Maf') ** 2 / num(p, 'Lf') : Ld;   // fluxo do campo constante: a reatância de eixo direto cai para a transitória
    if (!(Lt > 0)) fail('Lf', p.Lf);
    // Rc fica entre o nó depois de Rs e a estrela: divisor k sobre a tensão e Rs ∥ Rc em série com a máquina
    const k = Rc > 0 ? 1 / (1 + Rs / Rc) : 1, R = Rs * k, Xd = W * Ld, Xq = W * Lq, D = R * R + Xd * Xq;
    let If = field ? num(p, 'flowIf') : null, E = W * flux / Math.SQRT2;
    /** Correntes de eixo com a fem no eixo real: V = E + R·I + j·Xq·iq + Xd·id, I = iq − j·id. */
    const axes = (V, a) => { const re = k * V * Math.cos(a) - E, im = k * V * Math.sin(a); return { iq: (R * re + Xd * im) / D, id: (Xq * re - R * im) / D }; };
    const power = (V, a) => { const { iq, id } = axes(V, a); return 3 * (E * iq + (Xd - Xq) * id * iq); };
    const admittance = (V) => {
      const top = argmax((a) => power(V, a), 0, Math.PI), bottom = argmax((a) => -power(V, a), -Math.PI, 0), r = balance((a) => power(V, a) - B * sync * sync - Pm, bottom, top), { iq, id } = axes(V, r.x), v = c.fromPolar(V, r.x), i = c.make(iq, -id);
      return { ...r, y: V > 0 ? c.div(Rc > 0 ? c.add(i, c.scale(c.sub(c.scale(v, k), c.scale(i, R)), 1 / Rc)) : i, v) : c.make() };
    };
    const Y1 = inv(c.make(Rs, W * Lt)), Y2 = inv(c.make(Rs, W * (Lt + Lq) / 2));
    const setField = (value) => { If = value; E = W * (num(p, 'lambda') + num(p, 'Maf') * value) / Math.SQRT2; };
    return { state: 'angle', admittance, Y2: () => Y2, fault: () => ({ Y1, Y2 }), salient: Math.abs(Lq - Lt) > 1e-9 * Lt ? { Z: c.make(Rs, W * (Lt + Lq) / 2), X: W * (Lq - Lt) / 2 } : null, setField, regulator: field ? regulator() : null, get field() { return If; } };
  }
  /** Regulador de tensão da máquina de campo externo com `flowExc` = voltage: a tensão de linha a manter (V RMS) e os limites da potência reativa ENTREGUE (var; vazio = sem limite). */
  function regulator() {
    if (String(p.flowExc ?? 'field') !== 'voltage') return null;
    const V = num(p, 'flowV', 13800), blank = (k) => String(p[k] ?? '').trim() === '', qMin = blank('flowQmin') ? -Infinity : Number(p.flowQmin), qMax = blank('flowQmax') ? Infinity : Number(p.flowQmax);
    for (const [k, ok] of [['flowV', V > 0], ['flowQmin', !Number.isNaN(qMin) && qMin <= qMax], ['flowQmax', !Number.isNaN(qMax)], ['Maf', num(p, 'Maf') > 0]]) if (!ok) fail(k, p[k]);
    return { V, qMin, qMax };
  }
}

/** Corrente e Jacobiano real 2×2 de uma admitância que só depende do módulo da tensão: i = y(|v|)·v, com o módulo `V2` da sequência negativa fixo. */
export function machineCurrent(machine, v, V2 = 0) {
  const m = c.abs(v), at = machine.admittance(m, V2), y = at.y;
  if (!(m > 0)) return { i: c.make(), J: [[y.re, -y.im], [y.im, y.re]], x: at.x, stalled: at.stalled };
  const h = 1e-5 * m, d = c.scale(c.sub(machine.admittance(m + h, V2).y, machine.admittance(m - h, V2).y), 1 / (2 * h)), g = c.mul(d, v);   // di = y·dv + v·y′·d|v|
  return { i: c.mul(y, v), J: [[y.re + g.re * v.re / m, -y.im + g.re * v.im / m], [y.im + g.im * v.re / m, y.re + g.im * v.im / m]], x: at.x, stalled: at.stalled };
}
