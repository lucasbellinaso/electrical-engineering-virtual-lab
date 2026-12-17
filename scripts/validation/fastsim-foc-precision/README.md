# Comparação de formas de onda e comutações após a predição

Ensaio exploratório com o acionamento FOC de 600 V na revisão `3ad336c7a9e02a8b7b13686554cd45255a535bd3`, incluindo a #423. Motor FastSim blob `bca3bc435133e3fe51aa95782337bdb50bbd9330`; Node 24.24.0, OpenModelica 1.28.0-dev.beta.1.29+g92298d6.cmake e Scilab 2024.1.0.988271013. Não houve limite de aceite de engenharia previamente fixado.

Os três intervalos de 2 ms começam em 0,1 s (aceleração), 0,6 s (degrau de 15 N·m) e 0,9 s (regime carregado). Cada simulação FastSim parte de t=0 em malha fechada, com 1 µs elétrico, 10 µs mecânico, 1 ms térmico, evento dt/256, e gravação de corrente/tensão a cada 1 µs. A variação de passo elétrico para 0,5 µs usa gravação a 1 µs e preserva os outros relógios. Cada configuração produz sua própria trajetória, estado inicial e portas; o replay OpenModelica correspondente usa esse mesmo estado e portas, com a regularização e parâmetros documentados em `../fastsim-predictive-merged`. Não é validação da trajetória inteira com o OpenModelica, nem uma prova de precisão física.

A referência Scilab de 0,25 µs calcula controlador, inversor e máquina independentemente do FastSim, com PWM e tempo morto quantizados e chaves/diodos idealizados. A nova instrumentação não altera 9.021 amostras de controle do Scilab em comparação com `../fastsim-foc/reference.sce`, com tolerância 1e-10; também confere os 20 instantes de controle de cada janela FastSim contra a simulação sem observador. Na tensão, o Scilab registra o valor usado no subintervalo seguinte, escolhido em seu ponto médio; FastSim registra a saída no instante. Os modelos e instantes de comando diferem: valores de tensão não representam limites laterais equivalentes na borda.

| Início | OpenModelica: maior diferença de corrente, 1 / 0,5 µs | OpenModelica: maior diferença de tensão, 1 / 0,5 µs | Scilab: RMS das 3 correntes, 1 µs | Scilab: amostras de tensão >100 V |
|---:|---:|---:|---:|---:|
| 0,1 s | 0,475 / 0,476 µA | 0,000120 / 0,000120 mV | 7,254 mA | 0 / 2.000 |
| 0,6 s | 8,314 / 8,309 µA | 9,811 / 5,079 mV | 6,544 mA | 7 / 2.000 |
| 0,9 s | 0,436 / 0,253 µA | 0,000120 / 0,000120 mV | 5,849 mA | 9 / 2.000 |

Os máximos do OpenModelica usam amostras a 1 µs, excluindo pontos a menos de 0,1 ns de borda comandada; os seis estados de porta são conferidos nos pontos restantes. O limite >100 V é uma classificação descritiva, não critério de aprovação. Diferenças grandes de tensão do Scilab coincidem com modelos e convenções que podem divergir; esta comparação não demonstra uma causa individual. As três correntes foram analisadas, embora o gráfico mostre somente a fase a. A tensão no gráfico é subamostrada a 5 µs para legibilidade: as métricas usam todos os pontos de 1 µs e o gráfico pode omitir diferenças curtas.

Para cada uma das 240 transições de porta por janela, foi também selecionado o ponto de grade anterior e o posterior (desconsiderando pontos a menos de 0,1 ns de qualquer borda). No caso de carga a 1 µs, a diferença máxima de tensão nessas seleções foi 9,811 mV, em 0,601642 s; com passo de 0,5 µs foi 5,079 mV. São pontos de grade próximos, **não limites laterais exatos**; pares selecionados podem coincidir entre transições e não cobrem eventos internos de diodos. Refinar a tolerância OpenModelica de 1e-10 para 1e-11 resultou em 9,813 / 4,908 mV, respectivamente; não basta para estabelecer convergência da tensão em qualquer condição.

`results.json` contém métricas por fase, velocidade, torque, número de pontos e refinamento da tolerância. O SVG está em `docs/validation/fastsim-foc-predictive-waveforms.svg` na PR documental.

## Reprodução

Requer Node, Python, Scilab CLI, OpenModelica, compilador C e Matplotlib para a figura. Os scripts abaixo geram dados temporários; cada log OpenModelica contém o diretório com os dados brutos, usado pelo comparador.

