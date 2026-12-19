#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Referência independente (python-control + NumPy/SciPy) para o SisoApp (simulators/control-systems/siso).

Para cada caso (planta, sensor, controlador por fatores e ganho K), calcula sem usar o código do EEVL:
- margens da malha aberta T = Gc·Gp·Gf: ct.stability_margins (sem atraso) ou, com atraso contínuo exato,
  busca direta de |T(jω)| = 1 e Im T(jω) = 0 (Re < 0) com T(jω)·e^{−jωτ} em grade densa + brentq;
- polos de malha fechada r → y de feedback(Gc·Gp, Gf) (atraso contínuo pela aproximação de Padé da ordem dada,
  como no app; discreto: atraso inteiro z^{−d});
- resposta ao degrau de r → y em instantes uniformes (ct.step_response);
- tipo do sistema e constante de erro K_N de T.

Os fatores do controlador seguem a definição documentada em docs/SISO.md e na interface (ganho DC unitário):
contínuo: integrador 1/s, polo real 1/(s/ω + 1), polos complexos 1/(s²/ω² + 2ζs/ω + 1), zeros recíprocos;
discreto: integrador Ts/(z − 1), polo real (1 − p)/(z − p), p = e^{−ωTs}, par complexo com polos
e^{(−ζω ± jω√(1−ζ²))Ts} normalizado para ganho 1 em z = 1; z⁻¹ = 1/z. ZOH da planta: ct.c2d(·, Ts, 'zoh').

