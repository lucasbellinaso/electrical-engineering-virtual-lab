// Tempo e memória das tabelas do EEVL Scripts com 500, 10 mil e 1 milhão de linhas, por etapa: construção, seleção, ordenação,
// resumo por grupo, transferência (snapshot do Workspace e entradas do parfor, ambos por structuredClone, como o postMessage) e
// visualização (abrir o visualizador, uma janela de linhas, os dados de um gráfico). Registro: docs/validation/script-tables-performance.md.
//   node --expose-gc scripts/bench-script-tables.mjs [--json] [--sizes 500,10000,1000000] [--reps 5]
// O tempo é a mediana (e o p95) de `reps` repetições; a memória é o crescimento de heapUsed + arrayBuffers depois de gc(), sem as repetições.
import os from 'node:os';
import { runScript } from '../tests/helpers/run-script.mjs';
import { makeParforHost } from '../tests/helpers/parfor-host.mjs';
import { snapshotValue } from '../assets/js/script/exec/conductor.js';
import { tableSchema, viewOrder, columnFormatters, windowRows, visibleRange } from '../experiments/scripts/table-view-core.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const SIZES = arg('--sizes', '500,10000,1000000').split(',').map(Number);
const REPS = Number(arg('--reps', 5));
const JSON_OUT = process.argv.includes('--json');
const gc = globalThis.gc ?? (() => {});
// os buffers de ArrayBuffer só são liberados depois de a coleta terminar: coleta duas vezes, com uma pausa, antes de ler
const mem = async () => { gc(); await new Promise((r) => setTimeout(r, 30)); gc(); await new Promise((r) => setTimeout(r, 30)); const m = process.memoryUsage(); return m.heapUsed + m.arrayBuffers; };
const now = () => performance.now();
const stat = (ts) => { const s = [...ts].sort((a, b) => a - b); return { median: s[Math.floor((s.length - 1) / 2)], p95: s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)] }; };

/** Mede fn() `reps` vezes (tempo) e uma vez a mais para a memória retida pelo resultado. */
async function measure(fn, reps, free = () => {}) {
  await fn(); // aquecimento (compilação do JIT e do tradutor)
  const ts = [];
  for (let i = 0; i < reps; i++) { const t = now(); await fn(); ts.push(now() - t); }
  free(); const before = await mem(); const keep = await fn(); const after = await mem();
  return { ...stat(ts), memMB: Math.max(0, after - before) / 1048576, keep };
}

