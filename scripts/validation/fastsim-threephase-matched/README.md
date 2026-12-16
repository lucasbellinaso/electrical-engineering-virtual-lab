# Matched motor parallel resistance: FastSim / OpenModelica

This experiment follows `../fastsim-threephase-zero`. It models the same 1 MΩ resistor in parallel with each equivalent stator inductance in the OpenModelica reference. It separates the terminal currents `i` (compared with FastSim ammeters) from the inductance currents `il` (used for rotor flux and torque). With `Leq = Ls + Lm - Lm²/(Lr+Lm)` the reference solves, for each phase,

```
i = il + Leq/rpar * der(il)
v = vn + Req*i + e + Leq*der(il)
```

The isolated star satisfies `ia+ib+ic=0`; the rotor-flux, back-EMF and torque equations match the continuous induction-machine equivalent. The diode equations are piecewise algebraic with finite off conductance and `noEvent`, as in the earlier exploratory reference. This independently expressed reference shares the same equivalent circuit and assumptions; it is a cross-implementation comparison, not an independent physical validation of the machine model.

The test checks all recorded gate transitions are periodic, excludes overlap, requires a FastSim diode split, and compares matched time-grid samples without interpolation. Currents and voltages exactly at gate edges are excluded because one-sided conventions differ and the parallel resistor allows terminal-current jumps. Torque and speed are included at all samples. Max error bounds are 0.03 A, 0.1 V, 0.001 N·m and 0.0001 rad/s; these exploratory bounds were set for the earlier comparison. Results do not prove agreement between samples or validate every switching scenario.

## Reproduce

With Node.js, Python 3 and OpenModelica (`omc` plus C/C++ compilers) in PATH, from the repository root:

```sh
python3 scripts/validation/fastsim-threephase-matched/compare.py 2
python3 scripts/validation/fastsim-threephase-matched/compare.py 1
python3 scripts/validation/fastsim-threephase-matched/compare.py 0.05
```

The script retains its generated `.mo`, solver output and FastSim CSV in the printed temporary directory. Simulation time is 5 ms, with 600 recorded gate transitions; 0.05 µs is 50 ns. The model uses idealized switches, finite off conductance and a 1 µs dead time. This is not a full FOC validation or a timing benchmark.

## Results

FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`; OpenModelica `v1.28.0-dev.beta.1.24+gc4fe18b.cmake`, tolerance `1e-10`. All exploratory bounds passed.

| Step | Worst current max | Worst voltage max | Torque max | Speed max |
|---|---:|---:|---:|---:|
| 2 µs | 2.18 µA | 22.8 nV | 0.672 µN·m | 0.199 µrad/s |
| 1 µs | 0.192 µA | 2.90 nV | 0.0458 µN·m | 0.00924 µrad/s |
| 0.05 µs | 0.200 µA | 4.889 mV | 0.0102 µN·m | 0.0114 µrad/s |

At 50 ns, 99,401 current/voltage samples per phase remain after excluding 600 exact gate-edge samples. At 3.15215 ms, within the phase-B current-extinction transient, FastSim gives 41.729260 V and OpenModelica 41.734149 V, a difference of -4.889 mV; terminal currents are 16.5415 nA and 16.5317 nA. The earlier ideal-inductor reference differed by 3.189 V at the same point. This supports the analytical explanation involving the previously unmatched parallel resistance, without proving that all remaining differences are numerical or that other cases pass.
