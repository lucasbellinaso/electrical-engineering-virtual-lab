# FOC switching-edge investigation

This extends `../fastsim-foc-waveform`, examining the same 0.600–0.602 s window of the 600 V closed-loop example, sampled at 1 µs (2,000 points). FastSim runs at a 1 µs electrical step with switching event resolution 1/256 of that step. Scilab's independently calculated PWM and dead time are quantized to a 0.25 µs RK4 grid. The Scilab model has idealized switches and diodes, while FastSim includes finite device drops, motor regularization and its own integration. Gate outputs describe commanded states, not which semiconductor or diode conducts.

`fastsim.mjs` instruments the FastSim switch traces without changing the source model; `reference.sce` records the idealized reference gate states in addition to its waveform. The comparator checks both waveform CSVs and the Scilab control samples are byte-identical to the previous uninstrumented capture. That previous comparison also checked the 1 s control trajectories, as documented in `../fastsim-foc-waveform`. This verification does not make the reference and FastSim models physically identical.

## Independent switching commands

Each of six switches had 40 corresponding transitions during the window (240 total), with equal initial states and transition polarities. Pairing transitions of each switch in temporal order gives maximum absolute timing difference **160.16 ns** and RMS **78.52 ns**. This is not the error of one PWM implementation: the controllers run independently, the reference quantizes transitions to 250 ns, and the numerical and physical models differ.

Among 2,000 1 µs voltage samples, seven differed by more than 100 V. At six of the seven instants, at least one gate state differed. At the remaining instant, 0.601642 s, all six commands agreed and the upper and lower switches of phase A were off. FastSim phase-A current was approximately −7.10 µA; Scilab's was +262.56 µA. FastSim reported `vab ≈ −264.48 V`, while the ideal-diode reference gave `−600 V`. This is consistent with the greater sensitivity of the floating/dead-time leg near zero current and the differences in diode assumptions, but does not prove a unique cause. The 100 V threshold is an exploratory classification chosen after the initial observation, not an acceptance bound.

The separate `../fastsim-matched-edges` experiment tests the two sides of 600 transitions with common gates and matched finite diode/motor regularization in a different, open-loop 100 V case. Its sub-millivolt-to-millivolt differences must not be transferred uncritically to this 600 V system.

## Reproduction

Requires Node.js, Python 3 and Scilab CLI. First follow `../fastsim-foc-waveform/README.md` to obtain `/tmp/foc-wave-fast.csv`, `/tmp/foc-wave-ref.csv`, `/tmp/foc-control-check.csv` and the validated original 0.25 µs control trajectory. Then, from the repository root:

```sh
node scripts/validation/fastsim-foc-edges/fastsim.mjs /tmp/foc-edges-fast.csv
FOC_STEP=0.00000025 FOC_OUTPUT=/tmp/foc-edges-controls.csv FOC_WAVE_OUTPUT=/tmp/foc-edges-ref.csv FOC_GATE_OUTPUT=/tmp/foc-edges-ref-gates.csv scilab-cli -nb -f scripts/validation/fastsim-foc-edges/reference.sce
python3 scripts/validation/fastsim-foc-edges/compare.py /tmp/foc-edges-fast.csv /tmp/foc-edges-fast.csv.gates.json /tmp/foc-edges-ref.csv /tmp/foc-edges-ref-gates.csv /tmp/foc-wave-fast.csv /tmp/foc-wave-ref.csv /tmp/foc-edges-controls.csv /tmp/foc-control-check.csv
```

All observed results use FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, Node.js 24.24.0, Scilab CLI 2024.1.0.988271013. Scilab runs can take several minutes.

## Replay of FastSim gates in the same 600 V window

To separate the effect of gate timing from the other differences, `schedule.py` exports the six recorded FastSim switch states at the 240 transition times plus the state at 0.6 s. In `replay.sce`, the existing Scilab model runs independently until 0.6 s, then the recorded switch sequence is imposed for the 2 ms window. The Scilab RK4 step is split at each recorded gate time, so replay does not round those edges to its 0.25 µs grid. The controller continues to update internally, but its independently computed PWM is not applied during this window: **this part is gate replay, not a closed-loop simulation**.

The reference still has its original state at 0.6 s, an ideal diode clamp, no motor-inductor parallel regularization and different switch drops. Therefore replay does not equalize the full plant or initial state. The comparison verifies all Scilab control-grid samples up to and including 0.6 s are unchanged by the replay implementation; it also checks 1,920 sample voltages where both relevant legs are commanded on against the prescribed ideal gate states. The sampled voltage conventions remain those described in `../fastsim-foc-waveform`.

| Comparison in the same 2 ms window | Samples with voltage difference >100 V | Maximum voltage difference | Three-phase current RMS difference |
|---|---:|---:|---:|
| Independently generated PWM | 7 / 2000 | 601.00 V | 7.91 mA |
| FastSim gates replayed by Scilab | 1 / 2000 | 264.48 V | 14.82 mA |

Thus six of the seven large sampled voltage differences disappear under gate replay. At the remaining point, 0.601642 s, phase A's switches are both off: FastSim gives approximately −264.48 V line voltage and −7.10 µA phase-A terminal current, while the ideal-diode replay gives 0 V and −3.82 mA. Different conduction, regularization and current trajectories remain plausible contributors; this experiment alone does not prove which one caused the residual. The **current RMS difference increased** in replay, so matching the gates does not make the plant trajectories fully equivalent. These are exploratory observations, not pass/fail criteria or a physical model certification.

After the previous commands generate the recorded gates:

```sh
python3 scripts/validation/fastsim-foc-edges/schedule.py /tmp/foc-edges-fast.csv.gates.json /tmp/foc-gates.csv
FOC_STEP=0.00000025 FOC_GATE_SCHEDULE=/tmp/foc-gates.csv FOC_OUTPUT=/tmp/foc-replay-controls.csv FOC_WAVE_OUTPUT=/tmp/foc-replay-wave.csv scilab-cli -nb -f scripts/validation/fastsim-foc-edges/replay.sce
python3 scripts/validation/fastsim-foc-edges/compare_replay.py /tmp/foc-edges-fast.csv /tmp/foc-edges-ref.csv /tmp/foc-replay-wave.csv /tmp/foc-replay-controls.csv /tmp/foc-edges-controls.csv /tmp/foc-gates.csv
```
