/**
 * What the .evlm compiler (compile-fastsim.js) needs to know of the Fast Sim, in one place: its model format, its component descriptors,
 * its port rules, its literals and the names it gives submodel types. The compiler itself knows nothing of the engine or of the page.
 * @module evlm/fastsim-engine
 */
import { portSpecs, optionalPorts, parseLiteral, MODEL_FORMAT, STRING_PARAMS } from '../fastsim/model.js';
import { FASTSIM_MODEL_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';
import { subTypeName, KEY_RE } from '../fastsim/submodel.js';

export const FASTSIM_ENGINE = Object.freeze({
  name: 'fastsim', format: MODEL_FORMAT, types: FASTSIM_MODEL_TYPES, stringParams: STRING_PARAMS,
  portSpecs, optionalPorts, parseLiteral, subTypeName, keyRe: KEY_RE,
});
