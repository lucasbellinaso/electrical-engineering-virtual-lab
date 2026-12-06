# Experimental shared schematic infrastructure

The initial electrical adapter in assets/js/schematic/layout.js exports
layoutElectrical(components, {routing: 'auto'|'spice'|'astar'}). The default
tries the spice-ts layout and uses the bounded MST/A* alternative when it
reduces geometric conflicts without leaving unrouted nets. Each component has a unique string id, type
(R, L, C, V, I, D), optional displayValue string, and two ports with unique
local ids and string net identifiers. Port order is positive/negative or
anode/cathode for directional devices. Ground is net "0". The input is not
modified. The result contains positioned components, pins, orthogonal wire
segments, logical nets, bounds and warnings. No simulation is performed.

renderElectricalSvg(layout) produces static SVG using local symbol geometry.
It rejects known ambiguous layouts. Net labels are repeated at pins, including
ground; no global junction dots are used. This is not a complete schematic
editor or a guarantee of collision-free routing. Labels may overlap. The
upstream electrical heuristics are not a generic physical-domain layout.
Unsupported device types are rejected rather than losing terminals.

Original pinned MIT sources and precompiled JavaScript are under
assets/vendor/spice-ts/schematic; five tscircuit SVG assets are included
separately, with provenance. No runtime dependencies or build are required.
The tscircuit Manhattan minimum spanning tree algorithm is vendored under
assets/vendor/tscircuit/schematic-trace-solver. EEVL's own bounded A* router
uses it to select terminal pairs, detour around bodies and avoid foreign nets.
The complete upstream tscircuit solver pipeline is not included.
No existing application consumes this experimental API yet.

Validation: tests/schematic-foundation.test.mjs, tests/schematic-layout.test.mjs,
and tests/schematic-routing.test.mjs. Browser visual validation, generalized
ports, custom symbols, full junction placement and routing completeness remain
pending. Do not claim support for arbitrary circuits.

## tscircuit pin geometry: y axis verification

Question: in `assets/vendor/tscircuit/schematic-symbols/generated/*.json`, is
`refblocks`/`paths` y up or down relative to the SVG of the same symbol?

**Finding: JSON y points UP; SVG y points DOWN.** Converting a JSON pin to EEVL
screen coordinates (y down) is `(x, -y)` times the unit scale. Method
(`scripts/verify-tscircuit-orientation.mjs`, no DOM, no eval): parse the SVG
numerically (nested `transform`s, path `d`, `line`, `rect`, `circle`; red
`refblock-*` circles and red debug crosses/rectangles give the pins), then fit
the SVG point cloud to the JSON point cloud with the 8 dihedral maps (4
rotations, with and without reflection), free uniform scale and translation.
A best fit with determinant -1 means the two y axes have opposite senses. Fits
with equal residual for both determinants are mirror-symmetric symbols and give
no evidence. Residuals are in JSON units (symbol width about 1). Reproduce with
`node scripts/verify-tscircuit-orientation.mjs`; asserted by
`tests/editor-analog-domain.test.mjs`.

Result: 12 symbols discriminate and all 12 give determinant -1 (y flipped);
none gives +1. 10 are indeterminate (mirror-symmetric within tolerance) and 2 (`opamp_no_power`,
`potentiometer`) fit poorly (JSON `bounds` and SVG disagree; no verdict, not
used). Corroboration: `npn_bipolar_transistor.svg` is a debug rendering in JSON
units whose pins match the JSON refblocks exactly under (x,y) -> (-y,-x), a
reflection (JSON collector `top1` at y=+0.55; SVG pin 1 at y=-0.29, drawn
rotated). This also shows that some SVGs are drawn rotated 90 degrees relative
to their JSON, so pins must be taken from the JSON, never from SVG position.

| Symbol | JSON/SVG pins | Best fit (rot a,b,c,d) | det | Residual | Opposite-det residual | Verdict |
|---|---|---|---|---|---|---|
| battery | 2/2 | [1,0,0,-1] | -1 | 0.029 | 0.030 | indeterminate (mirror-symmetric) |
| capacitor | 2/2 | [1,0,0,1] | 1 | 0.031 | 0.031 | indeterminate (mirror-symmetric) |
| capacitor_polarized | 2/2 | [1,0,0,-1] | -1 | 0.052 | 0.081 | **JSON y up** |
| current_source | 2/2 | [1,0,0,-1] | -1 | 0.050 | 0.050 | indeterminate (mirror-symmetric) |
| diode | 2/2 | [1,0,0,1] | 1 | 0.011 | 0.011 | indeterminate (mirror-symmetric) |
| fuse | 2/2 | [1,0,0,-1] | -1 | 0.014 | 0.014 | indeterminate (mirror-symmetric) |
| ground | 1/1 | [1,0,0,-1] | -1 | 0.011 | 0.022 | **JSON y up** |
| inductor | 2/2 | [1,0,0,-1] | -1 | 0.013 | 0.019 | **JSON y up** |
| led | 2/2 | [1,0,0,-1] | -1 | 0.017 | 0.051 | **JSON y up** |
| n_channel_e_mosfet_transistor | 3/3 | [1,0,0,-1] | -1 | 0.032 | 0.097 | **JSON y up** |
| njfet_transistor | 3/3 | [1,0,0,-1] | -1 | 0.025 | 0.026 | indeterminate (mirror-symmetric) |
| npn_bipolar_transistor | 3/3 | [0,-1,-1,0] | -1 | 0.000 | 0.004 | **JSON y up** |
| opamp_no_power | 3/3 | [1,0,0,-1] | -1 | 0.107 | 0.125 | poor fit (no verdict) |
| opamp_with_power | 5/5 | [1,0,0,-1] | -1 | 0.004 | 0.026 | **JSON y up** |
| p_channel_e_mosfet_transistor | 3/3 | [1,0,0,-1] | -1 | 0.032 | 0.097 | **JSON y up** |
| pjfet_transistor | 3/3 | [1,0,0,-1] | -1 | 0.025 | 0.027 | indeterminate (mirror-symmetric) |
| pnp_bipolar_transistor | 3/3 | [1,0,0,-1] | -1 | 0.021 | 0.025 | indeterminate (mirror-symmetric) |
| potentiometer | 4/2 | [0,-1,1,0] | 1 | 0.131 | 0.131 | poor fit (no verdict) |
| resistor | 2/2 | [1,0,0,-1] | -1 | 0.013 | 0.047 | **JSON y up** |
| schottky_diode | 2/2 | [1,0,0,-1] | -1 | 0.010 | 0.028 | **JSON y up** |
| spdt_switch | 3/3 | [1,0,0,-1] | -1 | 0.010 | 0.029 | **JSON y up** |
| spst_switch | 4/2 | [1,0,0,-1] | -1 | 0.004 | 0.005 | indeterminate (mirror-symmetric) |
| vcc | 1/1 | [1,0,0,1] | 1 | 0.014 | 0.014 | indeterminate (mirror-symmetric) |
| zener_diode | 2/2 | [1,0,0,-1] | -1 | 0.000 | 0.009 | **JSON y up** |

Limits: the 12 discriminating symbols are capacitor_polarized, ground,
inductor, led, n_channel_e_mosfet_transistor, npn_bipolar_transistor,
opamp_with_power, p_channel_e_mosfet_transistor, resistor, schottky_diode,
spdt_switch and zener_diode. The other 10 (battery, capacitor, current_source,
diode, fuse, njfet, pjfet, pnp, spst, vcc) are indeterminate (residual gap
< 0.004). Pin roles (collector, gate, ...) were not verified. Residual risk:
symbol drawing provenance (see UPSTREAM.md).
