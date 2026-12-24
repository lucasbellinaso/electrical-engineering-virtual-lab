// Roda os dois arquivos dos exemplos irmãos (EMT e RMS) pelos mesmos caminhos do FastSim e grava as curvas para sobrepor (scripts/emt-vs-rms/analyze.py).
// Uso: OUT=saida.json [T_ABRE=0.26] node scripts/emt-vs-rms/exemplos.mjs
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {createEvlmDocument} from '../../assets/js/evlm/edit.js';
import {runModel, resolveComponents} from '../../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../../assets/js/fastsim/sep-rms.js';
import {regionsOfState} from '../../assets/js/editor/region-component.js';
import {makeLoader} from '../../tests/helpers/harness.mjs';
const loader = makeLoader(mkdtempSync(join(tmpdir(), 'ex-')));
const load = (n) => createEvlmDocument(readFileSync(new URL(`../../experiments/fast-sim/examples/${n}.evlm`, import.meta.url), 'utf8')).view.model;
const params = {T_abre: +(process.env.T_ABRE ?? -1)};
const em = load('maquina-rede-falta-emt'), rm = load('maquina-rede-falta-rms');
const e = await runModel(em, params, {loader});
console.log('EMT sinais', Object.keys(e.signals).slice(0, 40).join(' '), 'passos', e.t.length, 'avisos', JSON.stringify(e.log ?? e.diagnostics ?? '').slice(0, 300));
const parts = await resolveComponents(rm, params, {loader}), region = regionsOfState(rm.diagram).regions[0];
const rr = solveRegionRms(parts, region, {tStop: 2, step: 0.001});
if (!rr.ok) { console.log('RMS falhou', JSON.stringify(rr.diagnostics)); process.exit(1); }
console.log('RMS sinais', Object.keys(rr.signals).join(' '));
writeFileSync(process.env.OUT || 'exemplos.json', JSON.stringify({[params.T_abre > 0 ? 'falta_abre' : 'falta']: {emt: {t: e.t, signals: Object.fromEntries(['va', 'vb', 'vc', 'M.theta', 'M.w', 'M.Te'].map((k) => [k, e.signals[k]]).filter(([, v]) => v))}, rms: {time: rr.time, sides: rr.sides, signals: rr.signals}}}));
