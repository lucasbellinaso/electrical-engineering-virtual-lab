// Resultado da dinâmica RMS no formato do resultado de uma simulação no tempo ({t, signals, times, workspace}), para o Espaço de trabalho,
// o "Salvar execução" e o "Comparar" do FastSim tratarem uma execução RMS como qualquer outra (e poderem sobrepô-la a uma execução EMT).
// Todas as regiões que terminaram bem entram, numa base de tempo única `t`: a UNIÃO dos instantes de todas elas, para que nenhuma perca um evento que cai
// entre as amostras de outra. Cada região é interpolada linearmente nessa base dentro da própria janela (NaN fora dela, porque lá o sinal não existe; o Comparar
// ignora os pares com NaN e usa só a janela finita comum). `times` por sinal significa, nos consumidores (figuras e Comparar), sinal discreto, e não é usado.
// Limite de custo: se a união passar de `maxPoints` (200 000 pontos, 1,6 MB por sinal), a região mais densa é decimada (os instantes das outras regiões e os extremos de cada uma ficam) e `gridLimited` fica verdadeiro; o app avisa no registro.
// Um sinal que já existe vira `<região>.<nome>`. Uma região que falhou não entra.
// Além dos sinais da RMS, cada máquina `X` ganha `X.d_delta` (rad): a variação do ângulo do rotor desde o regime, ∫ ω₀·(ω − 1) dt (regra do trapézio, na base
// da própria região, com o ω₀ dela, e só depois interpolada), a mesma definição que o exemplo EMT registra com blocos. Não é o δ absoluto: com a barra forte os dois coincidem a menos do deslocamento inicial.
import {resample} from '../ui/compare-core.js';

export const MAX_UNION_POINTS = 200000;
const sameBase = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Linear interpolation of (xs, ys) at xq inside [xs[0], xs.at(-1)], NaN outside (resample already gives NaN outside). */
const onGrid = (xs, ys, t) => resample(xs, ys, t);

/** Instants of the largest and smallest finite value of every signal of a region: the extremes survive the thinning, so a peak is not cut off by the stride. */
const extremeTimes = (r) => {
  const out = new Set();
  for (const v of Object.values(r.signals ?? {})) {
    if (!v?.length || v.length !== r.time.length || typeof v[0] !== 'number') continue;
    let lo = -1, hi = -1;
    for (let i = 0; i < v.length; i++) if (Number.isFinite(v[i])) { if (lo < 0 || v[i] < v[lo]) lo = i; if (hi < 0 || v[i] > v[hi]) hi = i; }
    if (lo >= 0) { out.add(r.time[lo]); out.add(r.time[hi]); }
  }
  return out;
};

/** Over the cost limit: every instant of the regions other than the densest one is kept (they are the short or coarse ones, where an event hides), the densest region is thinned by a
 *  stride that keeps its first and last instants and the instants of the extremes of its signals; if the others alone exceed the limit, the whole union is thinned the same way, always keeping the first and last instant of every region.
 *  The result never has more than `maxPoints` instants, except when the first and last instants of the regions alone are more than that. */
const thinUnion = (ok, maxPoints) => {
  const dense = ok.reduce((b, r) => (r.time.length > b.time.length ? r : b));
  const keep = new Set(ok.flatMap((r) => [r.time[0], r.time[r.time.length - 1]]));
  const others = new Set(ok.filter((r) => r !== dense).flatMap((r) => [...r.time]));
  const light = others.size + keep.size <= maxPoints;
  const base = light ? [...dense.time] : [...new Set([...others, ...dense.time])], fixed = light ? others : new Set();
  const must = new Set([...keep, ...fixed]);
  // the extremes only while they fit in half of what is left, so they never starve the stride
  const free = Math.max(0, maxPoints - must.size);
  const peaks = [...extremeTimes(dense)].filter((x) => !must.has(x)).slice(0, Math.floor(free / 2));
  for (const x of peaks) must.add(x);
  const room = Math.max(0, maxPoints - must.size), out = new Set(must);
  if (room > 0) { const stride = Math.max(1, Math.ceil(base.length / room)); for (let i = 0; i < base.length; i += stride) out.add(base[i]); }
  return Float64Array.from(out).sort();
};

export const rmsRunResult = (results, regions = [], maxPoints = MAX_UNION_POINTS) => {
  const ok = (results ?? []).filter((r) => r.ok && r.time?.length);
  if (!ok.length) return null;
  let t = Float64Array.from(ok[0].time), gridLimited = false;
  const union = ok.length > 1 ? Float64Array.from(new Set(ok.flatMap((r) => [...r.time]))).sort() : t;   // one region: its own grid, which the limit also applies to
  if (union.length <= maxPoints) t = union;
  else { t = thinUnion(ok, maxPoints); gridLimited = true; }
  const signals = {};
  for (const r of ok) {
    const own = Float64Array.from(r.time), n = own.length, shared = sameBase(own, t), mine = {};
    const w0 = 2 * Math.PI * (regions.find((x) => x.id === r.region)?.fNom ?? 60);
    for (const [name, v] of Object.entries(r.signals ?? {})) if (v?.length === n && typeof v[0] === 'number') mine[name] = Float64Array.from(v);
    for (const name of Object.keys(mine)) {
      if (!name.endsWith('.speed')) continue;
      const w = mine[name], d = new Float64Array(n);
      for (let i = 1; i < n; i++) d[i] = d[i - 1] + 0.5 * w0 * (w[i] + w[i - 1]) * (own[i] - own[i - 1]);
      mine[name.slice(0, -'.speed'.length) + '.d_delta'] = d;
    }
    for (const [name, v] of Object.entries(mine)) signals[name in signals ? `${r.region}.${name}` : name] = shared ? v : onGrid(own, v, t);
  }
  return {t, signals, times: {}, workspace: [], rates: {}, rmsRegions: ok.map((r) => r.region), gridLimited};
};
