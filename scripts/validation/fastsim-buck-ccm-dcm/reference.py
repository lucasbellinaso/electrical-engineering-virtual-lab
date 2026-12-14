"""Buck em malha fechada independente do FastSim (SciPy RK45 + eventos).

A entrada JSON contém resultados do FastSim apenas para comparação: a referência
recalcula seu próprio PI, PWM e planta. Executar com `python reference.py resultado.json`.
"""
import json
import sys

import numpy as np
from scipy.integrate import solve_ivp

if len(sys.argv) != 2:
    raise SystemExit('Uso: python reference.py resultado-fastsim.json')
with open(sys.argv[1], encoding='utf8') as source:
    observed = json.load(source)

time = np.asarray(observed['t'])
reference = np.empty((len(time), 2))
period = 100e-6
inductance = 1e-3
capacitance = 1e-4
state = np.zeros(2)  # corrente do indutor, tensão do capacitor
integral = 0.5
duties = []
zero_intervals = []
index = 0

for cycle in range(800):
    start, end = cycle * period, (cycle + 1) * period
    resistance = 1 / (1 / 100 + (1 / (8.695652173913 + 0.001) if cycle < 300 else 0))
    error = 24 - state[1]
    raw = integral + 0.012 * error
    duty = float(np.clip(raw, 0.02, 0.95))
    duties.append(duty)
    if raw == duty:
        integral += 0.002 * error

    # Portadora triangular: sobe de 0 a 1 e retorna a 0 a cada período.
    edges = [start, start + duty * period / 2, end - duty * period / 2, end]
    for section in range(3):
        left, right = edges[section], edges[section + 1]
        on = section != 1
        indices = np.arange(index, np.searchsorted(time, right - 1e-14, side='left'))
        index += len(indices)

        def derivative(_time, x):
            voltage = 48 if on else 0
            return [(voltage - 0.001 * x[0] - x[1]) / inductance,
                    (x[0] - x[1] / resistance) / capacitance]

        def extinguished(_time, x):
            return x[0]

        extinguished.terminal = True
        extinguished.direction = -1
        if not on and state[0] <= 1e-12:
            state[0] = 0
            if len(indices):
                reference[indices, 0] = 0
                reference[indices, 1] = state[1] * np.exp(-(time[indices] - left) / (resistance * capacitance))
            zero_intervals.append((left, right))
            state[1] *= np.exp(-(right - left) / (resistance * capacitance))
            continue

        solution = solve_ivp(derivative, (left, right), state, rtol=1e-9, atol=1e-10,
                             dense_output=True, events=extinguished if not on else None, max_step=5e-6)
        if not solution.success:
            raise RuntimeError(solution.message)
        extinction_time = solution.t[-1]
        before = indices[time[indices] <= extinction_time + 1e-14]
        after = indices[time[indices] > extinction_time + 1e-14]
        if len(before):
            reference[before] = solution.sol(time[before]).T
        state = solution.y[:, -1]
        if extinction_time < right - 1e-14:
            state[0] = 0
            zero_intervals.append((extinction_time, right))
            if len(after):
                reference[after, 0] = 0
                reference[after, 1] = state[1] * np.exp(-(time[after] - extinction_time) / (resistance * capacitance))
            state[1] *= np.exp(-(right - extinction_time) / (resistance * capacitance))
reference[-1] = state

for left, right in [(0, .08), (.02, .03), (.03, .035), (.07, .08)]:
    mask = (time >= left) & (time <= right)
    for label, fast, ref in [('iL (A)', np.asarray(observed['i']), reference[:, 0]),
                              ('vo (V)', np.asarray(observed['v']), reference[:, 1])]:
        delta = fast[mask] - ref[mask]
        print(f'{left:g}–{right:g} s, {label}: RMS={np.sqrt(np.mean(delta * delta)):.9g}, máximo={np.max(np.abs(delta)):.9g}')
error = np.asarray(observed['d'][:800]) - duties
print(f'Razão cíclica: RMS={np.sqrt(np.mean(error * error)):.9g}, máximo={np.max(np.abs(error)):.9g}')
print(f'Intervalos com corrente nula na referência: {len(zero_intervals)}')
