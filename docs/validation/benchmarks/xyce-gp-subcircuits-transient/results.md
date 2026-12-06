# Transientes GP em subcircuitos: EEVL × Xyce

Comparação de dois decks públicos da suíte
[`Xyce_Regression`](https://github.com/Xyce/Xyce_Regression/tree/790feb6459121f4202c81509a5d046bd95860348),
executados localmente com XyceNF 7.10.0 e EEVL. Os decks e binários Xyce não
foram incorporados ao repositório. O RCA teve os cartões `.options` removidos
somente da cópia usada pelo EEVL; o Xyce executou o deck original.

O índice de similaridade compara os sinais EEVL interpolados nos instantes Xyce
e é definido como `100 × (1 − RMSE/RMS_Xyce)`. É um índice descritivo, não uma
prova universal de equivalência.

| Tipo de teste | Sinal | Índice de similaridade |
|---|---|---:|
| Latch BJT GP hierárquico | `V(1)`, `V(7)` | 99,999998% cada |
| Latch BJT GP hierárquico | `V(5)`, `V(2)` | 93,80%; 93,87% |
| Amplificador BJT GP (RCA) | `V(1)`, `V(16)`, `V(17)` | 99,78%; 99,87%; 99,86% |

As duas saídas do latch divergem materialmente; a causa não foi isolada, então
esse caso não confirma equivalência do circuito. O RCA mostrou alta similaridade
nos sinais medidos nesta configuração. Esses índices não se generalizam para
outros decks ou parâmetros.

## Limite MOS1 encontrado

O exemplo oficial CMOS `TIA/MINORDER/invert.cir` converge no Xyce, mas não pode
ser comparado diretamente com o subconjunto MOS1 do EEVL: usa efeito de corpo,
resistências série e capacitâncias de junção/overlap ainda não implementadas.
O `4049OSC` também requer inicialização `.tran ... NOOP`. Esses parâmetros não
foram removidos nem ignorados. Uma fixture reduzida própria foi comparada à
parte em [relatório MOS1](../xyce-mos1-transient/results.md).
