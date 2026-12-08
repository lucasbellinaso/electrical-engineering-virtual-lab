# Álgebra linear esparsa real

Este documento registra a primeira integração CSC. O acréscimo posterior de
[tokenizer/MNA/RLC](LINEAR-SPICE.md) usa manifest separado FOUNDATION.json;
os sete JS, tamanhos e hashes da base abaixo continuam preservados.

Primeira integração matemática MIT do plano [analógico/SPICE](ANALOG-SPICE-PLAN.md),
em 04/12/2026. Implementação pública em `assets/js/core/sparse.js`; algoritmos
originais fixados em `assets/vendor/spice-ts/solver/`. É álgebra compartilhada,
independente de circuito, DOM, EEVL Scripts ou infraestrutura de diagramas.

## Decisão LIN-001: especializar

O [piloto real](validation/spice-lu-benchmark.md) verificou a precisão e mostrou
vantagem clara de LU esparsa nos tridiagonais de 500 incógnitas, incluindo
adaptação. Nos casos pequenos o overhead pode favorecer a rotina densa.
Decisão: incorporar o subconjunto esparso auditado como API explícita, manter
`matrix.js::msolve` e `matrix.js::lu` para seus contratos densos e não adicionar
despacho automático por tamanho/densidade. Não se reimplementou LU ou AMD.

