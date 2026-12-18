// Inspects and compares compiled modules away from the page (compiling Wasm needs a Worker under the page CSP, and a
// misbehaving controller must not freeze the page: the task manager in app.js terminates this Worker on timeout).
import {inspectBlackBoxModule, compareBlackBoxModules} from '../../assets/js/fastsim/blackbox-wasm.js';
self.onmessage = async ({data}) => {
  try {
    const {op, a, b, nin, nout} = data.payload;
    const result = op === 'inspect' ? inspectBlackBoxModule(a) : await compareBlackBoxModules(a, b, {nin, nout});
    self.postMessage({id: data.id, type: 'result', result});
  } catch (error) { self.postMessage({id: data.id, type: 'error', message: String(error?.message || error)}); }
};
