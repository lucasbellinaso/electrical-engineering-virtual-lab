módulo: 37981 B; compile 1.05 ms; instantiate 0.10 ms
# estado-chaveado nx=4 passos=400000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 25.9186 | 33.4258 | yes |
| wasm-laço | 15 | 0 (0) | 14.0521 | 18.8187 | yes |
| wasm-simd-laço | 15 | 0 (0) | 14.1263 | 18.4087 | yes |
| wasm-chamada-por-passo | 15 | 0 (0) | 15.6468 | 19.6736 | yes |

# estado-chaveado nx=12 passos=200000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 61.2046 | 142.8300 | yes |
| wasm-laço | 15 | 0 (0) | 21.2246 | 48.6790 | yes |
| wasm-simd-laço | 15 | 0 (0) | 21.4518 | 46.9733 | yes |
| wasm-chamada-por-passo | 15 | 0 (0) | 32.1253 | 49.2987 | yes |

# estado-chaveado nx=40 passos=40000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 134.5324 | 178.8197 | yes |
| wasm-laço | 15 | 0 (0) | 31.9640 | 49.0344 | yes |
| wasm-simd-laço | 15 | 0 (0) | 27.5865 | 44.9216 | yes |
| wasm-chamada-por-passo | 15 | 0 (0) | 36.7475 | 48.8713 | yes |

# LU densa n=10 ×20000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 26.6690 | 27.0768 | yes |
| wasm | 15 | 0 (0) | 15.9933 | 16.3820 | yes |
| wasm-simd | 15 | 0 (0) | 17.7980 | 18.3745 | yes |
| repo-msolve | 15 | 0 (0) | 222.4220 | 223.8304 | yes |

# LU densa n=50 ×1000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 78.0928 | 138.3387 | yes |
| wasm | 15 | 0 (0) | 28.5252 | 49.0392 | yes |
| wasm-simd | 15 | 0 (0) | 20.2137 | 30.5775 | yes |
| repo-msolve | 15 | 0 (0) | 340.1864 | 431.5199 | yes |

# LU densa n=200 ×20

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 84.8354 | 125.0688 | yes |
| wasm | 15 | 0 (0) | 34.6575 | 39.8893 | yes |
| wasm-simd | 15 | 0 (0) | 17.7632 | 25.6175 | yes |
| repo-msolve | 15 | 0 (0) | 207.1898 | 293.5205 | yes |

# Newton+LU em banda, grade 7x7 (49 nós), 400 passos

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 10.9177 | 13.9112 | yes |
| wasm | 15 | 0 (0) | 4.5405 | 6.4301 | yes |
| wasm-simd | 15 | 0 (0) | 6.1169 | 7.4409 | yes |

# Newton+LU em banda, grade 17x17 (289 nós), 200 passos

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 172.0921 | 210.6581 | yes |
| wasm | 15 | 0 (0) | 49.8289 | 70.7107 | yes |
| wasm-simd | 15 | 0 (0) | 54.3761 | 80.7578 | yes |

# Newton+LU em banda, grade 32x32 (1024 nós), 60 passos

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| js | 15 | 0 (0) | 566.4446 | 878.3364 | yes |
| wasm | 15 | 0 (0) | 173.4731 | 242.2073 | yes |
| wasm-simd | 15 | 0 (0) | 159.4343 | 270.3633 | yes |

# avaliação de diodo ×1000000

| Candidate | Valid samples | Failures (warmup) | Median run (ms) | p95 run (ms) | Eligible |
|---|---:|---:|---:|---:|---|
| repo-diodeEval | 15 | 0 (0) | 235.8541 | 247.0444 | yes |
| js-enxuto | 15 | 0 (0) | 17.6266 | 19.0097 | yes |

