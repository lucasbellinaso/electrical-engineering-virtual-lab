# Varredura radial no fluxo de potência

Uma Região SEP com a análise de fluxo de potência escolhe o método na propriedade **Método do fluxo de potência**: Newton-Raphson (padrão) ou varredura radial (backward/forward sweep).
Os dois resolvem as mesmas equações, com os mesmos modelos, bases e resíduo, em sequência positiva, ABC e 012 ([SEP-FLOW-CANVAS.md](SEP-FLOW-CANVAS.md)).

| Propriedade | EVLM | Padrão |
| --- | --- | --- |
| Método do fluxo de potência | `flow_method` = `newton` ou `sweep` | `newton` |
| Tolerância (pu da potência-base) | `flow_tolerance` | 1e-9 |
| Máximo de iterações | `flow_iterations` | 100 |

Tolerância e máximo só valem na varredura. O curto-circuito usa sempre Newton na condição pré-falta.

## Método

1. **Partida:** tensões da rede sem as cargas.
2. **Correntes** das cargas nas últimas tensões.
3. **Para trás,** do fim do alimentador até a fonte: o que está atrás de cada barra vira o seu equivalente de Norton.
4. **Para a frente,** da fonte ao fim: tensões das barras.
5. Repete de 2 até o resíduo ficar abaixo da tolerância.

A forma do livro-texto leva para trás só a corrente. Aqui vai também a admitância, calculada uma vez, porque ela não muda. Numa rede de linhas em série e cargas, as tensões de cada iteração
são as mesmas do livro-texto. Com a admitância, secundários em Δ, neutros isolados, capacitâncias e transformadores de três enrolamentos não precisam de caso especial.

No neutro isolado de uma carga só a carga fixa a tensão: entra na admitância a parte linear da corrente dela, y·(z + i/2) no modelo ZIP. Se todas são de potência constante, essa parte é nula e a
varredura para com `flow-sweep-singular`. É uma limitação do método, não uma prova de que a rede não tem solução.

Módulos: `assets/js/power-systems/radial-sweep.js` (varredura), usado por `load-flow.js` e `nodal-flow.js`; `findLoop` em `assets/js/fastsim/sep-flow-network.js` procura malhas.

## Restrições, verificadas antes de resolver

- **Malha ou elementos em paralelo:** `flow-sweep-loop`, com os elementos que a formam. A rede nunca é aberta automaticamente.
- **Rede equivalente PV:** `flow-sweep-pv`.
- **Sem convergência:** `flow-sweep-not-converged`, sem valores. A convergência é linear e piora com o carregamento; Newton alcança carregamentos maiores.

A matriz ainda é montada densa, então não se espera ganho de tempo em relação ao Newton.

Barras sem fonte, tensão fora da faixa e limites das cargas têm os mesmos avisos dos dois métodos. Uma chave aberta não fecha malha. Ramais de uma e duas fases entram por fase ([SEP-LATERALS.md](SEP-LATERALS.md)): elementos paralelos sem fase em comum não formam malha. Os reguladores de tensão mudam de posição entre duas soluções ([SEP-VOLTAGE-REGULATOR.md](SEP-VOLTAGE-REGULATOR.md)).

## Verificação

`tests/sep-radial-sweep.test.mjs`: igual ao Newton em alimentadores com relógio e tap, ZIP, geração, cargas por fase em Y e Δ, neutro por resistor e isolado, secundário em Δ, três enrolamentos, linha não
transposta e duas ilhas; iteração a iteração igual à varredura do livro-texto; malhas, limites e configuração da região.
