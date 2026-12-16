# Diagnosing the residual current difference: mechanical update interval

This investigates the approximately 0.858 mA maximum current discrepancy in `../fastsim-foc-aligned`, not a new physical validation. As in that case, the independent OpenModelica equations use the six gate traces, electrical and mechanical state snapshot, filter and motor parallel resistances, and basic switch/off-diode parameters from the FastSim example. Each replay covers 0.600–0.602 s after the 15 N·m resisting-load step. The comparator checks the six gate states on the common 1 µs output grid and excludes points within 0.1 ns of a gate transition for the electrical metrics.

There are two modes:

- **`continuous`**: OpenModelica integrates the mechanical equation continuously. FastSim holds the speed fed to its motor model between mechanical updates, as observed in `engine.js` (`wmOf`, `fillMech`, and the `k % mechDec` update). Speed errors in the table are measured at corresponding mechanical update instants. The initial snapshot and replayed gates come from each FastSim run, so the three rows have slightly different pre-0.6 s histories; this is a sensitivity experiment rather than a pure single-variable replay with identical trajectories.
- **`held`**: in the OpenModelica replay, speed is prescribed from the FastSim speed trace, held between mechanical updates. The comparator verifies equality of the speed input at all 2,001 recorded 1 µs samples. Gates, initial state and all other equations are the same as the corresponding FastSim run. This deliberately uses the FastSim speed as input to isolate its influence; it is **not** an independent mechanical or closed-loop validation.

## Results

FastSim electrical step 1 µs, OpenModelica tolerance 1e-10. The maximum current error is the worst of phases a/b/c; speed is in rad/s. All values are exploratory; no engineering acceptance thresholds were selected before the investigation.

| Mechanical step | Reference speed | Maximum current difference | RMS phase-a current difference | Max speed difference at updates |
|---:|---|---:|---:|---:|
| 10 µs | Continuous | 0.858 mA | 0.485 mA | 0.000222 |
| 5 µs | Continuous | 0.429 mA | 0.243 mA | 0.000111 |
| 1 µs | Continuous | 0.0860 mA | 0.0487 mA | 0.0000223 |
| 10 µs | FastSim speed replay | 0.000270 mA | 0.000151 mA | below 5e-14 |

With the same 10 µs held-speed replay but FastSim electrical step 0.5 µs, the maximum phase-current difference is 0.000187 mA. The 10 µs case's largest difference in line voltage increases from 6.68 mV with the continuous mechanical model to 10.64 mV in the held-speed replay; this sample is near diode-current extinction and is highly sensitive to nanoampere differences. Consequently, matching the speed does not imply every quantity monotonically improves.

The response is consistent with the implementation's sampled electromechanical coupling. Immediately after the load step the Modelica acceleration is approximately −1,153 rad/s². A 10 µs speed hold can therefore differ from a continuously evolving speed by order 0.0115 rad/s; the largest observed difference on the 1 µs output grid is 0.01065 rad/s, between mechanical updates. At the snapshot the rotor-flux magnitude and machine parameters imply an induced-voltage sensitivity `p*(Lm/Lrr)*|psi_r| ≈ 1.831 V/(rad/s)`, so that speed difference can produce an instantaneous counter-EMF difference on the order of 19.5 mV. This order-of-magnitude check supports the observed mechanism but is not a separate calculation of the 0.858 mA peak.

The approximately proportional reduction with mechanical step, together with the large reduction when replaying the held speed, identifies the speed hold as the **dominant contributor in this specific replay**. It does not show that the FastSim method is incorrect, characterize every operating case, quantify unobserved peaks, or identify all remaining numerical differences. Whether to reduce the default mechanical step or introduce a predictive speed coupling requires separate accuracy, performance, and stability tests.

## Reproduce

Node.js, Python 3, OpenModelica `omc` and C/C++ compilers are required. The helper derives each Modelica model and snapshot in a printed temporary directory. It uses FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, Node.js 24.24.0 and OpenModelica `v1.28.0-dev.beta.1.24+gc4fe18b.cmake`.

```sh
for mechanical_us in 10 5 1; do
  python3 scripts/validation/fastsim-foc-diagnose/compare.py 1 1e-10 "$mechanical_us" continuous
done
python3 scripts/validation/fastsim-foc-diagnose/compare.py 1 1e-10 10 held
python3 scripts/validation/fastsim-foc-diagnose/compare.py 0.5 1e-10 10 held
```

The 1 µs electrical / 10 µs mechanical run also checks its snapshot-observer waveform and gate traces against the earlier non-snapshot run byte-for-byte. Other mechanical-step cases do not perform that baseline check, because they deliberately use different settings.
