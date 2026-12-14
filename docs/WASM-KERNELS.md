# Kernels numéricos em WebAssembly

Rotinas numéricas quentes podem rodar em WebAssembly (compilado de Rust), sempre com o JavaScript como referência e
fallback. O aplicativo continua estático: o navegador baixa um `.wasm` já compilado e versionado; nada é compilado no
navegador, e Rust é só ferramenta de desenvolvimento.

## Peças

| Caminho | Papel |
|---|---|
| `native/kernels/` | Crate Rust (`cdylib`, sem dependências e sem wasm-bindgen). Versão do compilador fixa em `rust-toolchain.toml`. |
| `assets/wasm/eevl-kernels.wasm` | Binário versionado, usado pelos aplicativos. |
| `assets/js/core/wasm-kernels.js` | Carregador: `initKernels`, `activeKernels`, `kernelsStatus`, `useJavaScriptKernels`. |
| `scripts/build-wasm-kernels.mjs` | `npm run wasm:kernels` recompila e copia; `--check` recompila e falha se o binário versionado for diferente. |
| `.github/workflows/wasm-kernels.yml` | CI: build reproduzível (`--check`) e testes de paridade quando `native/`, o binário ou o script mudam. |
| `tests/wasm-kernels.test.mjs` | Carregador (fallback, bytes inválidos, interface errada) e paridade bit a bit JS × WASM. |

## Contrato

- **Fallback obrigatório.** `initKernels({mode:'auto'})` nunca lança: sem WebAssembly, com CSP que bloqueia a compilação
  (`script-src` sem `'wasm-unsafe-eval'` na thread principal), arquivo ausente, exportação faltando ou interface
  (`kernels_abi()`) diferente de `KERNELS_ABI`, `activeKernels()` fica `null` e os consumidores usam o próprio JavaScript.
  `mode:'js'` força o JavaScript; `mode:'wasm'` exige o módulo e lança se não puder usá-lo (diagnóstico).
- **Mesmo resultado.** Cada kernel repete a ordem das operações do JavaScript. WebAssembly não contrai `a*b+c` em FMA,
  então o resultado é idêntico bit a bit; os testes comparam os bytes, sem tolerância.
- **Memória.** Interface `extern "C"` sobre a memória linear: `kernels_alloc(n)`/`kernels_free(p, n)` reservam blocos de
  `n` f64. Matrizes constantes (por exemplo `Ad`, `Bd` do cache de topologias do Fast Sim) são copiadas uma vez e
  liberadas quando o `Float64Array` do JavaScript é coletado; o consumidor não pode alterá-las depois.
- **Build reproduzível.** Toolchain fixa, `Cargo.lock` versionado, `--locked`, `lto`, `codegen-units=1`, `strip`. O
  mesmo código gera o mesmo binário em outra pasta ou máquina; a CI confere o sha256.
- **Mudar a interface** (remover ou alterar uma exportação) exige incrementar `kernels_abi()` e `KERNELS_ABI` juntos.
  Acrescentar uma exportação não exige, mas o carregador deve passar a validá-la.

## Kernels

### `ss_matvec` — passo do espaço de estados (Fast Sim)

`xn[i] = Bd[i, nu] + Σj Ad[i, j]·x[j] + Σj Bd[i, j]·u[j]`, com `Ad` nx×nx e `Bd` nx×(nu+1) por linhas (a última coluna
é o termo constante). Usado por `fastsim/network.js` (`step` e `subCore`) quando o módulo está ativo e
`nx·(nx + nu + 1) ≥ WASM_MIN_WORK` (100; `stepper(dt, {wasmMinWork})` substitui). Abaixo disso a cópia de `x` e `u`
para a memória linear custa mais que a conta.

Medição (`st.step`, escada RLC com chave, 200 mil passos, Node 22, mesma máquina, resultado idêntico):

| nx | JavaScript | WebAssembly |
|---:|---:|---:|
| 2 | 31 ms | 43 ms |
| 6 | 41 ms | 41 ms |
| 10 | 58 ms | 52 ms |
| 20 | 163 ms | 79 ms |
| 40 | 617 ms | 234 ms |

