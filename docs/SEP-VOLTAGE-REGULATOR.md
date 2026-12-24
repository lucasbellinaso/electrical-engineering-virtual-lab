# Regulador de tensão da Região SEP

Estado: `voltage_regulator` implementado para fluxo de potência (sequência positiva, ABC e 012), curto-circuito e simulação no tempo. Código: `assets/js/fastsim/voltage-regulator.js`. Testes: `tests/sep-voltage-regulator.test.mjs`. Exemplo: `voltage-regulator`.

## 1. Modelo

Cada fase presente é um autotransformador ideal entre fase e ponto comum, com impedância série opcional (`Rs`, `Ls`) do lado da saída:

`Vout − Vn = a·(Vin − Vn) − (Rs + jωLs)·Iout`, `Iin = a·Iout`, `a = 1 + n·range/(100·steps)`

Por padrão são 16 degraus de 0,625 % para cada lado (±10 %). A diferença entre as correntes de entrada e de saída volta pelo ponto comum: o pino `N`, ou a terra com `grounding` = solid. O tap não muda a tensão nominal da barra.

## 2. Relé

O relé compara `|Vout − (Rldc + jXldc)·Iout|` com a tensão pedida, `Vset·Vn/√3`. Fora da banda (`band`, largura total) por `delay1`, muda uma posição, e as seguintes saem a cada `delay2`, até voltar à banda ou chegar ao fim do curso. Há um relé por fase ou um só, pela primeira fase presente (`gang`).

Ajustes de um relé com base secundária de 120 V, relação `Npt` do TP e corrente primária `Ip` do TC:

| Relé | Parâmetro |
| --- | --- |
| tensão ajustada `Vr` (V) | `Vset = Vr·Npt·√3/Vn` |
| largura de banda `B` (V) | `band = 100·B/Vr` |
| compensação `R'`, `X'` (V) | `Rldc = R'·Npt/Ip`, `Xldc = X'·Npt/Ip` |

| Estudo | O que o relé faz |
| --- | --- |
| Fluxo de potência | a sequência de operações é refeita, com um fluxo em regime entre duas delas, na ordem dos retardos (`settleTaps`). O resultado depende das posições de partida, como na rede real |
| Curto-circuito | parado: as posições são as da pré-falta |
| Simulação no tempo | mede os fasores num período deslizante. Cada fase troca de relação no zero da corrente de saída, ou meio período depois da ordem se não houver corrente. Depois de uma troca, a medida espera um período e meio |
| Dinâmica RMS | parado nas posições do fluxo |

Na simulação no tempo as posições são gravadas como `RV1.tapA`, `RV1.tapB` e `RV1.tapC`. Os retardos reais (30 s e 5 s) são longos para EMT: reduza `delay1` e `delay2`.

## 3. Conferência

| Caso | Referência | Tolerância no teste |
| --- | --- | --- |
| Posições fixas, com e sem impedância série | relação `a` e divisor escrito à mão | 10⁻⁵ (sem impedância), 10⁻⁹ |
| Automático por fase | a tensão está na banda e, com uma posição a menos, não está | exato |
| Compensação de queda igual à impedância da linha | tensão no fim da linha | 10⁻⁹ |
| Curto trifásico depois do regulador | `a·E/Z` | 10⁻⁴ |
| Exemplo `voltage-regulator` | varredura e relés escritos à parte, em Python | posições exatas; 10⁻⁶ pu |
| Sequência de operações no tempo | posições iguais às do fluxo e tensões | posições exatas; 0,2 % |
| No tempo: comando conjunto com carga desequilibrada, e dois em série com o mesmo retardo | posições iguais às do fluxo | exato |
| Instante de cada troca no tempo | corrente de saída no zero | 3 % do pico (um passo de 50 µs anda 1,9 %) |

## 4. Limites

- Só a ligação em estrela. As ligações em triângulo aberto e fechado não têm modelo.
- O relé regula sempre a saída `Q`, também com fluxo de potência inverso (sem modo bidirecional nem de cogeração).
- O comutador é ideal: sem reator de transição nem arco.
- Na simulação no tempo, uma tensão muito perto do limite da banda pode parar numa posição vizinha à do fluxo: com passo de 50 µs o erro da rede é da ordem de 0,3 %. Um passo menor reduz a diferença.
- Um regulador que não encontra posição de repouso (`flow-regulator-hunting`) é erro, sem resultado.
