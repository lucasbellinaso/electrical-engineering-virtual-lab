// `.subckt` / `.ends` definitions, `X` instances, `.param`, `.global`, `.include` and `.lib`, expanded into plain cards BEFORE the netlist text is
// parsed into the diagram: the diagram keeps the flattened circuit. The work is done by the shared preprocessor of the solver
// (assets/js/circuits/netlist-expand.js: parameters and expressions, nesting, library files by name); this adapter only gives it the
// lexed cards ({line, column, text, raw}) and the diagnostics callback D(line, severity, code, message, column).
import {expandCards} from '../../circuits/netlist-expand.js';

/** expandSubcircuits(cards, D, {files}) -> cards. `files`: {name: text} for `.include` / `.lib` (looked up by base name). */
export function expandSubcircuits(cards, D, {files = null} = {}) {
  return expandCards(cards, {files, D});
}
