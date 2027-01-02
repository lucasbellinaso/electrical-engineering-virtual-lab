# EEVL Desktop — D8: chat de IA dentro do EEVL (primeira parte)

**Estado:** primeira parte da etapa D8 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 7; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [D7](EEVL-DESKTOP-D7.md). A edição do modelo aberto na tela (aplicar mudanças no Canvas, no Script e no Lecture, com desfazer) é a próxima parte.

## O que entrega

- **Um painel de chat ao lado de qualquer janela local**: o Launcher e cada aplicativo (FastSim, Scripts, SisoApp, MRAC Design, Lecture e os outros instalados). Abre pelo botão de balão no cabeçalho de cada aplicativo (ao lado do botão de instalado), pelo botão "Abrir o chat de IA" do Launcher ou com Ctrl+Shift+Espaço. É um painel só, a página do próprio host (`desktop/src/chat`), e não um chat por aplicativo. Mostra só texto: nada do modelo ou das ferramentas vira HTML.
- **Provedores opcionais**, escolhidos pela pessoa nas configurações do painel:
  - Anthropic ou OpenAI, pela API, com o modelo que a pessoa digitar;
  - um modelo deste computador com endpoint compatível com OpenAI (por exemplo, o Ollama em `http://127.0.0.1:11434/v1`). Aceita `http` só em 127.0.0.1 e `https` em outro endereço.

  O painel avisa que o provedor cobra pelo uso da API, que a assinatura do chat dele não inclui a API, e que sem rede só o modelo local funciona. Nenhum provedor vem configurado, e o EEVL funciona igual sem nenhum.
- **A chave da API fica só no armazenamento seguro do sistema** (`safeStorage` do Electron: Keychain no macOS, DPAPI no Windows, chaveiro GNOME ou KWallet no Linux). Se ele não existir ou for o `basic_text` do Linux, que só esconde a chave, o campo fica desativado com o motivo, a chave é recusada e não é gravada em lugar nenhum. O modelo local continua funcionando. A chave nunca volta para a página.
- **Os pedidos saem do processo principal**, numa sessão própria, só para o endereço configurado, sem seguir redirecionamentos, com prazo de 120 s e resposta de no máximo 4 MiB, contados em bytes enquanto chegam (uma resposta maior é cancelada, sem ser lida até o fim). O painel e os aplicativos continuam sem rede.
- **Destino preso ao que a pessoa viu.** Cada mensagem leva o destino (provedor, modelo e endereço) que o painel mostrava quando a pessoa clicou "Enviar", e o processo principal recusa se a configuração mudou nesse meio tempo: o texto volta para a caixa e o painel mostra o destino novo. Mudar a configuração num painel avisa todos os outros. Uma conversa começada com um destino só vai para outro quando a pessoa escolhe: um cartão diz quantas mensagens, com arquivos e resultados de ferramentas, iriam para o novo endereço, com "Mandar tudo" ou "Começar uma conversa nova". Nada é enviado antes da escolha. O cartão nomeia o provedor, o modelo e o endereço inteiro, com esquema, porta e caminho, sem usuário, senha ou parâmetros (o mesmo host pode servir outros modelos, e outro caminho pode ser outra conta); a linha que diz para onde vai a mensagem e o cartão de aprovação também mostram o endereço inteiro e fica preso ao destino que mostra: a escolha vai com ele, e o processo principal recusa se a configuração mudou. Se a configuração muda com o cartão aberto, em qualquer painel, o cartão sai e a mensagem volta para a caixa, antes do que a pessoa tiver digitado nesse meio tempo, sem apagar nada.
- **Contexto explícito e mínimo.** Vai ao provedor:
  - o que a pessoa escreveu;
  - o nome do aplicativo aberto, se ela deixar marcado;
  - arquivos que ela escolher no diálogo (texto, até 1 MiB, marcados como dados);
  - os resultados das ferramentas.

  Uma linha sob a caixa de texto diz exatamente o que vai e para qual endereço. Nada é enviado sozinho. A conversa fica só na memória do painel, não é gravada, e "Limpar" apaga.
- **Ferramentas comuns com o MCP (D7):** o modelo pode chamar as mesmas ferramentas do AI Connection, rodadas pelo mesmo código. As de leitura (catálogo, ajuda, conferir um `.evlm`, `eevl_apps`) rodam na hora. As que executam código (scripts, simulações) mostram um cartão com a ferramenta e a entrada completa, numa área que rola (nada é cortado), e só rodam se a pessoa clicar "Executar". Uma entrada maior que 512 KiB não pode ser conferida no painel: não aparece em parte, não roda, e o modelo é avisado. Recusar avisa o modelo. Há no máximo 8 rodadas e 24 chamadas de ferramentas por mensagem, e o botão Parar interrompe o pedido, a aprovação pendente e a execução.

