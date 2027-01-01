# EEVL Desktop — D7: servidor MCP local para agentes de IA

**Estado:** etapa D7 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seções 7 e 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [D6](EEVL-DESKTOP-D6-RELEASE.md). O chat de IA integrado é a D8.

## O que entrega

- **Servidor MCP por stdio** (`eevl-desktop --eevl-mcp`, `desktop/src/mcp.mjs`). O agente do computador inicia o EEVL Desktop como um servidor MCP, e as mensagens vão pela entrada e saída padrão, uma por linha (MCP 2025-06-18, aceitando também 2025-03-26 e 2024-11-05). Não há porta de rede aberta nem transporte HTTP. Um agente remoto não tem como chegar.
- **As ferramentas são as do AI Connection** (`experiments/ai-connection/tools.json`), rodadas pelo mesmo `runner.js` da página web, numa janela oculta do runtime com a rede bloqueada. Não há outro motor. As ferramentas oferecidas são só as testadas no desktop e cujo aplicativo está instalado:
  - `script-studio_run` e `script-studio_help` (EEVL Scripts);
  - `evlm_catalog`, `evlm_validate`, `evlm_simulate` e `fastsim_sep_run` (FastSim);
  - `mrac-design_simulate` (MRAC Design);
  - `eevl_apps`, que lista os aplicativos instalados e a versão.

  O esquema de entrada de cada uma vem das descrições do catálogo. Uma ferramenta nova do catálogo só entra depois de entrar na lista do servidor e no checador.
- **Desligado até a pessoa ligar.** No fim do Launcher há a seção "Agentes de IA (MCP)", com duas escolhas:
  - "Permitir que agentes de IA deste computador usem o EEVL": libera a leitura (catálogos, ajuda, conferir um modelo);
  - "Também executar scripts e simulações".

  A escolha fica no perfil da pessoa (`mcp.json`) e é lida de novo a cada pedido. Desligar no Launcher interrompe uma execução em andamento. A TI pode fechar para o computador inteiro com `{"mcp": "off"}` no `policy.json` (D6). O arquivo também é lido de novo a cada pedido e vigiado enquanto o servidor roda: fechar nele interrompe uma execução em andamento e recusa as próximas, sem reiniciar nada. Um `policy.json` inválido ou que não pode ser lido também fecha. Os botões do Launcher leem o arquivo na hora.
- **Como conectar:** a seção mostra o comando do Claude Code (`claude mcp add eevl -- <runtime> --eevl-mcp`) e o JSON para os outros clientes, com o caminho do runtime instalado. No Linux vai junto `--ozone-platform=headless`, para funcionar sem tela (num terminal ou num servidor).
- **Limites:**
  - uma execução por vez: uma segunda recebe "outra execução em andamento";
  - cancelamento pelo cliente (`notifications/cancelled`): a execução para, o Worker termina e não há resposta, como o protocolo pede. Cancelada enquanto a janela de ferramentas ainda abre, a execução nunca começa. A vaga só fica livre quando a página parou de fato; um pedido que chega nesse meio tempo espera (até 15 s) em vez de ser recusado. Enquanto espera, ele já conta como execução: pode ser cancelado (sem resposta), é recusado se a permissão ou a política forem retiradas, seu id não pode ser repetido, só um pedido espera por vez, e as permissões são lidas de novo antes de ele começar. Se a página não parar em 10 s, a janela é fechada;
  - 120 s por pedido, além dos prazos do próprio runner (30 s para scripts, 60 s para simulações);
  - 48 MiB por mensagem (arquivos em `input.files`) e 8 MiB de resultado.
- **Nenhuma pasta do computador é lida.** O campo `folder` da página web (a pasta de projeto escolhida no navegador) não existe aqui e é recusado com explicação. Os arquivos vão dentro do pedido, no formato `eevl-files/1`. Uma pasta autorizada pela pessoa fica para a D8.
- **Ao lado do Launcher.** O servidor roda com um perfil do Chromium próprio (`mcp-session` dentro do perfil da pessoa), sem janela visível e sem disputar o perfil do Launcher aberto. Quando o agente fecha a conexão, o processo termina. Enquanto roda, ele registra as versões que está usando, então uma atualização não as apaga (D6).

## O que foi testado (01/01/2027)

Linux x64 na nuvem, Xvfb, rede da máquina removida com `unshare -n` (`desktop/scripts/check-d7.mjs`):

