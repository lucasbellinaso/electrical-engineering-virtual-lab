# FastSim × Xcos: RL com PWM

Ensaio independente de uma planta de corrente simplificada, pertinente a acionamentos: `L di/dt = v − R i`, com `R = 1 Ω`, `L = 1 mH`, `i(0) = 0`, tensão ideal de 0/48 V, PWM de 10 kHz, razão 0,37 e 2 ms de duração. Não é um ensaio de FOC em malha fechada, nem de motor, inversor físico ou semicondutores.

O diagrama Xcos é montado em `rl-pwm.sce` com FROMWSB em retenção de ordem zero, CLR (`1000/(s+1000)`), CLOCK_c e TOWS_c. As arestas de entrada ocorrem em `k·100 µs` e `k·100 µs + 37 µs`. O solver contínuo usa as tolerâncias do diagrama `1e-10, 1e-10, 1e-12`, e saída a cada 1 µs. Uma solução analítica por trechos confirma a execução Xcos; erro máximo admissível 0,0001 A. O FastSim usa `createNetwork`, fonte ideal de tensão, resistor e indutor, com seu stepper ZOH. Cada entrada é mantida durante um passo; sua borda de desligamento é quantizada para o próximo passo. As comparações usam os mesmos 200 instantes de 0 a 1,99 ms, espaçados de 10 µs; máximo e RMS são diferenças de corrente, e `last` é a diferença com sinal no último instante comparado.

Reprodução a partir da raiz do repositório, com Scilab/Xcos instalado e Node disponível:

```sh
XCOS_OUTPUT=/tmp/eevl-xcos-rl.csv /caminho/scilab/bin/scilab-cli -nb -f scripts/validation/fastsim-xcos/rl-pwm.sce
node scripts/validation/fastsim-xcos/compare.mjs /tmp/eevl-xcos-rl.csv
rm /tmp/eevl-xcos-rl.csv
```

Medição em Linux, Scilab 2027.0.0 e Node v24.24.0:

| Comparação | Erro máximo (A) | RMS (A) | Última diferença (A) |
|---|---:|---:|---:|
| Xcos × analítico, 2000 amostras | 9,440888e-6 | — | — |
| FastSim dt = 10 µs × Xcos | 1,306446 | 0,8975540 | 1,242725 |
| FastSim dt = 5 µs × Xcos | 1,306446 | 0,8975540 | 1,242725 |
| FastSim dt = 2 µs × Xcos | 0,4350440 | 0,2988835 | 0,4138217 |
| FastSim dt = 1 µs × Xcos | 9,234696e-6 | 4,169623e-6 | −8,610639e-6 |

Pico da referência analítica amostrada: 15,842175 A. Em 10 e 5 µs a borda cai igualmente em 40 µs, em 2 µs cai em 38 µs, e em 1 µs coincide com 37 µs. Logo, a redução observada depende da posição da borda na grade e não comprova uma ordem geral de convergência; a diferença residual também inclui o erro numérico Xcos. Não se mediu desempenho nem foram cobertas outras condições de operação. O arquivo CSV é temporário e não integra o repositório.

## PWM e eventos do motor FastSim

Um segundo modelo usa `runModel` com os blocos FastSim `carrier`, `pwm`, duas chaves complementares e a mesma planta RL. A portadora triangular de 0 a 1 tem vale em 18,5 µs, modulante constante 0,37 e `g = (m > c)`. A fase é 293,4000000036°: adianta ambas as bordas nominais em 1 fs para evitar empate exato no comparador estrito. Os níveis de `g` são conferidos em **cada amostra** contra a janela [0, 37 µs) a cada período. O Xcos usa arestas em 0 e 37 µs sem esse deslocamento. As chaves têm Ron = 1 µΩ e Roff = 1 GΩ, enquanto a fonte Xcos é ideal; isso também contribui para o resíduo. Não há tempo morto.

A mesma referência Xcos e os mesmos 200 instantes são usados abaixo. `autoEventQuant=false`; as colunas 64 e 256 usam `switchingEvents=true` e `eventQuant=1/64` ou `1/256`. Cada execução com eventos registrou 80 eventos de porta (duas chaves por borda), confirmando que o modo foi ativado. Os números anteriores, obtidos diretamente com `createNetwork` e entrada PWM pré-amostrada, permanecem acima; a tabela seguinte compara o **mesmo modelo PWM com e sem eventos**.

| dt (µs) | Eventos | Erro máximo (A) | RMS (A) | Última diferença (A) |
|---:|---|---:|---:|---:|
| 10 | desligados | 1,306435 | 0,8975477 | 1,242713 |
| 10 | dt/64 | 0,01357438 | 0,009326823 | 0,01290666 |
| 10 | dt/256 | 0,003411365 | 0,002342731 | −0,003250684 |
| 5 | desligados | 1,306435 | 0,8975477 | 1,242713 |
| 5 | dt/64 | 0,01357438 | 0,009326823 | 0,01290666 |
| 5 | dt/256 | 0,003411365 | 0,002342731 | −0,003250684 |
| 2 | desligados | 0,4350333 | 0,2988775 | 0,4138108 |
| 2 | dt/64 | 0,00001944733 | 0,000009739248 | −0,00001926570 |
| 2 | dt/256 | 0,00001944733 | 0,000009739248 | −0,00001926570 |
| 1 | desligados | 0,00001944733 | 0,000009739248 | −0,00001926570 |
| 1 | dt/64 | 0,00001944733 | 0,000009739248 | −0,00001926570 |
| 1 | dt/256 | 0,00001944733 | 0,000009739248 | −0,00001926570 |

Em dt = 10 µs, o erro máximo cai cerca de 96 vezes com dt/64 e 383 vezes com dt/256. Em dt = 2 µs a borda de 37 µs coincide com a grade dt/64; em dt = 1 µs já coincide com o passo principal. Nesses casos, o resíduo é limitado pelas diferenças de solver e de modelo, e não permite inferir ganhos adicionais da quantização mais fina. Os resultados são específicos desta fase e razão cíclica; não garantem esse fator para outros pulsos ou sistemas.
