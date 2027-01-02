# EEVL Desktop — D4: arquivos, associação de formatos e Modo Apresentador

**Estado:** primeira parte da etapa D4 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [D3](EEVL-DESKTOP-D3.md). O que falta da D4 está listado no fim.

## O que entrega

- **Arquivos pelos contratos da web.** Os aplicativos já usam a File System Access API (painel da pasta, Salvar, pasta de resultados), e o Chromium do Electron implementa essa API com os diálogos nativos do sistema. O host não cria outra API de arquivos: só governa as permissões (`desktop/src/host-rules.mjs`). As pastas que o sistema protege continuam fechadas, como no Chrome, e páginas online não recebem nada.
- **Quem recebe os privilégios.** A posição da projeção em outra tela (Window Management API) e pedir mais acesso a um arquivo sem o diálogo (`handle.requestPermission`) vão só para o documento de um aplicativo instalado (a entrada dele no pacote), no quadro principal da sua própria janela. Um quadro dentro dele (mesma origem ou opaco), outra página do pacote (ajuda, Launcher, projeção) ou um pedido sem origem não recebem. O pedido é julgado pelo quadro que o fez (`requestingUrl`), nunca pelo endereço da janela. Para o arquivo ou a pasta que a pessoa escolheu no diálogo do sistema, o Electron não diz qual janela ou quadro pergunta (verificado no runtime: a checagem chega sem `webContents`); aí a regra é a origem local e um caminho absoluto do sistema, e a escolha no diálogo é o consentimento. Por isso o pacote não pode exibir conteúdo importado (de um `.evlm` ou de uma aula) como página ativa na mesma origem; isso fica como regra para as próximas etapas. Antes desta correção o host recusava essa checagem e o Salvar pelo diálogo ficava parado sem gravar; agora está testado com o diálogo real.
- **Abrir pelo sistema (associação de formatos, atalhos e terminal).** `eevl-desktop modelo.evlm` (ou `.evlib`) abre o FastSim com o arquivo numa aba, do mesmo jeito que Abrir, com o mesmo limite (24 MiB, o do editor). Caminhos relativos são resolvidos na pasta em que aquele início foi feito (a do primeiro processo, ou a que o Electron informa no segundo início). O caminho vem da linha de comando, nunca da página. O arquivo é entregue uma vez só (`eevlDesktop.launchFiles()`) e só ao documento do aplicativo na janela aberta para ele; se a janela fechar ou for para outro documento antes, o arquivo é descartado. A leitura abre o arquivo uma vez e conta o que lê (um arquivo que cresce durante a leitura é recusado), sem bloquear num pipe, e cada arquivo tem a sua resposta (não encontrado, sem permissão, grande demais, ilegível), sem derrubar os outros. Com o runtime já aberto, um segundo início entrega o arquivo ao runtime existente, que abre uma janela nova (um runtime só); um segundo início que chega enquanto o runtime ainda está abrindo espera numa fila em vez de se perder. O registro da associação no sistema é feito pelo instalador do sistema operacional (decisão 2 da D3).
- **Modo Apresentador.** A projeção é uma janela do pacote (`assets/presenter/view.html`) e mantém o tamanho e a posição que a página pede (antes, o host impunha 1366×900 a toda janela nova). A página local pode usar a Window Management API, de modo que o código existente do Modo Apresentador posiciona a projeção na outra tela, como no Chrome com a permissão dada. Se uma tela é desconectada durante a aula, as janelas que ficaram fora de todas as telas saem da tela cheia e voltam centradas na tela principal. Não há protocolo de apresentação novo: é o do site.

## O que foi testado (01/01/2027)

Linux x64 na nuvem, Xvfb (uma tela), rede removida com `unshare -n`, perfil vazio, sandbox ativo (`desktop/scripts/check-d4.mjs`):

| Verificação | Resultado |
|---|---|
| Arquivo dado pelo terminal | `"antiwindup aula.evlm"` (caminho relativo, com espaço) iniciado na pasta dos modelos abre no FastSim numa aba; uma segunda chamada não recebe o arquivo de novo |
| Segundo início durante a abertura | `../my models/buck-aula.evlm`, iniciado de outra pasta enquanto o primeiro ainda abria, esperou na fila e abriu numa nova janela do mesmo runtime; o segundo processo termina |
| Arquivo ausente e grande demais | cada um na sua janela com a sua mensagem; o limite do host é o mesmo do editor (24 MiB) |
| Projeção | o botão do Modo Apresentador do FastSim abre `assets/presenter/view.html` como janela do pacote; uma janela pedida com 801×602 abre com esse tamanho |
| Fronteira da posição da projeção | concedida ao quadro principal do FastSim; um quadro dentro dele e a página de ajuda numa janela própria são recusados; quadros não têm a API do desktop |
| Diálogos reais do sistema | com o diálogo GTK operado pelo `xdotool` no Xvfb: Salvar grava o modelo no caminho escolhido (arquivo conferido no disco) e Abrir lê o modelo escolhido |
| Nada fora do pacote | nenhum arquivo faltando, nenhuma rede |
| Testes de Node (`tests/desktop-host-rules.test.mjs`) | caminhos relativos, com espaço e de pastas diferentes; leitura: ausente, pasta, sem permissão (como usuário comum), acima do limite, exatamente o limite, arquivo que cresce durante a leitura, pipe; documento de aplicativo vs. ajuda, Launcher, outra origem e origem opaca; permissões por quadro e documento, locais e online; checagem do diálogo; janela fora de todas as telas volta à principal |

## O que não foi testado aqui

- Os diálogos nativos do Windows (aqui foi o GTK do Linux) e a pasta de rede da universidade.
- Dois monitores reais, projetor, tela cheia e desconexão de monitor (o Xvfb tem uma tela só); a recuperação está testada só como cálculo.
- Windows: associação no registro, atalhos e pasta de rede da universidade.

## O que falta da D4

- Explorador de pastas próprio do desktop, pasta compartilhada entre aplicativos e monitoramento de alterações externas com detecção de conflito. Hoje cada aplicativo usa o seu painel da pasta (web), sem aviso de alteração externa.
- Revogar, pelo Launcher, o acesso dado a uma pasta.
- Arquivos recentes no nível do desktop e associação de formatos de outros aplicativos (Scripts e Lecture entram na D5).

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Continuar com a File System Access API** (o mesmo código da web) em vez de um adaptador de arquivos próprio do desktop. Recomendo continuar: funciona nos dois ambientes sem código duplicado. Um adaptador próprio só vale se o monitoramento de alterações externas exigir, o que pretendo avaliar na próxima parte.
2. **Formatos associados:** `.evlm` e `.evlib` ao FastSim agora. Recomendo acrescentar os do Scripts e do Lecture quando esses apps entrarem no pacote (D5).
