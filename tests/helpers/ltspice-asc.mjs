// Shared by the LTspice import tests (split by run time so CI can balance them across groups).
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../../assets/js/circuits/analysis-core.js';

// Operating point of a converted netlist: analysis directives are replaced by .op.
export const op = (netlist) => {
  const run = runCircuitAnalysis({kind: 'op', netlist: netlist.replace(/^\.(?:tran|ac|dc|op)\b[^\n]*\n/gim, '').replace(/^\.end$/m, '.op\n.end')});
  assert.ok(run.result, run.error?.message ?? 'operating point did not return a result');
  return run.result.nodeVoltages;
};

// .asy symbol text with the given [x, y, pin name] pins, in SpiceOrder.
export const asyOf = (pins) => ['Version 4', 'SymbolType BLOCK', ...pins.flatMap(([x, y, name], k) => [`PIN ${x} ${y} LEFT 8`, `PINATTR PinName ${name}`, `PINATTR SpiceOrder ${k + 1}`])].join('\n');
