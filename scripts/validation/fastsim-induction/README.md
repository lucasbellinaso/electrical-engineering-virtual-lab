# Máquina de indução: comparação com circuito equivalente

Ensaio exploratório do item F1 da auditoria #316. Compara a máquina isolada do FastSim com o circuito equivalente fasorial por fase, calculado por álgebra complexa independente do algoritmo temporal do motor. A comparação adicional com OpenModelica é descrita abaixo; não há comparação com uma máquina física.

## Modelo e procedimento

Alimentação trifásica equilibrada de 380 V RMS entre linhas, 50 Hz, velocidade imposta e escorregamentos positivos de 1%, 3% e 5%. Rs = 1,405 Ω, Rr = 1,395 Ω, Ls = Lr = 0,005839 H (dispersões), Lm = 0,1722 H, dois pares de polos. Sem filtro, saturação ou perdas no ferro; fluxos iniciais nulos. A referência usa Zs = Rs + jωLs, Zm = jωLm, Zr = Rr/s + jωLr, com Zm e Zr em paralelo. Torque eletromagnético = 3 |Ir|² (Rr/s)/(ω/p), com fasores RMS.

Executar na raiz do repositório:

```sh
node scripts/validation/fastsim-induction/validate.mjs
```

Simulam-se 2 s com passos de 10 e 5 µs. A corrente RMS trifásica e o torque médio são calculados na janela de 1,8 a 2 s; cada ciclo tem 20 ms. As fontes são avaliadas no início do passo, o estado é avançado pelo stepper e o torque é calculado antes de avançar o fluxo do rotor. O ensaio usa diretamente os módulos de rede e máquina, não o exemplo completo nem o motor de execução e interface. Em caso de diferenças, verificar o alinhamento temporal dos sinais e o transitório antes de atribuir a causa.

## Resultados observados

Revisão da main `a3f7b8d358472719c0b776668ded3fe5c2724fe4`, Node 24, Linux. Erros assinados: (FastSim − referência)/referência.

| Escorregamento | Passo (µs) | I referência (A RMS) | I FastSim (A RMS) | Erro I (%) | Torque referência (N·m) | Torque FastSim (N·m) | Erro torque (%) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1% | 10 | 4,183860 | 4,183861 | +0,000022 | 6,042331 | 6,065995 | +0,39165 |
| 1% | 5 | 4,183860 | 4,183859 | −0,000008 | 6,042331 | 6,054163 | +0,19583 |
| 3% | 10 | 5,948001 | 5,948003 | +0,000022 | 17,379964 | 17,402640 | +0,13047 |
| 3% | 5 | 5,948001 | 5,948001 | −0,000008 | 17,379964 | 17,391302 | +0,06524 |
| 5% | 10 | 8,325360 | 8,325362 | +0,000022 | 27,666179 | 27,687825 | +0,07824 |
| 5% | 5 | 8,325360 | 8,325359 | −0,000009 | 27,666179 | 27,677002 | +0,03912 |

O erro de torque aproximadamente cai pela metade com o passo nestes pontos; não identifica por si só sua causa. O valor a 3% é coerente com o piloto anterior de OpenModelica documentado na #316. Não foram fixados critérios de aceite antes deste ensaio: os números são informativos e não caracterizam aprovação geral. Formas de onda durante transitórios, acionamento com inversor e investigação da defasagem temporal permanecem fora deste ensaio.

## Comparação com OpenModelica

OpenModelica v1.28.0-dev.beta.1.20+g920d726.cmake, Debian 13, GCC. O modelo independente integra os fluxos αβ do estator e rotor em velocidade imposta, a partir de fluxos nulos, com os mesmos parâmetros e alimentação; integra torque e corrente quadrática na janela de 1,8 a 2 s. Simulação de 2 s, tolerância 1e-10, 20000 intervalos de saída; o solver usa passos internos adaptativos. RMS é calculado pela soma dos quadrados de αβ dividida por dois. Não é modelo da biblioteca padrão Modelica: as equações foram construídas separadamente, com as mesmas hipóteses da máquina do FastSim.

