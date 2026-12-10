#!/usr/bin/env node
// Benchmark do simulador rápido (docs/FAST-SIM.md, seção 10): exemplo inversor + motor com dt = 1 µs (referência) e dt maiores,
// com e sem eventos de comutação (simulation.switchingEvents). Uso: node scripts/bench-fastsim.mjs [--tStop 0.3] [--json]
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const tStop = Number(arg('tStop', '0.3'));
const json = process.argv.includes('--json');
const dir = mkdtempSync(join(tmpdir(), 'eevl-bench-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
const base = JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/inverter-motor.json', import.meta.url), 'utf8'));

const SAMPLE = 20e-6;   // todos os casos registram na mesma grade de 20 µs (mesma fase em relação à portadora)
const cases = [
  { name: 'ref 1 µs', dt: 1e-6, ev: false },
  { name: '5 µs', dt: 5e-6, ev: false }, { name: '5 µs + eventos', dt: 5e-6, ev: true },
  { name: '10 µs', dt: 10e-6, ev: false }, { name: '10 µs + eventos', dt: 10e-6, ev: true },
  { name: '20 µs', dt: 20e-6, ev: false }, { name: '20 µs + eventos', dt: 20e-6, ev: true },
];
const mean = (a, i0) => { let s = 0; for (let i = i0; i < a.length; i++) s += a[i]; return s / (a.length - i0); };
const rms = (a, i0) => { let s = 0; for (let i = i0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / (a.length - i0)); };

const rows = [];
for (const cs of cases) {
  const m = structuredClone(base);
  m.scripts.post = '';
  Object.assign(m.simulation, {
    tStop, dt: cs.dt, decimation: Math.round(SAMPLE / cs.dt), mechDecimation: Math.max(1, Math.round(20e-6 / cs.dt)),
    thermalDecimation: Math.round(1e-3 / cs.dt), switchingEvents: cs.ev,
  });
  const r = await runModel(m, {}, { loader });
  const i0 = r.t.findIndex((t) => t >= tStop - 0.1);
  const S = r.signals;
  const irms = (rms(S.AM1, i0) + rms(S.AM2, i0) + rms(S.AM3, i0)) / 3;
  let ploss = 0;
  for (let q = 1; q <= 6; q++) ploss += mean(S[`Q${q}.Ploss`], i0);
  rows.push({ ...cs, wallMs: r.stats.wallMs, steps: r.stats.steps, stepsPerS: r.stats.steps / (r.stats.wallMs / 1000),
    irms, torque: mean(S['M1.Te'], i0), speed: S.SPS1[S.SPS1.length - 1], ploss, events: r.stats.events ?? 0 });
}
const ref = rows[0];
const pct = (x, y) => (100 * (x - y) / Math.abs(y));
for (const r of rows) Object.assign(r, { eI: pct(r.irms, ref.irms), eT: pct(r.torque, ref.torque), eW: pct(r.speed, ref.speed), eP: pct(r.ploss, ref.ploss), speedup: ref.wallMs / r.wallMs });
rmSync(dir, { recursive: true, force: true });
const env = { node: process.version, cpu: cpus()[0].model, tStop };
if (json) console.log(JSON.stringify({ env, rows }, null, 2));
else {
  console.log(`Node ${env.node} · ${env.cpu} · tStop = ${tStop} s (erros em % vs. referência dt = 1 µs; janela = últimos 0,1 s)`);
  console.log('| caso | tempo (s) | passos/s | aceleração | I_rms fase (A) | erro | T médio (N·m) | erro | w final (rad/s) | erro | P_perdas IGBTs (W) | erro |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.name} | ${(r.wallMs / 1000).toFixed(2)} | ${(r.stepsPerS / 1e3).toFixed(0)} k | ${r.speedup.toFixed(1)}x | ${r.irms.toFixed(3)} | ${r.eI.toFixed(2)}% | ${r.torque.toFixed(3)} | ${r.eT.toFixed(2)}% | ${r.speed.toFixed(3)} | ${r.eW.toFixed(2)}% | ${r.ploss.toFixed(2)} | ${r.eP.toFixed(2)}% |`);
}
