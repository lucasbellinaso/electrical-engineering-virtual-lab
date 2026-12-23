# Curto-circuito a partir da Região SEP desenhada

Uma Região SEP no modo estacionário, em ABC ou 012 e com a análise de curto-circuito, é resolvida pelo tipo de simulação **Ponto de operação**. A rede, as barras e os modelos são os do
[fluxo por condutor](SEP-FLOW-CANVAS.md); nada é desenhado ou parametrizado de novo. O resultado é o regime senoidal com a falta aplicada, sem componente contínua; com máquinas, o do primeiro instante.

## Método

1. **Pré-falta:** o fluxo de potência da região sem as faltas.
2. **Cargas:** cada parcela que consome vira a admitância i/v da solução pré-falta. A que gera (P < 0) mantém a corrente pré-falta, como um conversor controlado, e não conta como caminho para a terra.
   A máquina vira a tensão atrás da [impedância transitória](SEP-MACHINES.md#curto-circuito), fixa no valor pré-falta, e contribui para a falta mesmo quando consome.
3. **Faltas:** cada fase envolvida liga a barra ao nó de falta por Rf + jωLf, e esse nó vai ao pino `n` por Rg + jωLg nos tipos com terra. É a mesma ligação da simulação temporal (`faultBank`).
4. **Solução:** a rede linear completa é resolvida uma vez, com todas as faltas desenhadas ao mesmo tempo.
5. **Níveis por barra:** o equivalente de Thévenin 3×3 de cada barra (`nodalThevenin`), sem as faltas desenhadas, dá as correntes francas de cada tipo.

| Módulo | Papel |
| --- | --- |
| `assets/js/fastsim/sep-short-circuit.js` | cargas lineares, solução com faltas e níveis |
| `assets/js/fastsim/sep-flow-abc.js` | circuito por condutor, com os ramos das faltas |
| `assets/js/power-systems/nodal-flow.js` | solução nodal e Thévenin |
| `assets/js/fastsim/sep-flow.js` | resultado por barra, elemento, falta e nível |

## Resultados

- **Correntes nas faltas:** por fase ou por sequência, com ângulo, e a corrente de terra (soma das fases).
- **Níveis por barra:** Scc = √3·Vn·I3φ e a maior corrente de fase das faltas trifásica, fase-terra, bifásica e bifásica com terra; X1/R1 vem da impedância de sequência positiva. Valem mesmo sem falta desenhada. Num [ramal](SEP-LATERALS.md) só há os tipos possíveis com as fases presentes; os outros aparecem como "—".
- **Tensões:** com as faltas aplicadas, ao lado das pré-falta. No diagrama, a barra mostra as tensões e cada terminal a corrente de cada fase ou sequência.
- **Rede sem caminho para a terra:** a falta fase-terra tem corrente nula e as fases sãs sobem para a tensão de linha.
- **Barra presa a uma fonte ideal**, direto ou por elementos ideais: a corrente franca não tem limite e aparece como ∞. A fase-terra é finita se houver impedância no neutro e nula com o neutro isolado. Só uma impedância exatamente nula é ideal: uma pequena dá um nível finito. Há um limite numérico: uma impedância não nula menor que 10⁻⁹ da menor das linhas, transformadores, fontes e cargas da rede (na mesma tensão) é elevada a esse valor. Nenhuma dessas escalas usa a potência-base.

A potência-base só muda a unidade: os resultados em ohm, volt e ampère não dependem dela. Uma corrente de geração sem retorno, numa rede isolada, dá `flow-singular`.

`t_on`, `t_off` e o sinal de comando da falta não são lidos. O comando vetorial não tem tipo e é recusado (`flow-fault-vector`).

## Limites

Não é um cálculo por norma: não há fator de tensão c, corrente de pico nem corrente de interrupção da IEC 60909. A contribuição das máquinas é a inicial, sem o decaimento. Conversores não têm limite de
corrente. A carga vira impedância constante, enquanto na simulação temporal a de potência constante satura em `Imax` ou cede abaixo de `Vmin`. Sem equivalente PV. A chave vale com o mesmo estado do [fluxo](SEP-FLOW-CANVAS.md).

## Verificação

`tests/sep-short-circuit.test.mjs`: fórmulas de sequência e `faultCurrents`; falta desenhada igual ao nível da barra em cada tipo; ABC igual a 012; neutro isolado; cargas; e seis circuitos comparados com o
EMT do mesmo desenho, com erro fasorial abaixo de 0,3 % nas correntes de falta e nas tensões de todas as barras. `node scripts/check-region-flow-browser.mjs` confere a interface.
