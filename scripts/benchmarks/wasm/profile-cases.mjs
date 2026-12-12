// Casos representativos: carrega os módulos do repositório sem alterá-los.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const R = process.env.EEVL_REPO ?? fileURLToPath(new URL('../../../', import.meta.url));
const imp = (p) => import(pathToFileURL(join(R, p)).href);
const { runModel } = await imp('assets/js/fastsim/runner.js');
const { solveNonlinearTransient } = await imp('assets/js/circuits/nonlinear-transient.js');
const { EXAMPLES } = await imp('experiments/circuit-editor/examples.js').catch(() => ({}));
const exText = async (id) => { const m = await imp('experiments/circuit-editor/examples.js'); const L = Object.values(m).find(Array.isArray); return L.find((e) => e.id === id).text; };
const dir = mkdtempSync(join(tmpdir(), 'eevl-prof-')); let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
export const cases = {
  'fastsim-inverter-motor': async () => { const m = JSON.parse(readFileSync(join(R, 'experiments/fast-sim/examples/inverter-motor.json'))); m.simulation.tStop = 0.15; return runModel(m, {}, { loader }); },
  'fastsim-buck': async () => { const m = JSON.parse(readFileSync(join(R, 'experiments/fast-sim/examples/buck-submodel.json'))); return runModel(m, {}, { loader }); },
  'spice-buck-switch': async () => solveNonlinearTransient(await exText('switch')),
  'spice-bjt-ce': async () => solveNonlinearTransient(await exText('lab-bjt-emitter')),
  'spice-dff': async () => solveNonlinearTransient(await exText('logic-d-flipflop')),
};
// Caso sintético maior: escada RC com diodos (N estágios), para ver escala da LU esparsa.
export function ladder(N) {
  let s = `ladder\nV1 n0 0 SIN(0 5 10k)\n.model dm D(IS=1e-14 CJO=2p)\n`;
  for (let i = 1; i <= N; i++) s += `R${i} n${i - 1} n${i} 100\nD${i} n${i} 0 dm\nC${i} n${i} 0 1n\n`;
  return s + `.tran 0.5u 200u\n.end`;
}
cases['spice-ladder-50'] = async () => solveNonlinearTransient(ladder(50));
cases['spice-ladder-300'] = async () => solveNonlinearTransient(ladder(300));

await Promise.resolve();
if (process.argv[1] === new URL(import.meta.url).pathname) {
  for (const id of (process.argv[2] ? [process.argv[2]] : Object.keys(cases))) {
    const t0 = performance.now(); let r; try { r = await cases[id](); } catch (e) { console.log(id, 'ERRO', e.message); continue; }
    console.log(id, (performance.now() - t0).toFixed(0), 'ms', JSON.stringify(r.stats ?? {}).slice(0, 300));
  }
}
