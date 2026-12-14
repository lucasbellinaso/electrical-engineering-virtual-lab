"""Compara as séries de duas execuções DASSL e duas execuções FastSim."""
import json
import sys

import numpy as np

PERIOD = 100e-6
STOP = 0.08
WINDOWS = [(0, STOP), (0.02, 0.03), (0.03, 0.035), (0.07, STOP)]


def load_omc(path):
    data = np.genfromtxt(path, delimiter=",", names=True, encoding="utf8", ndmin=1)
    time = data["time"]
    if len(time) < 2 or not np.isfinite(time).all() or np.any(np.diff(time) < 0) or time[0] != 0 or time[-1] < STOP - 2e-6:
        raise ValueError(f"Resultado OpenModelica incompleto ou fora de ordem: {path}")
    # O exportador pode emitir tempos duplicados e omitir pontos coincidentes
    # com eventos. Mantém o último valor em cada instante.
    keep = np.r_[np.diff(time) > 0, True]
    data, time = data[keep], time[keep]
    if np.max(np.diff(time)) > 5e-6:
        raise ValueError(f"Lacuna excessiva na saída OpenModelica: {path}")
    result = {key: data[column] for key, column in [("i", "iL"), ("v", "vo"), ("d", "duty")]}
    if not all(np.isfinite(values).all() for values in result.values()):
        raise ValueError(f"Resultado OpenModelica com valores não finitos: {path}")
    return {"t": time, **result}


def align(grid, times):
    left = np.searchsorted(grid, times).clip(1, len(grid) - 1) - 1
    right = left + 1
    idx = np.where(abs(grid[left] - times) < abs(grid[right] - times), left, right)
    if not np.allclose(grid[idx], times, rtol=0, atol=1e-10):
        raise ValueError("As grades de saída não coincidem")
    return idx


def metrics(delta):
    return f"RMS={np.sqrt(np.mean(delta**2)):.9g}, máximo={np.max(abs(delta)):.9g}"


def compare(title, observed, reference, duty_times):
    print(title)
    time = np.asarray(observed["t"])
    valid = (time >= reference["t"][0]) & (time <= reference["t"][-1])
    time = time[valid]
    for start, end in WINDOWS:
        in_window = (time >= start - 1e-12) & (time <= end + 1e-12)
        for key, label in [("i", "iL (A)"), ("v", "vo (V)")]:
            delta = np.asarray(observed[key])[valid] - np.interp(time, reference["t"], reference[key])
            print(f"  {start:g}–{end:g} s, {label}: {metrics(delta[in_window])}")

    # A borda de amostragem pode ser exportada antes ou depois da atualização.
    # No meio do período, a razão cíclica estável pertence à amostra do início.
    duty_idx = np.searchsorted(reference["t"], duty_times, side="right") - 1
    print(f"  Razão cíclica: {metrics(observed['d'] - reference['d'][duty_idx])}")


def describe(data):
    t, i, v = (data[key] for key in ("t", "i", "v"))
    for left, right in [(0.02, 0.03), (0.07, STOP)]:
        window = (t >= left - 1e-12) & (t <= right + 1e-12)
        print(
            f"  {left:g}–{right:g} s: iL mínimo/médio/máximo "
            f"{i[window].min():.6f}/{i[window].mean():.6f}/{i[window].max():.6f} A, "
            f"fração iL < 0,01 A = {np.mean(i[window] < 0.01):.1%}, "
            f"vo médio {v[window].mean():.6f} V"
        )
    load_peak = np.flatnonzero(t >= 0.03 - 1e-12)
    peak_idx = load_peak[np.argmax(v[load_peak])]
    print(f"  Pico de vo após retirada de carga: {v[peak_idx]:.6f} V em {t[peak_idx]*1e3:.3f} ms")


def main():
    if len(sys.argv) != 5:
        raise SystemExit("Uso: compare-openmodelica.py omc-2us.csv omc-1us.csv fastsim-2us.json fastsim-1us.json")
    coarse, fine = (load_omc(path) for path in sys.argv[1:3])
    control_times = np.arange(round(STOP/PERIOD)) * PERIOD
    midpoints = control_times + PERIOD/2

    # Compare a sensibilidade do DASSL antes de tratá-lo como referência.
    coarse_sampled = {**coarse, "d": coarse["d"][np.searchsorted(coarse["t"], midpoints, side="right") - 1]}
    compare("DASSL passo máximo 2 µs × 1 µs", coarse_sampled, fine, midpoints)
    print("OpenModelica com passo máximo 1 µs")
    describe(fine)

    for step, path in zip((2, 1), sys.argv[3:]):
        with open(path, encoding="utf8") as source:
            observed = json.load(source)
        if not np.allclose(observed["td"][:-1], control_times, rtol=0, atol=1e-10):
            raise ValueError(f"Grade inesperada do controlador FastSim: {path}")
        observed["d"] = np.asarray(observed["d"][:-1])
        compare(f"FastSim dt {step} µs × OpenModelica", observed, fine, midpoints)


if __name__ == "__main__":
    main()