| Escorregamento | OpenModelica I RMS (A) | OpenModelica torque médio (N·m) | FastSim I RMS (A), 10 µs | FastSim torque médio (N·m), 10 µs |
|---:|---:|---:|---:|---:|
| 1% | 4,183860 | 6,042330 | 4,183861 | 6,065995 |
| 3% | 5,948002 | 17,379963 | 5,948003 | 17,402640 |
| 5% | 8,325360 | 27,666179 | 8,325362 | 27,687825 |

Reproduzir com `omc`, GCC, G++ e Make disponíveis:

```sh
python3 scripts/validation/fastsim-induction/validate-openmodelica.py
```

O programa cria os arquivos de modelo, compilação e CSV em um diretório temporário e imprime as métricas. Não há dependência de OpenModelica para executar o ensaio fasorial. Esta comparação cobre médias em regime, não valida ponto a ponto o transitório, inversor ou controle. Nenhum limite foi estabelecido previamente; os resultados são exploratórios.

## Formas de onda de corrente — 16/12/2026

Comparação em 0–65 ms, incluindo o transitório inicial. Erros absolutos FastSim − OpenModelica, sem ajuste de fase; em ambos os casos a saída do OpenModelica está na grade de 10 µs, e na execução de 5 µs apenas as amostras coincidentes foram comparadas. Máquina isolada, velocidade imposta de 1455 rpm (3% de escorregamento), 380 V RMS linha-linha a 50 Hz, inicialização com fluxos nulos. Modelo αβ `InductionWave.mo`, OpenModelica v1.28.0-dev.beta.1.23+gb8f4677, tolerância 1e-10. FastSim a partir da main `a3f7b8d358472719c0b776668ded3fe5c2724fe4`, entradas avaliadas no início do passo e correntes registradas no final. 6501 instantes por caso.

| Passo FastSim | RMS erro ia / ib / ic (A) | Máximo absoluto ia / ib / ic (A) |
|---|---|---|
| 10 µs | 0,03927 / 0,03520 / 0,02767 | 0,11336 / 0,10873 / 0,07409 |
| 5 µs | 0,01963 / 0,01760 / 0,01384 | 0,05668 / 0,05438 / 0,03704 |

Não há chaves ou bordas PWM nesse circuito; a opção de eventos não é exercitada neste ensaio. Para reproduzir, executar `node scripts/validation/fastsim-induction/waveform.mjs 10 > fast10.csv` e repetir com `5 > fast5.csv`. No OpenModelica executar `loadFile("scripts/validation/fastsim-induction/InductionWave.mo"); simulate(IM, stopTime=0.065, numberOfIntervals=6500, tolerance=1e-10, outputFormat="csv");`. Comparar as colunas ia, ib e ic nos tempos comuns; valores em t=0 são zero. Não se trata de validação do diagrama completo nem de um limite de aceitação estabelecido previamente.

## Inversor PWM: resolução de eventos e limite do replay

Experimento separado usando o exemplo FOC com inversor a 10 kHz, partida 0–65 ms e início da rampa de velocidade em 50 ms. FastSim com `physicalCoupling=predictive`, `switchingEvents=true`, `autoEventQuant=false`, `eventQuant=1/256`: 7800 eventos registrados em cada execução. O passo elétrico foi 2 µs ou 0,5 µs; a grade mecânica ficou em 10 µs e a térmica em 1 ms. Tensões Vab e Vbc salvas a cada passo foram fornecidas ao modelo independente `scripts/validation/fastsim-omc/Replay.mo`; DASSL, tolerância 1e-9, passo máximo igual à metade do passo de gravação e resultados comparados em instantes coincidentes. Com eventos desligados o FastSim informou 0 eventos.

| Passo | Eventos | RMS erro ia / ib / ic (A) | Máximo erro ia / ib / ic (A) |
|---|---|---|---|
| 2 µs | Ligados | 0,79280 / 0,38502 / 0,48592 | 1,56163 / 0,78841 / 1,27044 |
| 0,5 µs | Ligados | 0,56807 / 0,28567 / 0,29005 | 0,98684 / 0,49342 / 0,49342 |
| 2 µs | Desligados | 0,00852 / 0,00457 / 0,00536 | 0,03243 / 0,03258 / 0,03124 |

