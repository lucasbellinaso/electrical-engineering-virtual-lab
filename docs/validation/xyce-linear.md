# Validação externa linear com Xyce

Execução real em 05/12/2026 sobre EEVL `10b167aefff645ec895eb05e0830023b0dfe2bdd`,
com os adaptadores desta entrega. Escopo: o caminho público do editor
`runCircuitAnalysis`, em Node e Edge/Chromium, para sete circuitos lineares.
Nenhum algoritmo do motor foi alterado.

## Fontes, licença e ambiente

Os circuitos e as referências analíticas foram escritos para o EEVL, sob a
licença MIT do projeto. A ideia de verificar circuitos elementares também está
presente na [suíte de regressão do Xyce](https://github.com/Xyce/Xyce_Regression),
mas nenhum arquivo, comentário, modelo ou script dessa suíte GPL foi copiado.
Não se trata de executar ou validar a suíte oficial inteira.

Referência externa: **XyceNF Release 7.10.0**, pacote serial Windows obtido na
[página oficial de executáveis](https://xyce.sandia.gov/downloads/executables/).
Esse pacote contém modelos proprietários; os testes usam apenas R/C/L/V/I.
Executáveis, DLLs e modelos externos não são redistribuídos no EEVL. A cópia foi
extraída localmente, sem instalação global. SHA-256 do ZIP oficial:
`e3073b6335a43ecc732f56944806005c99b1a378c7d21e293779ae05453b955a`.
O hash do executável efetivamente utilizado está nos relatórios brutos.

Node 26.13.1, V8 14.6.202.34-node.40, Windows x64 10.0.26300,
Intel Core Ultra 7 155H. Edge 158.0.4370.61 (UA headless registra 158.0.0.0),
22 processadores lógicos informados ao navegador. O Xyce é um processo externo
de desenvolvimento; o navegador continua executando somente EEVL.

## Casos, equações e convenções

Todas as entradas estão em SI: V, A, Ω, F, H, Hz e s. Corrente positiva de
fonte flui do primeiro terminal ao segundo; uma fonte entregando energia tem
`I(V1)` negativo. Em AC, comparam-se partes real e imaginária, sem ambiguidade
de embrulhamento de fase. A entrada AC tem amplitude 1 V e fase zero.

| Caso | Entrada e componentes | Referência independente |
|---|---|---|
| Divisor DC | 10 V, dois resistores de 1 kΩ | saída 5 V; fonte −5 mA |
| Carga de corrente DC | 12 V, R1=3 kΩ, R2=6 kΩ, consumo de 1 mA na saída | saída 6 V; fonte −2 mA |
| RC passa-baixas AC | R=1 kΩ, C=1 µF | $H(s)=1/(1+sRC)$ |
| RC passa-altas AC | C=1 µF em série, R=1 kΩ para terra | $H(s)=sRC/(1+sRC)$ |
| RC transiente | fonte 1 V, R=1 kΩ, C=1 µF, $v_C(0)=0$ | $v_C(t)=1-e^{-t/(RC)}$ |
| RL transiente | fonte 1 V, R=10 Ω, L=1 mH, $i_L(0)=0$ | $i_L(t)=(1/R)(1-e^{-tR/L})$ |
| RLC transiente | fonte 1 V, R=20 Ω, L=10 mH, C=1 µF; estados iniciais zero | resposta subamortecida abaixo |

Para o RLC série, a saída é a tensão do capacitor:

$$\alpha=R/(2L),\quad \omega_d=\sqrt{1/(LC)-\alpha^2},$$
$$v_C(t)=1-e^{-\alpha t}\left[\cos(\omega_dt)+\frac{\alpha}{\omega_d}\sin(\omega_dt)\right].$$

As correntes das fontes nos filtros usam a impedância série RC:
$I(V1)=-1/(R+1/(j\omega C))$. As duas netlists DC também verificam KCL usando
as sondas de tensão/corrente. EEVL registra resíduo KCL em DC e resíduo AC
normalizado por $\|A\|_1\|x\|_\infty+\|b\|_\infty$; o CSV Xyce não expõe o
resíduo interno. `null` nos dados significa não medido, não zero.

## Protocolo e tolerâncias

- Cinco aquecimentos e 30 amostras, com ordem de candidatos alternada pelo
  runner compartilhado. Node: 420 amostras + 70 aquecimentos; navegador:
  210 amostras + 35 aquecimentos. **735 tentativas válidas**, sem falhas.
- Critério por componente: $|x-x_{ref}|\le a+r|x_{ref}|$; DC/AC: `a=1e-10`,
  `r=1e-9`; transiente: `a=2e-6`, `r=2e-5`. O valor absoluto usa a unidade
  da sonda (V ou A). KCL DC e resíduo EEVL adicional: máximo `1e-10`.
- AC: 51 frequências, dez pontos por década de 1 Hz a 100 kHz. DC usa `.op`
  no EEVL e uma varredura `.dc` de um único ponto no Xyce; circuito e estímulo
  físico são idênticos. A seleção de saída `.print` é específica do Xyce.
- Transientes: UIC e estados iniciais explícitos, trapezoidal com partida BE,
  `reltol=1e-9`, `abstol=1e-14`; EEVL ainda usa `vntol=1e-14`, `trtol=1`.
  Xyce recebe essas tolerâncias em TIMEINT e NONLIN-TRAN. Controladores de
  erro e seleção de ordem são distintos; tolerâncias iguais não implicam
  igual erro global ou trabalho interno.
- RC: duração 5 ms, saída a cada 100 µs; RL: 0,5 ms, saída a cada 10 µs;
  RLC: 5 ms, saída a cada 10 µs. Passo máximo comum igual a um décimo desse
  intervalo. Xyce interpola a saída; EEVL pousa nos tempos solicitados.
  Não há interpolação adicional no adaptador. A comparação cruzada exige
  grades completas, ordenadas e coincidentes, incluindo tempo zero.
- **Diferença de contrato explícita:** no EEVL, TSTEP também força os tempos
  de saída; no Xyce, influencia a partida BE. Por isso, o TSTEP do Xyce é
  `intervalo/1000`, e INITIAL_INTERVAL define a saída comum. Usar o intervalo
  de saída como semente de partida não é uma configuração equivalente de
  precisão. Não foram alteradas equações, componentes ou condições iniciais.
- EEVL é confrontado com a referência em todos os seus pontos internos;
  Xyce é confrontado em todos os pontos de seu CSV. A diferença entre os
  motores é calculada apenas na grade comum. A concordância entre motores
  é diagnóstico adicional, não substitui a referência analítica.

## Resultados reais

| Grandeza | Maior diferença EEVL × Xyce na grade comum |
|---|---:|
| DC | zero na representação de ponto flutuante desta execução |
| AC | 9,9920e-16 por componente real/imaginária |
| RC, tensão | 1,3500e-7 V |
| RL, corrente | 9,4125e-9 A |
| RLC, tensão | 1,2111e-6 V |

O maior erro analítico EEVL foi `1,2206e-6 V` no RLC, considerando todos os
pontos internos; o Xyce teve `1,1615e-8 V` na saída comum desse caso. Ambos
passaram no critério previamente fixado. No AC, o maior resíduo EEVL
normalizado foi `2,2203e-17`. O navegador também passou nos sete casos.

[Tabelas de precisão e mediana/p95](benchmarks/xyce-linear/results.md),
[manifesto de hashes](benchmarks/xyce-linear/manifest.json),
[todas as tentativas Node](benchmarks/xyce-linear/node.json.gz),
[todas as tentativas do navegador](benchmarks/xyce-linear/browser.json.gz) e
[netlists e sinais da grade comum](benchmarks/xyce-linear/waveforms.json.gz).
Os arquivos gzip são JSON UTF-8; podem ser lidos com `node:zlib` ou Python `gzip`.

Os tempos não permitem declarar um solver mais rápido: a medição EEVL inclui
parse/assembly/análise no mesmo processo; Xyce inclui iniciar o executável,
leitura da netlist e gravação/leitura do CSV. Inicialização e fases internas
do Xyce não foram isoladas; memória não foi medida. O RLC também atingiu precisão superior no Xyce,
com trabalho interno diferente. Não foi feita seleção ou troca de algoritmo.

## Reprodução

Obtenha legalmente uma cópia local do Xyce. No PowerShell, na raiz deste checkout:

```powershell
$env:XYCE = 'C:/caminho/para/Xyce.exe'
node scripts/benchmarks/run-xyce-linear.mjs artifacts/xyce-linear
$env:CHROME = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node scripts/benchmarks/check-browser.mjs artifacts/xyce-browser --xyce-linear
node scripts/benchmarks/archive-xyce-linear.mjs artifacts/xyce-linear artifacts/xyce-browser artifacts/xyce-archive
node --test tests/xyce-linear-validation.test.mjs tests/linear-ac.test.mjs tests/linear-transient.test.mjs
npm.cmd test
```

`WARMUPS`/`SAMPLES` permitem smoke menor no runner Node; o arquivador exige
5/30 para impedir que um smoke seja apresentado como medição completa.
Os dados históricos versionados não são sobrescritos pelo comando acima.
Os hashes de fontes no manifesto descrevem os bytes do ambiente original.

## Limites e próximos casos

Esta evidência valida somente os sete circuitos e sondas descritos. Não cobre
modelos não lineares, temperatura, fontes dependentes, Zener, subcircuitos,
expressões, importação de modelos, desempenho de grandes circuitos, Worker,
editor visual, offline ou medições físicas. Não torna o simulador SPICE completo.
Um próximo conjunto deve comparar modelos não lineares com parâmetros e
temperatura equivalentes e verificar conservação/resíduos em mais sondas.
Os testes existentes de convergência e energia continuam complementares.

As dez verificações iniciais do adaptador e os testes existentes de AC,
transiente e índice da ajuda passaram (50 testes no conjunto direcionado).
O arquivo gerado do índice precisou ser normalizado de CRLF para LF no
checkout Windows para a comparação byte a byte; sem alteração semântica.
`npm.cmd test` final: **5.757 aprovados, zero falhas, 2 ignorados e 12 TODO**
(5.771 testes, Node 26.13.1 / npm 11.20.0). A verificação de integridade do
portal também passou. A suíte funciona sem Xyce instalado; a execução externa
é opcional e separada dos testes determinísticos de CI.

## Revalidação após o merge da PR #168

Ainda em 05/12/2026, a branch de validação foi atualizada sem conflitos sobre
`main` **9ecf1ae**, após a incorporação da PR #168. Essa base acrescentou
varredura DC, Zener e recursos do editor, incluindo alterações em
`analysis-core.js`, parser e rotinas não lineares.

Os sete casos foram repetidos contra o Xyce como **smoke de correção**:
zero aquecimentos e uma execução por motor/caso (14 tentativas), todas válidas.
As diferenças EEVL/Xyce foram idênticas às registradas na tabela anterior.
O navegador repetiu 30 amostras e cinco aquecimentos por caso (245 tentativas),
também sem falhas. Os tempos desse smoke Node não são uma nova campanha de
desempenho. Os 735 registros originais e seus hashes de fontes foram preservados.

[Evidência separada da revalidação](benchmarks/xyce-linear/recheck-main-9ecf1ae.json.gz)
inclui os relatórios completos, a revisão executada e os hashes atuais de fontes;
o manifesto acrescenta somente a entrada desse novo arquivo. Para repetir o
smoke Node, use `WARMUPS=0` e `SAMPLES=1` nos comandos de reprodução; para a
campanha completa, remova essas variáveis ou use 5/30.

`npm.cmd test` nessa base: **5.795 aprovados, zero falhas, 2 ignorados e
12 TODO**, total de 5.809 testes (Node 26.13.1). Os recursos novos têm a
regressão da suíte, mas a comparação externa descrita aqui continua restrita
aos sete casos lineares: ela não valida externamente Zener ou a varredura DC.
