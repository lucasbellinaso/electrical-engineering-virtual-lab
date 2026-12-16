# Inverter and induction motor: initial-speed scenarios

This extends `../fastsim-threephase-matched` to three initial angular velocities, with the same 1 MΩ parallel resistance in both motor models, identical periodic gate transitions, and common output-grid samples. Flux is initially zero, modulation is held constant, and the load torque is zero. These are 5 ms open-loop transients, not closed-loop FOC or steady-state slip/load tests. The reference uses the same simplified switches and `noEvent` diode relations described in the matched experiment; it is a cross-implementation test, not a physical measurement.

The earlier exploratory limits are 0.03 A, 0.1 V, 0.001 N·m and 0.0001 rad/s. Maximum absolute errors below are over each entire run, taking the worst of the three phases for current and voltage. Current and voltage samples exactly at gate edges are excluded (none for these particular 1 µs/2 µs grids); torque and speed include all samples. The tests check 600 recorded gate transitions, periodicity and no gate overlap. A diode split is not required in every scenario.

| Initial speed | Step | Current max | Voltage max | Torque max | Speed max |
|---|---:|---:|---:|---:|---:|
| 0 rad/s | 2 µs | 0.123 µA | 2.23 nV | 2.03 µN·m | 0.132 µrad/s |
| 0 rad/s | 1 µs | 0.0694 µA | 1.69 nV | 0.0128 µN·m | 0.00312 µrad/s |
| −152.367 rad/s | 2 µs | 4.07 µA | 41.7 nV | 1.44 µN·m | 0.0885 µrad/s |
| −152.367 rad/s | 1 µs | 0.161 µA | 2.61 nV | 0.0632 µN·m | 0.00389 µrad/s |
| 300 rad/s | 2 µs | 2.48 µA | 25.8 nV | 1.37 µN·m | 0.0597 µrad/s |
| 300 rad/s | 1 µs | 0.168 µA | 2.68 nV | 0.0537 µN·m | 0.00911 µrad/s |

All bounds passed. These grids do not sample the entire sub-step trajectory; phase voltage at a brief diode-extinction transient may differ more than these maxima. FastSim reports 0 diode splits in the stationary and reverse cases; in the 300 rad/s case it reports 1 at 2 µs and 2 at 1 µs. This counter depends on step subdivision and is not a count of physical events in a step-independent reference.

## Reproduce

Requires Node.js, Python 3 and OpenModelica (`omc` plus C/C++ compilers). From the repository root:

```sh
for scenario in standstill reverse high; do
  for step in 2 1; do
    EEVL_CASE=$scenario python3 scripts/validation/fastsim-threephase-speeds/compare.py "$step"
  done
done
```

FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`; OpenModelica `v1.28.0-dev.beta.1.24+gc4fe18b.cmake`, tolerance `1e-10`. Each run prints a temporary directory with the generated Modelica and raw results. This is not a benchmark.
