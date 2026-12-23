# Fluxo de potência a partir da Região SEP desenhada (Etapas D e E)

Uma Região SEP no modo estacionário, com a análise de fluxo de potência, é resolvida em sequência positiva, ABC ou 012 pelo tipo de simulação
**Ponto de operação** do FastSim. O fluxo usa os mesmos componentes e os mesmos dados físicos da simulação temporal; não há segundo desenho nem parâmetros em duplicata.
Os resultados aparecem no painel "Fluxo de potência da região" e, se a região pedir, sobre o diagrama.

## Caminho do cálculo

| Passo | Módulo |
| --- | --- |
| Init e expressões avaliados como numa execução, sem compilar nem simular | `resolveComponents` em `assets/js/fastsim/runner.js` |
| Componentes achatados e região para rede, com diagnósticos | `regionFlowNetwork` em `assets/js/fastsim/sep-flow-network.js` |
| Circuito por fase, em ABC e 012 | `assets/js/fastsim/sep-flow-abc.js` e `solveNodalFlow` em `assets/js/power-systems/nodal-flow.js` |
| Bases, pu e Newton em sequência positiva | [adaptador](SEP-REGION-ADAPTER.md) e [fluxo](SEP-LOAD-FLOW.md) |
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
- **Pinos que o cálculo não lê** podem ficar sem ligação no ponto de operação: o eixo e o campo das máquinas, o ângulo `theta` da carga trifásica e o comando da chave com o estado escolhido. A simulação temporal ainda os exige.

