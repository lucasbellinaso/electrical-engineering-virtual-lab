// Archive real measurements and common-grid waveforms; no executable/vendor files.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {loadXyceCases,comparisonRows,compareXyceRows} from './xyce-suite.mjs';
const extended=process.argv.includes('--extended'),gummelPoon=process.argv.includes('--gummel-poon');
if(extended&&gummelPoon)throw new Error('Choose one Xyce suite');
const mode=gummelPoon?'gummel-poon':extended?'extended':'linear', suite='xyce-'+mode;
const cases=await loadXyceCases(mode);
const [nodeDir,browserDir,destination]=process.argv.slice(2).filter(a=>!a.startsWith('--'));
assert.ok(nodeDir&&browserDir,'Usage: archive-xyce-linear.mjs node-directory browser-directory [destination] [--extended | --gummel-poon]');
const out=resolve(destination??`docs/validation/benchmarks/${suite}`);
const manifest={schema:'eevl-xyce-evidence/1',files:[],sources:[]},sha=b=>createHash('sha256').update(b).digest('hex');
const files=[];
function save(path,bytes){files.push({path,bytes});manifest.files.push({path,sha256:sha(bytes)});}
const n=JSON.parse(await readFile(join(nodeDir,'node.json'),'utf8'));
const b=JSON.parse(await readFile(join(browserDir,'report.json'),'utf8'));
for(const [name,report,expectedCandidates] of [['node',n,2*cases.length],['browser',b,cases.length]]){
  assert.equal(report.summary.reports,cases.length);assert.equal(report.summary.candidates,expectedCandidates);assert.equal(report.summary.ineligible,0);
  assert.deepEqual(report.reports.map(r=>r.id),cases.map(c=>`${suite}${name==='browser'?'-browser':''}/${c.id}`));
  for(const [i,r] of report.reports.entries()){
    assert.deepEqual(r.results.map(c=>c.id),name==='node'?['eevl-editor-analysis','xyce-external']:['eevl-editor-analysis']);
    assert.equal(r.metadata.eevlNetlistSHA256,sha(cases[i].eevlNetlist),'EEVL netlist changed since measurement');
    if(name==='node')assert.equal(r.metadata.xyceNetlistSHA256,sha(cases[i].xyceNetlist),'Xyce netlist changed since measurement');
  }
  for(const r of report.reports){
    assert.equal(r.warmups,5);
    assert.equal(r.samples,30);
    for(const c of r.results){
      assert.ok(c.eligible&&c.trials.every(t=>t.valid));
      assert.equal(c.trials.length,35);
      assert.equal(c.trials.filter(t=>t.phase==='warmup').length,5);
      assert.equal(c.trials.filter(t=>t.phase==='sample').length,30);
    }
  }
  save(`${name}.json.gz`,gzipSync(JSON.stringify(report,null,2)+'\n',{level:9}));
}
assert.equal(n.crossEngineFailures??0,0);
assert.deepEqual(n.crossEngine.map(c=>c.id),cases.map(c=>c.id));
const waves=[];
for(const [i,c] of cases.entries()){
  const e=JSON.parse(await readFile(join(nodeDir,c.id,'eevl-output.json'),'utf8'));
  const x=JSON.parse(await readFile(join(nodeDir,c.id,'xyce-output.json'),'utf8'));
  const eevlNetlist=await readFile(join(nodeDir,c.id,'eevl.cir'),'utf8');
  const xyceNetlist=await readFile(join(nodeDir,c.id,'circuit.cir'),'utf8');
  assert.equal(eevlNetlist,c.eevlNetlist,`EEVL netlist file mismatch: ${c.id}`);
  assert.equal(xyceNetlist,c.xyceNetlist,`Xyce netlist file mismatch: ${c.id}`);
  assert.equal(c.validate(e).valid,true,`EEVL output mismatch: ${c.id}`);
  assert.equal(c.validate(x).valid,true,`Xyce output mismatch: ${c.id}`);
  assert.deepEqual(compareXyceRows(c,e,x),n.crossEngine[i],`Cross-engine comparison mismatch: ${c.id}`);
  waves.push({id:c.id,eevlNetlist,xyceNetlist,
    metadata:c.metadata,eevl:comparisonRows(c,e),xyce:comparisonRows(c,x)});
}
save('waveforms.json.gz',gzipSync(JSON.stringify(waves,null,2)+'\n',{level:9}));
if(extended){
  const bytes=await readFile(join(nodeDir,'diagnostics.json')),diagnostics=JSON.parse(bytes);
  assert.equal(diagnostics.probeRoundoff.afterSourceSHA256,sha(await readFile(new URL('../../assets/js/circuits/linear-transient.js',import.meta.url))));
  save('diagnostics.json.gz',gzipSync(bytes,{level:9}));
}
const lines=[gummelPoon?'# Medições DC de Gummel–Poon no EEVL e no Xyce':extended?'# Medições de componentes e análises EEVL / Xyce':'# Medições lineares EEVL / Xyce','',
  gummelPoon?'O tempo do EEVL inclui o processamento da netlist em memória. O tempo do Xyce inclui a inicialização do processo e a leitura do CSV. O cálculo do p95 usa o método nearest-rank.':
    'Gerado por `scripts/benchmarks/archive-xyce-linear.mjs`. Tempos em ms; p95 nearest-rank. Sem ranking de solvers: Xyce inclui processo e CSV.',
  '',`Ambiente Node: ${JSON.stringify(n.reports[0].environment)}`,''];
