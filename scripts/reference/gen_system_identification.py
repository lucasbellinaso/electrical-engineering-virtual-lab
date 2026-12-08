#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Referência independente do exemplo de identificação do EEVL Scripts.

Uso: python scripts/reference/gen_system_identification.py
SciPy calcula lsim com interp=False (ZOH do EEVL Scripts), lfilter, Nelder-Mead e
logm para d2c. O gerador de ruído replica Mulberry32 + Box-Muller somente para
fornecer os MESMOS dados de entrada à referência; não é o RNG do NumPy.
Nenhum resultado numérico do runtime JS é usado para gerar a referência.
"""
import json
import math
from pathlib import Path

import numpy as np
import scipy
from scipy import signal
from scipy.linalg import logm, solve
from scipy.optimize import minimize


def normals(seed, n):
    mask = 0xffffffff
    state = seed

    def uniform():
        nonlocal state
        state = (state + 0x6d2b79f5) & mask
        t = ((state ^ (state >> 15)) * (1 | state)) & mask
        t = ((t + (((t ^ (t >> 7)) * (61 | t)) & mask)) & mask) ^ t
        return ((t ^ (t >> 14)) & mask) / 4294967296

    out = []
    for _ in range(n // 2):
        r = math.sqrt(-2 * math.log(max(uniform(), float.fromhex('0x0.0000000000001p-1022'))))
        a = 2 * math.pi * uniform()
        out.extend([r * math.cos(a), r * math.sin(a)])
    return np.array(out)


def main():
    Ts0, Ts = 0.01, 0.1
    t = np.arange(500) * Ts0
    t2 = np.arange(50) * Ts
    noise = 0.02 * normals(1, 1000)
    u_ideal = (t > 0.49).astype(float)
    u_experimental = u_ideal + noise[:500]
    G = ([4, 1, 1], [1, 3, 9])
    y = signal.lsim(G, u_experimental, t, interp=False)[1]
    y_experimental = y + noise[500:]
    y_ideal = signal.lsim(G, u_ideal, t, interp=False)[1]
    u_ream = np.interp(t2, t, u_experimental)
    u_ideal_resamp = np.interp(t2, t, u_ideal)
    y_ream = np.interp(t2, t, y_experimental)

    def objective(theta):
        y_model = signal.lfilter(theta[2:], [1, *theta[:2]], u_ideal_resamp)
        return np.sum((y_ream - y_model)**2)

    theta_init = [-1, 1, 1, 1, 1]
    fit = minimize(objective, theta_init, method='Nelder-Mead',
                   options=dict(xatol=1e-4, fatol=1e-4, maxiter=1000, maxfev=1000))
    assert fit.success, fit.message
    nd, dd = fit.x[2:], np.array([1, *fit.x[:2]])
    Ad, Bd, C, D = signal.tf2ss(nd, dd)
    A = logm(Ad).real / Ts
    B = solve(Ad - np.eye(len(Ad)), A @ Bd)
    nc, dc = signal.ss2tf(A, B, C, D)
    yc = signal.lsim((A, B, C, D), u_ideal, t, interp=False)[1]
    yd = signal.dlsim((nd, dd, Ts), u_ideal_resamp, t2)[1].ravel()
    # Gabarito de recuperação sem ruído, sem exigir que o otimizador elimine o ruído.
    nd_true, dd_true, _ = signal.cont2discrete(G, Ts, method='zoh')
    expected = dict(u_experimental=u_experimental, y=y, y_experimental=y_experimental,
                    y_ideal=y_ideal, u_ream=u_ream, u_ideal_resamp=u_ideal_resamp,
                    y_ream=y_ream, theta=fit.x, num_c=nc[0], den_c=dc,
                    y_estimado_d=yd, y_estimado_c=yc,
                    num_d_true=nd_true[0], den_d_true=dd_true)
    out = dict(meta=dict(generator='scripts/reference/gen_system_identification.py',
                         numpy=np.__version__, scipy=scipy.__version__, seed=1,
                         input_hold='ZOH', initial_states='zero',
                         optimizer='SciPy Nelder-Mead, xatol=fatol=1e-4, maxiter=maxfev=1000'),
               J_init=float(objective(theta_init)), J=float(fit.fun),
               RMSE=float(np.sqrt(fit.fun / len(y_ream))),
               **{k: v.tolist() for k, v in expected.items()})
    target = Path(__file__).resolve().parents[2] / 'tests/fixtures/system-identification-scipy.json'
    target.write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'{target.name}: J={fit.fun:.9g}, theta={fit.x}')


if __name__ == '__main__':
    main()
