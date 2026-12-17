# FastSim · Validação por etapas do acionamento de indução

O objetivo é comparar o [acionamento completo](../../experiments/fast-sim/examples/inverter-motor.json) com referências independentes. O piloto original compara a máquina isolada com OpenModelica e executa o acionamento completo no FastSim. A PR #319 acrescentou comparação externa da malha fechada com Scilab; veja o acompanhamento abaixo e seus limites.

Base `179607203e0e293e64542c1397fc8a5ac8b10097`, Linux x86-64, Node 24.24.0, OpenModelica v1.28.0-dev.beta.1.19+ge970447.cmake. Executar os blocos Bash na raiz do repositório, com Node, GCC, Make e `omc` no PATH conforme o caso. Para instalação local do OpenModelica, configurar OPENMODELICAHOME se necessário. Os arquivos gerados pelo OMC ficam em diretório temporário. O teste de disponibilidade do Scilab 2027.0.0 executou o exemplo batch_simulation.zcos com `scilab -nw`. A comparação com Xcos ainda exige um modelo próprio.

## Complemento de 17/12/2026 — localização após a PR #426

O [estudo reproduzível com o motor integrado](../../scripts/validation/fastsim-diode-merged/README.md) compara as extinções de Q1 e Q2 com reinícios locais do OpenModelica. A 1 µs, com PWM em dt/256 e 1 GΩ por chave, o modo `precise` reduziu a diferença absoluta de instante para cerca de 3,1 ps e 10,9 ps, respectivamente. As diferenças de tensão imediatamente depois ficaram próximas de 3 mV.

**A validação continua aberta.** Em 45 simulações de 1 s, `off` e `fast` completaram 15/15 cada e `precise` completou 8/15. O estudo preserva as sete falhas, investiga as sete com instrumentação e inclui um balanço elétrico e medições de desempenho. A base executada foi `00600d1c` da main. Os resultados anteriores permanecem abaixo com suas próprias bases e condições.

## Estado da cobertura — 17/12/2026

A tabela distingue evidência existente de conclusão integral. As PRs citadas foram integradas; o acompanhamento de 15/12 e os resultados originais mais abaixo ficam preservados como histórico.

