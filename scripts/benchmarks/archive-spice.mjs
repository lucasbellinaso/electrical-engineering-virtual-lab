// Archive actual reports, never synthetic measurements. Gzip retains every trial.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
const inputs=[process.argv[2],process.argv[3]];
assert.ok(inputs.every(Boolean),'Usage: archive-spice.mjs node/report.json browser/report.json output-directory');
const out=resolve(process.argv[4]??'docs/validation/benchmarks');await mkdir(out,{recursive:true});
const manifest={schema:'eevl-benchmark-evidence/1',files:[],adapterSources:[]};
const sha=b=>createHash('sha256').update(b).digest('hex');
const lines=['# Medições EEVL / spice-ts','',
  'Gerado por `scripts/benchmarks/archive-spice.mjs`. Valores em ms; mediana e p95 nearest-rank. Cada linha preserva seu próprio ambiente.',
  'Total = preparação + execução da mesma tentativa, incluindo clonagem, alteração de valores, conversões e saída. Setup do padrão fixo fica separado.',
  'A comparação independente usa solveLU; padrão fixo usa analyzePattern uma vez e factorize/solve a cada mudança de valores. Não misturar esses cenários.',''];
lines.push('Tempos zero indicam quantização do relógio; não representam custo nulo. Fases muito curtas não sustentam ranking de velocidade.','');
for(const [index,input] of inputs.entries()){
  const bytes=await readFile(resolve(input)),c=JSON.parse(bytes);
  assert.equal(c.schema,'eevl-benchmark-collection/1');assert.equal(c.summary.reports,48);
  assert.equal(c.summary.candidates,120);
  const name=index?'spice-lu-browser.json.gz':'spice-lu-node.json.gz',compressed=gzipSync(bytes,{level:9});
  await writeFile(join(out,name),compressed);
  manifest.files.push({path:name,sha256:sha(compressed),uncompressedSha256:sha(bytes),bytes:bytes.length});
  const trials=c.reports.flatMap(r=>r.results.flatMap(x=>x.trials));
  const max=key=>Math.max(...trials.filter(t=>t.metrics).map(t=>t.metrics[key]));
  lines.push('## '+(index?'Chromium (Edge)':'Node'),'','Ambiente: `'+JSON.stringify(c.reports[0].environment)+'`','',
    `${c.summary.reports} relatórios; ${c.summary.candidates} resultados de candidatos; ${trials.filter(t=>t.phase==='sample').length} amostras + ${trials.filter(t=>t.phase==='warmup').length} aquecimentos; ${trials.filter(t=>!t.valid).length} tentativas inválidas.`,
    `Máximos em todas as tentativas: erro absoluto ${max('absolute').toExponential(6)}, relativo ${max('relative').toExponential(6)}, resíduo absoluto ${max('absoluteResidual').toExponential(6)}, erro backward ${max('backwardError').toExponential(6)}.`,
    '',`Dados brutos completos: [${name}](${name}).`,'',
    '| Caso / cenário | EEVL total med / p95 | spice total med / p95 | EEVL execução med | spice execução med |',
    '|---|---:|---:|---:|---:|');
  const fmt=v=>v==null?'—':v.toFixed(6),pair=s=>s?fmt(s.median)+' / '+fmt(s.p95):'—';
  for(const r of c.reports){
    const e=r.results.find(x=>x.id==='eevl-msolve'),s=r.results.find(x=>x.id===(r.metadata.scenario==='independent'?'spice-solveLU':'spice-fixed-pattern'));
    assert.ok(e&&s);assert.equal(r.samples,30);assert.equal(r.warmups,5);
    lines.push(`| ${r.id} | ${pair(e.statistics.totalMs)} | ${pair(s.statistics.totalMs)} | ${fmt(e.statistics.runMs?.median)} | ${fmt(s.statistics.runMs?.median)} |`);
  }
  lines.push('','Fases instrumentadas do spice-ts (diagnóstico separado de solveLU; mediana/p95 por fase). Conversão inclui assembly para SparseMatrix e CSC; não inclui clonagem do fixture. Setup é pago uma vez por caso de padrão fixo.','',
    '| Caso / cenário | Conversão med / p95 | Análise med / p95 | Fatoração med / p95 | Solve med / p95 | Setup conversão / análise |',
    '|---|---:|---:|---:|---:|---:|');
  for(const r of c.reports){
    const s=r.results.find(x=>x.id===(r.metadata.scenario==='independent'?'spice-phases':'spice-fixed-pattern')),p=s.stageStatistics,setup=r.metadata.fixedSetup;
    lines.push(`| ${r.id} | ${pair(p.conversionMs)} | ${pair(p.analysisMs)} | ${pair(p.factorizationMs)} | ${pair(p.solveMs)} | ${setup?fmt(setup.conversionMs)+' / '+fmt(setup.analysisMs):'—'} |`);
  }
  assert.equal(c.summary.ineligible,0,'Failed candidates retained in raw archive; review before claiming success');
}
for(const path of ['scripts/benchmarks/spice-lu.mjs','scripts/benchmarks/runner.mjs','scripts/benchmarks/cases.mjs','scripts/benchmarks/metrics.mjs','scripts/benchmarks/references.mjs','scripts/benchmarks/aggregate.mjs','scripts/benchmarks/run-spice.mjs','scripts/benchmarks/spice-browser.mjs','scripts/benchmarks/check-browser.mjs','scripts/benchmarks/prepare-spice.mjs','scripts/benchmarks/spice-source-lock.json','assets/js/core/matrix.js','assets/js/core/random.js']){
  manifest.adapterSources.push({path,sha256:sha(await readFile(new URL('../../'+path,import.meta.url)))});
}
await writeFile(join(out,'spice-lu-results.md'),lines.join('\n')+'\n');
await writeFile(join(out,'spice-lu-evidence.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('Archived full Node/Chromium trials and generated phase/total tables');
