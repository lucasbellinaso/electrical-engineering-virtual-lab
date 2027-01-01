# EEVL Desktop

Host Electron do EEVL: abre os aplicativos a partir de pacotes instalados no disco, sem rede e sem depender do cache do navegador. O código dos aplicativos é o mesmo da web e da PWA.

Estado: etapas D1 (FastSim instalado), D2 (Launcher) D3 (pacotes assinados e instalador offline) parte da D4 (arquivos pelo sistema e Modo Apresentador) e D5 (Scripts, SisoApp, MRAC e Lecture). Detalhes, testes e decisões em [D1](../docs/EEVL-DESKTOP-D1.md), [D2](../docs/EEVL-DESKTOP-D2.md), [D3](../docs/EEVL-DESKTOP-D3.md), [D4](../docs/EEVL-DESKTOP-D4.md) e [D5](../docs/EEVL-DESKTOP-D5.md).

```sh
npm ci                                              # Electron fixado no package-lock.json
node scripts/build-package.mjs fast-sim script-studio siso-design mrac-design lecture   # instalação local em ../artifacts/desktop/packages/local
npm start                                           # abre o Launcher (portal do site com o estado de cada app)
npm start -- --eevl-app=fast-sim                    # abre direto um app instalado (atalho)
npm start -- /caminho/modelo.evlm                   # abre um arquivo no app do formato (associação)
xvfb-run -a node scripts/check-d1.mjs --smoke       # checadores (Linux sem tela); --full roda todos os exemplos
xvfb-run -a node scripts/check-d2.mjs
node scripts/build-release.mjs fast-sim --runtime --key <privada.pem> --key-id <nome>   # release assinada = instalador offline
xvfb-run -a node scripts/check-d3.mjs               # instala a release sem rede e abre o runtime instalado
```

O pacote `electron` não baixa mais o runtime sozinho: o `postinstall` desta pasta roda `node node_modules/electron/install.js`, que baixa o Electron fixado e confere o checksum publicado.

- `src/main.mjs`: processo principal (janelas, origem `eevl://local/`, bloqueio de rede, permissões, IPC).
- `src/preload.cjs`: API mínima exposta à página (`window.eevlDesktop`); o processo principal confere quem pede.
- `src/catalog.mjs`: estados do catálogo (instalado ou online) e endereço online de cada app (testado em `tests/desktop-catalog.test.mjs`).
- `src/host-rules.mjs`: arquivos dados pelo sistema, permissões e janelas fora das telas (testado em `tests/desktop-host-rules.test.mjs`).
- `src/store.mjs`: releases assinadas, loja instalada, instalar e desinstalar (testado em `tests/desktop-store.test.mjs`).
- `src/package-store.mjs`: leitura, verificação e resolução de arquivos do pacote (Node puro, testado em `tests/desktop-package-store.test.mjs`).
- `scripts/build-package.mjs`: gera a instalação local a partir de `data/offline-manifest.json`.
- `src/online.mjs`: atualização online (D6), pedida no Launcher ou pela TI (testado em `tests/desktop-online.test.mjs`).
- `src/ai.mjs` e `src/chat/`: chat de IA (D8), o painel ao lado das janelas e os provedores (testado em `tests/desktop-ai.test.mjs`).
- `src/mcp.mjs`: servidor MCP local para agentes de IA (D7, `--eevl-mcp`), sobre as ferramentas do AI Connection (testado em `tests/desktop-mcp.test.mjs`).
- `scripts/build-release.mjs`: release com `common`, um pacote por app e os runtimes, índice assinado com Ed25519.
- `scripts/fetch-runtime.mjs`: runtime do Electron de outra plataforma, conferido com o SHA-256 fixado no pacote `electron`.
- `scripts/split-release.mjs`: pasta de instalador de uma plataforma, com o próprio `SHA256SUMS` assinado.
- `scripts/build-installer.mjs` e `installer/eevl-desktop.nsi`: instalador `.exe` do Windows (NSIS).
- `scripts/eevl-install.mjs`: instalador offline e manutenção (`verify`, `install`, `uninstall`, `rollback`, `list`, `prune`, `update`).
- `keys/`: chaves públicas das releases oficiais (docs/EEVL-DESKTOP-D6-RELEASE.md).
- `scripts/check-d1.mjs` a `scripts/check-d8.mjs` e `scripts/check-d6-installer.mjs`: verificações no Electron real (`scripts/lib/harness.mjs` em comum).
- O Launcher é o próprio portal (`index.html`) com `assets/js/desktop-catalog.js`, que só carrega no desktop.
