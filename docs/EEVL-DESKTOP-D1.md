# EEVL Desktop — D1: FastSim instalado rodando no Electron sem rede

**Estado:** prova de conceito da etapa D1 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; ainda na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)). Não é um produto instalável: o empacotador modular e o instalador ficam para D3, o Launcher para D2.

## O que a D1 entrega

- **Runtime:** [desktop/](../desktop/README.md), um app Electron (MIT) com versão fixada em `desktop/package-lock.json` (Electron 45.8.3, Chromium 156). O código do FastSim é o mesmo da web e da PWA, sem cópia nem adaptação; a web continua igual e não depende do desktop.
- **Pacote instalado:** `desktop/scripts/build-package.mjs` copia para `artifacts/desktop/packages/local/` (desde a D2; na D1 era `packages/fast-sim/`) exatamente os arquivos que `data/offline-manifest.json` lista para o FastSim (a mesma lista da PWA, sem segunda lista manual) e grava `eevl-package.json` com o commit, tamanho e SHA-256 de cada arquivo e um hash do pacote inteiro.
- **Origem local:** `eevl://local/`, protocolo próprio do Electron (padrão, seguro, com fetch e código em cache; sem service worker). Serve somente os arquivos listados no pacote e confere o hash de cada um antes de servir. Ao abrir, o runtime verifica o pacote inteiro; um arquivo alterado, ausente ou que seja um link para fora impede a abertura.
- **Sem rede no caminho local:** toda requisição http(s)/ws da sessão local é recusada e registrada, e o corretor ortográfico (que baixaria dicionários) fica desligado. Uma dependência que faltasse apareceria como falha, nunca como download silencioso.
- **Estado no app:** o botão de offline passa a mostrar "Instalado neste computador" (`offlineDesktop`, pt-BR/en/es) quando a página vem do pacote instalado; a PWA segue com o comportamento atual.

## Fronteira de segurança

