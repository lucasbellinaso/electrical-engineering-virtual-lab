# Medições DC de Gummel–Poon no EEVL e no Xyce

O tempo do EEVL inclui o processamento da netlist em memória. O tempo do Xyce inclui a inicialização do processo e a leitura do CSV. O cálculo do p95 usa o método nearest-rank.

Ambiente Node: {"node":"v22.23.5","v8":"12.4.254.21-node.57","os":"win32","release":"10.0.26300","arch":"x64","cpu":"Intel(R) Core(TM) Ultra 7 155H","date":"2026-12-05T12:59:57.149Z","xyce":"XyceNF Release 7.10.0","xyceExecutableSHA256":"e1f572cd2406bc04b8fbbddba85931346e6ab2b5f0750563848fcabecb10dfe1","eevlCommit":"c5df05ab44aee106fbc1817ea712b4f6c76bfe09","workingDiff":"M .gitattributes\n M ROADMAP.md\n M assets/js/circuits/bjt-model.js\n M assets/js/circuits/device-charge.js\n M assets/js/circuits/nonlinear-ac.js\n M assets/js/circuits/nonlinear-dc.js\n M assets/js/circuits/nonlinear-netlist.js\n M assets/js/circuits/nonlinear-transient.js\n M assets/js/editor/domains/analog-sync.js\n M assets/js/editor/domains/analog-view.js\n M assets/js/editor/domains/analog.js\n M assets/js/script/runtime/registry-index.js\n M data/offline-manifest.json\n M docs/ANALOG-SPICE-PLAN.md\n M docs/API.md\n M docs/NONLINEAR-DC.md\n M docs/REUSE-AUDIT.md\n M docs/VISUAL-EDITOR.md\n M experiments/circuit-editor/locales.json\n M experiments/circuit-editor/simulation.js\n M scripts/benchmarks/archive-xyce-linear.mjs\n M scripts/benchmarks/check-browser.mjs\n M scripts/benchmarks/run-xyce-linear.mjs\n M scripts/benchmarks/xyce-linear-browser.mjs\n M scripts/benchmarks/xyce-suite.mjs\n M service-worker.js\n M tests/bjt-ebers-moll.test.mjs\n M tests/editor-netlist-sync.test.mjs\n?? docs/GUMMEL-POON.md\n?? scripts/benchmarks/xyce-gummel-poon.mjs\n?? tests/bjt-gummel-poon.test.mjs\n?? tests/editor-gummel-poon.test.mjs\n?? tests/gummel-poon-integration.test.mjs\n?? tests/xyce-gummel-poon.test.mjs"}

| Caso | Erro normalizado EEVL | Erro normalizado Xyce | Diferença em V | Diferença em A | EEVL mediana / p95 (ms) | Xyce mediana / p95 (ms) |
|---|---:|---:|---:|---:|---:|---:|
| xyce-gummel-poon/bjt-gp-op-npn | 1.585544e-7 | 2.668724e-8 | — | 1.517883e-18 | 0.5164 / 0.6259 | 23.7135 / 27.1245 |
| xyce-gummel-poon/bjt-gp-op-pnp | 1.585544e-7 | 2.668724e-8 | — | 1.517883e-18 | 0.4905 / 0.5473 | 25.3698 / 28.6681 |
| xyce-gummel-poon/bjt-gp-op-ebers-moll-limit | 1.393423e-7 | 0.000000e+0 | — | 6.505213e-19 | 0.4805 / 0.6003 | 24.5159 / 28.2525 |
| xyce-gummel-poon/bjt-gp-early-forward | 3.104636e-7 | 7.960666e-8 | — | 1.084202e-18 | 5.1148 / 8.6825 | 27.1059 / 30.4238 |
| xyce-gummel-poon/bjt-gp-early-reverse | 5.639969e-7 | 4.392770e-8 | — | 2.168404e-18 | 4.1709 / 9.5885 | 28.2552 / 32.0169 |
| xyce-gummel-poon/bjt-gp-injection-forward | 1.650213e-7 | 1.572939e-9 | — | 2.428613e-17 | 2.7241 / 4.9800 | 28.1775 / 43.6378 |
| xyce-gummel-poon/bjt-gp-injection-reverse | 3.075224e-7 | 2.251120e-8 | — | 9.367507e-17 | 3.0686 / 5.0148 | 29.5154 / 34.0849 |
| xyce-gummel-poon/bjt-gp-combined-saturation | 2.304638e-6 | 2.389032e-8 | — | 1.073360e-17 | 1.6579 / 2.3370 | 27.4265 / 30.0869 |
| xyce-gummel-poon/bjt-gp-op-collector-load | 4.992981e-5 | 1.984288e-8 | 4.050094e-13 | 5.397158e-16 | 0.4645 / 0.7732 | 25.8753 / 29.2546 |

O erro normalizado é o maior quociente entre o erro absoluto e o limite da respectiva sonda. Cada amostra exige valor de até 1 e atende ao limite de KCL. As diferenças em V e A são máximos na grade comum.

Ambiente navegador: {"os":"win32","release":"10.0.26300","arch":"x64","cpu":"Intel(R) Core(TM) Ultra 7 155H","logicalCpus":22,"totalMemory":16730685440,"eevlRevision":"c5df05ab44aee106fbc1817ea712b4f6c76bfe09","browser":{"protocolVersion":"1.3","product":"Edg/158.0.4370.61","revision":"@933a6f1fcbadb6aa7d2048f66b7228145e38e68d","userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0","jsVersion":"15.8.13.5"},"browserVersions":[{"brand":"Chromium","version":"158.0.8127.108"},{"brand":"Not.A/Brand","version":"24.0.0.0"},{"brand":"Microsoft Edge","version":"158.0.4370.61"}],"userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0","hardwareConcurrency":22,"date":"2026-12-05T13:00:07.519Z","note":"EEVL analytic validation in browser. Xyce executes externally in the Node harness."}

| Caso | Erro normalizado máximo | Mediana / p95 (ms) |
|---|---:|---:|
| xyce-gummel-poon-browser/bjt-gp-op-npn | 1.585544e-7 | 0.3775 / 0.8700 |
| xyce-gummel-poon-browser/bjt-gp-op-pnp | 1.585544e-7 | 0.3525 / 0.5450 |
| xyce-gummel-poon-browser/bjt-gp-op-ebers-moll-limit | 1.393423e-7 | 0.3075 / 0.4400 |
| xyce-gummel-poon-browser/bjt-gp-early-forward | 3.104636e-7 | 2.2525 / 3.4600 |
| xyce-gummel-poon-browser/bjt-gp-early-reverse | 5.639969e-7 | 3.3050 / 7.8700 |
| xyce-gummel-poon-browser/bjt-gp-injection-forward | 1.650213e-7 | 1.4225 / 3.7200 |
| xyce-gummel-poon-browser/bjt-gp-injection-reverse | 3.075224e-7 | 1.3325 / 1.9900 |
| xyce-gummel-poon-browser/bjt-gp-combined-saturation | 2.304638e-6 | 1.1225 / 1.9700 |
| xyce-gummel-poon-browser/bjt-gp-op-collector-load | 4.992981e-5 | 0.3025 / 0.6050 |