| Etapa | Evidência posterior e limite |
|---|---|
| F0 · exemplo completo | Simulações de 1 s e comparação externa em [#319](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/319) e [#413](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/413). A referência Scilab quantiza PWM e difere nos modelos; os pontos de controle não mostram toda a ondulação. |
| F1 · máquina | [#404](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/404): corrente RMS e torque médio a 1%, 3% e 5% com fasores e OpenModelica; comparação temporal em uma condição. Os limites de aceite não foram definidos antes do ensaio. |
| F2 · transformações | [#413](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/413): projeções analíticas Clarke/Park e reconstrução. A cobertura é dos casos registrados, não de todos os modelos. |
| F3 · controle | [#413](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/413): comparação das mesmas equações em 4.000 amostras sintéticas, incluindo saturação. Falta o controlador independente previsto e ampliar a recuperação do anti-windup. |
| F4 · portas e tempo morto | [#405](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/405) e [#413](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/413): ensaios de portas, diodos e pontos próximos das bordas. A quantização pode reduzir o tempo morto efetivo; as condições testadas não esgotam eventos simultâneos. |
| F5 · planta com portas comuns | [#405](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/405), [#413](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/413) e [#424](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/424) incluem comparações OpenModelica com portas e hipóteses alinhadas. São janelas curtas; em #424 a tensão perto da extinção do diodo não melhora em todas as métricas. |
| F6 · malha fechada | [#413](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/413) refinou a referência de 1 s até 0,125 µs e avaliou amostras entre ciclos em janela separada. A sensibilidade remanescente da referência é comparável às diferenças entre simuladores; ampliar partida, carga, saturação e recuperação na implementação atual. |
| F7 · energia e térmica | [#413](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/413) verificou uma rede térmica linear contra solução analítica; [#424](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/424), um MOSFET contra passo térmico menor no próprio FastSim. Falta balanço energético completo e referência externa para perdas e térmica acoplada. |
| F8 · consolidação | Preservar as diferenças, definir limites antes de ensaios futuros e consolidar cobertura e revisões; testes exploratórios sem limite prévio não são aprovação formal. Ainda faltam validação física e cobertura de outras condições. |

A previsão causal entre atualizações físicas foi integrada em [#423](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/423); a [#424](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/424) verificou quatro janelas alinhadas do motor e a resposta térmica, mas não uma nova referência externa independente de toda a malha fechada. O teste de 1 s foi repetido após essa integração, conforme a seção seguinte.

## Formas de onda entre amostras após a predição — 17/12/2026

Foram comparadas janelas de 2 ms na aceleração (0,1 s), após o degrau de carga (0,6 s) e em regime carregado (0,9 s), na revisão `3ad336c7a9e02a8b7b13686554cd45255a535bd3`. A comparação de 1 µs amostra 2.000 pontos por janela. No OpenModelica, cada janela começa do estado capturado no próprio FastSim e reproduz as mesmas portas; isso isola a planta no intervalo, mas não valida a malha fechada independente. No Scilab, controlador, portas e planta são calculados independentemente, com subpasso RK4 de 0,25 µs e modelos idealizados. A instrumentação reproduziu as 9.021 amostras comuns do controle Scilab e as 20 amostras do controle FastSim em cada janela.

| Início | OpenModelica: maior diferença de corrente, passo 1 / 0,5 µs | OpenModelica: maior diferença de tensão, passo 1 / 0,5 µs | Scilab: diferença RMS das 3 correntes, passo 1 µs | Scilab: pontos de tensão com diferença >100 V |
|---:|---:|---:|---:|---:|
| 0,1 s | 0,475 / 0,476 µA | 0,000120 / 0,000120 mV | 7,254 mA | 0 / 2.000 |
| 0,6 s | 8,314 / 8,309 µA | 9,811 / 5,079 mV | 6,544 mA | 7 / 2.000 |
| 0,9 s | 0,436 / 0,253 µA | 0,000120 / 0,000120 mV | 5,849 mA | 9 / 2.000 |

Os máximos do OpenModelica excluem amostras a menos de 0,1 ns das bordas comandadas. Na carga, entre os pontos da grade imediatamente anteriores e posteriores às 240 transições de porta, a maior diferença amostrada de tensão ocorre em 0,601642 s, próxima de corrente zero. Ao mudar a tolerância do OpenModelica de 1e-10 para 1e-11, os máximos de tensão passaram de 9,811 para 9,813 mV (passo FastSim 1 µs) e de 5,079 para 4,908 mV (0,5 µs). São pontos próximos na grade, não os limites laterais exatos; eventos internos de diodo também não são cobertos por essa seleção.

As diferenças acima de 100 V no Scilab são contagens exploratórias de amostras, não reprovações: os comandos são independentes, as chaves e diodos diferem e as tensões registradas seguem convenções temporais distintas. Este ensaio não isolou a causa de cada ponto. A tensão do gráfico foi subamostrada a 5 µs para facilitar a leitura; as métricas usam todos os pontos de 1 µs e diferenças breves podem não aparecer na figura. São mostradas as correntes da fase a; as métricas abrangem as três fases.

![Comparação de corrente e tensão em três janelas do acionamento](fastsim-foc-predictive-waveforms.svg)

Os [scripts, dados e reprodução](../../scripts/validation/fastsim-foc-precision/README.md) registram hipóteses, tolerâncias e contagens. Não foi definido previamente um limite de aceitação de engenharia; os resultados são exploratórios e não substituem validação física. A continuação abaixo amplia a observação dos limites laterais e dos diodos; permanecem a referência independente para eventos internos e a convergência do Scilab com subpassos menores nessas janelas.

### Continuação: limites laterais e eventos internos de diodo

No mesmo caso de 600 V, o observador dos trechos aceitos permitiu comparar os valores antes e depois de **240 fronteiras de porta** na janela 0,600–0,602 s. A referência OpenModelica parte do estado e das portas capturados do respectivo FastSim; as suas linhas de evento são selecionadas pelos seis estados de porta antes e depois. Os tempos foram agrupados com resolução de 1 ps. A instrumentação preservou byte a byte as formas de onda gravadas e os comandos.

| Passo FastSim | Maior diferença de tensão antes / depois | Maior diferença de corrente antes / depois |
|---:|---:|---:|
| 1 µs | 4,900 mV / 0,120 µV | 8,064 / 8,064 µA |
| 0,5 µs | 0,938 mV / 0,120 µV | 8,212 / 8,212 µA |

Em 120 das 240 fronteiras de porta também houve mudança no estado de um diodo; a observação não identifica a ordem interna de eventos simultâneos. Além delas, foram observadas duas fronteiras com mudança de diodo e portas constantes, próximas de 0,60164169 s e 0,60175937 s. A tensão imediatamente após a primeira foi −74,073, −201,005 e −42,932 V com passos elétricos de 1, 0,5 e 0,25 µs, respectivamente, usando localização dt/256. Essas são trajetórias e instantes próprios de cada resolução, e os valores pontuais não mostram convergência.

Com passo de 1 µs, refinar a resolução de eventos de dt/256 para dt/1024 e dt/4096 produziu −74,073, −148,992 e −261,700 V após a primeira transição; os instantes calculados ficaram em uma faixa menor que 1 ns. A quantização também altera eventos anteriores, portanto esse ensaio não atribui toda a variação à localização de uma única fronteira.

Uma análise do braço aberto mostra por que a tensão é sensível: com os diodos bloqueados e condutância de fuga `Goff=1e-7 S` por chave, `ia=Goff·(600−2·va)`; assim, 1 µA corresponde a 5 V em `va`. Nos três refinamentos, `vab + ia/(2·Goff)` foi aproximadamente −299,99482 V. A relação explica a amplificação da corrente residual, mas não prova a origem de toda a diferença de corrente nem de todo o salto. Falta uma referência que localize independentemente os eventos internos com condições iniciais controladas, além de avaliar convergência dos valores laterais de diodo.

Como ensaio complementar em outro circuito de 100 V, as amostras 25 ns antes e depois das 600 portas comuns tiveram diferenças máximas de 0,465 mV / 3,00 nV em tensão e 0,200 µA em corrente. Trata-se de amostras próximas, não limites exatos, e não se deve transferir esses resultados ao acionamento de 600 V.

Os detalhes, comandos, resultados por evento e limitações estão no [ensaio reproduzível](../../scripts/validation/fastsim-foc-precision/README.md). As comparações são exploratórias e não constituem validação experimental.

### Investigação independente da extinção e fuga de 1 GΩ

O caso da primeira extinção foi repetido com fugas iguais de **1 GΩ** no FastSim e no OpenModelica. O FastSim executou com números finitos e sem falha de convergência nos passos de 1 e 0,5 µs testados. A referência passou a localizar as condições de condução dos diodos como eventos, em vez de usar `noEvent`, com portas e estado inicial do respectivo FastSim.

No caso de passo 1 µs e resolução de eventos dt/256, reiniciou-se a referência a partir do estado FastSim na grade de 0,601641 s, menos de 1 µs antes da extinção. O OpenModelica localizou o evento em **0,601641690339 s**; o FastSim, em **0,601641703125 s**, diferença de 12,786 ns. A referência mantém `vab ≈ 1,005 V` nos dois lados do seu evento; o FastSim observou 1,005 V antes e −539,796 V depois do seu. A referência utiliza os mesmos estados elétricos, fluxo, velocidade mecânica retida e portas a partir do snapshot; sua integração mecânica contínua e o acoplamento preditivo do FastSim não são idênticos.

O trecho FastSim em condução imediatamente anterior foi de 0,601641687500 a 0,601641703125 s, com 15,625 ns = dt/64. A corrente terminal foi de −40,810 µA a +180,746 µA; o limiar do modelo de referência é −0,602 µA. Uma interpolação linear **retrospectiva** desses extremos dá 0,601641690336 s, cerca de 3 ps antes do evento da referência local. Essa interpolação usa a corrente terminal e o limiar analítico, não reproduz necessariamente a função interna do FastSim.

A inspeção do localizador mostrou um mínimo de dt/64 no caminho usado por esse caso sem amostrador especial de fonte, mesmo com configurações dt/256 ou dt/4096, e uma estimativa linear sem nova busca do cruzamento após encurtar o trecho. Isso fornece uma causa numérica específica para o atraso observado, sem provar que explique todos os eventos ou diferenças entre modelos.

Uma variante **apenas de diagnóstico** que remove o mínimo de dt/64 foi comparada com sua própria referência local, com dt/4096: a diferença no instante caiu para 4,223 ns, mas a tensão imediatamente posterior ainda foi −177,715 V no FastSim versus aproximadamente 1,005 V na referência. Como a variante também altera a trajetória anterior, isso não é uma comparação com condições globais idênticas nem prova isolada sobre a interpolação. Remover o mínimo sozinho não constitui correção validada.

Double representa 1 GΩ, e essas execuções não falharam por convergência. Entretanto, com duas fugas de 1 GΩ, 1 µA de corrente residual corresponde a 500 V na relação do braço aberto; isso torna os valores laterais sensíveis. O ensaio não justifica adotar ou rejeitar 1 GΩ como padrão para todos os circuitos. Um próximo trabalho é avaliar uma busca delimitada com reavaliação do cruzamento e regressões para diodos, comutações simultâneas e desempenho. Os [dados e scripts](../../scripts/validation/fastsim-foc-precision/README.md) registram os limites e a reprodução.

## Malha fechada após a integração da predição — 17/12/2026

O exemplo completo foi repetido com o código de simulação da main `3ad336c7a9e02a8b7b13686554cd45255a535bd3`, incluindo a #423. O motor elétrico corresponde ao blob `bca3bc435133e3fe51aa95782337bdb50bbd9330`; os demais arquivos funcionais são os da revisão base `1480bad15d4ceb715962ea3866117f73543d4689`, conforme comparação das revisões. O modelo, o script FastSim, o comparador e a referência Scilab são os existentes em `scripts/validation/fastsim-foc`. Node 24.24.0 e Scilab CLI 2024.1.0.988271013 em Linux x86-64.

A duração é 1 s; controle e gravação a cada 100 µs; passo mecânico 10 µs, térmico 1 ms e eventos elétricos dt/256. Inclui partida, rampa de velocidade e degrau de carga de 15 N·m em 0,6 s. Os quatro casos FastSim tiveram 10.001 amostras finitas, 10.001 chamadas de controle e 120.000 eventos. A referência independente usa controlador, inversor e máquina próprios, porém modelos de chaves, diodos e quantização de PWM diferem. As grandezas de cada linha foram comparadas em 10.001 instantes de controle com Scilab RK4 de 0,125 µs:

| Passo elétrico FastSim | Corrente trifásica RMS | Corrente máxima | Velocidade RMS | Velocidade máxima |
|---:|---:|---:|---:|---:|
| 10 µs | 0,00502 A | 0,02714 A | 0,00089 rad/s | 0,00392 rad/s |
| 5 µs | 0,00487 A | 0,02792 A | 0,00086 rad/s | 0,00398 rad/s |
| 2 µs | 0,00485 A | 0,02808 A | 0,00086 rad/s | 0,00386 rad/s |
| 1 µs | 0,00485 A | 0,02779 A | 0,00086 rad/s | 0,00388 rad/s |

A diferença RMS entre as próprias referências Scilab de 0,5 e 0,25 µs foi 0,02183 A nas correntes e 0,00426 rad/s na velocidade; entre 0,25 e 0,125 µs foi 0,01042 A e 0,00184 rad/s. A sensibilidade diminui, mas ainda supera as diferenças RMS FastSim–Scilab da tabela. Esses valores não são um limite rigoroso do erro do FastSim nem validam a ondulação entre as amostras, energia, perdas ou parâmetros físicos. Não foram fixados limites de aceite antes desta repetição; os resultados são exploratórios. Saturação e recuperação ainda exigem casos próprios.

A referência usada tem SHA-256 `19871c467bea0da989c71a2efcdd613a165baea3e96cb013f4bea5a1d990b225`. O hash `8cbf83ee75866bc3c8984429c31de3361a7ca9f2212b48339200f48da87fe5a1` citado no reensaio histórico corresponde ao mesmo conteúdo acrescido de uma quebra de linha final; o blob Git da referência é idêntico. Os resultados CSV da referência 0,125 µs e dos FastSim 10/5/2/1 µs tiveram, respectivamente, SHA-256 `f2d33166cd2e06c4887d9a4800b664bf2e643c4e4357069f6d2c59890c2fa0e2`, `f0edcb8af875464cf340d891015ef9600298a571a9055382f5ff3cd88b0b94b7`, `0f838abb8c667b554404a48dd37a90e8bde1bff1d443bfb9fa0ac23d0dd70fcc`, `c40287957ef7d4a9dd9a6132f3e15c2e4c6a7f0164dac88f63b3a17d426fbb02` e `0382e62b9bda6044927aba56c1ba1db47a3178a8a38c4dae812ee78a43a47b02`. Hashes se referem aos arquivos gerados neste ambiente e não garantem identidade entre plataformas.

Reprodução a partir da raiz da revisão indicada, com Scilab CLI e Node instalados:

```sh
for us in 10 5 2 1; do
  node scripts/validation/fastsim-foc/fastsim.mjs "/tmp/fast-$us.csv" "$us"
done
FOC_STEP=0.0000005 FOC_OUTPUT=/tmp/ref05.csv scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
FOC_STEP=0.00000025 FOC_OUTPUT=/tmp/ref025.csv scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
FOC_STEP=0.000000125 FOC_OUTPUT=/tmp/ref0125.csv scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
for us in 10 5 2 1; do
  node scripts/validation/fastsim-foc/compare.mjs "/tmp/fast-$us.csv" /tmp/ref0125.csv
done
node scripts/validation/fastsim-foc/compare.mjs /tmp/ref05.csv /tmp/ref025.csv
node scripts/validation/fastsim-foc/compare.mjs /tmp/ref025.csv /tmp/ref0125.csv
```

## Acompanhamento posterior — 15/12/2026

As tarefas e resultados abaixo preservam o plano e a revisão originais. As PRs posteriores trazem evidências adicionais, mas não demonstram automaticamente o cumprimento integral de cada critério F0–F8.

- [PR #319](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/319): comparação de 1 s em malha fechada com controlador e inversor próprios em Scilab, incluindo partida e degrau de carga. Em 10001 instantes de controle, para passo FastSim de 10 µs, as diferenças RMS foram 0,02269 A nas três correntes e 0,00452 rad/s na velocidade. A referência Scilab usou RK4 de 0,5 µs. Há diferenças nos modelos de chave e quantização do PWM; a comparação não isola o erro do FastSim nem avalia a ondulação entre amostras. A mesma PR registra replay da planta no OpenModelica com tensões interpoladas, que não é a mesma coisa que aplicar portas comuns.
- [PR #317](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/317) e [PR #321](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/321): melhorias no acoplamento e nos eventos, com comparações e regressões internas do FOC. Essas comparações não substituem referência externa.
- [PR #404](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/404) (posteriormente integrada): ensaio exploratório da máquina isolada a 1%, 3% e 5% de escorregamento, comparando corrente RMS e torque médio com circuito equivalente fasorial. O erro de torque diminuiu aproximadamente pela metade ao reduzir o passo de 10 para 5 µs. A PR também inclui comparação com OpenModelica para os três escorregamentos; não foram definidos limites prévios de aceite.
- [PR #353](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/353): validação separada de Buck com PI em transição CCM–DCM contra OpenModelica; não é validação do acionamento de indução.

**Próximas verificações:** ampliar torque e corrente da máquina em diferentes escorregamentos; verificar separadamente controle, portas e tempo morto; comparar a planta com comandos equivalentes e sinais em ambos os lados das comutações; ampliar partida, degraus e limitações em malha fechada; avaliar energia, perdas e térmica. Definir limites por grandeza antes de executar e registrar revisão, hipóteses, eventos e refinamento. O plano F0–F8 permanece como roteiro, e o estado de cada critério precisa ser confirmado com as respectivas evidências.

## Distribuição do trabalho

Uma tarefa por sessão. Luna executa casos delimitados, calcula métricas e identifica o primeiro desvio. Terra constrói referências independentes, confere convenções e integra os casos. Cada modelo recebe o ID, a revisão, as entradas e os critérios antes de começar. A distribuição é sugerida e pode ser invertida para revisão independente.

| ID | Responsável | Trabalho e evidência de conclusão |
|---|---|---|
| F0 | Luna | Rodar os testes do exemplo e o ensaio de 1 s abaixo. Registrar a conectividade, sinais finitos, chamadas do controle e métricas por janela. Repetir após alterações. |
| F1 | Terra | Reproduzir a máquina isolada abaixo. Estender para escorregamentos de 1%, 3% e 5%, comparando torque e corrente RMS com circuito equivalente e OpenModelica. O piloto de 3% cobre apenas o torque. |
| F2 | Luna | Gerar entradas de teste para Clarke/Park, inversa e sequência zero. Usar abc = [1, −0.5, −0.5] e ângulos 0 e π/2. Esperar dq = [1, 0] e [0, −1] na convenção do exemplo. Verificar reconstrução com erro máximo de 1e−10 por componente nesse ensaio unitário. |
| F3 | Terra | Implementar o controle indireto no Xcos com as mesmas entradas gravadas, sem copiar o bloco do FastSim. Conferir F2, estimativa de fluxo, escorregamento, avanço angular, PIs, desacoplamento, saturação e recuperação. Entregar a primeira amostra divergente e as saídas dq, referências e modulantes. |
| F4 | Luna | Isolar um braço com comandos conhecidos e depois os três braços. Capturar bordas de porta sem decimação, verificar ausência de condução comandada simultânea e medir o tempo morto de 1 µs. Separar comando de porta e condução pelos diodos. |
| F5 | Terra | Aplicar as mesmas portas ao inversor, filtro e máquina no OpenModelica. Comparar tensão de linha, corrente, torque e velocidade. Igualar quedas, resistências, convenções de corrente e condições iniciais. Documentar diferenças inevitáveis antes de comparar. |
| F6 | Terra | Após F3 e F5, fechar a malha com controle independente e planta de referência. Comparar partida, aceleração, degrau e recuperação. Repetir refinando dt e tolerâncias. Uma planta excitada por portas gravadas cobre F5, mas ainda não exerce a realimentação. |
| F7 | Luna | Conferir balanço de energia no mesmo intervalo, incluindo energia armazenada, cobre, atrito, filtro e semicondutores. Testar a rede térmica separadamente com potência prescrita e tempo suficiente para sua dinâmica. |
| F8 | Terra | Revisar as diferenças com outra implementação, executar as perturbações e consolidar a cobertura por grandeza. Preservar os casos que falharam para regressão. |

F0, F1, F2 e F4 podem avançar em paralelo. A máquina do teste fasorial existente possui outros parâmetros. Manter os dois casos identificados separadamente.

### Instruções prontas para delegar

**Luna**

> Execute somente o caso indicado em docs/validation/fastsim-foc.md na revisão informada. Confira as entradas e unidades, rode os comandos aplicáveis e registre o número de amostras e o pior erro com instante. Não altere o simulador, o exemplo original ou as tolerâncias. Se faltar uma dependência ou referência, indique exatamente qual. Entregue a ficha de resultado e o comando reproduzível.

**Terra**

> Implemente ou reproduza somente a referência do caso indicado em docs/validation/fastsim-foc.md. Use as equações e parâmetros físicos, sem reutilizar o algoritmo do FastSim na referência. Verifique sinais, unidades, condições iniciais, relógios e eventos. Registre versões, modelo e comando. Localize o primeiro desvio e repita com refinamento. Separe erro numérico de hipótese física diferente. Não altere o motor nem aprove a malha inteira a partir de um subsistema.

**Ficha de resultado**

```text
Caso e revisão do EEVL =
Modelo de referência, versão e hash =
Comando e ambiente =
Entradas, convenções e condições iniciais =
Passos, relógios, janela, eventos e amostras =
Grandeza, unidade, métrica e limite definido antes do ensaio =
Resultado, erro máximo e instante ou janela =
Refinamento e primeira divergência =
Estado e escopo da conclusão =
Arquivos para reprodução =
```

Usar aprovado, reprovado, bloqueado ou exploratório por grandeza. Falta de critério quantitativo implica resultado exploratório. Falta de referência impede aprovação externa. Nunca ajustar uma tolerância para acomodar o erro observado. Para correntes próximas de zero usar erro absoluto ou escala nominal declarada. Conferir os eixos antes de comparar amostras e preservar os dois lados das comutações.

## F0 · Sistema completo no FastSim

A [especificação do exemplo](../FAST-SIM.md) usa barramento de 600 V, inversor de dois níveis, filtro de 1 mH e 10 mΩ por fase, motor de 4 kW, 380 V, 50 Hz e dois pares de polos. A portadora de 10 kHz tem pico em t = 0. O controlador amostra a cada 100 µs. O modelo usa Park invariante em amplitude. A referência sobe até 1000 rpm entre 0.05 e 0.25 s. A carga aumenta para 15 N·m em 0.6 s.

```bash
node --test tests/fastsim-example.test.mjs tests/fastsim-crosscheck.test.mjs tests/fastsim-events.test.mjs
node scripts/bench-fastsim.mjs --tStop 1 --json
```

Os três testes de fastsim-example passaram, inclusive o ensaio curto de 0.15 s. Para observar o degrau, executar o segundo completo. O comando abaixo preserva os parâmetros originais. Cada linha informa início e fim da janela em segundos, contagem, velocidade média e mínima em rpm, torque médio em N·m e máximo de |ia + ib + ic| em A.

```bash
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {runModel} from './assets/js/fastsim/runner.js';
const m=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));
const loader=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const {signals:s,t,times,stats}=await runModel(m,{}, {loader});
const rpm=Array.from(s.SPS1,w=>w*30/Math.PI);
const phase=['AM1','AM2','AM3'].map(n=>s[n]);
const torque=s['M1.Te'];
for(const a of [rpm,torque,...phase,s.Tload]) assert(a.length===t.length && a.every(Number.isFinite));
assert(t.at(-1)>=0.9999 && s.Tload.at(-1)===15);
for(const [start,end] of [[0,0.05],[0.05,0.25],[0.25,0.6],[0.6,0.8],[0.8,1]]){
  const idx=Array.from(t.keys()).filter(k=>t[k]>=start && t[k]<end);
  assert(idx.length);
  const mean=a=>idx.reduce((acc,k)=>acc+a[k],0)/idx.length;
  console.log(start,end,idx.length,mean(rpm),Math.min(...idx.map(k=>rpm[k])),
    mean(torque),Math.max(...idx.map(k=>Math.abs(phase[0][k]+phase[1][k]+phase[2][k]))));
}
console.log('last',t.at(-1),rpm.at(-1),'calls',stats.scriptCalls,'dq',times.dq?.length);
JS
```

| Janela (s) | Evento | Velocidade média (rpm) | Mínima (rpm) | Torque médio (N·m) |
|---|---|---:|---:|---:|
| [0, 0.05) | Magnetização | ≈ 0 | 0 | ≈ 0 |
| [0.05, 0.25) | Aceleração | 498.973 | ≈ 0 | 7.015 |
| [0.25, 0.6) | Antes da carga | 1000.582 | 999.878 | 0.314 |
| [0.6, 0.8) | Degrau e recuperação | 997.776 | 973.236 | 15.313 |
| [0.8, 1) | Regime com carga | 999.996 | 999.772 | 15.313 |

Foram 10001 chamadas do controle e 10001 amostras dq. Com dt de 1 µs e decimação 49, o último registro contínuo foi em 0.999992 s. Usar os tempos próprios de dq, ref e fl. Os extremos da tabela são os observados na grade gravada. Para medir pulsos de 1 µs, registrar eventos ou usar janelas curtas sem decimação.

O benchmark altera a grade de registro e o passo mecânico para 20 µs e desativa o pós-processamento. Nos últimos 100 ms, a referência interna de 1 µs sem eventos deu 5.53738 A RMS por fase em média, 15.30962 N·m e 32.45193 W de perdas nos seis IGBTs. Desvios relativos assinados em relação a essa execução:

| dt | Eventos | Corrente RMS | Torque médio | Perdas |
|---|---|---:|---:|---:|
| 5 µs | Não | +0.235% | +0.084% | +3.142% |
| 5 µs | Sim | −0.014% | +0.031% | −0.162% |
| 10 µs | Não | +0.715% | +0.082% | +7.605% |
| 10 µs | Sim | −0.039% | +0.038% | −0.192% |
| 20 µs | Não | +3.397% | +0.653% | −20.552% |
| 20 µs | Sim | −0.091% | +0.038% | −0.244% |

A sensibilidade das perdas justifica medi-las separadamente. Os parâmetros térmicos e de perdas são ilustrativos. Uma execução de 1 s não determina o regime térmico do dissipador. Para F6, fixar limites por grandeza antes de rodar, incluindo queda máxima de velocidade, tempo de recuperação com banda e permanência definidas, torque médio, corrente RMS, erro dq, fluxo e instantes de evento. Repetir sem carga, com degrau nominal e com limitação de corrente, mantendo cada variação em cópia do modelo.

## F1 · Referência externa da máquina isolada

Ensaio trifásico equilibrado a 380 V RMS de linha, 50 Hz, escorregamento de 3% e velocidade mecânica imposta de 1455 rpm. Usar os parâmetros elétricos da máquina do exemplo, com alimentação diretamente nos terminais, sem filtro ou inversor. Fluxos iniciais nulos, sem saturação ou perdas no ferro. O OpenModelica resolve os fluxos αβ de estator e rotor e integra o torque de 1.8 a 2 s. O FastSim calcula a média de 20000 passos de 10 µs. O critério piloto é erro relativo de torque inferior a 1% neste ponto.

| Caso | FastSim (N·m) | OpenModelica (N·m) | Erro relativo |
|---|---:|---:|---:|
| Máquina do exemplo de 4 kW | 17.40264 | 17.37996 | 0.13048% |
| Máquina do teste fasorial, 230 V RMS de fase | 65.15137 | 65.09157 | 0.09187% |

O primeiro caso é reproduzido abaixo. Para o segundo, usar os parâmetros de [fastsim-crosscheck.test.mjs](../../tests/fastsim-crosscheck.test.mjs) nos dois modelos, incluindo a tensão de fase. O teste existente tem limite de 3% contra a referência fasorial e apenas imprime a comparação de corrente.

```bash
set -eu
work=$(mktemp -d)
export work
cat > "$work/im.mos" <<'MOS'
setCommandLineOptions("--target=gcc"); setCompiler("gcc"); setCXXCompiler("g++"); getVersion();
loadString("model IM
constant Real Rs=1.405, Rr=1.395, Lm=0.1722, Lss=0.178039, Lrr=0.178039, p=2, w=2*3.141592653589793*50, wr=w*0.97, D=Lss*Lrr-Lm*Lm;
Real psa(start=0,fixed=true), psb(start=0,fixed=true), pra(start=0,fixed=true), prb(start=0,fixed=true), q(start=0,fixed=true);
Real isa,isb,ira,irb,torque;
equation
isa=(Lrr*psa-Lm*pra)/D; isb=(Lrr*psb-Lm*prb)/D;
ira=(Lss*pra-Lm*psa)/D; irb=(Lss*prb-Lm*psb)/D;
der(psa)=380/sqrt(3)*sqrt(2)*cos(w*time)-Rs*isa;
der(psb)=380/sqrt(3)*sqrt(2)*sin(w*time)-Rs*isb;
der(pra)=-Rr*ira-wr*prb; der(prb)=-Rr*irb+wr*pra;
torque=1.5*p*(psa*isb-psb*isa);
der(q)=if time>=1.8 then torque else 0;
end IM;");
simulate(IM,stopTime=2,numberOfIntervals=20000,tolerance=1e-10,outputFormat="csv"); getErrorString();
MOS
(cd "$work" && omc im.mos)
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createNetwork} from './assets/js/fastsim/network.js';
import {createInductionMotor} from './assets/js/fastsim/devices.js';
const Rs=1.405,Rr=1.395,Ls=.005839,Lr=.005839,Lm=.1722,p=2,dt=1e-5,ws=2*Math.PI*50,wm=ws*.97/p,Vpk=380*Math.sqrt(2/3);
const m=createInductionMotor({Rs,Rr,Ls,Lr,Lm,p});
const net=createNetwork({elements:[...['a','b','c'].map((ph,k)=>({id:`V${ph}`,kind:'V',a:ph,b:'0',input:k})),...m.electricalElements('M',{a:'a',b:'b',c:'c'},3)]});
for(const ph of 'abc')net.addProbe({id:`i${ph}`,type:'i',element:`M_L${ph}`});
const ii=['ia','ib','ic'].map(n=>net.outputIndex(n)),st=net.stepper(dt),x=net.x0(),y=new Float64Array(net.ny),S=m.initialState(),u=new Float64Array(6);
let sum=0,n=0;

for(let k=0;k<200000;k++){const t=k*dt;for(let j=0;j<3;j++)u[j]=Vpk*Math.cos(ws*t-j*2*Math.PI/3);
const e=m.emf(S,wm);u[3]=e[0];u[4]=e[1];u[5]=e[2];st.step(x,u,[],y);const i=ii.map(j=>y[j]);if(k>=180000){sum+=m.torque(S,i);n++}m.stepFlux(S,i,wm,dt)}


const lines=readFileSync(process.env.work+'/IM_res.csv','utf8').trim().split(/\r?\n/);
const last=lines.at(-1).split(',').map(Number);
assert(last[0]===2 && n===20000);
const ref=last[lines[0].split(',').indexOf('"q"')]/0.2;
const relative=Math.abs(sum/n-ref)/Math.abs(ref);
console.log({ref,fastsim:sum/n,relative});
assert(relative<0.01);
JS
```

## Verificação preliminar da instalação

Antes de diagnosticar o acionamento, conferir os casos RC e RL abaixo. O piloto usou 1 V, estado inicial nulo, duração de 5 ms e grades de 501 e 1001 pontos. Os maiores desvios entre FastSim e OpenModelica foram 1.315e−9 V e 6.673e−10 A, respectivamente, arredondados para cima. Os limites deste ensaio não se aplicam ao acionamento.

<details>
<summary>Executar RC e RL contra a solução analítica e OpenModelica</summary>

```bash
set -eu
work=$(mktemp -d)
export work
omc --version
node --version
node --input-type=module <<'JS'
import {createNetwork} from './assets/js/fastsim/network.js';
import {readFileSync, writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const cwd = process.env.work;
for (const [kind,R,value,unit] of [['C',1000,1e-6,'V'],['L',10,0.01,'A']]) {
  const net = createNetwork({elements:[
    {id:'V1',kind:'V',a:'1',b:'0',input:0},
    {id:'R1',kind:'R',a:'1',b:'2',value:R},
    {id:kind+'1',kind,a:'2',b:'0',value}
  ]});
  const eq = kind==='C' ? '1e-6*der(y)=(1-y)/1000' : '0.01*der(y)=1-10*y';
  for (const N of [500,1000]) {
    const name='CheckR'+kind+N, dt=0.005/N;
    const mos=[
      'setCommandLineOptions("--target=gcc");','setCompiler("gcc");','setCXXCompiler("g++");',
      'loadString("model '+name+' Real y(start=0,fixed=true); equation '+eq+'; end '+name+';");',
      'simulate('+name+',stopTime=0.005,numberOfIntervals='+N+',tolerance=1e-10,outputFormat="csv");',
      'getErrorString();'
    ];
    writeFileSync(cwd+'/run.mos',mos.join('\n'));
    const log=execFileSync('omc',['run.mos'],{cwd,encoding:'utf8'});
    assert(log.includes('The simulation finished successfully'),log);
    const rows=readFileSync(cwd+'/'+name+'_res.csv','utf8').trim().split(/\r?\n/);
    assert(rows.shift().startsWith('"time","y",'));
    if(rows.length===N+2 && rows.at(-1)===rows.at(-2)) rows.pop();
    assert.equal(rows.length,N+1);
    const st=net.stepper(dt), x=net.x0();
    let analytical=0, external=0, reference=0;
    for(let k=0;k<=N;k++){
      if(k) st.step(x,[1],[]);
      const [t,y]=rows[k].split(',').map(v=>v.trim()?Number(v):NaN);
      assert(Math.abs(t-k*dt)<=1e-12 && Number.isFinite(y) && Number.isFinite(x[0]));
      const exact=-Math.expm1(-k*dt/0.001)*(kind==='C'?1:0.1);
      analytical=Math.max(analytical,Math.abs(x[0]-exact));
      external=Math.max(external,Math.abs(x[0]-y));
      reference=Math.max(reference,Math.abs(y-exact));
    }
    console.log({name,unit,dt,points:N+1,analytical,external,reference});
    assert(analytical<=1e-10 && external<=1e-8 && reference<=1e-8);
  }
}
JS
echo "Resultados em $work"
```

</details>

## F0 · Sensibilidade ao passo elétrico com PWM de 10 kHz

Ensaio exploratório de convergência interna na mesma revisão. Foram 16 configurações de 1 s em malha fechada, incluindo a referência. Variou-se o passo elétrico e a opção `switchingEvents`. O controle e a portadora mantiveram período de 100 µs, o tempo morto permaneceu em 1 µs, a mecânica em 20 µs e a térmica em 1 ms. Seguiu-se o relógio mecânico do benchmark. O exemplo original usa 10 µs. Cada execução recalcula o controle. A diferença incorpora a resposta da malha a erros anteriores.

![Erro das correntes, da tensão média por ciclo e da tensão amostrada](fastsim-pwm.svg)

### Como ler os resultados

- Referência interna com eventos, dt = 0.125 µs, 800 passos por ciclo. O refinamento de 0.25 para 0.125 µs mostra sensibilidade residual, sobretudo nas bordas. O limite contínuo e a exatidão física permanecem em aberto.
- Janela com carga de 0.8 a 1 s, 2000 períodos completos. Erro de forma de onda em % = 100 vezes a norma euclidiana da diferença dividida pela norma da referência nos mesmos instantes. Para I, empilhar AM1, AM2 e AM3. Para V, usar VM1, tensão de linha ab na saída do inversor. Usar os fins dos passos, sem interpolação nem ajuste de fase. A grade comum a cada par muda com dt.
- V média compara 2000 médias individuais. Em cada ciclo, somar a tensão no fim de cada subintervalo multiplicada por sua duração e dividir por 100 µs. A quadratura à direita inclui os subpassos do motor de eventos. V amostrada compara diretamente as leituras de VM1. Uma borda deslocada pode produzir uma diferença de cerca de 600 V em uma amostra. A métrica normalizada pode superar 100%.
- As três últimas colunas são diferenças relativas **assinadas de valores eficazes**. I usa todas as amostras nativas das três fases. V ponderada usa a raiz da média de V² ponderada pela duração dos subintervalos. V registrada usa apenas a grade de saída sem decimação. Cada RMS é comparado com a mesma definição na referência fina. Valores de referência de 5.53863 A, 383.509 V e 383.546 V, respectivamente.

| dt (µs) | Eventos | I (%) | V média (%) | V amostrada (%) | Δ RMS I (%) | Δ RMS V ponderada (%) | Δ RMS V registrada (%) |
|---:|:---:|---:|---:|---:|---:|---:|---:|
| 0.25 | Sim | 0.0102 | 0.0142 | 1.1963 | -0.0007 | 0.0001 | 0.0077 |
| 0.5 | Não | 0.3682 | 1.1960 | 22.0562 | 0.0023 | -0.0184 | -0.0281 |
| 0.5 | Sim | 0.0297 | 0.0351 | 2.3297 | -0.0020 | 0.0003 | 0.0005 |
| 1 | Não | 0.9804 | 2.2101 | 31.0505 | -0.0048 | -0.0567 | -0.0663 |
| 1 | Sim | 0.0689 | 0.0772 | 2.8069 | -0.0047 | 0.0007 | 0.1042 |
| 2 | Não | 2.1187 | 5.6198 | 49.7272 | 0.0271 | -0.1319 | -0.1416 |
| 2 | Sim | 0.1470 | 0.1626 | 4.3985 | -0.0102 | 0.0011 | 0.1224 |
| 4 | Não | 4.5421 | 7.4444 | 71.4994 | 0.0960 | -0.4926 | -0.5022 |
| 4 | Sim | 0.3024 | 0.3205 | 4.6050 | -0.0210 | 0.0012 | 0.0339 |
| 5 | Não | 7.0939 | 11.6457 | 77.4680 | 0.2483 | -0.5216 | -0.5312 |
| 5 | Sim | 0.3794 | 0.3859 | 8.7555 | -0.0270 | 0.0026 | 1.5942 |
| 10 | Não | 14.2978 | 17.2854 | 103.6555 | 0.7808 | -1.2933 | -1.3028 |
| 10 | Sim | 0.7852 | 0.7896 | 15.3387 | -0.0533 | 0.0015 | 4.0222 |
| 20 | Não | 32.2437 | 43.4387 | 109.5750 | 3.0838 | -1.7197 | -1.7292 |
| 20 | Sim | 1.5453 | 1.5538 | 21.8011 | -0.1072 | 0.0020 | 3.6802 |

### Interpretação e limites

- Com eventos e dt de 5 µs, o erro RMS de corrente foi 0.0210 A e o das médias de tensão foi 1.051 V. Na janela de 0.6 a 0.8 s após o degrau, os erros normalizados foram 0.3023% e 0.3334%. Esses valores são agregados e podem ocultar picos.
- Para metas exploratórias de 0.5% e 1% nas duas métricas em regime, os maiores passos ensaiados que atendem a ambas com eventos foram 5 e 10 µs. Para estudar comutações, definir tolerâncias próprias de instante de borda, largura de pulso e tempo morto. Avaliar a tensão amostrada separadamente.
- Com 10 µs e eventos, o desvio do RMS da tensão registrada foi +4.0222%, enquanto a estimativa ponderada apresentou +0.0015%. Exportar os instantes de comutação e as integrais por ciclo permitiria estudar essa diferença no Workspace. A saída amostrada sozinha não permite recuperar pulsos inteiramente internos ao passo.
- Todos os passos dividem o período da portadora. Não extrapolar os resultados a outra razão de frequências, outra fase de amostragem, outro acionamento ou uma validação externa.

### Reprodução

Executar em cópia de trabalho descartável na raiz do projeto com Node 24 e Python com NumPy. O observador cria um módulo temporário ao lado do runner, limita a gravação a quatro sinais e preserva o cálculo de perdas. Conferiu-se igualdade byte a byte dos 64 vetores gravados de 0.5 a 1 s, com e sem o observador, usando o mesmo filtro de gravação. O CSV inclui também as janelas de 0.5 a 0.6 s e de 0.6 a 0.8 s. O sufixo 1 indica eventos habilitados.

<details>
<summary>Comandos para reproduzir as curvas e gerar data.csv</summary>

```bash
set -eu
OUT=$(mktemp -d)
export OUT
cat > "$OUT/sub.mjs" <<'NODE'
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const loader=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const path=resolve('assets/js/fastsim/runner.js'),src=readFileSync(path,'utf8');
const marker='const plan = compileModel(flat, resolved, { scriptHost });';
if(!src.includes(marker))throw Error('runner changed');
const signals=['AM1','AM2','AM3','VM1'];
const temp=path.replace('runner.js','pwm-audit-'+process.pid+'.js');
writeFileSync(temp,src.replace(marker,marker+'\n  globalThis.observe(plan);plan.records=plan.records.filter(r=>r.names.some(n=>'+JSON.stringify(signals)+'.includes(n)));'));
const {runModel}=await import(pathToFileURL(temp));rmSync(temp);
for(const tag of process.argv.slice(2)){
const [h,e]=tag.split('_').map(Number),m=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));
m.scripts.post='';
Object.assign(m.simulation,{dt:h*1e-6,decimation:1,mechDecimation:20/h,thermalDecimation:1000/h,switchingEvents:!!e});
const acc=new Float64Array(10000),sq=new Float64Array(10000);let end=0;
globalThis.observe = plan=>{
 const net=plan.elec.net, j=net.outputIndex('VM1.v'), original=net.stepper.bind(net);
 if(!(j>=0))throw Error('VM1');
 net.stepper=(...args)=>{
   const st=original(...args), set=st.setSubStepHook.bind(st);
   let ticks=0,period=Math.round(100/h)*64;
   st.setSubStepHook=fn=>set((d,y0,y1,sw)=>{
     if(fn)fn(d,y0,y1,sw);
     const k=Math.floor(ticks/period), n=Math.round(d*1e6*64/h);
     if(ticks+n>(k+1)*period)throw Error('period');
     acc[k]+=n*y1[j]/period; sq[k]+=n*y1[j]**2/period;
     ticks+=n; end=ticks/period;
   });
   st.setSubStepHook(null);
   return st;
 };
};

const {signals:s,t}=await runModel(m,{}, {loader});
if(t.length!==1e6/h+1 || Math.abs(t.at(-1)-1)>1e-11)throw Error('grid');
if(end!==10000||!acc.every(Number.isFinite))throw Error(end);
writeFileSync((process.env.OUT+'/')+tag+'mean',Buffer.from(acc.buffer));
writeFileSync((process.env.OUT+'/')+tag+'sq',Buffer.from(sq.buffer));
for(const n of signals){
let a=s[n].subarray(500000/h);
if(a.length!==500000/h+1||!a.every(Number.isFinite))throw Error(n);
writeFileSync((process.env.OUT+'/')+tag+n,Buffer.from(a.buffer,a.byteOffset,a.byteLength))}
console.log(tag,t.length)
}

NODE
node "$OUT/sub.mjs" 0.125_1 0.25_1 0.5_0 0.5_1 1_0 1_1 2_0 2_1 4_0 4_1 5_0 5_1 10_0 10_1 20_0 20_1
cd "$OUT"
python3 - <<'PY'
import numpy as np,os,csv
def rms(x):return np.sqrt(np.mean(x*x))
def read(tag,n):return np.fromfile(tag+n,dtype=np.float64)
def data(tag):
 h=float(tag.split('_')[0])
 return np.stack([read(tag,n) for n in ['AM1','AM2','AM3','VM1']])
ref='0.125_1'
base=data(ref)
tags=[f'{h}_{ev}' for h in [0.25,0.5,1,2,4,5,10,20] for ev in [0,1] if os.path.isfile(f'{h}_{ev}VM1')]
rows=[]
for tag in tags:
 h=float(tag.split('_')[0])
 d=data(tag)
 for start,stop in [(0.8,1),(0.6,0.8),(0.5,0.6)]:
  a=round((start-.5)*1e6/h)+1;b=round((stop-.5)*1e6/h)+1
  ratio=round(h/.125)
  y=d[:,a:b];r=base[:,a*ratio:b*ratio:ratio]
  rf=base[:,(a-1)*ratio+1:(b-1)*ratio+1]
  i=y[:3];v=y[3];ir=r[:3];vr=r[3]
  out=[tag,start,100*rms(i-ir)/rms(ir),100*rms(v-vr)/rms(vr),100*(rms(i)/rms(rf[:3])-1),100*(rms(v)/rms(rf[3])-1),rms(i-ir),rms(v-vr),rms(rf[:3]),rms(rf[3])]
  if os.path.isfile(ref+'mean') and os.path.isfile(tag+'mean'):
   sel=slice(round(start*10000),round(stop*10000))
   u,u0=[read(k,'mean')[sel] for k in (tag,ref)]
   v2,v20=[np.sqrt(np.mean(read(k,'sq')[sel])) for k in (tag,ref)]
   out+=[100*rms(u-u0)/rms(u0),100*(v2/v20-1),rms(u-u0),rms(u0),v20,100*rms(u-v.reshape(-1,round(100/h)).mean(axis=1))/rms(u0)]
  rows.append(out)
  if start==.8: print(tag,*['%.4f'%x for x in out[2:6]+out[10:12]])
with open('data.csv','w') as f:
 w=csv.writer(f);w.writerow('tag start Iwave Vwave Irms VrmsSample IerrA VerrV IrefA VrefV VavgWave Vrms VavgErrV VavgRefV VtrueRefV Vdisplay'.split());w.writerows(rows)

PY
echo "$OUT/data.csv"
```

</details>