| Candidato / equivalente | Inventário e decisão |
|---|---|
| EEVL msolve / lu | Arrays densos, validação e pivoteamento parcial; já consumidos por aplicativos. Preservados. Não oferecem análise estrutural CSC reutilizável. |
| spice-ts fixado | Gilbert–Peierls, CSC, AMD e refatoração reutilizável. Fechamento de sete JS auditado, MIT por arquivo; medido contra EEVL. Incorporado como especialização. |
| [ml-matrix](https://github.com/mljs/matrix/blob/main/LICENSE) | MIT declarado; [LU existente](https://github.com/mljs/matrix/blob/main/src/dc/lu.js) usa operações matriciais densas. Acrescentaria outra implementação com sobreposição à álgebra densa; não copiado nem benchmarkado nesta entrega. |
| [Numeric.js](https://github.com/sloisel/numeric) | MIT declarado no README. Alternativa inventariada, sem fechamento de dependências/licença por arquivo nem comparação concluídos nesta etapa; nenhum código incorporado. |

O inventário das alternativas não é auditoria concluída nem prova de
superioridade global. A seleção desta etapa está sustentada pelos dois
candidatos efetivamente medidos e pelo fechamento já auditado do spice-ts.
Novos candidatos devem passar pelos mesmos [gates](REUSE-AUDIT.md).

O registro por arquivo, licença, dependências e fontes originais consta de
[UPSTREAM.json](../assets/vendor/spice-ts/solver/UPSTREAM.json) e
[UPSTREAM.md](../assets/vendor/spice-ts/solver/UPSTREAM.md). A licença MIT de
Mattia Fiumara é preservada. Os sete JS emitidos têm hashes idênticos aos usados
no piloto; não há alterações internas para adaptação. Não foram incorporados
BSIM4/ECL, fixtures incompatíveis, ngspice-WASM ou dependências de runtime npm.
O compilador TypeScript 5.9.3 é Apache-2.0, ferramenta de desenvolvimento.
Os sete JS emitidos ocupam 83.321 bytes sem compressão; a API pública importa
quatro deles, 79.437 bytes. Os demais preservam o fechamento original medido,
incluindo assembly/solveLU para regressão. Atualizações de upstream não são
automáticas: exigem revisão da licença/fechamento, novos hashes de proveniência
para a nova revisão e regressões/medições antes de mudar a versão distribuída.

## API e convenções

`sparseSolve(A,b)` resolve `A*x=b` real e quadrado, retornando **Float64Array
novo**. `A` é CSC canônico: `{format:'csc', rows:n, cols:n, colPtr, rowIndex,
values}`. Dimensões não vazias; colPtr tem n+1 inteiros começando em zero,
monótonos, e termina em nnz; rowIndex/values têm nnz elementos. Em cada coluna
as linhas são estritamente crescentes e estão em [0,n). Duplicações e linhas
fora de ordem são rejeitadas, não somadas/reordenadas silenciosamente. Entradas
estruturalmente armazenadas com valor zero são permitidas.

Os vetores aceitam Array, Float64Array ou Int32Array; os valores numéricos são
reais finitos e índices inteiros. Não há RHS matricial/múltiplo, aritmética
complexa, conversão implícita de strings, nem aceitação de matriz vazia nesta API.
`n <= 2147483646` e `nnz <= 2147483647` são limites de representação, não
garantias de memória disponível; consumidores devem impor seus limites de recursos.
Tipos inválidos geram TypeError; dimensões/estrutura inválidas, RangeError.

`createSparseFactorization(A)` copia o CSC e analisa/fatora imediatamente.
Retorna objeto com:

- `solve(b)`: copia o RHS, retorna Float64Array novo e não modifica o chamador.
- `refactor(values)`: copia nnz valores novos nas mesmas posições e refatora;
  preserva padrão/ordenação/buffers quando válido. Não recebe uma nova matriz.
- `statistics`: snapshot somente leitura dos contadores vendor
  `numericFactorizations` e `pivotReuseFactorizations`, sem expor buffers internos.
  Valores idênticos podem reutilizar fatores sem incrementar o primeiro contador.

LU usa ordenação AMD e pivoteamento por threshold 0.1; pivô máximo `<1e-18` gera
erro upstream com `code='SINGULAR_MATRIX'`. Não oferece absTol/relTol configurável;
a fronteira exata 1e-18 difere da opção `absTol:1e-18` do msolve, que usa `<=`.
Não é um teste universal de condicionamento ou posto numérico.

Nenhum buffer do usuário é retido ou alterado. Se uma refatoração numérica falhar,
`solve` é bloqueado até refatoração válida; o adaptador reinicializa o solver para
que o cache interno não salte a recuperação dos fatores anteriores. Nesse caso,
a próxima análise é refeita e os contadores são do novo solver. Uma entrada
inválida rejeitada antes de refatorar preserva a última fatoração válida.
Soluções não finitas são rejeitadas. O consumidor decide se o erro/resíduo obtido
atende à sua aplicação, escala e unidades; a API não adiciona regularização.

Exemplo adimensional (unidades e escala pertencem ao modelo chamador):

```js
import {sparseSolve,createSparseFactorization} from './assets/js/core/sparse.js';
const A={format:'csc',rows:2,cols:2,
  colPtr:[0,2,4],rowIndex:[0,1,0,1],values:[4,1,1,3]};
const x=sparseSolve(A,[1,2]); // [1/11, 7/11], dentro do arredondamento double
const factor=createSparseFactorization(A);
factor.refactor([8,2,2,6]);
const sameX=factor.solve([2,4]);
```

As rotinas são síncronas e puras quanto ao ambiente; consumidores com cargas
grandes devem usar os [serviços de Workers](WORKER-EXECUTION.md) existentes.
Não foi criado um novo gerenciador. AI Connection: esta camada é álgebra
genérica, portanto não ganhou ferramenta especializada redundante; EEVL Scripts
continua a rota de cálculo genérico. O registro de funções da linguagem não foi
ampliado nesta entrega.

## Build, distribuição e offline

`node scripts/vendor-spice-solver.mjs` reutiliza `prepare-spice.mjs`, verifica
fontes fixadas e gera/copia os JS previamente compilados. `--check` recompila
com TypeScript 5.9.3 strict/noEmitOnError e exige igualdade dos hashes; não atualiza
fontes ou hashes para aceitar divergências. Instruções completas no UPSTREAM.md.
`npm test` verifica proveniência e contratos usando JS local; não precisa npm
install, rede, TypeScript nem artifacts de desenvolvimento pré-existentes.

O manifesto offline percorre o dist/ ESM em vez de tratá-lo como bundle fechado.
O inventário do EEVL Scripts já inclui o diretório core: agora inclui sparse.js e seus
quatro arquivos vendor de runtime, sem arquivar fontes TS ou documentos de licença
no cache. Essa inclusão no inventário não registra funções novas na linguagem.
O código continua estático, sem build no navegador. VERSION avançou para 1.1.95;
os módulos seguem sob demanda, fora do precache global.

## Evidência desta integração

`tests/core-sparse.test.mjs` cobre soluções conhecidas/MNA/condicionamento,
imutabilidade, 35 mudanças de valores, contagem de refatorações, padrões com
zeros, entradas inválidas, singularidade/recuperação, hashes e dependências offline.
Os consumidores numéricos densos continuam cobertos pela suíte geral.

O primeiro consumidor da API pública é o benchmark de integração, que usa
runner/cases/metrics/aggregate compartilhados e as mesmas tolerâncias do piloto.
As evidências de tempo da API pública são separadas das medições históricas do
upstream: validação/cópia fazem parte de sparseSolve e são medidas na execução.
Há quatro fixtures CSC (tridiagonal n=100/500, MNA 24 seções, condição prescrita
1e6 com n=20), cenários independente/padrão fixo, cinco aquecimentos e 30 amostras.
Setup fixo inclui análise **e fatoração inicial** uma vez, explicitamente separado.

Execute sequencialmente:

```powershell
node scripts/vendor-spice-solver.mjs --check
node --test tests/core-sparse.test.mjs
node scripts/benchmarks/run-integrated-sparse.mjs artifacts/sparse-integration
$env:CHROME='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node scripts/check-worker-browser.mjs --sparse
npm.cmd test
```

O driver de navegador existente foi reutilizado: testa o módulo publicado sob
CSP somente self, subdiretório, prepara o inventário real do EEVL Scripts, desliga o
servidor HTTP e importa o solver em um **documento novo**, eliminando falso
positivo de cache de módulos em memória. Não valida um simulador SPICE completo.

Resultados reais em Node 26.13.1 / V8 14.6.202.34-node.40 e Edge 158.0.4370.45,
Windows x64, Core Ultra 7 155H: **8 relatórios / 16 resultados de candidatos por
ambiente**, todos válidos. São 960 amostras e 160 aquecimentos nos dois ambientes.
Máximo erro absoluto: 1,394e-10; máximo erro backward: 6,468e-14,
dentro de `abs <= 1e-8 + 1e-7*max|Xref|` e backward `<=1e-12`.

Exemplo da tridiagonal n=500, tempo **total** pareado de preparação+execução em
ms (mediana / p95, sem somar medianas de fases):

| Ambiente / cenário | msolve | API CSC publicada |
|---|---:|---:|
| Node / independente | 42,102900 / 45,511600 | 0,490350 / 0,775000 |
| Node / padrão fixo | 52,887750 / 83,467000 | 0,437850 / 1,074700 |
| Chromium / independente | 40,555000 / 51,500000 | 0,615000 / 1,055000 |
| Chromium / padrão fixo | 81,190000 / 127,395000 | 0,640000 / 1,385000 |

Setup não está nesses totais e é preservado no JSON por caso. Os cenários são
distintos; não se comparam esses números diretamente com outras rodadas, JIT,
GC ou ambientes. Essa tabela sustenta a especialização esparsa no caso medido,
não um limiar universal de despacho ou precisão fora dos fixtures.

Dados completos, incluindo aquecimentos, memória, métricas e falhas:
[Node](validation/benchmarks/sparse-integration-node.json.gz),
[Chromium e offline](validation/benchmarks/sparse-integration-browser.json.gz),
[manifest com hashes](validation/benchmarks/sparse-integration-evidence.json).
Os gzip preservam os JSON produzidos pelos comandos acima; a versão de navegador
inclui três checks aprovados (CSP/subdiretório, benchmarks e documento novo offline).
O build foi reproduzido por `vendor-spice-solver.mjs --check`, com os sete JS
iguais à evidência histórica. A CI foi configurada para esse check e para
`check-worker-browser.mjs --sparse`; execução remota ainda não realizada.

Regressão geral local: `npm.cmd test`, Node 26.13.1 / npm 11.20.0, **5.424
aprovados, zero falhas, 2 ignorados e 12 TODO existentes** (5.438 no total).
Os seis testes novos da API esparsa passaram; nenhum skip/TODO foi acrescentado.
Os hashes gzip/descomprimidos e das fontes das duas etapas foram conferidos:
as evidências do piloto e seus adaptadores originais permanecem intactos.

Firefox/Safari, dispositivos físicos, matrizes complexas e outras bibliotecas
não foram medidos nesta entrega. Parser/MNA/dispositivos/análises SPICE seguem
como próximo subconjunto a auditar, antes da interface do simulador.

Nota AC: o LU esparso **complexo** do spice-ts (`complex-sparse-solver.ts`) foi
incorporado depois, em manifesto separado (`AC.json`; ver [LINEAR-SPICE.md](LINEAR-SPICE.md),
seção "Análise AC"). A API real (`sparseSolve`, `createSparseFactorization`) não mudou; `core/sparse.js` passou a
exportar também `createComplexSparseFactorization(G,C,omega)` (`G + jωC`, mesmo padrão CSC, `refactor(omega)`,
`solve(bRe,bIm) → {re,im}`, `statistics`) e `complexSparseSolve(Re,Im,bRe,bIm)`, com o adaptador
EEVL-CSC → CSC do spice-ts e validação no próprio módulo. Testes em `tests/core-sparse.test.mjs`
(contra `csolve`, 1e-9, singularidade). `circuits/linear-ac.js` usa apenas essa API.