O replay interpola linearmente as tensões registradas na grade de saída. Com eventos internos ligados, as bordas reais podem cair entre registros e patamares curtos podem não ser capturados. Assim, o OpenModelica pode receber uma tensão diferente da usada internamente pelo FastSim. Cada linha usa o replay de sua própria execução, e não um PWM comum; a tabela **não demonstra que habilitar eventos reduz a precisão do FastSim**. As diferenças não estão atribuídas exclusivamente à interpolação. É necessário exportar bordas com os dois lados e fornecer ao OpenModelica a mesma sequência de patamares para uma comparação conclusiva.

Para reproduzir a geração das amostras, executar `node scripts/validation/fastsim-induction/replay-events.mjs /tmp/saida 2 on` (criar antes o diretório), substituindo `on` por `off` ou o passo por `0.5`. O CSV contém tempo, tensões, correntes, torque e velocidade; a saída JSON informa as estatísticas de eventos. Para o replay, gerar um CSV com as três primeiras colunas e executar o modelo `Replay.mo` conforme `scripts/validation/fastsim-omc/README.md`, ajustando o tempo final e o número de intervalos à grade. Não se impôs limite de aceitação antes do ensaio.

## Comparação pelo motor completo: acoplamento explícito e preditivo

Na mesma máquina isolada e referência OpenModelica acima (3% de escorregamento, 0–65 ms), repetimos pelo `simulate` do FastSim, com `physicalCoupling=explicit` e `predictive`. A fonte trifásica nativa do motor completo é avaliada no ponto médio do passo, ao contrário do ensaio anterior com chamada direta ao stepper, em que a tensão foi avaliada no início. Portanto, **não se pode atribuir a diferença entre as duas tabelas apenas ao tipo de acoplamento**.

Para manter velocidade exatamente imposta, o script compila o modelo da máquina e substitui a rede mecânica do plano compilado por uma fonte ideal de velocidade de 152,367243699 rad/s; é uma adaptação do ensaio, não uma configuração de modelo disponível na interface. Mede a corrente por amperímetros, incluindo as pequenas correntes pelas resistências paralelas internas dos indutores (1 MΩ). O ponto t=0 já registra corrente instantânea de fuga, enquanto a referência ideal começa em zero. Não há chaves ou eventos neste circuito.

| Acoplamento | Passo | Erro RMS ia / ib / ic (A) | Erro máximo ia / ib / ic (A) |
|---|---:|---|---|
| Explícito | 10 µs | 0,00007352 / 0,00006228 / 0,00006960 | 0,00031027 / 0,00015513 / 0,00015869 |
| Preditivo | 10 µs | 0,00007353 / 0,00006230 / 0,00006961 | 0,00031027 / 0,00015513 / 0,00015870 |
| Explícito | 5 µs | 0,00007245 / 0,00006039 / 0,00006885 | 0,00031027 / 0,00015513 / 0,00015721 |
| Preditivo | 5 µs | 0,00007245 / 0,00006039 / 0,00006886 | 0,00031027 / 0,00015513 / 0,00015721 |

6501 instantes comuns, sem ajuste de fase. A diferença RMS direta entre explícito e preditivo a 10 µs foi 1,78e-8 / 1,75e-8 / 1,80e-8 A. Não se identificou vantagem mensurável do preditivo neste caso de velocidade imposta; a resistência de fuga e o instante inicial são diferenças do modelo que limitam a interpretação. Para avaliar o acoplamento eletromecânico, é preciso um ensaio com velocidade variável e parâmetros equivalentes nas duas ferramentas.

Reprodução, a partir da raiz: `node scripts/validation/fastsim-induction/predictive-engine.mjs 10 predictive > pred10.csv`; repetir com `10 explicit`, `5 predictive` e `5 explicit`. A saída padrão é CSV; diagnóstico e velocidade final são escritos em stderr. A referência é o mesmo `InductionWave.mo` e a mesma grade de 10 µs; selecionar tempos coincidentes. Não foram fixados critérios de aceite previamente.

## Métodos de integrador de sinais e tempos

As opções globais `simulation.integration` controlam blocos integradores de **sinais**, não selecionam o solucionador da rede elétrica da máquina. A rede física neste ensaio usa discretização ZOH por topologia; o acoplamento físico pode ser explícito ou preditivo. Foram medidos dois exemplos de sinais contra modelos OpenModelica independentes (`Signal.mo`, `Decay.mo`), 1 s, dt=100 µs, 10001 pontos comuns, OpenModelica v1.28.0-dev.beta.1.23, tolerância 1e-10, Node 24.24.0, Linux. Medianas de 11 chamadas `simulate` após 3 aquecimentos, plano já compilado, incluindo gravação dos resultados, sem serialização CSV nem inicialização Node. Máquina compartilhada: tempos são indicativos e não estabelecem desempenho relativo geral.

