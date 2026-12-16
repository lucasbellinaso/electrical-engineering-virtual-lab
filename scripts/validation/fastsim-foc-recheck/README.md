# Recheck of existing 1 s closed-loop comparison

This repeats the existing `../fastsim-foc` reference and comparison on FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, Node 24.24.0, Scilab CLI 2024.1.0.988271013. The reference `../fastsim-foc/reference.sce` has SHA-256 `8cbf83ee75866bc3c8984429c31de3361a7ca9f2212b48339200f48da87fe5a1`. It is not a new independent model: it regenerates the 1 s start/ramp/load-step case documented in that directory, rather than copying its previously reported values. It includes a separately implemented sampled controller, idealized three-leg inverter and induction machine; Scilab's PWM/dead time are quantized to the fixed RK4 substep. FastSim's switch drops, regularization, event handling and mechanical integration differ from the reference, so the observed differences cannot be attributed solely to either solver. Recorded outputs are 10,001 control-period samples; ripple between them, event sides, energy and thermal behavior are not validated.

For the Scilab reference at 0.5 µs, over 0–1 s, observed errors (FastSim minus reference) were:

| FastSim electrical step | RMS three-phase current | Maximum current | RMS speed | Maximum speed |
|---:|---:|---:|---:|---:|
| 10 µs | 0.02269 A | 0.10454 A | 0.00452 rad/s | 0.02117 rad/s |
| 5 µs | 0.02243 A | 0.10304 A | 0.00447 rad/s | 0.02154 rad/s |
| 2 µs | 0.02240 A | 0.10285 A | 0.00446 rad/s | 0.02126 rad/s |
| 1 µs | 0.02239 A | 0.10254 A | 0.00445 rad/s | 0.02136 rad/s |

The 1 µs and 0.5 µs Scilab reference trajectories differ by 0.04578 A RMS and 0.19148 A maximum current, and 0.00825 rad/s RMS and 0.03622 rad/s maximum speed. This sensitivity is substantial compared with the errors above; neither pair alone establishes convergence of the reference. No new engineering acceptance limits were fixed before this rerun, so results are exploratory. See the original README for parameters, original results and reproducible commands.

## Additional reference refinement: 0.25 µs

The prior documented comparison stopped at 0.5 µs. With Scilab's substep reduced to 0.25 µs, the following errors were obtained on the same 10,001 control instants:

| FastSim electrical step | RMS three-phase current | Maximum current | RMS speed | Maximum speed |
|---:|---:|---:|---:|---:|
| 10 µs | 0.01103 A | 0.05583 A | 0.00200 rad/s | 0.01053 rad/s |
| 5 µs | 0.01057 A | 0.05464 A | 0.00198 rad/s | 0.01014 rad/s |
| 2 µs | 0.01054 A | 0.05522 A | 0.00196 rad/s | 0.00987 rad/s |
| 1 µs | 0.01053 A | 0.05535 A | 0.00197 rad/s | 0.00996 rad/s |

The 0.5 versus 0.25 µs Scilab reference difference is 0.02183 A RMS / 0.08986 A max for three-phase current and 0.00426 / 0.02004 rad/s for speed. These are lower than the corresponding 1 versus 0.5 µs differences, but remain comparable to, or larger than, the FastSim-versus-0.25 µs discrepancies. This is evidence of decreasing sensitivity in these two refinements, not a proof of convergence or a way to apportion residual errors.

To reproduce the additional refinement, after generating the FastSim CSVs as described in `../fastsim-foc/README.md`:

```sh
FOC_STEP=0.00000025 FOC_OUTPUT=/tmp/eevl-foc-ref025.csv scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
node scripts/validation/fastsim-foc/compare.mjs /tmp/eevl-foc-fast10.csv /tmp/eevl-foc-ref025.csv
# Repeat the comparator with the files produced for 5, 2 and 1 µs.
```

## Additional reference refinement: 0.125 µs

A further full 1 s run uses Scilab RK4 substeps of 0.125 µs (eight million substeps). Against this reference, over the 10,001 common controller instants:

| FastSim electrical step | RMS three-phase current | Maximum current | RMS speed | Maximum speed |
|---:|---:|---:|---:|---:|
| 10 µs | 0.00717 A | 0.02714 A | 0.00090 rad/s | 0.00382 rad/s |
| 5 µs | 0.00649 A | 0.02792 A | 0.00087 rad/s | 0.00414 rad/s |
| 2 µs | 0.00645 A | 0.02808 A | 0.00087 rad/s | 0.00386 rad/s |
| 1 µs | 0.00644 A | 0.02779 A | 0.00087 rad/s | 0.00397 rad/s |

The 0.25 vs 0.125 µs Scilab trajectories differ by 0.01042 A RMS / 0.04676 A max in phase current, and 0.00184 rad/s RMS / 0.00905 rad/s max in speed. For comparison, the 0.5 vs 0.25 µs differences are 0.02183 A and 0.00426 rad/s RMS. Thus these successive differences decrease when the reference step is halved, but the finest observed reference change remains larger than the FastSim-versus-reference RMS errors. Because PWM and dead time are still quantized and the models differ, this is not a rigorous error bound or proof of asymptotic convergence.

```sh
FOC_STEP=0.000000125 FOC_OUTPUT=/tmp/eevl-foc-ref0125.csv scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
node scripts/validation/fastsim-foc/compare.mjs /tmp/eevl-foc-ref025.csv /tmp/eevl-foc-ref0125.csv
node scripts/validation/fastsim-foc/compare.mjs /tmp/eevl-foc-fast10.csv /tmp/eevl-foc-ref0125.csv
```

The comparison `fastsim-foc-waveform` provides a separate 2 ms window of 1 µs waveform samples, including its voltage and switch-model caveats.
