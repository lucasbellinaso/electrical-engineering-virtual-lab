# Ramais monofásicos e bifásicos na Região SEP

Estado: implementado para EMT, fluxo de potência e curto-circuito (ABC e 012). Testes: `tests/sep-laterals.test.mjs`, `tests/fastsim-distribution-feeder.test.mjs` e
`scripts/check-sep-laterals-browser.mjs`. Exemplo: **Alimentador de distribuição com ramais monofásico e bifásico** (`experiments/fast-sim/examples/distribution-feeder.evlm`).

## 1. Uso

1. Ligue uma **Derivação de fases** (`phase_tap`, grupo Linhas da biblioteca SEP) a uma barra trifásica e escolha as fases do ramal (`phases`: A, B, C, AB, BC ou AC).
2. Do outro lado, use os mesmos componentes da rede trifásica. Um componente novo, ainda sem fios e com `phases = ABC`, adota as fases da porta a que é ligado. Um valor escolhido pela pessoa e um componente já
   ligado não mudam: portas com fases diferentes são recusadas. A **Barra** tem o parâmetro próprio `conductors` e não se adapta sozinha.
3. Para medir uma fase, use **Separar** com os condutores do ramal; com um condutor só, `n = 1`.
4. Use a representação ABC ou 012 no Ponto de operação. A simulação no tempo usa o mesmo desenho.

A fase é a do nome do pino e nunca é renumerada: um ramal da fase B tem só os pinos `b` e `b2`, e a porta `b.e#B`.

## 2. Componentes

| Componente | Com `phases` ≠ ABC |
| --- | --- |
| `phase_tap` | `P` = ABC e `Q` = as fases do ramal, ligadas pelo nome. Sem impedância: a mesma barra no fluxo, uma fonte de 0 V por fase no EMT |
| `line` | só os condutores presentes (seção 3); vale para `pi`, `series` e `impedance` |
| `switch`, `switch_nc` | com 3 ou 4 polos: um polo por fase presente (e o do neutro) |
| `resistor3ph`, `inductor3ph`, `capacitor3ph` | uma fase: um elemento fase–`n`; duas em Δ: um elemento entre elas; `Pn`/`Qn` são o total das presentes |
| `cpl_ac3` | cargas monofásicas: uma por fase em Y; uma entre as duas fases em Δ; P e Q são o total, ou por carga com `perphase` |
| `fault` | `abc` e `abcg` = todas as fases do ramal; os outros tipos exigem as fases que nomeiam; com uma fase só, a falta exige terra |
| `transformer3ph` | `phases` diz quais **unidades** existem (seção 4) |

`phases = ABC` é o padrão e não muda nada: os desenhos anteriores mantêm portas, texto e resultados.

## 3. Linha

Os dados continuam os da linha de três condutores (sequência ou matrizes por km). Um condutor ausente não tem corrente nem carga:

- **R e L:** ficam as linhas e colunas das fases presentes. Com `i_c = 0`, a queda em a e b não depende da linha e da coluna c.
- **C:** a condição é carga nula no condutor ausente, não tensão nula. Com `q = C·v` e `P = C⁻¹`, `v = P·q`; para `q_c = 0` valem só as linhas e colunas presentes de `P`, então `C_ramal = (P_presentes)⁻¹`. Isso é diferente
  de cortar `C`, que daria o condutor ausente aterrado.

Uma linha só com condutores próprios de outra geometria deve ter as suas próprias matrizes; a redução supõe a geometria da linha trifásica com o condutor retirado do circuito.

## 4. Transformador

A unidade A liga, em cada lado, a fase A ao neutro (Y) ou A a B (Δ); a unidade B, B ao neutro ou B a C; a unidade C, C ao neutro ou C a A. Com `clock`, os terminais são os que o relógio define. O conjunto de cada
porta é o das fases que as unidades presentes tocam:

| `phases` | Ligação | Primário | Secundário |
| --- | --- | --- | --- |
| A | Y–Y | A | A |
| A | Δ–Y | AB | A |
| AB | Y–Δ | AB | ABC (estrela aberta–triângulo aberto) |
| AB | Δ–Δ | ABC | ABC (triângulo aberto, V–V) |