```sh
mkdir -p /tmp/foc-precision
node scripts/validation/fastsim-foc/fastsim.mjs /tmp/foc-precision/fast-controls.csv 1
FOC_STEP=0.00000025 FOC_OUTPUT=/tmp/foc-precision/original-controls.csv scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
FOC_STEP=0.00000025 FOC_OUTPUT=/tmp/foc-precision/controls.csv FOC_WAVE_OUTPUT=/tmp/foc-precision/wave.csv scilab-cli -nb -f scripts/validation/fastsim-foc-precision/reference.sce
for window in 0.1 0.6 0.9; do
  for step in 1 0.5; do
    python3 scripts/validation/fastsim-predictive-merged/compare.py "$step" 1e-10 10 extrapolate "$window" > "/tmp/foc-precision/omc-$window-$step.log"
  done
done
for step in 1 0.5; do
  python3 scripts/validation/fastsim-predictive-merged/compare.py "$step" 1e-11 10 extrapolate 0.6 > "/tmp/foc-precision/tight-$step.log"
done
python3 scripts/validation/fastsim-foc-precision/compare.py /tmp/foc-precision /tmp/foc-precision/wave.csv /tmp/foc-precision/controls.csv /tmp/foc-precision/original-controls.csv /tmp/foc-precision/fast-controls.csv > /tmp/foc-precision/results.json
python3 scripts/validation/fastsim-foc-precision/plot.py /tmp/foc-precision /tmp/foc-precision/wave.csv /tmp/foc-precision/waveforms.svg
```

## Valores nos dois lados das portas e eventos internos de diodo

Na janela de 0,600–0,602 s, um observador registra as saídas nos extremos dos trechos **aceitos** pelo solucionador, antes e depois das transições. As formas de onda a 1 µs e os comandos registrados foram comparados byte a byte com execuções sem o observador, nos passos de 1, 0,5 e 0,25 µs e nas resoluções dt/1024 e dt/4096. O OpenModelica foi inicializado com o estado e os comandos da execução correspondente, como acima. Nas suas linhas de evento são selecionadas as saídas antes e depois de acordo com os seis estados de porta. Os tempos foram agrupados com resolução de 1 ps; isso não é uma prova de coincidência matemática exata dos instantes em precisão infinita.

Para cada um dos 240 eventos de porta da janela, as seis portas foram conferidas em ambos os lados. O maior erro absoluto de corrente é o pior das três fases.

| Passo FastSim | Tensão antes | Tensão depois | Corrente antes | Corrente depois |
|---:|---:|---:|---:|---:|
| 1 µs | 4,900 mV | 0,120 µV | 8,064 µA | 8,064 µA |
| 0,5 µs | 0,938 mV | 0,120 µV | 8,212 µA | 8,212 µA |

Esses são valores laterais do observador do FastSim e linhas de eventos do OpenModelica, com portas iguais e condições iniciais alinhadas; o caso representa uma janela de replay, não validação de toda a malha fechada. O observador registra 240 fronteiras com mudança de porta; em 120 também há mudança de estado de diodo, sem que se possa inferir a ordem interna da comutação simultânea.

Na mesma janela foram identificadas duas fronteiras adicionais, com mudança de diodo sem mudança de porta: a saída de condução do diodo antiparalelo de Q1 perto de 0,60164169 s e de Q2 perto de 0,60175937 s. A tabela mostra `vab` nos extremos dos trechos aceitos, antes e depois, com dt/256 para localização de eventos. Os instantes e as trajetórias são próprios de cada passo; valores pontuais imediatamente após a transição não demonstram convergência.

| Passo elétrico | Q1 antes → depois | Q2 antes → depois |
|---:|---:|---:|
| 1 µs | 1,005 → −74,073 V | −600,995 → −347,071 V |
| 0,5 µs | 1,005 → −201,005 V | −600,995 → −373,131 V |
| 0,25 µs | 1,005 → −42,932 V | −600,995 → −541,960 V |

Com o passo de 1 µs e resolução de eventos dt/256, dt/1024 e dt/4096, a tensão após a saída de Q1 foi −74,073, −148,992 e −261,700 V, respectivamente; o instante calculado ficou entre 0,601641686523 e 0,601641687500 s. Alterar a quantização também pode alterar eventos anteriores e a trajetória, então essa variação, isoladamente, não determina um erro nem um responsável único.

