# FOC dead-time residual with aligned electrical model and initial state

This follows `../fastsim-foc-edges`, where replaying the 600 V FastSim gates in Scilab left one sampled voltage difference above 100 V. The Scilab model uses ideal diode clamps and no motor/filter parallel regularization; it was also independently initialized for the preceding 0.6 s. Here the goal is to distinguish those differences from gate timing, not to demonstrate independent physical accuracy.

`fastsim.mjs` runs the same FOC example and records the 2 ms window from 0.6 to 0.602 s, six gate traces and a snapshot at 0.6 s of the six electrical inductor currents, rotor flux and speed. It inserts an observer into **temporary copies** of the runner and engine. For the 1 µs run, the comparator repeats the earlier non-snapshot gate-trace run and checks waveform and gate CSV/JSON byte-for-byte; the output does not change. The snapshot contains only states needed for the replay.

The generated OpenModelica model starts from that snapshot and receives the 240 recorded FastSim gate transitions. It separately models the three 1 mH filter inductors and three equivalent motor inductors, with 1 MΩ across each, filter resistance, motor resistance and rotor flux, speed, and a 15 N·m resisting load. Its switch model uses `Ron=1 mΩ`, `Roff=10 MΩ` and diode forward drop 1 V, matching the basic electrical parameters of the FastSim example. Equations are independently expressed, but the topology and initial state deliberately match FastSim. The reference uses `noEvent` on the diode-region equations and ignores some negligible off-state effects when a switch is on; it is not an independently validated semiconductor model or full closed-loop simulation. Thermal feedback and semiconductor losses are not replayed.

FastSim electrical steps of 1 and 0.5 µs both record on a 1 µs grid; its mechanical updates remain every 10 µs. The comparator verifies all six commanded gate states at every non-edge sample, and excludes points within 0.1 ns of a gate edge for current/voltage. It compares speed only at the 10 µs mechanical update instants, because FastSim holds that signal between updates while Modelica evolves continuously. No interpolation is used. For the 1 µs run four of 2,001 electrical samples are excluded; for 0.5 µs none are excluded. This is an exploratory numerical comparison without a preselected engineering acceptance threshold.

## Results

On FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, Node.js 24.24.0, OpenModelica `v1.28.0-dev.beta.1.24+gc4fe18b.cmake`, tolerance 1e-10:

| FastSim step | Max phase-current difference | Max line-voltage difference | Max speed difference at 10 µs instants | Gate-state checks |
|---:|---:|---:|---:|---:|
| 1 µs | 0.858 mA | 6.678 mV | 0.000222 rad/s | 11,982 |
| 0.5 µs | 0.858 mA | 0.942 mV | 0.000222 rad/s | 12,006 |

The maximum voltage difference is at 0.601642 s, the same time as the residual in the ideal Scilab replay. At 1 µs, FastSim reports `vab = −264.480154 V`, OpenModelica `−264.486832 V`. At 0.5 µs they report `−264.485465 V` and `−264.486407 V`. The phase-current maxima change little on halving the electrical step; the experiment does **not** show convergence of all quantities. At 1 µs, tightening the OpenModelica tolerance from 1e-10 to 1e-11 changes the maximum voltage difference from 6.678 to 6.302 mV and maximum current difference from 0.857923 to 0.857849 mA. This is only one reference-tolerance refinement.

At the critical sample, the two phase-A gate commands are off. The phase current in the 1 µs run is approximately −7.103 µA (FastSim) and −7.102 µA (Modelica). With both devices blocked, two 10 MΩ off paths give `ia = G*(600 − va) − G*va`, `G=1e-7 S`; hence `va=(600*G − ia)/(2*G)`, about 335.5 V. Phase B is near 600 V, explaining a line voltage near −264.5 V rather than an ideal clamp. The 1.336 nA current difference predicts approximately 6.678 mV voltage difference from the same relation, consistent with the measured 6.678 mV. This explains the observed sample under these modeled assumptions; it does not establish a unique cause for every earlier current difference or validate physical device parasitics.

![Sampled dead-time comparison](deadtime.svg)

Points are connected for readability, not to reconstruct exact discontinuities between 1 µs samples. The Scilab trace is the previous gate replay with ideal diode and independently evolved pre-window state; it is included to show the hypothesis change, not as a fully matched third reference.

## Reproduce

Requires Node.js, Python 3 and OpenModelica with C/C++ compilers:

```sh
python3 scripts/validation/fastsim-foc-aligned/compare.py 1
python3 scripts/validation/fastsim-foc-aligned/compare.py 0.5
python3 scripts/validation/fastsim-foc-aligned/compare.py 1 1e-11
```

Each command prints a temporary directory containing the generated `Aligned.mo`, recorded gates, state snapshot and CSVs. To regenerate the SVG, first reproduce the Scilab gate replay using `../fastsim-foc-edges/README.md`, then pass the `fast.csv`, `Aligned_res.csv`, Scilab replay CSV and output filename to `plot.py`; Matplotlib is required.
