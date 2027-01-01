# EEVL Desktop — D6: atualização online e distribuição para a TI

**Estado:** primeira parte da etapa D6 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [D5](EEVL-DESKTOP-D5.md). O instalador `.exe` e o teste piloto no laboratório ficam para a próxima parte (fim deste documento).

## O que entrega

- **Release publicável online** (`desktop/scripts/build-release.mjs --online`): a pasta `online/` tem o índice assinado (`eevl-release.json` e `eevl-release.sig`, os mesmos bytes do instalador completo) e um arquivo por pacote (`<id>.eevlpkg`). É o conjunto plano de arquivos que uma GitHub Release publica. O índice assinado dá o tamanho e o SHA-256 de cada arquivo, então todo byte baixado está coberto pela assinatura. O arquivo do pacote não tem caminhos próprios: onde cada arquivo vai vem do manifesto assinado (gzip de `EEVLPKG1`, manifesto e o conteúdo dos arquivos na ordem do manifesto, `desktop/src/online.mjs`).
- **Número de série da release:** o índice tem `serial`, um inteiro que cresce a cada release (por padrão a hora do commit). A atualização online nunca vai para uma série menor ou igual à instalada; voltar atrás é com `rollback` (a versão anterior fica guardada) ou com o instalador completo de uma versão anterior, decisão da TI.
- **Só o que mudou é baixado.** O manifesto de cada pacote depende só dos seus arquivos (o commit em que eles mudaram por último, não o da release). Um pacote que não mudou é idêntico byte a byte na release seguinte e não é baixado de novo: numa release em que só o FastSim mudou, baixa-se só `fast-sim.eevlpkg` (6 MiB), não o `common` nem os outros apps.
- **Atualizar pelo Launcher, quando a pessoa pede.** Uma linha no fim do Launcher: "Procurar atualizações". Nada é consultado na internet antes do clique. O host lê o índice (até 2 MiB), confere a assinatura com as chaves confiáveis do computador, o canal, a série e a versão fixada pela TI, e mostra "Versão X disponível (N MB para baixar)". Em "Atualizar", baixa os arquivos que mudaram (tamanho e hash conferidos durante o download), desempacota numa cópia de preparação e instala com a mesma transação do instalador offline (D3): tudo conferido antes de mudar qualquer coisa, a versão anterior guardada. As janelas abertas continuam com os arquivos que abriram (versões instaladas nunca são sobrescritas); a nova versão vale no próximo início, e o Launcher oferece "Reiniciar agora" (cada janela ainda pergunta sobre trabalho não salvo). O download roda no processo principal, numa sessão própria que nenhuma página usa, com o proxy do sistema. Os redirecionamentos (o GitHub Releases manda para o seu armazenamento, com um endereço assinado e com parâmetros) são seguidos um a um, no máximo 5, e cada um precisa continuar em `https` e sem credenciais. Na hora de instalar, já sob a trava da instalação, a versão instalada e o arquivo de política são lidos de novo. A atualização para sem mudar nada se outra atualização (a janela de manutenção, outra janela) instalou uma release igual ou mais nova nesse meio tempo. Também para se a TI, desde a procura, desligou as atualizações, mudou o canal, fixou outra versão ou trocou o endereço, ou se o arquivo não pode ser lido.
- **Política da TI** (`policy.json` ao lado das chaves confiáveis: `/etc/eevl/policy.json` no Linux, `%ProgramData%\EEVL\policy.json` no Windows): desligar as atualizações, fixar uma versão (por exemplo, a do semestre), mudar o canal ou o endereço (um espelho interno). Sem chave confiável instalada no sistema, as atualizações ficam desligadas. Uma instalação que o usuário não pode gravar (por máquina, em `Program Files`) mostra que há versão nova e que a TI atualiza.
- **Atualizar numa janela de manutenção:** `eevl-install update --to <instalação> [--check]`, com o mesmo fluxo, para a TI rodar com privilégio de administrador.
- **Versões em uso não somem.** Nenhuma instalação ou atualização apaga versões antigas por conta própria. Cada runtime aberto deixa um registro (`store/leases`) das versões que está lendo, onde pode gravar. `eevl-install prune --to <instalação>` remove só o que ninguém usa: nem o conjunto ativo, nem o anterior (para o rollback), nem as versões registradas por um runtime ainda aberto. Registros de processos que já terminaram são descartados. Desinstalar um aplicativo também só tira do conjunto ativo; os arquivos saem no `prune`. O runtime lê o conjunto ativo uma vez, registra exatamente essas versões e abre essa mesma leitura (`openForRuntime`). Um `prune` que já corria quando o registro foi gravado pode não tê-lo visto. Por isso o `prune` deixa um marcador (`store/pruning.json`) antes de ler os registros, e o runtime, depois de gravar o seu, espera o marcador sair e confere que todas as versões lidas continuam no disco; se alguma sumiu, devolve o registro e recomeça com uma leitura nova. Se o `prune` ainda corre quando a espera acaba (60 s), o runtime devolve o registro e não abre: pede para abrir o EEVL de novo depois da manutenção, sem tentar outra leitura. Um marcador de outro computador (pasta compartilhada) conta sempre, qualquer que seja a idade: só aquele `prune`, ou um administrador, o remove. O `prune` também poupa o download de uma atualização cujo processo ainda roda.

  **Instalação somente leitura:** aí o runtime não consegue gravar o registro (anota `lease-failed` no relatório) e não participa dessa coordenação. Nessa instalação, o `prune` e a desinstalação **exigem** que todos os EEVL estejam fechados, em todos os computadores que usam a pasta; não há como o EEVL garantir isso sozinho.
