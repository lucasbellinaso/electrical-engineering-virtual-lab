# Modelos TI de amplificadores operacionais

Validação local dos arquivos fornecidos pelo usuário em `Modelos Spice`. As
bibliotecas TI e os decks gerados permanecem fora do repositório: os arquivos
foram tratados como material proprietário e não foi identificada licença
permissiva que autorize redistribuí-los.

## Configuração

- Ambiente: Windows, Node.js 26.13.1; XyceNF 7.10.0, configurações padrão.
- EEVL: `b6c359f` mais as alterações locais desta branch; biblioteca
  original passada via `.include` e mapa `files` da API, sem editar o modelo.
- Macromodelos: `TLV9062` de `sbomag1e.zip` (SHA-256
  `d4b6f13433b2cd8e7fdfd945c32afb14e943266d7589d23dc6659a44f05afc95`) e
  `LMX58_LM2904` de `snom268c.zip` (SHA-256
  `d3b7b2089c35518ab9f0f05290cf7856297e2680a40b0a731640923203a6dcc2`).
- Ambos os ensaios usam alimentação de +5 V e 10 kΩ da saída ao terra. A entrada
  da varredura DC vai de 0,5 a 3,5 V em passos de 0,5 V. O transiente usa
  `PULSE(2 2.2 1u 0.1u 0.1u 4u 10u)` até 5 µs, com passo solicitado de 0,1 µs.
  Não foram impostos `.OPTIONS`, temperatura ou condição inicial.

## Resultados

| Modelo | Ensaio | Resultado EEVL vs. Xyce | Evidência |
|---|---|---|---|
| TLV9062 | Ponto de operação, entrada 2,5 V | EEVL: 2,500299934 V; diferença de aproximadamente 4 nV para o valor impresso pelo Xyce | Source stepping: 3.275 iterações; KCL máximo 56 nA; erro de restrição 4,44 fV |
| TLV9062 | Varredura DC, 7 pontos | 7/7 coincidem até o arredondamento de oito casas decimais do Xyce | Fonte entrada: 0,5–3,5 V; saída com carga de 10 kΩ |
| TLV9062 | Transiente, amostra em 5 µs | Diferença de saída de 29,96 µV; 73 passos aceitos, 4 rejeitados e nenhuma falha de Newton | EEVL: 2,200268239 V; Xyce: 2,20023828 V |
| LMX58_LM2904 | Ponto de operação e varredura DC | Não convergiu nos dois motores; 7/7 pontos da varredura falharam | Mesmo deck e carga usados no TLV9062; não conta como validação de saída |

O resultado do TLV9062 valida somente esses decks, parâmetros e condições. A
falha comum do LMx58 não prova equivalência: requer investigar outras condições
de polarização antes de qualquer conclusão. O `.tsc` TINA-TI da pasta é binário
e não foi convertido neste ensaio. Os pacotes Diodes AS2333 já têm relatório
separado em [diodes-vendor-models](../diodes-vendor-models/results.md).

## Limites de compatibilidade

O teste exigiu expressões comportamentais PSpice com `TABLE`, `ABS` e `SGN`,
interpolação linear com saturação nas extremidades, metadados de ruído `KF/AF`
em diodos e source stepping no ponto de operação. `KF/AF` são aceitos como
metadados; o EEVL ainda não calcula ruído. Os resultados usam somente o motor
de netlist/análise; a importação dessas macros extensas como diagrama editável
não foi validada.
