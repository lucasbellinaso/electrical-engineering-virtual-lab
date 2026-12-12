// Versões JS dos mesmos algoritmos de ../rust/src/lib.rs (linha a linha, Float64Array, sem alocação no laço).
export function ssRun(nx, nu, ntopo, Ad, Bd, x, u, topo, nsteps, rec) {
  const nb = nu + 1, xn = new Float64Array(nx);
  for (let k = 0; k < nsteps; k++) {
    const t = topo[k], ao = t * nx * nx, bo = t * nx * nb, uo = k * nu;
    for (let i = 0; i < nx; i++) {
      let s = Bd[bo + i * nb + nu];
      for (let j = 0; j < nx; j++) s += Ad[ao + i * nx + j] * x[j];
      for (let j = 0; j < nu; j++) s += Bd[bo + i * nb + j] * u[uo + j];
      xn[i] = s;
    }
    x.set(xn); rec[k] = x[0];
  }
}
export function denseLuSolve(n, a, b, piv) {
  for (let k = 0; k < n; k++) {
    let p = k, m = Math.abs(a[k * n + k]);
    for (let i = k + 1; i < n; i++) { const v = Math.abs(a[i * n + k]); if (v > m) { m = v; p = i; } }
    if (m === 0) return -1;
    piv[k] = p;
    if (p !== k) { for (let j = 0; j < n; j++) { const t = a[k * n + j]; a[k * n + j] = a[p * n + j]; a[p * n + j] = t; } const t = b[k]; b[k] = b[p]; b[p] = t; }
    const d = 1 / a[k * n + k];
    for (let i = k + 1; i < n; i++) {
      const f = a[i * n + k] * d;
      if (f !== 0) { a[i * n + k] = f; const ko = k * n, io = i * n; for (let j = k + 1; j < n; j++) a[io + j] -= f * a[ko + j]; b[i] -= f * b[k]; }
    }
  }
  for (let k = n - 1; k >= 0; k--) { let s = b[k]; for (let j = k + 1; j < n; j++) s -= a[k * n + j] * b[j]; b[k] = s / a[k * n + k]; }
  return 0;
}
const VT = 0.025852, IS = 1e-14, VCRIT = VT * Math.log(VT / (Math.SQRT2 * IS)), E40 = Math.exp(40);
let _i = 0, _g = 0;
function diode(v) { const x = v / VT; let e, em1; if (x <= 40) { e = Math.exp(x); em1 = e - 1; } else { e = E40; em1 = E40 * (1 + x - 40) - 1; } _i = IS * em1 + 1e-12 * v; _g = IS * e / VT + 1e-12; }
function limit(vnew, vold) {
  if (vnew > VCRIT && Math.abs(vnew - vold) > 2 * VT) {
    if (vold > 0) { const arg = 1 + (vnew - vold) / VT; return arg > 0 ? vold + VT * Math.log(arg) : VCRIT; }
    return VT * Math.log(vnew / VT);
  }
  return vnew;
}
export function gridTransient(k, h, nsteps, r, c, amp, freq, x, rec) {
  const n = k * k, bw = k, w = 2 * bw + 1;
  const band = new Float64Array(n * w), gbase = new Float64Array(n * w), rhs = new Float64Array(n), xo = new Float64Array(n), vl = new Float64Array(n);
  const g = 1 / r, idx = (i, j) => i * w + (j + bw - i);
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / k), col = i % k;
    if (col + 1 < k) { const j = i + 1; gbase[idx(i, i)] += g; gbase[idx(j, j)] += g; gbase[idx(i, j)] -= g; gbase[idx(j, i)] -= g; }
    if (row + 1 < k) { const j = i + k; gbase[idx(i, i)] += g; gbase[idx(j, j)] += g; gbase[idx(i, j)] -= g; gbase[idx(j, i)] -= g; }
    gbase[idx(i, i)] += c / h;
  }
  gbase[idx(0, 0)] += g;
  let iters = 0;
  for (let s = 0; s < nsteps; s++) {
    const t = (s + 1) * h, vs = amp * Math.sin(2 * Math.PI * freq * t);
    xo.set(x); vl.set(x);
    for (let it = 0; it < 100; it++) {
      iters++;
      band.set(gbase);
      for (let i = 0; i < n; i++) rhs[i] = c / h * xo[i];
      rhs[0] += vs * g;
      for (let i = 0; i < n; i++) { const v = vl[i]; diode(v); band[idx(i, i)] += _g; rhs[i] -= _i - _g * v; }
      for (let p = 0; p < n; p++) {
        const inv = 1 / band[idx(p, p)], iend = Math.min(p + bw + 1, n);
        for (let i = p + 1; i < iend; i++) {
          const f = band[idx(i, p)] * inv;
          if (f === 0) continue;
          band[idx(i, p)] = f;
          for (let j = p + 1; j < iend; j++) band[idx(i, j)] -= f * band[idx(p, j)];
          rhs[i] -= f * rhs[p];
        }
      }
      for (let p = n - 1; p >= 0; p--) { let sum = rhs[p]; const jend = Math.min(p + bw + 1, n); for (let j = p + 1; j < jend; j++) sum -= band[idx(p, j)] * rhs[j]; rhs[p] = sum / band[idx(p, p)]; }
      let dmax = 0;
      for (let i = 0; i < n; i++) { const vn = limit(rhs[i], vl[i]), d = Math.abs(vn - vl[i]); if (d > dmax) dmax = d; vl[i] = vn; }
      if (dmax < 1e-9) break;
    }
    x.set(vl); rec[s] = x[n - 1];
  }
  return iters;
}
