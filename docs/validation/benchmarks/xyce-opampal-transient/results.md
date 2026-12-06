# Transiente do subcircuito OPAMPAL: EEVL × Xyce

O deck original público `MCNC_BJT_OPAMPAL/opampal.cir` da suíte
[`Xyce_Regression`](https://github.com/Xyce/Xyce_Regression/tree/790feb6459121f4202c81509a5d046bd95860348)
foi executado sem adaptação no XyceNF 7.10.0 e no EEVL. O circuito tem quatro
instâncias OPAMPAL em cascata e 148 BJTs Gummel–Poon. O deck e os binários Xyce
permanecem externos.

O índice compara a resposta EEVL interpolada nos instantes Xyce e é calculado
como `100 × (1 − RMSE/RMS_Xyce)`. É descritivo, não uma probabilidade nem prova
universal de equivalência.

| Tipo de teste | Sinal `.print` | Índice de similaridade |
|---|---|---:|
| Entrada senoidal | `v(301)+6` | 100,00% |
| Saída OPAMPAL 1 | `v(302)+6` | 99,81% |
| Saída OPAMPAL 2 | `v(304)+6` | 99,42% |
| Saída OPAMPAL 3 | `v(305)+6` | 99,21% |

O erro cresce ao longo das saídas em cascata; os índices não devem ser lidos
isoladamente como equivalência elétrica nem transferidos para outros circuitos.

Para reproduzir com o deck original e sua saída `.prn` local:

```sh
node scripts/compare-xyce-transient.mjs <opampal.cir> <opampal.cir.prn>
```
