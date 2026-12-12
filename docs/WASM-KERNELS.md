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

## Onde é carregado

- `fastsim/sim-worker.js` chama `initKernels` uma vez por modo pedido (`msg.engine`: `'auto'` padrão, `'js'`,
  `'wasm'`) e escreve o motor em uso no log. Num Worker de módulo carregado de arquivo, a compilação é permitida mesmo
  com `script-src 'self'`.
- `experiments/fast-sim/` aceita `?engine=js` ou `?engine=wasm` na URL, para comparar e diagnosticar.

O plano das próximas etapas (LU densa e esparsa, SPICE, Scripts) está fora deste documento até ser implementado.