### Entrada senoidal externa

Integrador com x(0)=0 e dx/dt=cos(2π50t). Erros em unidade de x, comparados nos mesmos instantes, sem ajuste de fase.

| Opção | Erro RMS | Erro máximo | Mediana (ms) |
|---|---:|---:|---:|
| Tustin | 1,86e-7 | 2,94e-7 | 0,86 |
| Euler | 6,12e-5 | 1,00e-4 | 0,84 |
| Tustin preditivo | 9,26e-7 | 1,34e-6 | 0,85 |
| Heun | 6,12e-5 | 1,00e-4 | 2,17 |
| RK4 | 6,12e-5 | 1,00e-4 | 3,63 |
| Rosenbrock | 6,12e-5 | 1,00e-4 | 5,84 |

Neste modelo a fonte é externa ao laço de estágios e não é reavaliada nos instantes intermediários: a entrada fica constante durante o passo. Assim Heun, RK4 e Rosenbrock coincidem com Euler neste caso; não inferir a ordem do método em outras condições. A diferença é um comportamento específico a investigar, não uma conclusão geral de que os métodos sejam equivalentes.

### Sistema realimentado

Integrador com x(0)=1 e dx/dt=−100x. A malha é reavaliada durante os estágios. Tustin selecionado no laço é convertido pelo compilador em Tustin preditivo, com aviso; por isso as duas linhas têm saída igual.

| Opção | Erro RMS | Erro máximo | Mediana (ms) |
|---|---:|---:|---:|
| Tustin → preditivo | 2,54e-6 | 4,98e-5 | 0,82 |
| Euler | 2,51e-4 | 1,85e-3 | 0,72 |
| Tustin preditivo | 2,54e-6 | 4,98e-5 | 0,73 |
| Heun | 8,40e-7 | 6,18e-6 | 2,11 |
| RK4 | 1,10e-10 | 9,12e-10 | 3,14 |
| Rosenbrock | 6,66e-6 | 4,90e-5 | 6,06 |

O tempo de simulação reportado pelo OpenModelica para estes casos foi aproximadamente 13 ms cada, mas envolve runtime, solver adaptativo e gravação CSV; não é diretamente comparável à medição da função `simulate` do FastSim. Não se incluem compilação do modelo, inicialização do processo, geração de código ou análise de erro na medição do FastSim. Nenhum limite foi definido previamente, e esse experimento não demonstra desempenho em sistemas grandes ou rígidos.

Para reproduzir: `mkdir -p /tmp/eevl-methods`; `node scripts/validation/fastsim-induction/method-sine.mjs /tmp/eevl-methods` e `node scripts/validation/fastsim-induction/method-decay.mjs /tmp/eevl-methods`. Cada comando imprime medianas e grava CSV por opção. No OpenModelica, carregar respectivamente `Signal.mo` e `Decay.mo` e simular 1 s com `numberOfIntervals=10000, tolerance=1e-10, outputFormat="csv"`; comparar a coluna x em tempos comuns.

### Tempo do modelo da máquina isolada

Com o plano mecânico adaptado para velocidade imposta descrito acima e a mesma política de medição (três aquecimentos e mediana de 11 chamadas), para 65 ms simulados:

| Acoplamento | dt 10 µs | dt 5 µs |
|---|---:|---:|
| Explícito | 3,88 ms | 7,69 ms |
| Preditivo | 4,91 ms | 9,85 ms |

Os tempos incluem gravação e omitem criação do plano e exportação CSV. São específicos desta máquina e ambiente; a referência OpenModelica para 65 ms reportou cerca de 20 ms de simulação com solver adaptativo e escrita CSV, medição não diretamente comparável. O script `predictive-engine.mjs` repete o aquecimento e imprime tempos para cada configuração.

## Comparação com saída e precisão equivalentes — 16/12/2026

