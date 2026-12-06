# Inversor MOS1 em subcircuito: EEVL × Xyce

Fixture própria com topologia inspirada no caso
[`TIA/MINORDER/invert.cir`](https://github.com/Xyce/Xyce_Regression/blob/790feb6459121f4202c81509a5d046bd95860348/Netlists/TIA/MINORDER/invert.cir).
Usa o subconjunto MOS1 já implementado pelo EEVL (`VTO`, `KP`, `LAMBDA`, `L/W`)
e capacitâncias de gate nulas. A fixture está em
[`mos1-cmos-inverter.cir`](mos1-cmos-inverter.cir); o caso não é o modelo CD4012
completo da regressão.

Índice de similaridade: `100 × (1 − RMSE/RMS_Xyce)`, nos instantes de saída do
Xyce. É descritivo e não prova equivalência geral.

| Tipo de teste | Sinal | Índice de similaridade |
|---|---|---:|
| Inversor CMOS MOS1 em subcircuito | `V(IN)` | 99,999992% |
| Inversor CMOS MOS1 em subcircuito | `V(OUT)` | 97,17% |

Os dois motores convergiram e a entrada coincide. A saída retorna praticamente
ao mesmo valor final, mas diverge durante as transições; esse resultado é
diagnóstico e não valida equivalência transitória do modelo MOS.

## Extensão para os decks MOS1 completos

O CD4012 oficial requer corpo, resistências série e capacitâncias de
junção/overlap. O oscilador `4049OSC` também precisa de inicialização sem ponto
de operação (`NOOP`). O EEVL ainda não implementa esses recursos; aceitá-los no
parser ou removê-los do deck alteraria a comparação.

Reprodução: execute Xyce 7.10.0 sobre a fixture e depois
`node scripts/compare-xyce-transient.mjs <fixture.cir> <fixture.cir.prn>` na
raiz do repositório.
