/**
 * Regulador de tensão por degraus da Região SEP (`voltage_regulator`; docs/SEP-VOLTAGE-REGULATOR.md): parâmetros, relé de tensão com banda morta, retardos e compensação de queda na linha, e o ajuste das posições no fluxo
 * de potência. O mesmo relé (`tapControl`) age na simulação temporal, com os fasores medidos em um período (`tapDriver`), e no fluxo, em que só o instante das operações importa.
 * @module fastsim/voltage-regulator
 */
import { phaseList } from '../editor/phase-sets.js?v=1.1.183';

const SQRT3 = Math.sqrt(3), PH = ['A', 'B', 'C'];

/**
 * Parâmetros conferidos: `{phases, auto, gang, taps[3], steps, ratio(tap), Vref, band, Rc, Xc, T1, T2, R, L, f}`; `Vref` é a tensão de fase pedida (V RMS), `band` a meia largura da banda (pu de `Vref`).
 * Um valor inválido lança RangeError com `diag = {param, value}`.
 */
export function regulatorParams(params) {
  const num = (k, d, ok = () => true) => { const raw = params[k], v = raw === undefined || raw === '' ? d : Number(raw); if (!Number.isFinite(v) || !ok(v)) throw Object.assign(new RangeError(`${k} inválido`), { diag: { param: k, value: raw } }); return v; };
  const phases = phaseList(params), positive = (v) => v > 0, notNeg = (v) => v >= 0;
  const steps = num('steps', 16, (v) => Number.isInteger(v) && v > 0), range = num('range', 10, (v) => v > 0 && v < 100), auto = String(params.control ?? 'auto') !== 'fixed', gang = auto && String(params.gang ?? 'independent') === 'gang';
  const own = PH.map((p, k) => (phases.includes(k) ? num(`tap${p}`, 0, (v) => Number.isInteger(v) && Math.abs(v) <= steps) : 0)), taps = gang ? own.map(() => own[phases[0]]) : own;
  const Vn = num('Vn', 13800, positive), Vset = num('Vset', 1, positive), band = num('band', 1.67, positive) / 200, step = range / 100 / steps;
  // uma banda mais estreita que o degrau não tem posição de repouso garantida
  if (auto && 2 * band < step) throw Object.assign(new RangeError('band inválido'), { diag: { param: 'band', value: params.band } });
  return { phases, auto, gang, taps, steps, ratio: (tap) => 1 + tap * step, Vref: Vset * Vn / SQRT3, band, Rc: num('Rldc', 0), Xc: num('Xldc', 0), T1: num('delay1', 30, notNeg), T2: num('delay2', 5, notNeg), R: num('Rs', 0, notNeg), L: num('Ls', 0, notNeg), f: num('f', 60, positive) };
}

/**
 * Relé de cada fase (ou um só, pela primeira fase presente, com `gang`): fora da banda por `T1` sobe ou desce uma posição, e as seguintes saem a cada `T2` até voltar à banda.
 * `step(t, u)`: `u[k]` = tensão compensada da fase k, em pu de `Vref`; devolve se alguma posição mudou. `next()`: instante da próxima operação marcada (Infinity = em repouso).
 */
export function tapControl(p) {
  const taps = [...p.taps], units = (p.gang ? [p.phases] : p.phases.map((k) => [k])).map((list) => ({ list, due: Infinity, limited: false }));
  return {
    taps, limited: () => units.filter((q) => q.limited).flatMap((q) => q.list), next: () => Math.min(...units.map((q) => q.due)),
    step(t, u) {
      let moved = false;
      for (const q of units) {
        const [k] = q.list, e = u[k] - 1, dir = e < -p.band ? 1 : e > p.band ? -1 : 0;
        q.limited = dir !== 0 && Math.abs(taps[k] + dir) > p.steps;
        if (!dir || q.limited) { q.due = Infinity; continue; }
        if (q.due === Infinity) q.due = t + p.T1;
        if (t < q.due - 1e-9) continue;
        for (const j of q.list) taps[j] += dir;
        q.due = t + p.T2; moved = true;
      }
      return moved;
    },
  };
}