Modelo escalar realimentado dx/dt = −100x, x(0)=1, 1 s de simulação; solução analítica x=exp(−100t). FastSim RK4 com dt=100 µs e OpenModelica DASSL adaptativo, tolerância 1e−9. Ambos exportam CSV com as mesmas duas colunas e 10001 instantes de 0 a 1 s; a diferença máxima dos tempos foi 1,12e−16 s. Nas saídas medidas, erros máximos contra a solução analítica: FastSim 3,09e−11; OpenModelica 4,21e−9. Ambos atingem erro máximo menor que 1e−8 neste exemplo, mas não produzem exatamente o mesmo erro nem usam o mesmo passo interno.

Medição em Linux, Node 24.24.0 e OpenModelica v1.28.0-dev.beta.1.23, GCC. Mediana de 11 execuções em processos novos após três execuções de aquecimento do sistema. O tempo externo inclui criação do processo, inicialização, simulação, exportação CSV e término. Modelo OpenModelica compilado antes das execuções (tempo externo observado de compilação: 414 ms). O FastSim monta o plano em cada novo processo; a medição interna começa depois da carga dos módulos.

| Medida | FastSim RK4 | OpenModelica DASSL |
|---|---:|---:|
| Processo completo com CSV | 92,56 ms | 9,64 ms |
| Preparação interna do plano / inicialização do runtime | 3,59 ms | 0,07 ms pré-inicialização + 0,10 ms inicialização |
| Chamada de simulação / total reportado pelo runtime | 13,54 ms | 6,81 ms |
| Formatação e escrita CSV FastSim | 3,35 ms | incluída no total do runtime |
| Erro máximo | 3,09e−11 | 4,21e−9 |

As linhas internas não são subdivisões equivalentes nem devem ser somadas entre softwares. O tempo da chamada `simulate` inclui a montagem dos vetores de saída em memória e reflete execução fria do Node; medições anteriores na mesma instância com várias chamadas tiveram JIT aquecido e não representam processo novo. O OpenModelica registra um tempo de solver excluindo callbacks e operações de saída, que não corresponde à chamada `simulate` inteira do FastSim. Compilação inicial e inicialização são relevantes de forma diferente se o modelo é executado uma vez ou repetidamente. Este é um exemplo escalar pequeno, em ambiente compartilhado; não extrapolar a inversores, máquinas ou navegadores.

Para reproduzir com `omc`, GCC, G++, Make, Node e Python no PATH: `python3 scripts/validation/fastsim-induction/fair-benchmark.py`. O programa compila OpenModelica uma vez, executa ambos em 14 processos cada, descarta os três primeiros, verifica a grade, calcula erros contra a solução analítica e imprime as medianas; arquivos ficam em um diretório temporário. Os parâmetros são fixados antes da medição; não há teste automático de limite de precisão.

## Comparação com FastSim aquecido — 16/12/2026

Mesmo problema escalar dx/dt=−100x, x(0)=1, 1 s e 10001 pontos uniformes de saída gravados em CSV, com mesma grade e colunas. FastSim RK4 dt=100 µs; OpenModelica DASSL adaptativo com tolerância 1e−11. Erros máximos contra exp(−100t): 3,09e−11 e 1,05e−10, respectivamente. Ambos ficaram abaixo de 1e−9, mas os erros não são iguais; não houve critério de aceite pré-registrado.

Para cada plataforma, 20 execuções de aquecimento e 41 medições; medianas em ambiente compartilhado, Node 24.24.0 e OpenModelica v1.28.0-dev.beta.1.23. As duas geram o CSV e não incluem compilação no número principal:

| Tempo | FastSim | OpenModelica |
|---|---:|---:|
| Simular e exportar CSV | 5,48 ms | 7,09 ms |
| Chamada de simulação FastSim, com resultado em memória | 3,32 ms | não há medida diretamente equivalente |
| Formatar e escrever CSV FastSim | 1,85 ms | incluído no total acima |
| Processo OpenModelica completo com CSV | — | 9,91 ms |

