# Inversor trifásico e máquina de indução: portas comuns

Continuação exploratória F5 da auditoria [#316](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/316): uma ponte trifásica alimenta uma máquina de indução. O FastSim gera PWM e exporta os estados aplicados às seis chaves; o OpenModelica recebe **essa mesma sequência de portas**, incluindo instantes dentro do passo. Comparam-se correntes, tensões de fase, torque e velocidade nas amostras coincidentes, sem interpolar através das comutações.

## Reprodução

Necessários Node.js, Python 3, OpenModelica (`omc`), GCC, G++ e Make; configurar PATH, `OPENMODELICAHOME` e bibliotecas de acordo com a instalação. O ensaio externo é opcional e não integra a CI de todas as PRs.

```sh
python3 scripts/validation/fastsim-threephase-om/compare.py 2
python3 scripts/validation/fastsim-threephase-om/compare.py 1
```

O argumento é o passo em µs. O programa cria arquivos em diretório temporário e informa seu caminho. Compila o modelo OpenModelica gerado a partir do histórico das portas, confere as 120 transições e a exclusão mútua por braço, verifica se existem todas as amostras da grade e imprime erro máximo, tempo correspondente, RMS e contagem. Se uma tensão for solicitada exatamente em uma borda, ela é excluída da comparação da grade, pois os limites esquerdo e direito diferem; a contagem de exclusões é reportada.

## Modelo e hipóteses

- 100 V de barramento; seis `IGBTD` com Ron = 0.01 Ω, Roff = 1e9 Ω e diodo antiparalelo Vf = 0.7 V. Como na implementação FastSim, a chave ligada conduz com Ron nos dois sentidos.
- PWM triangular 10 kHz, fase 90°, modulantes constantes −0.7, −0.3 e +0.7; tempo morto configurado 1 µs. Essas entradas são artificiais e permanecem constantes. Não há controle FOC ou variação de carga.
- Máquina: Rs = 1.405 Ω, Rr = 1.395 Ω, dispersões Ls = Lr = 0.005839 H, Lm = 0.1722 H, dois pares de polos, J = 0.0131 kg·m² e B = 0.003 N·m·s/rad. Fluxos iniciais nulos, velocidade inicial 152.367243699 rad/s (1455 rpm), torque de carga zero.
- Duração 1 ms, dez períodos de PWM. FastSim em acoplamento preditivo, eventos ligados, quantização dt/256 e passo mecânico igual ao elétrico. A referência OpenModelica usa tolerância 1e−10 e a mesma grade de saída.
- Na referência, cada perna é descrita por relações algébricas independentes em função do estado de porta e do sentido da corrente; no tempo morto a polaridade da corrente seleciona o diodo. Para manter o ensaio controlado, o seletor de polaridade usa `noEvent`. O programa verifica os pontos registrados da referência dentro de cada intervalo morto e em suas fronteiras, recusando o caso se detectar mudança de sinal; isso não é prova contínua de ausência de cruzamento. O resultado **não valida transições por zero**.
- A referência omite as fugas finitas Roff e as resistências paralelas de estabilização que o FastSim inclui nos indutores. São modelos próximos, não matematicamente idênticos. Também se desconsideram perdas térmicas e de comutação.

O Modelica obtém tensões de polo a partir das portas e da corrente e integra independentemente os fluxos de estator e rotor em αβ e a velocidade mecânica. As portas são determinadas pelo histórico do FastSim, portanto não é uma implementação independente do PWM. Não há amostragem de tensão para replay e não há interpolação linear dos pulsos.

## Critérios e resultados

Antes da execução foram estabelecidos limites exploratórios máximos por amostra: 0.03 A para cada corrente, 0.1 V para cada tensão de polo, 1e−3 N·m para torque e 1e−4 rad/s para velocidade. Esses limites servem apenas ao cenário descrito, não são requisitos gerais.

Os dois casos passaram. Na base `a3f7b8d358472719c0b776668ded3fe5c2724fe4` (o código dos motores permanece igual na main `988ac2380c578d37b34e6fedc1e989d7dc702bf5`), Node 24.24.0, OpenModelica v1.28.0-dev.beta.1.23, Linux:

| Passo FastSim | Amostras | Erro máximo ia / ib / ic (A) | Erro máximo va / vb / vc (V) | Máximo torque (N·m) | Máximo velocidade (rad/s) |
|---:|---:|---|---|---:|---:|
| 2 µs | 501 | 6.62e−5 / 3.80e−5 / 6.67e−5 | 6.63e−7 / 3.81e−7 / 6.68e−7 | 9.80e−8 | 4.33e−9 |
| 1 µs | 1001 | 6.62e−5 / 3.81e−5 / 6.67e−5 | 6.63e−7 / 3.82e−7 / 6.68e−7 | 8.18e−8 | 4.12e−9 |

Foram registradas 120 transições por execução. Comparando os históricos de 1 e 2 µs, os estados foram iguais e o maior desvio entre os instantes correspondentes foi 1.09e−19 s. Nenhuma amostra de tensão coincidiu com uma borda nos dois casos. O maior erro de ic ocorre em t = 0, quando a corrente de fuga presente no FastSim não é representada no modelo idealizado. A proximidade não demonstra ausência de erros em outros pontos ou topologias.

## Limites

O ensaio compara a grade de saída; **não compara o limite esquerdo e direito nas 120 bordas**. Esses limites foram conferidos apenas no caso anterior de um braço. Não contempla rampa de velocidade, degrau de carga, modulantes variáveis, FOC em malha fechada, corrente cruzando zero no tempo morto, dinâmica térmica, perdas ou uma máquina física. A janela de 1 ms é curta: a pequena variação de velocidade não comprova o comportamento mecânico em transitórios longos.
