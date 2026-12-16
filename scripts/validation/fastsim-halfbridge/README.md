# Meio-ponte: comandos e condução dos diodos

Continuação de F4 da auditoria [#316](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/316), com comparação externa pontual pertinente a F5. Verifica um braço com duas chaves e diodos antiparalelos, em dois sentidos de corrente, com tempos de porta comuns ao FastSim e ao OpenModelica. Não é o inversor trifásico nem a validação do motor.

## Execução

Requer Node.js, Python 3, OpenModelica (`omc`), GCC, G++ e Make no PATH. Configurar `OPENMODELICAHOME` e as bibliotecas conforme a instalação.

```sh
python3 scripts/validation/fastsim-halfbridge/compare.py 1
python3 scripts/validation/fastsim-halfbridge/compare.py 0.5
```

Os argumentos são passos elétricos em µs; ambos executam 100 µs. O script gera CSVs e arquivos intermediários em diretório temporário e imprime seu caminho. Não há chamada de rede e o ensaio externo não é parte obrigatória da CI.

## Circuito e eventos

Barramento ideal de 100 V; fontes ideal de referência de 50 V; R = 1 Ω e L = 10 mH entre o nó do braço e a referência. A corrente do indutor começa em +2 A ou −2 A e não cruza zero neste intervalo. Cada chave tem Ron = 0.01 Ω, Roff = 1e9 Ω e diodo antiparalelo com Vf = 0.7 V e a mesma Ron. O modelo `IGBTD` do FastSim é uma aproximação linear por partes: quando o gate está ligado, o ramo conduz com Ron em ambos os sentidos; não é um modelo detalhado de IGBT real. A resistência paralela do indutor no FastSim é 1e12 Ω; a referência Modelica usa indutor ideal.

As portas são prescritas; não se afirma que o controlador PWM tenha sido reimplementado. As quatro bordas solicitadas são 20.37, 21.37, 70.37 e 71.37 µs, com resolução de eventos dt/256. Superior começa ligado e inferior desligado. Na primeira borda o superior desliga; na segunda o inferior liga; na terceira o inferior desliga; na quarta o superior liga. Os dois intervalos em que ambas as portas estão desligadas têm 1 µs de duração. Todos os instantes solicitados caem fora da grade de saída nos dois passos testados.

O FastSim usa `network.stepEvents` com localização de diodos e subdivide o passo nas bordas. Um gancho registra as grandezas em ambos os limites de cada trecho e a sequência de gates efetivamente aplicada. Esses instantes **quantizados e medidos** são passados por parâmetros para o modelo Modelica independente, sem interpolar uma grade esparsa para fabricar as bordas. Os dois casos devem produzir a mesma sequência, com ordenação e estados verificados.

## Referência e critérios

O OpenModelica resolve uma rede algébrico-diferencial independente com equações KCL da meia-ponte e `L di/dt = v − 50 − R i`. O solver automático foi executado com tolerância 1e−10; a versão usada foi OpenModelica v1.28.0-dev.beta.1.23. O log avisou que há variáveis de iteração não linear com valor inicial padrão zero; ambas as inicializações e simulações terminaram com sucesso.

Os critérios programados são erro absoluto máximo inferior a **1e−4 A** para corrente de carga e de cada ramo, e **1e−3 V** para a tensão do nó, tanto nas amostras de saída comuns quanto antes e depois de cada uma das quatro bordas. São limites deste caso, não tolerâncias universais. Também são verificados estados de porta e condução reversa: com corrente positiva, o diodo inferior conduz durante ambos os tempos mortos; com corrente negativa, conduz o diodo superior. Os valores iniciais das correntes não mudam de sinal e não se testa transição de condução por cruzamento de zero.

O ponto t = 0 é omitido da comparação na grade: a amostra inicial da chamada direta ao stepper é obtida antes da aplicação dos comandos, enquanto o Modelica inicializa com o gate superior ligado. Os dois lados das quatro transições subsequentes são comparados diretamente usando os registros de evento do Modelica, sem interpolação.

## Resultados observados

FastSim na base `a3f7b8d358472719c0b776668ded3fe5c2724fe4`, Node 24.24.0, Linux. Todos os limites acima passaram; as diferenças abaixo refletem também precisão numérica e a diferença de resistência paralela.

| Corrente inicial | dt FastSim | Amostras comparadas (sem t=0) | Erro máximo de corrente na grade | Erro máximo de tensão na grade | Erro máximo de corrente nos dois lados das bordas | Erro máximo de tensão nos dois lados |
|---:|---:|---:|---:|---:|---:|---:|
| +2 A | 1 µs | 100 | 8.77e−10 A | 9.25e−12 V | 8.62e−10 A | 8.62e−12 V |
| −2 A | 1 µs | 100 | 7.34e−10 A | 7.33e−12 V | 6.78e−10 A | 6.74e−12 V |
| +2 A | 0.5 µs | 200 | 8.77e−10 A | 9.25e−12 V | 8.62e−10 A | 8.62e−12 V |
| −2 A | 0.5 µs | 200 | 7.34e−10 A | 7.33e−12 V | 6.78e−10 A | 6.74e−12 V |

Na tabela, erro de corrente é o máximo entre as correntes da carga e dos dois ramos; os JSONs impressos contêm as grandezas individualmente. O refinamento altera ligeiramente os instantes quantizados das portas; em cada execução o OpenModelica recebe a própria sequência registrada pelo FastSim. Os dois resultados de precisão semelhante não representam, por si só, convergência do instante de comutação. Os intervalos de tempo morto efetivamente aplicados permanecem exatamente 1 µs nestas duas configurações particulares.

Este ensaio não cobre uma ponte trifásica, corrente cruzando zero, PWM fechado em controle vetorial, transitórios longos, parâmetros de perdas reais ou validação experimental. Para completar F5, aplicar portas comuns aos três braços e ao motor com condições iniciais e modelos equivalentes, preservando as bordas e comparando as correntes, tensões, torque e velocidade.
