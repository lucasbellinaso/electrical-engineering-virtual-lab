# Modo Apresentador — protótipo local e evolução

## Entrega e ensaio do autor (03/12/2026)

Plano de extração compartilhada concluído em 10 etapas; PR #128 integrada em
`968a3ba`. O usuário relatou uso satisfatório em Edge e Firefox,
com dois monitores e testes das ferramentas. Versões e hardware não informados;
não extrapolar para Safari, leitor de tela ou caneta/toque físicos. O relato
complementa os ensaios automatizados e atualiza as pendências históricas abaixo.
Estado consolidado: [SCRIPT-STUDIO-STATUS.md](SCRIPT-STUDIO-STATUS.md).

**Estado: implementação experimental no EEVL Scripts.** Em 03/12/2026, o autor relatou uso satisfatório no Edge e Firefox com dois monitores. Ainda faltam ensaios formais reproduzíveis em aula e documentação de versões e hardware. Este documento detalha o
[roadmap](../ROADMAP.md#modo-apresentador-planejado). As regras de execução,
segurança, caminhos e dependências continuam em [ARCHITECTURE.md](../ARCHITECTURE.md),
[SCRIPT-STUDIO.md](SCRIPT-STUDIO.md) e [SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md).
As propostas de evolução abaixo não equivalem a funcionalidades já verificadas.

A ampliação do painel de figuras também é espelhada: o ícone na faixa das abas
amplia todas as abas na janela do professor e na projeção. Restaurar e trocar de
figura seguem a mesma visualização, sem deslocar a transparência de anotações.

A ajuda da função sob o cursor, aberta por `?` ou F1, aparece no editor,
na projeção e na Tela de anotações. Esc fecha a dica nas três vistas. Repetir
`?` ou F1 abre a documentação completa em outra aba do professor; essa aba
separada não é transmitida pelo espelho do EEVL Scripts.

## Como experimentar localmente

Sirva este checkout por HTTP e abra `experiments/scripts/`. O servidor é
uma ferramenta de desenvolvimento; a aplicação continua estática no navegador.
Depois de abrir um script, clique no ícone de tela no alto à direita
(dica **Modo do apresentador**):

1. O navegador abre a projeção e a **Tela de anotações** na janela do professor.
   Se bloquear a projeção, permita o popup e use **Abrir projeção** nessa tela.
2. Mova a projeção ao segundo monitor. Ela ocupa toda a área disponível, sem
   barra de ferramentas ou status. Para tela cheia, dê dois cliques na projeção,
   pressione `F` com foco nela, ou use o comando do próprio navegador.
   Em contexto seguro e com várias telas detectadas, navegadores com
   `getScreenDetails()` pedem permissão para gerenciamento de telas. Ao permitir,
   a projeção é posicionada na área disponível de outra tela, priorizando uma
   tela não principal entre as alternativas. O professor continua na tela atual.
   Sem suporte, com permissão negada ou sem outra tela, continua disponível o
   posicionamento manual. Uma projeção já aberta não é reposicionada ao reabrir
   a Tela de anotações.
3. Feche a Tela de anotações para continuar editando/executando no professor.
   O ícone **Modo do apresentador** a reabre e reutiliza a projeção.
   Fechá-la não encerra a projeção. Abrir/fechar apresentação e fechar a Tela de
   anotações são ícones na mesma barra: ferramentas no centro; à direita,
   abrir apresentação, fechar apresentação, maximizar e fechar anotações, nessa
   ordem. O título e o estado da conexão ficam à esquerda. Não há uma
   faixa extra de comandos.
4. A apresentação sempre reproduz a interface completa do professor:
   pasta, abas, workspace, editor, console, figuras, menus e larguras dos painéis.
   A janela inteira é escalada proporcionalmente, preservando a organização.
   Não há seletor de composição. As ferramentas e o ícone de tela cheia ficam
   somente na Tela de anotações, com dicas e nomes acessíveis traduzidos.
5. Anote na Tela de anotações; os alunos veem os traços na projeção, sem controles.
   O professor mantém o documento das anotações e
   o histórico de desfazer compartilhado. Fechar/reabrir a projeção preserva a
   sessão; fechar/recarregar a aba do professor a encerra.

## O que está implementado nesta primeira versão

- Espelho passivo da interface renderizada, incluindo o ShadowRoot do editor,
  estilos, valores de campos, rolagem, menus e cursor do professor. Usa as dimensões
  da janela do professor, sem reorganizar painéis conforme o projetor. Copia somente
  dados visuais: não transfere handles de pastas, listeners, scripts ou execução.
  Diálogos nativos do sistema/navegador, como o seletor de arquivos, ficam fora
  do espelho; o resultado da seleção aparece na pasta do aplicativo. A prévia da
  apresentação é excluída para evitar reprodução recursiva.
  Ao sair da janela/aba do professor ou tirar o mouse do EEVL Scripts, o ponteiro
  espelhado desaparece e só retorna com novo movimento no aplicativo. A projeção
  mantém o EEVL Scripts; outras abas e a área de trabalho não são transmitidas. Navegadores
  podem limitar atualizações e suspender abas em segundo plano; não há garantia de
  execução/atualização em tempo real com a aba minimizada ou suspensa.
- Editor de leitura com o mesmo realce, seleção, cursor e rolagem do professor.
  Figuras, enquadramento, grade, legenda e datatips transitórios/fixos são espelhados,
  incluindo as folhas construídas do Plotly usadas sob CSP. A ferramenta Ponteiro
  também permite consultar datatips em eixos cartesianos 2D/3D passando o mouse
  sobre a figura na Tela de anotações: somente a consulta visual é encaminhada
  à figura do professor. Demais tipos mantêm os datatips acionados no professor.
  A projeção não cria Worker e não executa comandos ou scripts.
- Fonte, tema e pt-BR/en/es seguem o professor. O palco mantém as dimensões
  da janela original e é escalado proporcionalmente, inclusive na prévia, para
  que desenhos nas duas vistas usem a mesma geometria.
- Pointer com indicador compartilhado, Pen, Highlight, Line, Arrow, Box, Circle e Text;
  um seletor de cores, borracha, limpeza e desfazer. A barra fica junto ao título e status,
  na mesma linha quando houver largura disponível. Mostra somente símbolos, suaves em
  repouso e com maior contraste no hover/foco; nomes ficam nas dicas e rótulos
  acessíveis. Uma bola mostra a cor ativa e abre sete cores em círculos, incluindo
  preto e branco. Cada ferramenta mantém sua própria escolha. Inicialmente,
  o marca-texto é amarelo e as demais ferramentas são vermelhas. As preferências
  ficam no `sessionStorage` da aba do professor, inclusive após recarregar; se o
  armazenamento for negado, permanecem em memória. Ferramenta e cores são compartilhadas entre
  as vistas. Atalhos só atuam no painel de anotações.
  O círculo fica imediatamente à direita do retângulo arredondado (atalho `C`).
  A borracha fica imediatamente à esquerda de Desfazer (atalho `E`): um clique ou
  toque no traço/texto remove o objeto inteiro, preservando as demais anotações.
  A área de acerto dos traços tem tolerância para mouse/toque; em sobreposições,
  remove o objeto superior. O interior vazio de caixas/círculos não apaga nada.
  A exclusão é sincronizada com a projeção e pode ser desfeita pelo histórico
  compartilhado. A paleta fica desativada enquanto a borracha está selecionada.
  O botão de modo do apresentador fica oculto no layout de celular (até 820 px).
- O texto é editado no próprio SVG, com a mesma fonte, cor, origem e escala
  do texto confirmado. Redimensionar a Tela de anotações, projeção ou janela
  do professor preserva os desenhos e o texto em coordenadas normalizadas.
  O símbolo com um T grande e outro pequeno abre três opções, representadas por
  T em tamanhos diferentes: normal, grande e muito grande (24/32/44 unidades do
  palco). O seletor mantém o foco do texto em edição ao escolher com o mouse.
  A janela principal reutiliza o mesmo componente e símbolo dentro de
  Configurações, também no computador, preservando suas quatro opções de fonte.
  Idioma e tamanho da fonte ficam em grupos independentes, com rótulos explícitos
  e um divisor para evitar que o seletor de tamanho pareça parte da língua.
  A ferramenta de texto tem somente um T como ícone.
  Cada texto guarda seu tamanho; novos ajustes não alteram
  anotações já confirmadas. O tamanho também é guardado na sessão do navegador.
- Canal exclusivo por sessão, mensagens com versão e sequência, heartbeat,
  reconexão e rejeição de ações de execução/arquivo. A comunicação é entre
  janelas da mesma origem e navegador; não é acesso remoto entre computadores.

**Política adotada para o protótipo:** uma única transparência presa à tela
por sessão. Editar, executar, rolar, mudar de arquivo ou figura, alterar zoom,
câmera ou fonte não oculta nem apaga a camada. O conteúdo se move por baixo
dos desenhos, que mantêm coordenadas proporcionais ao palco. Limpar é uma ação
explícita, com desfazer. Fechar/reabrir a projeção preserva a camada; fechar ou
recarregar a aba do professor encerra a sessão e descarta as anotações, que
não são salvas em disco.

O estado visual completo é enviado quando muda, agrupado por consulta a cada
150 ms enquanto houver um cliente conectado; não há sincronização incremental
do texto nesta etapa. São respeitados 1.000.000 caracteres de documento e 2 Mi
caracteres de console. A camada aceita até 5.000 itens e 100.000 pontos na camada,
10.000 pontos por traço; conteúdo inválido ou excessivo é rejeitado com indicação,
sem truncamento silencioso. A memória retém uma camada e até 20
passos de desfazer, com orçamento de 500.000 pontos nos passos
de histórico; os passos mais antigos são descartados ao atingir esse orçamento.

Verificação: `node --test tests/presenter-*.test.mjs` e
`node scripts/check-presenter-browser.mjs` (variável `CHROME` para o executável).
O checador abre e fecha seu próprio navegador e servidor de desenvolvimento.
`PRESENTER_SHOTS=<pasta>` guarda capturas opcionais. Os testes específicos cobrem
estado/limites, isolamento, reconexão, ferramentas, desfazer entre vistas,
cursor/rolagem, temas/idiomas, zoom 2-D, câmera 3-D e CSP em Edge. Ensaios automatizados em Firefox e Safari, caneta/toque reais e leitor de tela continuam pendentes. O relato manual do autor em Edge e Firefox com dois monitores (03/12/2026) não substitui cobertura automatizada ou um protocolo reproduzível;
a preparação offline completa do EEVL Scripts continua nas pendências desse módulo.

Em Edge 158.0.4370.45 foram aprovadas 29 verificações específicas da apresentação,
incluindo pasta, geometria dos painéis e metadados dos datatips paramétricos de
`rlocus`/Bode no espelho, e 24 de regressão do layout.
Os testes de estado/protocolo/idiomas e de validação do espelho passaram no
Node.js v26.13.1, sobre a base `bb23103` (incluindo a PR #94 de datatips). A suíte
completa teve 5.266 aprovações, nenhuma falha, dois testes ignorados e 12 TODOs.
No Windows, foi executado `node scripts/build-help-index.mjs` antes da suíte
para normalizar o índice gerado em LF; não houve diferença versionada nesse arquivo. Esses
resultados não substituem os ensaios físicos e nos outros navegadores listados acima.
O checador completo de figuras teve 42 aprovações e duas falhas nos casos novos
de hover do Bode (Run e Fast Run), reproduzidas também num checkout limpo da
`main` em `bb23103`, sem esta implementação. As verificações da apresentação
confirmam os metadados paramétricos no espelho por chamadas do Plotly.
O posicionamento automático foi verificado com telas simuladas e testes de
permissão negada, API ausente, coordenadas negativas e janela fechada. O posicionamento automático foi verificado com telas simuladas; o relato de uso em dois monitores não documenta hardware nem um ensaio reproduzível do posicionamento automático. Referência da API:
[Window Management](https://developer.chrome.com/docs/capabilities/web-apis/window-management).

## Objetivo e escopo proposto

Usar o EEVL em aula com dois monitores: o professor trabalha no aplicativo e uma
segunda janela apresenta o conteúdo aos alunos, com melhor aproveitamento do
espaço e uma camada independente de anotações.

Proposta de primeira integração: **EEVL Scripts**, com editor, uma figura
selecionada e console. Outros laboratórios poderão integrar a mesma camada de
anotação por adaptadores próprios; não serão tratados como se já oferecessem uma
vista de apresentação. Não duplicar a aplicação, o runtime ou os cálculos.

## Requisitos já registrados no roadmap

- Janela do professor mantém o controle do aplicativo; apresentação somente para
  visualização do conteúdo, sem executar comandos ou editar o script.
- No EEVL Scripts, espelhamento em tempo real do texto, digitação, cursor, seleção e
  rolagem. Anotações não acionam os controles do conteúdo subjacente.
- Ferramentas: **Pointer, Pen, Highlight, Line, Arrow, Box e Text**. Arrastar usa a
  ferramenta ativa. `Esc` retorna ao Pointer; atalhos previstos: `P`, `H`, `L`,
  `A`, `B`, `T`, `Del` para limpar e `Ctrl+Z` para desfazer.
- Box tem cantos arredondados e preenchimento transparente.
- Dois seletores de cor: um para Pen/Line/Arrow/Box/Text e outro para Highlight.
  Cada seletor mostra cinco círculos (amarelo, verde, azul-claro, rosa e vermelho),
  com indicação da cor selecionada. Highlight é translúcido; os demais são opacos.
- Execução estática no navegador, comunicação local entre janelas e coordenadas
  normalizadas nas camadas em que essa representação for adequada.
- Definir foco, teclado, toque, reconexão e ciclo de vida das anotações antes de
  implementar; verificar comportamento em múltiplos navegadores.

## Decisões de experiência propostas

O autor definiu o aplicativo completo como única composição, mantendo pastas,
workspace e proporções. A política aprovada e implementada mantém uma transparência presa à tela,
independente de edições, rolagem e troca de conteúdo.

| Tema | Proposta inicial |
| --- | --- |
| Composição | Aplicativo completo, sem seletor; reproduzir os painéis, larguras e conteúdo visível do professor |
| Seleção de conteúdo | Seguir a aba de script, pasta, workspace e figura visíveis no professor |
| Fonte e tema | Seguir fonte, tema e idioma do professor. Preservar os verdes de `%`/`%%`, contraste e identificação de seleção/cursor |
| Comandos | Abrir/fechar apresentação e indicar a ferramenta. Barra compacta de anotações junto ao status; tela cheia com ícone e nome acessível |
| Desenho | Ferramentas somente na Tela de anotações do professor; projeção passiva, com a mesma geometria e os traços sincronizados |
| Janela e tela cheia | Abrir por gesto explícito. O professor move a janela para o monitor desejado. Tela cheia é ação explícita; se recusada, continuar na janela normal |
| Falha ao abrir | Se o navegador bloquear a janela, informar e oferecer nova tentativa; não anunciar que a apresentação foi aberta |
| Reabertura | Reabrir a mesma sessão com seu último estado e anotações enquanto a janela do professor continuar aberta |
| Encerramento | Fechar a projeção não para o script, não fecha arquivos e não apaga anotações da sessão |
| Persistência | Primeira versão guarda as anotações em memória na janela do professor. Recarregar/fechar essa janela as descarta, com aviso claro. Salvamento e exportação ficam para uma etapa posterior |

### Foco, teclado e toque

O editor do professor mantém os atalhos de escrita, execução e desfazer existentes.
Digitar `P`, `H`, `L`, `A`, `B` ou `T` no código ou no console nunca troca de
ferramenta. Os atalhos de anotação só valem com foco na superfície de anotação ou
na sua barra; não são globais ao aplicativo. Os controles exibem seus nomes nos
três idiomas, têm foco visível e podem ser operados pelo teclado.

Ao editar uma anotação Text, letras, `Del`, `Backspace` e `Ctrl+Z` pertencem ao
texto. `Esc` conclui a edição e retorna ao Pointer. Fora dessa edição, `Ctrl+Z`
desfaz a última ação de anotação, inclusive uma limpeza. O significado previsto
de `Del` é limpar as anotações do conteúdo apresentado, com desfazer; não apagar
arquivos, figuras ou código. A barra oferece a mesma ação sem exigir atalho.

Usar Pointer Events e captura de ponteiro durante cada gesto. Mouse, caneta e
toque iniciam desenhos somente na superfície de anotação. `pointercancel` cancela
o gesto incompleto; sair da área durante o arrasto não deixa um desenho preso.
Pointer move o indicador de apresentação sem clicar nos controles do aplicativo.
Zoom, rotação e datatips das figuras permanecem sob controle do professor.

## Anotações e mudanças do conteúdo

A decisão do autor é uma **transparência presa à tela**, compartilhada pela
Tela de anotações e pela projeção. A janela do professor mantém o estado
oficial e o histórico de desfazer.

- Uma única camada por sessão, sem vínculo com arquivo, linha do editor,
  revisão, figura, valores científicos ou saída do console.
- Editar, executar, trocar arquivo ou figura, mudar tema, fonte, zoom e câmera
  atualiza somente o conteúdo sob a camada; os desenhos permanecem.
- Rolar move o conteúdo, mantendo as anotações na mesma posição da tela.
- Redimensionar preserva as coordenadas normalizadas no palco, como já ocorre
  na sincronização entre projeção e Tela de anotações.
- Limpar remove as marcações explicitamente; desfazer restaura a camada anterior.
  Alterar o conteúdo do aplicativo não apaga o histórico de anotações.
- Fechar a projeção ou a Tela de anotações não descarta a camada enquanto
  a aba do professor continuar aberta; recarregar/fechar essa aba a descarta.

Ancoragem ao código ou aos dados não faz parte deste comportamento. Uma eventual
modalidade diferente exigiria escolha explícita; não alternar regras implicitamente.

## Integração técnica proposta

Integração sobre a base `bb23103` em 01/12/2026:

| Recurso existente | Reutilização ou extensão proposta |
| --- | --- |
| [`editor.js`](../experiments/scripts/editor.js) | `getPresentation` captura documento/seleção/âncora. O espelho copia o ShadowRoot renderizado sem criar outro editor |
| [`editor-language.js`](../experiments/scripts/editor-language.js) e tokens de tema | Usar o mesmo realce no editor da projeção, em modo somente leitura, com cursor/seleção do professor desenhados explicitamente |
| [`figures.js`](../experiments/scripts/figures.js), [`figure-view.js`](../experiments/scripts/figure-view.js) | Reutilizar especificações e renderização 2-D/3-D. Acrescentar observação da figura/vista ativa e opção de exibição passiva; o renderizador atual inclui interações e não deve ser presumido como passivo |
| [`figure-window.js`](../experiments/scripts/figure-window.js) | Referência de `window.open`, mensagem inicial e atualização por `BroadcastChannel`. Seu canal atual é compartilhado e não serve diretamente para isolar sessões de apresentação |
| [`app.js`](../experiments/scripts/app.js) | Centralizar captura de aba ativa, saída, figuras, preferências e estado de execução já recebido do Worker |
| [`host.js`](../assets/js/script/exec/host.js) | Continua sendo o acesso do professor ao Worker. A projeção não cria outra sessão de execução |

Organização atual: `presenter.html`/`presenter-view.js`, adaptador do professor em
`presenter-host.js`, validação do EEVL Scripts em `presenter-core.js` e adaptador de canal
em `presenter-channel.js`. Sessão, atualização e janela de projeção usam o gerenciador
compartilhado `assets/js/presenter/manager.js`, com transporte em `channel.js` e
posicionamento em `screens.js`; contratos em [API.md](API.md#apresentador-assetsjspresenter).
O protocolo v1 e os snapshots do EEVL Scripts são preservados. Controles de diálogo,
comandos e tela cheia usam `assets/js/presenter/controls.js`; persistência opcional
usa `preferences.js`, com normalizador/chave fornecidos pelo aplicativo. Ícones e
mensagens genéricas também são comuns. Estilos de host/vista ficam em
`assets/css/presenter/`; o seletor de tamanho existente usa `assets/js/size-picker.js`.
Os antigos pontos de entrada do EEVL Scripts permanecem como adaptadores de compatibilidade.
Anotações usam `assets/js/annotations/` (modelo, esquema, sessão, renderizador,
ferramentas/eventos e mensagens), com `assets/css/annotations.css`, sem depender do
EEVL Scripts ou do apresentador. `presenter-annotations*.js` reexportam o componente por
compatibilidade. O EEVL Scripts aplica ações à sessão comum e inclui seu snapshot no
protocolo existente; captura passiva, vista e comandos agora são comuns; os adaptadores preservam
a ligação ao estado e aos datatips de cada aplicativo. O SISO é o segundo consumidor.
Guia: [PRESENTER-INTEGRATION.md](PRESENTER-INTEGRATION.md). Contratos em [API.md](API.md#anotações-assetsjsannotations).
Extrair apenas o que for compartilhado de fato; não copiar todo o editor nem
generalizar os laboratórios nesta entrega. Todos os recursos serão locais, com
caminhos relativos e a CSP vigente, sem `eval`, `Function` ou dependência remota.

### Comunicação e sincronização

- Canal próprio por sessão, com identificador aleatório e versão do protocolo;
  não usar o canal global das figuras. Duas abas do EEVL Scripts não podem projetar
  conteúdo uma da outra por compartilharem a origem.
- Professor é a fonte do estado de aplicação. Projeção envia apenas mensagens de
  conexão, pedido de sincronização e ações de anotação. Não há mensagem que peça
  execução, mudança de arquivo ou acesso ao disco a partir da projeção.
- Mensagem inicial contém documento ativo, seleções, âncora visível e deslocamento
  de rolagem, figura/vista selecionada, saída exibida, preferências, composição e
  anotações. Transmitir somente o DOM visível do workspace e da pasta; não transmitir handles, credenciais ou objetos internos do runtime.
- Atualizações levam sequência e revisão do conteúdo. O protótipo usa estados
  completos; uma futura transmissão incremental deve carregar a revisão anterior
  e solicitar o estado completo quando ela for incompatível. Renderização
  assíncrona antiga não pode substituir uma revisão nova.
- Agrupar mudanças rápidas e enviar o estado visual mais recente. Cursor e
  rolagem usam posições no documento, não uma cópia bruta de pixels entre janelas
  com fontes ou tamanhos diferentes. Mostrar o mesmo trecho, sem exigir o mesmo
  número de linhas visíveis.
- Desacelerar trabalho quando a projeção estiver oculta e ressincronizar ao
  voltar; não assumir entrega por quadro nem pontualidade de temporizadores.
  Atualizações devem respeitar os limites de documentos e figuras existentes,
  informar excesso e nunca truncar código silenciosamente.
- Validar tipos, versão, sessão e revisões das mensagens. Conteúdo é dado:
  texto por APIs de texto e figuras pelo renderizador existente, sem inserir HTML
  arbitrário recebido. O identificador da sessão evita mistura acidental, mas não
  é uma fronteira de segurança contra código da mesma origem.
- Ao perder contato, preservar a última vista com indicação discreta de
  desconexão; reconectar com o estado completo. Se o professor recarregar, não
  associar automaticamente a projeção a outra aba ou a uma sessão nova.

## Entregas graduais e critérios de aceitação

| Etapa | Entrega revisável | Critério principal |
| --- | --- | --- |
| 1 | Fechar preferências e protótipo de sincronização do editor | Duas janelas; texto, cursor, seleção e rolagem coerentes após editar, trocar aba, redimensionar e reabrir |
| 2 | Figuras, console e composições | Uma única execução produz as duas vistas; sem botões executáveis na projeção; atualização correta de 2-D/3-D e saída |
| 3 | Ferramentas e ciclo de vida das anotações | Todas as ferramentas, seletor único de cores, atalhos com foco correto, desfazer/limpeza e política de ancoragem escolhida |
| 4 | Uso em aula e regressão | Sessões isoladas, reconexão, falha de popup, dois monitores, temas/idiomas e acessibilidade verificados |

O modo só deve ser anunciado como utilizável após cumprir a composição e as
ferramentas acordadas; etapas intermediárias devem ser identificadas como
protótipos. Preparação offline e cache devem incluir os recursos novos quando a
implementação os publicar, respeitando a condição experimental atual do EEVL Scripts.

Plano de verificação: testes de estado/revisões e mapeamento de anotações, seguidos
de checador de navegador separado para apresentação. Cobrir seleção múltipla,
IME/acentos, edição antes de trechos anotados, temas, cores, zoom do navegador,
rolagem horizontal, figura fechada/recriada, execução pausada/rápida, limpeza do
console, mensagens atrasadas, duas sessões concorrentes, bloqueio de popup e
janela reconectada. Medir atualização visual sem prometer latência ainda não
testada. Verificar CSP, foco, atalhos, leitores de tela e Pointer Events.

Chrome/Edge, Firefox e Safari são alvos de verificação, não compatibilidade já
comprovada. Teste automatizado não substitui ensaio em dois monitores e com
caneta/toque reais. O protótipo local não comprova a aprovação desses ensaios.