Os totais principais ainda **não são perfeitamente equivalentes**: o FastSim repete a simulação e exportação dentro de um processo Node persistente, com JIT aquecido e plano já compilado; o tempo OpenModelica de 7,09 ms é o total interno informado pelo runtime de um executável pré-compilado, mas cada repetição inicia um novo processo e reinicializa o modelo. A medição de 9,91 ms inclui ainda o lançamento e término desse processo. O binário e os caches do sistema estavam aquecidos; isso não torna o runtime OpenModelica persistente. Os temporizadores internos detalhados não separam completamente solução, geração e escrita do arquivo de maneiras equivalentes. Preparar o plano FastSim levou 3,78 ms uma vez; compilar o binário Modelica levou 399 ms uma vez, ambas medidas sem repetição. As medianas das parcelas não precisam somar à mediana total.

Esses resultados substituem o uso da comparação anterior entre processos novos como referência para uso contínuo. Não é benchmark do motor de indução ou de sistemas chaveados e não estabelece desempenho geral. Para uma comparação mais controlada é necessário executar a simulação Modelica repetidamente em um runtime persistente e usar o mesmo mecanismo de coleta em memória, além de casos representativos.

Para reproduzir, disponibilizar `omc`, GCC, G++, Make, Node e Python no PATH e executar `python3 scripts/validation/fastsim-induction/warm-benchmark.py`. O script compila o modelo uma vez; roda o FastSim em processo único e o executável OpenModelica em processos separados, confirma a grade e calcula erro contra a solução analítica.

## Comparação em memória com ambos os runtimes persistentes

Mesmo ensaio dx/dt = −100x, x(0)=1, de 0 a 1 s, 10001 pontos em memória, sem CSV dentro do intervalo cronometrado. FastSim usa RK4 com dt=100 µs, plano pré-compilado e processo Node persistente; o modelo OpenModelica foi compilado como FMU 2.0 de co-simulação usando CVODE, tolerância 1e−11, e mantido carregado em processo C persistente. Em cada execução, o host reinicializa a FMU e solicita 10000 passos de comunicação de 100 µs, lendo x em cada ponto; contabiliza 10000 chamadas FMI de avanço e leitura. O FastSim executa seu próprio laço de integração e grava vetores de tempo e dados. Portanto, os caminhos de execução e a interface de coleta não são idênticos: FMI implica chamadas explícitas por ponto e CVODE pode fazer subpassos, enquanto FastSim usa seu laço interno JS. Não se trata do DASSL executável anteriormente medido.

Cada uma das três rodadas alternadas inicia um processo persistente por plataforma; em cada processo há 20 execuções de aquecimento e 41 medidas, e a tabela mostra as respectivas medianas. Setup único do plano/FMU/compilador fica fora do tempo; no OpenModelica o tempo inclui reset e inicialização da FMU (~0,03 ms). Dados coletados apenas em memória. Linux, Node 24.24.0, OpenModelica v1.28.0-dev.beta.1.23+gb8f4677, GCC e ambiente compartilhado.

| Rodada | FastSim RK4 | OpenModelica FMU/CVODE |
|---|---:|---:|
| 1 | 3,52 ms | 3,60 ms |
| 2 | 3,24 ms | 3,64 ms |
| 3 | 3,07 ms | 3,63 ms |

Erros contra x=exp(−100t) nos 10001 pontos: máximo 3,09e−11 e RMS 4,20e−12 no FastSim; máximo 1,46e−10 e RMS 1,02e−11 na FMU. Ambos ficam abaixo de 1e−9 neste caso; os erros não são iguais. Não foi estabelecido limite de aceitação previamente. A diferença entre medianas é pequena e sujeita à variação do ambiente. Não extrapolar esses valores para circuitos, eventos, motores, navegador, número de variáveis ou outros solvers. O tempo de exportação CSV é excluído para ambas as plataformas; as condições de aquecimento são equivalentes em persistência, com hosts e interfaces diferentes.

Reprodução: disponibilizar `omc`, CMake, GCC/G++, Make, zip, Node e Python, e definir `OPENMODELICAHOME` e biblioteca compartilhada conforme a instalação. Rodar `python3 scripts/validation/fastsim-induction/persistent-benchmark.py`. O programa constrói a FMU com `--fmiFlags=s:cvode`, verifica referência FMI da variável x e a configuração do solver, compila o host C, intercala três rodadas, verifica erro analítico e imprime as medianas. As entradas e saídas da FMU são obtidas pela interface FMI; não exige biblioteca Python de terceiros. FMI/CVODE e o executável DASSL do experimento anterior são caminhos distintos e não devem ser confundidos.
