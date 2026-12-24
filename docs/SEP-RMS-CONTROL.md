# Controladores desenhados fora da região (dinâmica RMS)

Blocos de controle desenhados **fora** da região RMS leem medidas das máquinas e as comandam. Em `assets/js/fastsim/sep-rms-control.js`
eles viram **um controlador de sistema** do motor [RMS](SEP-RMS.md) (`type:'system'`), cujos estados entram no vetor integrado:
rede, máquinas e controle são resolvidos **juntos**, tanto no Tustin implícito (Newton) quanto no ode45. Contexto: [SEP-RMS-CANVAS.md](SEP-RMS-CANVAS.md).

## O que se desenha
| Papel | Componente | Significado na RMS |
|---|---|---|
| Sensor de tensão | `voltmeter`, `p` na fase a da barra da máquina, `n` na terra | tensão de fase RMS da barra (V) |
| Sensor de velocidade | `speed_sensor`, `p` no eixo (`shaft`) da máquina | velocidade mecânica (rad/s) |
| Atuador de campo | `vcontrolled` (símbolo de pino) em `f`, `fn` da máquina | tensão de campo Vf = ganho × u (V) |
| Atuador de eixo | `shaft_torque` no eixo | torque T = ganho × u (N·m), que acelera o eixo |
| Blocos | `constant`, `step`, `gain`, `sum`, `saturation`, `integrator` (sem limites), `tf` (sem polo na origem) | os mesmos do FastSim, em tempo contínuo |

Conversões (máquina `wfsm`): a fem E′ = ω·Maf·If/√2 com If = Vf/Rf em regime, e T′do = Lf/Rf, logo Efd = ω·Maf·Vf/(Rf·√2) (em pu da tensão de fase-base);
a potência mecânica é Pm = T·ω/Sbase, com ω a velocidade mecânica instantânea.

## Partida em regime
Os estados são inicializados no regime: a saída de cada integrador é a que faz o atuador entregar o que o fluxo de potência exige (Vf₀ e T₀), as `tf`
ficam no ganho CC e as entradas dos integradores têm de ser nulas (referência igual à medida). Se o desenho não permite isso, a simulação não
roda e o diagnóstico traz os valores (`rms-control-init-command`: o que o atuador entrega e o que é exigido; `rms-control-reference`).
Cada atuador precisa de um integrador, ou nenhum (então a constante do desenho tem de dar o valor exigido).

Cada máquina aceita um só atuador de campo e um só de torque (`rms-control-two-actuators`): dois na mesma máquina dariam resultado dependente da ordem.
Constantes e degraus são escalares finitos (`rms-control-vector` para vetores). O degrau é uma descontinuidade: o motor para no instante `t0` (dois lados
na saída) e integra até a esquerda dele com o comando antigo, então o Tustin não antecipa o efeito do degrau.
Com várias regiões RMS no modelo, cada região lê só os grupos de sinal cujos sensores e atuadores tocam as suas máquinas.

## Blocos fora do conjunto compilado: motor de blocos no passo da RMS
Um grupo de sinais (blocos ligados entre si) que tem algum bloco de sinal do FastSim fora da lista acima (zona morta, atraso, tabela, comparador, …) roda
**inteiro** no motor de blocos do FastSim (`sep-rms-blocks.js`), com o passo da RMS (`rms_step`) como passo do motor. O acoplamento é **amostrado**:
a cada passo o motor lê os sensores (tensão e velocidade no fim do passo anterior da rede) e escreve os atuadores, que ficam segurados (retentor de ordem
zero) até o passo seguinte. Por isso a malha fechada tem **um passo de atraso** em relação ao controlador compilado, que é contínuo e resolvido junto com a
rede; a simulação avisa disso (`rms-control-sampled`, aviso, não erro) e, com o passo pequeno diante da menor constante de tempo do regulador, o resultado se
aproxima do compilado. Os instantes do motor são pontos de parada da integração (Tustin e ode45), sem criar amostras extras na saída.
Os integradores desses blocos usam sempre a regra trapezoidal (Tustin): o método de integração é ajuste da simulação do FastSim, não do bloco, e os métodos por estágios não existem aqui.
Partida: o motor roda parado nas medidas iniciais até as saídas assentarem; elas têm de igualar o que o fluxo exige, por (memória + 2) × período de amostragem passos seguidos, e os estados internos (vetores e valores fracionários) têm de estar parados em seguida: um integrador atrás de zona morta ou saturação mantém a saída em repouso enquanto cresce, e então a partida é recusada (`rms-control-engine`); contadores e índices inteiros não são conferidos (senão `rms-control-init-command`,
com o valor entregue e o esperado, como no controlador compilado). Os blocos `script` (funções de `scripts.functions`, com `state` declarado em `states`) rodam no motor de blocos, no passo da RMS (`scriptHost`, montado por `scriptHostOf` no worker);
sem as funções do modelo o bloco continua recusado. Continuam recusados PWM, tempo de comutação, arquivos e código C
(`rms-control-unsupported`) e o que o motor não aceita (`rms-control-engine`, com o motivo). Grupos compilados e grupos do motor de blocos podem coexistir
no mesmo modelo; cada máquina continua com um só atuador de campo e um de torque.

## Recusas, com o motivo
Fora da região só entram sensores, atuadores e os blocos acima. Qualquer outro componente é recusado: circuito elétrico (vai para dentro da
região), PWM e formas de onda (não existem em fasores) e blocos sem modelo ainda (`rms-control-unsupported`, com o tipo). Também são recusados sensor
fora de uma máquina da RMS, tensão de linha, integrador com limites, sinais vetoriais, laço algébrico sem integrador nem `tf`, polo na origem.
O que a rede da região já recusa (por exemplo, elétrico ligado à região e fora dela, `flow-boundary`) segue como antes.

## Verificação e limites
`node --test tests/sep-rms-control.test.mjs`: AVR proporcional e com integrador, regulador de velocidade com atraso de turbina em `tf`, Tustin × ode45,
partida sem transitório, recusas; `tests/sep-rms-script.test.mjs`: bloco script no AVR (mesma resposta que o ganho, com o atraso de um passo do acoplamento amostrado) e script com estado; `scripts/check-sep-rms-browser.mjs` desenha o AVR fora da região e roda no navegador com os dois métodos.
Limites: os demais blocos do FastSim rodam amostrados, com um passo de atraso (seção acima);
sem PSS dedicado (um PSS é um filtro `tf` sobre a velocidade somado à referência do AVR, e já cabe nos blocos acima); sem limitadores com anti-windup;
só a máquina `wfsm`.
