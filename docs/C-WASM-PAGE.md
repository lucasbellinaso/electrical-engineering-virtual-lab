# Página "C → Wasm" (`experiments/c-wasm/`)

Compila um controlador em C para um módulo `.wasm` no contrato do bloco caixa-preta do Fast Sim (as três funções `__eevl_inputs`, `__eevl_outputs`, `__eevl_step` e a memória, sem imports; ver `assets/js/fastsim/simple-c.js` e `tools/blackbox-wasm/README.md`), endurece o módulo se pedido e o oferece para download. Plano e decisões: `planos/plano-pagina-compilador-wasm.md` do projeto Claude do autor (fora deste repositório).

## Uso

1. **Arquivos:** abrir uma pasta (`.c` e `.h`, subpastas mantidas), adicionar arquivos ou criar um `.c` novo (já com um controlador PI de exemplo). O editor é o CodeMirror de `assets/js/ui/code-editor.js` (com janela ampliável, `assets/js/ui/code-editor-window.js`). Marca-se **um único `.c`**; só ele é compilado e traz os próprios `#include` dos `.h` do projeto. Outros `.c` da pasta não entram no módulo.
2. **Compilar:** `createCCompiler` (WCC, Worker). Nível `strip` (padrão) ou `none`; `strip` chama o Binaryen por `createHardener` (`assets/js/c-compiler/harden-client.js`, passes em `harden.js`).
3. **Resultado:** tamanho, saída crua, SHA-256, exports, imports e conferência do contrato (`inspectBlackBoxModule`, `assets/js/fastsim/blackbox-wasm.js`). "Conferir equivalência" executa o módulo cru e o endurecido por 500 passos com as mesmas entradas pseudoaleatórias e compara cada saída bit a bit (`compareBlackBoxModules`); o usuário informa o número de entradas e saídas (o contrato não o carrega).

## Decisões e limites

- **Privacidade:** o fonte não é enviado nem guardado (sem `localStorage`/IndexedDB); há "Baixar este arquivo" para guardar manualmente.
- **Binaryen por CDN** (`experiments/c-wasm/config.js`, versão fixada em `binaryen@132.0.0`, jsDelivr): a página não precisa funcionar offline, então o arquivo de 14,8 MB não é vendorizado. É exceção documentada à regra "sem CDN". `import()` de CDN não aceita SRI; a versão na URL é a única garantia de integridade. O Binaryen roda num Worker de módulo, cuja CSP não é a `<meta>` da página; a hospedagem não deve enviar CSP por cabeçalho sem `wasm-unsafe-eval` (ver `docs/C-COMPILER.md`). Sem rede, "none" ainda compila.
- **Fora do catálogo e do manifesto offline** (sem entrada em `data/simulators.json`). Nenhum link de navegação aponta para a página ainda.
- **Honestidade sobre proteção:** `strip` não impede a desmontagem; é só dificultar leitura casual.
- Sem `sinf`/`sqrtf` (limite do WCC), `float` de 32 bits, 128 arquivos e 2 MB por projeto.

## Verificação

- `node --test tests/blackbox-wasm.test.mjs` (contrato e comparação, com o WCC real).
- `node scripts/check-c-wasm-browser.mjs` (Chrome real, CDP; `EEVL_BINARYEN_LOCAL=<index.js do binaryen>` serve o Binaryen localmente quando a CDN não é acessível; só este servidor de teste reescreve `config.js`).
