# EEVL Desktop — D4: arquivos, associação de formatos e Modo Apresentador

**Estado:** primeira parte da etapa D4 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [D3](EEVL-DESKTOP-D3.md). O que falta da D4 está listado no fim.

## O que entrega

- **Arquivos pelos contratos da web.** Os aplicativos já usam a File System Access API (painel da pasta, Salvar, pasta de resultados), e o Chromium do Electron implementa essa API com os diálogos nativos do sistema. O host não cria outra API de arquivos: só governa as permissões. Uma página local recebe acesso somente ao arquivo ou à pasta que a pessoa escolheu (o Chromium só pede depois de uma escolha ou de um gesto). As pastas que o sistema protege continuam fechadas, como no Chrome, e páginas online não recebem nada (`desktop/src/host-rules.mjs`).
- **Abrir pelo sistema (associação de formatos e atalhos).** `eevl-desktop modelo.evlm` (ou `.evlib`) abre o FastSim com o arquivo numa aba, do mesmo jeito que Abrir, com o mesmo limite de tamanho. O caminho vem da linha de comando, nunca da página, e o arquivo é entregue uma vez só (`eevlDesktop.launchFiles()`). Com o runtime já aberto, um segundo início entrega o arquivo ao runtime existente, que abre uma janela nova (um runtime só). O registro da associação no sistema é feito pelo instalador do sistema operacional (decisão 2 da D3).
- **Modo Apresentador.** A projeção é uma janela do pacote (`assets/presenter/view.html`) e mantém o tamanho e a posição que a página pede (antes, o host impunha 1366×900 a toda janela nova). A página local pode usar a Window Management API, de modo que o código existente do Modo Apresentador posiciona a projeção na outra tela, como no Chrome com a permissão dada. Se uma tela é desconectada durante a aula, as janelas que ficaram fora de todas as telas saem da tela cheia e voltam centradas na tela principal. Não há protocolo de apresentação novo: é o do site.

## O que foi testado (01/01/2027)

Linux x64 na nuvem, Xvfb (uma tela), rede removida com `unshare -n`, perfil vazio, sandbox ativo (`desktop/scripts/check-d4.mjs`):

| Verificação | Resultado |
|---|---|
| Arquivo dado pelo sistema | `antiwindup-aula.evlm` de uma pasta do usuário (com espaço no nome) abre no FastSim numa aba; uma segunda chamada não recebe o arquivo de novo |
| Segundo início | `buck-aula.evlm` vai para o runtime já aberto, que abre uma nova janela do FastSim; o segundo processo termina |
| Projeção | o botão do Modo Apresentador do FastSim abre `assets/presenter/view.html` como janela do pacote; uma janela pedida com 801×602 abre com esse tamanho |
| Posição da projeção e diálogos | `window-management` concedido a páginas locais e `getScreenDetails()` responde; `showDirectoryPicker`, `showSaveFilePicker` e `showOpenFilePicker` presentes |
| Nada fora do pacote | nenhum arquivo faltando, nenhuma rede |
| Testes de Node (`tests/desktop-host-rules.test.mjs`) | formatos e caminhos aceitos; permissões locais e online (inclusive arquivo sem caminho); janela fora de todas as telas volta à principal |

## O que não foi testado aqui

- Os diálogos nativos de abrir e salvar e a gravação em disco (não dá para operar um diálogo do sistema no Xvfb): a regra de permissão está testada, mas a gravação real precisa de um teste seu.
- Dois monitores reais, projetor, tela cheia e desconexão de monitor (o Xvfb tem uma tela só); a recuperação está testada só como cálculo.
- Windows: associação no registro, atalhos e pasta de rede da universidade.

## O que falta da D4

- Explorador de pastas próprio do desktop, pasta compartilhada entre aplicativos e monitoramento de alterações externas com detecção de conflito. Hoje cada aplicativo usa o seu painel da pasta (web), sem aviso de alteração externa.
- Revogar, pelo Launcher, o acesso dado a uma pasta.
- Arquivos recentes no nível do desktop e associação de formatos de outros aplicativos (Scripts e Lecture entram na D5).

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Continuar com a File System Access API** (o mesmo código da web) em vez de um adaptador de arquivos próprio do desktop. Recomendo continuar: funciona nos dois ambientes sem código duplicado. Um adaptador próprio só vale se o monitoramento de alterações externas exigir, o que pretendo avaliar na próxima parte.
2. **Formatos associados:** `.evlm` e `.evlib` ao FastSim agora. Recomendo acrescentar os do Scripts e do Lecture quando esses apps entrarem no pacote (D5).
