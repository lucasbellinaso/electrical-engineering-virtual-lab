// Worker of the initial script of an EEVL Spice circuit: runs EEVL Scripts off the page (the page's CSP does not allow blob modules in the main thread).
// Message in: {id, init, expressions} (initial script) or {id, init, final, signals} (final script over a simulation's signals).
// Message out: {id, ok, message?, values?, variables?, output?, figureOps?}.
import {evaluateWorkspace, evaluateFinal, summarizeVars} from './circuit-workspace.js?v=1.1.183';

self.onmessage = async (e) => {
  const {id, init = '', expressions = {}, final, signals = {}} = e.data ?? {};
  const text = (l) => (typeof l === 'string' ? l : l.warning ? `warning: ${l.warning}` : '');
  if (typeof final === 'string') {
    const f = await evaluateFinal(init, final, signals);
    if (!f.ok) { self.postMessage({id, ok: false, message: f.message}); return; }
    self.postMessage({id, ok: true, variables: summarizeVars(f.fresh), output: f.output.map(text), figureOps: f.figureOps});
    return;
  }
  const r = await evaluateWorkspace(init, expressions);
  if (!r.ok) { self.postMessage({id, ok: false, message: r.message}); return; }
  self.postMessage({id, ok: true, values: r.values, variables: summarizeVars(r.vars), output: (r.output ?? []).map(text)});
};