| Componente | Modelo no fluxo |
| --- | --- |
| Rede equivalente | conforme "Papel no fluxo": fonte atrás da impedância de Thévenin (padrão, igual ao EMT), tensão fixa no terminal, ou PV com `Pg`, `Vset` e limites `Qmin` e `Qmax` |
| Fontes trifásicas de tensão | tensão fixa no terminal; a de seis pinos exige os três retornos no mesmo nó |
| Linha | π equivalente exato das `sections` células em sequência positiva; com matriz não transposta, usa a sequência positiva e avisa |
| Linha no modelo impedância | R + jX totais, também a posta num fio pela janela [Impedância da linha](SEP-REGION-CANVAS.md#impedância-da-linha-o-fio-agrupado); tudo zero une os dois lados numa só barra, como o fio, sem impedância artificial nem linha de resultado própria |
| Bancos R, L e C | derivação (Y ou Δ) ou série, com `rser` e `rpar` |
| Transformador trifásico | modelo T com 2 ou 3 enrolamentos, ligação, relógio, tap, magnetização e perdas no ferro |
| Carga de potência constante e ZIP | P, Q e as frações ZIP, com `V0`; por fase, soma as três e avisa se forem desiguais |
| Chave NA e NF, de 3 ou 4 polos | fechada: `Ron` por polo; aberta: não liga nada (a fuga de `Roff` é desprezada) e o trecho sem fonte depois dela fica sem tensão, com aviso. O estado vem do comando, se for uma constante, do estado inicial no comando próprio (`symbolStyle` = `timed`), ou de "Estado no fluxo de potência"; um comando que varia exige a escolha (`flow-switch-command`). Atrasos e abertura no zero não atuam. Polos em estados diferentes (comando vetorial constante) só em ABC e 012. Com só o neutro fechado, o contato une os neutros das duas redes; se um lado não tem tensão, o contato só vale ligado direto à terra, e outro caminho desse lado até a terra é recusado (`flow-switch-neutral`); em sequência positiva são três fases abertas. A chave de um polo vale no neutro ou no aterramento, em ABC e 012. A de dois polos e a comutadora não têm modelo |
| Máquinas de indução e síncronas (ímãs ou campo externo) | circuito equivalente em regime com a potência no eixo dada em "Potência no eixo no fluxo": o cálculo acha o escorregamento ou o ângulo de carga e a corrente. A de campo externo também pode controlar a tensão da barra. Ver [SEP-MACHINES.md](SEP-MACHINES.md) |
| Falta | ignorada, com aviso: o ponto de operação é o do circuito são. Para aplicá-la, use a análise [curto-circuito](SEP-SHORT-CIRCUIT.md) |

`Imax`, `Vmin` e `Slim` da carga atuam na simulação temporal. O fluxo resolve a carga sem eles e avisa quando a solução os ultrapassa.

## ABC e 012

As barras, ilhas e bases são as da seção anterior. O cálculo é feito por condutor: cada fase, neutro e ponto comum é um nó, e a terra é a referência. A escolha entre ABC e 012 só muda a apresentação.

- **Transformador:** cada enrolamento liga os mesmos nós da simulação temporal (`transformerBank`), com relógio, tap, três enrolamentos e núcleo acoplado (`lm0`). Δ e neutro isolado bloqueiam a sequência zero sem artifício.
- **Neutros:** aterrados, isolados ou ligados por um resistor, indutor ou capacitor monofásico. Uma parte sem caminho para a terra recebe a média das três tensões igual a zero; a corrente dessa referência é nula, então nada mais muda.
- **Linha:** matrizes 3×3 completas, também não transpostas, com o retorno `g` (ou a terra, com `grounding` = solid).
- **Elementos monofásicos:** `resistor`, `inductor` e `capacitor` entre fases, neutro e terra de uma mesma barra.
- **Retorno da rede equivalente e da falta:** pino `n`, ou a terra com `grounding` = `solid`.
- **Carga `cpl_ac3`:** em Y e em Δ por fase são três cargas monofásicas. Em Δ sem carga por fase, o modelo é o de potência trifásica total com corrente de sequência positiva;
  no EMT esse núcleo, com tensão desequilibrada, também produz uma pequena corrente de sequência negativa e harmônicos, que o fluxo não representa.
- **Rede equivalente:** Thévenin com `z0z1` e `xr0`, ou tensão fixa. PV não é aceito (`flow-pv-abc`).
- **Rede sem solução única** gera `flow-singular`.

O método é Newton ou, em redes radiais, a [varredura](SEP-RADIAL-SWEEP.md). O Newton impõe a lei das correntes em cada nó, com Jacobiano analítico. Parte da solução linear com as cargas como impedâncias.

## Resultados

- **Tensão** de linha RMS e ângulo relativo à fonte de referência da ilha. Em pu, usa a base da zona declarada na região ou, sem ela, a nominal calculada.
- **Potência** positiva entra no elemento; nas fontes, a tabela mostra a potência entregue. No diagrama, a seta dá o sentido da potência ativa (da reativa, se a ativa é nula).
- **Por fase (ABC) ou por sequência (012):** tensões à referência em cada barra, |V2|/|V1|, e P, Q e I em cada terminal. No diagrama, a barra mostra as três tensões e o terminal a potência total.
- **Totais:** fontes = cargas e derivações + perdas nos ramos.
- **Sem convergência não há valores**, só o diagnóstico.
- **Tensão fora de 0,8 a 1,2 pu** gera aviso. É uma heurística, não um limite de norma.
- **Validade:** mudar a rede, um parâmetro elétrico ou um ajuste elétrico da região marca o resultado como desatualizado; desfazer a mudança o revalida. Posição, unidades e visibilidade só refazem os textos.
- Os rótulos desviam dos símbolos, dos textos e, quando cabe, dos fios. Não são salvos no modelo.

## Verificação

`tests/sep-flow-canvas.test.mjs`: solução analítica de duas barras; três alimentadores comparados com o EMT do mesmo desenho (módulo a 0,2 % e ângulo a 0,15°, incluindo Δ–Y, relógio 5 com tap e
linha π em três trechos); PV com limites, duas fontes, transformadores em paralelo, três enrolamentos, banco série, carga ZIP, ilhas e cada diagnóstico.
`tests/sep-flow-canvas-abc.test.mjs`: caso equilibrado igual ao de sequência positiva; oito circuitos desequilibrados comparados fase a fase com o EMT (0,2 % e 0,15°), com Δ–Y, neutro por resistor,
núcleo acoplado, terciário em Δ e linha não transposta; cargas por fase em Y e Δ (0,05 %) e com ZIP (0,6 %). No EMT as três fases da carga usam o mesmo θ, e o teste desconta esse desvio de ângulo, exceto no ZIP.
`node scripts/check-region-flow-browser.mjs --shots=<pasta>` confere a execução, os rótulos, o painel e a validade no navegador.

`tests/sep-flow-switch.test.mjs`: chave fechada, monopolar aberta e no neutro contra o EMT; aberta contra a rede sem ela; varredura, curto-circuito e cada diagnóstico.

## Limites atuais

Ramais de uma e duas fases: [SEP-LATERALS.md](SEP-LATERALS.md), só em ABC e 012. Sem PV em ABC e 012, sem despacho de várias fontes numa barra ou controle automático de tap. A matriz é densa.
