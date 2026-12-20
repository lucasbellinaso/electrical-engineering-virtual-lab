// Executor de parfor e pedidos de .evlm como a página os atende, para os testes que comparam for e parfor (docs/SCRIPT-PARFOR.md).
// Cada bloco de iterações roda como num Worker novo: entradas e saídas passam por structuredClone (o postMessage), o núcleo do .evlm
// é novo por bloco e os blocos terminam em ordem INVERSA, para que a associação ao caso não dependa da ordem de conclusão.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as runtime from '../../assets/js/script/runtime/runtime.js';
import * as support from '../../assets/js/script/translate/support.js';
import { executeParforTask } from '../../assets/js/script/exec/parfor-task.js';
import { prepareParfor, mergeParfor, PARFOR_LIMITS } from '../../assets/js/script/exec/parfor-data.js';
import { createIterationEvlm } from '../../assets/js/script/exec/parfor-simulate.js';
import { runEvlm, validateEvlm } from '../../assets/js/evlm/run.js';
import { runModel } from '../../assets/js/fastsim/runner.js';
import { makeLoader } from './harness.mjs';

const rt = { ...runtime, ...support };
const loadCode = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

/** `{ parfor, evlm, serial, requests, dispose }`: passe `parfor` e `evlm` a runScript; `serial(src)` troca parfor por for. */
export function makeParforHost() {
  const dir = mkdtempSync(join(tmpdir(), 'parfor-host-')), loader = makeLoader(dir);
  const requests = [];
  const evlm = async (req) => {
    const saved = { session: rt.getSession(), warn: rt.getWarningSink(), out: rt.getOutputSink() };
    try { return req.op === 'validate' ? validateEvlm(req.text, req) : await runEvlm(req.text, { ...req, run: (m, p) => runModel(m, p, { loader }) }); }
    finally { rt.setSession(saved.session); rt.setWarningSink(saved.warn); rt.setOutputSink(saved.out); }
  };
  const parfor = async (text, bounds, inputs, outputs, workers = PARFOR_LIMITS.workers, ev = undefined) => {
    const { count, plan } = prepareParfor(text, bounds, inputs, outputs, workers, ev);
    requests.push({ plan, inputs, evlm: ev, workers });
    if (!count) return outputs;
    const lanes = Math.min(workers, count), jobs = [];
    for (let lane = 0; lane < lanes; lane++) {
      const start = bounds[0] + Math.floor(lane * count / lanes), end = bounds[0] + Math.floor((lane + 1) * count / lanes) - 1;
      jobs.push({ lane, message: structuredClone({ text, start, end, inputs, widths: plan.outputs.map(() => 1), lang: 'pt-BR', ...(ev ? { evlm: ev } : {}) }) });
    }
    const parts = new Array(jobs.length);
    for (const { lane, message } of jobs.reverse()) parts[lane] = await executeParforTask(message, rt, loadCode, { evlm: createIterationEvlm({ loader }) });
    const values = new Float64Array(parts.reduce((n, p) => n + p.length, 0)); let offset = 0;
    for (const p of parts) { values.set(p, offset); offset += p.length; }
    return mergeParfor(outputs, bounds, values, plan);
  };
  const serial = (src) => src.replace(/\bparfor\b\s*(\(([^,()]*)(,[^()]*)?\)|)/g, (m, all, range) => `for ${range ?? m.slice(6)}`);
  return { parfor, evlm, serial, requests, dispose: () => rmSync(dir, { recursive: true, force: true }) };
}
