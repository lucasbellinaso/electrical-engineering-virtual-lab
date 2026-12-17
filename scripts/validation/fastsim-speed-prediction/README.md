# Experimental prediction of motor speed between mechanical updates

This experiment follows PR #413's diagnosis: a motor receives a held speed between FastSim mechanical-network updates. It compares that existing behavior (`held`) with a research-only causal extrapolation (`extrapolate`). It changes **no shipped simulator code or defaults**: `variant.mjs` creates an instrumented temporary engine copy, and fails if expected source anchors change.

At each mechanical update, the experimental variant estimates acceleration from the two most recent mechanical speeds and the mechanical interval. During the next interval it extrapolates speed linearly, evaluated at the electrical substep midpoint for motor EMF prediction and rotor-flux integration. At the beginning, the estimated acceleration is zero; the prediction is limited to the current mechanical interval. The controller and reported mechanical speed still use the normal held mechanical signal. A sudden load or source event can make the previous acceleration stale. This proposal is in addition to the existing `physicalCoupling: predictive`; it is not a new supported simulation option.

## Accuracy experiment

The complete FastSim inverter/motor example evolves from t=0. For each mode and mechanical step, capture the actual electrical states, rotor flux, speed and commanded gates at the beginning of a 2 ms window. A separately expressed OpenModelica reference starts from that snapshot, uses that run's recorded gates and matches the 600 V circuit, off-state conductance, filter and motor 1 MΩ regularization. It integrates the mechanical model continuously. Both implementations share model assumptions; the reference is not a physical measurement. Each method runs its own closed loop before the snapshot, so their gates and starting states may differ; within each comparison the reference replays the gates belonging to that run.

FastSim electrical step is 1 µs, event resolution 1/256 step, thermal interval 1 ms, OpenModelica tolerance 1e-10. Electrical outputs are compared on the common 1 µs grid, excluding current/voltage points within 0.1 ns of a commanded edge; torque is compared on all points. Reported speed is compared at mechanical update instants, since the normal output is held between those instants. All six commanded states are checked at every non-edge point. Every window is short and does not establish full-run closed-loop error, physical accuracy, stability over arbitrary events, or continuous-time maxima. No engineering acceptance threshold was selected before these exploratory runs.

### Mechanical step 10 µs: four operating windows

Maximum absolute differences versus the corresponding 2 ms Modelica replay. Current is the worst of three phases; torque is electromagnetic torque.

| Window start | Condition | Current held / extrapolated | Torque held / extrapolated | Speed held / extrapolated |
|---:|---|---:|---:|---:|
| 0.02 s | Magnetization, near zero speed | 0.083 / 0.083 µA | 0.0124 / 0.0124 µN·m | 0.00101 / 0.00101 µrad/s |
| 0.1 s | Acceleration | 607 / 0.478 µA | 1.807 mN·m / 1.485 µN·m | 149 / 0.337 µrad/s |
| 0.6 s | 15 N·m load step | 858 / 8.31 µA | 2.767 mN·m / 25.8 µN·m | 222 / 2.31 µrad/s |
| 0.9 s | Loaded regime | 4.14 / 0.439 µA | 12.97 / 1.37 µN·m | 1.26 / 0.963 µrad/s |

The voltage difference around diode-current extinction is not monotonically improved: in the 0.6 s window its sampled maximum is 6.68 mV held versus 9.83 mV extrapolated. These values are sensitive to tiny changes in off-state current.

### Sensitivity of current error to mechanical step

Worst phase-current maximum, in µA. Magnetization was additionally checked at 10 µs only.

| Window | Mechanical step | Held | Extrapolated |
|---:|---:|---:|---:|
| 0.1 s | 10 / 5 / 1 µs | 607.1 / 303.6 / 60.67 | 0.478 / 0.107 / 0.0508 |
| 0.6 s | 10 / 5 / 1 µs | 857.9 / 429.0 / 86.02 | 8.314 / 2.078 / 0.283 |
| 0.9 s | 10 / 5 / 1 µs | 4.136 / 2.236 / 0.633 | 0.439 / 0.375 / 0.347 |

