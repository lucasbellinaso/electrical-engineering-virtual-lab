# Fluxo de potência trifásico desequilibrado (ABC e 012) com cargas ZIP por fase

Estado: motor experimental puro, acessível por `runSepRegion` e pela ferramenta `fastsim.sep.run` da AI Connection. A Região SEP
desenhada usa o circuito por condutor de [SEP-FLOW-CANVAS.md](SEP-FLOW-CANVAS.md), com a mesma lei ZIP (`zipCurrent`). Complementa o [fluxo de sequência positiva](SEP-LOAD-FLOW.md) e usa a rede e as
convenções de [SEP-THREE-PHASE.md](SEP-THREE-PHASE.md).

`solveThreePhaseFlow(network, options)` em `assets/js/power-systems/three-phase-flow.js`.

## Contrato
Rede de `solveThreePhaseNetwork` (`{buses, branches, representation}`, matrizes 3×3 em pu), com o tipo em cada barra:
- `{id, type:'slack', voltage:[3]}`: três tensões ideais, na representação da rede (podem ser desequilibradas). Exige ao menos uma por ilha.
- `{id, type:'pq', loads?, shunt?}`: barra livre. Sem `loads`, injeção nula. Uma barra pode ter várias cargas, inclusive a slack.

Barras PV não são suportadas (o controle de tensão trifásico precisa de uma definição própria: por fase ou sequência positiva).

Carga `{id?, conn, p:[3], q:[3], zip?, v0?, zn?}`, **sempre por fase**, mesmo com a rede em 012:
- `conn`: `'Y'` (a, b, c para o neutro) ou `'delta'` (ab, bc, ca).
- `p`, `q`: potência de cada fase ou ramo, em pu da base **trifásica**. **Convenção passiva: positivo absorve**; geração é negativa.
  É o oposto de `p`, `q` do fluxo de sequência positiva, que são injeção líquida da barra.
- `zip: {p:[z,i,p], q:[z,i,p]}`: frações não negativas de soma 1; também aceita uma lista por fase (`p:[[z,i,p],[..],[..]]`). Omitido: potência constante.
- `v0`: tensão de referência do ZIP em pu da tensão de fase (padrão 1). Em Δ, a referência do ramo é √3·v0, como no `cpl_ac3` do FastSim.
- `zn` (só em Y): impedância do neutro à referência. Omitida ou 0: aterrado. `null`: isolado.

**Neutro isolado com potência constante é recusado.** Em Y isolado com P constante e tensões equilibradas, Σ 1/conj(Vk)² = 0: a tensão do
neutro não é determinada pelas equações. A carga precisa de uma parcela Z ou I em cada fase, ou usa-se Δ.

Opções: `tolerance` (1e-9, resíduo de corrente em pu), `maxIter` (50), `lineSearch` (true). Só Newton-Raphson.

Retorno `{converged, reason, iterations, history, residual, warnings, representation, buses, branches, loads}`:
- `buses`: tensão, injeção e potência na representação da rede, e `unbalance` = |V2|/|V1|.
- `branches`: correntes, potências nos terminais e perdas.
- `loads`: por fase, `voltage`, `current`, `power` (pu da base trifásica), `lineCurrent`, e em Y `neutralVoltage` e `neutralCurrent`. Sempre em ABC.
- Ramo sem tensão (por exemplo Va = Vb numa carga Δ): a parcela de impedância constante tem corrente zero; com parcela de corrente ou de potência constante, a corrente não é definida, e o fluxo devolve `converged:false` com a carga e o ramo em `reason`.
- `warnings`: `LOW_VOLTAGE` com a menor tensão de fase abaixo de 0,8 pu. Uma solução não convergente é devolvida com `converged:false` e não deve ser usada.

## Equações
Tensão v em pu da tensão de fase e corrente em pu da base trifásica: S = v·conj(i)/3, logo i = 3(P − jQ)/conj(v), com
P = P0·(zp·u² + ip·u + pp), Q = Q0·(zq·u² + iq·u + pq), u = |v|/v0 em Y e |v|/(√3·v0) em Δ.
O Newton impõe a lei das correntes em coordenadas retangulares: Y·V + Σ i(V) = 0 em cada fase livre e, para cada neutro não aterrado,
Vn/Zn − Σ i = 0. O Jacobiano é analítico, inclusive a derivada das potências com |v|. O ponto de partida é a solução em vazio, que já
contém as defasagens dos transformadores. Uma rede em 012 é convertida para ABC pela transformação completa das matrizes, resolvida e convertida de volta.

## Região (SI ou pu)
Em [SEP-REGION-ADAPTER.md](SEP-REGION-ADAPTER.md), `mode:'flow'` com `representation:'abc'` ou `'012'`. Cada barra PQ recebe `loads`, com
`p` (`W` ou `pu`) e `q` (`var` ou `pu`) de três valores, `V0` (`Vphase`, `Vline` ou `pu`), `zn` (`ohm` ou `pu`) e `zip`. Na região, `V0` em `Vline`
é a tensão de linha nominal da barra, em Y e em Δ.

## Limites
Rede densa; as barras de um ramal têm só as fases presentes ([SEP-LATERALS.md](SEP-LATERALS.md));
condutor de neutro na linha em [SEP-NEUTRAL.md](SEP-NEUTRAL.md); regulador de tensão em [SEP-VOLTAGE-REGULATOR.md](SEP-VOLTAGE-REGULATOR.md); sem PV, limites ou outros controles.

## Testes
`tests/sep-three-phase-flow.test.mjs`: equivalência com o fluxo de sequência positiva (Y, Δ, Y isolado, com e sem ZIP), solução analítica
monofásica de duas barras, ZIP e lei das correntes em cargas mistas, balanço de potência, ABC contra 012 com matriz acoplada e defasagem de 30°,
Jacobiano por diferenças finitas, conversão SI/pu, e o mesmo caso em EMT com `cpl_ac3` por fase em Y e em Δ (0,2 % na tensão, 2 % na corrente).