if(gummelPoon){
  lines.push('| Caso | Erro normalizado EEVL | Erro normalizado Xyce | Diferença em V | Diferença em A | EEVL mediana / p95 (ms) | Xyce mediana / p95 (ms) |',
    '|---|---:|---:|---:|---:|---:|---:|');
}else{
  lines.push('| Caso | Erro analítico EEVL | Erro analítico Xyce | Diferença na grade comum | EEVL mediana / p95 (ms) | Xyce mediana / p95 (ms) |',
    '|---|---:|---:|---:|---:|---:|');
}
const fmt=n=>n.toExponential(6),time=c=>`${c.statistics.runMs.median.toFixed(4)} / ${c.statistics.runMs.p95.toFixed(4)}`;
const metric=gummelPoon?'maxNormalized':'maxAbsolute';
const max=c=>Math.max(...c.trials.map(t=>t.metrics[metric]));
for(const r of n.reports){
  const [e,x]=r.results,cross=n.crossEngine.find(c=>r.id.endsWith('/'+c.id));
  const perUnit=unit=>{
    const errors=cross.channelMaximumDifferences.filter((_,i)=>r.metadata.units[i]===unit);
    return errors.length?fmt(Math.max(...errors)):'—';
  };
  const difference=gummelPoon?`${perUnit('V')} | ${perUnit('A')}`:fmt(cross.maximumDifference);
  lines.push(`| ${r.id} | ${fmt(max(e))} | ${fmt(max(x))} | ${difference} | ${time(e)} | ${time(x)} |`);
}
lines.push('',...(gummelPoon?['O erro normalizado é o maior quociente entre o erro absoluto e o limite da respectiva sonda. Cada amostra exige valor de até 1 e atende ao limite de KCL. As diferenças em V e A são máximos na grade comum.']:
  ['Erros absolutos são por componente real/imaginária; V ou A conforme a sonda. Não agregar unidades para inferir precisão física.',
    'EEVL: erro verificado nos pontos registrados pelo adaptador. Xyce: pontos do CSV. Interpolação ou pousos exatos e critérios adicionais estão nos metadados de cada caso.']),
  '',`Ambiente navegador: ${JSON.stringify(b.reports[0].environment)}`,'',
  `| Caso | ${gummelPoon?'Erro normalizado máximo':'Erro analítico máximo'} | Mediana / p95 (ms) |`,'|---|---:|---:|');
for(const r of b.reports){const c=r.results[0];lines.push(`| ${r.id} | ${fmt(max(c))} | ${time(c)} |`);}
save('results.md',lines.join('\n')+'\n');
if(gummelPoon)manifest.sourceHashNormalization='UTF-8 with LF line endings';
for(const path of ['scripts/benchmarks/xyce-linear.mjs','scripts/benchmarks/run-xyce-linear.mjs','scripts/benchmarks/xyce-linear-browser.mjs',
  'scripts/benchmarks/xyce-suite.mjs',...(extended?['scripts/benchmarks/xyce-extended-dc.mjs','scripts/benchmarks/xyce-extended-dependent.mjs','scripts/benchmarks/xyce-extended-waveforms.mjs',
    'assets/js/circuits/diode-model.js','assets/js/circuits/dc-sweep.js','assets/js/circuits/meter-signals.js','assets/js/editor/document.js',
    'assets/js/editor/commands.js','assets/js/editor/domains/analog.js','assets/js/editor/domains/analog-sync.js','scripts/benchmarks/diagnose-xyce.mjs']:[]),
  ...(gummelPoon?['scripts/benchmarks/xyce-gummel-poon.mjs','scripts/benchmarks/xyce-extended-dc.mjs','scripts/benchmarks/xyce-linear-browser.html',
    'assets/js/circuits/bjt-model.js','assets/js/circuits/diode-model.js','assets/js/circuits/device-charge.js','assets/js/circuits/dc-sweep.js',
    'assets/js/circuits/nonlinear-netlist.js','assets/js/circuits/mosfet-model.js','assets/js/core/sparse.js',
    'assets/js/editor/domains/analog.js','assets/js/editor/domains/analog-sync.js','assets/js/editor/domains/analog-view.js',
    'experiments/circuit-editor/locales.json','experiments/circuit-editor/simulation.js',
    'assets/vendor/spice-ts/solver/FOUNDATION.json']:[]),
  'scripts/benchmarks/check-browser.mjs','scripts/benchmarks/runner.mjs','scripts/benchmarks/aggregate.mjs','scripts/benchmarks/archive-xyce-linear.mjs',
  'assets/js/circuits/analysis-core.js','assets/js/circuits/linear-netlist.js','assets/js/circuits/linear-ac.js','assets/js/circuits/linear-transient.js',
  'assets/js/circuits/nonlinear-dc.js','assets/js/circuits/nonlinear-ac.js','assets/js/circuits/nonlinear-transient.js']){
  const source=await readFile(new URL('../../'+path,import.meta.url));
  manifest.sources.push({path,sha256:sha(gummelPoon?source.toString('utf8').replace(/\r\n/g,'\n'):source)});
}
await mkdir(out,{recursive:true});
for(const {path,bytes} of files)await writeFile(join(out,path),bytes);
await writeFile(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(`Archived ${cases.length*90} samples + ${cases.length*15} warmups, source hashes and common-grid waveforms.`);
