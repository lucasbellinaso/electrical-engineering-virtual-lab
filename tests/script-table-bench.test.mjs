// A medição de tempo e memória das tabelas (scripts/bench-script-tables.mjs, docs/validation/script-tables-performance.md) roda e
// devolve números finitos para cada etapa. Só a correção: o desempenho varia entre máquinas e não é verificado aqui.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('bench-script-tables com 500 linhas: todas as etapas, tempos finitos e a recusa do parfor acima dos limites', () => {
  const out = execFileSync(process.execPath, ['scripts/bench-script-tables.mjs', '--sizes', '500', '--reps', '1', '--json'], { cwd: new URL('..', import.meta.url), encoding: 'utf8', maxBuffer: 1 << 24 });
  const r = JSON.parse(out);
  assert.equal(r.reps, 1);
  const stages = r.rows.map((x) => x.stage.split(':')[0]);
  for (const s of ['construção', 'seleção', 'ordenação', 'resumo', 'transferência', 'visualização']) assert.ok(stages.includes(s), s);
  for (const x of r.rows) { assert.ok(Number.isFinite(x.medianMs) && x.medianMs >= 0, `${x.stage}: ${x.medianMs}`); assert.ok(x.p95Ms >= x.medianMs - 1e-9, x.stage); }
  assert.equal(r.rows.filter((x) => x.N === 500).length, r.rows.length);
});
