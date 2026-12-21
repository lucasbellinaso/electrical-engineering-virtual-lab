# EEVL Scripts — registro iniciado em 01/12/2026 (atualizações até 08/12/2026)

Registro de passagem iniciado em 01/12/2026 e atualizado por seções datadas até 08/12/2026. Pendências e resultados em seções históricas descrevem aquela revisão, salvo atualização explícita posterior. Em 03/12, o autor relatou uso satisfatório do apresentador em Edge e Firefox com dois monitores; isso complementa, mas não substitui, ensaios formais reproduzíveis. As regras
continuam em [AGENTS.md](../AGENTS.md), [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md) (proposta e decisões),
[SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md) (execução, interface, figuras, depuração, diagnósticos, arquivos) e
[SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md) (funções). Este arquivo só resume onde paramos, as decisões do autor e como
trabalhar no EEVL Scripts.

**Baseline histórico da abertura deste registro:** `b96e73f` (PR #90, inclui `c2dm` e conversões compartilhadas); não representa o estado atual da `main`. Página experimental disponível em:
<https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/scripts/> (ajuda em `help.html`).

## Atraso de transporte, etapa 1 (19/12/2026)

Pedido do autor ("é muito importante termos atraso"). Sistemas SISO aceitam `'InputDelay'` (e `'OutputDelay'`/`'IODelay'`,
somados) em `tf`/`zpk`/`ss` e `exp(-T*s)`; resposta em frequência, `margin`, `step`/`impulse`/`lsim`/`stepinfo` e
`c2d`/`d2c`/`d2d` são exatos; `pade(T, N)` e `pade(sys, N)` são novos. Discreto: `feedback` e paralelo incorporam z^{−d}.
Contínuo (**etapa 2**, atrasos internos): `feedback`, paralelo com atrasos diferentes e série com esses sistemas geram
um `ss` com atrasos internos (`core/delay-lft.js`); resposta em frequência e `dcgain` exatos, `step`/`impulse`/`lsim`/
`stepinfo` por simulação com memória do atraso, `pade(sys, N)` racionaliza. `pole`, `zero`, `margin`, conversões e
projeto dão erro nesses sistemas; inversa com atraso continua erro. Contrato e testes em
[SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md#atraso-de-transporte-etapa-1-19122026); o SisoApp gera o código com `'InputDelay'`.
Não testado no navegador além dos testes de Node (Run e Fast Run).

## Funções de sinais e espectro básicos (18/12/2026)

Contribuição de Bruno B. Vizzotto: 18 funções novas em `assets/js/script/runtime/fn-dsp.js` (`mag2db`, `db2mag`, `pow2db`,
`db2pow`, `sinc`, `rectpuls`, `tripuls`, `square`, `sawtooth`, `chirp`, `upsample`, `downsample`, `hilbert`, `periodogram`,
`pwelch`, `bandpower`, `qfunc`, `qfuncinv`), com núcleos compartilhados `core/waveforms.js` e `core/psd.js`. Ajuda em pt-BR/en/es,
mensagens traduzidas, formas de uso executadas pelo teste, tipos conferidos pelo teste de requisito 2 e equivalência Run × Fast Run.
Referências: SciPy 1.18.1 e 15 casos novos do Octave 8.4.0 com o pacote signal 4.0.1 (gerados em Linux com
`node scripts/build-octave-refs.mjs --only-missing`). Decisões e divergências em [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md#sinais-e-espectro-básicos-fn-dspjs).
Não testado no navegador além da página de ajuda; sem gráfico automático quando `periodogram`/`pwelch` são chamadas sem saída.

## Nome do aplicativo (08/12/2026)

O aplicativo se chama **Scripts** no catálogo e na barra da página, e **EEVL Scripts** em títulos, documentação e textos
corridos. O nome anterior foi abandonado por ser marca registrada de terceiros nos EUA. A página fica em
`experiments/scripts/`; a pasta antiga `experiments/script-studio/` guarda só páginas de redirecionamento (`index.html`,
`help.html`, `presenter.html`, `presenter-mirror.html`, `figure-window.html` e `redirect.js`, que preserva consulta e
fragmento), incluídas no preparo offline do aplicativo e reconhecidas pelo service worker. Continuam com `script-studio`,
para não perder dados salvos nem quebrar integrações: o id `script-studio` do catálogo, chaves de `localStorage`/IndexedDB
(`eevl-script-studio*`, que dependem da raiz do site e não da pasta), o canal de figuras, chaves de tradução, nomes de
arquivos de documentação, testes e scripts. Não use o nome antigo em textos novos.

## Extensão proposta nesta entrega: simulações em funções locais

A região pode chamar funções locais numéricas com dependências estáticas, laços sequenciais e condicionais. Mantidos os limites, saídas fatiadas escalares e vetoriais, múltiplas atribuições e matrizes linearizadas, validação no auxiliar e cancelamento. CI da revisão 6b4695e aprovado (Verify portal e EEVL computational modules). Nesta revisão adicional, incluídos ensaios de simulação em lote com R, D, P, X0 e dt, saídas Y, U, X e J, comparação sequencial e primeiro passo analítico. Os novos ensaios aguardam CI; não há evidência de desempenho adicional.

## parfor experimental: implementação local (03/12/2026)

Branch `codex/studio-parfor`, base `1eb6954` (PR #129), VERSION 1.1.93.
Run/Fast Run aceitam regiões numéricas independentes com saídas y(i) prealocadas,
sem converter for ou modelos em paralelo. Host usa dois Workers filhos por padrão;
`parfor (i=1:n, workers=4)` ou `parfor (i=1:n, 4)` escolhem de 1 a 32 por laço;
Stop cancela todos. Capturas reais, temporários por iteração e confirmação atômica.
[Contrato, sintaxe e limites](SCRIPT-PARFOR.md). parfor ainda não é compatibilidade
integral MATLAB/Octave; funções locais, reduções, controle de fluxo, arquivos e figuras
dentro da região são rejeitados. Node numérico informa executor indisponível.

Dez cenários de navegador passaram no Edge 158.0.4370.45, incluindo
Run/Fast Run, equivalência, falha sem resultado parcial, Stop/recuperação, rejeição
de dependências, escolha de 1/2/4/10 auxiliares, retorno ao padrão por região,
execução pelo editor e offline em subpasta. Regressão do editor nesta atualização:
24/24 no Edge. Suíte geral: 5.382 aprovados, zero
falhas, 2 ignorados e 12 TODO em Node
26.13.1 / npm 11.20.0. Na entrega inicial: grupos de depuração 17/17, editor 24/24
e apresentador 37/37. Pacote numérico Node
confirmou rejeição explícita de parfor e execução normal de script sequencial. Não ensaiado manualmente
em Firefox/Safari ou dispositivos físicos. O relato do apresentador abaixo não
constitui validação de parfor.

## Apresentador: entrega encerrada (03/12/2026)

As 10 etapas do plano de extração e integração foram concluídas pela
[PR #128](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/128),
integrada à main em `968a3ba`, com verificações do GitHub aprovadas.
O usuário relatou nesta data teste manual satisfatório no **Edge e Firefox,
com dois monitores e uso das ferramentas de apresentação/anotação**. Trata-se de
validação de uso relatada pelo autor; versões, hardware, duração e cada ferramenta
individual não foram informados. Isso complementa os testes automatizados abaixo.
Não implica ensaio com leitor de tela, Safari, caneta/toque físicos ou validação
científica dos simuladores. As limitações indicadas nas seções anteriores da entrega
referem-se ao momento dos testes automatizados e devem ser lidas com esta atualização.

## Integração local dos componentes comuns (03/12/2026)

Continuação das etapas 5–9 do plano de 10 etapas, na branch
`codex/shared-presenter-manager`, baseada em `551d536` (PR #127). Os merges #126 e
#127 foram incorporados preservando as alterações locais e cópias em stash.
Entrega autorizada pelo autor para commit, push e PR. A revisão usa cópia isolada para preservar a branch concorrente. VERSION: 1.1.90.

- EEVL Scripts usa controlador, captura passiva, vista, ponte de comandos e hover Plotly
  comuns. Seus adaptadores conservam documento/seleções, console, figuras e
  validadores específicos. As páginas comuns não importam o EEVL Scripts.
- SISO consome os mesmos componentes pelo wrapper; seu arquivo de execução e os
  originais permanecem intactos. Revisões do espelho crescem mesmo após recarga do
  iframe. Diagramas preservam marcadores SVG e subscritos.
- Projeção não reexecuta scripts, cálculos ou Workers. Anotações pertencem à sessão
  do professor; comandos da prévia verificam origem, janela e sessão. A camada de
  anotações também funciona em página independente, sem EEVL Scripts ou apresentador.
- Recursos comuns entram no preparo offline sob demanda. Teste SISO força a falha
  do servidor HTTP após preparo e reabre aplicativo/projeção numa subpasta.
- Barra móvel conserva dez controles, inclusive offline: 40×44 px abaixo de
  400 px, com rolagem restrita à barra e alcance por foco. Não cabem dez alvos de
  40 px numa largura de 360 px sem essa rolagem. Testes medem a geometria e o
  alcance; os testes antigos contavam nove controles.
- Checadores de layout, figuras, 3-D, arquivos e celular aguardam o documento já
  controlado pela PWA. A primeira ativação pode recarregar uma página já montada.
  Testes de teclado trazem a página para frente. O teste de menu aguarda dois
  quadros após focar o botão: rolar a barra agenda um evento que fecha menus
  ancorados, e não deve coincidir artificialmente com a abertura por teclado.

Contratos em [API.md](API.md#apresentador-assetsjspresenter); exemplo de adoção e
responsabilidades em [PRESENTER-INTEGRATION.md](PRESENTER-INTEGRATION.md).

Verificação em Node 26.13.1 / npm 11.20.0 e Edge 158.0.4370.45:

| Verificação | Resultado observado |
|---|---|
| npm.cmd test após PR #127 | 5.346 aprovados, 0 falhas, 2 ignorados, 12 TODO |
| Apresentador EEVL Scripts | 37/37 |
| Segundo consumidor SISO | 7/7 (inclui subpasta e offline real) |
| Preservação e módulos específicos selecionados | 29/29 |
| Layout | 29/29 |
| Figuras 2-D e datatips | 44/44 |
| Gráficos 3-D | 22/22 |
| Celular e retorno ao desktop | 22/22 |
| Preferências e offline | 6/6 |
| Abas | 19/19 |
| Idiomas | 11/11 |
| Editor | 24/24 |
| Depuração | 17/17 |
| Workspace | 17/17 |
| Menu de contexto | 30/30 |
| Pasta | 29/29 |
| Arquivos | 21/21 |

Os dois casos Bode antes registrados como falha passaram ao entrar 2 px na área
de hover: a primeira amostra logarítmica está exatamente na borda de recorte.
O modelo e os exemplos não foram alterados.

O checador de arquivos confirmou o download em UTF-8. O Edge aceitou a
configuração da pasta temporária, mas informou pelo CDP a conclusão na pasta de
download padrão. O teste usa somente o GUID do download da fixture local,
confere os bytes esperados e remove esse artefato recém-gerado. Também foram
removidas as cópias de teste desta rodada após confirmar conteúdo e data de criação.
Não se usa a mensagem da interface como prova de gravação.

Os três testes antigos de pasta foram alinhados aos contratos já implementados:
PDF usa `data-path` e menu download/duplicate/rename/delete; ações rápidas também
existem em formatos não editáveis e o CSS atual as mostra somente no hover
(`studio.css`, regras finais). Nenhum comportamento de pasta foi alterado.

O checador central agora ativa a PWA em página vazia antes de iniciar os grupos,
e `--only-editor` encerra após o editor (antes prosseguia para os outros grupos e
podia ficar aguardando figuras). Rodada isolada do editor: 24/24. Não usar a rodada
interrompida desse checador antigo como evidência de aprovação integral.

A etapa 6 passou nos grupos automatizados listados, sem alterar cálculos ou
exemplos. Limitações: não foram realizados Firefox/Safari, leitor de tela, toque/caneta físicos ou dois
monitores reais; posicionamento multitelas foi simulado no checador. As medições
3-D desta rodada não são benchmark isolado: houve checadores concorrentes.

A entrega remota da etapa 10 foi autorizada pelo autor conforme AGENTS.md; não fazer merge automático. Antes de continuar, conferir novamente a
main do GitHub. As seções anteriores abaixo são registros das etapas locais.

## Extração local do sistema de anotações (03/12/2026)

Etapa 4 de 10, na base `b8a8dcb` (inclui PR #125), preservando as etapas 2 e 3. Modelo, validação,
sessão oficial/histórico, renderização SVG, ferramentas, eventos e mensagens foram
extraídos para `assets/js/annotations/`; estilos em `assets/css/annotations.css`.
O EEVL Scripts conserva captura de conteúdo e consulta de datatips, delegando o estado
da camada ao módulo comum e mantendo os mesmos snapshots/ações do protocolo v1.
Os pontos de entrada anteriores reexportam os módulos, sem segunda implementação.

Mantém uma transparência presa à tela, sem novos recursos, refazer ou persistência
do documento. O helper local de estado conserva 20 passos; a sessão oficial mantém
também o orçamento agregado de 500.000 pontos, como antes no host do EEVL Scripts.
Handlers da edição de texto são removidos ao concluir/descartar cada rascunho;
o descarte do componente remove eventos e controles. Vista, renderizador e seletor
usam o documento do host, incluindo iframe. Contratos em [API.md](API.md#anotações-assetsjsannotations).

Validação na base `b8a8dcb`: Node 26.13.1, `npm.cmd test` com 5.339 aprovações,
nenhuma falha, 2 ignorados e 12 TODO; 52 testes específicos aprovados. Edge
158.0.4370.45: apresentador 37/37, incluindo sete cenários internos na página
independente dos controles/anotações e desenho/cancelamento por mouse real nessa
página. Cobertura nova: geometria SVG preservada, texto literal, duas vistas com
borracha/desfazer compartilhados, rejeição atômica, cópias independentes, limites
do histórico e descarte de handlers de rascunhos. O manifesto foi regenerado;
recursos comuns continuam sob demanda, sem precache de todos os aplicativos.
Mantêm-se as limitações físicas/offline e as três falhas preexistentes dos
checadores de layout/celular registradas na etapa 3.

Próxima etapa do plano: consolidar a integração do EEVL Scripts aos módulos comuns.
Depois: regressão completa, adoção no SISO, ajustes de UI/offline, documentação e
verificações/PR. Nenhuma dessas etapas posteriores foi declarada concluída.

## Extração local de controles, estilos e preferências (03/12/2026)

Etapa 3, sobre a `main` com PR #124 (`735b6d9`), preservando a etapa 2:
diálogo, barra de comandos, tela cheia, ícones e mensagens genéricas em
`assets/js/presenter/`; estilos em `assets/css/presenter/`; seletor simbólico em
`assets/js/size-picker.js`. Persistência compartilhada recebe normalizador e chave
do EEVL Scripts, conservando `eevl-presenter-tools-v1` e o fallback em memória. A página
de projeção não carrega mais os estilos do editor/figuras; o espelho continua
recebendo o CSS do conteúdo do professor. Ferramentas e documento de anotações,
captura do espelho e integração com SISO continuam pendentes.

O checador inclui uma página sem EEVL Scripts que exercita os controles compartilhados,
suas traduções, foco, teclado, recusa de tela cheia e descarte de listeners.
Sua preparação agora aguarda o documento iniciado sob controle do service worker:
a primeira ativação provoca recarga em `registerPWA()`, e o checador antes podia
avançar contra o editor que seria substituído. A página de teste do diálogo aguarda
o evento `close`, em vez de presumir entrega após um temporizador de zero ms.

Validação local em Node 26.13.1: `npm.cmd test` com 5.330 aprovações, nenhuma
falha, 2 ignorados e 12 TODO; 50 testes específicos de apresentador, preferências,
layout, manifesto e service worker aprovados. Edge 158.0.4370.45: apresentador
37/37, incluindo quatro cenários internos na página independente dos controles.
O cenário Apps/SISO também passou após estabilizar a preparação da PWA.
Layout: 28 aprovações e 1 falha no cenário de listagem/abertura da pasta;
interface compacta: 20 aprovações e 2 falhas (largura da barra de celular e
expectativas da barra/configurações ao voltar ao desktop). Os mesmos resultados,
incluindo mensagens e geometria da barra, foram reproduzidos em checkout temporário
intacto da `main` em `735b6d9`, sem as etapas 2 e 3. Essas três falhas não foram
corrigidas nesta extração. Permanecem pendentes os ensaios físicos e em outros
navegadores listados em [PRESENTER-MODE.md](PRESENTER-MODE.md).

## Extração local do gerenciador do apresentador (03/12/2026)

Etapa 2 do plano: sessão, transporte e posicionamento da projeção em
`assets/js/presenter/`, consumidos por `presenter-host.js`. O EEVL Scripts conserva
captura, validação, diálogo, estilos, preferências e ferramentas de anotação;
essas extrações e a integração com SISO continuam pendentes. O contrato compartilhado
está em [API.md](API.md#apresentador-assetsjspresenter); o comportamento e os ensaios
permanecem em [PRESENTER-MODE.md](PRESENTER-MODE.md).

Validação local sobre `4614231`: Node 26.13.1, suíte completa com 5.320 aprovações,
nenhuma falha, 2 ignorados e 12 TODO; 39 verificações específicas de apresentador,
manifesto offline e service worker aprovadas. O índice gerado da ajuda foi normalizado
em LF antes da suíte, sem alteração de conteúdo versionado. Edge 158.0.4370.45:
35 aprovações e 1 timeout no carregamento da miniatura do SISO no menu Apps,
também observado antes da extração. Os cenários de apresentação/anotações passaram.
Dois monitores físicos, caneta/toque reais, leitor de tela, outros navegadores e
ensaio offline completo continuam pendentes; testes de cache não os substituem.

## Publicação no catálogo (03/12/2026)

O EEVL Scripts passa a integrar o catálogo como aplicativo experimental, mantendo o endereço existente. O autor relatou validação bem-sucedida do funcionamento offline na versão anterior; isso não substitui a regressão desta integração. As traduções en/es continuam disponíveis na interface, mas não foram revisadas por humanos.

## Preferências e offline (02/12/2026)

Atualização de 02/12/2026, baseada na `main` com PR #100: preparo offline do
EEVL Scripts pelo botão entre Apresentador e Configurações, com o componente
compartilhado; seletor Claro/Escuro/Automático em Configurações, preferência
compartilhada com o portal. Contrato e teste `--only-preferences` em
[SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md#preferências-e-offline).

## Correção após a PR #96: atualização do cache

Branch `fix/studio-apps-eraser-cache`, baseada em `ee88fb5` (PR #96 integrada).
Relato: Apps mostrava `appsMenu`/`appsMenuTip` e a borracha não funcionava.
O site publicado envia `Cache-Control: max-age=600`; os testes anteriores usavam
`no-store`, sem testar atualização com recursos antigos ainda frescos no cache.
A versão 1.1.57 identifica as URLs dos pontos de entrada, módulos de apresentação
e recursos alterados; traduções também pedem revalidação. O checador agora preenche
o cache com um ponto de entrada antigo, traduções sem Apps e ferramentas anteriores,
confirma que permanecem no cache e só então abre a versão nova. Também verifica
exclusão e Desfazer por mouse real na Tela de anotações **embutida**, além da janela
separada já coberta. A borracha com arquivos atuais passou em ambos os contextos;
a atribuição da falha relatada à mistura de módulos é uma hipótese apoiada pelo
cache e pelos rótulos da imagem, não uma captura do navegador do usuário.

Validação: Node 26.13.1, suíte geral com 5.267 aprovações e nenhuma falha
(2 ignorados, 12 TODO); testes específicos 21/21. Edge 158.0.4370.45:
apresentador com cache antigo e prévia embutida 34/34, layout 24/24.

## Alteração local: ampliar o painel de figuras

Branch `feat/figures-panel-expand`, baseada em `527bf73` (PR #95).
Ícone pequeno à direita da faixa das abas amplia o painel completo e todas as abas;
o mesmo botão ou Esc restaura. Preserva as figuras existentes e seu estado de
visualização, acompanha atualizações e fecha ao remover a última figura. O painel
ampliado aparece no espelho do apresentador, com anotações fixas na tela.
Contrato em [SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md#figuras).

Validação local: Node 26.13.1, `npm test` com 5.267 aprovações, nenhuma falha,
2 ignorados e 12 TODO; Edge 158.0.4370.45: apresentador 32/32, layout 24/24,
3-D 22/22. Figuras 42 aprovações e 2 falhas de hover do Bode (Run/Fast Run),
já reproduzidas no baseline anterior à mudança. O ensaio de apresentação verifica
sete abas, espelhamento da expansão/restauração, tamanho do gráfico ao trocar de
aba, identidade do painel, zoom, datatip, anotações fixas e fechamento da última figura.
Na revisão local registrada nesta seção, o ensaio com dois monitores físicos permanecia pendente; em 03/12/2026, o autor relatou uso satisfatório com dois monitores, sem registro de versões ou hardware.

Na mesma versão local: borracha antes de Desfazer na Tela de anotações, com exclusão
individual do objeto, sincronização e desfazer compartilhado; menu Apps ao lado de
Exemplos, inicialmente com SisoApp em nova guia (`?full=1`), descrição traduzida e
miniatura de 72 × 45 px reutilizada do catálogo. Reutiliza os componentes
existentes; não duplica o SISO nem adiciona cálculos. Borracha e Apps também são
verificados no checador `scripts/check-presenter-browser.mjs`.

## Alteração em desenvolvimento: datatips paramétricos

`rlocus`: K, coordenadas do polo, ζ, ωₙ, τ e sobressinal estimado de segunda ordem.
`bode`/`margin`: módulo linear no gráfico em dB. `nyquist`/`nichols`: frequência.
Contrato e limites em [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md#datatips-de-gráficos-paramétricos),
metadados e pins em [SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md#figuras).
Testes novos: `tests/script-parametric-datatips.test.mjs` (analíticos, Run/Fast Run,
discreto, redução de pontos, restauração e apresentação de datatip fixo).
Verificação em Node 24.22.3: `npm test` sem falhas (2 testes ignorados e 12 TODO
preexistentes); os 7 testes específicos também passam. A verificação de figuras
no navegador foi tentada, mas o Chromium deste ambiente não tem executável
(`/usr/lib/chromium/chromium` ausente). Os cenários de hover/clique em Run e Fast
Run foram acrescentados ao checador; execução em navegador permanece pendente.


## O que foi entregue

### 01/12/2026 (PRs #83-#90)

PRs #83-#89 incrementaram o portal e aplicações fora do EEVL Scripts. PR #86 acrescentou `fsolve` e #88 incluiu no EEVL Scripts um exemplo didático de identificação por otimização. PR #90 acrescentou `c2dm` (coeficientes e matrizes), métodos compartilhados de conversão e `d2d`; detalhes, contratos e limites em [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md#conversões-de-sistemas-e-saída-em-coeficientesmatrizes) e [SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md#conversões-de-sistemas-no-editor). A fase de conversões descrita como próxima etapa abaixo, portanto, já foi entregue.

### 28–30/11/2026 (PRs #42–#67)

Fases 3 a 8 da proposta: tradutor, Worker sob CSP, Fast Run (~37× nos laços escalares), análise de tipos, ajuda
`help.html`, CodeMirror 6 vendorizado, estatística, depuração completa, gráficos com Plotly (SVG), abas e persistência em
IndexedDB, interface de celular, layout de computador, tipo `int`, traduções en/es (automáticas, não revisadas),
diagnósticos estáticos e gráficos adicionais (`histogram`, `errorbar`, `polarplot`, `yyaxis`, `fill`, `contour`).
Detalhes em `git log` e nas PRs.

### 30/11–01/12/2026 (PRs #68–#79)

| PR | Conteúdo |
| --- | --- |
| #68 | Este arquivo de estado (primeira versão) |
| #69 | Recuperação local por aba e arquivos recentes no fotovoltaico (`project-recent.js`, `project-recovery.js`) |
| #70 | Menu de contexto compartilhado (`context-menu.js`: botão direito, Shift+F10, tecla Menu, toque longo) e mensagem com Desfazer (`undo-toast.js`). Abas de script: selos à esquerda, × só na aba ativa, botão +, lista ⌄ quando não cabem (oculta só a extensão), arrastar com o mouse, setas no menu e Ctrl+Shift+←/→. Figuras: × e menu, fechar = `close(n)` no runtime, desfazer; depois de Stop o Worker novo recebe as figuras existentes. Pasta: menu (Abrir, Renomear, Excluir do disco). Workspace: menu por variável (Exibir, Plotar, Copiar nome/valor, Renomear, Apagar, Apagar todas); `exist(nome,'var')` |
| #71 | Desfazer em 5 s; Command Window com π à esquerda e ⏎ Executar à direita; botões de ação na pasta (lápis, copiar = Duplicar, lixeira/×); figuras sem barra no computador e menu com botão direito dentro do gráfico (Grade e Modo datatip com ✓) |
| #73 | Rótulos automáticos (`xlabel`/`ylabel` com o nome de variáveis simples; legenda com mais de uma série nomeada); grade ligada por padrão; Legenda no menu; "Inserir datatip aqui" e menu do datatip; duplo clique restaura o zoom |
| #74 | Barra do editor `⋯ Arquivo · Salvar (● se modificado) · π · Indentar`; coluna esquerda só com a pasta do computador (recolhida sem pasta, "Reabrir <pasta>" com o handle no IndexedDB, oculta sem File System Access); VERSION 1.1.43 |
| #75 | Ajuda mais rápida: índice gerado `registry-index.js` (a ajuda não importa o runtime), en/es sob demanda, preload, `content-visibility` e debounce. Pronta em ~1,35 s com 150 ms de latência e CPU 4× (antes 4,0 s) |
| #77 | Botão de ajuda único "?" (abre `help.html#função` sob o cursor; F1 continua a ajuda rápida): à direita da barra do editor no computador e antes de Configurações no celular; linha do celular na ordem do computador sem Indentar nem Run Selection |
| #78 | Menu **Exemplos** (faixa `#app-strip` no computador; "Exemplos…" no ⋯ no celular), 5 exemplos em `examples.js` (Fast Run, filtro Butterworth, plano por mínimos quadrados com 3-D, controle clássico e espaço de estados do autor, sem adaptações). Correções do runtime: `ptrim` só remove zeros exatos (produtos de `tf` mal escalados perdiam termos e o `margin` errava), `step`/`c2d` com realização balanceada (erro de até 10 % em sistemas mal escalados), `butter`/`filtfilt`, vários sistemas em `bode`/`step`/`impulse`/…, `hold on` acumula gráficos automáticos, sintaxe de comando (`format long`, `hold on`, `close all`…), `scatter` com cor por valor. **Gráficos 3-D próprios em SVG** (`plot3`, `scatter3`, `surf`, `mesh`, `view`, `zlabel`, `colorbar`, `colormap`, `shading`). Referências Octave de `butter`, `filtfilt` e margem mal escalada |
| #79 | Leitura e escrita de dados delimitados na pasta aberta: `readmatrix`, `writematrix`, `csvread`, `dlmread`, `csvwrite`, `dlmwrite` (detecção de delimitador e cabeçalho, `;` com vírgula decimal do Excel brasileiro). O tradutor coleta os nomes literais (também em forma de comando) e a página envia os arquivos ao Worker; o que o script grava volta em `files-out` e é gravado na pasta (ou baixado sem pasta) |

As PRs #80–#82 são de outros aplicativos (ícones e miniaturas; VERSION 1.1.48).

## Decisões do autor (30/11–01/12/2026)

Valem até nova decisão; as já incorporadas aos documentos de referência estão marcadas com o local.

- **Exemplos não são adaptados ao EEVL Scripts**: o que não rodar é corrigido no aplicativo para rodar como no MATLAB/Octave.
- **Sintaxe de comando aceita** (revisão da decisão anterior; ver SCRIPT-STUDIO.md, princípio 8).
- **3-D próprio em SVG**, nunca `unsafe-eval` na CSP (o 3-D do Plotly exige `new Function`).
- **Grade ligada por padrão; rótulos automáticos** só com variáveis simples; legenda automática só com mais de uma série
  (divergências documentadas em SCRIPT-RUNTIME.md).
- **`csvwrite`/`dlmwrite`: 5 algarismos significativos como o MATLAB** (o Octave 10.2 grava com precisão completa; os casos
  de referência usam valores com até 5 algarismos). `writematrix` usa 15.
- **Arquivos de dados**: só números nesta versão (texto/vazio → NaN em `readmatrix`; 0 em `csvread`/`dlmread`, como o
  Octave); qualquer texto delimitado (.csv, .txt, .dat…); sem `.xlsx`; só a raiz da pasta aberta.
- **Interface**: × só na aba ativa (o clique do meio fecha qualquer aba); figuras não se reordenam (o número da figura
  é semântico); Excluir do disco só na pasta do computador (lixeira ou menu, com confirmação, sem desfazer);
  Desfazer por 5 s sem atalho; botões do celular com 40 px de largura abaixo de 400 px (altura 44 px).
- **Rótulos dos gráficos de sistemas** ficam em inglês, como no MATLAB ("Time (seconds)").

## Próximas etapas combinadas (revisão no baseline b96e73f)

**Entregue desde este registro:** conversões `c2dm`/`d2d` e métodos compartilhados (PR #90); `fsolve` (PR #86); exemplo de identificação de sistemas (PR #88). Os requisitos abaixo foram mantidos como histórico do plano; somente os itens explicitamente ainda pendentes seguem abertos.

Conversões: o registro inclui `c2dm` (coeficientes e matrizes) e `d2d`, com métodos
zoh, tustin/bilinear, prewarp, matched SISO e Euler direto também em c2d/d2c.
Os cálculos ficam em `core/discretization.js`, usando o core existente. Contratos,
extensões didáticas e limites em [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md#conversões-de-sistemas-e-saída-em-coeficientesmatrizes).

O **Modo Apresentador** tem uma implementação experimental descrita no
[roadmap](../ROADMAP.md#modo-apresentador-planejado), com detalhamento em
[PRESENTER-MODE.md](PRESENTER-MODE.md): projeção, Tela de anotações, espelhamento e anotações
presas à tela. Editar, executar, rolar ou trocar arquivo/figura mantém a mesma
camada de anotações; a limpeza é manual. A composição padrão espelha o aplicativo completo, incluindo pasta,
workspace, menus e proporções dos painéis, com escala proporcional à janela do
professor. A projeção não tem ferramentas nem status; os controles ficam na
Tela de anotações do professor. Diálogos nativos do sistema ficam fora do espelho.
O botão de apresentador fica oculto no celular; a fonte do aplicativo fica em
Configurações em todos os layouts. Há uma tentativa de posicionar a projeção
em outra tela mediante suporte e permissão de gerenciamento de telas.
A validação completa em aula continua pendente. O documento distingue o que está implementado e os ensaios pendentes.

O menu também contém o exemplo de **identificação de sistemas por otimização**:
`fminsearch`/`filter`, reamostragem, `d2c` e comparação dos modelos, baseado no
Python do autor. Procedimento, limitações e verificação numérica em
[SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md#exemplo-de-identificação-de-sistemas-por-otimização).

1. **Miniaplicativo "Importar dados"** (combinado; depende de #79, já mesclado). Botão na faixa `#app-strip` (e no ⋯ do
   celular, como os Exemplos):
   - escolher arquivo da pasta aberta (ou enviar);
   - prévia em tabela das primeiras linhas como estão no arquivo;
   - opções detectadas e ajustáveis: separador de colunas (`,` `;` tab espaço `|`), separador decimal (`.` ou `,`),
     linha inicial dos dados, linha do cabeçalho; reutilizar `assets/js/script/runtime/delimited.js`;
   - marcar colunas e editar o nome de cada variável (vindo do cabeçalho, convertido em identificador válido:
     `Tensão (V)` → `Tensao_V`; validar com as regras do lexer);
   - saída: matriz única (`dados`) ou um vetor por coluna;
   - mostrar o código gerado (`readmatrix(..., 'Delimiter', ';', 'DecimalSeparator', ',', 'NumHeaderLines', 1)` e as
     extrações de colunas) e oferecer **Inserir no script** (posição do cursor) e **Executar agora** (Command Window).
2. **Confiabilidade dos testes de navegador**: o checador completo (`node scripts/check-script-studio-browser.mjs` sem
   flag) trava no bloco de figuras quando roda tudo de uma vez (isolado, `--only-figures` passa); o teste "script com
   breakpoint salvo roda até o fim" do `--only-mobile` falha às vezes; `build-octave-refs.mjs` diz "pacote ausente ou erro"
   quando o problema é outro (melhorar a mensagem).
3. **Sair do estado experimental**: o preparo offline do EEVL Scripts, ajuda, CodeMirror, Plotly e runtime foi implementado (ver [preferências e offline](SCRIPT-EXECUTION.md#preferências-e-offline)); continuam pendentes testes em Firefox, Safari (CSP com Worker por Blob), celular real, leitor de tela e revisão humana das traduções en/es (as mensagens do core numérico continuam em pt-BR).

## Pendências técnicas (não bloqueiam o uso)

- Linguagem: tipo `string`, extensões de [table](SCRIPT-RUNTIME.md#tabelas-numéricas-etapa-a), `datetime`, arrays N-D, tipos inteiros do MATLAB (`int8`…`uint64`); `[z,p,k] =
  butter(...)` (o tipo de saída dependeria de `nargout`); `help` só existe na Command Window.
- Validador do código gerado: os casos pendentes foram revisados. Passagem indevida de `env`, deslocamentos e
  `yield` fora das formas emitidas são rejeitados; vírgula de sequência e retorno de lista são aceitos por serem
  usados pelo gerador. A análise continua sendo uma defesa adicional, não um parser JavaScript completo.
- `filtfilt` usa o estado inicial do scipy (não o método completo de Gustafsson do MATLAB): pode diferir nas bordas.
- Fase 5: crescimento com capacidade reservada, painel de desempenho, especialização de funções por tipo (§6.2).
- Diagnóstico `intDivision` (a análise de tipos não sabe se um quociente é inteiro).
- Gráficos 3-D: sem iluminação, `surfc`, `contour3`, `waterfall`, `trisurf`; oclusão aproximada (algoritmo do pintor);
  `surf`/`mesh` acima de 200×200 faces são subamostrados (aviso); 200×200 leva ~0,2–0,3 s por quadro (arrasto usa LOD);
  parula aproximada (`experiments/scripts/colormaps.js`, fonte única do 2-D e do 3-D); em figuras mistas os eixos
  2-D não têm datatip fixo; a janela separada não tem menu de contexto. No celular o rótulo Z encosta na borda.
- Gráficos 2-D: sem handles de figura, `histogram` usa a regra de Scott, `contourf` só com níveis equidistantes,
  `errorbar` só vetores.
- Arquivos: renomear/excluir no disco e a leitura/escrita de dados só foram testados com File System Access simulado
  (o checador cria uma pasta em memória / OPFS); falta teste com pasta real no Chrome. Nome de arquivo montado em tempo de
  execução envia todos os arquivos de texto da raiz da pasta até 20 MB.
- `histcounts` não integra o corpus Octave porque não existe no Octave 10.2; a validação analítica e com NumPy
  permanece. O ponto de `rlocus` com ganho 5 é comparado às raízes da equação característica; `norminv` com
  broadcasting é comparado ao Octave com entradas previamente expandidas. Veja [as referências](../tests/script-studio/octave/README.md).
- Um tutorial (funções) usa a variável `area`, que esconde a função `area` e gera um aviso `shadowsFunction`.

## Como trabalhar no EEVL Scripts

- **Testes**: `npm test` (Windows: `npm.cmd test`) roda `scripts/check.mjs` e `node --test tests/*.test.mjs`.
- **Checador de navegador** (Chrome; `CHROME=/caminho` escolhe o binário): rode **por partes**, nunca o completo de uma vez
  (trava no bloco de figuras): `--only-editor` (inclui depuração e, depois, figuras), `--only-figures`, `--only-3d`,
  `--only-files` (inclui a pasta), `--only-tabs`, `--only-ws`, `--only-ctxmenu`, `--only-mobile`, `--only-layout`,
  `--only-i18n`. A parte de execução não tem flag própria.
- **Arquivos gerados** (não edite à mão; regenere e commite junto):
  - `assets/js/script/runtime/registry-index.js` — `node scripts/build-help-index.mjs` (teste exige atualizado; `--check`
    só confere). Rode sempre que mudar o registro de funções ou `help-forms.js`.
  - `experiments/scripts/help-content/outputs*.json` — `node scripts/build-help-outputs.mjs` (saídas dos tutoriais).
  - `data/offline-manifest.json` — `node scripts/build-offline-manifest.mjs`.
  - Em conflito de merge nesses arquivos, resolva qualquer lado e regenere.
- **VERSION** do `service-worker.js`: suba a cada mudança em recurso publicado (hoje `eevl-v1.1.48`).
- **Funções novas**: registro (`fn-*.js` em `assets/js/script/runtime/`), formas de uso em `help-forms.js`, tradução
  em `experiments/scripts/help-content/i18n/docs-en.js` e `docs-es.js`, mensagens em
  `assets/js/script/messages/` (pt-BR, en, es — há testes de paridade), docs em SCRIPT-RUNTIME.md, índice regenerado.
  Teste em Run e Fast Run (`tests/helpers/run-script.mjs`, opção `mode`).
- **Exemplos**: `experiments/scripts/examples.js`; `tests/script-studio-examples.test.mjs` exige que os 11 rodem
  inteiros em Run e Fast Run nos 3 idiomas e que o código (sem comentários e textos) seja idêntico entre idiomas.
- **Referências sem Octave no ambiente**: valores calculados com NumPy/SciPy fora do repositório (scripts em `scripts/`
  e `scripts/reference/`, fixtures em `tests/fixtures/`) ou à mão, justificados, e o caso acrescentado a
  `tests/script-studio/octave/cases.mjs` para geração futura (fica `todo` até lá).

## Como gerar referências do Octave

No Windows do autor (Octave 10.2.0 com os pacotes signal, control e statistics):
`node scripts/build-octave-refs.mjs --only-missing --octave "C:\Program Files\GNU Octave\Octave-10.2.0\mingw64\bin\octave-cli.exe"`.
Gere no branch que contém os casos novos e commite `tests/script-studio/octave/runtime.expected.json`. Os 5 avisos de
"pacote ausente ou erro" listados acima são esperados. Casos que gravam arquivos devem remover o `\r` (o Octave no
Windows grava CRLF; o helper `octWrite` de `cases.mjs` já faz isso). As referências P1 vieram do Octave 8.4.0 e não devem
ser regeneradas (o 10.2 é menos preciso em `log(1+1e-9i)`); cada resultado novo grava a sua versão. Detalhes em
[tests/script-studio/octave/README.md](../tests/script-studio/octave/README.md).

## Ideias combinadas com o autor (não iniciadas)

- **Servidor MCP local** (preferido à integração de IA no navegador): servidor Node no repositório, distribuído como
  extensão `.mcpb` para o Claude Desktop (sem instalar Node) e por `npx` para outros clientes MCP; ferramentas para
  ler/gravar scripts, verificar sintaxe, executar com o runtime do EEVL Scripts, consultar a ajuda; ponte opcional por WebSocket
  em `localhost` com a página aberta. Login em assinatura de IA por site de terceiros não é permitido; WebMCP ainda é
  experimental.
- **Outros mini aplicativos** na faixa `#app-strip`, como no MATLAB (o primeiro é "Importar dados").
