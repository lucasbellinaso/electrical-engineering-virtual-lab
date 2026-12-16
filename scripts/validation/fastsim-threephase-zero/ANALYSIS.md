# Analysis of the voltage discrepancy at diode extinction

## Two different models near zero current

For phase B with both gates off and both diodes blocked, both models use an off-state conductance `Goff = 1e-9 S` per switch. Kirchhoff's law at the leg gives

`i_b = Goff*(100 - v_b) - Goff*v_b = Goff*(100 - 2*v_b)`.

Thus `Δv_b = -Δi_b / (2*Goff)`: 1 nA difference in terminal current corresponds to 0.5 V. At 3.15215 ms, the measured current difference is 6.37874 nA and the voltage difference is -3.18937 V, in agreement with this identity. The relatively large voltage difference is not evidence of a comparably large current error.

The FastSim induction-motor network also places `rpar = 1 MΩ` across each equivalent stator inductance by default (`devices.js`, `electricalElements`). The Modelica reference instead uses ideal flux equations without this parallel resistor. Around extinction, the resistor supplies a path for the inductor current and introduces a fast transient. For the parameters used here:

`Leq = (Ls + Lm) - Lm²/(Lr + Lm) = 0.011486503 H`

`tau ≈ Leq/rpar = 11.4865 ns`.

At 3.15215 and 3.15220 ms the difference in voltage is -3.18937 V and -0.04152 V respectively. Approximating the reference equilibrium as constant over 50 ns gives `tau_observed = 50 ns / ln(3.18937/0.04152) ≈ 11.52 ns`. The agreement is strong, but this is a local approximation in a coupled three-phase network, not an exact global time constant.

## Resistance variation

`investigate.mjs` is the same case as `fastsim.mjs`, with `RPAR` selecting the motor's parallel resistance. Run from the repository root:

```sh
RPAR=100000 node scripts/validation/fastsim-threephase-zero/investigate.mjs /tmp/zero-100k 0.05
RPAR=1000000 node scripts/validation/fastsim-threephase-zero/investigate.mjs /tmp/zero-1m 0.05
RPAR=10000000 node scripts/validation/fastsim-threephase-zero/investigate.mjs /tmp/zero-10m 0.05
```

The CSV reports phase voltage and current on the 50 ns grid; the reference equilibrium near this instant is approximately 44.919 V. Observed on the same source and tool versions as the README:

| `rpar` | Predicted `Leq/rpar` | FastSim voltage at 3.15215 ms | FastSim voltage at 3.15220 ms |
|---:|---:|---:|---:|
| 0.1 MΩ | 114.87 ns | 31.008 V | 35.916 V |
| 1 MΩ | 11.49 ns | 41.729 V | 44.877 V |
| 10 MΩ | 1.15 ns | 44.919 V | 44.919 V |

With 0.1 MΩ the current also reaches extinction earlier, so comparing voltages at the same times does not isolate the decay constant by itself. Nevertheless the slower relaxation and faster settling at 10 MΩ agree with the predicted resistance dependence. The resistor also changes the pre-extinction trajectory; for example at 3.15210 ms, with 1 MΩ the terminal currents are 51.33 µA and 82.40 µA for FastSim and the ideal reference. With a local slope near -2.65 kA/s, this 31.07 µA difference corresponds to about 11.7 ns of extinction-time displacement if the slope remains locally constant. Its precise causes have not been isolated.

The finite `rpar` explains the observed short voltage relaxation and establishes a material model mismatch. It does not by itself prove that all preceding current error is caused by `rpar`, nor does it independently establish the physical correctness of either model. Follow-up comparisons should include the same parallel resistance in the reference, assess its effect on motor states and torque, and separately quantify sensitivity to solver/event settings. The 50 ns bound failure in the original comparison remains an observed model-to-model difference, not a passed equivalence test.
