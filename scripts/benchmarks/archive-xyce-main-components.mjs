import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {loadXyceCases,comparisonRows,compareXyceRows} from './xyce-suite.mjs';

const [nodeDir,browserDir,destination]=process.argv.slice(2);
assert.ok(nodeDir&&browserDir,'Usage: archive-xyce-main-components.mjs node-directory browser-directory [destination]');
const out=resolve(destination??'docs/validation/benchmarks/xyce-main-components'),cases=await loadXyceCases('main-components');
await mkdir(out,{recursive:true});
const sha=b=>createHash('sha256').update(b).digest('hex'),sources=[];
for(const path of ['scripts/benchmarks/xyce-main-components.mjs','scripts/benchmarks/archive-xyce-main-components.mjs','scripts/benchmarks/xyce-suite.mjs','scripts/benchmarks/run-xyce-linear.mjs','scripts/benchmarks/xyce-linear-browser.mjs','assets/js/circuits/analysis-core.js','assets/js/circuits/nonlinear-dc.js','assets/js/circuits/nonlinear-netlist.js','assets/js/editor/domains/analog-sync.js','assets/js/editor/domains/analog.js','tests/xyce-main-components.test.mjs','tests/ai-connection-overview.test.mjs'])sources.push({path,sha256:sha(await readFile(new URL('../../'+path,import.meta.url)))});
const n=JSON.parse(await readFile(join(resolve(nodeDir),'node.json'),'utf8')),b=JSON.parse(await readFile(join(resolve(browserDir),'report.json'),'utf8'));
assert.equal(n.summary.reports,cases.length);assert.equal(n.summary.candidates,cases.length*2);assert.equal(n.summary.ineligible,0);
assert.equal(b.summary.reports,cases.length);assert.equal(b.summary.candidates,cases.length);assert.equal(b.summary.ineligible,0);
const waves=[];
for(const [i,c] of cases.entries()){
  const nr=n.reports[i],br=b.reports[i];
  assert.equal(nr.id,'xyce-main-components/'+c.id);assert.equal(br.id,'xyce-main-components-browser/'+c.id);
  assert.equal(nr.metadata.eevlNetlistSHA256,sha(c.eevlNetlist));assert.equal(nr.metadata.xyceNetlistSHA256,sha(c.xyceNetlist));
  assert.ok(nr.results.every(x=>x.eligible&&x.trials.length===35));assert.ok(br.results[0].eligible&&br.results[0].trials.length===35);
  const e=JSON.parse(await readFile(join(resolve(nodeDir),c.id,'eevl-output.json'),'utf8'));
  const x=JSON.parse(await readFile(join(resolve(nodeDir),c.id,'xyce-output.json'),'utf8'));
  const validationE=c.validate(e),validationX=c.validate(x);
  assert.ok(validationE.valid&&validationX.valid,`${c.id}: analytic/reference validation failed`);
  const cross=compareXyceRows(c,e,x);assert.equal(cross.id,c.id);
  const eevlNetlist=await readFile(join(resolve(nodeDir),c.id,'eevl.cir'),'utf8'),xyceNetlist=await readFile(join(resolve(nodeDir),c.id,'circuit.cir'),'utf8');
  waves.push({id:c.id,kind:c.kind,metadata:c.metadata,eevlNetlist,xyceNetlist,eevl:e,xyce:x,validation:{eevl:validationE,xyce:validationX},cross});
}
function save(name,text){const bytes=gzipSync(Buffer.from(text),{level:9});return writeFile(join(out,name),bytes);}
await Promise.all([save('node.json.gz',JSON.stringify(n,null,2)+'\n'),save('browser.json.gz',JSON.stringify(b,null,2)+'\n')]);
await save('waveforms.json.gz',JSON.stringify(waves,null,2)+'\n');
const per=cases.map((c,i)=>({c,nr:n.reports[i],br:b.reports[i],w:waves[i]}));
const typeOf=id=>id.startsWith('transformer')?'Transiente — transformador acoplado':id.startsWith('switch')?'CC — chave controlada':id.startsWith('subckt')?'CC — expansão de .SUBCKT':id.startsWith('bjt-common-emitter-transient')?'Transiente — amplificador BJT':'CC — amplificador BJT';
const referenceOf=id=>id.startsWith('transformer')?'Lei de Faraday; razão de picos secundário/primário 2 (±0,05)':id.startsWith('switch')?'Divisor resistivo analítico no estado firme':id.startsWith('subckt')?'Divisor resistivo analítico; saída 10/3 V':id.startsWith('bjt-common-emitter-transient')?'Ponto inicial: bisseção da reta de carga; trajetória comparada com Xyce':'Bisseção da corrente de base exponencial e reta de carga (Gummel–Poon nível 1)';
const similarity=(c,w)=>{
  const e=comparisonRows(c,w.eevl),x=comparisonRows(c,w.xyce);
  return c.probes.map((probe,j)=>{
    const scale=Math.max(...e.map(r=>Math.abs(r.values[j])),...x.map(r=>Math.abs(r.values[j]))),delta=w.cross.channelMaximumDifferences[j];
    const score=scale===0?(delta===0?100:0):100*Math.max(0,1-delta/scale);
    return `${probe}: ${score.toFixed(5)}%`;
  }).join('; ');
};
const lines=['# Comparação EEVL / Xyce: recursos recentes da main','','Relatório resumido por tipo de teste. Não lista valores ponto a ponto. Os dados completos continuam em `waveforms.json.gz` para reprodução e auditoria. A campanha executou cinco aquecimentos e 30 amostras por candidato/caso.','',`Commit EEVL medido: ${n.reports[0].environment.eevlCommit}`,`Ambiente Node/Xyce: ${JSON.stringify(n.reports[0].environment)}`,`Ambiente navegador: ${JSON.stringify(b.reports[0].environment)}`,'',
  '| Tipo de teste | Caso | Índice de similaridade EEVL/Xyce por sonda | Referência independente | Resultado |','|---|---|---|---|---|'];
