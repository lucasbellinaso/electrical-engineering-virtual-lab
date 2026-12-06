# Comparação EEVL / Xyce: recursos recentes da main

Relatório resumido por tipo de teste. Não lista valores ponto a ponto. Os dados completos continuam em `waveforms.json.gz` para reprodução e auditoria. A campanha executou cinco aquecimentos e 30 amostras por candidato/caso.

Commit EEVL medido: c3ce30828c3648595d5df4cc78b183f26fc06e08
Ambiente Node/Xyce: {"node":"v26.13.1","v8":"14.6.202.34-node.40","os":"win32","release":"10.0.26300","arch":"x64","cpu":"Intel(R) Core(TM) Ultra 7 155H","date":"2026-12-05T20:51:02.090Z","xyce":"XyceNF Release 7.10.0","xyceExecutableSHA256":"e1f572cd2406bc04b8fbbddba85931346e6ab2b5f0750563848fcabecb10dfe1","eevlCommit":"c3ce30828c3648595d5df4cc78b183f26fc06e08","workingDiff":"M docs/VALIDATION.md\n M scripts/benchmarks/check-browser.mjs\n M scripts/benchmarks/run-xyce-linear.mjs\n M scripts/benchmarks/xyce-linear-browser.mjs\n M scripts/benchmarks/xyce-suite.mjs\n M tests/ai-connection-overview.test.mjs\n?? docs/validation/benchmarks/xyce-main-components/\n?? eevl-xyce-main-NB9wIa/\n?? eevl-xyce-main-d6Vshn/\n?? eevl-xyce-main-iIQ7nb/\n?? eevl-xyce-transformer-9vc3Jk/\n?? eevl-xyce-transformer-YcmnjM/\n?? eevl-xyce-transformer-ysEoYZ/\n?? scripts/benchmarks/archive-xyce-main-components.mjs\n?? scripts/benchmarks/xyce-main-components.mjs\n?? tests/xyce-main-components.test.mjs"}
Ambiente navegador: {"userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0","hardwareConcurrency":22,"date":"2026-12-05T20:51:17.163Z","note":"EEVL analytic validation in browser. Xyce executes externally in the Node harness."}

| Tipo de teste | Caso | Índice de similaridade EEVL/Xyce por sonda | Referência independente | Resultado |
|---|---|---|---|---|
| Transiente — transformador acoplado | transformer-transient | V(a): 99.95974%; V(s): 99.95973% | Lei de Faraday; razão de picos secundário/primário 2 (±0,05) | EEVL, Xyce e Edge aprovados |
| CC — chave controlada | switch-off | V(b): 100.00000%; I(V1): 100.00000% | Divisor resistivo analítico no estado firme | EEVL, Xyce e Edge aprovados |
| CC — chave controlada | switch-on | V(b): 100.00000%; I(V1): 100.00000% | Divisor resistivo analítico no estado firme | EEVL, Xyce e Edge aprovados |
| CC — expansão de .SUBCKT | subckt-divider | V(out): 100.00000%; I(V1): 100.00000% | Divisor resistivo analítico; saída 10/3 V | EEVL, Xyce e Edge aprovados |
| CC — amplificador BJT | bjt-common-emitter-bias | V(b): 100.00000%; V(c): 100.00000%; I(VCC): 100.00000% | Bisseção da corrente de base exponencial e reta de carga (Gummel–Poon nível 1) | EEVL, Xyce e Edge aprovados |
| Transiente — amplificador BJT | bjt-common-emitter-transient | V(b): 100.00000%; V(c): 99.99995%; I(VCC): 99.99993% | Ponto inicial: bisseção da reta de carga; trajetória comparada com Xyce | EEVL, Xyce e Edge aprovados |
| Transiente — amplificador BJT | bjt-common-emitter-transient-capacitive | V(b): 100.00000%; V(c): 99.99995%; I(VCC): 99.99993% | Ponto inicial: bisseção da reta de carga; trajetória comparada com Xyce | EEVL, Xyce e Edge aprovados |

