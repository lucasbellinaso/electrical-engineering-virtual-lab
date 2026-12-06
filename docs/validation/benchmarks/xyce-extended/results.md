# Medições de componentes e análises EEVL / Xyce

Gerado por `scripts/benchmarks/archive-xyce-linear.mjs`. Tempos em ms; p95 nearest-rank. Sem ranking de solvers: Xyce inclui processo e CSV.

Ambiente Node: {"node":"v26.13.1","v8":"14.6.202.34-node.40","os":"win32","release":"10.0.26300","arch":"x64","cpu":"Intel(R) Core(TM) Ultra 7 155H","date":"2026-12-05T11:37:24.840Z","xyce":"XyceNF Release 7.10.0","xyceExecutableSHA256":"e1f572cd2406bc04b8fbbddba85931346e6ab2b5f0750563848fcabecb10dfe1","eevlCommit":"377715ebe660917dff0c3def2df644aba5724d90","workingDiff":"M .gitattributes\n M assets/js/circuits/linear-transient.js\n M data/offline-manifest.json\n M scripts/benchmarks/archive-xyce-linear.mjs\n M scripts/benchmarks/check-browser.mjs\n M scripts/benchmarks/run-xyce-linear.mjs\n M scripts/benchmarks/xyce-linear-browser.mjs\n M service-worker.js\n M tests/linear-transient.test.mjs\n M tests/xyce-linear-validation.test.mjs\n?? scripts/benchmarks/xyce-extended-dc.mjs\n?? scripts/benchmarks/xyce-extended-dependent.mjs\n?? scripts/benchmarks/xyce-extended-waveforms.mjs\n?? scripts/benchmarks/xyce-suite.mjs\n?? tests/xyce-extended-dc.test.mjs\n?? tests/xyce-extended-dependent.test.mjs\n?? tests/xyce-extended-waveforms.test.mjs"}

| Caso | Erro analítico EEVL | Erro analítico Xyce | Diferença na grade comum | EEVL mediana / p95 (ms) | Xyce mediana / p95 (ms) |
|---|---:|---:|---:|---:|---:|
| xyce-extended/sweep-voltage-ascending | 4.336809e-19 | 4.336809e-19 | 0.000000e+0 | 1.4265 / 2.4924 | 24.3012 / 26.1435 |
| xyce-extended/sweep-current-ascending | 0.000000e+0 | 0.000000e+0 | 0.000000e+0 | 0.7095 / 1.0145 | 23.3755 / 26.8906 |
| xyce-extended/sweep-voltage-descending | 4.336809e-19 | 4.336809e-19 | 0.000000e+0 | 1.3121 / 1.7296 | 23.5905 / 27.1961 |
| xyce-extended/sweep-current-descending | 1.110223e-16 | 0.000000e+0 | 1.110223e-16 | 0.7279 / 1.6574 | 24.2689 / 28.5247 |
| xyce-extended/zener-curve-bv5.1-ibv0.001 | 5.231371e-13 | 4.406608e-11 | 4.406164e-11 | 4.3763 / 9.9217 | 29.9862 / 34.9601 |
| xyce-extended/zener-knee-bv5.1-ibv0.001 | 1.509903e-14 | 4.333245e-11 | 4.331735e-11 | 0.3593 / 0.6557 | 24.4265 / 26.5724 |
| xyce-extended/zener-curve-bv3.3-ibv0.005 | 3.299583e-13 | 1.000000e-11 | 9.697132e-12 | 3.8131 / 9.5045 | 27.0298 / 30.9370 |
| xyce-extended/zener-knee-bv3.3-ibv0.005 | 2.220446e-15 | 5.180745e-12 | 5.178524e-12 | 0.2854 / 0.4769 | 24.0602 / 27.5803 |
| xyce-extended/zener-curve-bv6.8-ibv0.0001 | 7.158718e-13 | 6.148220e-10 | 6.148175e-10 | 3.4620 / 9.6209 | 28.1590 / 36.4732 |
| xyce-extended/zener-knee-bv6.8-ibv0.0001 | 1.554312e-13 | 4.930190e-10 | 4.928635e-10 | 0.3199 / 0.5633 | 25.2666 / 34.8896 |
| xyce-extended/zener-small-signal | 5.152129e-16 | 1.852728e-14 | 1.904249e-14 | 0.5981 / 1.0986 | 24.6823 / 26.6395 |
| xyce-extended/dependent-op-signed | 0.000000e+0 | 0.000000e+0 | 0.000000e+0 | 0.4913 / 0.9342 | 24.3495 / 26.9111 |
| xyce-extended/dependent-op-reversed-controller | 0.000000e+0 | 0.000000e+0 | 0.000000e+0 | 0.3893 / 0.8139 | 23.9605 / 26.9127 |
| xyce-extended/dependent-ac-complex | 8.881784e-16 | 8.881784e-16 | 3.996803e-15 | 0.8407 / 1.8402 | 34.6853 / 44.5826 |
| xyce-extended/dependent-tran-pwl | 1.900469e-7 | 9.069405e-10 | 1.897966e-7 | 44.0699 / 65.9181 | 1298.0275 / 1370.3862 |
| xyce-extended/wave-square | 8.673062e-13 | 3.252953e-13 | 8.673062e-13 | 5.8983 / 12.2127 | 84.2014 / 90.6302 |
| xyce-extended/wave-triangle | 7.216450e-15 | 3.996803e-15 | 5.329071e-15 | 4.4893 / 6.3837 | 96.9583 / 100.0993 |
| xyce-extended/wave-sawtooth | 2.602363e-12 | 3.361755e-13 | 8.673062e-13 | 5.7692 / 7.3059 | 111.5894 / 117.1816 |
| xyce-extended/wave-stairs | 8.493206e-15 | 5.773160e-15 | 1.065814e-14 | 5.3338 / 7.6865 | 73.9936 / 79.1911 |
| xyce-extended/probe-op-resistor-reversed | 0.000000e+0 | 0.000000e+0 | 0.000000e+0 | 0.3408 / 0.7004 | 24.7435 / 28.7636 |
| xyce-extended/probe-ac-rc | 1.280443e-16 | 2.220446e-16 | 9.992007e-16 | 0.6062 / 1.0148 | 34.7058 / 40.6608 |
| xyce-extended/probe-tran-rl | 6.586352e-8 | 4.522900e-9 | 6.510139e-8 | 51.5474 / 66.2269 | 1431.3202 / 1510.1027 |

