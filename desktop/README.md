# EEVL Desktop

Host Electron do EEVL: abre os aplicativos a partir de pacotes instalados no disco, sem rede e sem depender do cache do navegador. O código dos aplicativos é o mesmo da web e da PWA.

Estado: etapa D1 (FastSim). Detalhes, testes e decisões em [docs/EEVL-DESKTOP-D1.md](../docs/EEVL-DESKTOP-D1.md).

```sh
npm ci                                              # Electron fixado no package-lock.json
node scripts/build-package.mjs fast-sim             # pacote em ../artifacts/desktop/packages/fast-sim
npm start                                           # abre o FastSim instalado
xvfb-run -a node scripts/check-d1.mjs --smoke       # checador (Linux sem tela); --full roda todos os exemplos
```

O pacote `electron` não baixa mais o runtime sozinho: o `postinstall` desta pasta roda `node node_modules/electron/install.js`, que baixa o Electron fixado e confere o checksum publicado.

- `src/main.mjs`: processo principal (janelas, origem `eevl://local/`, bloqueio de rede, permissões, IPC).
- `src/preload.cjs`: API mínima e somente leitura exposta à página (`window.eevlDesktop`).
- `src/package-store.mjs`: leitura, verificação e resolução de arquivos do pacote (Node puro, testado em `tests/desktop-package-store.test.mjs`).
- `scripts/build-package.mjs`: gera o pacote a partir de `data/offline-manifest.json`.
- `scripts/check-d1.mjs`: verificação da D1 no Electron real.
