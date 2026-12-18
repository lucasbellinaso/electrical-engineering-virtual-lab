# Infraestrutura experimental de compilação C

`assets/js/c-compiler/index.js` fornece `createCCompiler()`: a chamada `compile({files, entryPoints, noMain}, {signal})` usa um Worker por compilação e devolve `{exitCode, stdout, stderr, wasm}`. `files` mapeia caminhos relativos `.c` e `.h` a strings; todos os `.c` são compilados e vinculados. `entryPoints` são nomes de funções exportadas; `noMain` permite funções sem `main`. A execução do binário produzido é responsabilidade do consumidor e não faz parte do serviço. `dispose()` termina trabalhos e rejeita novas chamadas. O Worker tem timeout padrão de 30 s. Não aceita caminhos absolutos, `..` ou arquivos fora do ambiente virtual.

Exemplo:

```js
const compiler = createCCompiler();
const result = await compiler.compile({
  files: {'control.c': 'float step(float x) { return 2*x; }'},
  entryPoints: ['step'], noMain: true,
});
compiler.dispose();
```

Usa WCC/XCC em WebAssembly e `browser_wasi_shim` pela opção MIT. Veja licenças e procedência em `assets/vendor/wcc/README.md` e `assets/vendor/browser-wasi-shim/README.md`. O compilador e todos os arquivos do sysroot foram reproduzidos byte a byte a partir do commit fixado. Para conferir, execute `scripts/check-wcc-provenance.sh /caminho/para/xcc`; requer Git, make, compilador C, Python e `llvm-ar` compatível com objetos Wasm.

Os recursos grandes do WCC são versionados em `assets/vendor/wcc/1/` e carregados sob demanda; service worker usa cache independente para a versão. Cache pode ser removido pelo navegador. Um consumidor futuro deve incluir explicitamente a infraestrutura, o shim e os arquivos do compilador em `offlineDependencies`, gerar o manifesto offline e verificar em navegador que todos os caminhos funcionam sem rede. Não há aplicativo consumidor nem botão de preparação offline nesta entrega. A compilação em Worker, CSP estrita e recompilação offline foram verificadas em Chromium; cada aplicativo futuro deve validar também seus próprios caminhos e política de segurança.

Limitações atuais: sysroot upstream reduzido, sem `sinf`/`sqrtf`; não há depurador, inspeção de memória nem DSP. O WCC não suporta todos os recursos de C. O isolamento WASI e o Worker não substituem limites de recursos adicionais necessários antes de expor execução de código não confiável. Alterar os arquivos em `wcc/1` viola a imutabilidade: publique novo diretório versionado e ajuste o cache.

Validação: `node --test tests/c-compiler.test.mjs tests/service-worker.test.mjs`. `tests/browser/c-compiler.html` verifica a interface com Worker e execução de função exportada num navegador servido via HTTP; não está automatizado pela suíte Node. Foi executado em Chromium 158, seguido de recompilação após desligar a rede.

## Endurecimento do `.wasm` (Binaryen): `harden.js`, `harden-client.js`, `harden-worker.js`

`harden(binaryen, wasmBytes, level)` (`assets/js/c-compiler/harden.js`) aplica a lista de passes do Binaryen (`strip`: remove nomes, código morto, reordena funções e locais) a um `.wasm` já compilado; `level` é `none` ou `strip`. Não importa o Binaryen: quem chama o passa pronto. A CLI `tools/blackbox-wasm/` usa o pacote npm; a página de compilação usa `createHardener({binaryenUrl})` (`harden-client.js`), que roda `harden-worker.js` num Worker de módulo por tarefa (timeout padrão de 120 s, pois a primeira tarefa baixa ~15 MB de JS) e carrega o Binaryen por `import()` da URL de versão fixada. Não é cópia do compilador em `wcc/1`: o Binaryen (Apache-2.0) não é vendorizado nesta etapa.

Verificação em navegador: `tests/browser/harden.html` (Chrome 158, headless) compila um controlador PI com o WCC, endurece em Worker e compara 500 passos bit a bit; passou sob CSP `script-src 'self' blob:` **por `<meta>`**, sem `wasm-unsafe-eval`. A CSP por `<meta>` não vale para Workers de arquivo, que por isso compilam Wasm; se a hospedagem enviasse a CSP por **cabeçalho HTTP**, os Workers herdariam a política e a compilação do Wasm (WCC e Binaryen) seria bloqueada sem `wasm-unsafe-eval` (observado no mesmo teste). Teste com o Binaryen servido por origem local; o carregamento pela CDN não foi testado (a rede do ambiente de desenvolvimento bloqueou o host).

A página que usa a compilação e o endurecimento: [C-WASM-PAGE.md](C-WASM-PAGE.md).
