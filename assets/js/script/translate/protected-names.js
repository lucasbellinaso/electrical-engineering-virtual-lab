import { indexLookup } from '../runtime/registry-index.js';
const redefinable = new Set(['i','j']);
const special = new Set(['ans','nargin','nargout']);
export const protectedFunctionName = name => !!indexLookup(name) || special.has(name) || name === 'π';
export const protectedVariableName = name => protectedFunctionName(name) && !redefinable.has(name);
export function executableStem(filename) {
  const m = /^([\p{L}_][\p{L}\p{N}_]*)\.(m|evls|evlm)$/iu.exec(String(filename));
  return m ? m[1] : null;
}
export const conflictingFile = name => { const stem = executableStem(name); return stem !== null && protectedFunctionName(stem); };
