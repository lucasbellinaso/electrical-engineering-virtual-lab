# Validação do acoplamento físico preditivo integrado

Ensaio da implementação integrada na PR #423, revisão `cdcb4219a3d244a03dc01ab0bd5857ab03ef54ea` (blob de `engine.js` `bca3bc435133e3fe51aa95782337bdb50bbd9330`). O código do modo `extrapolate` é o motor integrado, sem adicionar a modificação experimental da PR #422. O controle `held` usa uma cópia temporária que retém apenas a velocidade entregue à máquina; o restante do motor e das configurações é o mesmo. Cada trajetória de controle em malha fechada é calculada separadamente.

## Janelas do motor comparadas ao OpenModelica

Cada simulação parte de zero e o ensaio captura os estados reais e os comandos de porta no início de uma janela de 2 ms. Um modelo independente no OpenModelica, com as mesmas hipóteses de circuito e máquina, parte dos estados capturados e reproduz os comandos correspondentes. A referência não valida a trajetória inteira de controle em malha fechada, nem uma máquina real. O observador foi conferido contra a trajetória sem observação adicional no caso integrado de 0,6 s, incluindo os comandos de porta.

FastSim: passo elétrico 1 µs, mecânico 10 µs, térmico 1 ms, eventos dt/256. OpenModelica `v1.28.0-dev.beta.1.29+g92298d6.cmake`, tolerância `1e-10`. A diferença máxima de corrente é o pior valor entre três fases e 2001 instantes em 2 ms, sem amostras a menos de 0,1 ns das bordas comandadas. Os comandos de porta foram conferidos nos demais instantes. Cada comparação usa a própria trajetória, portas e estado inicial de cada variante; as entradas de ambas não são necessariamente idênticas durante o trecho anterior à janela. Velocidade é comparada apenas nos instantes da rede mecânica. `accuracy-results.json` contém resultados por grandeza e contagens.

| Início | Condição | Corrente máxima retida (µA) | Corrente máxima prevista (µA) |
|---:|---|---:|---:|
| 0,02 s | Magnetização | 0,0830 | 0,0830 |
| 0,10 s | Aceleração | 607,1010 | 0,4746 |
| 0,60 s | Degrau de carga de 15 N·m | 857,9231 | 8,3142 |
| 0,90 s | Regime com carga | 4,1357 | 0,4360 |

A 0,6 s a diferença máxima amostrada de tensão entre fases foi 6,678 mV com velocidade retida e 9,811 mV com previsão; o resultado próximo à extinção da corrente no diodo não melhora em todas as métricas. Não houve limites de aceitação predefinidos e valores pequenos podem se aproximar do piso numérico. A previsão usa inclinação passada e pode errar após mudanças bruscas. Não foram verificadas todas as configurações ou estabilidade geral.

## Ensaio eletrotérmico

MOSFET conduz 20 A, com `Ron=0,05 Ω` a 25 °C e coeficiente de 0,01/°C, resistência térmica 1 K/W e capacitância térmica 0,02 J/K. Duração 40 ms, passo elétrico 100 µs, passo térmico comparado 2 ms. A referência é o próprio FastSim preditivo com passo térmico de 100 µs, não uma referência independente. Na comparação, o modo explícito também difere do preditivo na integração das perdas, de modo que a diferença não pode ser atribuída apenas à predição de temperatura. Compararam-se tensões em todos os 401 instantes e temperaturas apenas nos 21 instantes térmicos comuns.

| Grandeza | Explícito | Preditivo |
|---|---:|---:|
| Diferença RMS de tensão | 7,816 mV | 3,350 mV |
| Diferença máxima de tensão | 20 mV | 20 mV |
| Diferença RMS de temperatura | 0,07078 K | 0,008185 K |
| Diferença máxima de temperatura | 0,08867 K | 0,01939 K |

Os mesmos valores foram observados com eventos ativados e desativados neste circuito de condução constante. Os bins de resistência de 1% quantizam a tensão; essa comparação não estabelece convergência, precisão física ou comportamento com eventos térmicos bruscos.

## Tempo após aquecimento

O exemplo completo do inversor e motor foi simulado por 1 s, com passo elétrico 1 µs, mecânico 10 µs, gravação 100 µs e eventos dt/256. Cada variante recebeu duas execuções de aquecimento e cinco medições, alternando a ordem, no mesmo processo Node 24.24.0 em Linux x86-64, AMD EPYC 9V74; o coletor de lixo foi chamado entre execuções, fora da medição. O tempo engloba compilação do modelo pelo FastSim, simulação e gravação, sem pós-processamento ou renderização. Não é comparação de tempo com OpenModelica.

| Variante | Mediana | Mínimo–máximo |
|---|---:|---:|
| Velocidade retida | 5,555 s | 5,469–5,702 s |
| Predição integrada | 5,731 s | 5,457–5,894 s |

A mediana foi 3,17% maior com previsão, mas as faixas se sobrepõem e cinco medições não permitem afirmar o custo com precisão. Ambas executaram 1 milhão de passos e 120 mil eventos; o número de divisões por diodos diferiu entre trajetórias. As amostras individuais e aquecimentos estão em `benchmark-results.json`. A comparação isola a predição de velocidade, não o custo da previsão térmica, e não mede navegador ou outros dispositivos.

## Reprodução

Na raiz do repositório, com Node, Python 3, compilador C e OpenModelica disponíveis:

```sh
python3 scripts/validation/fastsim-predictive-merged/compare.py 1 1e-10 10 extrapolate 0.6
python3 scripts/validation/fastsim-predictive-merged/compare.py 1 1e-10 10 held 0.6
node scripts/validation/fastsim-predictive-merged/thermal.mjs
node --expose-gc scripts/validation/fastsim-predictive-merged/benchmark.mjs
```

As demais janelas são `0.02`, `0.1` e `0.9`. Os arquivos temporários de cada execução do OpenModelica ficam no diretório indicado na saída.
