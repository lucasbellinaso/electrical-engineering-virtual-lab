# Inverter and induction motor: mechanical load step

This extends `../fastsim-threephase-matched` with a resisting shaft torque changing from 0 to 2 N·m at 2.5 ms. Both systems start with zero flux and 152.36724369910496 rad/s, have the same 1 MΩ motor-inductor parallel resistance and use the same recorded periodic gates. PWM modulation is held constant; the 5 ms experiment is open loop, not a FOC speed-regulation test. The simplified switch/diode reference and model limitations are the same as in the matched case.

The 2, 1 and 0.5 µs grids have 2501, 5001 and 10001 samples per signal respectively. None places a current or voltage sample at a gate edge; gate-edge current and voltage samples are excluded by the comparison in general. The load change is aligned with all three simulation grids. Both scripts independently assert a post-step acceleration below −100 rad/s² so that a missing or incorrectly signed load does not silently pass; at 1 µs both report approximately −189.969 rad/s² over the first post-step interval. At 5 ms FastSim speed is 151.7832 rad/s, compared with 152.1648 rad/s in the otherwise identical 1 µs no-load case.

| Step | Worst current max | Worst voltage max | Torque max | Speed max |
|---|---:|---:|---:|---:|
| 2 µs | 2.06 µA | 21.6 nV | 0.645 µN·m | 0.181 µrad/s |
| 1 µs | 0.377 µA | 4.77 nV | 0.166 µN·m | 0.00353 µrad/s |
| 0.5 µs | 0.222 µA | 3.22 nV | 0.0902 µN·m | 0.00439 µrad/s |

All pass the same exploratory limits (0.03 A, 0.1 V, 0.001 N·m, 0.0001 rad/s). The grid comparison does not resolve all sub-step events, and the shared equivalent circuit is not an independent physical reference. Further tests should include a non-grid-aligned load step, other loads and closed-loop operation.

## Reproduce

Requires Node.js, Python 3 and OpenModelica (`omc` and C/C++ compilers). From the repository root:

```sh
for step in 2 1 0.5; do
  python3 scripts/validation/fastsim-threephase-load/compare.py "$step"
done
```

FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, OpenModelica `v1.28.0-dev.beta.1.24+gc4fe18b.cmake`, tolerance `1e-10`. Each run prints a temporary directory with the reference model and output files.