## O que foi testado (01/01/2027)

Linux x64 na nuvem, Xvfb, rede da máquina removida com `unshare -n` e só a interface local, com servidores desta máquina no lugar dos provedores (`desktop/scripts/check-d8.mjs`):

| Verificação | Resultado |
|---|---|
| Destino e histórico | mudar o modelo no painel do FastSim avisa o do Launcher; uma mensagem com o destino mostrado antes da mudança é recusada sem envio; com o cartão de "Mandar tudo" para B aberto, o outro painel muda para C (outro modelo no mesmo endereço): o cartão sai, a mensagem volta para a caixa, nada chega a C, e um "Mandar tudo" preso a B é recusado; o rascunho digitado enquanto o cartão esperava fica depois da mensagem devolvida; o mesmo modelo no mesmo host com outro caminho (`/team-b/v1`) é outro destino, e o cartão mostra o caminho; a conversa só foi ao novo modelo depois de "Mandar tudo" (com as mensagens anteriores) ou "Começar uma conversa nova" (só a pergunta nova) |
| Conferência inteira e limites | script de 13 697 caracteres inteiro no cartão; entrada de 600 KiB sem cartão, não executada, modelo avisado; resposta de 6 MiB (3 milhões de caracteres de 2 bytes, em pedaços, sem tamanho declarado) cancelada no limite de 4 MiB |
| Modelo local, ferramentas e aprovação | o botão do Launcher abre o painel; a linha mostra o endereço; a mensagem vai com o nome do aplicativo; a ferramenta de leitura roda sem perguntar e o resultado volta; o script espera o "Executar", roda (42) e o resultado volta; a resposta aparece |
| Recusar, contexto e parar | execução recusada é avisada ao modelo; sem o nome do aplicativo quando a pessoa desmarca; um arquivo dado vai dentro da mensagem, marcado; o Parar interrompe um pedido em andamento |
| Ao lado de um aplicativo | o botão do cabeçalho do FastSim abre um painel próprio, que sabe que está no FastSim |
| Sem armazenamento seguro | o campo da chave fica desativado com o motivo; guardar é recusado; a chave não está em nenhum arquivo do perfil |
| Rede | só o endereço configurado recebeu pedidos; nenhuma página chegou à rede |
| API da Anthropic | cabeçalhos `x-api-key` e `anthropic-version`, ferramentas com `input_schema`, `tool_use` respondido com `tool_result`, a resposta aparece (chave de teste só na memória, no modo de checagem) |
| Testes de Node (`tests/desktop-ai.test.mjs`) | configurações e endereços (http só em 127.0.0.1); endpoints; contexto; conversa para Anthropic (resultados de um turno juntos, erro marcado) e para OpenAI e modelos locais; leitura das respostas, erros do provedor e formatos inesperados; cabeçalhos; corte de resultados longos |

## O que só você consegue testar

- Um provedor de verdade com a sua chave (Anthropic ou OpenAI) no Windows ou no Linux com chaveiro, e um modelo local (Ollama) sem rede.
- A chave guardada e lida de volta depois de reiniciar (armazenamento seguro real: este contêiner não tem chaveiro).

## Limites e o que fica para a próxima parte

- **Edição do que está aberto:** aplicar no Canvas do FastSim, no Script ou no Lecture o que o modelo propõe, com validação, histórico e desfazer da própria interface. Ler a seleção do FastSim e o código aberto no Scripts. O plano pede isso por aplicativo, só quando testado.
- **Pasta autorizada:** o modelo lê e escreve só dentro de uma pasta que a pessoa escolher.
- **Histórico guardado:** hoje a conversa só fica na memória, como o plano pede ("guardar somente o necessário").
- Sem streaming: a resposta aparece inteira.

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Provedores:** Anthropic, OpenAI e modelos locais compatíveis com OpenAI. Recomendo começar com esses três. Gemini entra pelo mesmo caminho quando alguém pedir.
2. **Aprovação:** leitura roda direto e execução pede "Executar" a cada vez. Recomendo manter até a parte de edição, que vai precisar de aprovação por risco.
3. **Sem gravar a conversa.** Recomendo assim por enquanto: nada de trabalho de aluno fica em disco sem pedido.