- **Runtime:** a atualização online troca os pacotes (aplicativos e portal). Quando a release nova também mudou o programa (Electron e o host), o Launcher e o `update` avisam que ele vem pelo instalador completo, que confere a pasta inteira (D3). É o que o plano pede: a atualização do Launcher/Electron separada da dos pacotes.

## Guia para a TI

### Chave e pasta de confiança (uma vez por computador)

A chave pública institucional (`lab.pem`, decisão 1 da D3) vai para a pasta que só administradores gravam. Confira a impressão digital com a publicada (o instalador mostra a mesma):

```sh
sudo mkdir -p /etc/eevl/trust && sudo cp lab.pem /etc/eevl/trust/        # Windows: %ProgramData%\EEVL\trust\lab.pem
openssl pkey -pubin -in /etc/eevl/trust/lab.pem -outform DER | sha256sum  # impressão digital
```

### Instalação por pendrive ou rede interna

Confira a pasta antes de rodar qualquer coisa dela (D3), depois instale:

```sh
openssl pkeyutl -verify -pubin -inkey /etc/eevl/trust/lab.pem -rawin -in SHA256SUMS -sigfile SHA256SUMS.sig
sha256sum -c --quiet SHA256SUMS
sudo ./install.sh --to /opt/eevl                          # Windows: install.cmd --to "C:\Program Files\EEVL"
```

A instalação fica somente leitura para os alunos; projetos, preferências e dados ficam no perfil de cada usuário, e atualizar ou desinstalar nunca os apaga. Reinstalar uma release completa mais nova pelo mesmo caminho atualiza sem rede.

### Política do laboratório

```json
{"updates": "off"}
```

desliga as atualizações (o botão mostra que estão desligadas e nada é consultado na internet). Para fixar a versão do semestre e deixar a atualização só para ela:

```json
{"updates": "manual", "pin": "0.1.0+0123456789ab"}
```

Outros campos: `"channel": "stable"` (recusa releases de outro canal) e `"url": "https://espelho.interno/eevl"` (um espelho com os arquivos de `online/`; só `https`). Sem política: atualização manual a partir de `https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/releases/download/desktop-stable`, uma release do GitHub com nome fixo que guarda os arquivos online da última release publicada do Desktop (o workflow da segunda parte copia os arquivos para lá quando uma release `desktop-v*` é publicada). Não é `releases/latest`, porque essa é a release mais nova do repositório inteiro e pode ser uma do site, sem estes arquivos.

### Atualizar numa janela de manutenção

```sh
sudo /opt/eevl/runtime/eevl-desktop /opt/eevl/runtime/resources/app/scripts/eevl-install.mjs update --to /opt/eevl --check
sudo /opt/eevl/runtime/eevl-desktop /opt/eevl/runtime/resources/app/scripts/eevl-install.mjs update --to /opt/eevl
```

com `ELECTRON_RUN_AS_NODE=1` no ambiente (no Windows, `set ELECTRON_RUN_AS_NODE=1` e `eevl-desktop.exe`). Atrás de um proxy: `NODE_USE_ENV_PROXY=1` com `HTTPS_PROXY`. Para voltar: `eevl-install.mjs rollback --to /opt/eevl`.

## O que foi testado (01/01/2027)

Linux x64 na nuvem, Xvfb, rede da máquina removida com `unshare -n` e só a interface local ligada, um servidor desta máquina no lugar do GitHub Releases, chaves efêmeras (`desktop/scripts/check-d6.mjs`):

