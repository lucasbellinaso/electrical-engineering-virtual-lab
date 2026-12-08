# Piloto real de álgebra linear — EEVL e spice-ts

Execução local em 04/12/2026. Escopo: validar a infraestrutura de benchmarks
antes das auditorias descentralizadas. Não incorpora um solver aos aplicativos,
não altera os consumidores de `msolve` e não valida um simulador SPICE completo.
Contratos: [executor](../BENCHMARK-RUNNER.md), [casos](../BENCHMARK-CASES.md),
[auditoria](../REUSE-AUDIT.md) e [plano analógico](../ANALOG-SPICE-PLAN.md).

## Inventário e elegibilidade do subconjunto

Registro LIN-PILOT-001, responsável: implementação assistida nesta branch,
estado: **benchmark concluído para este subconjunto**; decisão de incorporação
continua pendente de revisão. Base EEVL:
`b63fb375f4845982b1777593e96d5a51d4ff6466`, função `msolve` em
`assets/js/core/matrix.js` (eliminação densa de Gauss–Jordan com pivoteamento
parcial). O candidato usa LU esparsa Gilbert–Peierls. O núcleo já possui álgebra densa, complexa e
fatorações; não foi criado outro algoritmo EEVL. Consumidores preservados incluem
análise nodal resistiva, EEVL Scripts e demais rotinas do núcleo.