Os exemplos atuais do Fast Sim (`inverter-motor`, `buck-submodel`) têm poucos estados e ficam no JavaScript: nesses
não há ganho. O ganho aparece em redes maiores (conversores multinível, várias fases, linhas discretizadas).

### `mm_real` — produto de matrizes reais (Scripts)

`A*B` real × real (nenhum escalar, nenhum complexo) com pelo menos 64 multiplicações (`MM_WASM_MIN` em `script/runtime/ops.js`)
roda em WebAssembly quando os kernels estão ativos (`activeKernels().matmulReal`). Mesma ordem de laços e de somas do
`mtimes` em JavaScript (`out[i,j] += A[i,l]·B[l,j]`, l crescente, a partir de zero): idêntico bit a bit, inclusive NaN,
Inf e -0 (`tests/wasm-kernels.test.mjs`). Os operandos são copiados para uma área reutilizada da memória linear e o
resultado volta; no exemplo da RNN (matrizes 12×12) isso já compensa. Medição de uma chamada (Node 22): 12×12·12×1
0,35 → 0,25 µs; 64×64·64×1 7,2 → 3,2 µs; 64×64·64×64 429 → 125 µs; 200×200·200×200 12,5 → 3,7 ms.

### `gj_solve` — `msolve` denso (núcleo, Scripts, controle)

Gauss–Jordan com pivotamento parcial de `kmsolve` (`core/matrix.js`), com as mesmas trocas de linha, o mesmo teste
de pivô (`máx|pivô| ≤ tol` ⇒ singular) e o mesmo salto de fator nulo. Atende `msolve`, `inv`, `expm`, `logm` e tudo o
que os usa (por exemplo `A\B` e `inv` do EEVL Scripts, `sys.js`, `fn-control.js`) quando o módulo está ativo e
`n ≥ MSOLVE_WASM_MIN` (3). A validação, a tolerância e a conversão de arrays continuam no JavaScript; o erro de matriz
singular é o mesmo (`code = 'SINGULAR_MATRIX'`).

Medição de `msolve(A, B)`, A aleatória, mediana por chamada (máquina de desenvolvimento; Node 22 e Chromium headless
da mesma máquina; resultado idêntico):

| n × m | Node JS | Node WASM | Chromium JS | Chromium WASM |
|---|---:|---:|---:|---:|
| 2 × 1 | 0,17 µs | 0,12 µs | 0,11 µs | 0,10 µs |
| 3 × 1 | 0,83 µs | 0,17 µs | 1,2 µs | 0,17 µs |
| 8 × 1 | 2,4 µs | 0,74 µs | 2,6 µs | 1,1 µs |
| 16 × 1 | 9,9 µs | 5,1 µs | 8,5 µs | 3,3 µs |
| 32 × 1 | 62 µs | 27 µs | 27 µs | 15 µs |
| 64 × 64 | 976 µs | 300 µs | 945 µs | 590 µs |
| 128 × 1 | 1,8 ms | 0,73 ms | 1,3 ms | 0,77 ms |

Em n = 1 e 2 o JavaScript empata ou ganha (daí o limiar 3). O salto do JavaScript a partir de n = 3 vem da matriz de
trabalho `Float64Array` com mais de 8 elementos, que o V8 aloca fora do heap. No EEVL Scripts (modo rápido, laço com
`x = A\b`, Node 22): n = 4, 151 mil resoluções: 339 → 122 ms; n = 10: 111 → 81 ms; n = 30: 62 → 40 ms; n = 100:
40 → 22 ms; mesma saída impressa com 17 dígitos.

### `sp_refactor` e `sp_solve` — LU esparsa (`core/sparse.js`)

