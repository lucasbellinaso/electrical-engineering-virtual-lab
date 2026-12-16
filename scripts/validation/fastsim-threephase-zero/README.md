# Diode-current extinction during inverter dead time

This exploratory case extends the 5 ms, three-phase motor comparison in the adjacent `fastsim-threephase-long` directory. It uses constant modulators (-0.5, -0.05, 0.5); other parameters, gates and tolerances are as in that case. FastSim reports one `diodeSplits` event. Around 3.152 ms, phase B current falls close to zero during dead time and the output leg moves into a floating state. This is current extinction, not evidence of a sign reversal.

The independently written OpenModelica reference adds an off-conductance of 1e-9 S on each side of the open leg, giving a finite floating region between the diode thresholds. This avoids the discontinuous two-state polarity model, which did not finish in an exploratory run. The finite-conductance algebraic reference uses `noEvent` and an adaptive solver, and has not been independently validated against another simulator; its narrow transition region deserves further investigation. Results compare common grid points without interpolation and exclude voltages exactly on gate edges. The implementation verifies periodic recorded gates, no gate overlap, at least one FastSim diode split, sample availability, finite values, and the same exploratory error bounds as the preceding case. The bounds are not measurement uncertainties.

Run from the repository root with Node.js, Python 3 and OpenModelica (`omc` and C/C++ compilers):

```sh
python3 scripts/validation/fastsim-threephase-zero/compare.py 2
python3 scripts/validation/fastsim-threephase-zero/compare.py 1
python3 scripts/validation/fastsim-threephase-zero/compare.py 0.25
python3 scripts/validation/fastsim-threephase-zero/compare.py 0.05
```

The last command intentionally returns a nonzero status when the voltage bound is exceeded. Generated files and the Modelica model are retained in the printed temporary directory. These commands are manual research experiments, not CI tests or timing benchmarks.

## Results

With FastSim based on main `7bc9490cc63a77157a8978e3c96a7fe3f662f260` and OpenModelica `v1.28.0-dev.beta.1.24+gc4fe18b.cmake`, the 2 µs, 1 µs and 0.25 µs grids meet the bounds. At 0.05 µs, maximum current difference is 66.67 µA, while phase B voltage differs by **3.189 V** at 3.15215 ms, exceeding the 0.1 V bound. The RMS phase B voltage error is 0.0101 V over 99,401 non-edge samples. The 0.05 µs experiment excluded 600 gate-edge voltage samples per phase.

At this point FastSim gives 41.729 V and the reference 44.919 V, while currents are 16.54 nA and 10.16 nA respectively. By 3.15220 ms the voltages are approximately 44.877 V and 44.918 V. Coarser grids miss this short discrepancy. These observations do not identify which solver or approximation causes it; convergence of the event handling and an independent reference are needed before drawing that conclusion.