Near steady state, at a 5 or 1 µs mechanical interval, the maximum speed difference at mechanical instants is slightly larger with extrapolation; it remains below 1 µrad/s in these runs. Therefore extrapolation is not uniformly superior for every metric. The small results near the numerical floor are not measurements of physical machine accuracy.

`accuracy-results.json` retains the full metrics. The 10 µs mechanical cases were rerun on the pinned revision after updating the local dependencies and their output CSVs and gate traces were byte-identical to the original results. The predicted mode's preallocated acceleration-history storage was compared with the original temporary predictor: waveforms and gates were byte-identical for all four 10 µs cases plus the 5 and 1 µs mechanical cases in the acceleration, load and regime windows. The 1/5 µs mechanical cases were rerun with the updated editor dependency; an extra trailing newline in previously fetched unchanged modules was later removed and does not alter JavaScript semantics.

## Timing methodology

`benchmark.mjs` runs both methods in the same Node process, sequentially, with full 1 s simulations, 1 µs electrical step, 100 µs recording interval, identical model and solver settings, and no post-processing. Each method/mechanical-step configuration receives two warmups and five measured runs. The order alternates methods and rotates mechanical steps, and an explicit garbage collection occurs between runs outside the timing interval when launched with `--expose-gc`. Measured wall time includes `runModel` initialization/model compilation, simulation and recording; it does not include browser rendering or script post-processing. This is not a Modelica timing comparison. CPU scheduling, host load, JIT and GC still contribute noise; raw runs and medians are retained rather than interpreting very small differences as significant.

### Observed timing

The isolated run used Linux x86-64, an AMD EPYC 9V74 environment, Node 24.24.0 and explicit GC between runs. All cases execute 1,000,000 electrical steps and 120,000 recorded switching events; the number of diode splits differs slightly between modes because their trajectories differ. Each cell reports the median of five measured runs, followed by the minimum–maximum range. The complete warmup and measured records are in `benchmark-results.json`.

| Mechanical step | Held, seconds | Extrapolated, seconds | Difference of medians |
|---:|---:|---:|---:|
| 10 µs | 5.249 (5.016–5.437) | 5.329 (5.257–5.483) | +1.5% |
| 5 µs | 5.387 (5.267–5.462) | 5.264 (5.249–5.381) | −2.3% |
| 1 µs | 5.534 (5.337–6.180) | 5.536 (5.233–6.006) | +0.05% |

The ranges overlap and the five samples are insufficient to establish small performance differences. This Node result does not establish performance in the browser or across devices. The benchmark compares the complete runs described above; its timing must not be mixed with the 2 ms reference replay accuracy measurements.

## Reproduce

Run from the repository root with Node.js, Python 3, OpenModelica `omc` and C/C++ compilers. The FastSim source revision used is `c686029f936e983e0820ea20498434396483e283`; Node 24.24.0 and OpenModelica `v1.28.0-dev.beta.1.24+gc4fe18b.cmake` were used.

```sh
# window start, mode and mechanical step can be changed as in the tables
python3 scripts/validation/fastsim-speed-prediction/compare.py 1 1e-10 10 held 0.6
python3 scripts/validation/fastsim-speed-prediction/compare.py 1 1e-10 10 extrapolate 0.6
node --expose-gc scripts/validation/fastsim-speed-prediction/benchmark.mjs
```

Additional windows: `0.02`, `0.1`, `0.6`, `0.9`; mechanical steps `10`, `5`, `1`. The saved accuracy table covers 10 µs only for 0.02 s and all three steps for the other windows. After those runs, main advanced to `1480bad15d4ceb715962ea3866117f73543d4689`; among the static imports of this experiment only the FastSim editor-domain module changed. A spot check of the 0.6 s window at 1/10 µs with both held and extrapolated speed gave byte-identical waveform and gate outputs. The timed runs and full accuracy dataset remain explicitly attributed to `c686029f936e983e0820ea20498434396483e283`. Temporary reference models and raw files are retained in each printed work directory. `collect.py` shows how the saved JSON was assembled from the named run logs.