Porta das duas rotinas quentes da LU esparsa Gilbert–Peierls do spice-ts (MIT; o código vendor em
`assets/vendor/spice-ts/` continua intacto e é o fallback): `refactorWithPivots` (refatoração com a sequência de pivôs
da última fatoração completa) e `solve` (substituições com L e U). A análise do padrão, a fatoração completa com
pivotamento e as decisões de troca de pivôs continuam no JavaScript do vendor: depois de cada fatoração completa o
adaptador `createSparseFactorization` copia a estrutura e os fatores para a memória do módulo, e as refatorações
seguintes rodam lá enquanto os pivôs valerem. Fatores, soluções, erros (`SingularMatrixError` na mesma coluna) e
`statistics` são os mesmos de uma execução sem WebAssembly. Usado só a partir de `SPARSE_WASM_MIN` (64) incógnitas; a
LU complexa (análise AC) continua no JavaScript.

Medição (refatoração + solução, malha 2D, Node 22, mesma máquina; resultado idêntico):

| n | nnz | JavaScript | WebAssembly |
|---:|---:|---:|---:|
| 25 | 105 | 3,6 µs | 2,8 µs |
| 64 | 288 | 9,8 µs | 6,3 µs |
| 225 | 1065 | 60 µs | 30 µs |
| 900 | 4380 | 469 µs | 222 µs |
| 3600 | 17760 | 3,8 ms | 1,7 ms |

No transiente do Spice a LU é uma parte pequena do tempo (cerca de 8% numa escada de 300 seções com diodos; o resto é
avaliação de dispositivos e montagem), então o ganho total fica dentro do ruído da medição. Os exemplos atuais têm
menos de 64 incógnitas e continuam inteiramente no JavaScript. Estas rotinas são a base do laço de Newton em Rust
(próxima fase), onde a montagem e a LU ficam no módulo sem cópias a cada iteração.

## Newton do Spice em Rust (fase 5a)

`solveNonlinearTransient` (`circuits/nonlinear-transient.js`) roda o laço de Newton inteiro em Rust (`native/kernels/src/newton.rs`,
`nt_run`) para circuitos **lineares com diodos, chaves, MOSFETs e BJTs** (fases 5a, 5s, 5b e 5c): montagem de G e do vetor, avaliação dos diodos, refatoração LU com os
pivôs já escolhidos, solução, limitação de junção e teste de convergência, sem cópias entre iterações.

- **Escolha por circuito.** Se houver BJT ou MOSFET do modelo de laboratório, BJT Gummel-Poon com capacitâncias (CJE/CJC/TF/TR), BJT com CJS ou IRB, fonte comportamental ou diodo do modelo simples com `CJO`/`TT` ≠ 0,
  o circuito inteiro roda no JavaScript, como antes. Entram no Rust os BJTs (Ebers-Moll e Gummel-Poon de corrente contínua, resistência de base, capacitâncias de junção e difusão do Ebers-Moll, limitação com amortecimento no domínio GP), os MOSFETs de nível 1 (com as capacitâncias constantes de porta CGS/CGD, inclusive as de CGSO/CGDO), as chaves (`SW` e `VSWITCH`, `switch-model.js`) e a
  capacitância de junção e de difusão dos diodos (`diodeCharge`). Fica no JavaScript também se o WebAssembly não carregou.
- **Pivôs.** Na primeira iteração (ou quando os pivôs deixam de servir) o Rust devolve `NEED_SYNC`; o JavaScript faz a
  fatoração do spice-ts (`createSparseKernelSession().sync`), recarrega o espelho e o Rust continua.
- **Overflow/NaN.** O Rust devolve `BAILOUT` e o passo é refeito inteiro no JavaScript, que reproduz o erro exato.
- **exp e log.** Para dar o mesmo resultado, `exp` e `log` do Rust replicam os do V8 (`exp(1) = Math.E`; `log` é o fdlibm
  portado). Conferido em ~25 milhões de amostras sem diferença. Em outros navegadores o `Math.exp/log` pode diferir em
  ulps; nesse caso o resultado difere nesse nível. O teste verifica isso com `probeExpLog`.
- **Funções do motor.** `tanh` e `expm1` (chaves) são portas do fdlibm, conferidas em 12 milhões de amostras sem diferença.
  O `Math.pow` do V8 usa a `pow` da libc da plataforma, que nenhuma porta reproduz (a `powf` do Rust difere em ~4% dos
  casos); por isso o módulo **importa** `env.pow` (= `Math.pow`) para a capacitância de depleção do diodo. O carregador
  fornece o import; quem instanciar o `.wasm` por conta própria precisa passar `{env:{pow:Math.pow}}`.
