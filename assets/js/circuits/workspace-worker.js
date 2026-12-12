// Worker of the initial script of an EEVL Spice circuit: runs EEVL Scripts off the page (the page's CSP does not allow blob modules in the main thread).
// Message in: {id, init, expressions}. Message out: {id, ok, message?, values?, variables?, output?}.
import {evaluateWorkspace, summarizeVars} from './circuit-workspace.js';

self.onmessage = async (e) => {
  const {id, init = '', expressions = {}} = e.data ?? {};
  const r = await evaluateWorkspace(init, expressions);
  if (!r.ok) { self.postMessage({id, ok: false, message: r.message}); return; }
  self.postMessage({id, ok: true, values: r.values, variables: summarizeVars(r.vars), output: (r.output ?? []).map((l) => (typeof l === 'string' ? l : l.warning ? `warning: ${l.warning}` : ''))});
};
