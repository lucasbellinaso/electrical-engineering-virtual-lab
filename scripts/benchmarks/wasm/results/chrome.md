# estado-chaveado nx=4 passos=400000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 23.6700 | 40.9500 | yes |
| wasm-laço | 15 | 0 (0) | 14.6150 | 24.0100 | yes |
| wasm-simd-laço | 15 | 0 (0) | 15.8550 | 23.3550 | yes |
| wasm-chamada-por-passo | 15 | 0 (0) | 17.0400 | 28.6000 | yes |

# estado-chaveado nx=12 passos=200000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 46.8100 | 66.3600 | yes |
| wasm-laço | 15 | 0 (0) | 22.0850 | 35.4050 | yes |
| wasm-simd-laço | 15 | 0 (0) | 22.1650 | 24.1900 | yes |
| wasm-chamada-por-passo | 15 | 0 (0) | 23.4250 | 25.9950 | yes |

# estado-chaveado nx=40 passos=40000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 68.0200 | 117.9900 | yes |
| wasm-laço | 15 | 0 (0) | 27.6200 | 54.2900 | yes |
| wasm-simd-laço | 15 | 0 (0) | 27.0700 | 51.5350 | yes |
| wasm-chamada-por-passo | 15 | 0 (0) | 28.5050 | 56.5700 | yes |

# LU densa n=10 ×20000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 13.6750 | 16.8350 | yes |
| wasm | 15 | 0 (0) | 10.0400 | 15.2250 | yes |
| wasm-simd | 15 | 0 (0) | 9.5150 | 11.8050 | yes |

# LU densa n=50 ×1000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 68.0750 | 73.7800 | yes |
| wasm | 15 | 0 (0) | 26.8750 | 31.4100 | yes |
| wasm-simd | 15 | 0 (0) | 15.8150 | 18.0650 | yes |

# LU densa n=200 ×20

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 72.5900 | 114.2000 | yes |
| wasm | 15 | 0 (0) | 32.2500 | 41.7600 | yes |
| wasm-simd | 15 | 0 (0) | 15.8500 | 19.6150 | yes |

# Newton+LU em banda, grade 7x7 (49 nós), 400 passos

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 7.9950 | 8.4350 | yes |
| wasm | 15 | 0 (0) | 4.2150 | 6.1550 | yes |
| wasm-simd | 15 | 0 (0) | 4.7100 | 5.0800 | yes |

# Newton+LU em banda, grade 17x17 (289 nós), 200 passos

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 94.5900 | 99.7050 | yes |
| wasm | 15 | 0 (0) | 43.0150 | 47.2050 | yes |
| wasm-simd | 15 | 0 (0) | 40.5600 | 43.9400 | yes |

# Newton+LU em banda, grade 32x32 (1024 nós), 60 passos

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 461.2500 | 496.0300 | yes |
| wasm | 15 | 0 (0) | 169.6200 | 180.3200 | yes |
| wasm-simd | 15 | 0 (0) | 138.5800 | 183.2150 | yes |

{"load":{"bytes":37981,"compileMs":0.43000000005122274,"instantiateMs":0.05500000005122274,"streamMs":1.9450000000651926},"msg":{"1MB":{"copiaMs":1.5600000000558794,"transferenciaMs":0.10999999998603016},"40MB":{"copiaMs":58.625,"transferenciaMs":0.3399999999674037},"sharedArrayBuffer":true}}