| Verificação | Resultado |
|---|---|
| Releases com arquivos online | v1 do commit atual e v2/v3 de um clone do mesmo commit com a ajuda do FastSim alterada; `common` 0,1 MiB e `fast-sim` 6,1 MiB comprimidos |
| Nada sem pedir | o Launcher aberto não faz nenhum pedido ao servidor |
| Procurar e atualizar | a procura lê só o índice e a assinatura; encontra a v2 com só o `fast-sim` mudado; a atualização baixa só `fast-sim.eevlpkg`; o FastSim aberto continua com a versão que abriu; no próximo início a ajuda nova aparece; depois, "versão mais recente" |
| Download alterado | um byte trocado no arquivo do pacote é recusado, a mensagem aparece e a instalação continua na v2 |
| Política e instalação gerenciada | com `updates: off`, o botão mostra que estão desligadas e nada é pedido; com a loja somente leitura, a versão nova aparece como tarefa da TI, sem botão Atualizar |
| Revisão da #1080 | redirecionamento 302 para um endereço com parâmetros assinados seguido (nos testes de Node e no Electron, pela pilha de rede do Electron); redirecionamento para `http` recusado; versão aberta por um runtime lida depois de duas atualizações (v1→v2→v3) e poupada pelo `prune` até o registro ser devolvido; atualização antiga encontrada antes de outra mais nova ser instalada é recusada na hora de instalar, assim como uma versão fixada depois da procura; o runtime deixa o registro ao abrir |
| Segunda revisão da #1080 | com barreiras: o runtime lê o conjunto v1 e para antes de registrar; duas atualizações (v1→v2→v3); um `prune` lê os registros (ainda sem o do runtime) e só então deixa o runtime registrar; o runtime espera o `prune`, vê que a v1 sumiu, relê e abre a v3, com o registro igual ao que abriu. Com a instalação sendo removida, nada abre, instala nem limpa. O endereço de atualização trocado no arquivo de política entre a procura e a instalação também faz a atualização parar |
| Terceira revisão da #1080 | com barreiras: o `prune` é segurado além da espera do runtime; o runtime devolve o registro, não abre nem tenta outra leitura, e o `prune` segue e remove a v1. Marcador de `prune` de outro computador, de 2020: o runtime não abre até o marcador sair |
| Testes de Node (`tests/desktop-online.test.mjs`) | arquivo do pacote: mesmo pacote dá o mesmo arquivo, dados a mais, cortado, byte trocado, manifesto diferente do assinado, maior do que o anunciado, não gzip; endereço só `https` (ou desta máquina nos testes), sem credenciais; política; só o pacote mudado baixado, instalação em uma transação, versão anterior guardada, sem rebaixar; versão fixada, atualizações desligadas, sem chave, outro canal, assinatura de outra chave, índice sem assinatura; download alterado, cortado no meio, maior que o anunciado, erro 500 e arquivo trocado no servidor depois da procura, sempre sem mudar a instalação; `eevl-install update --check` e `update` |

## Limites e o que fica para a próxima parte

- **Instalador `.exe` (decisão 2 da D3):** empacotar a mesma pasta com electron-builder (NSIS, instalação silenciosa por máquina, atalhos e desinstalação do sistema, associação de `.evlm`/`.evlib`), depois de auditar as dependências dele, com build no runner Windows do GitHub Actions. Isso também resolve a primeira instalação sem conferência manual com OpenSSL quando o `.exe` for assinado.
- **Workflow de release:** publicar o conteúdo de `online/` e o instalador completo numa GitHub Release a partir de uma tag, assinando com a chave institucional guardada num ambiente protegido com aprovação manual. Nada disso roda em PR, e nenhuma chave entra no repositório.
- **Atualização do runtime online:** fica pelo instalador completo; trocar o Electron em uso pede um passo fora do processo (no próximo início), a avaliar depois do piloto.
- **Piloto no laboratório:** duas contas sem privilégio, perfis descartáveis, rede desligada, instalação pelo pendrive e pela rede interna, versão fixada. Só você consegue fazer.
- Medir o tráfego real (instalação individual versus uma cópia do instalador completo distribuída internamente), como o plano pede, depois da primeira release publicada.

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Atualização só quando a pessoa pede** (ou pela TI), sem procurar sozinho ao abrir o Launcher. Recomendo assim: nenhum acesso à internet sem pedido, como o plano pede, e nada muda durante uma aula. Uma procura automática semanal pode ser uma opção da política depois.
2. **Número de série = hora do commit** por padrão. Recomendo manter: cresce sozinho e não precisa de controle manual; o `--serial` permite corrigir um caso especial.
3. **Endereço padrão:** a release fixa `desktop-stable` do repositório, atualizada a cada release do Desktop publicada. Recomendo assim, porque `releases/latest` pega também as releases do site (já existe a `v1.0.0`).