/**
 * O regulador na simulação temporal de passo `dt`: mede os fasores fundamentais de tensão e corrente de saída num período deslizante, passa a tensão compensada ao relé e troca a relação de cada fase no zero da corrente de
 * saída (ou meio período depois da ordem, sem corrente). `step(t, v, i)` devolve as posições em uso, uma por fase da lista `p.phases`; o vetor é sempre o mesmo.
 */
export function tapDriver(p, dt) {
  const N = Math.max(4, Math.round(1 / (p.f * dt))), n = p.phases.length, W = 2 * Math.PI * p.f, control = p.auto ? tapControl(p) : null, active = Float64Array.from(p.phases, (k) => p.taps[k]);
  const store = Array.from({ length: n }, () => new Float64Array(4 * N)), sum = Array.from({ length: n }, () => new Float64Array(4)), fresh = Array.from({ length: n }, () => new Float64Array(4)), last = new Float64Array(n), wait = new Int32Array(n), u = [1, 1, 1];
  let at = 0, count = 0, hold = N;   // amostras até a primeira medida completa, ou até o período seguinte a uma troca
  return {
    active,
    step(t, v, i) {
      if (!control) return active;
      const cos = Math.cos(W * t), sin = -Math.sin(W * t);
      for (let k = 0; k < n; k++) {
        const s = store[k], a = sum[k], f = fresh[k], now = [v[k] * cos, v[k] * sin, i[k] * cos, i[k] * sin];
        for (let j = 0; j < 4; j++) { a[j] += now[j] - s[4 * at + j]; f[j] += now[j]; s[4 * at + j] = now[j]; }
        if (at === N - 1) { a.set(f); f.fill(0); }   // a soma recomeça a cada volta: o arredondamento não se acumula
      }
      at = (at + 1) % N; count++;
      if (count >= hold) {
        for (let k = 0; k < n; k++) { const [vr, vi, ir, ii] = sum[k]; u[p.phases[k]] = Math.SQRT2 / N * Math.hypot(vr - p.Rc * ir + p.Xc * ii, vi - p.Rc * ii - p.Xc * ir) / p.Vref; }
        if (control.step(t, u)) hold = count + N + (N >> 1);
      }
      for (let k = 0; k < n; k++) {
        const want = control.taps[p.phases[k]];
        if (want !== active[k] && (i[k] * last[k] <= 0 || ++wait[k] > N / 2)) { active[k] = want; wait[k] = 0; }
        last[k] = i[k];
      }
      return active;
    },
  };
}

/** Leva as posições encontradas num fluxo para outra montagem da mesma rede (o curto-circuito e a dinâmica RMS partem delas). */
export function useTaps(net, flow) {
  const found = new Map(flow.elements.filter((e) => e.regulator).map((e) => [e.id, e.regulator.taps]));
  for (const e of net.elements) if (e.regulator && found.has(e.id)) e.regulator.set(found.get(e.id).map((x) => x ?? 0));
}

/**
 * Posições dos reguladores automáticos no fluxo: refaz a sequência de operações dos relés, com a rede em regime entre duas delas, até todos ficarem na banda ou no fim do curso.
 * @param {object[]} list elementos da rede com `regulator` automático
 * @param {function(): object} solve fluxo com as posições atuais, com `elements[].regulator.u`
 * @returns {{result: object, diagnostics: object[], operations: number}}
 */
export function settleTaps(list, solve) {
  const units = list.map((e) => ({ e, control: tapControl({ ...e.regulator.p, gang: e.regulator.p.gang || e.regulator.single }) }));
  let t = 0, result = solve(), operations = 0;
  for (const most = 80 * list.length + 200; ;) {
    if (!result.ok) return { result, diagnostics: [], operations };
    const read = (q) => result.elements.find((x) => x.id === q.e.id).regulator.u, moved = units.filter((q) => q.control.step(t, read(q)));
    if (moved.length) {
      if (++operations > most) return { result, operations, diagnostics: moved.map((q) => ({ code: 'flow-regulator-hunting', severity: 'error', component: q.e.id })) };
      for (const q of moved) q.e.regulator.set(q.control.taps);
      result = solve(); continue;
    }
    t = Math.min(...units.map((q) => q.control.next()));
    if (t === Infinity) break;
  }
  return { result, operations, diagnostics: units.filter((q) => q.control.limited().length).map((q) => ({ code: 'flow-regulator-limit', severity: 'warning', component: q.e.id, param: q.control.limited().map((k) => PH[k]).join(', ') })) };
}