- **Verificação 5c** (BJT, Node 22): 9 netlists (Ebers-Moll, com capacitâncias, PNP, Gummel-Poon com VAF/IKF, com RB/RBM, par diferencial,
  amplificador) e 600 circuitos aleatórios com BJT, MOSFET, chave e diodo, sem nenhuma diferença; exemplos do editor idênticos. Usa
  `exp` (já verificado) e `sqrt`, que é exata. Tempo (JS → WASM): chave com BJT 41 → 18 ms, com capacitâncias 47 → 22, Gummel-Poon com RB
  79 → 38, amplificador emissor comum 27 → 11 ms (2,1–2,4×).
- **Verificação 5b** (MOSFET, Node 22): 8 netlists (chave NMOS, inversor CMOS, amplificador do editor, VDS reverso, PMOS de lado alto,
  meia ponte, MOSFET com chave) e 600 circuitos aleatórios com MOSFET, chave e diodos, sem nenhuma diferença; os exemplos do editor
  idênticos. As contas do MOSFET só usam +, −, ×, ÷ (sem funções transcendentes), então a paridade é exata. Tempo (JS → WASM):
  amplificador do editor 16 → 9 ms, inversor 24 → 12 ms, meia ponte 183 → 89 ms, PMOS de lado alto 92 → 43 ms (1,8–2,1×).
- **Verificação 5s** (Node 22): 8 netlists de buck (SW, VSWITCH, retificador síncrono, passo fixo, diodo com CJO/TT) e 600
  circuitos aleatórios com chaves e diodos com capacitância, sem nenhuma diferença; buck do editor 286 → 172 ms (1,7×),
  mesmo buck sem CJO 29 → 16 ms. Com chaves os pivôs mudam com mais frequência (a condutância varia 1e6×), então há mais
  sincronizações com o JavaScript do que nos circuitos só com diodos.
- **Verificação** (Node 22): 15 netlists nomeadas e 1150 circuitos aleatórios sem nenhuma diferença entre JavaScript e
  WebAssembly (resultado completo, inclusive estatísticas e falhas); 11 netlists extremas, 4 delas com bailout.
- **Medição** (escada RC com diodos, mesma máquina): 20 seções 27 → 10–17 ms; 100 seções 76–117 → 42–47 ms; 300 seções
  308–325 → 126–141 ms (1,7–2,5× mais rápido). Circuitos pequenos (retificador) ganham pouco.

O Worker `circuits/analysis-worker.js` chama `initKernels()` em segundo plano. `kernelsUsage()` conta sessões, passos,
sincronizações e bailouts do Rust (para testes e diagnóstico).

## Onde é carregado

- `fastsim/sim-worker.js` chama `initKernels` uma vez por modo pedido (`msg.engine`: `'auto'` padrão, `'js'`,
  `'wasm'`) e escreve o motor em uso no log. Num Worker de módulo carregado de arquivo, a compilação é permitida mesmo
  com `script-src 'self'`.
- `script/exec/runtime-worker.js` (EEVL Scripts) chama `initKernels()` em segundo plano ao iniciar; enquanto carrega,
  ou se falhar, roda o JavaScript.
- `circuits/analysis-worker.js` (Spice) chama `initKernels()` em segundo plano ao iniciar.
- Fora de Workers (thread principal) nada chama `initKernels`: `msolve` continua em JavaScript.
- `experiments/fast-sim/` aceita `?engine=js` ou `?engine=wasm` na URL, para comparar e diagnosticar.

Próximas etapas (MOSFET, BJT, capacitâncias, chaves no Newton em Rust) estão fora deste documento até serem implementadas.

## Fora do escopo: bloco `nlss`

O bloco Non-linear state space do Fast Sim ([FAST-SIM.md](FAST-SIM.md), seção 18) executa funções de usuário em EEVL Scripts; elas não são kernels fixos e **permanecem em JavaScript** (sem caminho Rust/WASM). Os kernels deste documento continuam valendo para as partes numéricas do motor ao redor.
