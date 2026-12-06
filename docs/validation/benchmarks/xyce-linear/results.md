# Medições lineares EEVL / Xyce

Gerado por `scripts/benchmarks/archive-xyce-linear.mjs`. Tempos em ms; p95 nearest-rank. Sem ranking de solvers: Xyce inclui processo e CSV.

Ambiente Node: {"node":"v26.13.1","v8":"14.6.202.34-node.40","os":"win32","release":"10.0.26300","arch":"x64","cpu":"Intel(R) Core(TM) Ultra 7 155H","date":"2026-12-05T10:53:54.784Z","xyce":"XyceNF Release 7.10.0","xyceExecutableSHA256":"e1f572cd2406bc04b8fbbddba85931346e6ab2b5f0750563848fcabecb10dfe1","eevlCommit":"10b167aefff645ec895eb05e0830023b0dfe2bdd","workingDiff":"M scripts/benchmarks/check-browser.mjs\n?? scripts/benchmarks/run-xyce-linear.mjs\n?? scripts/benchmarks/xyce-linear-browser.html\n?? scripts/benchmarks/xyce-linear-browser.mjs\n?? scripts/benchmarks/xyce-linear.mjs\n?? tests/xyce-linear-validation.test.mjs"}

| Caso | Erro analítico EEVL | Erro analítico Xyce | Diferença na grade comum | EEVL mediana / p95 (ms) | Xyce mediana / p95 (ms) |
|---|---:|---:|---:|---:|---:|
| xyce-linear/dc-divider | 0.000000e+0 | 0.000000e+0 | 0.000000e+0 | 0.2806 / 0.3752 | 22.4704 / 24.8033 |
| xyce-linear/dc-current-load | 0.000000e+0 | 0.000000e+0 | 0.000000e+0 | 0.2570 / 0.4050 | 22.4412 / 25.3698 |
| xyce-linear/ac-lowpass | 1.110223e-16 | 1.485221e-16 | 9.992007e-16 | 0.3648 / 0.4921 | 23.8361 / 26.7057 |
| xyce-linear/ac-highpass | 1.665335e-16 | 2.220446e-16 | 9.992007e-16 | 0.3776 / 0.6683 | 24.5018 / 27.9497 |
| xyce-linear/tran-rc | 1.350518e-7 | 4.505063e-9 | 1.349999e-7 | 4.1824 / 9.3666 | 525.5143 / 544.3170 |
| xyce-linear/tran-rl | 9.295316e-9 | 4.508635e-10 | 9.412474e-9 | 5.6662 / 10.3350 | 653.2870 / 671.5510 |
| xyce-linear/tran-rlc | 1.220587e-6 | 1.161483e-8 | 1.211076e-6 | 88.4391 / 132.0956 | 3124.1162 / 5084.6962 |

Erros absolutos são por componente real/imaginária; V ou A conforme a sonda. Não agregar unidades para inferir precisão física.
EEVL: erro verificado em todos os pontos internos. Xyce: pontos do CSV; transientes interpolados pelo próprio Xyce na grade comum.

Ambiente navegador: {"userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0","hardwareConcurrency":22,"date":"2026-12-05T10:57:01.538Z","note":"EEVL analytic validation in browser; Xyce executes externally in Node harness"}

| Caso | Erro analítico máximo | Mediana / p95 (ms) |
|---|---:|---:|
| xyce-linear-browser/dc-divider | 0.000000e+0 | 0.3775 / 0.7800 |
| xyce-linear-browser/dc-current-load | 0.000000e+0 | 0.3025 / 0.5750 |
| xyce-linear-browser/ac-lowpass | 1.110223e-16 | 0.4075 / 0.6000 |
| xyce-linear-browser/ac-highpass | 1.665335e-16 | 0.3725 / 0.6150 |
| xyce-linear-browser/tran-rc | 1.350518e-7 | 1.9825 / 3.6000 |
| xyce-linear-browser/tran-rl | 9.295316e-9 | 5.1450 / 7.7250 |
| xyce-linear-browser/tran-rlc | 1.220587e-6 | 49.4625 / 65.1800 |
