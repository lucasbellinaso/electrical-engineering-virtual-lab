#!/usr/bin/env node
// Benchmarks do Script Studio (fase 5): modo de depuração × modo rápido, no Node (V8, o motor do Chrome/Edge).
// Ferramenta de desenvolvimento; NÃO faz parte de `npm test`. Resultados registrados em docs/SCRIPT-EXECUTION.md.
// Uso: node scripts/bench-script-studio.mjs [filtro]   (BENCH_REPS=5 para mais repetições)
//
// Critério de aceitação da fase 5 (docs/SCRIPT-STUDIO.md seção 6): laço escalar de 10^7 iterações pelo menos
// 20× mais rápido no modo rápido que no de depuração. O modo de depuração é medido com o gerador consumido
// direto (sem condutor nem Worker), ou seja, o custo mínimo dele; na página o modo de depuração é mais lento.
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';

import { benchmark } from './benchmarks/runner.mjs';
import { writeFile } from 'node:fs/promises';
import os from 'node:os';

const rt = Object.freeze({ ...runtime, ...support });
const REPS = Number(process.env.BENCH_REPS) || 3;

const CASES = [
  { name: 'laço escalar 1e7 (s = s + 1/k^2)', target: 20, src: 's = 0;\nfor k = 1:1e7\n  s = s + 1/k^2;\nend\ndisp(s)' },
  { name: 'laço escalar com if (1e7)', src: 'c = 0;\nfor k = 1:1e7\n  if mod(k, 3) == 0\n    c = c + 1;\n  end\nend\ndisp(c)' },
  { name: 'while escalar (1e7)', src: 'k = 0; s = 0;\nwhile k < 1e7\n  k = k + 1;\n  s = s + k*0.5;\nend\ndisp(s)' },
  { name: 'laços aninhados com A(i,j) (500×500)', src: 'n = 500; A = zeros(n,n);\nfor j = 1:n\n  for i = 1:n\n    A(i,j) = i + 2*j;\n  end\nend\ndisp(sum(sum(A)))' },
  { name: 'preencher e ler 500×500 em laço duplo', src: 'n = 500; A = zeros(n,n);\nfor j = 1:n\n  for i = 1:n\n    A(i,j) = i + 2*j;\n  end\nend\ns = 0;\nfor j = 1:n\n  for i = 1:n\n    s = s + A(i,j);\n  end\nend\ndisp(s)' },
  { name: 'declarada real 100×100 (preencher e ler)', src: 'n = 100; real A = zeros(n,n);\nfor j = 1:n\n  for i = 1:n\n    A(i,j) = i + 2*j;\n  end\nend\ns = 0;\nfor j = 1:n\n  for i = 1:n\n    s = s + A(i,j);\n  end\nend\ndisp(s)' },
  { name: 'crescimento y(end+1) = k em laço (3e4; O(n²), sem capacidade reservada)', src: 'y = [];\nfor k = 1:3e4\n  y(end+1) = k;\nend\ndisp(sum(y))' },
  { name: 'leitura A(i) em laço (1e6)', src: 'v = linspace(0, 1, 1e6); s = 0;\nfor i = 1:1e6\n  s = s + v(i);\nend\ndisp(s)' },
  { name: 'função do usuário em laço (1e6)', src: 's = 0;\nfor k = 1:1e6\n  s = s + f(k);\nend\ndisp(s)\nfunction y = f(x)\n  y = 2*x + 1;\nend' },
  { name: 'sin/exp escalares (1e6)', src: 's = 0;\nfor k = 1:1e6\n  s = s + sin(k)*exp(-k/1e6);\nend\ndisp(s)' },
  { name: 'vetorizado sin (1e6 elementos × 20)', src: 't = linspace(0, 1, 1e6);\nfor r = 1:20\n  y = sin(2*pi*50*t);\nend\ndisp(sum(y))' },
  { name: 'complexo escalar em laço (2e5)', src: 'z = 0;\nfor k = 1:2e5\n  z = z + exp(1i*k/1000);\nend\ndisp(abs(z))' },
];

async function load(src, mode) {
  const r = translate(src, { mode });
  if (!r.ok) throw new Error(`${mode}: ${JSON.stringify(r.errors[0])}`);
  return import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
}

function prepareRun(mod, mode) {
  const env = Object.create(null);
  let out = '';
  const io = {
    env, decls: Object.create(null), format: 'short', lang: 'pt-BR', write(t) { out += t; }, display() {}, publish() {}, setFormat() {}, clc() {}, clearVars() {},
  };
  rt.setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) });
  rt.setOutputSink((t) => { out += t; });
  rt.setActiveIo(io);
  rt.resetRandom(0);
  return { execute() {
    if (mode === 'fast') mod.main(rt, env, io);
    else { const g = mod.main(rt, env, io); while (!g.next().done); }
    return out.trim();
  }};
}

const filter = process.argv[2];
if(!CASES.some(c=>!filter||c.name.includes(filter)))throw new Error('Nenhum caso corresponde ao filtro: '+filter);
console.log(`Node ${process.version}, ${REPS} repetições (mediana)\n`);
console.log('caso | depuração (ms) | rápido (ms) | ganho');
console.log('--- | ---: | ---: | ---:');
let failed = false;
const reports=[];
for (const c of CASES) {
  if (filter && !c.name.includes(filter)) continue;
  const debug=await load(c.src,'debug'), fast=await load(c.src,'fast');
  // Preserve the legacy comparison against debug output, outside measured trials.
  const reference=prepareRun(debug,'debug').execute();
  const report=await benchmark({id:c.name,metadata:{source:c.src,target:c.target??null,referenceMode:'debug',reference},
    makeInput:()=>null,
    candidates:[['debug',debug],['fast',fast]].map(([mode,mod])=>({
      id:mode,prepare:()=>prepareRun(mod,mode),run:state=>state.execute()
    })),
    validate:out=>({valid:out===reference,metrics:{output:out},reason:'Output differs from debug reference'})
  },{warmups:1,samples:REPS,environment:{node:process.version,v8:process.versions.v8,os:os.platform(),arch:os.arch(),cpu:os.cpus()[0]?.model}});
  reports.push(report);
  const [d,f]=report.results;
  if(!d.eligible||!f.eligible){failed=true;console.log('SAÍDAS DIFERENTES OU FALHA em "'+c.name+'"');continue;}
  const dm=d.statistics.runMs.median,fm=f.statistics.runMs.median;
  const gain=fm>0?dm/fm:null;
  const mark=c.target&&gain!==null?' (meta '+c.target+'×: '+(gain>=c.target?'ok':'NÃO')+')':'';
  console.log(c.name+' | '+dm.toFixed(0)+' | '+fm.toFixed(0)+' | '+(gain===null?'—':gain.toFixed(1)+'×')+mark);
}
if(process.env.BENCH_JSON) await writeFile(process.env.BENCH_JSON,JSON.stringify(reports,null,2)+'\n');
if(failed) process.exitCode=1;
