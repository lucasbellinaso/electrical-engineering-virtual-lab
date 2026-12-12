// Names of the inputs and outputs of a Fast Sim script block, read from the signature of its function in scripts.functions
// (`function [y1, y2] = fn(u1, u2, t, ...)`): the block draws them beside its pins; a vector signal (width > 1) is written in bold.
// Pure functions, no DOM. The widths come from the last validation / simulation (sigInfo), supplied by the app through setScriptPinInfo.

const split = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/**
 * Signature of function `fn` in the text of scripts.functions: {ins, outs} (declared names), or null when it is not found.
 * `varargin` / `varargout` stop the list (their count is unknown).
 */
export function parseSignature(text, fn) {
  const name = String(fn ?? '').trim();
  if (!name) return null;
  for (const m of String(text ?? '').matchAll(/^[ \t]*function\b([^\n(]*?)([A-Za-z_]\w*)\s*\(([^)\n]*)\)/gm)) {
    if (m[2] !== name) continue;
    const head = m[1].trim().replace(/=\s*$/, '').trim(), outs = split(head.replace(/^\[|\]$/g, ''));
    const cut = (list) => { const i = list.findIndex((x) => /^vararg(in|out)$/.test(x)); return i < 0 ? list : list.slice(0, i); };
    return {ins: cut(split(m[3])), outs: cut(outs)};
  }
  return null;
}

/**
 * Pin labels of a script block: [{id, name, vector}] for the inputs u1..unin and the outputs y1..ynout. Names beyond the declared ones are not
 * written; only the first nin parameters are signals (t and the args come after). `widths`: {portId: width}.
 */
export function scriptPinLabels(params, functionsText, widths = {}) {
  const sig = parseSignature(functionsText, params?.fn);
  if (!sig) return {ins: [], outs: []};
  const n = (v) => Math.max(0, Math.floor(Number(v)) || 0);
  const pins = (names, count, prefix) => names.slice(0, count).map((name, i) => ({id: prefix + (i + 1), name, vector: Number(widths[prefix + (i + 1)]) > 1}));
  return {ins: pins(sig.ins, n(params?.nin), 'u'), outs: pins(sig.outs, n(params?.nout), 'y')};
}

let provider = null;
/** The app tells where the functions text and the signal widths of a component come from: provider(component) -> {functions, widths} | null. */
export function setScriptPinInfo(fn) { provider = typeof fn === 'function' ? fn : null; }
export function scriptPinInfo(component) { try { return provider ? provider(component) : null; } catch { return null; } }