for(const {c,w} of per){const sims=similarity(c,w);lines.push(`| ${typeOf(c.id)} | ${c.id} | ${sims} | ${referenceOf(c.id)} | EEVL, Xyce e Edge aprovados |`);}
lines.push('','O índice por sonda é `100 × max(0, 1 − Δmax / Amax)`, em que `Δmax` é a maior diferença absoluta EEVL/Xyce na grade comum e `Amax` é a maior magnitude da sonda entre as duas saídas. O índice é adimensional, limitado a 0–100%, e mede concordância relativa à escala do próprio sinal; não substitui o erro em unidades físicas nem a comparação com a referência independente. Se ambas as saídas forem exatamente zero, o índice é 100%.','',
  '## Casos e limites','',
  '- `transformer-transient`: K1 com L1=1 H, L2=4 H, k=0,9999, entrada senoidal de 1 kHz e duração de 5 ms. Xyce e EEVL foram comparados em grade temporal comum por interpolação linear. Referência independente: razão de picos secundário/primário 2 ± 0,05.','- `switch-off` e `switch-on`: chave de tensão em 0 V e 5 V. A adaptação Xyce usa VSWITCH com VON=2,6 V/VOFF=2,4 V; EEVL usa transição suave em VT=2,5 V/VH=0,1 V. Os estados firmes atendem à solução resistiva analítica; não se declara equivalência na região de transição nem em histerese dinâmica.','- `subckt-divider`: EEVL importa e expande X1 em elementos renomeados; Xyce recebe o `.SUBCKT` hierárquico. Saída analítica 10/3 V com resistores de 1 kΩ. A comparação valida a expansão de editor para esse subcircuito resistivo, não o parser SPICE geral.','- `bjt-common-emitter-bias`: ponto de operação de polarização fixa, BJT NPN Gummel–Poon nível 1, VAF/VAR elevados e alta injeção desativada. Xyce recebeu parâmetros explícitos de transporte/carga e temperatura escolhida para igualar Vt fixa EEVL. Referência independente por bisseção da equação exponencial da base e reta de carga. Valida apenas DC deste exemplo, não AC/transiente nem compatibilidade integral de modelos.','- `bjt-common-emitter-transient`: entrada senoidal de 1 kHz, acoplada à base por 10 µF; 5 ms de simulação. EEVL Ebers–Moll e Xyce GP nível 1 usam parâmetros de transporte equivalentes, Early/alta injeção inativos e CJE/CJC/TF/TR nulos. Compara transiente externo acoplado, não cargas intrínsecas do BJT. A condição inicial é conferida por bisseção independente da polarização DC.','- `bjt-common-emitter-transient-capacitive`: mesmo circuito e duracao, com CJE=2 pF, CJC=1 pF, TF=0,1 ns e TR=5 ns ativos em ambos os modelos. Xyce usa passo de saida de 10 us e as trajetorias sao comparadas em grade comum de 10 us. A referencia independente confere o ponto inicial DC. As leis de carga Ebers-Moll e Gummel-Poon nao sao identicas em geral; a comparacao cobre somente estes parametros e circuito.','',
  'Todos os sete casos convergiram em EEVL Node, Edge e Xyce. Os valores DC atenderam às referências analíticas e a simulação do transformador preservou a razão de espiras na tolerância definida. O Xyce foi usado como programa externo; nenhum código de dispositivo ou suíte de regressão foi incorporado. Consulte o manifesto para hashes de dados e fontes.','',
  '## Reprodução em PowerShell','','Defina `XYCE` para o executável Xyce 7.10.0 local e `CHROME` para Microsoft Edge ou Chromium instalado. Os dois relatórios devem ser gerados antes de arquivar:','','```powershell',"$env:XYCE = 'C:/caminho/para/Xyce.exe'",'$env:SAMPLES = 30','$env:WARMUPS = 5','node scripts/benchmarks/run-xyce-linear.mjs --main-components artifacts/xyce-main-components-node',"$env:CHROME = 'C:/caminho/para/msedge.exe'",'node scripts/benchmarks/check-browser.mjs --xyce-main-components artifacts/xyce-main-components-browser','node scripts/benchmarks/archive-xyce-main-components.mjs artifacts/xyce-main-components-node artifacts/xyce-main-components-browser docs/validation/benchmarks/xyce-main-components','```','');
await writeFile(join(out,'results.md'),lines.join('\n'),'utf8');
const manifest={schema:'eevl-xyce-evidence/1',suite:'main-components',eevlCommit:n.reports[0].environment.eevlCommit,xyce:{version:n.reports[0].environment.xyce,executableSHA256:n.reports[0].environment.xyceExecutableSHA256},sources,files:[]};
for(const file of ['results.md','node.json.gz','browser.json.gz','waveforms.json.gz'])manifest.files.push({path:file,sha256:sha(await readFile(join(out,file)))});
await writeFile(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n','utf8');
console.log(`Archived ${cases.length} verified cases to ${out}`);