Uso: python3 -I scripts/reference/gen_siso_control.py tests/fixtures/siso-python-control.json
NaN/Inf codificados como "NaN", "Infinity" e "-Infinity".
"""
import datetime, json, math, sys
import numpy as np
import scipy
from scipy.optimize import brentq
import control as ct

def enc(x):
    if isinstance(x, (list, tuple)): return [enc(v) for v in x]
    if isinstance(x, dict): return {k: enc(v) for k, v in x.items()}
    if isinstance(x, (np.floating, float)):
        x = float(x)
        if math.isnan(x): return 'NaN'
        if math.isinf(x): return 'Infinity' if x > 0 else '-Infinity'
        return x
    if isinstance(x, (np.integer,)): return int(x)
    return x

def factor(kind, w, zeta, Ts):
    """Polinômio (num, den) do fator, ganho DC unitário."""
    if Ts == 0:
        if kind in ('integrator', 'differentiator'): p = [1, 0]
        elif kind in ('real pole', 'real zero'): p = [1 / w, 1]
        else: p = [1 / w**2, 2 * zeta / w, 1]
    else:
        if kind in ('integrator', 'differentiator'): p = [1 / Ts, -1 / Ts]
        elif kind == 'unit delay': p = [1, 0]
        elif kind in ('real pole', 'real zero'):
            q = math.exp(-w * Ts); p = [1 / (1 - q), -q / (1 - q)]
        else:
            a1 = -2 * math.exp(-zeta * w * Ts) * math.cos(w * math.sqrt(1 - zeta**2) * Ts); a2 = math.exp(-2 * zeta * w * Ts); c = 1 + a1 + a2
            p = [1 / c, a1 / c, a2 / c]
    return np.array(p, float)

def controller(rows, K, Ts):
    num, den = np.array([1.0]), np.array([1.0])
    for r in rows:
        f = factor(r['type'], r.get('w', 1), r.get('zeta', 0.707), Ts)
        if r['type'] in ('integrator', 'real pole', 'complex pole', 'unit delay'): den = np.polymul(den, f)
        else: num = np.polymul(num, f)
    return np.polymul([K], num), den

def tf(num, den, Ts):
    return ct.tf(num, den, Ts) if Ts else ct.tf(num, den)

def exact_delay_margins(L, tau, w0, w1, n=200000):
    """Margens com atraso exato: T(jω)·e^{−jωτ}. gm em dB (−20 log10 |T| no cruzamento de fase), pm em graus."""
    num, den = L.num[0][0], L.den[0][0]
    Lf = lambda w: np.polyval(num, 1j * w) / np.polyval(den, 1j * w) * np.exp(-1j * w * tau)
    ws = np.logspace(np.log10(w0), np.log10(w1), n); v = Lf(ws)
    gc, pc = [], []
    m = np.abs(v) - 1
    for i in np.nonzero(np.sign(m[:-1]) * np.sign(m[1:]) <= 0)[0]:
        wc = brentq(lambda w: abs(Lf(w)) - 1, ws[i], ws[i + 1], xtol=1e-14, rtol=1e-14)
        ph = math.degrees(np.angle(Lf(wc))); gc.append((wc, (ph + 180 + 540) % 360 - 180))
    im = v.imag
    for i in np.nonzero(np.sign(im[:-1]) * np.sign(im[1:]) <= 0)[0]:
        wp = brentq(lambda w: Lf(w).imag, ws[i], ws[i + 1], xtol=1e-14, rtol=1e-14)
        if Lf(wp).real < 0: pc.append((wp, -20 * math.log10(abs(Lf(wp)))))
    pm = min(gc, key=lambda x: abs(x[1])) if gc else (math.nan, math.inf)
    gm = min(pc, key=lambda x: abs(x[1])) if pc else (math.nan, math.inf)
    return {'pm': pm[1], 'wpm': pm[0], 'gm': gm[1], 'wgm': gm[0]}

CASES = [
  {'id': 'second-order-pi', 'plant': {'domain': 'c', 'num': [1], 'den': [1, 1, 1]}, 'rows': [{'type': 'integrator'}, {'type': 'real zero', 'w': 1}], 'K': 1, 'tf': 20},
  {'id': 'motor-lead', 'plant': {'domain': 'c', 'num': [1], 'den': [0.5, 1, 0]}, 'rows': [{'type': 'real zero', 'w': 2}, {'type': 'real pole', 'w': 20}], 'K': 10, 'tf': 3},
  {'id': 'three-poles-lag', 'plant': {'domain': 'c', 'num': [1], 'den': [1, 3, 3, 1]}, 'rows': [{'type': 'integrator'}, {'type': 'real zero', 'w': 0.5}], 'K': 0.5, 'tf': 40},
  {'id': 'nonminimum', 'plant': {'domain': 'c', 'num': [-1, 1], 'den': [1, 3, 2]}, 'rows': [{'type': 'integrator'}, {'type': 'real zero', 'w': 1}], 'K': 0.5, 'tf': 30},
  {'id': 'complex-rhp-zeros', 'plant': {'domain': 'c', 'num': [20, -40, 100], 'den': [1, 6, 11, 6]}, 'rows': [{'type': 'real pole', 'w': 10}], 'K': 0.05, 'tf': 10},
  {'id': 'unstable-pi', 'plant': {'domain': 'c', 'num': [1], 'den': [1, -1]}, 'rows': [{'type': 'integrator'}, {'type': 'real zero', 'w': 0.5}], 'K': 4, 'tf': 6},
  {'id': 'resonant-pid-sensor', 'plant': {'domain': 'c', 'num': [48], 'den': [1e-7, 1e-4, 1]}, 'sensor': {'num': [1], 'den': [1e-5, 1]},
   'rows': [{'type': 'integrator'}, {'type': 'complex zero', 'w': 3162, 'zeta': 0.5}, {'type': 'real pole', 'w': 30000}], 'K': 0.5, 'tf': 0.01},
  {'id': 'delay-pi', 'plant': {'domain': 'c', 'num': [1], 'den': [1, 1], 'delay': 0.5, 'pade': 4}, 'rows': [{'type': 'integrator'}, {'type': 'real zero', 'w': 1}], 'K': 0.7, 'tf': 15},
  {'id': 'zoh-delay', 'plant': {'domain': 'zoh', 'num': [1], 'den': [0.5, 1, 0], 'Ts': 0.05, 'delay': 0.1}, 'rows': [{'type': 'real zero', 'w': 2}, {'type': 'real pole', 'w': 20}], 'K': 3, 'tf': 6},
  {'id': 'discrete-pi', 'plant': {'domain': 'd', 'num': [0.1], 'den': [1, -0.9], 'Ts': 0.1}, 'rows': [{'type': 'integrator'}, {'type': 'real zero', 'w': 1.0536}], 'K': 1, 'tf': 5},
  {'id': 'discrete-complex', 'plant': {'domain': 'd', 'num': [0.02, 0.018], 'den': [1, -1.6, 0.64], 'Ts': 0.02},
   'rows': [{'type': 'integrator'}, {'type': 'complex zero', 'w': 10, 'zeta': 0.3}, {'type': 'real pole', 'w': 60}, {'type': 'unit delay'}], 'K': 0.8, 'tf': 3},
]

def build(c):
    p = c['plant']; dom = p['domain']; Ts = p.get('Ts', 0) if dom != 'c' else 0
    Gp = ct.tf(p['num'], p['den'])
    delay = p.get('delay', 0); dSamples = 0
    if dom == 'zoh': Gp = ct.c2d(Gp, Ts, 'zoh')
    elif dom == 'd': Gp = ct.tf(p['num'], p['den'], Ts)
    if dom != 'c' and delay > 0:
        dSamples = round(delay / Ts); Gp = Gp * ct.tf([1], [1] + [0] * dSamples, Ts)
    s = c.get('sensor', {'num': [1], 'den': [1]})
    Gf = tf(s['num'], s['den'], Ts)
    cn, cd = controller(c['rows'], c['K'], Ts)
    Gc = tf(cn, cd, Ts)
    GpR = Gp
    if dom == 'c' and delay > 0:
        n, d = ct.pade(delay, p['pade']); GpR = Gp * ct.tf(n, d)
    return Ts, delay if dom == 'c' else 0, Gc, Gp, GpR, Gf, dSamples

out = []
for c in CASES:
    Ts, tau, Gc, Gp, GpR, Gf, dS = build(c)
    L = Gc * Gp * Gf
    if tau > 0:
        mg = exact_delay_margins(L, tau, 1e-4, 1e4)
    else:
        gm, pm, sm, wpc, wgc, wms = ct.stability_margins(L)
        mg = {'gm': 20 * math.log10(gm) if gm not in (None,) and math.isfinite(gm) else math.inf, 'pm': pm if math.isfinite(pm) else math.inf,
              'wgm': wpc if math.isfinite(wpc) else math.nan, 'wpm': wgc if math.isfinite(wgc) else math.nan}
    MF = ct.feedback(Gc * GpR, Gf)
    poles = MF.poles()
    t = np.arange(0, c['tf'] + 1e-12, Ts) if Ts else np.linspace(0, c['tf'], 201)
    resp = ct.step_response(MF, T=t)
    out.append({'id': c['id'], 'case': c, 'Ts': Ts, 'margins': mg, 'clPoles': [[float(z.real), float(z.imag)] for z in poles],
                'step': {'t': resp.time.tolist(), 'y': np.squeeze(resp.outputs).tolist()}})

meta = {'generator': 'scripts/reference/gen_siso_control.py', 'generated': datetime.date.today().isoformat(), 'python': sys.version.split()[0],
        'numpy': np.__version__, 'scipy': scipy.__version__, 'control': ct.__version__,
        'conventions': 'gm em dB (−20 log10|T| no cruzamento de fase); pm em graus; frequências em rad/s; polos [re, im]; degrau de r para y.'}
with open(sys.argv[1], 'w', encoding='utf-8') as f:
    json.dump(enc({'meta': meta, 'cases': out}), f, ensure_ascii=False, indent=1)
print(f'{len(out)} casos gravados em {sys.argv[1]}')
