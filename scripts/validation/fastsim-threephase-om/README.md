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

Foram registradas 120 transições por execução. Comparando os históricos de 1 e 2 µs, os estados foram iguais e o maior desvio entre os instantes correspondentes foi 1.09e−19 s. Nenhuma amostra de tensão coincidiu com uma borda nos dois casos. O maior erro de ic ocorre em t = 0, diferença que pode refletir fugas do FastSim ausentes na referência idealizada. A proximidade não demonstra ausência de erros em outros pontos ou topologias.

## Limites

O ensaio compara a grade de saída; **não compara o limite esquerdo e direito nas 120 bordas**. Esses limites foram conferidos apenas no caso anterior de um braço. Não contempla rampa de velocidade, degrau de carga, modulantes variáveis, FOC em malha fechada, corrente cruzando zero no tempo morto, dinâmica térmica, perdas ou uma máquina física. A janela de 1 ms é curta: a pequena variação de velocidade não comprova o comportamento mecânico em transitórios longos.

## Desempenho aquecido em memória

Comparação exploratória do mesmo cenário de 1 ms, 120 transições, dt = 2 µs e 501 instantes de saída. FastSim em processo Node persistente, plano preparado uma vez, modo preditivo e eventos dt/256; OpenModelica compilado como FMU 2.0 de cossimulação em processo C persistente, CVODE adaptativo com tolerância 1e−10. O host da FMU reinicializa o modelo a cada execução, avança 500 intervalos de comunicação de 2 µs e lê em cada instante as mesmas oito grandezas: ia, ib, ic, va, vb, vc, torque e velocidade. Não há CSV dentro do intervalo cronometrado. A seleção das oito saídas reduz a gravação no FastSim às mesmas grandezas; o ensaio verifica igualdade numérica exata entre as curvas FastSim com e sem observação das transições.

A FMU usa expressões periódicas para as portas, derivadas da sequência medida do FastSim. O script verifica a periodicidade de todas as 120 bordas, com desvio máximo permitido de 1e−12 s; não usa a tabela longa no laço cronometrado. Compares após a cronometragem confirmam as 501 amostras e os limites de erro do ensaio principal.

Três rodadas alternadas; cada processo tem 20 simulações de aquecimento e 41 cronometradas. Medianas, Linux em ambiente compartilhado, Node 24.24.0, OpenModelica v1.28.0-dev.beta.1.23, GCC `-O2`:

| Rodada | FastSim: simular e coletar | OpenModelica FMU: reinicializar, simular e coletar |
|---|---:|---:|
| 1 | 3.29 ms | 1.63 ms |
| 2 | 3.36 ms | 1.63 ms |
| 3 | 3.44 ms | 1.55 ms |

A preparação do plano FastSim foi medida uma vez por processo (aproximadamente 6.8–7.1 ms), fora da tabela. A compilação da FMU também fica fora. O carregamento do Node e o carregamento da FMU estão fora dos tempos. A FMU inclui cerca de 0.03–0.04 ms de reset/inicialização em cada execução. A coleta em memória é incluída; a serialização CSV de conferência é feita depois e não é cronometrada. Médias e medianas de etapas diferentes não devem ser somadas como se fossem a mesma medição.

O maior erro em relação à FMU foi 6.67e−5 A nas correntes, 6.68e−7 V nas tensões de polo, 7.31e−8 N·m no torque e 2.72e−9 rad/s na velocidade. Esses desvios incluem diferenças dos modelos, não apenas erro dos integradores; modelos e condições estão descritos acima. O tempo observado da FMU foi menor neste ensaio, mas **não é uma comparação de trabalho idêntico**: o FastSim executa o modelo genérico, avalia PWM e localiza seus eventos, além da lógica interna de chaves e perdas; a FMU nativa usa equações simplificadas e expressões periódicas com instantes conhecidos, sem reproduzir toda essa lógica e sem as fugas finitas. O host C faz 500 chamadas FMI de avanço e leitura, e o FastSim executa o laço internamente em JS. Não foi executado no navegador; não extrapolar esses números ao inversor FOC completo, outras topologias ou sistemas maiores.

Reprodução: instalar `omc`, CMake, GCC/G++, Make, zip, Node e Python; definir `OPENMODELICAHOME` e as bibliotecas de execução, conforme a instalação; rodar `python3 scripts/validation/fastsim-threephase-om/benchmark.py`. O script executa a comparação de portas para gerar a referência, verifica sua periodicidade, constrói uma FMU com `--fmiFlags=s:cvode`, valida as referências FMI das variáveis, compila o host C, executa três rodadas alternadas, valida a grade e a precisão. Os artefatos temporários e os valores por rodada são impressos. A identificação FMI deve ser revista se uma mudança do OpenModelica alterar a numeração das variáveis; o script falha explicitamente em vez de medir sinais incorretos.
