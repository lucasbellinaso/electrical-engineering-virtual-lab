# Transiente do subcircuito OPAMPAL: EEVL e Xyce

## Escopo

Execução do netlist original `opampal.cir` da suíte pública de regressão do
Xyce, sem adaptar seu conteúdo: quatro instâncias OPAMPAL em série, 148 BJTs
Gummel–Poon, resistências/capacitâncias internas, entrada senoidal e `.print`
de quatro saídas durante 1 ms. O deck externo não é distribuído neste
repositório. O expansor do EEVL achata as hierarquias; o solver retorna as
expressões `.print` calculadas a partir das tensões e correntes simuladas.

## Execução e ambiente

- Netlist: `Xyce_Regression/Netlists/MCNC_BJT_OPAMPAL/opampal.cir`, commit
  `790feb6459121f4202c81509a5d046bd95860348`; SHA-256
  `690904bc6bc2fc65367e1b13eed7625b647fa8d8131dff71687c558da2a9ca8b`.
- Referência: XyceNF 7.10.0 para Windows, executável local; SHA-256
  `e1f572cd2406bc04b8fbbddba85931346e6ab2b5f0750563848fcabecb10dfe1`.
- Xyce concluiu 1.001 pontos de saída entre 0 e 1 ms, sem passos transitórios
  falhos. O `.prn` usado foi gerado localmente; SHA-256
  `ace99b664c7db6f8b4de5fb58b70557425cac5abefbb7f1f3f3c0e4ab2105d51`.
- EEVL foi executado no Node.js pela entrada `runCircuitAnalysis({kind:'tran'})`,
  usando o netlist original. Convergiu até 1 ms em 5,21 s: 1.541 passos aceitos,
  126 rejeitados, zero falhas de Newton e 1.542 pontos adaptativos.
- O script reproduzível é
  [`scripts/compare-xyce-opampal.mjs`](../../../../scripts/compare-xyce-opampal.mjs).
  Execute `node scripts/compare-xyce-opampal.mjs <opampal.cir> <opampal.cir.prn>`
  na raiz. Ele não chama nem distribui o Xyce.

## Comparação

As quatro saídas foram interpoladas linearmente nos 1.001 instantes de saída do
Xyce. O índice de similaridade é `100 × (1 − RMSE/RMS_Xyce)`; também reportamos
correlação de Pearson e erro máximo absoluto. “Similaridade” é uma métrica
definida por este relatório, não uma probabilidade nem um critério universal de
equivalência.

| Traço `.print` | Similaridade | Correlação | RMSE | Erro máximo |
|---|---:|---:|---:|---:|
| `v(301)+6` | 99,9999998% | 1,000000 | 0,000000014 V | 0,000000047 V |
| `v(302)+6` | 99,8111% | 0,999995 | 0,01316 V | 0,04050 V |
| `v(304)+6` | 99,4216% | 0,999950 | 0,04030 V | 0,11816 V |
| `v(305)+6` | 99,2100% | 0,999904 | 0,05505 V | 0,25120 V |

A primeira expressão corresponde à entrada senoidal deslocada e confirma a
mesma interpretação de `.print` e da forma de onda. O erro se acumula nas três
saídas amplificadas em cascata; o maior erro máximo é 251 mV na última saída,
apesar da alta correlação. O índice de similaridade não substitui análise do
erro e não deve ser lido sozinho como prova de equivalência elétrica.

## O que foi validado e limites

O resultado confirma que EEVL expande e executa o deck original completo,
incluindo GP no transiente, `CJE`/`CJC`/`CJS`, `TF`/`TR`, `RC`/`RE`, a lei de
base-resistência GP com `IRB=0` e quatro sondas `.print`. A derivada de carga
cruzada e as derivadas de `RB(qb)` têm testes por diferenças finitas. Os
detalhes das equações e dos parâmetros explicitamente rejeitados estão em
[`GUMMEL-POON.md`](../../../GUMMEL-POON.md).

Esta é uma comparação de um deck e uma configuração, não uma afirmação de
compatibilidade integral SPICE. AC para GP, `IRB>0`, área, temperatura variável,
carga de difusão coletor-substrato e efeitos ativos de `XTB`/`EG`/`XTI`/`XCJC`/
`FC`/`XTF`/`VTF`/`ITF` permanecem fora do suporte. O arquivo do deck e os
binários do Xyce permanecem dados externos de validação e não são requisitos de
execução do EEVL.
