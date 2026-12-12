# Estudo: kernels numéricos em Rust/WebAssembly

Protótipo de **estudo de viabilidade**, só para desenvolvimento. Não é usado por nenhum aplicativo,
não entra na PWA nem no manifesto offline e não altera código de produção. Data: 12/12/2026.

Pergunta: os motores de simulação (EEVL Spice, Newton-Raphson, Fast Sim de espaço de estados chaveado)
ficariam mais rápidos em Rust compilado para WebAssembly?

## Conteúdo

| Arquivo | Papel |
|---|---|
| `rust/src/lib.rs` | Kernels em Rust sem dependências (sem wasm-bindgen): exports "C" sobre a memória linear |
| `dist/eevl_kernels.wasm`, `dist/eevl_kernels_simd.wasm` | Módulos compilados (38 KB e 39,5 KB), versionados para rodar os benchmarks sem Rust |
| `kernels.mjs` | Os mesmos algoritmos em JS, linha a linha, com `Float64Array` (isola o efeito da linguagem) |
| `bench.mjs` | Casos e candidatos, portátil (Node e navegador), usando o [executor compartilhado](../runner.mjs) |
| `run-node.mjs` | Driver Node; inclui `msolve` e `diodeEval` atuais como referência |
| `browser.html`, `run-browser.mjs` | Mesmo benchmark no Chromium (servidor local com COOP/COEP) + custo de mensagens de Worker |
| `check-parity.mjs` | Conferência numérica JS × WASM × WASM-SIMD e um integrador independente |
| `profile-cases.mjs`, `profile-summary.mjs` | Casos reais do repositório para perfil de CPU (`node --cpu-prof`) |
| `csp/` | Teste de CSP: WebAssembly na thread principal e em Worker |
| `results/` | Saídas brutas (JSON `eevl-benchmark/1`) e tabelas da execução registrada |

Kernels: (1) passo de espaço de estados chaveado `x ← Ad[k]·x + Bd[k]·[u;1]`, o núcleo de
`fastsim/network.js`; (2) LU densa com pivoteamento parcial; (3) mini transiente SPICE (Backward Euler
+ Newton com limitação de junção, grade K×K de nós com R, C e diodo, LU em banda sem pivoteamento).

## Como executar

```text
node scripts/benchmarks/wasm/run-node.mjs [--quick] [saida.json]
node scripts/benchmarks/wasm/check-parity.mjs
NODE_PATH=<pasta com playwright> node scripts/benchmarks/wasm/run-browser.mjs --coi [--quick] [saida.json]
node --cpu-prof --cpu-prof-dir=artifacts/prof scripts/benchmarks/wasm/profile-cases.mjs spice-buck-switch
node scripts/benchmarks/wasm/profile-summary.mjs artifacts/prof/<arquivo>.cpuprofile
```

Recompilar os módulos (Rust estável; medido com rustc 1.97.0):

```text
rustup target add wasm32-unknown-unknown
cd scripts/benchmarks/wasm/rust
cargo build --release --target wasm32-unknown-unknown
RUSTFLAGS="-C target-feature=+simd128" cargo build --release --target wasm32-unknown-unknown --target-dir target-simd
cp target/wasm32-unknown-unknown/release/eevl_kernels.wasm ../dist/
cp target-simd/wasm32-unknown-unknown/release/eevl_kernels.wasm ../dist/eevl_kernels_simd.wasm
```

## Resultados registrados

Ambiente: Xeon 2,3 GHz, 4 núcleos, máquina compartilhada (p95 ruidoso); Node 22.23.5 (V8 12.4) e
Chromium headless 158 com isolamento de origem. Mediana de 15 amostras, 3 aquecimentos.

| Kernel | JS (Chromium) | WASM | WASM+SIMD | Ganho Chromium | Ganho Node |
|---|---:|---:|---:|---:|---:|
| Estado chaveado nx=4, 400 mil passos | 23,7 ms | 14,6 | 15,9 | 1,6× | 1,8× |
| Estado chaveado nx=12, 200 mil passos | 46,8 | 22,1 | 22,2 | 2,1× | 2,9× |
| Estado chaveado nx=40, 40 mil passos | 68,0 | 27,6 | 27,1 | 2,5× | 4,2× |
| LU densa n=10 ×20 mil | 13,7 | 10,0 | 9,5 | 1,4× | 1,7× |
| LU densa n=50 ×1000 | 68,1 | 26,9 | 15,8 | 2,5× (SIMD 4,3×) | 2,7× (SIMD 3,9×) |
| LU densa n=200 ×20 | 72,6 | 32,3 | 15,9 | 2,3× (SIMD 4,6×) | 2,4× (SIMD 4,8×) |
| Newton+LU 49 nós, 400 passos | 8,0 | 4,2 | 4,7 | 1,9× | 2,4× |
| Newton+LU 289 nós, 200 passos | 94,6 | 43,0 | 40,6 | 2,2× | 3,5× |
| Newton+LU 1024 nós, 60 passos | 461 | 170 | 139 | 2,7× (SIMD 3,3×) | 3,3× |

- Carga do módulo: compilação 0,4 ms, instanciação 0,06 ms, `instantiateStreaming` 1,9 ms.
- Fronteira JS↔WASM: chamar o WASM a cada passo (nx=4, 400 mil passos) custou 17,0 ms contra 14,6 ms
  com o laço todo no WASM.
- Mensagens de Worker: 40 MB por cópia 58,6 ms; por transferência 0,34 ms.
- Referências do repositório (Node): `msolve` 2,4 a 8× mais lento que a mesma eliminação em `Float64Array`;
  `diodeEval` 13× mais lento que uma avaliação enxuta equivalente.
- Paridade (`check-parity.mjs`): estado chaveado e LU idênticos bit a bit (com e sem SIMD); mini SPICE com
  diferença máxima de 5 ULP (2,3e-17 relativo) e o mesmo número de iterações de Newton; integrador
  independente de 1 nó concorda em 1,8e-16.
- CSP (`csp/run.mjs`): com `script-src 'self'` o Chromium bloqueia `WebAssembly.compile` na thread principal;
  num Worker carregado de arquivo do mesmo site funciona. Com `'wasm-unsafe-eval'` funciona nos dois.

## Perfil dos motores reais (Node, `profile-cases.mjs`)

| Caso | Tempo | Distribuição aproximada |
|---|---:|---|
| Fast Sim inversor + motor (0,15 s) | ~490 ms | passo da rede ~23%, blocos/motor ~14%, `matrix.js` ~6%, coleta de lixo ~10% |
| SPICE buck (`switch`) | ~470 ms | Newton/montagem ~35%, `diodeEval` ~15%, LU esparsa ~15%, coleta de lixo ~10% |
| SPICE escada de 300 diodos | ~370 ms | `diodeEval` ~31%, Newton/montagem ~18%, LU ~5%, coleta de lixo ~9% |

## Limitações

- Os kernels são reduções fiéis dos algoritmos, não os motores reais; ganhos no total do aplicativo são
  estimativas pelo perfil, não medições com o motor portado.
- O mini SPICE usa LU em banda, não Gilbert–Peierls/AMD como `core/sparse.js`: mede a linguagem, não o algoritmo.
- Uma máquina; sem medições em Firefox, Safari ou celular.
- Os tempos não são limiares de CI (ver [executor](../../../docs/BENCHMARK-RUNNER.md)).
