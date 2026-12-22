# Fluxo de potência a partir da Região SEP desenhada (Etapa D)

Uma Região SEP no modo estacionário, com a análise de fluxo de potência e representação de sequência positiva, é resolvida pelo tipo de simulação
**Ponto de operação** do FastSim. O fluxo usa os mesmos componentes e os mesmos dados físicos da simulação temporal; não há segundo desenho nem parâmetros em duplicata.
Os resultados aparecem no painel "Fluxo de potência da região" e, se a região pedir, sobre o diagrama.

ABC e 012 a partir do desenho ainda não estão ligados (`flow-representation`); o motor puro já existe em [SEP-THREE-PHASE-FLOW.md](SEP-THREE-PHASE-FLOW.md).

## Caminho do cálculo

| Passo | Módulo |
| --- | --- |
| Init e expressões avaliados como numa execução, sem compilar nem simular | `resolveComponents` em `assets/js/fastsim/runner.js` |
| Componentes achatados e região para rede, com diagnósticos | `regionFlowNetwork` em `assets/js/fastsim/sep-flow-network.js` |
| Bases, pu e Newton | [adaptador](SEP-REGION-ADAPTER.md) e [fluxo](SEP-LOAD-FLOW.md) |
| Resultado em V, W, var e A, por barra e terminal | `solveRegionFlow` em `assets/js/fastsim/sep-flow.js` |
| Textos, tabelas, posição dos rótulos e validade | `assets/js/editor/region-flow-model.js` |
| Camada SVG e painel | `experiments/fast-sim/region-flow.js` |

O cálculo roda no Worker do FastSim (mensagem `flow`), uma vez para cada região de fluxo do desenho.

## Da figura para a rede

- **Barra:** o trio ordenado de redes (a, b, c) de um terminal trifásico. Amperímetros, wattímetros e medidores harmônicos em série unem os seus dois lados. O componente Barra só dá o nome.
- **Fases:** fase aberta, aterrada, em curto com outra ou em ordem diferente entre dois elementos da mesma barra é erro, com o componente apontado.
- **Ilhas:** cada parte ligada precisa de uma fonte que fixe o ângulo. A ilha sem fonte fica fora do cálculo, com aviso, e as barras dela aparecem sem valor. Várias fontes na mesma ilha são aceitas.
- **Bases:** `Sbase` é a da região; a tensão nominal parte da fonte de referência e segue as relações nominais. Num laço de relações diferentes, a diferença fica no tap do ramo.
- **Partida:** tensão nominal com a defasagem dos transformadores já somada.
- **Fronteira:** um componente de fora da região ligado a uma barra dela, ou um membro sem modelo de fluxo, é erro. Nada é ignorado em silêncio.

| Componente | Modelo no fluxo |
| --- | --- |
| Rede equivalente | conforme "Papel no fluxo": fonte atrás da impedância de Thévenin (padrão, igual ao EMT), tensão fixa no terminal, ou PV com `Pg`, `Vset` e limites `Qmin` e `Qmax` |
| Fontes trifásicas de tensão | tensão fixa no terminal; a de seis pinos exige os três retornos no mesmo nó |
| Linha | π equivalente exato das `sections` células em sequência positiva; com matriz não transposta, usa a sequência positiva e avisa |
| Bancos R, L e C | derivação (Y ou Δ) ou série, com `rser` e `rpar` |
| Transformador trifásico | modelo T com 2 ou 3 enrolamentos, ligação, relógio, tap, magnetização e perdas no ferro |
| Carga de potência constante e ZIP | P, Q e as frações ZIP, com `V0`; por fase, soma as três e avisa se forem desiguais |
| Falta | ignorada, com aviso: o ponto de operação é o do circuito são |

`Imax`, `Vmin` e `Slim` da carga atuam na simulação temporal. O fluxo resolve a carga sem eles e avisa quando a solução os ultrapassa.

## Resultados

- **Tensão** de linha RMS e ângulo relativo à fonte de referência da ilha. Em pu, usa a base da zona declarada na região ou, sem ela, a nominal calculada.
- **Potência** positiva entra no elemento; nas fontes, a tabela mostra a potência entregue. No diagrama, a seta dá o sentido da potência ativa (da reativa, se a ativa é nula).
- **Totais:** fontes = cargas e derivações + perdas nos ramos.
- **Sem convergência não há valores**, só o diagnóstico.
- **Tensão fora de 0,8 a 1,2 pu** gera aviso. É uma heurística, não um limite de norma.
- **Validade:** mudar a rede, um parâmetro elétrico ou um ajuste elétrico da região marca o resultado como desatualizado; desfazer a mudança o revalida. Posição, unidades e visibilidade só refazem os textos.
- Os rótulos desviam dos símbolos, dos textos e, quando cabe, dos fios. Não são salvos no modelo.

## Verificação

`tests/sep-flow-canvas.test.mjs`: solução analítica de duas barras; três alimentadores comparados com o EMT do mesmo desenho (módulo a 0,2 % e ângulo a 0,15°, incluindo Δ–Y, relógio 5 com tap e
linha π em três trechos); PV com limites, duas fontes, transformadores em paralelo, três enrolamentos, banco série, carga ZIP, ilhas e cada diagnóstico.
`node scripts/check-region-flow-browser.mjs --shots=<pasta>` confere a execução, os rótulos, o painel e a validade no navegador.

## Limites atuais

Só sequência positiva; sem curto-circuito, varredura radial, despacho de várias fontes numa barra ou controle automático de tap. A matriz é densa.
