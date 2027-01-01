# EEVL Desktop

Host Electron do EEVL: abre os aplicativos a partir de pacotes instalados no disco, sem rede e sem depender do cache do navegador. O código dos aplicativos é o mesmo da web e da PWA.

Estado: etapas D1 (FastSim instalado) e D2 (Launcher). Detalhes, testes e decisões em [docs/EEVL-DESKTOP-D1.md](../docs/EEVL-DESKTOP-D1.md) e [docs/EEVL-DESKTOP-D2.md](../docs/EEVL-DESKTOP-D2.md).

```sh
npm ci                                              # Electron fixado no package-lock.json
node scripts/build-package.mjs fast-sim             # instalação local em ../artifacts/desktop/packages/local
npm start                                           # abre o Launcher (portal do site com o estado de cada app)
npm start -- --eevl-app=fast-sim                    # abre direto um app instalado (atalho)
xvfb-run -a node scripts/check-d1.mjs --smoke       # checadores (Linux sem tela); --full roda todos os exemplos
xvfb-run -a node scripts/check-d2.mjs
```

O pacote `electron` não baixa mais o runtime sozinho: o `postinstall` desta pasta roda `node node_modules/electron/install.js`, que baixa o Electron fixado e confere o checksum publicado.

- `src/main.mjs`: processo principal (janelas, origem `eevl://local/`, bloqueio de rede, permissões, IPC).
- `src/preload.cjs`: API mínima exposta à página (`window.eevlDesktop`); o processo principal confere quem pede.
- `src/catalog.mjs`: estados do catálogo (instalado ou online) e endereço online de cada app (testado em `tests/desktop-catalog.test.mjs`).
- `src/package-store.mjs`: leitura, verificação e resolução de arquivos do pacote (Node puro, testado em `tests/desktop-package-store.test.mjs`).
- `scripts/build-package.mjs`: gera a instalação local a partir de `data/offline-manifest.json`.
- `scripts/check-d1.mjs`, `scripts/check-d2.mjs`: verificações no Electron real (`scripts/lib/harness.mjs` em comum).
- O Launcher é o próprio portal (`index.html`) com `assets/js/desktop-catalog.js`, que só carrega no desktop.
