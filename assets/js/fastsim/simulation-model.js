// The simulation part of a text model (.evlm, docs/FAST-SIM-TEXT.md): what a caller that only simulates, such as a future simulation
// function of EEVL Scripts, reads from the file. Header, parameters, constants, states, probes, scripts, netlist, submodels, simulation
// settings and the analysis are read; the drawing (sections layout, wires and drawings) is skipped without being parsed, so an error there
// never stops a simulation. The analysis of the file is the default; `analysis` overrides it key by key. Pure module: no DOM.
import { parseModelText } from './text-model.js?v=1.1.183';
import { withAnalysisOverrides } from './analysis-settings.js';

/**
 * @param {string} text  .evlm text
 * @param {{lang?:string, analysis?:{type?:string, dc?:object, ac?:object}}} [opts]
 * @returns {{ok:true, model:object, analysis:object, warnings:object[]} | {ok:false, errors:object[], warnings?:object[]}}
 *   `model` is the netlist form of the eevl-fastsim-model JSON (no `diagram`, `layout`, `wiring` or `drawings`), ready for runModel.
 */
export function readSimulationModel(text, { lang = 'en', analysis = undefined } = {}) {
  const parsed = parseModelText(text, { lang, simulationOnly: true });
  if (!parsed.ok) return { ok: false, errors: parsed.errors, warnings: parsed.warnings };
  const a = withAnalysisOverrides(parsed.model.analysis, analysis ?? {});
  if (!a.ok) return { ok: false, errors: [{ code: 'analysis', message: a.message }], warnings: parsed.warnings };
  const { layout, wiring, drawings, ...model } = parsed.model;
  void layout; void wiring; void drawings;
  return { ok: true, model: { ...model, analysis: a.analysis }, analysis: a.analysis, warnings: parsed.warnings };
}