const host = makeParforHost();
const rows = [];
for (const N of SIZES) {
  const reps = N >= 1e6 ? Math.min(REPS, 3) : REPS;
  const g = Math.round(Math.cbrt(N));
  const env = Object.create(null);
  const sc = async (src, mode = 'fast', extra = {}) => { const r = await runScript(src, { mode, env, ...extra }); if (r.error) throw new Error(`${N}: ${JSON.stringify(r.error)}`); return r; };
  await sc(`N = ${N}; a = mod((1:N)' * 0.6180339887498949, 1); b = mod((1:N)' * 0.7548776662466927, 1); c = mod((1:N)' * 0.5698402909980532, 1); k = mod((1:N)', 100) + 1;`);
  const out = { N };
  const push = (stage, m, note = '') => rows.push({ N, stage, medianMs: m.median, p95Ms: m.p95, memMB: m.memMB, note });

  const rel = (...n) => () => n.forEach((x) => delete env[x]);
  push('construção: table(a,b,c,k)', await measure(() => sc('T = table(a, b, c, k);'), reps, rel('T')), '4 colunas double');
  push(`construção: combinations (${g}x${g}x${g})`, await measure(() => sc(`Tc = combinations((1:${g})', (1:${g})', (1:${g})');`), reps, rel('Tc')), 'produto cartesiano');
  push('seleção: T(a<0.5 & b>0.2, :)', await measure(() => sc('S = T(T.a < 0.5 & T.b > 0.2, :);'), reps, rel('S')));
  push("ordenação: sortrows(T, 'c')", await measure(() => sc("O = sortrows(T, 'c');"), reps, rel('O')), 'estável, 1 chave');
  push("ordenação: sortrows(T, {'k','c'})", await measure(() => sc("O2 = sortrows(T, {'k', 'c'});"), reps, rel('O2')), '2 chaves');
  push("resumo: groupsummary(T, 'k', 'mean', 'a')", await measure(() => sc("G = groupsummary(T, 'k', 'mean', 'a');"), reps, rel('G')), '100 grupos');

  // transferência: o snapshot do Workspace (cópia + structuredClone) e as entradas de um parfor (structuredClone da tabela)
  const T = env.T;
  const snap = await measure(async () => structuredClone(snapshotValue(T)), reps);
  push('transferência: snapshot do Workspace + postMessage', snap, `${(4 * N * 8 / 1048576).toFixed(1)} MiB de dados`);
  if (N <= 100000) {
    const src = `x = zeros(${N}, 1); parfor (i = 1:${N}, workers = 2)\n  x(i) = T.a(i) + T.b(i);\nend`;
    const m = await measure(async () => { host.requests.length = 0; await sc(src, 'fast', { parfor: host.parfor }); return host.requests.length; }, Math.min(reps, 3));
    push(`transferência: parfor de ${N} iterações lendo T (2 Workers)`, m, 'inclui o clone das entradas e das saídas');
  } else {
    const src = `x = zeros(${N}, 1); parfor (i = 1:${N}, workers = 2)\n  x(i) = T.a(i);\nend`;
    const r = await runScript(src, { mode: 'fast', env, parfor: host.parfor });
    rows.push({ N, stage: 'transferência: parfor lendo T', medianMs: NaN, p95Ms: NaN, memMB: NaN, note: `recusado pelos limites do parfor (100000 iterações, 16 MiB): ${r.error?.code ?? 'sem erro'}` });
  }

  // visualização: esquema + formatadores (abrir), uma janela de 40 linhas, ordenar a vista por uma coluna e os dados de um gráfico
  const entry = { value: T };
  push('visualização: abrir o visualizador (esquema + formatadores)', await measure(async () => { tableSchema(entry); return columnFormatters(T); }, reps));
  const fmts = columnFormatters(T);
  push('visualização: janela de 40 linhas (rolar)', await measure(async () => { const { start, end } = visibleRange({ scrollTop: 24 * Math.floor(N / 2), viewport: 960, total: N }); return windowRows(T, null, start, end, fmts); }, Math.max(reps, 10)));
  push('visualização: ordenar a vista por uma coluna', await measure(async () => viewOrder(T, { j: 2, dir: 1 }), reps), 'só a ordem: 4 bytes por linha');
  push('visualização: figura plot(a, b) com N pontos', await measure(async () => { runtime.resetFigures(); await sc('figure(1); plot(T.a, T.b);'); return runtime.snapshotFigures().length; }, reps), 'dados da figura, sem desenhar');
  Object.keys(env).forEach((k) => delete env[k]);
}
host.dispose();

const fmt = (x) => (Number.isNaN(x) ? '—' : x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
if (JSON_OUT) console.log(JSON.stringify({ node: process.version, platform: `${os.platform()} ${os.arch()}`, cpu: os.cpus()[0]?.model, cores: os.cpus().length, reps: REPS, rows }, null, 2));
else {
  console.log(`Node ${process.version}, ${os.platform()} ${os.arch()}, ${os.cpus()[0]?.model} (${os.cpus().length} núcleos), ${REPS} repetições\n`);
  for (const N of SIZES) {
    console.log(`### ${N.toLocaleString('pt-BR')} linhas\n\n| Etapa | mediana (ms) | p95 (ms) | memória (MiB) | nota |\n| --- | ---: | ---: | ---: | --- |`);
    for (const r of rows.filter((x) => x.N === N)) console.log(`| ${r.stage} | ${fmt(r.medianMs)} | ${fmt(r.p95Ms)} | ${fmt(r.memMB)} | ${r.note} |`);
    console.log('');
  }
}