O índice por sonda é `100 × max(0, 1 − Δmax / Amax)`, em que `Δmax` é a maior diferença absoluta EEVL/Xyce na grade comum e `Amax` é a maior magnitude da sonda entre as duas saídas. O índice é adimensional, limitado a 0–100%, e mede concordância relativa à escala do próprio sinal; não substitui o erro em unidades físicas nem a comparação com a referência independente. Se ambas as saídas forem exatamente zero, o índice é 100%.

## Casos e limites

- `transformer-transient`: K1 com L1=1 H, L2=4 H, k=0,9999, entrada senoidal de 1 kHz e duração de 5 ms. Xyce e EEVL foram comparados em grade temporal comum por interpolação linear. Referência independente: razão de picos secundário/primário 2 ± 0,05.
- `switch-off` e `switch-on`: chave de tensão em 0 V e 5 V. A adaptação Xyce usa VSWITCH com VON=2,6 V/VOFF=2,4 V; EEVL usa transição suave em VT=2,5 V/VH=0,1 V. Os estados firmes atendem à solução resistiva analítica; não se declara equivalência na região de transição nem em histerese dinâmica.
- `subckt-divider`: EEVL importa e expande X1 em elementos renomeados; Xyce recebe o `.SUBCKT` hierárquico. Saída analítica 10/3 V com resistores de 1 kΩ. A comparação valida a expansão de editor para esse subcircuito resistivo, não o parser SPICE geral.
- `bjt-common-emitter-bias`: ponto de operação de polarização fixa, BJT NPN Gummel–Poon nível 1, VAF/VAR elevados e alta injeção desativada. Xyce recebeu parâmetros explícitos de transporte/carga e temperatura escolhida para igualar Vt fixa EEVL. Referência independente por bisseção da equação exponencial da base e reta de carga. Valida apenas DC deste exemplo, não AC/transiente nem compatibilidade integral de modelos.
- `bjt-common-emitter-transient`: entrada senoidal de 1 kHz, acoplada à base por 10 µF; 5 ms de simulação. EEVL Ebers–Moll e Xyce GP nível 1 usam parâmetros de transporte equivalentes, Early/alta injeção inativos e CJE/CJC/TF/TR nulos. Compara transiente externo acoplado, não cargas intrínsecas do BJT. A condição inicial é conferida por bisseção independente da polarização DC.
- `bjt-common-emitter-transient-capacitive`: mesmo circuito e duracao, com CJE=2 pF, CJC=1 pF, TF=0,1 ns e TR=5 ns ativos em ambos os modelos. Xyce usa passo de saida de 10 us e as trajetorias sao comparadas em grade comum de 10 us. A referencia independente confere o ponto inicial DC. As leis de carga Ebers-Moll e Gummel-Poon nao sao identicas em geral; a comparacao cobre somente estes parametros e circuito.

Todos os sete casos convergiram em EEVL Node, Edge e Xyce. Os valores DC atenderam às referências analíticas e a simulação do transformador preservou a razão de espiras na tolerância definida. O Xyce foi usado como programa externo; nenhum código de dispositivo ou suíte de regressão foi incorporado. Consulte o manifesto para hashes de dados e fontes.

## Reprodução em PowerShell

Defina `XYCE` para o executável Xyce 7.10.0 local e `CHROME` para Microsoft Edge ou Chromium instalado. Os dois relatórios devem ser gerados antes de arquivar:

```powershell
$env:XYCE = 'C:/caminho/para/Xyce.exe'
$env:SAMPLES = 30
$env:WARMUPS = 5
node scripts/benchmarks/run-xyce-linear.mjs --main-components artifacts/xyce-main-components-node
$env:CHROME = 'C:/caminho/para/msedge.exe'
node scripts/benchmarks/check-browser.mjs --xyce-main-components artifacts/xyce-main-components-browser
node scripts/benchmarks/archive-xyce-main-components.mjs artifacts/xyce-main-components-node artifacts/xyce-main-components-browser docs/validation/benchmarks/xyce-main-components
```
