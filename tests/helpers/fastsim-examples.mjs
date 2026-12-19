// Reads a Fast Sim example as the editor does: a .evlm file with the .evlm 1.0 reader (assets/js/evlm/fastsim-view.js), a .json file
// as is (printed as a new .evlm document by assets/js/evlm/fastsim-print.js when a test needs its text).
import { readFileSync } from 'node:fs';
import { parseEvlmModel } from '../../assets/js/evlm/fastsim-view.js';
import { printEvlmModel } from '../../assets/js/evlm/fastsim-print.js';

export const EXAMPLES_DIR = new URL('../../experiments/fast-sim/examples/', import.meta.url);

/** Text of an example file (a .json example is printed in .evlm 1.0). */
export function exampleText(file) {
  const raw = readFileSync(new URL(file, EXAMPLES_DIR), 'utf8');
  return file.endsWith('.json') ? printEvlmModel(JSON.parse(raw)).text : raw;
}

/** The parse result ({ ok, model, errors, warnings }) of an example's .evlm text. */
export function parseExample(file, opts = {}) {
  return parseEvlmModel(exampleText(file), opts);
}

export { parseEvlmModel, printEvlmModel };
