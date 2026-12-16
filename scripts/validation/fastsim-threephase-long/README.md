# FastSim / OpenModelica: 5 ms three-phase inverter and induction motor

This extends the 1 ms experiment from PR #405 to 5 ms (50 PWM periods). It is an exploratory validation of the selected open-loop case, not a closed-loop FOC test or a performance benchmark. The motor starts at 1455 rpm with zero flux and no load; the three PWM modulators are constant (-0.7, -0.3, 0.7), at 10 kHz. FastSim uses switching events with 256 event divisions. OpenModelica receives equivalent periodic gates reconstructed from the recorded FastSim transitions; the script verifies all 600 transition times are periodic to within 1 ps, and checks the gate sequences for overlap.

The independently expressed OpenModelica model uses simplified switch relations and `noEvent` for diode polarity. For each of 100 dead intervals per phase, the script checks the signs at available recorded reference points and boundaries; this does not prove absence of zero crossings between those points. It compares currents, phase voltages, torque and speed on the common output grid without interpolation, excluding voltages exactly at switching edges. The prespecified maximum absolute error bounds are 0.03 A, 0.1 V, 0.001 N·m and 0.0001 rad/s. These are exploratory acceptance bounds, not calibrated uncertainty estimates.

## Reproduce

Requires Node.js, Python 3 and OpenModelica (`omc`, with C/C++ compilers) in PATH. From the repository root:

```sh
python3 scripts/validation/fastsim-threephase-long/compare.py 2
python3 scripts/validation/fastsim-threephase-long/compare.py 1
```

Temporary files and the generated reference model are retained in the printed `workdir`. The script fails on missing samples, invalid gate timing, possible sampled sign changes during dead time, or exceeding a bound.

## Observed results

On main commit `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, OpenModelica `v1.28.0-dev.beta.1.24+gc4fe18b.cmake`:

| FastSim step | Samples per signal | Worst current max | Worst phase voltage max | Torque max | Speed max |
|---|---:|---:|---:|---:|---:|
| 2 µs | 2501 | 66.67 µA | 0.668 µV | 2.30 µN·m | 0.520 µrad/s |
| 1 µs | 5001 | 66.67 µA | 0.668 µV | 2.33 µN·m | 0.530 µrad/s |

All bounds passed; none of these sample grids placed a voltage sample exactly on a switching edge. The largest current difference is already present at initialization, so refining the FastSim step alone does not remove it. The earlier warm-run timing comparison in PR #405 covers performance; the compilation and simulation times emitted by this script are not comparable benchmarks.
