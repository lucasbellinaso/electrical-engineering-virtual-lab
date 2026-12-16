# Closed-loop waveforms between controller samples

This extends `../fastsim-foc` / `../fastsim-foc-recheck` with a short, dense window from the same independently simulated 1 s starting trajectory. It compares the 2 ms after the 15 N·m load step, from 0.600000 to 0.601999 s: 20 PWM periods, with phase currents and line voltage recorded every 1 µs. FastSim uses a 1 µs electrical step with 256 event divisions, 10 µs mechanical step, and 1 ms thermal step. Scilab uses 0.25 µs fixed-step RK4 with PWM decisions and dead time quantized to that grid. The two controllers run independently, not from identical replayed gates.

The reference is a documented simplified ideal switching model; the FastSim example includes device drops and a parallel resistance in the motor network. For current, both implementations are compared at the same sample instants. For voltage, the FastSim reading is the recorded value at the grid instant, whereas the Scilab value is the ideal voltage used for the following 0.25 µs subinterval, chosen at its midpoint. Voltage differences near a switch must not be interpreted as an aligned comparison of the two one-sided limits. No interpolation or phase adjustment is used.

The instrumentation filters FastSim's recorded signals without changing the simulation. The comparator verifies its 20 common control-grid values against the original unfiltered FastSim 1 µs run, and verifies all 6,021 control-grid rows of the instrumented Scilab run against the original 0.25 µs trajectory. It aborts on any difference above 1e-10. This check limits instrumentation risk; it does not make the two physical models equivalent.

## Results

On main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, Node.js 24.24.0 and Scilab 2024.1.0.988271013, for 2,000 matched sample times:

| Quantity | Maximum absolute difference | RMS difference |
|---|---:|---:|
| Phase a current | 0.02029 A | 0.00882 A |
| Phase b current | 0.01846 A | 0.00953 A |
| Phase c current | 0.01050 A | 0.00433 A |
| Line voltage `vab`, sampled conventions above | 601.00 V | 33.74 V |

The RMS error pooling all three current phases and sample times is 0.00791 A. Seven voltage samples differ by more than 100 V. Across each 100-sample PWM period, the difference of the two **sample means** has maximum 12.00 V and RMS 4.71 V; these are grid estimates, not exact integrals over switching intervals. Large instantaneous voltage differences can result from edge displacement, differing one-sided conventions, diode/blocking behavior and model assumptions; this test does not apportion the cause. No engineering acceptance limit was selected in advance, so these are exploratory results. Results are specific to this window and do not prove agreement between samples.

![Three PWM periods after the load step](waveform.svg)

The current panels connect sampled points for readability; the voltage panel shows samples, not continuously reconstructed switching transitions. The Scilab model's switching voltage does not include the device drops present in FastSim.

## Reproduce

Requires Node.js, Python 3, Scilab CLI, and optionally Matplotlib for the SVG. The two Scilab runs can take several minutes. From the repository root:

```sh
node scripts/validation/fastsim-foc/fastsim.mjs /tmp/foc-fast1.csv 1
FOC_STEP=0.00000025 FOC_OUTPUT=/tmp/foc-original.csv scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
node scripts/validation/fastsim-foc-waveform/fastsim.mjs /tmp/foc-wave-fast.csv
FOC_STEP=0.00000025 FOC_OUTPUT=/tmp/foc-control-check.csv FOC_WAVE_OUTPUT=/tmp/foc-wave-ref.csv scilab-cli -nb -f scripts/validation/fastsim-foc-waveform/reference.sce
python3 scripts/validation/fastsim-foc-waveform/compare.py /tmp/foc-wave-fast.csv /tmp/foc-wave-ref.csv /tmp/foc-fast1.csv /tmp/foc-control-check.csv /tmp/foc-original.csv
python3 scripts/validation/fastsim-foc-waveform/plot.py /tmp/foc-wave-fast.csv /tmp/foc-wave-ref.csv /tmp/foc-waveform.svg
```

The waveform reference is an instrumented copy of `../fastsim-foc/reference.sce` that stops at 0.602 s; the control-grid consistency check detects changes to its trajectory. The comparison intentionally stops at the common last sample 0.601999 s: FastSim also records 0.602 s, which the subinterval reference does not.