Erros absolutos são por componente real/imaginária; V ou A conforme a sonda. Não agregar unidades para inferir precisão física.
EEVL: erro verificado nos pontos registrados pelo adaptador. Xyce: pontos do CSV. Interpolação ou pousos exatos e critérios adicionais estão nos metadados de cada caso.

Ambiente navegador: {"userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0","hardwareConcurrency":22,"date":"2026-12-05T11:40:14.924Z","note":"EEVL analytic validation in browser; Xyce executes externally in Node harness"}

| Caso | Erro analítico máximo | Mediana / p95 (ms) |
|---|---:|---:|
| xyce-extended-browser/sweep-voltage-ascending | 4.336809e-19 | 1.0950 / 2.6950 |
| xyce-extended-browser/sweep-current-ascending | 0.000000e+0 | 0.4800 / 0.6450 |
| xyce-extended-browser/sweep-voltage-descending | 4.336809e-19 | 1.0450 / 1.3450 |
| xyce-extended-browser/sweep-current-descending | 1.110223e-16 | 0.4450 / 0.7050 |
| xyce-extended-browser/zener-curve-bv5.1-ibv0.001 | 5.231371e-13 | 2.8475 / 4.1850 |
| xyce-extended-browser/zener-knee-bv5.1-ibv0.001 | 1.509903e-14 | 0.1925 / 0.2850 |
| xyce-extended-browser/zener-curve-bv3.3-ibv0.005 | 3.299583e-13 | 2.8050 / 5.6600 |
| xyce-extended-browser/zener-knee-bv3.3-ibv0.005 | 2.220446e-15 | 0.1875 / 0.3100 |
| xyce-extended-browser/zener-curve-bv6.8-ibv0.0001 | 7.158718e-13 | 2.4050 / 3.7650 |
| xyce-extended-browser/zener-knee-bv6.8-ibv0.0001 | 1.554312e-13 | 0.2000 / 0.3200 |
| xyce-extended-browser/zener-small-signal | 5.152129e-16 | 0.3800 / 0.5000 |
| xyce-extended-browser/dependent-op-signed | 0.000000e+0 | 0.3625 / 0.5900 |
| xyce-extended-browser/dependent-op-reversed-controller | 0.000000e+0 | 0.4000 / 0.5000 |
| xyce-extended-browser/dependent-ac-complex | 8.881784e-16 | 0.5675 / 1.1600 |
| xyce-extended-browser/dependent-tran-pwl | 1.900469e-7 | 42.3525 / 52.7100 |
| xyce-extended-browser/wave-square | 8.673062e-13 | 4.0775 / 6.3900 |
| xyce-extended-browser/wave-triangle | 7.216450e-15 | 3.6675 / 5.4450 |
| xyce-extended-browser/wave-sawtooth | 2.602363e-12 | 4.1975 / 5.0850 |
| xyce-extended-browser/wave-stairs | 8.493206e-15 | 4.4875 / 6.5550 |
| xyce-extended-browser/probe-op-resistor-reversed | 0.000000e+0 | 0.5175 / 0.5900 |
| xyce-extended-browser/probe-ac-rc | 1.280443e-16 | 0.6750 / 0.7900 |
| xyce-extended-browser/probe-tran-rl | 6.586352e-8 | 57.7100 / 67.6650 |
