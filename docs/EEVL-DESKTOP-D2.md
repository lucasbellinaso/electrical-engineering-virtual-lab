# EEVL Desktop — D2: Launcher e catálogo híbrido

**Estado:** etapa D2 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [D1](EEVL-DESKTOP-D1.md).

## O que a D2 entrega

- **O Launcher é o portal do site.** O runtime abre o `index.html` do pacote instalado: mesmo catálogo (`data/simulators.json`), categorias, miniaturas, busca, filtros, destaques, identidade visual e idiomas da web. `assets/js/desktop-catalog.js` só carrega no desktop (o `app.js` confere o host) e acrescenta a cada cartão o estado do aplicativo. Não há segunda lista de aplicativos.
- **Estados:** **Instalado** (abre do disco, sem internet; mostra o tamanho instalado) e **Online** (abre o site numa janela separada; precisa de internet). O botão principal abre a versão local sem consultar servidor. O estado **Instalável** depende do índice de pacotes e do instalador da D3: até lá, um aplicativo não instalado aparece como Online.
- **Janelas independentes:** cada aplicativo instalado abre numa janela própria, sem vínculo com o Launcher (`window.opener` nulo), e o Launcher continua aberto. `--eevl-app=<id>` abre um aplicativo instalado direto, para atalhos.
- **Janelas online isoladas:** o site abre numa sessão própria (`persist:eevl-online`: cookies e armazenamento separados dos locais), sem preload, sem permissões e sem acesso ao protocolo `eevl:`. O endereço vem do catálogo e do `data/citation.json` do pacote, nunca da página. A navegação fica dentro do endereço do site, e links para fora vão ao navegador do sistema. A mesma regra (`navigationAllowed` em `desktop/src/catalog.mjs`) vale para qualquer origem da navegação: link, script ou **redirecionamento do servidor** (`will-redirect`), no quadro principal e nos quadros internos.
- **Instalação local como um retrato coerente:** `desktop/scripts/build-package.mjs <id> [<id> ...]` monta `artifacts/desktop/packages/local/` com os aplicativos pedidos, o portal e as miniaturas do catálogo, tudo de um commit. O manifesto lista cada aplicativo (`apps`: entrada, arquivos, tamanho). A D3 troca isso por pacotes modulares.
- **Portal offline completo:** o sprite dos ícones de categoria (`assets/icons/categories.svg`), que o portal carrega por um endereço calculado, entrou na parte comum de `data/offline-manifest.json`. Isso corrige também o portal na PWA.

## Canal privilegiado

- `window.eevlDesktop` passa a ter `catalog()`, `openApp(id)` e `openOnline(id)` (API 2). O processo principal só responde ao frame principal de uma janela local cuja página seja o Launcher. As janelas de aplicativo só podem perguntar o que está rodando (`info()`).
- Os ids são validados: `openApp` só abre aplicativos instalados, e `openOnline` só abre aplicativos do catálogo, no endereço do site.
- Um iframe com origem opaca (`sandbox` sem `allow-same-origin`) não alcança a API da página que o contém; o checador confirma.
- **Limite conhecido:** um iframe da mesma origem tem acesso à janela que o contém (regra da web), então alcança a API do Launcher pelo `parent`. Hoje a API do Launcher só abre janelas de aplicativos já instalados ou do site, então o risco é baixo. Por isso, conteúdo importado (aulas, bibliotecas de terceiros) precisa ser mostrado em origem ou sessão separada antes de existir qualquer operação privilegiada com dados (arquivos na D4, MCP na D7), conforme a seção 6 do plano. O checador registra esse comportamento no relatório (`sameOriginFrameSeesApi`).

## Como testar

```sh
node desktop/scripts/build-package.mjs fast-sim
npm --prefix desktop start                       # Launcher
xvfb-run -a node desktop/scripts/check-d2.mjs    # com rede removida: ver docs/EEVL-DESKTOP-D1.md
```

A CI (`.github/workflows/desktop.yml`) roda D1 e D2 com a rede da máquina removida.

## O que foi testado (01/01/2027)

Mesmo ambiente da D1 (Linux x64 na nuvem, Xvfb, `unshare -n`, perfil vazio, sandbox do Chromium ativo):

| Verificação | Resultado |
|---|---|
| Launcher sem rede | 28 aplicativos do catálogo, FastSim como Instalado e os demais como Online; pronto em ~0,8 s |
| Idiomas e busca | estados traduzidos em en, pt-BR e es; a busca do portal funciona no catálogo local |
| Aplicativo instalado | FastSim abre em janela própria a partir do pacote, sem `opener`; o Launcher continua aberto |
| Aplicativo online | abre `…/simulators/control-systems/siso/index.html` do site numa sessão separada, sem API do desktop e sem ler arquivos locais (sem rede aqui, a página em si não carrega) |
| Redirecionamentos | com um servidor desta máquina no lugar do site (`EEVL_DESKTOP_TEST_SITE`, aceito só nos checadores e só `http://127.0.0.1`): o redirecionamento dentro do site é seguido; o que leva para fora é recusado no quadro principal (a página fica onde estava) e num quadro interno; nada de fora é carregado |
| Canal privilegiado | ids inválidos, aplicativo não instalado e id fora do catálogo recusados; janela de aplicativo não abre janelas; iframe opaco bloqueado |
| Nada fora do pacote | nenhum arquivo faltando (o sprite de categorias faltava e foi corrigido) e nenhuma requisição à rede das janelas locais |
| Memória | ~930 MiB somando processos com Launcher, FastSim e a janela online abertos (limite superior, conta memória compartilhada mais de uma vez) |

**Não testado aqui:** a página online carregando de fato (o ambiente não alcança o site), Windows e demais plataformas, atalho do sistema operacional e associação de arquivos (D4), favoritos e recentes próprios do desktop (o portal não tem favoritos; a lista "recentes" do portal é a dos aplicativos mais novos).

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Launcher = portal do site.** Recomendo manter: reaproveita tudo da web e evita um segundo catálogo. A alternativa, uma página própria do Launcher, só valeria se ele precisar de algo que o portal não deva ter.
2. **Janela online ou navegador do sistema.** Recomendo a janela online isolada (como está), com link para o navegador do sistema fora do site.
3. **Iframes da mesma origem.** Recomendo que aulas e bibliotecas importadas rodem em origem separada (por exemplo `eevl://imported/`) antes da D4; até lá, a API do Launcher não ganha operações com dados.
