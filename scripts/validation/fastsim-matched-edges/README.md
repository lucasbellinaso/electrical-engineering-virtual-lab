# Common-gate comparison on both sides of transitions

This extends `../fastsim-threephase-matched`, using its 5 ms open-loop inverter/motor case and independently expressed OpenModelica reference. All six FastSim gate traces are replayed in Modelica after periodicity checks. The experiment retains 100 V DC, 10 kHz PWM, 1 µs dead time, finite diode off-conductance and 1 MΩ motor-inductor parallel resistance in both models. It includes one FastSim diode split. It is **not** the 600 V closed-loop example and does not by itself establish the cause of the closed-loop voltage discrepancies.

For each of the 600 individual gate transitions, the script compares terminal current and phase voltage of the affected phase at 50 ns and 100 ns on either side. These are two nearby sample points, not the exact mathematical left and right limits at the edge; zero-crossing dynamics can change substantially in 50 ns. FastSim's simulation and recording step is 50 ns, and Modelica is sampled on the same grid. The script confirms all six reference gate states against recorded FastSim states at each point (7,200 state checks per offset), and uses no waveform interpolation. Multiple nearby device events or diode transitions remain part of the measured waveform.

| Distance from edge | Max voltage difference before | Max voltage difference after | Max current difference, either side | Max difference in voltage change |
|---|---:|---:|---:|---:|
| 50 ns | 0.432 mV | 2.97 nV | 0.197 µA | 0.432 mV |
| 100 ns | 4.889 mV | 2.97 nV | 0.197 µA | 4.889 mV |

The largest pre-edge voltage differences occur near phase-B diode-current extinction at 3.15225 ms, which is already analyzed in `../fastsim-threephase-zero/ANALYSIS.md`. The observation supports close agreement for this particular reference and commanded gate sequence; it is not a proof for all switching conditions. The inherited exploratory bounds are 0.1 V and 0.03 A for pointwise differences. The bound for a change across an edge is 0.2 V, the sum of the two 0.1 V pointwise bounds, not a separately calibrated tolerance.

## Reproduce

Requires Node.js, Python 3, OpenModelica (`omc` and C/C++ compilers) and the repository's JavaScript dependencies. From the repository root:

```sh
python3 scripts/validation/fastsim-matched-edges/compare.py
```

It runs the 50 ns experiment, retains the generated reference and CSV files in the printed temporary directory, then reports both offsets. Observed on FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, Node.js 24.24.0, OpenModelica `v1.28.0-dev.beta.1.24+gc4fe18b.cmake` (tolerance 1e-10). The separate `../fastsim-foc-edges` investigation addresses timing differences in the 600 V closed-loop example.