Há uma explicação analítica para a alta sensibilidade: com ambos os comandos do braço A abertos e seus dois diodos bloqueados, cada chave tem `Goff=1e-7 S` e a lei dos nós dá `ia=Goff*(600−2*va)`. Logo, `Δva=−Δia/(2*Goff)` para o mesmo barramento: 1 µA corresponde a 5 V. No evento de Q1 acima, a identidade `vab + ia/(2*Goff) ≈ −299,99482 V` foi verificada para as três resoluções, considerando a tensão do braço B daquela trajetória. Isso explica a amplificação da corrente residual na tensão, mas não prova isoladamente a causa da diferença de corrente ou de todo o salto. A localização usa interpolação e quantização; variação na tensão imediatamente posterior precisa de mais investigação com referência que localize os eventos internos por sua própria condição e com controle das condições iniciais.

Como verificação complementar independente em outro caso, foram novamente avaliados os dois lados das 600 transições no modelo trifásico de 100 V com portas comuns, usando passo e grade de 25 ns; as maiores diferenças de tensão antes/depois foram 0,465 mV / 3,00 nV a 25 ns da borda, e a maior de corrente foi 0,200 µA. São amostras próximas, não limites exatos; o caso tem outros parâmetros e não representa o acionamento de 600 V. As tolerâncias exploratórias herdadas foram satisfeitas. Os números detalhados e os 25/50/100 ns estão em `edge-events-results.json`.

Para repetir, primeiro gere os logs e dados temporários do OpenModelica como acima. O caminho exato de cada diretório `workdir` é impresso no log. Depois:

```sh
# Exemplo para dt = 1 µs; repita com 0.5 e 0.25.
node scripts/validation/fastsim-foc-precision/baseline.mjs /tmp/foc-precision/plain.csv 1 10 extrapolate 0.6
node scripts/validation/fastsim-foc-precision/observe-segments.mjs /tmp/foc-precision/observe.csv 1 10 extrapolate 0.6
python3 scripts/validation/fastsim-foc-precision/diode-events.py /tmp/foc-precision/observe.csv /tmp/foc-precision/plain.csv
python3 scripts/validation/fastsim-foc-precision/exact-gates.py /tmp/foc-precision/observe.csv /tmp/foc-precision/plain.csv /tmp/CAMINHO-DO-WORKDIR-OPENMODELICA
# Para dt/1024 ou dt/4096, aplique EVL_DIVISIONS=1024 ou 4096 tanto à simulação de referência FastSim quanto à instrumentada.
python3 scripts/validation/fastsim-threephase-matched/compare.py 0.025
python3 scripts/validation/fastsim-foc-precision/near-gates.py /tmp/CAMINHO-DO-WORKDIR-IMPRESSO
```

A comparação dos valores laterais do OpenModelica usa dt/256 e o `workdir` do mesmo passo da simulação instrumentada. O teste com maior resolução de eventos é uma análise interna FastSim; não se usa o replay Modelica dt/256 para afirmar concordância de bordas com um conjunto diferente de portas.

## Investigação da localização da extinção e fuga de 1 GΩ

Estudo exploratório sem alterar o motor de produção. `EVL_ROFF=1e7` ou `1e9` substitui as resistências de bloqueio das seis chaves apenas em cópias do modelo. A referência em `compare-diode-reference.py` usa a mesma fuga e as mesmas portas e estado inicial da execução correspondente, mas remove `noEvent` das seis condições de corrente dos diodos: o OpenModelica passa a localizar os cruzamentos como eventos próprios. Isso é uma alteração da **referência de pesquisa**, não do FastSim nem da referência usada nas tabelas anteriores. Em torno da primeira extinção, seu resultado repetido com tolerâncias 1e-10, 1e-11 e 1e-12 é estável em poucos picossegundos na trajetória testada.

Com fuga 1 GΩ, passo elétrico FastSim de 1 µs e eventos dt/256, foi também capturado o estado na grade em **0,601641 s**. A referência OpenModelica foi reiniciada desse estado, com as mesmas portas da execução, e calculou a primeira extinção em 0,601641690339 s. A mesma referência iniciada em 0,600 s a calculou em 0,601641690557 s. O estado local inclui as seis correntes de indutor, fluxo do rotor e velocidade mecânica retida; o OpenModelica continua o estado mecânico, ao passo que o FastSim usa seu acoplamento preditivo. Não se afirma que os modelos de integração sejam idênticos.

