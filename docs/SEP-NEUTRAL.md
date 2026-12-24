# Condutor de neutro na linha da Região SEP

Estado: implementado para EMT, fluxo de potência e curto-circuito (ABC e 012). Testes: `tests/sep-neutral.test.mjs`. O parâmetro `neutral` da linha (`line`) tem três valores:

| `neutral` | Linha | Dados |
| --- | --- | --- |
| `none` (padrão) | só as fases, como antes | qualquer entrada |
| `wire` | quarto condutor acoplado às fases, com os pinos `pn` e `qn` (`Pn` e `Qn` no unifilar) | matrizes 4×4 por km (ordem A, B, C, neutro) ou condutores e solo |
| `grounded` | neutro multiaterrado, em potencial de terra em toda a linha, reduzido nas fases, sem pinos | condutores e solo |

## 1. Uso

- Ligue `Pn` e `Qn` ao neutro de cada barra: os neutros das cargas em Y, dos transformadores e as hastes de aterramento, que são resistores à terra. A corrente de retorno se divide entre o neutro e o solo.
- A tensão de cada neutro aparece na tabela **Neutros** do fluxo, e a corrente do condutor, na linha `n` da tabela de terminais ([SEP-MRT.md](SEP-MRT.md), seção 3).
- Vale também num ramal: `phases = A` com neutro é uma linha de dois condutores. Com uma fase só, `xn` é a distância horizontal até ela.
- Com `wire`, a referência das capacitâncias é a terra, por dentro: não há pino `g`.
- Um neutro sem nenhum caminho à terra deixa a rede sem referência. O fluxo acusa a rede singular.

## 2. Modelo

Os condutores e o solo dão as matrizes primitivas 4×4, com o neutro na última linha e coluna (`assets/js/editor/line-geometry.js`). Um ramal usa as linhas e colunas das fases presentes e a do neutro.

- **`wire`:** a matriz inteira entra na rede. No EMT é mais um ramo acoplado em cada célula π; no fluxo, mais um nó em cada ponta.
- **`grounded`:** `Z = Zff − Zfn·Znn⁻¹·Znf` na frequência `fg`, de onde saem R e L; `C` são as linhas das fases, porque a tensão do neutro é nula. É o mesmo que `wire` com as duas pontas na terra, num modelo sem capacitância ou de uma célula π.
- **Sequência positiva:** a linha usa só as fases, porque a soma das correntes é nula.

Valores de sequência não descrevem o neutro: `wire` com `input` = sequence é recusado, e `grounded` com matrizes também, porque elas já podem ser informadas reduzidas.

## 3. Conferência

| Caso | Referência | Tolerância no teste |
| --- | --- | --- |
| Matriz reduzida por Kron | valores publicados por Kersting, *Distribution System Modeling and Analysis* | 5·10⁻⁴ Ω/milha |
| Ramal fase–neutro, com neutro isolado na carga e com haste (Newton, varredura, 012) | malhas de fase e de neutro escritas à mão | 10⁻⁶ |
| `wire` aterrado nas duas pontas, carga desequilibrada | `grounded` | 10⁻⁹ |
| Curto fase–neutro e fase–terra | E/Z escrito à mão | 10⁻⁶ |
| Ramal bifásico com haste: tensões e correntes complexas, corrente na haste e perdas | malhas resolvidas à parte e `Σ I^H·R·I` | 10⁻⁶ |
| Neutro interrompido na fonte, carga desequilibrada (Newton e varredura) | sistema com `Ia + Ib + Ic = 0` resolvido à parte | 10⁻⁵ |
| Matrizes 4×4 assimétricas, não passivas ou não finitas | recusa, com o nome da matriz | exato |
| Ramal com haste e capacitâncias, uma e três células π | o mesmo circuito em EMT | 0,3 % |

## 4. Limites

- As hastes ficam nas pontas da linha: para aterrar no meio do vão, divida a linha ou use `grounded`.
- Chave de quatro polos e transformador já têm pinos de neutro. Os conjuntos agrupados com N (`ABCN`, `AN`) não são usados nesses componentes.
