# Heatsink with prescribed heat: analytic thermal and energy check

This isolated FastSim case injects constant 100 W into a heatsink with `Rth=0.1 K/W`, `Cth=500 J/K`, initial and ambient temperature 40 °C. The analytic equations are `Cth*dT/dt = P-(T-Tamb)/Rth` and `T(t)=Tamb+P*Rth*(1-exp(-t/(Rth*Cth)))`; the time constant is 50 s and the limiting temperature is 50 °C. We simulate 500 s (10 time constants), with all thermal steps saved.

The temperature is compared point-by-point with that closed-form solution. Energy is independently checked at every sample using `P*t = Cth*(T-Tamb) + integral((T-Tamb)/Rth dt)`; the ambient heat integral is evaluated by trapezoidal quadrature on the recorded samples. This tests the prescribed-power thermal network and its sampled energy balance, not semiconductor-loss calculations or the complete inverter/motor energy balance. The 1e-6 °C temperature and 0.1 J energy residual thresholds are exploratory consistency checks and must not be interpreted as physical device accuracy.

Run from the repository root with Node.js:

```sh
node scripts/validation/fastsim-thermal-analytic/check.mjs 0.1
node scripts/validation/fastsim-thermal-analytic/check.mjs 0.05
```

Results on FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, Node 24.24.0:

| Step | Samples | Maximum temperature error | Maximum energy residual | Final temperature |
|---:|---:|---:|---:|---:|
| 0.1 s | 5,001 | 3.00e-12 °C | 0.001667 J | 49.999546 °C |
| 0.05 s | 10,001 | 4.01e-12 °C | 0.000417 J | 49.999546 °C |

The input is 50,000 J; at 500 s, approximately 4,999.773 J is stored and 45,000.227 J dissipated to ambient. Halving the step reduces the quadrature residual by roughly four, as expected for the trapezoid rule. The temperature is effectively exact here because the thermal network solves a linear constant-input system; it is not evidence that arbitrary coupled thermal models have this accuracy.
