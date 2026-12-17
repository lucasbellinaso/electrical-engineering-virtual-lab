# Validação F4: comandos PWM e tempo morto

Ensaio reproduzível da primeira parte de F4 do roteiro da auditoria [#316](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/316). Compara as transições efetivamente aplicadas às chaves no FastSim com instantes calculados pela expressão independente de uma portadora triangular. Verifica um e três braços, transições simultâneas e quantização dos eventos.

```sh
node scripts/validation/fastsim-pwm-gates/check.mjs
```

Requer Node.js. O comando executa seis configurações e retorna uma linha JSON por configuração. As verificações falham com erro e código de saída diferente de zero se uma transição, estado, limite de tempo ou exclusão mútua estiver incorreto.

## Modelo e referência

A portadora simétrica varia de −1 a +1 em 100 µs (10 kHz), começa em −1 e sobe até +1 em 50 µs. Os modulantes são constantes: −0.5, 0 e 0.5 para os três braços. Um caso adicional usa 0 nos três braços, provocando comutações simultâneas entre fases. Os comandos são complementares e usam tempo morto de 1 µs. Cada saída comanda uma chave e uma carga resistiva independentes: isso permite observar o comando de cada chave sem curto-circuitar a fonte. **Não há ponte de potência, diodos ou motor neste ensaio.**

Para cada período, com modulante m, a borda de descida do comando superior está em `T (m + 1) / 4`, e a de descida do comando inferior em `T − T (m + 1) / 4`; o acionamento do complementar ocorre 1 µs depois da respectiva descida. Em t = 0 o superior inicia ligado e o inferior desligado. A referência é calculada diretamente dessas expressões, sem usar os cálculos de eventos do FastSim.

A opção `analysisSwitch` das chaves registra os estados das chaves e os tempos efetivos de transição; a grade normal de gravação não é usada para inferir bordas. A resolução de eventos é definida manualmente como dt/64 ou dt/256. Em dt = 37 µs, o período de 100 µs não é múltiplo inteiro do passo. Uma execução adicional usa dt = 10 µs. A duração solicitada é 999 µs; a duração efetiva depende da grade do motor e é reportada no JSON.

## Critérios

Definidos antes das execuções: para cada uma das seis saídas, exigir contagem e ordem corretas das bordas e erro de instante de no máximo metade da resolução dt/divisões, mais 1 ps de margem numérica. O atraso medido entre o desligamento e o acionamento complementar deve diferir de 1 µs por no máximo uma resolução de evento, mais 1 ps. As duas chaves do mesmo braço nunca podem estar comandadas simultaneamente. Esses critérios verificam a quantização esperada; **não garantem que o tempo morto efetivo seja pelo menos 1 µs**.

## Resultados

Base `a3f7b8d358472719c0b776668ded3fe5c2724fe4`, Node 24.24.0, Linux. Todos os critérios acima passaram.

| Braços | dt | Divisões | Eventos | Maior erro de borda | Menor tempo morto observado | Maior desvio do tempo morto |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 37 µs | 64 | 40 | 281.25 ns | 0.578125 µs | 421.875 ns |
| 1 | 37 µs | 256 | 40 | 70.3125 ns | 0.8671875 µs | 132.8125 ns |
| 3 | 37 µs | 64 | 120 | 281.25 ns | 0.578125 µs | 421.875 ns |
| 3 | 37 µs | 256 | 120 | 70.3125 ns | 0.8671875 µs | 132.8125 ns |
| 3 | 10 µs | 256 | 120 | 15.625 ns | 1.015625 µs | 15.625 ns |
| 3, bordas simultâneas | 37 µs | 256 | 120 | 70.3125 ns | 0.8671875 µs | 132.8125 ns |

O arredondamento dos instantes pode reduzir o tempo morto efetivo abaixo do valor configurado; o caso dt/64 chegou a cerca de 58% de 1 µs. Essa diferença é consistente com o limite de quantização adotado, mas pode ser relevante para simulações sensíveis a tempo morto. O teste **não prova** que o valor configurado seja preservado como limite inferior. Os números dependem dos parâmetros e da fase das bordas; não são limites universais para outras condições.

## Limitações e continuidade

Este ensaio verifica sinais de comando das chaves, não condução real nem simultaneidade de corrente: os estados de diodo e o caminho de corrente não são exercitados. Também não cobre modulantes variáveis, tempo morto próximo ao período de pulso, condições de fronteira de 0%/100%, nem a equivalência de chaves reais. A continuação de F4 deve separar comando de condução pelos diodos em um braço de potência; F5 exige aplicar os mesmos instantes de porta ao inversor/motor no OpenModelica e comparar as formas de onda em ambos os lados das bordas.