| Verificação | Resultado |
|---|---|
| Desligado por padrão | `initialize` responde; nenhuma ferramenta listada; uma chamada diz que a pessoa liga no Launcher |
| Chaves do Launcher | com o Launcher aberto ao mesmo tempo: a leitura dá 4 ferramentas (um script é recusado); executar dá 8; a configuração do agente aparece para copiar |
| Ferramentas | `A*A` certo; o exemplo do catálogo de cada uma das 7 ferramentas roda e responde `ok` |
| Cancelar, uma por vez, revogar | a execução cancelada não recebe resposta e a próxima responde em menos de 1 s; uma segunda execução simultânea é recusada; desmarcar "executar" no Launcher interrompe a execução em andamento; desligar tudo esvazia a lista |
| Política alterada com o servidor rodando | `{"mcp": "off"}` gravado no arquivo durante uma execução: ela para (cerca de 0,2 s), a próxima chamada é recusada com o motivo da TI e a lista fica vazia; arquivo inválido mantém fechado |
| Mensagens recusadas | texto que não é JSON, método desconhecido, a pasta da página web, ferramenta e campo desconhecidos |
| Rede e saída | nenhum pedido saiu da sessão local; toda linha da saída padrão é uma mensagem JSON; fechar a entrada encerra o processo com código 0 |
| Política | `{"mcp": "off"}` fecha, qualquer que seja a escolha da pessoa |
| Release instalada | o runtime da loja com `--eevl-mcp` (release assinada com FastSim, Scripts e AI Connection): 7 ferramentas, sem a do MRAC Design, que não estava instalado; um script roda |
| Cliente oficial | o cliente do SDK oficial do MCP (`@modelcontextprotocol/sdk` 1.32) lista as ferramentas e roda um script (na nuvem, com `--sdk`; o SDK não entra no repositório) |
| Claude Code | `claude mcp add` e `claude mcp list` (Claude Code 2.1): "eevl … Connected" |
| Revisão da #1085 (pedido em espera) | com barreiras, sem Electron: um pedido espera a vaga de uma execução cancelada; id repetido e um terceiro pedido recusados; a política desliga o acesso durante a espera: o pedido é recusado e nunca executa; cancelado durante a espera: sem resposta e nunca executa; "executar" desmarcado durante a espera (sem aviso ao servidor): recusado ao sair da espera |
| Testes de Node (`tests/desktop-mcp.test.mjs`) | configurações e política; ferramentas do catálogo (nomes MCP, esquema, pasta fora, só as testadas e instaladas); versão do protocolo, ping, métodos desconhecidos, JSON inválido, lote, id inválido, mensagem grande; permissões; argumentos; uma por vez, cancelamento sem resposta liberando a vaga só quando a página parou (um pedido no meio espera), cancelamento com a janela ainda abrindo (o executor nunca é chamado), página que não para (janela fechada), revogação; erro da ferramenta e resultado grande; divisão em linhas; configuração do cliente no Linux e no Windows, com aspas |

## O que só você consegue testar

- **Windows:** conectar o Claude Code ou o Codex ao EEVL instalado pelo `.exe`, com o comando mostrado no Launcher. A saída padrão de um programa Electron no Windows com pipes é o ponto a confirmar.
- Usar com o seu agente num caso real (por exemplo, pedir uma análise no EEVL Scripts ou uma simulação de um `.evlm`).

## Limites e o que fica para depois

- Sem pasta de projeto autorizada, sem edição do modelo aberto na tela e sem SISO: isso fica para a D8, com o chat, a aprovação por risco e o desfazer.
- Sem transporte HTTP. Se um dia for necessário, o plano pede só loopback, autenticação e conferência de Origin e Host.
- Um agente com acesso ao terminal do usuário pode mudar o `mcp.json` como o próprio usuário. As permissões valem para o que chega pelo MCP, não contra programas que já rodam como a pessoa. Contra isso, a política da TI é a proteção para o computador inteiro.

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Desligado por padrão, com leitura e execução separadas.** Recomendo manter, como o plano pede ("nenhum serviço MCP ativo por padrão sem habilitação").
2. **Só stdio.** Recomendo assim: os clientes atuais (Claude Code, Codex) iniciam o servidor por stdio, e não abrir porta evita toda a parte de autenticação local.
3. **AI Connection no release padrão.** O workflow de release passa a incluir o pacote `ai-connection` (as ferramentas e a página), sem o qual o servidor só oferece `eevl_apps`.