Candidato: [spicets/spice-ts, revisão fixada](https://github.com/spicets/spice-ts/tree/21159f75ea841530c8cdcaf64e5a98a844d79d47),
`packages/core/src/solver/lu-solver.ts::solveLU`. O package declara versão 0.5.0.
A revisão, e não a versão semântica, identifica o código medido.

O [lock por arquivo](../../scripts/benchmarks/spice-source-lock.json) registra
SHA-256, blob Git, imports e evidência de licença dos onze arquivos inspecionados.
Os bytes foram comparados com os blobs da árvore recursiva do commit, sem
truncamento. A árvore não contém licença/NOTICE alternativo nos ancestrais deste
subconjunto nem no diretório solver. Os arquivos selecionados não apresentam
aviso de licença distinto. A licença raiz e o manifest do core são MIT, copyright
Mattia Fiumara; [aviso preservado](../../scripts/benchmarks/SPICE-LICENSE.txt).

| Arquivos upstream | Papel e dependências | Destino no piloto |
|---|---|---|
| `solver/lu-solver.ts` | SparseMatrix → CSC → fábrica de solver | Compilado sem modificar a fonte |
| `solver/sparse-matrix.ts` | Map de Maps; sem imports | Compilado sem modificar a fonte |
| `solver/csc-matrix.ts` | Conversão e scatter; import de tipo SparseMatrix | Compilado sem modificar a fonte |
| `solver/sparse-solver.ts` | Contrato e fábrica GilbertPeierlsSolver | Compilado sem modificar a fonte |
| `solver/gilbert-peierls.ts` | LU, pivoteamento, SingularMatrixError e AMD | Compilado sem modificar a fonte |
| `solver/amd-ordering.ts` | Ordenação original AMD-style; tipo CSC | Compilado sem modificar a fonte |
| `errors.ts` | Classes de erro; import **somente de tipo** ConvergenceTelemetry | Compilado sem modificar a fonte |
| `types.ts` | Declarações de telemetria, além de interfaces do simulador | Original preservado; apenas três interfaces extraídas literalmente para `.d.ts` |
| `devices/device.ts` | Dependência direta do types.ts completo; constante DEVICE_GMIN | Inspecionado; não compilado nem carregado |
| `packages/core/package.json`, `LICENSE` | Manifest e licença | Preservados para proveniência |

O fechamento de **runtime** consiste nos seis arquivos solver e errors.js, sem
pacotes externos. O fechamento de tipos usa três interfaces exatas de telemetria
extraídas por AST para uma árvore de compilação separada; suas referências a
ConvergenceFailureKind resolvem para errors.ts. Isso evita importar circuitos,
dispositivos e motores por dependências de tipos irrelevantes. Não se afirma
verificação de tipos do spice-ts inteiro. Originais baixados não são editados.

Não foram incorporados BSIM4/ECL, fixtures/corpora com licenças distintas,
ngspice-WASM ou o peer opcional eecircuit-engine. A auditoria vale somente para
os arquivos listados. A ordenação AMD upstream se declara implementação original
do método publicado, sem código SuiteSparse copiado no arquivo inspecionado.
O compilador TypeScript **5.9.3** (Apache-2.0, conforme LICENSE.txt do pacote) é ferramenta de desenvolvimento fixada;
não é dependência do portal. O build faz checagem `strict`, `noEmitOnError`,
target ES2022 e módulos NodeNext. Fontes, licença e hashes dos JS emitidos ficam
em `artifacts/spice-lu/`; nada é adicionado ao runtime, catálogo ou cache PWA.

## Contratos, casos e critérios definidos antes da medição

`msolve` aceita arrays de linhas e RHS coluna; `solveLU` recebe SparseMatrix e
Float64Array. O solve upstream **sobrescreve o RHS**. O adaptador produz RHS novo
e preserva o fixture para validação. Os dois devolvem a mesma orientação de
saída ao harness; o custo de conversão da saída está no tempo de execução.

Critérios em todas as tentativas: erro máximo absoluto
`<= 1e-8 + 1e-7 * max(abs(Xref))` e erro backward `<= 1e-12`.
Erro backward: `||AX−B||∞ / (||A||∞ ||X||∞ + ||B||∞)`; registram-se também
erro relativo e resíduo absoluto. Critérios de solução iguais não tornam os
contratos internos idênticos: EEVL usa `{absTol:1e-18, relTol:0}` e rejeita
pivô máximo `<=1e-18`; upstream rejeita `<1e-18`, prefere pivô diagonal com
threshold 0.1 e usa ordenação AMD. A diferença na fronteira é deliberadamente
documentada. Não se alteraram pivoteamento ou equações de nenhum candidato.

24 fixtures, cada um nos cenários independente e padrão fixo:

- `linearCase`: n=10,50,100,250,500; densidades probabilísticas 0.01,0.1,1;
  seed=42, um RHS, real, scaleRatio=1. A densidade realizada e nnz ficam no JSON.
- `conditionedCase`: n=20, seed=42; condição 2-norma prescrita 1,1e3,1e6,
  em casos separados. A condição não é inferida da escala das linhas.
- `sparseCase`: n=10,100,500; seed=42; tridiagonal CSC nativo com diagonal 4 e
  vizinhos −1. O adaptador EEVL paga a densificação; upstream paga assembly/CSC.
- `mnaCase`: escadas resistivas com 4,24,124 seções; R=1000 Ω, fonte=5 V,
  incógnitas de tensão e corrente da fonte ideal, incluindo diagonal MNA nula.

Na MNA, cada erro de incógnita é apresentado em sua unidade nativa (V ou A);
o critério único acima se aplica numericamente a cada elemento. As normas são
diagnósticos da matriz montada com essa escala, sem adimensionalização das
equações de KCL e das restrições de tensão; não representam balanço de potência.

Referências: solução conhecida fabricada em linear/conditioned, stencil
independente de três pontos em sparse e solução analítica da escada em MNA.
O RHS de linear/conditioned usa `mmul` EEVL; isso valida os solvers contra a
solução conhecida, **não** constitui referência independente para multiplicação
matricial. Reutilizam-se cases/metrics/runner/aggregate existentes. Os adaptadores
SciPy/Octave de `references.mjs` são de raízes/discretização e não servem como
referência de sistemas lineares; não se atribui a eles uma validação inexistente.

No cenário independente, `solveLU` faz a conversão SparseMatrix→CSC, análise,
fatoração e solve a cada chamada. Um terceiro candidato `spice-phases` executa
a mesma sequência por APIs públicas, instrumentando fases; seus tempos não são
substitutos dos tempos de `solveLU`. No cenário de padrão fixo, análise e buffers
são preparados uma vez, com setup registrado separadamente; em cada tentativa
atualizam-se valores, refatora-se e resolve-se. EEVL continua uma solução completa
a cada tentativa, pois `msolve` não oferece análise reutilizável.

Todos os candidatos recebem os mesmos A/B por índice. A e B são multiplicados
por `1+0.001*(índiceGlobal+1)` a cada tentativa, inclusive entre aquecimento e
amostra, preservando X e padrão. Isso impede o atalho upstream de reutilização
de fatores para valores idênticos. É uma sequência controlada de refatoração,
não uma simulação de todos os padrões de variação de Newton de circuitos reais.

Cinco aquecimentos e 30 amostras, ordem rotativa/reversa do runner; nenhuma
medição de tempo em paralelo com outra rodada ou suíte de testes desta tarefa.
Tempo total é a soma pareada preparação+execução de cada tentativa, resumida
depois; não se somam medianas de fases. Preparação inclui cópia/alteração do
fixture e adaptadores. Validação e snapshots de memória ficam fora do relógio.
No navegador há pausas entre tentativas para atender o event loop, também fora
dos intervalos medidos; o driver ativa a página e desabilita throttling de
temporizadores/renderizadores em segundo plano. Uma tentativa anterior excedeu
o prazo CDP por não ceder o event loop; outra foi interrompida ao detectar a
página oculta e throttling. Esses lotes incompletos não são usados nas tabelas.
Uma primeira rodada completa confirmou correção, mas o relógio de 0,1 ms
quantizou alguns casos pequenos em zero; a rodada final usa COOP/COEP no
servidor **de desenvolvimento** e registra `crossOriginIsolated` e a menor
diferença positiva observada do relógio. Não é alteração de headers do portal.
`msolve` e `solveLU` não expõem separação interna das
fases; não foram alterados só para acrescentar timers.

## Evidências e reprodução

Rodadas finais: **48 relatórios / 120 resultados de candidatos por ambiente**,
com 3.600 amostras e 600 aquecimentos em cada um, todos válidos. Total de
8.400 tentativas arquivadas. Node 26.13.1 / V8 14.6.202.34-node.40 e
Edge 158.0.4370.45 (Chromium, headless), Windows 10.0.26200 x64,
Intel Core Ultra 7 155H, 22 CPUs lógicas e 16.730.685.440 bytes de RAM.
A versão completa do Edge foi lida de ProductVersion/FileVersion do executável;
o user-agent reduzido também fica registrado no JSON. No navegador, isolamento
de origem confirmado e resolução positiva mínima observada ≈0,005 ms.

| Ambiente | Erro absoluto máximo | Erro backward máximo |
|---|---:|---:|
| Node | 1,393652e-10 | 6,467790e-14 |
| Chromium | 1,217597e-10 | 6,212862e-14 |

Exemplos de **medianas totais** no cenário independente (ms):

| Caso | Node EEVL / solveLU | Chromium EEVL / solveLU |
|---|---:|---:|
| Linear denso n=10 | 0,014250 / 0,048950 | 0,075000 / 0,177500 |
| Linear denso n=500 | 273,593850 / 210,131900 | 262,437500 / 234,315000 |
| Tridiagonal CSC n=500 | 75,743100 / 0,972750 | 73,302500 / 0,732500 |

Neste recorte, o overhead favorece EEVL no caso pequeno; a estrutura esparsa
favorece o candidato LU. O denso grande apresenta diferença menor e variabilidade
relevante (ver p95). Isso não define um ponto de troca universal ou uma política
de despacho para o produto. O cenário com padrão fixo é reportado separadamente.

As [tabelas geradas e dados brutos completos](benchmarks/spice-lu-results.md)
contêm ambiente, mediana/p95, totais, fases, setup e máximos de erro. Cada JSON
comprimido mantém todas as tentativas, inclusive aquecimentos, métricas, falhas,
snapshots de memória e proveniência do build. O
[manifest de evidências](benchmarks/spice-lu-evidence.json) registra hashes dos
arquivos e das fontes do adaptador. Os arquivos gzip podem ser lidos com
`node:zlib.gunzipSync`; não requerem um serviço externo.

Com Node 22+ e o repositório como diretório atual:

```powershell
npm.cmd install --prefix artifacts/benchmark-tools --no-audit --no-fund --ignore-scripts --save-exact typescript@5.9.3
node scripts/benchmarks/prepare-spice.mjs
node scripts/benchmarks/check-spice.mjs
node scripts/benchmarks/run-spice.mjs artifacts/spice-full --full
$env:CHROME='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node scripts/benchmarks/check-browser.mjs artifacts/spice-browser-full --spice --full
node scripts/benchmarks/archive-spice.mjs artifacts/spice-full/report.json artifacts/spice-browser-full/report.json docs/validation/benchmarks
node scripts/benchmarks/check-browser.mjs artifacts/benchmark-smoke
$env:BENCH_REPS='2'
$env:BENCH_JSON='artifacts/benchmark-smoke/script-studio.json'
node scripts/bench-script-studio.mjs 'declarada real'
npm.cmd test
```

Execute os comandos de medição sequencialmente. Sem `--full`, o piloto usa nove
fixtures/18 relatórios para testar o ambiente primeiro. Os casos do EEVL Scripts
comparam saídas com debug, portanto são regressão, não referência científica
independente. Filtro sem casos agora falha explicitamente. O smoke gráfico exige
rótulos SVG existentes e caixas com dimensões positivas, além de caminhos reais.

Registros dos smokes: [EEVL Scripts](benchmarks/script-studio-smoke.json)
(um caso, debug/fast, um aquecimento e duas amostras por candidato, todos válidos)
e [SVG](benchmarks/schematic-smoke.json) (auto/astar, um aquecimento e três
amostras por candidato; nove rótulos existentes com dimensões positivas por
tentativa). A saída numérica de EEVL Scripts foi igual em ambos os modos. A meta de
velocidade do script é informativa; este smoke de duas amostras não seleciona
solver nem valida cientificamente o aplicativo.

Verificações finais no ambiente acima, npm 11.20.0:

- `npm.cmd test`: 5.432 testes, **5.418 aprovados, zero falhas, 2 ignorados e
  12 TODO existentes**; integridade do portal passou (486 scripts JS, 129 JSON,
  591 links locais). Os novos testes de benchmark não acrescentam skip/TODO.
- `node scripts/benchmarks/check-spice.mjs`: 635 verificações determinísticas
  aprovadas, incluindo RHS in-place, 35 mudanças de valores por fixture do
  piloto, contagem de fatorações numéricas (sem atalhos para valores idênticos),
  pivoteamento, singularidade, dimensão inválida e diferença de limiar em 1e-18.
- Nova execução de `prepare-spice.mjs`: checagem strict aprovada e os sete JS
  emitidos reproduzidos com SHA-256 idêntico ao build usado nas medições.
- Hashes gzip/descomprimidos, schemas, contagens e hashes das fontes do adaptador
  conferidos após arquivar. As tentativas permanecem disponíveis integralmente.

## Decisão e limites

A infraestrutura está exercitada com algoritmos reais, formatos diferentes e
reutilização estrutural explícita. Os resultados sustentam a continuidade das
auditorias com o mesmo contrato; não há seleção global de vencedor nem migração
de consumidores nesta etapa. A decisão matemática depende do tipo e tamanho de
problema, custo de conversão, precisão, manutenção e regressões de cada consumidor.

São sistemas reais de um RHS, até 500 incógnitas, predominantemente bem
condicionados ou com condição prescrita até 1e6; não cobrem matrizes complexas,
múltiplos RHS, grandes malhas, todos os casos singulares/quase singulares,
overflow, Newton ou análises DC/AC/transientes completas. Testes determinísticos
adicionais verificam singularidade, dimensão inválida e pivoteamento. Memória é
snapshot do processo/heap compartilhado, não pico nem alocação exclusiva de um
solver. `performance.memory` é estimativa específica de Chromium. Resultados de
memória também incluem referências densas e alocações de validação do harness,
mesmo quando o fixture original é CSC. Resultados de
tempo dependem de JIT, GC, resolução do relógio, energia, temperatura e processos
externos da máquina; não foram impostos limiares absolutos de desempenho em CI.
Não foram executados Firefox, Safari, hardware físico nem referência SciPy/Octave
nova nesta comparação. Auditorias descentralizadas ainda não foram iniciadas.