O FastSim registrou a saída de condução em 0,601641703125 s, **12,786 ns após a referência reiniciada localmente**. O último trecho em condução começou em 0,601641687500 s e durou 15,625 ns = dt/64; sua corrente terminal passou de −40,810 µA a +180,746 µA. No modelo de referência, o limiar de corrente terminal é −0,602 µA. A interpolação linear retrospectiva entre esses dois extremos dá 0,601641690336 s, aproximadamente 3 ps antes da referência local. Essa interpolação retrospectiva usa a corrente terminal e o limiar analítico: não é necessariamente o cálculo interno exato de `diodeSplit`.

O código do FastSim, para este caso sem amostrador especial de fonte, limita o comprimento mínimo usado na localização de diodo a `splitQ = floor(nq/64)` e arredonda a esse múltiplo. Para divisões 256 e 4096 isso corresponde a dt/64, independentemente da divisão de evento escolhida. Depois da primeira estimativa linear, o trecho encurtado é reavaliado sem repetir a busca de cruzamento. Esses detalhes e a posição retrospectiva do cruzamento explicam o atraso observado **neste caso**; não são demonstração de que sejam a única origem de todos os desvios de eventos.

Uma variante temporária `EVL_FINE_DIODE=1` retira somente esse mínimo no localizador de diodo, usando resolução dt/nq; ela é construída em módulos JS descartáveis, sem modificar o projeto. Com dt/4096 e fuga de 1 GΩ, o FastSim de diagnóstico comutou 4,223 ns após sua própria referência local e a tensão `vab` imediatamente posterior foi −177,715 V, enquanto a referência é aproximadamente 1,005 V nos dois lados de seu evento. As trajetórias e portas anteriores variam com as opções. O resultado indica que remover o mínimo, sozinho, **não resolve** o cruzamento; a interpolação sem refinamento e demais diferenças de integração precisam ser investigadas. Não se recomenda integrar essa variante como correção.

As execuções de 1 GΩ terminaram sem erro de convergência nos passos de 1 e 0,5 µs testados. Double representa essas resistências; a dificuldade observada está no condicionamento do braço aberto e na localização do evento. Com duas fugas de 1 GΩ, a relação de regime de braço aberto implica 1 µA → 500 V, 100 vezes mais sensível que no caso de 10 MΩ. Isso **não** estabelece que 1 GΩ seja impraticável ou impróprio para todos os circuitos, nem valida uma mudança geral do padrão.

Os dados são exploratórios, para uma janela curta e um estado específico. Não foi testada a estabilidade ampla de uma alteração do solucionador; `diode-study-results.json` guarda estado, tempos e valores observados. É necessário desenvolver e testar uma busca limitada com reavaliação do cruzamento, preservando causalidade, eventos simultâneos, convergência dos diodos, desempenho e compatibilidade com as demais redes.

### Reprodução do caso local com 1 GΩ

Requer OpenModelica e Node. As variáveis só afetam os scripts de diagnóstico; não alteram o exemplo salvo. `compare-diode-reference.py` imprime o `workdir` e cada comparação usa o próprio registro de portas.

```sh
mkdir -p /tmp/diode-study
EVL_ROFF=1e9 EVL_SNAPSHOT_TIME=0.601641 node scripts/validation/fastsim-foc-precision/baseline.mjs /tmp/diode-study/plain.csv 1 10 extrapolate 0.6
EVL_ROFF=1e9 node scripts/validation/fastsim-foc-precision/observe-segments.mjs /tmp/diode-study/observed.csv 1 10 extrapolate 0.6
python3 scripts/validation/fastsim-foc-precision/diode-events.py /tmp/diode-study/observed.csv /tmp/diode-study/plain.csv > /tmp/diode-study/events.json
EVL_ROFF=1e9 python3 scripts/validation/fastsim-foc-precision/compare-diode-reference.py 1 1e-11 10 extrapolate 0.6 > /tmp/diode-study/reference.log
EVL_ROFF=1e9 python3 scripts/validation/fastsim-foc-precision/local-diode-reference.py /tmp/diode-study/reference.log /tmp/diode-study/plain.csv.extra-state.json /tmp/diode-study/events.json
# Variante descartável de diagnóstico, repita as quatro chamadas com estas opções:
# EVL_ROFF=1e9 EVL_FINE_DIODE=1 EVL_DIVISIONS=4096 EVL_SNAPSHOT_TIME=0.601641
```

Para uma comparação válida, mantenha as mesmas opções na captura de estado, no observador e na referência de cada variante; use nomes de arquivos diferentes para preservar as duas trajetórias. `EVL_SNAPSHOT_TIME` só é necessário no `baseline.mjs`.