Na forma de placa, `Snom` é a soma das unidades presentes: cada uma tem `Snom/3`, `Snom/2` ou `Snom`. O núcleo comum (`lm0`) exige as três e é ignorado num ramal.

## 5. Fluxo de potência e curto-circuito

- O motor é o mesmo de ABC ([SEP-THREE-PHASE-FLOW.md](SEP-THREE-PHASE-FLOW.md)), com Newton ou varredura radial ([SEP-RADIAL-SWEEP.md](SEP-RADIAL-SWEEP.md)). Cada barra tem só as redes das fases que existem nela; nada é resolvido
  nem preenchido para as ausentes. Barras parciais que compartilham uma rede são a mesma barra.
- Na varredura, elementos paralelos sem fase em comum (três ramais monofásicos entre as mesmas barras) não formam malha.
- **Resultados:** cada fase ausente é `null` em `phases` e não aparece nas tabelas. `sequence` e `unbalance` são `null` quando falta uma fase, então em 012 essas barras mostram as fases. O `V` da barra é √3 vezes o módulo
  da média das fases presentes, cada uma levada à fase a (com as três, é a sequência positiva): compara-se com a tensão nominal de linha.
- **Curto-circuito:** os níveis por barra são os dos tipos de falta possíveis nela; os outros aparecem como "—". `Z1` e Scc exigem as três fases.
- **Sequência positiva:** recusada com `flow-lateral`. Uma falta com fase ausente ou sem retorno: `flow-fault-phases`.

## 6. EMT

A expansão em elementos é a de antes, só com as fases presentes. Dois erros antigos apareceram com o exemplo e foram corrigidos: o transformador em dados de placa sem corrente de excitação (`i0pct = 0`) era recusado no EMT, e a carga
`cpl_ac3` não aceitava P e Q escritos como parâmetros do modelo em Y, por fase ou com ângulo próprio.

## 7. Conferência

| Caso | Referência | Tolerância no teste |
| --- | --- | --- |
| Matrizes da linha | linha de três condutores com corrente e carga nulas nos ausentes, resolvida à parte | 10⁻¹² |
| Pinos | motor, desenho por fase e unifilar em todos os conjuntos de fases | iguais |
| Bancos e placa | potência à tensão nominal; três unidades de 25 kVA contra um banco de 75 kVA | 10⁻¹² |
| Ramal com impedância constante | divisor de tensão analítico | 10⁻⁹ na tensão |
| Alimentador com ramais AB e C, Newton e varredura | o mesmo circuito em EMT | 0,2 % e 0,15° |
| Unidade Δ–Y e estrela aberta–triângulo aberto | o mesmo circuito em EMT | 0,2 % e 0,15° |
| Curto-circuito num ramal | V/Z escrito à mão, para fase-terra e bifásica | 10⁻⁷ |
| 40 redes sorteadas com um ramal (A, B, C, AB, BC ou AC) e cargas de potência constante | solução nodal independente em Python, por ponto fixo nas correntes | conferência avulsa, fora da suíte: 6·10⁻¹¹ na tensão |
| Exemplo do alimentador | o próprio exemplo no tempo | 0,3 % |

## 8. Limites

- Fontes, rede equivalente e máquinas só existem com as três fases. Não há PV em ABC e 012.
- Entre barras, no fluxo, use os componentes trifásicos com `phases`: `resistor`, `inductor`, `capacitor` e chave de um ou dois polos em série entre barras não têm modelo. O `transformer` e o `cpl_ac1` também não.
- O condutor de neutro da linha é opcional ([SEP-NEUTRAL.md](SEP-NEUTRAL.md)). Ele tem pinos próprios: os conjuntos agrupados `ABCN` e `AN` não são usados nos componentes.
- Regulador de tensão: [SEP-VOLTAGE-REGULATOR.md](SEP-VOLTAGE-REGULATOR.md). Geração distribuída com controle ainda não tem modelo.