- Renderizadores com `contextIsolation`, `sandbox`, sem Node (`nodeIntegration: false`, também em subframes), sem `webview`, com a CSP que a própria página já declara (sem `unsafe-eval`; os Workers por Blob URL continuam permitidos como na web).
- Preload mínimo e somente leitura: `window.eevlDesktop = {host, apiVersion, installed, info()}`. `info()` é o único IPC e só responde ao frame principal da origem local (o processo principal confere o frame remetente).
- Navegação e novas janelas só dentro de `eevl://local/`; links `https://` do app (referências, repositório) vão para o navegador do sistema; qualquer outro esquema é recusado. Frames só navegam para a origem local, `about:`, `blob:` da origem local e `data:`.
- Permissões negadas (câmera, microfone, localização, notificações, dispositivos), exceto tela cheia e escrita na área de transferência.
- Caminhos: decodificados e validados (sem `..`, `\`, caminho absoluto, segmento vazio) e servidos apenas se estiverem no manifesto; links simbólicos para fora do pacote são rejeitados.

## Como testar

```sh
cd desktop && npm ci && cd ..                 # instala o Electron fixado (só na pasta desktop)
node desktop/scripts/build-package.mjs fast-sim
npm --prefix desktop start -- --eevl-app=fast-sim # abre o FastSim instalado (sem a opção, abre o Launcher: D2)
xvfb-run -a node desktop/scripts/check-d1.mjs --smoke   # ou --full (Linux sem tela)
# com a rede da máquina removida de verdade (Linux, root; o Electron roda como usuário comum por causa do sandbox):
sudo unshare -n -- sudo -u "$USER" env "PATH=$PATH" xvfb-run -a node desktop/scripts/check-d1.mjs --smoke --expect-no-network
```

O checador usa o protocolo DevTools por pipe (`--remote-debugging-pipe`), sem nenhum socket, então funciona dentro de `unshare -n` sem rede nem loopback. `--expect-no-network` recusa rodar se a máquina ainda alcançar a internet. O relatório fica em `artifacts/desktop/d1-report.json`. Na CI, [.github/workflows/desktop.yml](../.github/workflows/desktop.yml) roda o modo smoke com a rede removida quando o desktop ou o conteúdo do pacote muda; os testes de Node da pasta (`tests/desktop-*.test.mjs`) entram no conjunto normal.

## O que foi testado (01/01/2027)

Ambiente: contêiner Linux x64 na nuvem, Xvfb (renderização por software), Node 22.24, Electron 45.8.3. Rede da máquina removida com `unshare -n` (o checador confirmou que a internet estava inalcançável), perfil novo e vazio em cada execução, sandbox do Chromium ativo (Electron rodando como usuário comum). Pacote: 1263 arquivos, 20,2 MiB.

| Verificação | Resultado |
|---|---|
| Primeira abertura sem rede e com perfil vazio | FastSim pronto em 1,5 a 2,0 s desde o início do processo |
| Versão executada | `eevlDesktop.info()` devolve o commit e o hash do pacote em disco; origem `eevl://local` |
| Exemplos (modo full) | os 33 exemplos abrem; os transitórios simulam com gráficos, fluxo de carga e RMS dão resultado, o RMS-only abre; RL também em pt-BR e es |
| Regressão numérica | exemplo RL rodado no Electron comparado ao mesmo modelo no motor em Node: 4 sinais x 401 pontos, diferença relativa máxima 0 (tolerância 1e-9) |
| Ajuda | página e artigo de componente traduzidos em en, es e pt-BR |
| C para WASM | bloco Simple C compilado e executado sem rede (3·2+1 = 7), com o compilador do pacote |
| Workers | simulação, compilador e Worker por Blob URL funcionam na origem local |
| Nada fora do pacote | nenhuma requisição à rede e nenhum arquivo pedido que o pacote não tenha (só os caminhos das verificações negativas) |
| Fronteiras | página sem `require`/`process`/`module`/`Buffer`; API do preload só com as chaves previstas (4 na D1, 7 desde a D2); fetch externo, `window.open` externo, iframe externo e navegação externa recusados; `eevl-package.json`, código do desktop e caminhos com `..`/`%2e%2e`/`%5c` recusados; service worker recusado; iframe da mesma origem sem acesso ao preload; segunda janela do pacote abre |
| Pacote alterado | um byte a mais no arquivo de entrada: o runtime não abre (código 3) e registra o arquivo alterado |

**Medidas** (Linux x64, Xvfb, valores deste ambiente): runtime Electron 273 MiB em disco, pacote FastSim 20,2 MiB, verificação do pacote na abertura ~0,35 s. Memória somada de todos os processos (main, renderizador, GPU, utilitários): ~580 MiB com o FastSim aberto e ~1,2 a 1,5 GiB de pico depois de rodar os exemplos; a soma conta a memória compartilhada mais de uma vez, então é um limite superior.

## O que não foi testado aqui

- Windows, macOS e ARM64; instalador real; máquinas do laboratório; contas sem privilégio administrativo e perfis temporários da universidade.
- Aceleração por GPU, projetor e vários monitores (o Xvfb não tem GPU nem monitores reais).
- Comparação de desempenho com o mesmo caso no Chrome da web e memória com várias janelas abertas ao mesmo tempo.
- Lecture com FastSim embutido, Scripts e os demais apps (D5).

## Inventário do que o pacote não materializa

Levantado nos arquivos do pacote (referências a endereços externos) e confirmado pelo checador, que registra toda requisição recusada ou arquivo ausente: no modo full, nenhum recurso obrigatório ficou de fora.

| Recurso | Consumidor | Forma de carregamento | Impacto no desktop (D1) | Ação pendente |
|---|---|---|---|---|
| Abrir de link: `raw.githubusercontent.com`, `gist.githubusercontent.com`, `cdn.jsdelivr.net` | `assets/js/remote-file.js`, menu Abrir de link do FastSim | `fetch` sob pedido da pessoa | recusado: abrir modelo por link não funciona no desktop | decisão 2 abaixo |
| Bibliotecas e arquivos por link (`library('https://…')`, `files remote(…)`) | `assets/js/evlm/files.js`, `assets/js/evlm/pack.js`, `experiments/fast-sim/app.js` | `fetch` ao abrir um modelo que os declara | recusado: a carga desses recursos falha; modelos e bibliotecas locais funcionam | decisão 2 abaixo |
| Links externos (DOI, repositório, citação, compartilhar) | `assets/js/citation.js`, `assets/js/cite-button.js`, `assets/js/ui/share-link-dialog.js`, `assets/js/ui/work-dialog.js` | âncora ou `window.open` | abrem no navegador do sistema (só `https://`) | nenhuma |
| Download offline pela PWA | `assets/js/offline.js`, `service-worker.js` | service worker e Cache Storage | substituído pelo pacote instalado (`offlineDesktop`); service worker desligado na origem local | nenhuma |
| Portal e outros apps | link "Página principal" (`index.html`) | navegação | o portal abre, mas os outros apps não estão no pacote (não encontrado) | D2 (Launcher) |
| FastSim embutido em aulas | Lecture | iframe | fora do piloto D1 | repetir com aulas reais em D5 |

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Protocolo próprio ou servidor loopback.** Recomendo manter o protocolo `eevl://local`: módulos ES, fetch, Workers, Blob URLs, WASM e a CSP das páginas funcionaram sem mudança, e não há porta aberta na máquina. O loopback fica só como alternativa, se algum app falhar no protocolo.
2. **Rede nos apps locais.** Hoje tudo é recusado, então "Abrir de link" e bibliotecas por link não funcionam no desktop. Recomendo, no D2, liberar só as três origens de "Abrir de link" (as mesmas que a CSP do FastSim já permite) quando a pessoa pede, com aviso de que precisa de internet, e manter o resto bloqueado.
3. **Uma origem para todos os apps locais.** Recomendo uma única origem `eevl://local`, como no site (dados e preferências compartilhados entre apps, e o Lecture embute FastSim e Scripts), com conteúdo online e aulas importadas em sessões separadas, conforme o plano.
4. **Versão do Electron.** Fixei a 45.8.3 (a estável mais recente no npm hoje). Recomendo acompanhar a linha estável com suporte de segurança, atualizando por PR com este checador.
5. **Alvos depois da D1.** Recomendo seguir o plano: Windows x64 e Linux x64 primeiro. A ferramenta de instalador fica para a D3, depois de auditar licença e tamanho.
