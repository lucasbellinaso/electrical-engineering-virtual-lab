# Scilab controller replay

This supplements the Modelica experiment in `README.md`. It feeds exactly the recorded synthetic inputs of the example's Script Studio `foc` function to a separately expressed Scilab implementation of the same specified equations. Unlike the Modelica comparison, this replay consumes the recorded inputs directly rather than independently regenerating them. Both implementations share the algorithm and update ordering; this is not an independently designed controller, Xcos diagram, plant, or closed-loop test.

From the repository root, with Node.js, Python 3 and Scilab CLI installed:

```sh
python3 scripts/validation/fastsim-foc-control/compare_scilab.py
# If needed: SCILAB_BIN=/path/to/scilab-cli python3 scripts/validation/fastsim-foc-control/compare_scilab.py
```

The temporary output directory is printed. The comparator checks 4,000 samples, finite values, the 1e-9 exploratory numerical-consistency tolerance, and saturation coverage. On FastSim main `7bc9490cc63a77157a8978e3c96a7fe3f662f260`, Node 24.24.0, Scilab 2024.1.0.988271013, maximum absolute errors were 9.11e-15 A for dq, 4.27e-14 rad/s for slip, 1.12e-16 Wb for flux, and 3.78e-15 for modulation. Scilab and Modelica agree on the saturation counts listed in `README.md`. These tiny differences are cross-language consistency for the same algorithm, not an overall FOC accuracy figure. No Xcos model is included.
