# API disponível

Inventário inspecionado em 26/11/2026. Somente código existente e importável é
descrito como API aqui; `assets/js/core/` existe (abaixo), mas não há API MATLAB/Octave genérica.
Propostas estão em [ROADMAP.md](../ROADMAP.md). Caminhos abaixo são relativos à raiz;
imports do consumidor devem ajustar a profundidade. Modelos numéricos não dependem do DOM.

O FastSim oferece análise opcional por período, pedida nas propriedades de cada voltímetro/amperímetro (`analysisMean`, `analysisRms`, `analysisIntegral`, `analysisIntegral2` e `analysisPeriod`, em segundos) e o registro do comando de cada chave (`analysisSwitch`). O contrato, os nomes no Workspace e os limites numéricos estão em [FAST-SIM.md](FAST-SIM.md).

## Portal: assets/js/i18n.js

| Exportação | Contrato e limites |
|---|---|
| SUPPORTED_LANGUAGES | lista imutável pt-BR/en/es |
| language | binding vivo do idioma atual |
| storage.get(key), storage.set(key,value) | localStorage opcional; falha de permissão não impede uso |
| resolveLanguage(saved,browserLanguage='en') | preferência válida, depois pt/es/outros; função pura |
| setLanguage(code) | Promise; carrega inglês e idioma, traduz DOM, persiste, atualiza lang e emite languagechange; última solicitação vence |
| t(key,values={}) | string com substituição de `{nome}`; fallback inglês, depois chave |
| localized(value) | string ou metadado por idioma com fallback `.en` |
| formatNumber(value,options={}) | formata com ponto decimal, independente do idioma; somente apresentação |
| languageLabel(code) | PT-BR/EN/ES; preserva código desconhecido |
| languageAvailability(languages) | aviso localizado de idiomas reais do aplicativo |
| configureLanguagePicker(picker?) | preenche seletor compartilhado; usa #language por padrão |
| translate(container=document) | atualiza data-i18n, -html, -placeholder e -aria; não toca valores numéricos |

Requer ambiente navegador para o módulo completo (document, navigator, fetch). Regras,
cobertura e limitações em [I18N.md](I18N.md). Não converter resultado de formatNumber
de volta para entrada matemática.

```js
import {setLanguage, t, localized, formatNumber} from './assets/js/i18n.js';
await setLanguage('es');
const caption = t('resultCount', {count: formatNumber(2), total: formatNumber(10)});
const name = localized({en: 'Circuit', 'pt-BR': 'Circuito', es: 'Circuito'});
```

`assets/js/common.js` exporta `initialize()` (Promise: tema, seletor/idioma, config,
repositório e PWA), `siteRoot` (URL relativa da raiz) e `config` (binding carregado de
data/config.json). Os entrypoints app/document/lab montam páginas; não são biblioteca
matemática. Eventos e DOM pertencem a essa camada.

Páginas com interface própria podem chamar `setupTheme()` (seletor opcional
`#theme`, preferência `eevl-theme`, mudanças do sistema e de outras abas) e
`registerPWA()` separadamente. `assets/js/offline.js` exporta
`setupOfflineButton({before, translate})`; os padrões continuam sendo o seletor
`#language` e `t` do portal. O EEVL Scripts fornece seu destino na barra e seu tradutor.

## Tarefas em Worker: assets/js/workers/

`task-manager.js` exporta `createWorkerTaskManager({createWorker,encode?,decode,maxQueue=2,timeoutMs=30000})`.
API retornada: `submit(payload,{signal?,transfer=[],onProgress?})` → Promise,
`cancelAll()`, `snapshot()` → `{running,queued,disposed}` e `dispose()` idempotente.
Um Worker novo por tarefa; somente uma tarefa ativa, fila FIFO limitada e prazo
real desde o início da execução. Cancelamento termina o Worker e rejeita AbortError.
Excesso de fila, prazo e descarte usam códigos queue-full, timeout e disposed;
falhas nativas usam worker/message. Modelo, URL, protocolo e validações de domínio
pertencem ao adaptador. Payload e buffers devem ficar estáveis até o envio.
Progresso só repassa mensagens reais, sem estimativa automática. Detalhes, limites,
inventário, piloto RC/RL/RLC e medições em [WORKER-EXECUTION.md](WORKER-EXECUTION.md).
Não é pool, agendador de tempo virtual, interpretador ou substituto da sessão do EEVL Scripts.

## parfor no EEVL Scripts

`parfor` experimental está disponível em Run/Fast Run no navegador, com análise
conservadora de independência, capturas numéricas reais, saídas reais fatiadas y(i), Y(:,i), Y(i,:) e atribuições múltiplas e
limites de recursos. Dois auxiliares por padrão; `parfor (i=1:n, workers=4)`
ou `parfor (i=1:n, 4)` selecionam a quantidade daquela região. Não é uma API de execução arbitrária do gerenciador comum.
Contrato: [SCRIPT-PARFOR.md](SCRIPT-PARFOR.md). `createSession` gerencia os auxiliares
e Stop/dispose os encerram. Funções locais numéricas e suas dependências estáticas são admitidas; reduções e efeitos colaterais dentro da região não são suportados. Adaptador Node numérico rejeita a execução explicitamente.

## Apresentador: assets/js/presenter/

Infraestrutura de navegador, sem dependência dos aplicativos consumidores. Os consumidores são EEVL Scripts, SISO, FastSim e Lecture. Captura passiva, composição da vista e
comandos são comuns; os adaptadores mantêm documento/console/figuras e ligação ao
aplicativo. Guia: [PRESENTER-INTEGRATION.md](PRESENTER-INTEGRATION.md). Controles,
persistência opcional e estilos genéricos são compartilhados. Anotações usam os
módulos independentes descritos na seção seguinte.

| Exportação | Contrato e limites |
|---|---|
| `controller.js`: `createPresenterController({button,getContent,getContentSignature?,validateState?,validateAction?,presentationUrl?,source?,preferenceKey?,getAnnotationContext?,onAppAction?,onHover?,announce?,onDestroy?})` | Compõe sessão, ferramentas, preferências, controles e gerenciador. `getContent()` fornece mirror/lang/theme/options; acrescenta snapshot das anotações. Validadores e página comuns por padrão. `getAnnotationContext()` (padrão `'screen'`) escolhe a transparência mostrada: cada contexto guarda seus desenhos e seu desfazer, e ferramentas e cores são comuns (o Lecture usa um contexto por slide). `onAppAction(action) === true` trata uma ação do aplicativo, aceita pelo `validateAction` do consumidor, antes das anotações. API: open/close/preview/closeAnnotations/raise/isPreviewOpen/refresh/snapshot/destroy; `raise()` traz a Tela de anotações aberta para cima de um diálogo que o aplicativo abriu depois dela, sem recarregá-la. `onHover` recebe pixels do viewport capturado ou null. |
| `mirror.js`: `createMirrorCapture({source?,exclude?,cursorHidden?,getContext?})` | Captura DOM passivo e estilos locais; `capture()` retorna snapshot validável; `destroy()` desconecta observadores/listeners. Não copia scripts, handles ou execução; um canvas vai como imagem PNG dos seus pixels (`encodeCanvas`, até cerca de 3 megapixels, comparada no máximo a cada 400 ms); um canvas WebGL sem `preserveDrawingBuffer`, que sai vazio quando lido assim, é lido por `captureStream()` só enquanto a captura existe. Um iframe da mesma origem é copiado como bloco do seu tamanho com a página dele num shadow root (`mirror-frame-css.js` reescreve `html`/`body`, unidades de viewport e media queries do quadro); de outra origem ou sem a origem, só o lugar. Leva também os atributos `data-*` do elemento raiz (`root.rootDataset`, opcional na validação), dos quais as folhas de estilo podem depender. `snapshotElement(element,{width,height})` tira uma foto única de um elemento, mesmo fora do documento, com seus estilos próprios e de shadow root (miniaturas). `getContext(root)` fornece identidade opcional do conteúdo sem dependência de seletores do EEVL Scripts. |
| `schema.js`, `mirror-schema.js` | `validPresentationState` valida os oito campos mínimos; `validPresentationAction` aceita somente ferramentas, anotações, desfazer, limpeza e ponteiro. `validPlainData` rejeita ciclos e objetos não simples; permite números não finitos em dados científicos. `validMirror` limita árvores, profundidade, texto e vocabulário DOM passivo. |
| `view.js`, `mirror-view.js` | Factories da vista de apresentação e receptor passivo; entradas estáticas em `assets/presenter/`. A vista recebe validadores opcionais para consumidores com campos adicionais e `onState(state,{preview,lang})` para a página do consumidor desenhar o que acrescenta; a API inclui `sendAction(action)`, validada pelos mesmos validadores. `destroy()` libera canal, controles, observadores e listeners. |
| `commands.js` | Ponte síncrona de mesma origem para open/close/closeAnnotations, versão 1 e sessão de 128 bits; controles verificam janela do iframe e sessão antes de agir. Não contém execução ou arquivos. |
| `plotly-hover.js`: `hoverPlotlyAt(Plotly,plots,point)` | Converte pixels do viewport da origem pelas escalas dos eixos já existentes; chama hover/unhover, sem carregar Plotly ou calcular modelo. |
| `manager.js`: `createPresenterManager(options)` | Recebe `presentationUrl` absoluto (string ou URL), `getState()`, `validateState(state)` e `validateAction(action)` obrigatórios. `getSignature(state)` opcional, padrão `JSON.stringify`, deve identificar toda mudança visível. Callbacks: `onAction`, `onStatus`, `onWarning` e `onSync(valid)`. `source` opcional é a janela do professor (padrão `window`). |
| API do gerenciador | `open()` abre/reutiliza a projeção por gesto explícito; retorna janela ou null. `previewUrl()` inicia/reutiliza a sessão e retorna URL com `session`/`preview=1`, sem montar UI. `close()` fecha somente a projeção. `refresh(force=false)` publica mudanças válidas; retorna false quando inativo, inalterado ou inválido. `snapshot()` retorna `{session,status}`. `destroy()` encerra comunicação, temporizador, janela e listeners; é idempotente e impede reabertura. |
| `channel.js`: `createPresenterHost({session?,getState,validateState,validateAction,onAction?,onStatus?})` | Retorna `{session,publish,dispose}`. `publish()` captura por `getState`; `publish(state)` valida e publica o snapshot fornecido. Estado inválido não é enviado. `onAction(action) === true` indica que o adaptador já tratou a publicação; outro retorno provoca publicação do estado atual. |
| `channel.js`: `createPresenterClient({session,validateState,validateAction,onState?,onStatus?})` | Retorna `{sendAction,requestState,destroy}`. Valida conteúdo recebido e ações enviadas. Sem validadores explícitos, host e cliente lançam TypeError; não existe aceitação genérica por padrão. |
| `screens.js` | `otherScreenBounds(details)`, `requestScreenPlacement(source=window)` e `placeOnScreen(popup,bounds)`. Posicionamento é melhor esforço; API ausente, permissão negada ou movimento bloqueado não impedem a janela normal. Dados de telas não são transmitidos. |
| `controls.js`: `createPresenterHostControls({button,open,close,previewUrl,refresh,announce?,id?})` | Monta diálogo e iframe na página do botão, com nomes pt-BR/en/es e foco devolvido ao fechar. `previewUrl()` fornece URL ou null. Retorna `preview()`, `closeAnnotations()`, `setStatus(status)`, `setWarning(key)`, `sync(valid)` e `destroy()`. Observa idioma/tema e solicita `refresh(true)`. Não cria sessão nem conhece o conteúdo apresentado. `id` padrão `presenter-preview`; usar IDs diferentes para múltiplas instâncias. |
| `controls.js`: `createPresenterViewControls({header,statusElement,fullscreenButton,stageFrame,preview,translate,onCommand?})` | `header` contém um `strong` de identificação e os elementos fornecidos. Na prévia, cria comandos `open`, `close`, `closeAnnotations` por callback; o consumidor verifica a sessão e a autorização. Na projeção, oculta a barra e oferece tela cheia por duplo clique ou F no palco. Falha de tela cheia mantém a janela e informa o status. Retorna `retext()` e `destroy()`, que remove listeners e restaura a estrutura original. |
| `preferences.js`: `createPresenterPreferences({key,normalize,storage?})` | `key` não vazia e `normalize(value)` obrigatórios; `storage()` padrão acessa sessionStorage dentro de tratamento de erro. `get()` e `set(value)` retornam cópias independentes; `set` normaliza e tenta persistir. JSON corrompido usa o padrão do normalizador. Acesso negado mantém o valor em memória. O esquema e a chave pertencem ao consumidor; não muda automaticamente o escopo entre aplicativos. |
| `messages.js`, `icons.js` | Mensagens genéricas de host/vista e `presenterText(lang,key)` com fallback inglês; `presenterIcon(name,document?)` gera SVG local. As mensagens específicas de editor/figuras ficam no adaptador do EEVL Scripts. |

Estilos em `assets/css/presenter/host.css` e `view.css`, usando os tokens do portal.
O CSS de vista destina-se à página de apresentação, não à página principal do app.
A decisão de ocultar o botão do EEVL Scripts no celular permanece no adaptador local.
O seletor simbólico já existente foi movido para `assets/js/size-picker.js` e
`assets/css/size-picker.css`: `createSizePicker({button,options,value,label,onChange,preserveFocus?})`
retorna `setValue`, `close` e `destroy`. Cada opção possui `value` e `label` (texto
ou função); rótulos podem ser atualizados ao mudar o idioma. Mantém navegação por
setas/Home/End/Enter/Esc e a opção de preservar foco durante edição.

As ferramentas/cores/tamanhos do EEVL Scripts mantêm o normalizador existente e a chave
`eevl-presenter-tools-v1` na sessão da aba. O documento de anotações não é salvo por
esse serviço. Estado, histórico e renderização de anotações são compartilhados em
`assets/js/annotations/`; a captura passiva e a vista estão no módulo comum.

O gerenciador cria a sessão somente ao abrir a projeção ou pedir a URL da prévia.
Consulta mudanças a cada 150 ms enquanto conectado, sem garantia de latência.
Perda de foco/visibilidade publica após os listeners do mesmo evento; `pagehide`
encerra o canal, preservando a última vista no cliente. Fechar/reabrir a projeção
mantém a mesma sessão enquanto o professor está aberto. Conteúdo e histórico são
responsabilidade do adaptador; o gerenciador não salva nem interpreta anotações.

O protocolo existente permanece v1, com sessão aleatória de 128 bits, sequência,
heartbeat de 2 s e timeout de 8 s, na mesma origem e navegador. A sessão evita
mistura acidental; não isola código malicioso da mesma origem. Validadores de
cada consumidor devem limitar tipos, tamanhos e ações permitidas. A infraestrutura
não oferece execução nem acesso a arquivos por conta própria. O canal deve usar
o mesmo contrato nos dois lados; não é uma API de rede remota.

Os recursos ficam offline sob demanda, sem precache de todos os aplicativos.
Testes: `tests/presenter-manager.test.mjs`, `tests/presenter-storage.test.mjs`,
`tests/browser/presenter-controls.html`, `tests/presenter-channel.test.mjs`,
`tests/presenter-screens.test.mjs`, `tests/offline-manifest.test.mjs` e
`tests/service-worker.test.mjs`. Estado da integração e ensaios de navegador em
[PRESENTER-MODE.md](PRESENTER-MODE.md).

## Anotações: assets/js/annotations/

Componente independente do apresentador, editor, runtime e matemática do EEVL Scripts.
Usar `assets/css/annotations.css` e os estilos do seletor de tamanho; o consumidor
fornece o elemento `host` que recebe o SVG e o elemento `toolbar`. A camada usa
coordenadas normalizadas de 0 a 1, em um viewBox de 1600 × 900, preservando a
geometria, larguras, cores, opacidade e tamanhos de texto do componente original.
Seu redimensionamento é proporcional à superfície; não ancora desenhos ao conteúdo.

| Módulo/API | Contrato |
|---|---|
| `core.js` | `TOOLS`, `COLORS`, `TEXT_SIZES`, `ANNOTATION_VIEWBOX`, `ANNOTATION_LIMITS`, `defaultToolColor`, `toolPreferences`, `normalizeDocument` e `createAnnotationState`. O normalizador copia itens válidos e descarta inválidos/excedentes; não é o validador estrito do transporte. O estado local oferece `get`, `replace`, `add`, `remove`, `clear` e `undo`, com até 20 passos; `replace` reinicia seu histórico. |
| `schema.js` | `validItems`, `validPoint`, `validToolPreferences` e `validAnnotationAction`: validação estrita, sem alterar dados. Rejeita chaves extras, tipos desconhecidos e limites excedidos. Ações: `annotations` (substituição completa), `annotation-undo`, `pointer`, `tool`, `color` e `text-size`. Não aceita comandos de execução ou arquivos. |
| `session.js`: `createAnnotationSession({context='screen',preferences?,onPreferences?})` | Estado oficial de uma camada e histórico compartilhado entre vistas. `apply(action)` valida e aplica; retorna false para ação inválida, contexto incorreto ou documento idêntico. `snapshot()` copia `{annotations,annotationContext,pointer,toolPrefs}`. `getRevision()` muda ao alterar/desfazer o documento; ponteiro e preferências não entram no histórico do desenho. `onPreferences(value)` recebe cópia normalizada para persistência opcional pelo consumidor. |
| `renderer.js`: `createAnnotationRenderer(document?)` | Retorna `svgElement`, `renderItem` e `textElement`. Recebe itens já normalizados/validados; gera SVG e texto literal em foreignObject por `textContent`, sem interpretar HTML. Usa o documento fornecido (padrão global). |
| `view.js`: `createAnnotations({host,toolbar,lang?,onChange?,onAction?,onUndo?,onPointer?})` | Monta ferramentas, paleta, texto e SVG. `onChange(items)` fornece o documento completo após uma edição; `onAction` informa operações locais e preferências. `onUndo` opcional delega ao histórico oficial; ausente, usa o histórico local. `onPointer` fornece ponto normalizado ou null. O componente não exige canal, janela de projeção, Worker nem armazenamento. |
| API da vista | `setContext`, `setDocument`, `getDocument`, `setPointer`, `setPreferences`, `setLanguage`, `setTool`, `getTool`, `undo`, `clear`, `destroy`. Mudar contexto cancela o rascunho e limpa o estado local; o chamador reaplica o snapshot da nova camada. Não mudar contexto ao editar/rolar/trocar conteúdo. `setDocument` rejeita documentos com itens inválidos/excedentes, preservando a vista e anunciando o limite. `destroy` cancela gestos, descarta texto em edição, remove elementos/listeners e restaura o posicionamento do host. |
| `messages.js` | `ANNOTATION_LABELS` em pt-BR/en/es; ferramentas, paleta, cores, tamanhos e anúncios acessíveis existentes. |

Limites preservados: 5.000 itens, 100.000 pontos no documento, 10.000 por traço e
2.000 caracteres por texto. A sessão oficial limita o histórico a 20 passos e
500.000 pontos retidos, descartando os mais antigos. O helper local preserva seu
limite original de 20 passos; para várias vistas e orçamento agregado, usar a sessão
oficial e delegar `onUndo`. Anotações não têm salvamento em disco nem refazer.

Para sincronizar duas vistas, o consumidor aplica em uma sessão as substituições
de `onChange` e as ações de ferramenta/cor/tamanho, e redistribui o snapshot.
Mapear o desfazer para `annotation-undo`; o transporte do apresentador já leva
essas mensagens no protocolo v1. Não transmitir `add`/`remove`/`clear` locais
como comandos novos: são notificações da UI, e o documento vai por `onChange`.
Os handlers de teclado pertencem à superfície/barra; edição de texto mantém seus
atalhos. Pointer Events usam captura, cancelamento e tolerância de borracha por
objeto. A vista e o seletor usam o documento do host, inclusive em iframe.

O EEVL Scripts fornece apenas captura, consulta visual de datatips e os adaptadores do
seu estado/protocolo. Os antigos `presenter-annotations*.js` são reexportações e o
CSS local importa o estilo comum. Testes: `tests/annotations-session.test.mjs`,
`tests/presenter-annotations.test.mjs` e `tests/browser/presenter-controls.html`
(inclui duas vistas, texto literal, geometria, foco, teclado e descarte). O checador
do apresentador também desenha/cancela com mouse real na página independente.

## Circuitos dinâmicos: simulators/electrical-circuits/shared/model.js

API local de laboratório, versão 1.0.0, não motor genérico de simulação.

`presets`: objetos rc, rl, series, parallel; `VERSION`; `MAX_STEPS = 80000`;
`CircuitError(code)` com códigos parameters, resolution ou nonfinite.

Entrada `p`: `{topology, excitation, resistance, inductance, capacitance, source,
v0, i0, duration}`. UI: Ω, mH, µF, V, mA, ms. `source` usa **mA no paralelo** e V
nas demais topologias. `excitation`: step/natural. Todas as propriedades são validadas,
inclusive valores de campos inativos. Estados internos `[vC, iL]` em V/A.

| Função | Resultado |
|---|---|
| validate(p) | objeto validado; erro de limites/tipo |
| characteristics(p) | R/L/C em SI, tau ou omega0/alpha/zeta, regime e taxas |
| recommendedDuration(p) | duração sugerida em ms; ainda depende da validação e orçamento |
| input(p) | fonte efetiva em SI; zero na resposta natural |
| initialState(p) | vetor de estados SI |
| derivative(p,state) | derivadas SI da topologia |
| rk4Step(state,h,f) | novo estado; h em segundos, f recebe vetor; RK4 fixo |
| homogeneous(y0,d0,alpha,omega0,time) | [y,dy/dt] para a equação homogênea de segunda ordem |
| analyticalState(p,time) | estados em forma fechada; time em segundos |
| simulate(p,options={}) | parâmetros, características, samples, step, errorV/I, work, heat, energyResidual e version |

`options.refinement`: inteiro 1…8. `samples` contém time, vc, il, vR, vL, iR, iC,
source, energy, power, loss, exactVC e exactIL em SI. O passo atende à taxa mais rápida;
orçamento excedido é rejeitado. Comparação analítica não é validação experimental.

```js
import {presets, simulate} from './simulators/electrical-circuits/shared/model.js';
const result = simulate({...presets.rc, source: 5, duration: 500});
const finalVoltage = result.samples.at(-1).vc; // aproximadamente 4.966 V
```

`shared/worker.js` recebe `{id, parameters}` e responde `{id,result}` ou `{id,error}`.
`shared/execution.js` adapta esse protocolo ao gerenciador comum de tarefas; a UI
cancela a execução anterior e mantém somente o resultado da solicitação mais recente. `shared/equations.js` exporta
`equations(topology)` como pares [chave de tradução, LaTeX]. diagram/chart são helpers
de UI/DOM, não algoritmos de controle nem interpretador simbólico genérico.

Na UI 1.1.0 desses dois aplicativos, `chart.js` expõe `referenceRange(topology,quantity)`
e `dataRange(result,quantity,visible)` para limites Y de apresentação. `chart` recebe
uma faixa opcional `[low,high]`; retorna geometria com limites e indicação `outside`.
Os SVGs expõem `data-y-min`, `data-y-max` e `data-out-of-range`. As faixas são mantidas
ao recalcular, trocar idioma, ocultar curvas ou restaurar os parâmetros da mesma
topologia. Ajustar/restaurar escala são ações explícitas; trocar topologia aplica
a faixa de referência correspondente. Nada disso altera os dados da simulação.

## Template RC: templates/simulator/model.js

`defaults`, `limits`, `validate(p)`, `rk4(value,step,derivative)` e `simulate(p=defaults)`.
Parâmetros `{voltage,resistance,capacitance,initialVoltage,duration}` em V/Ω/µF/V/ms.
Resultado `{parameters,samples,tau,step,maxError}`; samples têm time/voltage/exact em
s/V/V. Duração ≤100τ, bounds próprios e integração de primeira ordem. O formato **não
é o mesmo** de shared/model.js; use adaptador explícito se for compartilhar consumidores.

## Amp-op de um polo: assets/js/circuits/opamp-gbw.js

`opampBode(gain, gbw)` devolve dados de magnitude em dB e fase em graus, com frequência em Hz, reutilizando a análise SISO compartilhada. Requer ganho finito ≥ 1 e GBW finito positivo. O modelo é `A(s)=gain/(1+s*gain/(2π*gbw))`; GBW é o produto assintótico. Ele não modela saturação, alimentação ou slew rate. A extensão de netlist EEVL `E... gain GBW=...` é detalhada em `docs/VISUAL-EDITOR.md` e não é SPICE padrão.

## Fundação linear de netlists: assets/js/circuits/

`linear-netlist.js` exporta `parseLinearNetlist(text,options)`,
`assembleLinearNetlist(text,options)`, `solveLinearDC(text,options)` e
`LINEAR_NETLIST_LIMITS`. Subconjunto numérico R/C/L/V/I, `.op`/`.end`, título
na primeira linha por padrão (`firstLineIsTitle:false` desativa). Assembly G/C
CSC, fontes em SI, resultado DC com tensões/correntes/KCL/potência. Não aceita
modelos, includes, expressões, formas de onda ou análises transientes/não lineares.
`linear-execution.js::createLinearCircuitExecution` adapta o gerenciador de
Workers para `submit({netlist,options},{signal})`. [Contrato completo, limites,
fontes MIT, bloqueios legais e evidências](LINEAR-SPICE.md).

**Análise AC linear.** `parseLinearNetlist` aceita em fontes `V`/`I` a especificação
SPICE `AC <mag> [faseGraus]` (`V1 a 0 DC 1 AC 1 0`, `V1 a 0 1 AC 1`, `V1 a 0 AC 1 90`;
DC omitido vale 0; fase em graus, magnitude ≥ 0) e o cartão `.ac dec|oct|lin <n> <fstart> <fstop>`
(Hz, `0 < fstart ≤ fstop`, no máximo um). O resultado ganha `ac` (cartão) e `components[i].ac`
somente quando presentes; o DC ignora o estímulo AC. Cartões malformados lançam `PARSE_ERROR`
com `lineNumber`. `assembleParsedLinearNetlist(circuit,{structuralEntries=[]})` monta um circuito já analisado
(os limites de texto valem só no parser). `structuralEntries` contém pares `[linha,coluna]`
validados e reservados como zeros na estrutura CSC, para Jacobianas não lineares sem
adicionar condutância.
`linear-ac.js` exporta `solveLinearAC(textOuParsed,{frequencies,sweep,maxPoints=10000,solver:'dense'|'sparse'})`,
`acFrequencyGrid(sweep,maxPoints)` e `LINEAR_AC_LIMITS`. Fonte de frequências: `frequencies`
(Hz, finitas e > 0), senão `sweep`, senão o cartão `.ac`; sem nenhuma, `AC_NO_SWEEP`
(não há faixa automática: a grade do Bode do EEVL Scripts depende de polos/zeros de uma
função de transferência). Grades `dec`/`oct`: `logspace(log10 f1, log10 f2, round(n·décadas|oitavas)+1)`
do core (mesma aritmética do Bode); `lin`: `linspace(f1,f2,n)`. Excesso: `AC_LIMIT`.
Resolve `(G + jωC)x = b_AC`; `solver:'dense'` usa `csolve` do core, `'sparse'` o
`createComplexSparseFactorization` de `core/sparse.js` (análise do padrão uma vez por varredura). Retorna `{solver,frequencies (Hz),omega,nodes,
phasors{nó:{re[],im[]}},magnitude,magnitudeDb,phaseDeg (desembrulhada por unwrap),
branchCurrents{V/L:{re,im,magnitude,phaseDeg}},residual,residualScale}`. Matriz singular:
`SINGULAR_MATRIX` com `frequency` e a frequência na mensagem. Somente regime senoidal permanente
de circuitos lineares R/C/L/V/I; sem transiente, não linearidade ou ponto de operação.
Opção aditiva `extraStamps:[{row:{node}|{branch},col:{node},value}]` (usada por `nonlinear-ac.js` para fontes
comportamentais E): entradas reais somadas a `G` depois da montagem (posições reservadas por `structuralEntries`);
nomes sem distinção de caixa, terra `'0'` ignorada, nome desconhecido → `INTERNAL_STAMP`. Sem a opção, a montagem é
exatamente a usual.

## Diodos e DC não linear: assets/js/circuits/

Módulos `diode-model.js`, `nonlinear-netlist.js` e `nonlinear-dc.js`; contrato,
cartões e limites em [NONLINEAR-DC.md](NONLINEAR-DC.md). Unidades SI; v = V(anodo) - V(catodo).

- `diodeEval(v,params={})` retorna `{i,g}` com `i = Is(exp(v/(n Vt))-1) + ISR(exp(v/(NR Vt))-1) + gmin v` e
  `g = di/dv`. Padrões `{Is:1e-14,n:1,Vt:0.025852,gmin:1e-12}` (`DIODE_DEFAULTS`).
  `isr:0,nr:2` controlam o ramo de recombinação.
  Aceita ainda `bv:0`, `ibv:1e-3` e `nbv:1`; `bv>0` ativa o termo suave de ruptura reversa
  e sua derivada. `nbv` define seu fator de idealidade reversa (PSpice NBV), conforme
  [modelo e limites](NONLINEAR-DC.md#ruptura-reversa-e-referência-externa).
  Acima de v/(n Vt)=80 o exponencial é continuado linearmente. `RangeError` se
  Is, n, Vt não forem finitos > 0, gmin < 0 ou v não finito.
- `junctionVcrit(Is,n,Vt)` retorna `n Vt ln(n Vt/(sqrt(2) Is))`; `RangeError` para parâmetros inválidos.
- `limitJunction(vNew,vOld,nVt,vcrit)` retorna `{v,limited}`. Só limita se
  vNew > vcrit e |vNew-vOld|/nVt > 2 (compressão logarítmica); `limited` é
  verdadeiro quando v difere de vNew. `RangeError` para argumentos não finitos ou nVt <= 0.
- `parseNetlist(text,{firstLineIsTitle=true})` aceita R/C/L/V/I, fontes comportamentais
  `E/G ... VALUE={expr}`, diodos, MOSFETs, BJTs e chaves nos subconjuntos descritos
  em [NONLINEAR-DC.md](NONLINEAR-DC.md#cartões-suportados). Retorna
  `{nodes,components,diodes,mosfets,bjts,switches,behavioralSources,models,linearText,firstLineIsTitle}`;
  cada diodo traz `{name,anode,externalAnode,cathode,model,area,Is,n,rs,isr,nr,cjo,vj,m,fc,tt,lineNumber,placeholder}`. Erros com
  `code` (`PARSE_ERROR`, `NETLIST_UNSUPPORTED`, `NETLIST_LIMIT`, `NETLIST_RESERVED_NAME`)
  e `lineNumber`. Nomes iniciados por `R__` são reservados. Somente o nó `"0"` é terra.
  `TypeError` para argumentos de tipo errado.
- `parseBehavioralExpression(source,{temperatureC=27,parameters={}})` compila uma AST
  restrita, sem `eval`, e retorna `{nodes,ast,evaluate(voltageFn),evaluateSmallSignal(voltageFn,{reltol=1e-9,abstol=1e-12,maxEvaluations=1024})}`;
  `evaluate` (caminho do Newton, inalterado) retorna `{value,derivatives:Map}`. `evaluateSmallSignal` (só AC de pequenos
  sinais) devolve os mesmos `value`/`derivatives` mais `{onBoundary,differentiable,boundaries,conflict,nearest,evaluations,truncated}`:
  cada decisão de ramo (comparação, verdade do operando de `IF`/`&`/`|`/`!`, empate de `MIN`/`MAX`/`LIMIT`, segmento de
  `TABLE`, sinal de `ABS`/`SGN`/`PWR` em 0, corte de `ATAN2`) está numa fronteira quando a grandeza testada depende de
  tensão e `|distância ao limiar| <= abstol + reltol·escala`; `boundaries[]` traz `{origin,value,threshold,distance,scale,nodes}`.
  A expressão é reavaliada com os desfechos alternativos de cada fronteira (combinações, até `maxEvaluations`);
  `differentiable` é falso se algum lado dá valor ou derivada diferente, ou se o limite de avaliações for excedido.
  Critério em [NONLINEAR-DC.md](NONLINEAR-DC.md#ac-de-fontes-comportamentais). Suporta aritmética, comparações/lógica, `V(n[,n])`, `IF`,
  `LIMIT` (valor intermediário dos três argumentos), `ABS`, `SGN`, `TABLE` (interpolação
  linear com clamp nas extremidades), `PWR(x,y)=abs(x)^y`, `MIN`/`MAX`, `ATAN2`, as funções
  `SQRT SIN COS TAN ASIN ACOS ATAN SINH COSH TANH EXP LN LOG10` e `TEMP` fixa. Derivadas analíticas
  por nó para todas elas; domínio inválido (ex.: `SQRT` de negativo, `ATAN2(0,0)`) lança `RangeError`.
  Rejeita funções e parâmetros desconhecidos, aridade errada ou resultados não finitos.
- `solveNonlinearDC(netlistOuParsed,options)` com padrões `NONLINEAR_DC_DEFAULTS`:
  `reltol 1e-3, vntol 1e-6, abstol 1e-12, gmin 1e-12, maxIter 100, gminStepping false,
  sourceStepping false` sem fontes comportamentais (e `firstLineIsTitle`). Com fontes
  comportamentais, tenta source stepping automaticamente se Newton direto falhar; o chamador
  pode usar `sourceStepping: false` para desativá-lo. Se uma expressão comportamental não está
  definida na partida (`SQRT`/`LN` fora do domínio, derivada indefinida, divisão por zero,
  `ATAN2(0,0)`), monta uma semente em estágios (fontes comportamentais em zero, depois ativadas
  quando definidas) e reinicia o Newton dela; sem convergência, lança `RangeError` com
  `code: 'BEHAVIORAL_DOMAIN'`, `source`, `lineNumber`, `expression`, `detail`, `voltages` e
  `diagnostics`. Após recuperação, o resultado traz `behavioralDomainErrors` (ausente quando não
  houve erro) e fases `behavioral-seed` no `history`. Ver
  [NONLINEAR-DC.md](NONLINEAR-DC.md#partida-com-expressões-fora-do-domínio-em-0-v).
  Opções inválidas lançam `RangeError`/`TypeError`.
  Resultado: `converged`, `reason` (`converged|max-iterations|singular|non-finite`), `iterations`,
  `x`, `nodes`, `nodeVoltages`, `branchCurrents`, `components`, `diodes[{name,v,i,g}]`,
  `residual`/`maxKclResidual`, `maxVoltageConstraintResidual`, `powerBalanceError`, `history`.
  Fontes `E/G VALUE` participam da Jacobiana analítica no DC e da integração transitória;
  `behavioralSources` informa valor/derivadas finais. Ao inicializar transientes com fontes
  comportamentais, tenta gmin/source stepping se o Newton direto falhar.
  Falhas estruturais (ilhas flutuantes, laços V/L) lançam os erros de `solveLinearDC`.
- `nonlinear-ac.js::solveSmallSignalAC(text,{op,behavioral,...opçõesDeSolveLinearAC})`: AC de pequenos sinais linearizado
  no ponto de operação (`solveNonlinearDC` com `op`) para diodos, MOSFET, BJT, chaves e fontes comportamentais `E/G VALUE`.
  Resultado de `solveLinearAC` mais `operatingPoint` (com `behavioralSources` quando houver) e `smallSignal[]`; cada fonte
  comportamental aparece como `{name,type:'behavioral',sourceType:'E'|'G',lineNumber,value,gains:{nó:∂f/∂V(nó)},maskedBoundaries?,nearestDecision?}`.
  `behavioral:{reltol,abstol}` (padrão `BEHAVIORAL_AC_DEFAULTS = {reltol:1e-9,abstol:1e-12}`) é a tolerância do teste
  "no limiar". Fonte não diferenciável no ponto de operação: `Error` com `code:'AC_BEHAVIORAL_NONDIFFERENTIABLE'`,
  `source`, `lineNumber`, `expression`, `value`, `voltages`, `boundaries` e `details` (os mesmos campos, clonáveis, que o
  Worker de análise repassa). `linearizeNetlist(text,{op,opOptions,behavioral})` devolve `{text,stamps,op,devices,parsed}`
  (`stamps` completa `text` para fontes E; passe ambos a `solveLinearAC`); `behavioralSmallSignal(parsed,op,tol)` devolve
  `{cards,stamps,sources}`; `describeBoundary(b)` descreve uma fronteira em inglês. Contrato em
  [NONLINEAR-DC.md](NONLINEAR-DC.md#ac-de-fontes-comportamentais).

## Transiente linear: assets/js/circuits/linear-transient.js

Análise transiente de R, C, L, V e I (sem diodos); método, erro local e limites em
[LINEAR-SPICE.md](LINEAR-SPICE.md#análise-transiente). Unidades SI; o parser DC
(`parseLinearNetlist`, `solveLinearDC`) não muda e continua rejeitando `.tran`, `PULSE`, `SIN`, `PWL` e `IC=`.

- `parseTransientNetlist(text,{firstLineIsTitle=true,tran})` aceita o cartão
  `.tran tstep tstop [tstart [tmax]] [UIC]`, fontes V/I com `[DC] x`, `PULSE(v1 v2 td tr tf pw per)`,
  `SIN(vo va [freq td theta phase])` ou `PWL(t1 v1 t2 v2 ...)` e `IC=` em C e L. Retorna
  `{tran,linearText,uicText,sources,ics,firstLineIsTitle}`. Erros com `code`
  (`PARSE_ERROR`, `NETLIST_UNSUPPORTED`, `NETLIST_LIMIT`, `SINGULAR_MATRIX`) e `lineNumber`.
  `tran` (objeto) substitui/dispensa o cartão `.tran` em uso programático.
- `validateTran({tstep,tstop,tstart,tmax,uic})`, `evalWaveform(wave,t)` e
  `waveformBreakpoints(wave,tstop,limit)` (tempos das descontinuidades de derivada em (0,tstop]).
  Para SIN, o tempo local é `max(0,t-td)`. Até o início, a fonte mantém `vo + va·sin(phase·π/180)`,
  inclusive na inicialização do transitório. O editor usa o mesmo valor para calcular o ponto de operação de uma fonte SIN.
- `solveLinearTransient(netlistOuParsed,options)` com padrões `LINEAR_TRANSIENT_DEFAULTS`:
  `method 'trap'|'be' ('trap'), reltol 1e-3, abstol 1e-12, vntol 1e-6, trtol 7, maxSteps 1e6, fixedStep false`
  e opcionais `hmin` (1e-12 tstop), `hmax` (min(tmax,(tstop-tstart)/50)), `tran`, `firstLineIsTitle`.
  Resultado: `converged`, `reason` (`converged|max-steps|timestep-too-small|singular|non-finite`),
  `method`, `tran`, `initial` (`dc-op|uic`), `time[]`, `nodes` (nomes, sem o terra), `nodeVoltages`
  e `branchCurrents` (um `Float64Array` por nó/ramo V,L; `'0'` inclui zeros), `x` (último estado),
  `breakpoints[]`, `stats {accepted,rejected,factorizations,restarts}`. Em falha numérica ou
  `max-steps` devolve o trecho já calculado com `converged:false`. Opções inválidas lançam `RangeError`/`TypeError`.

## Fonte dinâmica `LAPLACE`: assets/js/circuits/laplace-source.js

Fonte de tensão `E<nome> n+ n- LAPLACE {V(a[,b])} = {H(s)}` (forma PSpice), simulada em ponto de operação, varredura DC,
AC e transiente pela realização em espaço de estados de [rational-tf.js](#função-de-transferência-racional-assetsjscorerational-tfjs)
convertida em elementos lineares. Equações, condições iniciais e limites em
[LINEAR-SPICE.md](LINEAR-SPICE.md#fonte-dinâmica-laplace); evidências em [validation/laplace-source.md](validation/laplace-source.md).

- `parseLaplaceTransform(texto,{maxOrder=8})` → objeto de `rationalTF`. Aceita números (sufixos SPICE), `s`, `pi`,
  `+ - * / ^` (expoente inteiro constante, |k| ≤ 16) e parênteses; recusa funções, `V()`, `TEMP`, comparações e números
  seguidos de letras que não são sufixo SPICE (`2s`, `1ms`). Erros: `SyntaxError`/`RangeError` (`code` `TF_IMPROPER`, `TF_ORDER`).
- `parseLaplaceCard(cartão,{lineNumber})` → `{name,p,n,input:{a,b},inputText,transform,tf}`; `splitLaplaceCard(cartão)` só separa
  as partes (ou `null`); `isLaplaceCard(linha)`. Erros: `code:'PARSE_ERROR'` com `subcode` `laplace-syntax`, `laplace-input`
  (a entrada deve ser só `V(a)` ou `V(a,b)`), `laplace-improper`, `laplace-order`, `laplace-transform`, `laplace-limit`.
- `parseLaplaceRational(texto,{maxOrder=8})` → `{num, den, tf}`: os polinômios de H(s) como escritos (potências decrescentes, D não
  normalizado, fator comum exato s^k cancelado) e `tf` = `rationalTF(num, den)` (o que `parseLaplaceTransform` devolve). Usado pela
  importação do editor para preencher `num`/`den` do bloco Transfer Function.
- `laplaceRealizationCards(fonte, unique, {initialStates?})` → `{card, extra, stateNodes, stateCapacitors, realization}` (cartões
  C/G/R/E gerados; `initialStates` = {nó de estado: valor} vira `IC=` nos capacitores de estado, usado pela exportação).
- `firstOrderInitialState(tf, y0)` → estado x1 que dá a saída y0 numa H(s) de ordem 1 sem termo direto (y0/C1; para 1/s, x1 = y0
  exatamente). `RangeError` para outras ordens, D ≠ 0 ou y0 não finito.
- `applyLaplaceStateIC(texto, sources, ic)` → `{text, ic}`: com `.tran … UIC`, move as entradas do `.ic` sobre nós de estado para
  `IC=` do capacitor de estado (semântica SPICE; o resto do `.ic` volta em `ic`). Chamada por `runCircuitAnalysis`.
- `expandLaplaceSources(texto,{firstLineIsTitle=true})` → `{text, sources}`: substitui cada cartão pela realização (o cartão
  mantém nome e número de linha; os cartões gerados vão antes de `.end`). `sources[k]`: `{name, lineNumber, num, den, order,
  originPoles, omega0, sigma, stateNodes, stateCapacitors, input}`. `LAPLACE_STATE_NODE` reconhece os nós de estado `__eevl_lap_<nome>_x<i>` (com o sufixo `_<k>` de colisão de nomes);
  `LAPLACE_LIMITS` = `{maxOrder:8, maxIntermediateDegree:32, maxExponent:16, maxSources:64}`.
- Integração: `netlist-expand.js` substitui `.param` em `H(s)` (exceto `s`) e renomeia nós/nome em `.subckt`;
  `runCircuitAnalysis` chama `expandLaplaceSources` depois da expansão e das diretivas, devolve `laplace` (metadados acima)
  quando há fontes e troca um sistema DC singular por `code:'LAPLACE_DC_SINGULAR'` (`sources`, `stateNodes`, `cause`) quando
  alguma fonte tem polo em `s = 0`. `.ic V(<nó de estado>)=v`: sem UIC prende o nó no ponto de operação de t = 0; com UIC
  (cartão `.tran … UIC` ou `options.tran.uic`) vira `IC=v` do capacitor de estado (`applyLaplaceStateIC`); UIC com `.ic` em nó
  comum continua `IC_CONFLICT`. `linear-netlist.js` isenta os nós de estado da verificação de referência DC por R/V/L.
- Testes: `tests/laplace-source.test.mjs` (analítico, convergência e, opcionalmente, ngspice com `NGSPICE` e
  `NGSPICE_CODEMODELS`) e `tests/rational-tf.test.mjs`.

## Análises do editor em Worker: assets/js/circuits/analysis-*.js

- `analysis-core.js::runCircuitAnalysis({kind, netlist, options, files})` é o ponto de entrada síncrono e puro para `op`, `dc`, `ac` e `tran`; `files` fornece o mapa opcional de bibliotecas para expansão. Devolve `{kind, result}` e dados adicionais de diretivas quando aplicável, com objetos clonáveis. `kind` desconhecido lança `ANALYSIS_KIND`; `netlist` que não seja texto, `ANALYSIS_INPUT`. O subconjunto de fontes B convertido para E/G, seus limites e diagnósticos estão em [VISUAL-EDITOR.md](VISUAL-EDITOR.md).
- O pré-processador aceita `.func nome(arg,...) {expressão}` global e local à definição, inclusive chamadas aninhadas, argumentos com tensões e declarações após o uso em parâmetros e fontes comportamentais. Chamadas na expressão `H(s)` de fontes `LAPLACE` são expandidas antes da análise racional, preservando a variável `s` e os parâmetros da instância; a entrada da fonte continua limitada a `V(a[,b])`. Nomes livres são resolvidos no escopo de parâmetros da chamada; não se propagam funções locais para um subcircuito global independente. Corpos com sondas `V()`/`I()` diretas, recursão, funções desconhecidas ou sintaxe fora dos avaliadores são recusados; sondas podem ser argumentos em fontes comportamentais. Limites: profundidade 16 de chamadas, corpo de função até 4096 caracteres, texto expandido até 32768 caracteres e profundidade da AST até 512; expressões numéricas de parâmetros continuam limitadas a 512 caracteres, e `TABLE` a 64 pares. Em fontes B, `IF` usa a condição LTspice `x >= 0,5`, inclusive quando introduzido por uma função; ela é convertida para uma comparação antes da avaliação E/G, cujo `IF` continua usando `x != 0`. No limiar, a análise AC segue a política de não diferenciabilidade documentada. Operadores booleanos e `^` do LTspice continuam recusados em fontes B. Os testes estão em `tests/spice-func.test.mjs` e `tests/ltspice-behavioral-reference.test.mjs`.
- Fontes E/G de netlists LTspice também aceitam `VALUE {expressão}` sem `=`. Nessa forma, `IF` usa o limiar LTspice `x >= 0,5`, e XOR/operadores booleanos ainda são recusados. A forma canônica EEVL `VALUE={expressão}` mantém suas regras existentes. A importação normaliza a sintaxe antes de construir o circuito.
- Fontes G comportamentais aceitam atributos `Rpar` e `Cpar` positivos, também em subcircuitos com parâmetros. Eles são normalizados em elementos paralelos, preservando os sinais e a semântica da expressão da fonte.
- Fontes E/G `VALUE` também aceitam sondas `I(Vnome)` para fontes independentes e `I(Rnome)` para resistores lineares simples, com a mesma polaridade, aproximação e aviso das fontes B. Um subconjunto exato de `DDT` é normalizado: em fonte de corrente B ou G, `C*DDT(V(a,b))` ou `DDT(V(a,b))*C`, com `C` finito, positivo e constante, usa um capacitor quando os terminais coincidem e uma realização com buffer e fonte controlada quando são diferentes. A forma deve aparecer diretamente na fonte, com coeficiente numérico ou um único parâmetro, que pode variar por `.step`; `DDT` dentro de `.func` ainda não é expandido para essa realização. No caso controlado, transiente com UIC é recusado com `DDT_CONTROLLED_UIC_UNSUPPORTED`. A fonte original é substituída e o diagnóstico informativo `behavioral-ddt-capacitor` registra a conversão; seu nome de corrente não é preservado. Coeficientes dependentes de tensão e outras formas continuam recusados com `behavioral-ddt-unsupported`. Em expressões comportamentais, `LOG(x)` é natural como `LN(x)`; o avaliador numérico de parâmetros mantém `LOG` de base 10.
- Fontes comportamentais suportam `UPLIM(x,y,z)` e `DNLIM(x,y,z)` com largura `z >= 0`, inclusive argumentos variáveis e chamadas dentro de `.func`. A largura zero equivale a `MIN`/`MAX` e precisa ser constante em relação aos nós; largura negativa gera erro. A curva, as derivadas e a divergência AC no ponto não diferenciável estão em [NONLINEAR-DC.md](NONLINEAR-DC.md). A exportação LTspice usa as funções nativas.
- `TABLE` aceita ordenadas dependentes de tensão com abscissas constantes e crescentes. Em DC/transiente, sua Jacobiana instantânea é uma aproximação da iteração quase estática do LTspice; em AC, ordenadas ficam no valor de operação. O aviso `behavioral-table-approximation` indica possíveis diferenças de realimentação e convergência. Exportação de ordenadas variáveis é suportada para LTspice; outros dialetos são recusados por falta de validação.
- `runCircuitAnalysis` inclui `diagnostics` quando a expansão produz avisos, inclusive por execução de `.step`. Para `I(R)` de um resistor linear simples, `behavioral-b-resistor-approximation` informa que DC/transiente usam corrente instantânea, enquanto LTspice usa aproximação quase estática. Em AC, o valor da corrente no ponto de operação é preservado e sua derivada é zerada; outras entradas da expressão continuam contribuindo para o pequeno sinal. A expansão usa uma fonte de 0 V em série e uma fonte H de 1 Ω, preservando o nome e a varredura do resistor. `EEVL_IR` é uma marca interna dessa semântica e não é uma função SPICE portátil. Modelos de resistor e atributos adicionais não são aceitos nessa sonda. Evidências em [ltspice-behavioral.md](validation/ltspice-behavioral.md).
- `analysis-worker.js` roda essa função num Worker de módulo; erros voltam como `{code, message, lineNumber}`.
- `analysis-execution.js::createCircuitAnalysisExecution({timeoutMs, maxQueue})` usa a faixa limitada de `assets/js/workers/task-manager.js` (`submit(request, {signal})`, cancelamento por `AbortSignal`). O editor experimental já executa o ponto de operação por ela; `.ac` e `.tran` usam o mesmo canal, mas o editor ainda não gera esses cartões nem exibe os resultados.
- Teste: `tests/circuit-analysis-core.test.mjs` (divisor resistivo, RC passa-baixa em fc: 1/√2 e −45°, carga RC contra 1−e^(−t/RC), clonagem estruturada). O `linear-worker.js` original (só `solveLinearDC`) permanece para os consumidores atuais.

### Importação de esquemas LTspice (`.asc`)

`assets/js/editor/domains/ltspice-asc.js::convertLtspiceAscToNetlist(text,{title})` converte um esquema LTspice ASCII
(Version 4 ou 4.1) desenhado com os **símbolos genéricos** do LTspice para a netlist do editor: tanto os arquivos gerados
pelas páginas `simulators/analog-electronics/bjt-amp/` e `fet-amp/` quanto exemplos didáticos e esquemas de terceiros.
Retorna `{netlist,warnings,stats:{components,wires,labels}}`; entradas acima de 512 KiB, símbolos, diretivas e parâmetros
fora do mapeamento abaixo são rejeitados com `LtspiceAscError` (inclui a linha quando disponível), para que uma conversão
parcial nunca pareça válida. `decodeAscBytes(bytes)` lê os bytes do arquivo: UTF-16LE (com ou sem BOM, formato do
LTspice XVII e 24), UTF-8, ou Windows-1252 (versões antigas, em que µ é o byte 0xB5).

| Símbolo LTspice | Cartão EEVL | Observações |
|---|---|---|
| `res`, `res2`, `cap`, `polcap`, `ind`, `ind2` | `R`, `C`, `L` | `Rser`/`Lser` viram elementos em série com nó interno `<id>_n<k>`; `Rpar`/`Cpar`, em paralelo; `ic=` é mantido; classificações (`V`, `Irms`, `Ipk`, `tol`, `pwr`, `mfg`, `type`…) e `tc1`/`tc2` são ignoradas com aviso |
| `diode`, `zener`, `schottky`, `LED`, `varactor` | `D` | sem `Value`, usa `.model D D`, como o LTspice |
| `voltage`, `current`, `load`, `load2` | `V`, `I` | `SINE(` → `SIN(`; `Rser` da fonte de tensão vira resistor em série; com forma transitória e `AC` juntas, fica só a parte da análise do esquema (`.ac` sem `.tran`: AC), com aviso |
| `e`, `e2`, `g`, `g2`, `f`, `h` | `E`, `G`, `F`, `H` | `E … Laplace=H(s)` → `E … LAPLACE {v(a[,b])} = {H(s)}` ([fonte LAPLACE](#fonte-dinâmica-laplace-assetsjscircuitslaplace-sourcejs)) |
| `sw` | `S` | modelo de `Value` ou, se vazio (`""`), de `SpiceModel`; em `.model … SW(…)` um `Vh` negativo (transição suave do LTspice) vira `VH=|Vh|`, a meia largura da transição tanh do EEVL, com aviso (curva não idêntica) |
| `bv`, `bi`, `bi2` | `E … VALUE={…}`, `G … VALUE={…}` | nome com prefixo `E`/`G` (`B1` → `EB1`), com aviso |
| `npn`, `npn2`, `npn3`, `pnp`, `pnp2` | `Q` | |
| `nmos`, `pmos`, `nmos4`, `pmos4` | `M` | 3 terminais: corpo = fonte |
| `njf`, `pjf` | `M` + dois `D` | ver abaixo |
| `Opamps/opamp` | `E out 0 in+ in- Aol GBW=…` | amp-op de um polo do EEVL ([opamp-gbw](#amp-op-de-um-polo-assetsjscircuitsopamp-gbwjs)); `Aol`/`GBW` da `SpiceLine` (padrões 100K e 10Meg); `.lib opamp.sub` é descartado; sem trilhos de alimentação nem slew rate |

Conectividade: pontas de fio, pinos e rótulos que estão sobre um fio (de qualquer direção, inclusive diagonal) se
ligam a ele; dois fios que apenas se cruzam **não** se ligam, como no LTspice. Rotações `R0…R270` giram no sentido
horário da folha (y para baixo) e `M0…M270` espelham x depois da rotação. Dois rótulos no mesmo fio nomeiam uma só
rede (o terra prevalece; senão o primeiro), com aviso. Rótulos que não são identificadores (`+Vs`, `V.out`) são
renomeados (`pVs`, `V_out`), com aviso. Um nome de instância que não começa pela letra do cartão recebe a letra
(`U1` do amp-op → `EU1`). `WINDOW`, `IOPIN`, `LINE`, `RECTANGLE`, `CIRCLE`, `ARC`, `DATAFLAG`, `BUSTAP` e textos `;` são desenho. R, C ou L com os dois terminais na mesma rede (curto-circuitados pelo desenho) ficam fora da netlist, com aviso, porque o parser do EEVL recusa esse elemento. Numa diretiva de várias linhas, a linha que começa com `+` continua o cartão anterior.

Diretivas: `.model`, `.param` (também `.param nome valor`), `.ic`, `.nodeset`, `.step`, `.meas`, `.global`, `.subckt`/`.ends`,
`.include`/`.lib`, `.op`, `.ac`, `.dc` e cartões SPICE digitados na folha (por exemplo `K1 L1 L2 1`) passam para a netlist,
onde o parser do editor aplica os próprios limites. `.tran` aceita `Tstop`, `Tstep Tstop [Tstart [Tmax]]` e `uic`;
`startup`, `steady` e `nodiscard` são ignorados com aviso; com `Tstep = 0` o passo é `Tmax` ou `Tstop/1000`, no máximo
1/50 do período da fonte `SIN` mais rápida (50 pontos por ciclo de rede).
`.temp`, `.options`, `.save`, `.backanno`, `.probe`, `.plot`, `.wave` e afins são ignorados com aviso. Outras diretivas
(`.noise`, `.four`, `.tf`, `.func`, `.machine`…) são recusadas. Sem diretiva de análise, só há aviso.

**Partes de biblioteca da Analog Devices.** Os macromodelos dos CIs acompanham o LTspice sob a licença da ADI e não
estão no EEVL. Quando há um modelo próprio do EEVL para a família do CI ([generic-ic-models.js](#modelos-próprios-de-cis-assetsjscircuitsgeneric-ic-modelsjs)),
o importador usa esse modelo, desde que receba o `.asy` do símbolo: `convertLtspiceAscToNetlist(text, {symbols})`, com
`symbols = {nome ou caminho: texto do .asy}`. No editor, são os `.asy` da pasta do EEVL Spice: o usuário copia o símbolo
da própria instalação do LTspice (`lib/sym/…`), e o arquivo não sai do navegador. Do `.asy` saem só as posições e os
nomes dos pinos (`parseAsyPins`). Os pinos são ligados às portas do modelo pelo nome (VIN, SW, FB, GND, PGND, IN+, V-…);
aliases da mesma porta (GND e PGND) são unidos por 1 mΩ, e cada pino sem papel no modelo (BST, RT, TR/SS, PG…) recebe
1 GΩ para o terra do CI, para que a rede dele continue definida. A instância vira `X<nome> … EEVL_<MODELO> <parâmetros>`,
a definição `.subckt` entra na netlist, um `.lib <parte>.sub` do esquema é descartado e um aviso diz que o modelo é
simplificado e não é o do fabricante. Sem o `.asy`, a mensagem pede o arquivo. Um símbolo de biblioteca sem modelo no
EEVL, ou um amp-op sem `.asy`, continua recusado com a explicação de licença, assim como `.lib LTC.lib`/`standard.*`.
Por isso a maioria das demos de produtos ainda não abre.

**Modelos das bibliotecas do LTspice.** Um diodo, transistor ou MOSFET cujo `.model` não está no esquema (o LTspice o
tira de `standard.dio`/`.bjt`/`.mos`, que o EEVL não distribui) recebe, com aviso, uma aproximação própria do EEVL a partir
do datasheet quando a peça está em `DEVICE_PARTS` (`generic-ic-models.js`: 1N4148 e 1N914 `D(IS=4n N=1.9 RS=0.6 CJO=4p
TT=6n BV=100 IBV=5u)`, VF ≈ 0,72 V a 10 mA; IPB65R420CFD `NMOS(VTO=4 KP=0.4)`, RDS(on) 0,42 Ω a VGS 10 V), e, nos outros
casos, um modelo genérico: `D` e `NPN`/`PNP` com os padrões SPICE, MOSFET de 3 pinos `NMOS(VTO=2 KP=1)` ou
`PMOS(VTO=-2 KP=1)`. Uma chave `S` sem `.model` continua recusada. Com uma biblioteca da pasta no esquema, nada é
acrescentado.

**Fonte flutuante de ponte retificadora.** Uma fonte `V` sem terminal no terra cujas duas redes só tocam diodos (a entrada
CA de uma ponte) fica sem referência quando todos os diodos cortam; o LTspice a segura com o gmin das junções. O importador
acrescenta `R<fonte>_gnd` de 100 MΩ do terminal negativo ao terra, com aviso: sem ele, o `LT8312_boost.asc` levava 62 s em
vez de 13 s.

**Controladores de conversores chaveados.** Um CI controlador da tabela `IC_PARTS` com `controller` (hoje LT8610, buck;
LT8312, PFC boost; LT3798, flyback PFC) vira o bloco genérico **Controlador de conversor de potência** do editor
([abaixo](#controlador-de-conversor-de-potência-power-controller-modeljs)), com a configuração e os parâmetros da tabela:
linha `* @block X<nome> power_controller …`, instância `X<nome> <nós> EEVL_PWRCTRL_<TIPO>_<hash>` e o `.subckt` gerado. Os
pinos do CI são ligados às portas do bloco por `mapControllerPins` (aliases em `CONTROLLER_PIN_ALIASES`: VC/ITH → comp,
INTVCC → vreg, SENSE → cs, DCM → zcd…). O nome do CI só aparece nos avisos. Nos tipos boost e PFC boost, os nós do
estágio (`in`/`lin`, `sw`, `out`) não são pinos: o importador segue o pino GATE até o MOSFET (direto ou por um resistor),
toma o dreno como `sw`, o indutor ligado a ele (o outro terminal é a entrada), o diodo cujo anodo é o dreno (o catodo é
`out`) e, no PFC, o resistor de sensoriamento da fonte do MOSFET ao terra (`Rs`, numérico). Falta de qualquer um deles é
erro explícito. O MOSFET e o diodo ficam no circuito (GATE em nível baixo: o MOSFET fica cortado e o diodo, reversamente
polarizado); o chaveamento médio fica dentro do bloco, e o indutor conduz a corrente média por ciclo. Um acoplamento `K`
desse indutor (enrolamento auxiliar) é descartado com aviso: o enrolamento só veria a tensão média do indutor, e com K = 1
e as pequenas cargas RC do enrolamento o transitório deixava de convergir.

Nos tipos flyback e flyback PFC, o indutor no dreno é o primário (indutância de magnetização; o outro terminal é a
entrada) e o `K` que o acopla dá os outros enrolamentos. O secundário é o enrolamento com um diodo cujo anodo está no seu
terminal quente (o catodo é `out`, o outro terminal é `ret`); o auxiliar, quando existe, é o enrolamento ligado ao FB por
um resistor e voltado ao terra do controlador. As relações de espiras saem das indutâncias: Nps = √(Lp/Ls) e
Naux = √(Laux/Ls). O `K` é descartado, o enrolamento auxiliar é retirado e o nó dele passa a ser a porta `aux` do bloco
(o patamar de desmagnetização Naux·(Vout + Vfo), que o divisor do FB amostra e a fonte de polarização retifica); primário
e secundário ficam como indutores simples (o primário conduz a corrente média de magnetização; o diodo de saída fica
reversamente polarizado). Sem enrolamento auxiliar, `aux` vai para um nó próprio (`X<nome>_aux`). O MOSFET, o grampo RCD
e o resistor de sensoriamento (`Rs`) seguem como no boost.

**Diodos em série (`N=`).** A opção de instância `N=<k>` de um diodo do LTspice são k diodos iguais em série; o importador
usa um modelo derivado `<modelo>_S<k>` com N, RS e BV multiplicados por k e CJO dividido por k (mesma corrente, tensão
dividida), com aviso. `k` deve ser inteiro de 1 a 100.

Teste local com o `LT3798_flyback.asc` das demos da ADI (arquivo enviado pelo usuário, com aviso de copyright; **não**
incluído no repositório) e um `.asy` escrito para o teste com 17 pinos nas posições das pontas dos fios e nomes pela
função de cada rede (datasheet do LT3798: CTRL1–3, VREF, OVP, VC, COMP+, COMP−, FB, DCM, VIN, EN/UVLO, INTVCC, GATE,
SENSE, VIN_SENSE, GND): abre com avisos (K1 com três indutores descartado, L2 trocado pela porta AUX, Nps = 3,9736,
quatro DFLZ33 em série, modelos próprios de BSC42DN25NS3, GSD2004W-V, DFLZ33 e MBRS1100, pinos CTRL e COMP± com 1 GΩ).
Os 20 ms do `.tran 20m` rodam em 0,6 s no Node; com 60 ms, nos 6 últimos ciclos de 600 Hz: saída média 23,50 V (patamar
do divisor 1,25·(1 + 100 kΩ/5,49 kΩ) = 24,02 V menos Vfo = 0,5 V), ondulação 2,2 V pico a pico (C5 de 200 µF, reduzido
10× no esquema), fator de potência 0,969, entrada 47,4 W e saída 46,0 W. A regulação de corrente de saída (CTRL) não é
modelada. Não comparado com o LTspice.

Teste local com o `LT8312_boost.asc` das demos da ADI (arquivo enviado pelo usuário, com aviso de copyright; **não**
incluído no repositório) e um `.asy` escrito para o teste com os pinos nas posições deduzidas das pontas dos fios
(o `.asy` real vem da instalação do LTspice do usuário): o esquema abre com avisos (1N4148 e IPB65R420CFD pelos modelos
acima, K1 descartado, 100 MΩ na fonte da rede) e os 500 ms do `.tran 0 500m 400m` rodam em ~13 s no Node. Nos 10 últimos
ciclos de 600 Hz: saída média 393,2 V (alvo do divisor 1,25·(1 + 3 MΩ/9,53 kΩ) = 394,7 V), ondulação 5,3 V pico a pico,
fator de potência 0,999, distorção harmônica da corrente de rede 3,2 % (até a 13ª), pico da corrente de rede 0,95 A,
potência de entrada 78,0 W e de saída 77,3 W; corrente média em L1 0,594 A, igual à média de |I(V1)| (0,592 A) a 0,3 %.
A simulação com chaveamento, que o LTspice faz, levaria cerca de 12 min no EEVL (2 ms em 3 s, medido) e não foi feita;
os números acima não foram comparados com o LTspice.

Conferência com saídas do próprio LTspice (11/12/2026): os esquemas de exemplo `AC.asc`, `DC op point.asc`,
`DC sweep.asc`, `TRAN.asc` e `DC op point - STEP.asc` do projeto [spicelib](https://github.com/nunobrum/spicelib)
(`examples/testfiles`) vêm com a netlist `.net` e os resultados `.raw` gerados pelo LTspice. A topologia convertida
coincide com a netlist do LTspice nos cinco. Comparando os `.raw` com o EEVL: ponto de operação idêntico
(V(out) = 0,5 V); AC do RC 100 Ω/10 µF, 51 frequências, diferença complexa máxima 9,0e-16 V; transitório do RC
1 kΩ/1 µF com degrau PWL, diferença máxima 1,95e-5 V nos 23 pontos que o LTspice gravou (em float32, interpolando o
EEVL). Os arquivos de terceiros não foram copiados para o repositório; o LTspice não foi executado nesta etapa.

Esquema de usuário no repositório: `tests/fixtures/ltspice/GeradotImpulso.asc` (LTspice 4.1, Windows-1252), gerador de
surto CWG 1,2/50 µs – 8/20 µs com rede de acoplamento/desacoplamento, cedido pelo autor do projeto. O teste dispara o
surto em 10 µs (em vez de 37,5 ms) e confere, na tensão em aberto `Out_P` com Vsurge = 1000 V: pico entre 950 e 1010 V,
frente 1,67·(t90 − t30) dentro de 1,2 µs ± 30 % e tempo até meia amplitude dentro de 50 µs ± 20 % (IEC 61000-4-5).
Valores medidos no EEVL com o `.tran` original (janela 37–38 ms, passo 0,1 µs): pico 991,9 V, frente 1,50 µs, meia
amplitude em 41,7 µs. Não foram comparados com o LTspice.

Para JFET nível 1 `NJF`/`PJF` com `B=1`, o importador mapeia a lei de canal quadrática do caso suportado para MOS1 (`KP=2·BETA`, `VTO`, `LAMBDA`, `RD` e `RS`) e cria duas junções explícitas de porta (`DGS` e `DGD`). Elas reutilizam o modelo nativo de diodo do EEVL: corrente direta/reversa com `IS`, `N`, `ISR` e `NR`, mais carga de depleção transitória `CJO`, `VJ`, `M` e `FC`, usando `CGS`/`CGD` e `PB` do modelo JFET. Em `PJF`, a orientação dos diodos é invertida. Assim, a física de canal, fuga de porta e capacitância de junção nos casos representáveis atua em CC, CA linearizada e transitório sem duplicar equações do solver. A representação ocupa três elementos de netlist e não preserva um único símbolo J; o identificador original `J` é convertido em `M` e o aviso explicita a expansão. A tradução segue a forma de corrente de canal do nível 1 com `B=1` descrita no [manual ngspice](https://ngspice.sourceforge.io/docs/ngspice-45-manual.pdf) e os parâmetros/capacitâncias listados na [referência LTspice para JFET](https://ltspicehelpmanual.azurewebsites.net/jjfet.htm); os testes verificam a corrente Shockley da porta e uma resposta RC transitória.

Para os JFET, o subconjunto ainda não é compatibilidade geral LTspice: `B≠1`, impacto de ionização (`ALPHA`/`VK`), coeficientes ou condições térmicas não padrão, multiplicador de área da instância e ruído não são representados. Parâmetros físicos desconhecidos ou malformados são rejeitados; parâmetros de ruído não padrão são avisados. O multiplicador de área de instância não é lido pelo conversor e não deve ser usado nesses arquivos. O modelo JFET de nível 1 contém efeitos e defaults além do canal quadrático; resultados só se aplicam ao subconjunto explicitamente mapeado e não declaram equivalência geral ao LTspice.

A abertura de arquivos `.asc` está habilitada no editor experimental. A conversão ocorre localmente antes de `applyNetlistText`; erros deixam o circuito atual intacto. Testes do conversor e execução transitória: `tests/ltspice-asc.test.mjs`.

### Modelos próprios de CIs: `assets/js/circuits/generic-ic-models.js`

Modelos comportamentais simplificados, escritos para o EEVL a partir de princípios gerais (não derivados de modelos de
fabricantes), como texto `.subckt`: `genericIcSubckt(nome)`, `GENERIC_IC_MODELS`, `GENERIC_IC_PORTS`,
`GENERIC_IC_DEFAULTS`. Toda corrente controlada é uma fonte `E` com resistor de 1 Ω
(`E t to VALUE={v(from,to) − I}`, `R from t 1` impõe exatamente I de `from` para `to`), porque o editor ainda não desenha
fontes `G` comportamentais; a instância aparece como um bloco.

| Modelo | Portas | Comportamento | Parâmetros (padrão) |
|---|---|---|---|
| `EEVL_OPAMP` | inp inn vcc vee out | um polo: corrente gm·vd (gm = 2π·GBW·1 nF) em 1 nF ∥ Aol/gm; corrente limitada a SR·1 nF (taxa de subida SR); saída presa entre os trilhos ± Vsat (condutância de 1 S além deles, sem wind-up); Rout em série; a corrente de saída sai de vcc ou de vee (divisão suave, derivável para a análise AC) | Aol 1e5, GBW 1 MHz, SR 1 V/µs, Vsat 10 mV (mín. 1 mV), Rout 1 Ω, Vos 0 |
| `EEVL_LDO` | in out gnd | elemento série: out = min(Vout, in − Vdo), nunca abaixo de gnd; corrente de entrada = corrente de saída | Vout 3,3 V, Vdo 0,3 V |
| `EEVL_LDO_ADJ` | in out adj gnd | amplificador de erro (Aol, GBW) mantém adj em Vref; saída limitada a in − Vdo | Vref 1,22 V, Vdo 0,3 V, Aol 1e4, GBW 100 kHz |
Não modelados: limites térmicos e, nos LDOs, a corrente de terra. Os controladores de conversores chaveados não estão
aqui: o importador os leva ao bloco genérico (seção seguinte).

`IC_PARTS` dá os parâmetros de datasheet (valores típicos, com a referência em `ref`) de LT1001 (`EEVL_OPAMP`: AVOL 800 V/mV,
GBW 0,8 MHz, SR 0,25 V/µs, excursão ±14 V em ±15 V), LT1763 (`EEVL_LDO_ADJ`: ADJ 1,220 V, queda 0,35 V a 500 mA),
LT8610 (controlador buck: FB 0,970 V, síncrono, limite da chave superior 4,8 A) e LT8312 (controlador PFC boost com os
pinos de CI e compensação externa: FB 1,25 V, amplificador de erro 170 µmho e 180 V/V, VREF 2 V, INTVCC 10 V, EN/UVLO
1,25 V, limite de SENSE 102 mV, VIN_SENSE 360 µA em VMAX, grampo de VIN 42 V). `mapIcPins(modelo, nomesDosPinos)` liga
pinos a portas por aliases (`mapControllerPins(portas, nomesDosPinos)`, o mesmo para as portas do controlador); `icModelFor(parte, nomesDosPinos)` devolve a entrada da tabela ou, para um símbolo com
exatamente os cinco pinos de amp-op, `EEVL_OPAMP` com os padrões.

Testes: `tests/generic-ic-models.test.mjs` (ganho fechado com Aol finito, grampo nos trilhos, taxa de subida de 1 V/µs
medida com erro < 1 %, polo de malha fechada em GBW/100, corrente de saída vinda do trilho, regulação e queda dos LDOs,
corrente de entrada = de saída; controlador buck com compensação interna e externa: regulação, balanço de potência
< 0,1 % e degrau de carga de 1 A amortecido) e os
casos LT8610, LT1001 e LT8312 de `tests/ltspice-asc.test.mjs` (com `.asy` escritos para o teste: nomes de pinos do
datasheet, posições inventadas). O caso LT8312 é um PFC boost de 80 W montado no próprio teste (ponte, 450 µH, 10 µF,
2 kΩ, divisor 3 MΩ/9,53 kΩ, VIN de 20 V) e confere saída média a 1 % de 394,7 V, fator de potência > 0,99 e
entrada > saída > 97 % da entrada e corrente média em L1 = média de |I(V1)| a 5 % em 120 ms. Não houve comparação com
os modelos da ADI nem com o LTspice.

### Controlador de conversor de potência: `power-controller-model.js`

`assets/js/circuits/power-controller-model.js` gera o `.subckt` do controlador genérico de conversor de potência, médio
no ciclo de chaveamento, escrito pelo EEVL a partir do controle por corrente média (não derivado de modelos de
fabricantes). Um único gerador serve o bloco do editor (`editor/domains/analog-power-controller.js`, tipo
`power_controller`) e o importador `.asc`. Exporta `POWER_CONTROLLER_KINDS` (`buck`, `boost`, `pfc_boost`, `flyback`, `pfc_flyback`),
`POWER_STAGE_PORTS`, `POWER_AUX_PORTS`, `POWER_CONTROLLER_DEFAULTS`, `POWER_CONTROLLER_PARAMS`,
`powerControllerPorts({kind, comp, aux})`, `powerControllerSubcktLines(nome, config, valores)` e
`powerControllerSubcktName(config, valores)` (`EEVL_PWRCTRL_<TIPO>_<8 hex do FNV-1a das linhas>`; os números ficam nas
linhas, então o texto diz sozinho o que simula).

| Tipo | Portas | Comportamento |
|---|---|---|
| `buck` | vin sw fb gnd | buck síncrono em modo corrente, condução contínua: SW fornece Gcs·(v(comp) − Voff), limitado a ±Ilim, preso entre gnd e vin (razão cíclica 0…1); a entrada consome a mesma potência (d = v(sw)/v(vin)) |
| `boost` | in sw out fb gnd | boost em modo corrente, condução contínua: o indutor vai de IN a SW; SW é uma fonte E em v(out)·(1 − d) em série com 0,1 Ω (que mede a corrente i do indutor), com d escolhido para que i siga o comando Gcs·(v(comp) − Voff) (0…Ilim) com constante de tempo L/50 Ω; OUT recebe i·(1 − d) + 0,1·i²/v(out), e as chaves não têm perdas |
| `pfc_boost` | lin sw out fb vsense gnd | PFC boost em condução crítica: corrente média = Ipk/2, Ipk = Vcs/Rs, Vcs = mín(Vlim, Kmul·u·Ivs/Ivmax), u = (v(comp) − Vc0)/Vcspan limitado a 0…1, Ivs a corrente em VSENSE (1 kΩ até 0 V; um resistor da linha retificada dá corrente em fase com a tensão); mesma célula de chaveamento do boost, com LIN no lugar de IN; COMP limitado a 0…Vcmax |
| `flyback` | in sw out ret aux fb gnd | flyback isolado em modo corrente: a indutância de magnetização (primário) vai de IN a SW e conduz i, que segue Gcs·(v(comp) − Voff) (0…Ilim); SW = vr·(1 − d) com vr = v(in) + Nps·(v(out, ret) + Vfo), a tensão do dreno com a chave aberta; a entrada só fornece i enquanto a chave conduz (i·(1 − d) volta a IN) e Nps·i·(1 − d) chega a OUT, saindo de RET; AUX = Naux·(v(out, ret) + Vfo) por 1 Ω, o patamar do enrolamento auxiliar para a regulação pelo primário. Vfo entra suavemente nas primeiras centenas de mV de saída |
| `pfc_flyback` | lin sw out ret aux fb vsense gnd | flyback PFC em condução crítica: corrente média de magnetização = Ipk/2 com o multiplicador do `pfc_boost`; mesma célula do `flyback`, com LIN |

Depois das portas do estágio vem `comp` quando a compensação é externa (senão Rc + Cc internos) e, com `aux = ic`, os
pinos `en ovp vref vcc vreg gate cs zcd`: habilitação suave por EN > Ven, parada por FB > OVP, VREF = Vrefo por 10 Ω,
VREG = mín(Vvreg, VCC − 0,3 V), grampo de VCC em Vshunt, GATE em nível baixo por 10 Ω, CS e ZCD só com 1 MΩ. Amplificador
de erro: gm·(Vref − v(fb)) com Rea. Cantos de mín/máx suavizados (√) para o Newton. Padrões: Vref 1,25 V, gm 100 µS, Rea
10 MΩ, Rc 50 kΩ, Cc 1 nF, Gcs 4 A/V, Voff 0,7 V, Ilim 3 A, Rs 50 mΩ, Vlim 102 mV, Ivmax 360 µA, Kmul 0,3 V, Vc0 0,5 V,
Vcspan 2 V, Vcmax 3 V, Ven 1,25 V, Vrefo 2 V, Vvreg 10 V, Vshunt 42 V, Nps 4, Naux 1, Vfo 0,5 V.

Não modelados: frequência e ondulação de chaveamento, condução descontínua, compensação de rampa e instabilidade
subarmônica, partida suave, histerese de habilitação, correntes quiescente e de acionamento, limites térmicos. O ganho
finito gm·Rea deixa um erro de regulação de ~0,1 %. Os nós internos (`<X>_eevl_*`) ficam ocultos nas listas de resultados
(`internal-nodes.js`).

Testes: `tests/power-controller-block.test.mjs` (portas por tipo, pinos do símbolo na grade de 10 px, verificação dos
parâmetros; netlist e ida e volta texto ↔ diagrama nas três configurações; buck 12 V → 3,3 V com balanço de potência
< 1 %; boost 12 V → 24 V com I(L) = Pout/12 V a 1 %; PFC boost em 120 Vef/600 Hz: fator de potência > 0,99, saída a 1 %
de 394,7 V, rendimento > 97 % com a ponte de diodos; flyback 48 V → 23,5 V regulado pelo AUX, d/(1 − d) =
Nps·(Vout + Vfo)/Vin a 0,5 %, entrada = d·I(L), balanço de potência a 0,2 % com a perda Io·Vfo; flyback PFC: saída a 1 %
do alvo do divisor do AUX, fator de potência > 0,95) e o caso LT3798 de `tests/ltspice-asc.test.mjs` (flyback PFC
montado no próprio teste, com K de três enrolamentos, enrolamento auxiliar para FB e polarização e quatro zeners em série).

### Figuras das análises: `analysis-figures.js` e `experiments/circuit-editor/simulation.js`

- `acBodeSpec(ac, {signals, label, labels})` e `tranWaveformSpec(tran, {…})` são puros e devolvem `{spec, shown, hidden}`, onde `spec` tem o formato de `figureSpec()` do runtime do EEVL Scripts (eixos com `cell`, `xscale`, `traces` de `kind:'line'`): Bode = dois eixos (módulo em dB e fase desenrolada em graus, frequência logarítmica); transiente = tensões de nó no tempo. Sem sinais explícitos entram no máximo `MAX_DEFAULT_SIGNALS` (8) nós, sem o terra e sem os nós internos da realização `LAPLACE` (`internal-nodes.js`); `hidden` conta os omitidos visíveis. Um nó interno pedido em `signals` é desenhado.
- `assets/js/circuits/internal-nodes.js` (puro): `LAPLACE_INTERNAL_NODE` (`/^__eevl_lap_.+_(?:x\d+|y)(?:_\d+)?$/i`), `SUBCKT_INTERNAL_NODE` (`/^x[a-z0-9_.$:-]*?_eevl_[a-z0-9_]+$/i`: nós internos dos subcircuitos gerados pelos blocos Latch/Flip-flop depois do achatamento, `<X>_eevl_*`), `isInternalNode(nó)` (qualquer dos dois padrões) e `visibleNodes(nós)`. Filtro só de apresentação, usado pela tabela do ponto de operação do editor (`experiments/circuit-editor/app.js`) e pela seleção padrão das figuras; `runCircuitAnalysis`, a API, a netlist, `.meas` e `.step` mantêm todos os nós (o `data-result` do ponto de operação também). Teste: `tests/internal-nodes.test.mjs`. Séries acima de `FIGURE_LIMITS.maxTracePoints` são reduzidas com o `decimate` do runtime.
- Nada de desenho é duplicado: a página experimental carrega sob demanda `createFigureView`/`loadPlotly` do EEVL Scripts (`experiments/scripts/figure-view.js`, `figures.js`), com Plotly local sob a mesma CSP, grade e PNG; os testes passam a mesma `spec` por `buildPlot` e pelo renderizador SVG sem navegador (`renderHeadlessFigure`).
- A janela do EEVL Spice usa `mountSimulationTypes` (`assets/js/ui/simulation-types.js`) para quatro botões compartilhados de análise. `parseSettings(kind, form)` valida sufixos SPICE e os campos válidos são gravados em `doc.state.meta.analysis` por `stack.applyState`; o Worker executa as análises a partir da barra. Os formulários conservam os campos ao alternar tipos.

## Análise nodal DC: simulators/electrical-circuits/nodal-analysis/model.js

Exporta LIMITS, PRESETS, defaults, `validateCircuit(circuit)`,
`solveLinearSystem(matrix,rhs)`, `solveNodalCircuit(input=defaults)` e
`symbolicTerms(circuit)`. Matrizes: arrays de linhas; rhs: vetor. `solveLinearSystem`
adapta rhs para a forma de coluna de `msolve` em `assets/js/core/matrix.js`, com
`{absTol: LIMITS.singularPivotTol, relTol: 0}`. `SINGULAR_MATRIX` é convertido no
erro público `SINGULAR_SYSTEM` com a mensagem de circuito. Outros erros do núcleo
são propagados, incluindo validações de forma e valores finitos.
As estampas V/I são compartilhadas com `assets/js/circuits/dc-sources.js`;
solver, equações e contrato público do aplicativo permanecem os anteriores.

Circuito: `{nodeCount, components}`; componente `{id,type,from,to,value}`, tipos R/I/V,
nó 0 de referência; demais nós numerados conforme nodeCount. Valores em SI. Resultado:
nodeVoltages (inclui referência 0), vCurrents, branches, totalDissipated/totalSupplied,
powerBalanceError, kclResiduals/maxKclResidual e matrix (A,b,solution, G/B/i/e).
symbolicTerms retorna termos de estampa de elementos, não expressões simbólicas arbitrárias.
LIMITS impõe 2…5 nós não referência, até 24 componentes e demais bounds do fonte.

## Núcleo SEP fasorial (experimental)

`assets/js/power-systems/per-unit.js`: `threePhaseBase`, `impedanceBaseFactor`, `voltageBases`.
`assets/js/power-systems/dc-bases.js` (HVDC, fatia 1 do plano 12.1; experimental): `dcBases({V, P, terminals, scope})` e `symmetricBipoleBases({Vpole, Ptotal})`. Funções puras em SI, sem fator trifásico: `Ib = P/V`, `Zb = V²/P` para o mesmo par de terminais e a mesma convenção de potência (total ou por polo). Bipolo ±320 kV e 1 GW: 640 kV e 1 GW entre polos, ou 320 kV e 500 MW por polo, dão `Ib` = 1,5625 kA nos dois casos, mas `Zb` = 409,6 Ω e 204,8 Ω; a pu só vale com a convenção declarada. L e C ficam em SI.
`assets/js/power-systems/three-phase-flow.js`: `solveThreePhaseFlow(network, options)`, fluxo de potência ABC/012 desequilibrado com cargas ZIP por fase em Y e Δ. Contrato em [SEP-THREE-PHASE-FLOW.md](SEP-THREE-PHASE-FLOW.md).
`assets/js/power-systems/phasor-network.js`: `branchAdmittance`, `buildYbus`, `solvePhasorNetwork`.
Rede linear de sequência positiva RMS em pu, com fontes de tensão fixa, injeções de corrente e ramos π com tap complexo.
Contratos, convenções e testes em [SEP-PHASOR.md](SEP-PHASOR.md). O núcleo linear não resolve fluxo PQ/PV; o módulo `assets/js/power-systems/load-flow.js` oferece `solveLoadFlow(network, options)` (Newton-Raphson e Gauss-Seidel, PQ/PV/slack, ZIP, limites Q). Contrato em [SEP-LOAD-FLOW.md](SEP-LOAD-FLOW.md). `assets/js/power-systems/rms-simulation.js` oferece `simulateRms(network, options)` para máquina síncrona clássica e eventos em sequência positiva; [SEP-RMS.md](SEP-RMS.md). `assets/js/power-systems/three-phase.js` fornece `transformPhasor`, `transformPhaseMatrix`, `threePhasePower`, `faultShunt`, `threePhaseBranchStamp` e `solveThreePhaseNetwork` (rede linear ABC/012 acoplada); [SEP-THREE-PHASE.md](SEP-THREE-PHASE.md). O adaptador puro `assets/js/fastsim/sep-region.js` oferece `compileSepRegion` e `runSepRegion` (zonas de tensão, SI/pu, despacho por modo); [SEP-REGION-ADAPTER.md](SEP-REGION-ADAPTER.md). O núcleo puro da região gráfica (`assets/js/editor/regions.js`) está em [SEP-REGION-CANVAS.md](SEP-REGION-CANVAS.md). Ainda sem integração gráfica, EVLM ou co-simulação EMT.

## Análise fasorial: simulators/electrical-circuits/nodal-analysis-ac/model.js

Exporta LIMITS, TYPES, PRESETS, defaults, `validateCircuit(circuit)`, `omegaOf(frequency)`,
`admittance(component,omega)`, `sourcePhasor(component)`, `solveComplexSystem(matrix,rhs)`,
`solvePhasorCircuit(input=defaults)`, `symbolicTerms(circuit)` e `evaluateTerm(term,omega)`.

Complexos são `{re,im}`. `cx` exporta make(re=0,im=0), add/sub/mul/div(a,b), conj(a),
scale(a,k), abs(a), fromPolar(magnitude,degrees). `polar(z)` retorna `{mag,phase}`,
fase em graus (zero para fasor exatamente zero). Helpers de baixo nível não validam
todas as operações isoladas; por exemplo divisão por zero requer tratamento do chamador.

Circuito acrescenta `frequency` em Hz; tipos R/L/C/I/V. Valores R em Ω, L em mH,
C em µF, fontes em A/V e fase em graus. Fasores são valores de **pico**, não RMS;
uma única frequência e regime permanente senoidal. Resultado: nodeVoltages/vCurrents
complexos, branches com voltageDrop/current/power, activePowerLoads, reactiveInductors,
reactiveCapacitors, suppliedPower, resíduos KCL/potência e matrix A/b/solution.
Não é integração transitória nem solução não linear.

```js
import {defaults, solvePhasorCircuit} from './simulators/electrical-circuits/nodal-analysis-ac/model.js';
const result = solvePhasorCircuit(structuredClone(defaults));
console.log(result.frequency, result.nodeVoltages, result.maxKclResidual);
```

Helpers KaTeX em nodal-analysis-ac/latex.js (latexComplex, idLatex, phasorLatex,
sumLatex, unknownsLatex, symbolicSystemLatex, numericSystemLatex, kclRowsLatex)
formatam dados do solver; não calculam nem validam o circuito.

## Editor visual genérico: assets/js/editor/ (experimental)

> **Estado em 10/12/2026:** infraestrutura experimental com consumidor na página `experiments/circuit-editor/` (fora do catálogo). O modelo de documento, a pilha de comandos, os pacotes analógico e FastSim, a vista SVG, a sincronização com netlist e o solver para o subconjunto implementado estão descritos abaixo. Continua experimental; não oferece compatibilidade SPICE integral. Arquitetura e lacunas: [VISUAL-EDITOR.md](VISUAL-EDITOR.md).

`document.js`
- `createRegistry(packages?)` → `{register(pkg), getType(nome), hasType, getPackage(id), hasPackage, packageIds, typeNames}`. `validateDomainPackage(pkg)` e `validateTypeDescriptor(tipo, dominio, d)` validam o contrato. Pacote: `{id, types:{tipo:{prefix, label?, interface?, ports:[{id, kind:'electrical'|'signal-in'|'signal-out', domain, side?, offset?{x,y}, label?}], params?:{nome:{type:'number'|'integer'|'string'|'boolean'|'enum', unit?, default, min?, max?, options?}}}}, connectionRules?(a,b)→{ok,reason?}, serialize?, parse?}`. Nomes de tipo são únicos no registry. `interface:true` permite o tipo em documento de outro domínio.
- `createDocument({domain?, registry, meta?})` → `{state (congelado), replaceState, getComponent(id), ports(id) (com posição absoluta), nets(), netOf(comp, porta), checkConnection(a, b), toJSON()}`. `fromJSON(texto|objeto, registry)` valida tudo e lança `EditorError`.
- Estado: `{version:2, domain, components:[{id,type,domainId,position,rotation,mirror,params}], junctions:[{id,position}], wires:[{id,from,to,vertices}], counters, meta}`. Posições inteiras (grade); rotação 0/90/180/270 horária (y para baixo); espelho em x aplicado antes da rotação. Portas são derivadas do descritor. Endpoints: `{componentId,portId}`, `{junctionId}` ou `{point:{x,y}}` (extremidade livre); `vertices` é o traçado intermediário e é **autoritativo**: polilinha ortogonal `[from, ...vertices, to]` escolhida pelo usuário (nunca recalculada globalmente). `validateState` recusa fios não ortogonais (`wire-not-orthogonal`). Versão do formato 2; `fromJSON` migra arquivos v1 (fios diagonais ganham um cotovelo por salto, horizontal primeiro; pontos colineares/repetidos são removidos).
- Ids determinísticos: prefixo do tipo + contador monotônico (`R1`, `R2`; ids removidos não são reutilizados); fios `W`, junções `J`. Ids de usuário: `[A-Za-z][A-Za-z0-9_]*`, sem `__` (reservado).
- Redes: `computeNets(state, registry)` (união-busca; agrupa portas com `indexNets` de `schematic/connectivity.js`). Portas sem fio não geram rede.
- Regras: `checkPortCompatibility(a, b)` → `{ok}` ou `{ok:false, code, reason}`. Elétrica↔elétrica só no mesmo domínio; `signal-out`↔`signal-in` (domínios de sinal podem diferir); demais recusadas (`domain-mismatch`, `kind-mismatch`, `signal-direction`). Regra de rede: sem mistura elétrica/sinal, um único driver por rede de sinal (`multiple-drivers`), fan-out permitido. Códigos adicionais: `duplicate-wire`, `same-endpoint`, `domain-rule`.
- API de fios/portas no documento: `doc.wirePoints(id)` (polilinha completa), `doc.isPortConnected(comp, porta)`, `doc.connectedPorts()` (conjunto `"comp.porta"`; a vista oculta o pino de portas ligadas), `doc.junctionDegree(id)`, `doc.connectionDots()` → `[{kind:'junction'|'port', id, x, y, degree}]` (pontos visíveis: junções com 3+ extremidades de fio e portas com 2+ fios). Exportados: `endpointPosition`, `wirePoints`, `migrateToCurrent`, `MIGRATABLE_VERSIONS`.
- Regra de conexão de fios: **só se conectam** fios cujas extremidades compartilham porta ou junção. Cruzamento ou sobreposição geométrica sem junção **não** conecta (redes separadas). Ligar a um ponto qualquer de um fio exige dividi-lo e criar uma junção naquele ponto (T), o que une as redes; `buildNetlist` não muda (redes continuam derivadas por `computeNets`).
- `EditorError` (`code`, `message`, `details?`): todo erro é explícito. Comandos **lançam**; `checkConnection` é a pré-verificação sem exceção.

- Esquema de parâmetros (acréscimos do voltímetro compartilhado): `when: {param: [valores]}` (parâmetro ativo só nesses valores; `paramActiveByWhen(descritor, params, nome)`, usado pelo Inspetor quando o aplicativo não dá `paramActive`), `unique: true` (o Inspetor recusa o mesmo texto, sem distinguir maiúsculas, em outro componente do tipo que o usa), `step` (> 0).
- Módulos puros compartilhados: `meter-symbols.js` (geometria dos medidores: `voltmeterSymbol(params)` → `{pins, strokes, texts, bbox, body}`, `ammeterSymbol(params)` → `{pins, strokes, texts, bbox, body}` (`circle`, `arrow`, `hall`), `ammeterTraits`, `validateAmmeterParams`, `AMMETER_STYLES`, `AMMETER_PARAM_STYLES`, `voltmeterTraits`, `validateVoltmeterParams`, `isSignalName`, `signsPinOffset`, constantes `VOLTMETER_STYLES`, `SIGN_HEIGHT`, `SIGN_GAP`, `ORIENTATIONS`) e `upright-text.js` (`uprightMatrix`, `uprightTransform`, `labelAnchor`); nós SVG em `view/meter-render.js::appendMeterDrawing(g, component, geo, doc)`. Contrato em [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#voltímetro-compartilhado-implementado) e [amperímetro](SHARED-COMPONENTS.md#amperímetro-compartilhado-implementado); testes em `tests/meter-symbols.test.mjs`, `tests/ammeter.test.mjs` e `tests/meter-labels.test.mjs` (no Spice, `buildDocumentNetlist` trata os medidores com nome como rótulos de rede automáticos, sem distinguir maiúsculas, e `parseNetlistText` recria os rótulos nos consumidores; colisões lançam `NetlistError` `duplicate-signal`). Nós sem caminho DC até o terra: `assets/js/circuits/dc-path.js::nodesWithoutDcPath(netlistText, {ignore})` → nós (grafia do netlist) que nenhuma cadeia de elementos que conduzem em DC (R, L, V, E/H, B com `V=`, chaves, diodos, transistores, pinos de instâncias `X`) liga ao nó 0; C, I, G, F, B com `I=` e as entradas de controle não conduzem; `ignore` lista cartões a desconsiderar. `buildDocumentNetlist` desconsidera o resistor de 1 TΩ dos voltímetros e emite o diagnóstico `{code:'no-dc-path', nodes, nets, wires}` (exceto nós `nc_*`); o editor mostra o aviso na lista do netlist (clicar seleciona os fios desses nós) e não simula enquanto ele existir, como o ngspice (a tensão do nó só seria fixada pelo GMIN: 1 mA ali lê ~1e9 V). Testes em `tests/editor-loose-connections.test.mjs`. Saída do amperímetro no netlist (`H<id>_o <nó> 0 VAM<id> 1`, 1 V por A): `assets/js/circuits/meter-signals.js::currentMeterOutputs(netlistText)` → `Map(nó em minúsculas → id do VAM)` e `currentMeterOf(nó, netlistText)` → id ou `null`.
- `auto-layout.js::autoLayout({registry, netlist, previous, positions, options})`: opção `namedNets` (conjunto de nomes de rede desenhadas só com rótulos de exatamente esse nome, mesmo com um único pino; os nomes ficam reservados para as demais redes). Usada pelo FastSim (`buildDiagram`) para as redes publicadas por voltímetros com nome. No FastSim, `fastsim/model.js` exporta `meterSignalName(c)` (nome do sinal de um voltímetro `name`/`signs`, ou `null`) e `attachNamedMeters(comps)` (liga `v` do medidor à rede com o seu nome e lança erro em colisões; ver [FAST-SIM.md](FAST-SIM.md)).

`commands.js`: `createCommandStack(doc, {limit=500, onListenerError})`.
- Comandos: `addComponent({type, position, rotation?, mirror?, params?, id?})→id`, `removeComponent(id|ids)`, `moveComponents(ids, dx, dy)`, `rotate(ids, graus=90)` (pelo pivô), `mirror(ids)`, `flipVertical(ids)`, `setDisplay(ids, {name?,value?})`, `setParam(id, nome, valor)` (valida tipo, min/max, enum), `renameComponent(id, novoId)`, `addWire({from,to,vertices?,id?})→id` (extremidade também `{wireId, point}`: divide o fio nesse ponto, cria/reutiliza junção e liga; vértices diagonais ganham cotovelos ortogonais), `removeWire(id)`, `splitWire(wireId, ponto)→junctionId`, `connectWireEnd(wireId, 'from'|'to', alvo)`, `moveWireSegment(wireId, seg, delta)→novoÍndice`, `moveWireVertex(wireId, i, dx, dy)→novoÍndice`, `deleteWireSegment(wireId, seg)→ids`, `moveJunction(id, dx, dy)`, `addJunction({position,id?})→id`, `removeJunction(id)`. Comando inválido lança e não altera estado nem histórico; comando sem efeito não gera entrada.
- Fios "elásticos ortogonais": `moveComponents`/`rotate`/`mirror`/`moveJunction` mantêm o traçado do usuário e só ajustam o(s) último(s) segmento(s) junto à extremidade movida (no máximo um cotovelo por extremidade; se as duas extremidades se deslocam igualmente o fio inteiro translada). Após toda edição removem-se segmentos de comprimento zero e fundem-se segmentos colineares. `moveWireSegment` move o segmento perpendicularmente: vizinhos perpendiculares esticam; nas extremidades ligadas (porta/junção/ponto) insere-se um vértice para a ligação ficar fixa; arrastos consecutivos fundem-se por (fio, índice resultante), `breakCoalescing()` ao soltar. `moveWireVertex` move dois segmentos adjacentes (só vértices internos). `deleteWireSegment` remove o segmento e deixa as partes restantes como fios com extremidade livre.
- Política de remoção: `removeComponent` remove também todos os fios ligados (não os corta em extremidades livres); junções tocadas pela remoção são arrumadas (grau 0: removida; grau 1: a extremidade vira ponto livre; grau 2: os dois fios se fundem em um); outras junções permanecem; `removeJunction` remove seus fios. Tudo em uma entrada de histórico.
- Pontas soltas: `joinFreeEnds(wireIds?)→número` liga cada extremidade livre (`{point}`) de `wireIds` (padrão: todos os fios) que cai sobre OUTRO fio (interior, dobra ou ponta livre) ou sobre uma junção: o outro fio é dividido numa junção (`splitWire`), então a ligação passa a existir e mostra a bolinha. Pontas sobre um pino ficam como estão (a regra de coincidência já as liga); uma ligação recusada pelo domínio é ignorada. O editor chama depois de `addWire` (mesma transação, uma entrada de histórico) e ao soltar a edição de um fio. Sem isso, uma ponta livre só tocando um fio ficava só no próprio fio (`computeNets`) e o desenho parecia ligado sem estar.
- Histórico: `undo()`, `redo()`, `canUndo/canRedo`, `undoLabel/redoLabel`, `clearHistory()`, `limit`. O histórico guarda estados imutáveis antes/depois, então desfazer restaura o estado idêntico. Movimentos consecutivos do mesmo conjunto se fundem em uma entrada (`breakCoalescing()` encerra a sequência; outro comando, undo ou transação também).
- Transações: `begin(rótulo)`/`commit()`/`rollback()` (aninháveis) e `transaction(rótulo, fn)`; uma única entrada de histórico; undo/redo indisponíveis dentro dela.
- Eventos: `subscribe(fn)` retorna cancelamento (`unsubscribe(fn)` também); evento `{type:'do'|'undo'|'redo'|'rollback'|'clear', label, state, previous, inTransaction}`. Exceções de listeners são isoladas e entregues a `onListenerError`.
- Testes: `tests/editor-document.test.mjs`, `tests/editor-commands.test.mjs`, `tests/editor-wires.test.mjs` (junções em segmentos, fios elásticos, trace, roteamento, migração) (domínios fictícios em `tests/editor-fixture.mjs`; teste de propriedade com `mulberry32` de `core/random.js`).

### Editor: giro/espelho pelo centro, rótulos de rede, exibição, nomes (modelo)

- **Formato v4** (`FORMAT_VERSION = 4`; v1, v2 e v3 migram em `fromJSON`; v3→v4 dá ao rótulo de rede um terminal de uma grade entre o pino e a bandeira, `legacy[3].netlabel`, mesmo mecanismo abaixo, ligações e netlist idênticas). **Coincidência** (regra do núcleo, `computeNets`/`isPortConnected`/`connectedPorts`/`connectionDots`): portas elétricas do mesmo domínio e aceitas pelas `connectionRules`, de componentes diferentes, no mesmo ponto formam uma rede sem fio (a rede nunca mistura elétrico e sinal); a ponta de fio (`{point}` ou junção) que cai exatamente sobre um pino liga-se a ele; pinos conectados deixam de ser desenhados e o ponto de conexão só aparece com ≥3 ligações (portas + pontas de fio). O que segue descreve o formato v3. v3 muda a geometria dos terminais analógicos (R, V, I e terra com terminais mais longos) e admite `display` opcional por componente. Migração v2→v3: o pacote declara `legacy[2][tipo] = {shift, ports}`; o corpo fica onde estava (`position -= transform(shift)`), só os pinos se afastam, e os fios ligados seguem em borracha (`followEnds`). Ligações (ids) e netlist não mudam.
- **Pivô**: o descritor tem `pivot` (ponto local, padrão `{0,0}`); no analógico é o centro do símbolo arredondado para a grade de 10. `rotate`, `mirror` e `flipVertical` mantêm a posição mundial do pivô fixa (ajustam `position`), então pinos e posição continuam na grade. Helpers exportados de `document.js`: `pivotOf(d)`, `centerOfPorts(ports, grade)`, `positionForPivot(d, centroMundo, rot, mirror)` (colocação: a vista põe o centro no cursor), `placementAfter(d, {position,rotation,mirror}, {rotate:90}|'mirror'|'flipV')`, `transformVector`.
- **Espelhos na tela**: `mirror(ids)` espelha esquerda-direita e `flipVertical(ids)` cima-baixo, ambos no quadro da TELA (em 90/270 graus `mirror` agora também é o espelho horizontal visível). Sem campo novo: `mirror` = alternar `mirror` e `rotation → -rotation`; `flipVertical` = alternar `mirror` e `rotation → 180 - rotation` (exato: R180 após a reflexão em x). Uma entrada de histórico cada; fios seguem.
- `doc.ports(id)` e `portsOf` devolvem também `dir:{x,y}`: vetor unitário que sai do pino (de `side`, ou do pivô ao pino), já girado/espelhado.
- **Rótulos de rede**: flag de descritor `netLabel: {param, caseSensitive?=true, pattern?}` (tipo com exatamente 1 porta e `param` de texto). `computeNets` une todas as portas de rótulos de mesmo nome e domínio, mesmo sem fio entre elas; cada rede ganha `labels:[{componentId,name}]`. Nome inválido (vazio, com espaço, fora do `pattern`) → `invalid-label-name` (em `addComponent`, `setParam`, `fromJSON`). Analógico: tipo `netlabel` (prefixo `LBL`, parâmetro `name`, padrão `NET`, sem distinção de maiúsculas, como os nós do solver). `buildNetlist`: a rede leva o nome do primeiro rótulo (ordem dos componentes, grafia original); `0` = terra; nomes diferentes na mesma rede → diagnóstico `label-conflict {labels, used}`; `gnd` não é terra (diagnóstico `label-looks-like-ground`); rótulo sem fio → `floating-label`; nomes automáticos `Nnnn` pulam nomes de rótulos.
- **Nomes**: `renameComponent(id, novo)` lança `unknown-component`, `invalid-id` (sintaxe), `duplicate-id` (sem distinguir maiúsculas, como o SPICE) ou `invalid-designator` (regra do pacote `validateComponentName(tipo, nome)`; analógico: cartões começam pela letra SPICE do tipo). Desfazível.
- **Exibição**: `setDisplay(id|ids, {name?, value?})` (booleanos; `invalid-display`). O campo `display` só é gravado quando algo está oculto; ausente = tudo visível. Helper `displayOf(componente)`.

## Pacote de domínio analógico (experimental): assets/js/editor/domains/analog.js

Experimental; consumido pela página `experiments/circuit-editor/`, ainda não integrado a um aplicativo do catálogo. O pacote analógico segue o contrato `DomainPackage` de
[VISUAL-EDITOR.md](VISUAL-EDITOR.md) (seção 3). Sem DOM, sem `eval`.

- `ANALOG_DESCRIPTORS` (congelado), `getDescriptor(id)`, `simulatableTypes()`, `visualOnlyTypes()`. Cada tipo:
  `{id,domain,status:'simulatable'|'visual-only',simulatable,ports[{id,kind,domain,side,offset}],pivot,symbol,parameterSchema,netlist:{prefix,letter},solver:{analyses}}`.
  Simuláveis: `ground` (nó 0), `resistor`, `capacitor`, `inductor`, `vsource`, `isource` (modos
  `dc|ac|pulse|sin|pwl`) e `diode` (`is`, `n`). Portas na ordem SPICE (`a,b`; `plus,minus`; `anode,cathode`).
  Os 18 símbolos tscircuit restantes (BJT, MOSFET, JFET, amp. op., LED, Zener, ...) são
  `status:'visual-only'`, `unsupportedReason:'no-solver-model'`, `hiddenByDefault:true`, `netlist:null`.
- Geometria: pinos em múltiplos de `SNAP_GRID` (10) nas 4 rotações e no espelho; o pivô é a
  primeira porta. `placePoint`, `placedPorts(descriptor,{pos,rot,mirror})`, `placementMatrix`;
  `rot` horário na tela (y para baixo), espelho em x antes de girar. `fromTscircuitPin([x,y])`
  converte pinos do JSON tscircuit (y **para cima**, verificado em [SCHEMATIC.md](SCHEMATIC.md)).
  `symbolImagePath(d)` aponta o SVG tscircuit como recurso de imagem (nunca markup inline).
- Parâmetros: `defaultParams`, `validateParams(tipo,params)` → `{ok,errors,values}` (aceita números ou
  texto SPICE), com unidade SI, mínimo, máximo e padrão em `parameterSchema`.
- Números: `parseSpiceNumber` reutiliza o `parseNumber` do solver vendorizado; `formatSpiceNumber`
  (novo, sufixos `f p n u m k meg g t`) devolve o menor texto cujo valor reanalisado difere em
  menos de `SPICE_FORMAT_RELTOL` (1e-14), pois o analisador do solver não é exato em todos os casos.
- Netlist: `designator`, `validDesignator` (prefixo R/C/L/V/I/D; `R__` reservado),
  `netlistLines(tipo,nome,nós,params)` (diodo inclui `.model <nome>_m D(IS= N=)`),
  `buildNetlist(doc,{title?,analysis?,layout?})` → `{text,diagnostics}`, `analogDomain.serialize`, `analogDomain.parse` (ver abaixo).
  A seta da fonte de corrente do spice-ts aponta ao pino 0; por isso `n+` fica no pino inferior.

### Amp-op ideal e MOSFET no domínio analógico

Tipos simuláveis (mesmos ids e portas dos antes só visuais): `opamp_no_power` (portas `right1`=saída, `left1`=+, `left2`=−;
cartão `E<nome> out 0 inp inn <ganho>`, parâmetro `gain`, padrão 1e6), `n_channel_e_mosfet_transistor` e
`p_channel_e_mosfet_transistor` (portas `top1`=dreno, `left1`=porta, `bottom1`=fonte; cartão
`M<nome> d g s s <nome>_m W= L=` mais `.model <nome>_m NMOS|PMOS(VTO= KP= LAMBDA=)`; parâmetros `w`, `l`, `vto`, `kp`,
`lambda`; terminal de corpo ligado à fonte). Só ponto de operação para o MOSFET (op, ac, tran para o amp-op).
`symbol.renderer: 'vector'`: `analog-vector.js` (`VECTOR_SYMBOLS`, `vectorElements`, `vectorPin`) desenha `<path>`/`<circle>`
numéricos com extensões de terminal até os pinos da grade. `analog-sync.js` aceita `E out 0 inp inn ganho`, `M d g s s modelo
[W= L=]` e `.model NMOS|PMOS`; erros: `unsupported-controlled-source`, `unsupported-mosfet-bulk`, `unsupported-mosfet-param`,
`unknown-model`, `wrong-model-kind`, `unsupported-model-param`.

BJT: `npn_bipolar_transistor` e `pnp_bipolar_transistor` também são simuláveis (portas `top1`=coletor, `left1`=base,
`bottom1`=emissor; cartão `Q<nome> c b e <nome>_m` mais `.model <nome>_m NPN|PNP(IS= BF= BR=)`; parâmetros `is`, `bf`, `br`).
Ebers–Moll oferece ponto de operação, varredura DC, AC e transiente com capacitâncias. O subconjunto
[Gummel–Poon nível 1](GUMMEL-POON.md) cobre ponto de operação, varredura DC e cargas no transiente; AC continua não implementado para GP e retorna `BJT_GP_ANALYSIS_UNSUPPORTED`. A integração usa os campos GP suportados no parser e preserva explicitamente os limites documentados; não declara compatibilidade completa com SPICE. No editor, o seletor do modelo do BJT escolhe Ebers–Moll ou Gummel–Poon. `analog-sync.js`
aceita `Q c b e modelo` (sem substrato nem área) e `.model NPN|PNP`; ausentes IS/BF/BR assumem 1e-16/100/1. Sem `LEVEL`, parâmetros GP ativos
selecionam o subconjunto GP; `LEVEL` só aceita 1. Sem `LEVEL` e sem parâmetros GP ativos, mantém Ebers–Moll.

### Sincronização netlist ↔ grafo (experimental): assets/js/editor/domains/analog-sync.js

Política em [VISUAL-EDITOR.md §4](VISUAL-EDITOR.md#4-sincronização-netlistdiagrama). Sem DOM, sem `eval`; números e tokens vêm do tokenizador do solver (`tokenizeLine`, `parseNumber`) e `.tran` é validado por `validateTran`.

- **Grafo → texto:** `buildNetlist(doc,{layout:true})` acrescenta antes de `.end` (SPICE continua válido; ignorado se `analysis` for dado), em ordem canônica:
  `.op/.ac/.tran` (de `doc.state.meta.analysis = {op?, ac?:{sweep,points,fstart,fstop}, tran?:{tstep,tstop,tstart,tmax,uic,tsave?}}`; o título é `meta.title`),
  `* @pos <id> <x> <y> r<rot> [m]`, `* @label <id> <nome> <x> <y> r<rot> [m]`, `* @ground <id> <x> <y> r<rot> [m]` (um por componente, na ordem do documento),
  `* @display <id> name=0|1 value=0|1` (só componentes com `display`), `* @params <id> k=v ...` (parâmetros **inativos** de fontes diferentes do padrão, p.ex. `dc` de uma PULSE),
  `* @junction <id> <x> <y>` e `* @wire <id> <de> <para> <x1> <y1> ... <xn> <yn>` (`de/para`: `comp.porta`, id de junção ou `-` para ponta livre; os pontos são a polilinha completa).
  Os nomes de nó do texto são derivados (`N001…`, rótulos, `0`); ao analisar, **os nomes de nó definem a conectividade**.
- **Texto → grafo:** `analogDomain.parse(texto,{previousDoc?,registry?})` → `{ok, state?, diagnostics:[{line,column?,severity:'error'|'warning',code,message}], summary?}`.
  `state` aceita `fromJSON({format:FORMAT,...state},registry)`. Com erros `ok=false` e `state` contém só os cartões válidos (não aplicar). Cartões: R C L (`IC=`), V I (`DC`, `AC`, `PULSE/SIN/PWL(...)`, `DC x` antes da forma de onda), D + `.model D(IS= N=)`, `.op .ac .tran .end`; qualquer outro cartão ou diretiva → erro `unsupported-card|unsupported-directive` (os demais componentes são mantidos). Código `duplicate-id` (sem distinguir maiúsculas) é erro. Avisos: `bad-layout`, `orphan-layout`, `stale-wire`, `stale-wire-geometry`, `defaulted-args`, `unused-model`, `moved-overlap`.
  Geometria de `@wire/@junction` é mantida só se concorda com os nós; senão (componente novo, nó renomeado, fio velho) os fios dos portos minoritários de cada rede são descartados e a rede é refeita: portos a até `WIRE_MAX_DISTANCE` (200 px, Manhattan) ligam por `routeOrthogonal` numa árvore geradora mínima; mais longe, rótulos de rede com o nome do nó (um por aglomerado); o nó `0` ganha um símbolo de terra abaixo do pino por aglomerado sem terra. Componentes sem `@pos` (e sem correspondente no documento anterior) são colocados por busca em grade determinística (`PLACE_MARGIN` 20 px, raio `PLACE_RADIUS` 300 px, 4 rotações) minimizando a distância aos portos que compartilham nós; sem âncoras, à direita de tudo.
- **Nomes de nó do usuário (`keepNodeNames:true`, opção de `parse` e de `applyNetlistText`):** nós com nome escolhido (nem `0` nem o padrão automático `N<dígitos>`, sem distinguir maiúsculas) ganham um rótulo de rede com esse nome (grafia do texto), preso a um pino do nó (de preferência um pino de cartão sem fio), colocado pelas regras de recuo dos rótulos (pino do rótulo nunca coincide com outro pino; tenta os quatro sentidos); nó que já tem rótulo não ganha outro; se o texto renomeia um nó, o rótulo ligado à sua rede acompanha. Assim `in`/`out` sobrevivem à regeneração (`buildNetlist` nomeia a rede pelo rótulo). Padrão `false`: nomes viram `N001…` como antes.
- **Diff-apply:** `applyNetlistText(stack,texto)` (domínio-agnóstico; usa `registry.getPackage(doc.domain).parse` com `previousDoc = stack.doc`) → `{ok,changed,diagnostics,summary:{added,removed,changed,renamed,rebuilt}}`, **uma** entrada de histórico via `stack.applyState(estado,rótulo)` (novo comando: valida e substitui o estado; igual ao atual = sem efeito). Com erros nada muda. Correspondência por id (sem distinguir maiúsculas), mantendo posição, rotação, espelho, `display` e fios; renomear no texto é remover+adicionar, exceto mesmo tipo **e** mesmos nós (então renomeia, preservando tudo). Texto sem comentários de layout mantém terras, rótulos e fios do documento anterior; com layout, o texto manda. Valores numéricos que diferem do anterior por menos de `SPICE_FORMAT_RELTOL` mantêm o valor anterior.
- **Ida e volta:** para qualquer documento `D`, `parse(buildNetlist(D,{layout:true}).text).state` reproduz `D` (exceto `counters`, recalculados dos ids, e `meta` além de `title`/`analysis`) e regenera o texto byte a byte, desde que os números sejam pontos fixos de `parse∘format` (o formatador garante só 1e-14 relativo; padrões do esquema são recuperados exatamente) e `ic`/`points` estejam na forma canônica.
- Lacunas: componentes só visuais não têm texto (preservados pelo diff-apply, mas `buildNetlist` falha com eles); nomes de nó escolhidos pelo usuário (`in`, `out`) viram `N001…` na regeneração a menos que existam rótulos (use `keepNodeNames:true`, que o painel da página usa); fios que passam por cima de componentes não são evitados fora dos novos fios; só 4 rotações, sem espelho nas colocações automáticas.

### Blocos Math functions e Logic (experimental): assets/js/editor/domains/analog-blocks.js, assets/js/editor/block-symbols.js

Política, lista de tipos e limitações em [VISUAL-EDITOR.md, «Blocos Math functions e Logic»](VISUAL-EDITOR.md#blocos-math-functions-e-logic-eevl-spice). Sem DOM, sem `eval`/`Function`.

- **Tipos** (ids estáveis, `BLOCK_TYPES`): `math_gain math_sum math_product math_divide math_min math_max math_function math_limiter math_table`, `logic_comparator logic_and logic_nand logic_or logic_nor logic_xor logic_xnor logic_not`, além das fontes genéricas `behavioral_source` (tensão, cartão E) e `behavioral_current_source` (corrente, cartão G, oculto na paleta). Registrados no pacote `analog` (`blockDescriptorSpecs()`), com `category` (`math`|`logic`), `netlist:{kind:'card', block:true}`, `symbol:{renderer:'block', shape}` e `solver.analyses = ['dc','ac','tran']`.
- **Cartão:** `blockCard(tipo, nome, nós, params)` → `E<nome> <out> 0 VALUE={…}` (genérica: `E<nome> <out> <ref> VALUE={…}`), com a expressão de `blockExpression(tipo, params, nósDeEntrada)` = `compileBlock` de `assets/js/circuits/block-expressions.js`. `netlistLines`/`buildNetlist` usam as portas dinâmicas.
- **Layout:** `blockLayoutLine(c, schema)` → `* @block <id> <tipo> k=v…` (sem os parâmetros só de desenho, como `symbolStyle`, que vão em `* @params`); `parseBlockLayout(args, schemaOf)` → `{id,type,params}|{error}`; `blockLocalBox(tipo, params)` → caixa local do símbolo (a do `blockSymbol`), usada no posicionamento automático.
- **Reconhecimento:** `matchBehavioralCard(linha)` e `matchBehavioralCurrentCard(linha)` → `{name,plus,minus,expression}|null` (cartões `E` e `G VALUE`, respectivamente); `matchBlockExpression(tipo, params, expr)` → `{inputs, spelling}` ou `{reason}` (o cartão precisa ser exatamente a expressão compilada; espaços e maiúsculas à parte); `genericFromExpression(expr)` → `{inputs:[nó], spelling:[texto], params:{inputs, expr}}`; `behavioralSignature(cartão)` (renomeação no diff-apply). Diagnósticos do importador: `block-mismatch` (aviso; importado como fonte genérica do tipo correspondente), `orphan-layout`.
- **Inspector:** `checkBlockParams(tipo, params)` → `null | {param, key, args, message}` (chaves `block.err.signs|limits|table|number|expr|exprInputs|compile|circleInputs`), exposto como `check` no descritor; `deriveBlockParams` (sinais ↔ N; entradas da expressão genérica; Sum circular: escolher `circle` com mais de 3 entradas devolve `{error, key:'block.err.circleInputs', args}`, e subir N acima de 3 com `circle` inclui `symbolStyle:'box'` no mesmo passo); `blockValueText` (texto do valor no desenho).
- **Variantes gráficas (`symbolStyle`, parâmetro de layout, `since`):** `math_gain` `triangle` (padrão) | `square`; `math_sum` `box` (padrão, Σ) | `circle` (junção somadora sem Σ, no máximo 3 entradas: `in1` à esquerda em (0, 0), `in2` embaixo em (30, 30), `in3` em cima em (30, −30)). O descritor declara `layoutParams:['symbolStyle']`; o estilo não entra no cartão nem em `* @block` e não altera a expressão, o reconhecimento nem a simulação.
- **Descritores do núcleo** (`document.js`): campos opcionais `check(params) → erro|null` e `category` (string) passam pela validação; o esquema analógico aceita `integer`, `validate` em strings e `when` (parâmetro ativo condicionado a outro).
- **Símbolos** (`block-symbols.js`, compartilhado, sem DOM): `BLOCK_SHAPES`, `BLOCK_WIDTH` (60), `BLOCK_PITCH` (20), `blockHeight(n)`, `blockInputOffsets(n)`, `BLOCK_OUTPUT`, `blockReferencePin(n)`, `blockSymbol(shape,{inputs,signs,labels,glyph,style})` → `{elements:[{tag:'path'|'circle'|'text',…}], bbox}`; `BLOCK_SYMBOL_STYLES` (`{gain:['triangle','square'], sum:['box','circle']}`), `SUM_CIRCLE_MAX_INPUTS` (3), `effectiveBlockStyle(shape, style, n)` (estilo desconhecido → padrão; `circle` com n > 3 → `box`), `blockInputPins(shape, n, style)` → `[{x, y, side}]` (todos na grade de 10 px); `blockHasArrows(shape, style, n)` (corpos não direcionais: pontas de seta preenchidas, `fill: currentColor`, de 6 × 7 px, com a ponta em x = 10 em cada entrada e de x = 50 a 56 na saída; falso para o triângulo do Gain, Comparator, NOT e portas lógicas). O Sum circular tem setas nas entradas (encostando no círculo) e na saída.
- **Expressões** (`behavioral-expression.js`): `voltageReferences(expr)` → `[{a:{text,node,start,end}, b|null}]` com o mesmo léxico do parser; `renameVoltageNodes(expr, f)` troca só os nós e revalida (lança `SyntaxError`/`RangeError`). `parseBehavioralExpression(expr).ast` é a árvore sintática congelada (tipos `const` com `ref:'temp'|'param'` quando veio de TEMP ou de parâmetro, `voltage`, `unary`, `binary`, `call`, `table`), lida pelos exportadores.
- **Blocos dinâmicos** (`math_integrator` com saída inicial `y0` em V, padrão 0, `math_derivative` com `ff` em Hz, `math_transfer_function` com `num`/`den` em texto): `isDynamicBlockType(tipo)`; `blockTransfer(tipo, params)` → `{num, den}`; `blockTransferText(tipo, params)` → texto de H(s); `blockCard` emite `E<nome> <out> 0 LAPLACE {v(<in>)} = {H}` (`blockExpression` recusa esses tipos); `blockExtraLines(tipo, nome, params)` → linhas após os cartões (Integrator com y0 ≠ 0: `.ic V(__eevl_lap_<nome>_x1)=<y0>`; senão `[]`), emitidas por `netlistLines`; o `y0` só entra no `* @block` quando ≠ 0 e a importação adota como y0 qualquer entrada `.ic V(__eevl_lap_<nome>_x1)=<v>` com v ≠ 0 (do bloco ou escrita à mão; o texto vence um y0 diferente do `@block`, com `block-mismatch`; `.ic …=0` e demais entradas ficam como diretiva); `@block` com y0 e sem a linha `.ic` dá y0 = 0 com `block-mismatch`; `solver.analyses = ['dc','ac','tran']`; erros do Inspector `block.err.ff|y0|coefficients|improper|order`. `matchLaplaceBlockCard(linha)` e `matchLaplaceBlock(tipo, params, cartão)` → `{inputs, spelling}` ou `{reason}` (entrada simples e H(s) normalizada idêntica). `inferLaplaceBlock(cartão)` → `{type, params, inputs, spelling}` ou `{reason}`: bloco de um cartão sem `@block` correspondente (Integrator para o texto exato `1/s`, Derivative para o texto exato do bloco, senão Transfer Function com `num`/`den` de `parseLaplaceRational`, conferidos por reescrita e releitura exatas); a importação usa-o também depois de um `block-mismatch` e recusa com `unsupported-laplace` a entrada diferencial (b ≠ 0) e a saída não referida ao terra. Símbolos `integrator`, `derivative` e `transfer`.
- **Delay** (`math_delay`, dinâmico, forma `delay`): parâmetros `T` (s, 1e-15 a 1e6, padrão `DELAY_DEFAULT_T` = 1e-6) e `form` (`DELAY_FORMS` = `['lag1','pade1','pade2']`, padrão `lag1`). `blockTransfer` → `lag1`: `{num:[1], den:[T/ln 2, 1]}`; `pade1`: `{num:[-T/2, 1], den:[T/2, 1]}`; `pade2`: `{num:[T²/12, -T/2, 1], den:[T²/12, T/2, 1]}`; o cartão é o `LAPLACE` dos demais blocos dinâmicos. Erro do Inspector `block.err.delayT`; `blockValueText` → `T=…s` (com prefixo `Padé 1 `/`Padé 2 `). Sem `@block` o cartão é importado como Transfer Function. FastSim: `tf`. Teste: `tests/editor-delay-block.test.mjs`.
- **Suavização das portas** (`vs`, V, padrão 0, `omitDefault`): parâmetro de `logic_comparator` e de todas as portas; `vs = 0` gera o mesmo cartão de antes; `vs > 0` gera a expressão `tanh` de `compileBlock` (abaixo). Erro do Inspector `block.err.vs` (`{min, max}`). Teste: `tests/logic-smooth.test.mjs`.
- **Nome do Transfer Function** (só apresentação): parâmetro `name` (padrão `G`, `TRANSFER_NAME_DEFAULT`). `transferNameOf(texto)` → nome sem o `(s)` final, ou `null` se não for identificador (letra, depois letras, dígitos ou `_`, até 12 caracteres). `blockGlyph(tipo, params)` → `<name>(s)` para `math_transfer_function` (`null` nos demais), passado como `glyph` a `blockSymbol`. O `* @block` omite `name` enquanto for o padrão (`omitDefault` no esquema). Erro do Inspector: `block.err.name`. Não entra no cartão, na netlist de cálculo nem na simulação. O FastSim (`tf`) não tem nome.
- Testes: `tests/editor-blocks.test.mjs`, `tests/editor-laplace-blocks.test.mjs`, `tests/editor-delay-block.test.mjs`, `tests/logic-latches.test.mjs`, `tests/logic-latch-flipflop-blocks.test.mjs`.
- **Latch e Flip-flop** (`assets/js/editor/domains/analog-sequential.js`, sem DOM, sem `eval`/`Function`; política em [SHARED-COMPONENTS.md 3.3](SHARED-COMPONENTS.md#latch-e-flip-flop-eevl-spice) e [VISUAL-EDITOR.md](VISUAL-EDITOR.md#blocos-latch-e-flip-flop)): `LATCH_TYPE` (`logic_latch`), `FLIPFLOP_TYPE` (`logic_flipflop`), `SEQUENTIAL_TYPES`, `isSequentialType(tipo)`, `LATCH_KINDS` (`sr`, `d`), `FLIPFLOP_KINDS` (`d`, `jk`, `t`), `FLIPFLOP_EDGES` (`rising`, `falling`), `Q0_VALUES` (`low`, `high`), `SEQUENTIAL_DEFAULTS` (`{high:1, low:0, vs:0.02, tpd:1e-6}`). `sequentialParamSchema(tipo)` (todos `omitDefault`; `vth` opcional; `kind`, `edge`, `preset`, `clear`, `q0`, `qn`), `resolveSequentialParams(tipo, params)`, `sequentialPortIds(tipo, params)` (entradas de dados/clock, `pre`, `clr`, `q`, `qn`), `sequentialPorts`, `sequentialBlockSymbol(c)`, `sequentialLocalBox(tipo, params)`. Netlist: `sequentialSubcktName(tipo, params)` → `EEVL_<SRLATCH|DLATCH|DFF|JKFF|TFF>_<FNV-1a de 8 dígitos hex>`; `sequentialSubcktLines(tipo, params)` → linhas do `.subckt` (portas `E … VALUE` de `blockCard`, Delay `lag1`, `.nodeset` de `q0`, `.ends`); `sequentialLines(tipo, nome, nós, params)` → `[cartão X, texto do .subckt]` (o `.subckt` é deduplicado por `buildNetlist` junto com `.include`). Inspector: `checkSequentialParams(tipo, params)` → `null | {param, key, args, message}` (chaves `block.err.vs|tpd|seqLevels|seqVth|compile`); `sequentialValueText(c, fmt)`. Importação: `matchSequentialInstance(tipo, params, tokens, defOf)` → `{params, nodes}`, `{params, nodes, q0Adopted}` (só o `.nodeset` de `q0` difere; o texto vence) ou `{reason}`; usado por `takeSequentialBlocks` de `analog-sync.js` antes de `expandSubcircuits`. Descritores: `sequentialDescriptorSpecs()` (prefixo `X`, `netlist.subckt: true`, categoria `logic`). Símbolo: `sequentialSymbol({left, right, top, bottom})` e `sequentialGeometry({left, right, top, bottom})` (rótulos e bolhas por lado), `SEQ_WIDTH` (80), `SEQ_CENTER`, `Q_BAR` em `block-symbols.js`.
- **Ponto de operação do AC:** `runCircuitAnalysis` passa o `.nodeset` da netlist ao ponto de operação do AC (antes só OP/DC/transitório o usavam). `netlist-expand.js` aceita `.nodeset` dentro de `.subckt` nas formas `V(nó)=valor` e `nó valor`.
- **`compileBlock` com `vs`** (`assets/js/circuits/block-expressions.js`): `VS_MIN` (1e-12) e `VS_MAX` (1e9); `vs` fora de {0} ∪ [VS_MIN, VS_MAX] lança `RangeError` (não número: `TypeError`). Com `vs > 0`, para cada entrada t = `tanh((v − vth)/vs)` (Comparator: `tanh(v(p,n)/vs)`), x = 0,5 + 0,5·t; g = Πx (AND), 1 − Π(1 − x) (OR), 1 − x (NOT), 0,5 ± 0,5·Πt pela paridade (XOR/XNOR), complementos para NAND/NOR/XNOR; saída `high*g + low*(1−g)` (termos de nível 0 omitidos). Ex.: `logic_and` com 2 entradas, níveis 0/1, `vs = 0.1` → `(0.5+0.5*tanh((v(a)-0.5)/0.1))*(0.5+0.5*tanh((v(b)-0.5)/0.1))`.

### Exportação por dialeto SPICE: assets/js/circuits/netlist-dialect.js

Módulo puro (sem DOM, sem `eval`/`Function`) que reescreve expressões e cartões `E<nome> n+ n- VALUE={expr}` do EEVL
para outro simulador a partir da árvore do parser. Auditoria, tabela de equivalências e divergências em
[SPICE-DIALECTS.md](SPICE-DIALECTS.md); há execução parcial com LTspice em [ltspice-behavioral.md](validation/ltspice-behavioral.md), sem validação de todas as expressões nem do dialeto inteiro.

- `DIALECTS`: `eevl` (identidade), `ngspice` (`B … V=expr`, verificado no ngspice-41), `ltspice` (`B … V=expr`),
  `pspice` (`E … VALUE={expr}`) e `xyce` (`B … V={expr}`), com `{id,label,card,verified,evidence}`.
- `translateExpression(expr, dialeto, {parameters?, temperatureC?})` → `{ok, expression|null, diagnostics}`.
- `translateCard(cartão, dialeto)` → `{ok, line|null, name|null, diagnostics}` (em dialetos B, `E1` vira `B1`; no LTspice, `G1 ... VALUE={expr}` vira `B1 ... I=expr`, com a mesma polaridade de corrente).
- `translateNetlist(texto, dialeto)` → `{ok, text, dialect, diagnostics}`: título, linhas vazias e comentários `*`
  (inclusive `* @block`) copiados; cartões `E … VALUE` traduzidos, assim como `G … VALUE` para LTspice; demais linhas copiadas sem verificação (`verbatim-lines`).
  Um cartão sem tradução segura fica como está e gera erro (`ok` = false). Referências `I(G...)`, `P(G...)` ou `@G...[...]` ao nome de uma fonte G impedem sua conversão, com `current-reference-unsupported`: a referência não é renomeada. O mesmo vale para colisão entre nomes B gerados.
- `translateLaplaceCard(cartão, dialeto, {taken?, initialStates?})` → `{ok, lines, name, diagnostics}`: cartão `E … LAPLACE` em forma
  canônica (LTspice `Laplace=`, PSpice `LAPLACE {V(…)} = {…}`) ou, no ngspice/Xyce, comentário com H(s) seguido da
  realização linear de `laplaceRealizationCards` (nomes fora de `taken`; `IC=` nos capacitores de estado citados em
  `initialStates`). `translateNetlist` a aplica a cada cartão `LAPLACE`, lê `initialStates` do `.ic` (entradas
  `V(__eevl_lap_…_x<i>)`) e, no LTspice/PSpice, troca essas entradas do `.ic` por um comentário com o aviso
  `laplace-initial-state` (SPICE-DIALECTS.md).
- Diagnósticos `{line, severity:'error'|'warning'|'info', code, message}`; códigos em SPICE-DIALECTS.md.
- Não há importação de outros dialetos nem opção na interface do editor (pendência registrada).
- Testes: `tests/netlist-dialect.test.mjs` e `tests/laplace-dialect.test.mjs` (comparação opcional com o ngspice: variável `NGSPICE`).

### Painel de netlist editável (experimental): EEVL Spice, `experiments/circuit-editor/`

`netlist-panel.js` (controlador), `netlist-editor.js` (CodeMirror 6 vendorizado em ShadowRoot; reserva `<textarea>`), `netlist-text-core.js` (funções puras: `splitLayout`/`mergeLayout`/`visibleLine`, `matchLine`, `minimalChange`, `describeDiagnostic`; testes em `tests/circuit-editor-netlist-text.test.mjs`).
Texto → diagrama: 400 ms após a última digitação ou Ctrl+Enter, `applyNetlistText(stack,texto,{keepNodeNames:true})`; uma entrada de undo por aplicação; com erros o diagrama não muda e a lista (`#netlist-errors`, `role=list`, links que levam o cursor à linha) mostra os erros traduzidos (`nlErr.<código>` em `locales.json`). Diagrama → texto: qualquer mudança que não venha do painel regenera o texto (rolagem e linha do cursor preservadas; troca mínima, fora do histórico do editor); com texto não aplicado só aparece o aviso "Recarregar texto / Continuar editando". "Mostrar comentários de layout" desligado oculta só na vista: as linhas `* @...` continuam no documento e são reinseridas antes de `.end` ao aplicar. Undo/redo dentro do texto é o do editor; o desfazer global desfaz os passos aplicados e atualiza o texto. Gancho de teste: `__editorTestHook.netlist` (`?test=1`).

## Vista SVG do editor (experimental): assets/js/editor/view/

Experimental. Camada de vista e interação do editor genérico, agnóstica de domínio (o pacote analógico se liga por
callbacks). Sem frameworks, sem `eval`/`Function`, sem `innerHTML`: todo nó é criado com `createElementNS`/`createElement`.
Símbolos tscircuit só entram como recurso `<image href>`, nunca inline. Página: `experiments/circuit-editor/index.html`
(**não listada no catálogo**; abrir pela URL relativa; `?test=1` expõe `window.__editorTestHook`).

`editor-view.js`: `createEditorView(container, {doc, stack, registry?, symbolRenderer, i18n, grid=10, numbers?, paramActive?, onMessage?, onSelection?})`.
- `symbolRenderer(componente) → {node, bbox:{x,y,w,h}, valueText?}`: `node` SVG novo em coordenadas locais; a vista aplica `matrix(...)` da colocação do documento (espelho em x, rotação horária, translação) e o `bbox`. `i18n = {t(chave, params?)}` (chaves em `experiments/circuit-editor/locales.json`). `numbers = {parse, format}` vem do pacote de domínio (notação de engenharia na interface analógica); a netlist continua com os sufixos SPICE. `paramActive(componente, nome)` oculta parâmetros inativos (modos das fontes).
- Retorno: `{svg, inspector, setTool('select'|'wire'|'insert', {type, keep}), getTool, getSelection, setSelection(chaves 'c:ID'/'w:ID'), selectComponents(ids), fit, fitInitial, zoomBy, zoomAt, getViewBox/setViewBox, editParams(id), openContextMenu(x,y), rotate, mirror, remove, undo, redo, connect(from,to), refresh, worldToClient, getScene, destroy}`. Evento `eev-tool` no `svg` quando a ferramenta muda.
- `fitInitial()` enquadra o conteúdo ao abrir e redimensionar. Em tela vertical de até 600 px de largura, limita a redução para manter os rótulos legíveis. Deslocar, alterar o zoom, restaurar a vista ou usar `fit()` (enquadrar tudo) encerra o ajuste automático.
- Barra de edição: `mountCanvasToolbar(placeholder, {view})` insere os controles comuns. A vista fornece `canEdit(action)` e `subscribeEditing(listener)`, que devolve uma função para cancelar a assinatura. O listener acompanha seleção, ferramenta e histórico. Transações síncronas agendam uma atualização após o commit, quando desfazer/refazer voltam a estar disponíveis.
- Propriedades gráficas: `view.getDrawingProperties()` consulta a seleção ou ferramenta ativa; `view.setDrawingProperties(patch)` aplica estilos com histórico e mantém os padrões por ferramenta. `view.addImage(dataURL, width, height)` insere uma imagem raster incorporada. Notas possuem `fontFamily`, `color` e `width` (0 preserva largura automática dos documentos antigos).
- Setas persistem `arrowStart` e `arrowEnd` (`none|open|closed|dot`, padrões `none` e `open`). Caixas persistem `cornerRadius` (padrão 8). Documentos antigos recebem esses valores ao serem carregados. Esses estilos acompanham os metadados gráficos dos projetos e a exportação.
- Sessões de abas: `stack.captureSession()/restoreSession(session)` preservam estado e histórico em memória. A sessão é interna ao workspace. Os formatos de projeto continuam sendo validados por seus adaptadores.
- Exportação: `canvasSvg(view, {selection})` captura o desenho vetorial; `exportCanvas(view, {format:'svg'|'png', selection, name})` aguarda fórmulas, incorpora símbolos e inicia o download. Os dois modos compartilham o recorte; os controles de seleção e edição são removidos. `selfContainedSvg(view, {selection})` devolve o mesmo SVG como texto, com fórmulas e símbolos incorporados.
- Desenho sem abrir o aplicativo: `circuitImage(text, {name, kind, lang, files})`, em `assets/js/editor/view/circuit-image.js`, devolve o SVG de um modelo do FastSim (`kind: 'fastsim'`, `.evlm` ou `.json`) ou de um circuito do Spice (`'spice'`, netlist ou `.asc` já decodificado). Nada é simulado. `files` são os textos que `.include` e `.lib` leem. Lança o primeiro erro do texto, com a linha, ou `code: 'empty'`. Usado pelo EEVL Lecture.
- Renderização: **completa e síncrona** a cada evento da pilha (inclusive dentro de transações; `commit()` não emite evento). Custo linear; adequado a centenas de itens. Desde o formato v2 os fios armazenados são autoritativos: a vista **não** reroteia ao desenhar (o modelo faz o rubber-band ortogonal).
- Interação (Pointer Events, mouse e toque): clique, Shift+clique e retângulo de seleção; arrastar move com snap à grade em **uma única entrada de histórico** (`moveComponents` coalescido; Esc durante o arrasto desfaz); `R` gira (90° em torno da origem do componente), `M` espelha, `Delete`/`Backspace` excluem (uma transação), `Ctrl/Cmd+Z`, `Ctrl+Y`, `Ctrl+Shift+Z`; setas movem a seleção, `[`/`]` percorrem componentes, `Ctrl+A`, `W`/`V` trocam a ferramenta, `0`/`F` ajustam, `+`/`-` zoom, Shift+setas deslocam; inserção por paleta com **fantasma** que segue o cursor (clique no tipo, clique no esquema; `R` ou botão direito gira o fantasma 90°, `M` espelha, o botão direito nunca abre o menu durante a inserção; a inserção é contínua: o tipo continua ativo após cada clique, até Esc, outra ferramenta ou outro item da paleta — `setTool('insert',{type,keep:false})` dá inserção única; Enter insere na posição do cursor); **ferramenta de fio** (`W`): clique em porta, ponto de fio ou ponto livre inicia; a prévia elástica usa `routeOrthogonal` (evita corpos e pinos alheios); cliques em vazio fixam cantos; clicar em porta ou em qualquer ponto de um fio termina (no interior de um fio: `addWire {wireId, point}` cria a junção T, numa transação = um desfazer); duplo clique ou Enter termina em ponto livre; Backspace remove o último canto; Esc cancela; ou **pressionar e arrastar** (movimento ≥ `DRAG_PX`): o traço vira fio por `orthogonalizeTrace` (se cruzar um corpo, cai no roteador); soltar sobre alvo termina, soltar no vazio fixa o traço e continua clique a clique (no modo seleção, soltar no vazio cancela). Arrastar de uma porta no modo seleção também cria fio. Toque: toque-toque funciona; o toque longo abre o menu só fora dos modos de inserção/fio. Pinos: só os desligados ficam visíveis (`doc.isPortConnected`); todos no modo fio, e os do componente/porta sob o cursor; pontos de junção vêm de `doc.connectionDots()` (cruzamentos sem junção não têm ponto). Edição no modo seleção: cursor de redimensionamento perpendicular sobre segmentos; arrastar segmento (`moveWireSegment`), vértice (`moveWireVertex`) ou junção (`moveJunction`), uma entrada de desfazer por arrasto (`breakCoalescing` ao soltar; Esc desfaz); fio selecionado + Delete remove; menu de fio: Excluir fio / Excluir segmento (`deleteWireSegment`). Rótulos escolhem o lado (baixo, cima, direita, esquerda) com menos sobreposições com fios, pinos, corpos e outros rótulos; zoom por roda/pinça, pan por botão do meio, Espaço+arrastar ou um dedo no vazio; menu de contexto por botão direito, toque longo (550 ms) ou Shift+F10/ContextMenu (Rotacionar, Espelhar, Excluir, Editar parâmetros…); duplo clique edita parâmetros. O canvas é focável (`role=application`, foco visível) e os componentes têm `aria-label`.
- `inspector.js`: `createInspector(container, {doc, stack, registry, i18n, numbers?, paramActive?, onMessage?})`, formulário gerado do esquema de parâmetros (número via `numbers.parse`, enum → select, boolean, texto); validação por campo com mensagens; **Aplicar** grava todos os campos alterados em uma transação (`setParam`), um único desfazer. `parseField(schema, texto, numbers)` é puro.
- Auxiliares puros (testados em Node): `geometry.js` (`snap`, `snapPoint`, `fixAspect`, `clientToWorld`, `zoomAt`, `panBy`, `fitBox`, `openingBox`, `hitTest`, `nearestPort`, `marqueeSelect`, `transformBBox`, `placementMatrix`), `keymap.js` (`keyToAction`), `context-menu-model.js` (`buildContextMenu`, `menuNavigate`, `placeMenu`), `wire-route.js` (`routeVertices`, `lShapeVertices`, `simplify`, `orthogonalizeTrace`, `routeOrthogonal`, `pathBlocked`), `interaction.js` (`isDrag`, `isDoubleClick`, `appendTrace`, `bendCount`, `nearestSegment`, `nearestOnWires`, `snapOnSegment`, `pickTarget`, `cursorFor`, `chooseLabelPlacement`, `labelSize`, `ghostPosition`). O retorno da vista também tem `getGhost()` e `isWiring()`. `assets/js/editor/wire-geometry.js` (puro): `simplifyPath`, `orthogonalizePath`, `followEnds`, `moveSegment`, `moveVertex`, `locateOnPath`, `isOrthogonalPath`.
- `orthogonalizeTrace(pontos, {grid=10, start, end, bendPenalty=2})` → polilinha completa `[start..end]`: amostras na grade, rótulo h/v por intervalo via Viterbi (custo = deslocamento fora do eixo em células + `bendPenalty` por mudança), trechos = corridas de mesmo rótulo com nível = mediana, extremos fixados exatamente em start/end, L se só houver um trecho, simplificação final. `routeOrthogonal(start, end, {obstacles, preferFirst='h', existingWires, grid, clearance, maxNodes})` → `{points, routed}`: candidatos reta/L/Z que não cruzam corpos (`{x,y,width,height}` ou `{x,y,w,h}`), pontuação por curvas, comprimento e sobreposição colinear com fios existentes (cruzar é permitido); sem candidato, A* de `schematic/routing.js`; `routed:false` indica L simples de último recurso.
- Adaptador analógico: `domains/analog-view.js` (`analogViewAdapter = {symbolRenderer, numbers, paramActive}`): símbolos spice-ts de R/C/L/V/I/D/terra (elementos validados pela lista branca exportada de `schematic/render.js`), tipos somente visuais como `<image>` tscircuit centrada na origem, com portas do JSON (convenção (x, −y)); o posicionamento da arte é aproximado, as portas são autoritativas.
- Limitações conhecidas: sem criação de fios só pelo teclado; girar é em torno da origem do componente (não do centro); recusas do núcleo chegam traduzidas por código (`reason.<code>`), mensagens de validação do núcleo (`EditorError`) continuam em português; o roteamento permite cruzar fios de outras redes (sem junção, não conectam) e só evita sobrepor trechos colineares por pontuação; a escolha do lado do rótulo é heurística (largura estimada) e pode piscar durante arrastos; extremidades livres de fio não são arrastáveis (só segmentos e vértices internos).
- Operating point da página: `solveNonlinearDC` na thread principal. **TODO:** o Worker de circuitos (`linear-worker.js`) só executa `solveLinearDC`; mover o não linear para um Worker.
- Testes: `tests/editor-view.test.mjs` e `tests/editor-interaction.test.mjs` (Node); navegador real: `node scripts/check-circuit-editor-browser.mjs` (Chrome headless via CDP com entrada real de mouse/teclado; `EEVL_CHROME_NO_SANDBOX=1` como root; `--screenshot=caminho.png`).

## Eventos do FastSim

Em `assets/js/fastsim/network.js`, `stepper.stepEvents(x, u, switchStates, events, out?, sample?, duration = dt)` aceita
cortes de fonte `{tau, source:true}` em segundos e comandos `{tau, switchIndex, newState}`.
O intervalo `0 < duration ≤ dt` termina na próxima fronteira. Comandos simultâneos são aplicados juntos antes
de resolver a saída no limite direito. Para a mesma chave prevalece o comando mais recente, em ordem de entrada nos empates.
Com `simulation.switchingEvents`, relógios digitais usam `offset + n·Ts` e `stats.clockCuts` conta suas subdivisões internas.
O callback `sample(tau, left)` atualiza o vetor de entradas sem avançar estados. `resolveInputs(x, u, out, offset)`
reavalia a topologia no limite direito de um salto. O resultado do motor informa os cortes em `stats.sourceEvents`.
O [contrato do FastSim](FAST-SIM.md) detalha a integração, as grades e as limitações.

## Núcleo matemático: assets/js/core/

Módulos ESM puros (sem DOM, sem dependências, importáveis em Node e no navegador),
extraídos gradualmente do SISO. O laboratório de LT consome complex.js, cmatrix.js e numeric.js; o SISO integrado
usa polynomial.js, matrix.js, control.js e numeric.js desde 19/12/2026 ([SISO.md](SISO.md)). As funções portadas mantêm a aritmética
original e são comparadas por igualdade exata com o original fornecido (tests/helpers/siso-reference.mjs).
Convenções: polinômios em ordem decrescente, matrizes por linhas, raízes e pontos `s`
como `[re, im]`, frequências em rad/s, fase em graus. Entradas inválidas lançam
TypeError/RangeError; os kernels portados não validam resultados intermediários
(podem produzir Infinity/NaN como o original).

### Kernels WebAssembly opcionais: assets/js/core/wasm-kernels.js

`initKernels({mode:'auto'|'js'|'wasm', bytes?})` carrega `assets/wasm/eevl-kernels.wasm` (compilado de `native/kernels/`);
`activeKernels()` devolve os kernels ou `null` (use o JavaScript); `kernelsStatus()` diz o motor em uso e o motivo do
fallback; `useJavaScriptKernels()` volta ao JavaScript. Em `'auto'` nunca lança. Resultado idêntico bit a bit ao
JavaScript. Hoje: `stateSpace(nx, nu)`, o passo do FastSim, e `gaussJordan(A, B, tol)`, usado por `msolve` (e por
`inv`, `expm`, `logm`) quando n ≥ `MSOLVE_WASM_MIN` (3), e `sparseLU()`, usado por `createSparseFactorization`
(`core/sparse.js`) a partir de `SPARSE_WASM_MIN` (64) incógnitas, e `spiceNewton(cfg)` (laço de Newton de circuitos lineares com diodos, chaves, MOSFETs e BJTs em `solveNonlinearTransient`; sessão LU por `createSparseKernelSession(A)`; `kernelsUsage()` e `DIODE_FIELDS` exportados por `wasm-kernels.js`). Ver [WASM-KERNELS.md](WASM-KERNELS.md).

### Função de transferência racional: assets/js/core/rational-tf.js

Modelo estruturado `H(s) = N(s)/D(s)` independente de sintaxe (consumidor inicial: a fonte `LAPLACE` do EEVL Spice).
Reutiliza `models.tf` (validação), `control.tf2ss` (forma canônica controlável), `control.evalTF` e `polynomial.roots`.

- `rationalTF(num, den, {maxOrder=8})` → objeto congelado `{num, den, order, relativeDegree}` com `den` mônico. Cancela
  apenas fatores comuns `s^k` exatos; exige grau(N) ≤ grau(D) (`RangeError` `code:'TF_IMPROPER'`) e ordem ≤ `maxOrder`
  (`TF_ORDER`); `RATIONAL_TF_LIMITS.maxOrder = 8`.
- `evalRationalTF(h, ω)` → `[re, im]` de H(jω) (ω em rad/s); `dcGainRationalTF(h)` → `{value, singular}` (`singular:true`,
  `value:NaN` com polo na origem); `originPoleCount(h)`; `polesZerosRationalTF(h)` → `{poles, zeros}` como pares `[re, im]`.
- `frequencyScale(h)` → ω0 > 0: média geométrica dos módulos dos polos não nulos; com todos os polos na origem,
  |b_m|^(1/(n−m)); senão 1.
- `realizeRationalTF(h)` → `{A, B, C, D, n, omega0, sigma}` com `(1/ω0)·dx/dt = A x + B u`, `y = C x + D u`: forma canônica
  controlável de H(ω0·p) com estados escalados por σ = max|C| (C normalizado para max|C| = 1). Limitação: forma companheira
  mal condicionada para ordens altas com polos muito espalhados.

### Fatorações, EDOs, ajuste polinomial e janelas

Funções acrescentadas para o EEVL Scripts ([SCRIPT-STUDIO.md](SCRIPT-STUDIO.md), seção 7.1) e
disponíveis para qualquer aplicativo. Seguem as convenções acima, validam as entradas
(TypeError/RangeError) e não modificam os argumentos. Testes em `tests/core-matrix-factorizations`,
`core-ode`, `core-fzero`, `core-fminbnd`, `core-polyfit`, `core-signal-windows` e
`core-signal-xcorr-freqz` (`.test.mjs`).

**matrix.js**

- `qr(A, {econ, pivot})` → `{Q, R}`. Householder; `Q` m×m e `R` m×n (com `econ`: m×k e k×n,
  k = min(m,n)). Com `pivot`, troca a coluna restante de maior norma e devolve também `perm`
  (base 0, `A[:,perm] = Q·R`) e `P` (`A·P = Q·R`). O sinal da diagonal de `R` não é único.
- `lu(A)` → `{L, U, P, perm}` com `P·A = L·U` (pivotamento parcial; aceita retangular).
  Matriz singular não é erro: `U` fica com pivô nulo.
- `chol(A)` → `R` com `Rᵀ·R = A`. Exige A simétrica (tolerância 1e-12·máx|aᵢⱼ|); se não for
  definida positiva, lança erro com `code = 'NOT_POSITIVE_DEFINITE'` e `p` (base 1).
  `cholp(A)` → `{R, p}` não lança, como `[R,p] = chol(A)`.
- `cond(A, p = 2)`: p = 2 por `svdvals` (aceita retangular; `Infinity` se singular; `cond([]) = 0`);
  p = 1, `Infinity` ou `'fro'` exigem A quadrada.
- `lstsq(A, B, {tol})` → `{X, rank, rankDeficient, perm}`: mínimos quadrados por QR com pivô;
  solução básica, não a de norma mínima (essa é `pinv(A)·B`). Posto = nº de |Rᵢᵢ| > max(m,n)·ε·|R₀₀|.
- `mldivide(A, B, {details, tol})`: operador `\` do MATLAB. Quadrada usa `msolve` (singular lança
  `SINGULAR_MATRIX`, onde o MATLAB só avisa); retangular usa `lstsq`. Com `details`, devolve
  `{X, rank, rankDeficient, method}`.

**ode.js** (novo)

- `ode45(f, tspan, y0, opts)` (Dormand–Prince 5(4)) e `ode23` (Bogacki–Shampine 3(2)) →
  `{t, y, stats}`, com `y[k]` o estado em `t[k]` e `stats = {nsteps, nfailed, nfevals}`.
  `f(t, y)` recebe uma cópia de `y` (`number[]`) e devolve `number[]` (com `y0` escalar, pode
  devolver número). `tspan = [t0, tf]` devolve os passos refinados pela interpolação contínua
  (`Refine`: 4 no ode45, 1 no ode23); com 3 ou mais instantes, devolve exatamente neles;
  `tf < t0` integra para trás. Opções no estilo `odeset`: `RelTol` 1e-3, `AbsTol` 1e-6 (escalar
  ou vetor), `InitialStep` (automático como no MATLAB), `MaxStep` (|tf − t0|/10), `MaxSteps` (1e6).
  Passo menor que 16·eps(t) lança erro com o instante. A tolerância controla o erro local; o
  global pode excedê-la. **Limitações:** sem `Events` (lança RangeError), `Mass`, `Jacobian`,
  `OutputFcn`; métodos explícitos (problemas rígidos terminam, com passo limitado pela
  estabilidade); a interpolação do ode23 é Hermite cúbica, não a `ntrp23` do MATLAB.

**solvers.js**

- `fzero(f, x0, opts)` → `{x, fval, exitflag, output}`: raiz escalar por Brent–Dekker. `x0` número
  (busca de intervalo com mudança de sinal em torno de `x0`, como o MATLAB) ou `[a, b]` com
  `f(a)·f(b) ≤ 0` (senão RangeError). Opções `TolX` (eps), `MaxIter` (1000), `MaxFunEvals`.
  `exitflag`: 1 raiz; 0 limite atingido; −5 descontinuidade (por exemplo `tan` em `[1, 2]`).
  Raízes sem mudança de sinal (multiplicidade par) não são encontradas.
- `fminbnd(f, x1, x2, opts)` → `{x, fval, exitflag, output}`: mínimo **local** de `f` escalar em
  `[x1, x2]` (≈ `fminbnd` do MATLAB), pelo método de Brent: seção áurea (`c = (3 − √5)/2`) alternada com
  interpolação parabólica pelos três melhores pontos, no algoritmo de Forsythe–Malcolm–Moler do
  `fminbnd.m`. Para quando o intervalo de incerteza cabe em `2·tol2` em torno de `x`, com
  `tol1 = √ε·|x| + TolX/3` e `tol2 = 2·tol1`; portanto o erro de `x` é da ordem de `TolX` (padrão
  **1e-4**, como o MATLAB; o piso é ≈ 1,5·10⁻⁸·|x|), e `f` nunca é avaliada nos extremos nem a menos
  de `tol1` do melhor ponto: com mínimo na fronteira, `x` converge para ela por dentro, a ≈ `TolX`.
  Opções `TolX`, `MaxIter` (500), `MaxFunEvals` (500); `exitflag` 1 convergiu, 0 limite atingido.
  `x1 = x2` devolve o ponto; `x1 > x2`, extremos não finitos ou opção ≤ 0 lançam RangeError.
  Com vários mínimos devolve um deles, sem garantia de ser o global; `NaN` de `f` nunca é "melhor".

**polynomial.js**

- `ptrim(p, rel = 0)` remove só os zeros **exatos** à esquerda (como o `tf` do MATLAB/Octave). Até a
  correção removia coeficientes líderes ≤ `1e-14·max|p|`, o que apagava termos legítimos em tf mal
  escalados (L·C ≈ 5e-8 ao lado de 3e7) e mudava a ordem do sistema; a tolerância virou opt-in
  (`rel > 0`). Efeito em `tf`, `series`, `parallel`, `feedback`, `pdeg`, `plead`, `ss2tf`, `zpk2tf`.
  `roots` é exceção documentada: só trata como zero líder ≤ `1e-30·max|p|` (raízes ≥ 1e30 não são
  calculáveis pelo método de Aberth); `roots([1e-16 1 2])` agora dá −1e16 e −2 (antes só −2).
- `polyfit(x, y, n, {normalize})` → `{p, S, mu}`, como `[p,S,mu] = polyfit(x,y,n)`: mínimos
  quadrados de grau `n` pela Vandermonde resolvida por QR (sem equações normais), coeficientes
  em ordem decrescente. `S = {R, df, normr, rcond, illConditioned}`; `illConditioned` é `true`
  quando `rcond < eps` (aviso, não erro). Com `normalize`, ajusta em `(x − mu[0])/mu[1]`, com
  `mu = [média, desvio]`. Lança RangeError se `n ≥` número de valores distintos de `x`.

**signal.js**

- `fftshift(x)` e `ifftshift(x)`: vetores reais ou `{re, im}`; deslocamento circular de
  `floor(N/2)` e `ceil(N/2)`, como no MATLAB.
- `hamming(L, flag)`, `hann(L, flag)`, `blackman(L, flag)`: fórmulas do MATLAB, `flag`
  `'symmetric'` (padrão) ou `'periodic'` (a simétrica de L+1 sem a última amostra). `L = 0` → `[]`,
  `L = 1` → `[1]`; `L` não inteiro lança RangeError (o MATLAB arredonda com aviso). `hann`
  simétrica tem zeros exatos nas extremidades (diferente de `hanning`); as extremidades de
  `blackman` ficam em ruído de arredondamento (≈ −1,4·10⁻¹⁷). Simetria exata por espelhamento.
- `xcorr(x, y, {maxlag, scale})` → `{r, lags}`: correlação cruzada `r(m) = Σₙ x(n+m)·conj(y(n))` (≈ `xcorr`
  do MATLAB). `x` e `y` são vetores (números ou `{re, im}`), o menor completado com zeros no fim até
  `N = max(length(x), length(y))`; `y` omitido (`null`/`undefined`) é a autocorrelação. `maxlag` inteiro ≥ 0
  (padrão `N − 1`) dá `lags = −maxlag…maxlag` (fora de ±(N−1) o valor é 0). Atraso positivo: `x`
  adiantado em relação a `y` (se `x(n) = y(n − d)`, o pico está em `m = d`). `scale`: `'none'` (padrão),
  `'biased'` (`r/N`), `'unbiased'` (`r(m)/(N − |m|)`, divisor 1 quando `N − |m| ≤ 0`) ou `'coeff'`
  (`r/√(Σ|x|²·Σ|y|²)`, autocorrelação em `m = 0` igual a 1; energia nula dá NaN por 0/0). Soma direta
  (exata) até ~2·10⁶ operações e FFT acima disso (erro da ordem de `ε·‖x‖·‖y‖`). Sem multicanal.
  Retorna números reais, ou `{re, im}` se alguma entrada é complexa.
- `freqz(b, a, n)` → `{h, w}`: resposta em frequência `H(e^{jω}) = B(e^{jω})/A(e^{jω})` com
  `B = Σ b[k]·e^{−jωk}` (coeficientes em potências crescentes de z⁻¹, como `filter`), por Horner (sem
  FFT; exata em ω = 0). `n` inteiro ≥ 1 (padrão 512) dá `n` pontos `ω = πk/n` em `[0, π)` (π não
  incluído), ou `n` pode ser um vetor de ≥ 2 frequências em rad/amostra. `a` padrão `[1]` e **não** é
  normalizada por `a[0]`. `h` é `{re, im}[]`; polo exato sobre a frequência avaliada dá ±Inf/NaN (IEEE).
  Sem `'whole'`, frequência de amostragem nem filtros em seções.
- `lfilterZi(b, a)` → `zi`: estado inicial de regime para degrau unitário (`scipy.signal.lfilter_zi`),
  solução de `(I − Aᵀ)·zi = b[1:] − a[1:]·b[0]` (A: companheira de `a/a[0]`) por `msolve`. Erro se `Σa = 0`.
- `filtfilt(b, a, x, {padlen})` → `y`: fase zero (`scipy.signal.filtfilt`, `padtype='odd'`). Reflexão ímpar
  (`2·x[0] − x[padlen…1]`, `2·x[N−1] − x[N−2…N−1−padlen]`), filtragem direta com `zi·x_ext[0]`, inversão, nova
  filtragem com `zi·y[último]` e inversão. `padlen` padrão `3·(max(length(a), length(b)) − 1)` (MATLAB; o scipy usa
  `3·max(…)`); exige `length(x) > padlen`. Variante simples (zi de regime), não o método de Gustafsson completo.
  Só real. Resposta efetiva `|H(e^{jω})|²`, ordem dobrada.
- `butter(n, Wn, {type, analog})` → `{b, a, z, p, k}`: Butterworth como `scipy.signal.butter`/MATLAB/Octave.
  Protótipo analógico `p_m = −exp(jπm/2n)`, `m = −n+1, −n+3, …, n−1` (sem zeros, ganho 1); transformação de banda
  em zpk (`lp2lp`: `p·ω₀`; `lp2hp`: `ω₀/p` com `n` zeros em 0; `lp2bp`: `p·B/2 ± √((p·B/2)² − ω₀²)`, `ω₀ = √(ω₁ω₂)`,
  `B = ω₂ − ω₁`; `lp2bs`: idem a partir de `(B/2)/p`, com `n` zeros em ±jω₀); no caso digital, pré-distorção
  `ω = 4·tan(π·Wn/2)` (`fs = 2`, `Wn` normalizado por Nyquist, `0 < Wn < 1`) e bilinear `z = (4 + s)/(4 − s)` com zeros
  extras em `z = −1`. `type`: `'low'` (padrão com escalar), `'high'`, `'bandpass'` (padrão com `[W1, W2]`) e `'stop'`;
  faixa e rejeita-faixa têm ordem `2n`. `analog: true`: `Wn` em rad/s (`> 0`), `b` e `a` em potências de s.
  `b = k·poly(z)`, `a = poly(p)` (maior potência primeiro, `a[0] = 1`); `z`, `p` em pares `[re, im]`. `n` de 1 a 500.
  Conferido contra o scipy 1.18 em 94 casos (erro relativo ≤ 5·10⁻¹⁵ nos coeficientes). Coeficientes de ordem alta
  e `Wn` pequeno são mal condicionados na forma polinomial (como no MATLAB, que recomenda SOS para n > 6 aprox.).

### Características de polo: analysis.js

`poleCharacteristics(re, im, dt=0)` → `{wn, zeta, tau, overshoot, status}`.
Entradas finitas, `dt ≥ 0`; inválidas lançam RangeError. Polo contínuo em s⁻¹;
com `dt > 0` (segundos), polo no plano z e conversão pelo logaritmo principal.
`wn` em rad/s, `zeta` adimensional, `tau` em s somente para modo decrescente;
`overshoot` em % para segunda ordem padrão estável sem zeros (0 se ζ ≥ 1).
`tau`/`overshoot` são null quando inaplicáveis. `status`: `stable`, `unstable`,
`no decay` ou `undefined` (z=0). Na origem contínua, wn=0 e zeta=NaN;
z=0 discreto dá wn=Infinity e zeta=NaN. Não estima a resposta completa.
Consumidor: datatips do EEVL Scripts; testes analíticos em
`tests/script-parametric-datatips.test.mjs`. O contrato de `damp` não muda.

## LT: simulators/power-systems/transmission-line/model.js

`defaults`, `presets`, `bounds`, `validate(input)`, `lineParameters(input)` e
`solve(input=defaults)`. Consumidor do núcleo matemático, sem DOM ou dependências externas.
Entradas: `lengthKm`, `frequencyHz`, `resistanceOhmKm`, `inductanceMhKm`,
`capacitanceNfKm`, `voltageKv` (linha RMS), `apparentMva` (trifásica),
`powerFactor`, `loadType` (`inductive`/`capacitive`) e `mode`
(`receiving`/`sending-open`). Em vazio exige `apparentMva=0`.

`lineParameters` retorna `p,z,y,gamma,zc,exact,nominal,pi`; ABCD em
`{A,B,C,D}` complexos `{re,im}`, `pi={series,shunt}` com admitância **por ramo**,
ou `null` próximo de meia onda. `solve` acrescenta `vs,is,vr,ir` RMS por fase,
`comparison`, 401 `samples` com `{x,voltage,current}`, `sendingPower` e
`receivingPower` trifásicas em VA, `losses`/`integratedLosses` em W,
`determinantResidual`, `errorPercent` (fasor V_S ou V_R) e `contributions`.
`gamma` usa /km; `samples.x` usa km. Não altera entradas. Erros `RangeError`
com `code`: `invalid`, `openLoad`, `resonance`. O consumidor usa o auxiliar
`sinhc`, ainda com API instável, protegido por testes locais. Equações, ramos,
domínio e limiares em [TRANSMISSION-LINE.md](TRANSMISSION-LINE.md).

## Modulação Digital: simulators/digital-communications/digital-modulation/model.js

`MODULATIONS`, `bounds`, `defaults`, `presets`, `SWEEP_EBN0_DB`, `validate(input)`,
`erfc(x)`, `qfunc(z)`, `constellationSpec(modulation)`,
`theoreticalErrorRates(modulation, ebN0Db)`,
`impairedTheoreticalErrorRates(modulation, ebN0Db, phaseOffsetDeg)` e
`simulate(input=defaults)`. Módulo ESM puro sem DOM. Entradas: `modulation`
(`'BPSK'`, `'QPSK'`, `'8-PSK'`, `'16-QAM'`, `'64-QAM'`), `ebN0Db` (`[0, 24]`),
`symbolCount` inteiro (`[100, 20000]`), `phaseOffsetDeg` (`[-45, 45]`) e
`seed` inteiro (`[1, 2147483647]`). Normalização $E_s = 1$, $E_b = E_s / k$,
ruído AWGN complexo com $\sigma^2 = N_0 / 2$ e PRNG determinístico Mulberry32.
Equações, mapeamento Gray e limites em [DIGITAL-MODULATION.md](DIGITAL-MODULATION.md).

Tolerância de singularidade: `msolve`, `inv`, `csolve` e `cinv` aceitam um último argumento opcional
`{ absTol, relTol }` (ambos finitos e ≥ 0, padrão 0). A matriz é singular se o maior módulo de pivô de
alguma coluna for ≤ `max(absTol, relTol · máx|aᵢⱼ|)`. Sem a opção vale a regra original: só o pivô
exatamente nulo. A singularidade lança `Error('Matriz singular')` com `code = 'SINGULAR_MATRIX'`, para
o chamador distingui-la de outros erros e mapeá-la para a sua própria mensagem. Opção inválida lança
TypeError/RangeError. `det` e `cdet` não têm a opção (devolvem 0 só para pivô exatamente nulo).

| Módulo | Exportações (★ = nova, não existe no SISO) |
|---|---|
| polynomial.js | ptrim, pmul, padd, pscale, pdeg, plead, pprod, polyFromRoots (só parte real), roots, aberth, matchRoots; ★polyval, polyvalComplex, polyder, polyint, conv, deconv→{q,r} |
| matrix.js | zeros, eye, ones, diag, reshape (ordem por linhas), mmul, madd, mscale, msolve(A, B, opts), expm (Padé 6), charpoly; ★transpose, trace, det, inv(A, opts), norm1, normInf, isSquare, logm, svd (real, reduzida: `{U,s,Vh}`), svdvals, rank, pinv |
| sparse.js | `sparseSolve(A,b)` → Float64Array novo; `createSparseFactorization(A)` → `{solve(b), refactor(values), statistics}`; complexo: `createComplexSparseFactorization(G,C,omega=1)` → `{refactor(omega), solve(bRe,bIm) → {re,im}, statistics}` para `G + jωC` (G e C reais com o MESMO padrão CSC; padrão analisado uma vez) e `complexSparseSolve(Re,Im,bRe,bIm)` para `(Re + jIm)x = b`; erros `TypeError`/`RangeError` de validação e `SINGULAR_MATRIX` do núcleo; LU complexo MIT em `AC.json`. CSC real quadrado canônico `{format:'csc', rows, cols, colPtr, rowIndex, values}`, índices base 0, um RHS; cópias internas preservam entradas. LU/AMD MIT spice-ts fixado, sem despacho automático no msolve. [Contrato, erros, limites, licença e evidências](SPARSE-LINEAR.md). |
| control.js | tf2ss, c2d (ZOH; A balanceada por similaridade diagonal antes do expm, como balance/ssbal), c2dSlope (Bs, Bq: termos de inclinação e curvatura da entrada dentro do passo, usados pelo FastSim; ver FAST-SIM.md), pade, makeFR, bisect, margins; ★ss2tf, series, parallel, feedback, dcgain, evalTF, d2c (`d2c(sys, 'zoh'\|'tustin')`, `sys` = `{A,B,C,D,dt}` MIMO ou `{num,den,dt}` SISO, `dt > 0`; ZOH usa Γ = ∫e^{Aτ}dτ e funciona com integrador) |
| delay-lft.js | Sistemas SISO contínuos com atrasos internos (LFT: `ẋ = Ax + B1u + B2w`, `y = C1x + D11u + D12w`, `z = C2x + D21u + D22w`, `w_i = z_i(t − τ_i)`): `fromIODelay(ss, τ)`, `series`, `parallel(L1, L2, sign)`, `feedback(G, H, sign = −1)` (RangeError 'ill-posed' em laço algébrico singular), `negate`, `evaluate(L, s)` (H(s) exata, complexos `{re, im}`), `dcgain`, `pade(L, N)` (ss racional) e `simulate(L, u, t, {impulse})` (u ZOH, atrasos com interpolação linear e limites laterais, subpasso ≤ τ_min/2; exato para sinais atrasados afins por partes, senão O(h²)). Usado pelo EEVL Scripts (atrasos internos, etapa 2). Testes em `tests/core-delay-lft.test.mjs`. |
| discretization.js | `c2dModel(sys,T,method='zoh',Wc?)`, `d2cModel(sys,method='zoh',Wc?)`, `d2dModel(sys,T,method='zoh',Wc?)`: modelos TF `{num,den,dt?}` ou SS `{A,B,C,D,dt?}`; preservam representação, não alteram entradas. Reutilizam control/matrix/models/analysis. Métodos zoh, tustin/bilinear, prewarp (Wc rad/s, 0 < Wc < π/T), matched SISO e Euler direto (didático); c2d também oferece impulse para modelos estritamente próprios (D = 0). `conversionMethod` valida método, período e frequência. Em d2d, prewarp exige frequência abaixo de Nyquist nos dois períodos. Contratos, fórmulas, singularidades, inversa matched não única e referências em [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md#conversões-de-sistemas-e-saída-em-coeficientesmatrizes). O `c2dm` do registro adapta coeficientes ou matrizes a essa mesma implementação. Atraso de entrada `inputDelay`: c2d exato com ZOH modificado para atraso fracionário (estado aumentado), demais métodos só com atraso múltiplo de T; d2c converte amostras em segundos; d2d preserva. |
| numeric.js | logspace (n≥2, como o SISO); ★linspace, trapz, cumtrapz, simpson, quad (Simpson adaptativo em intervalo finito), cumsum, sum, mean, median, std (N−1), quantile/percentile (linear/type 7), ★quantileSorted (método 5 do MATLAB/Octave ou 7), histogram (contagens e bordas), norm, diff, interp1, interp2 (saturação nas bordas) |
| special.js | erf, erfc (aproximação de Cody), qfunc, ndtr (CDF normal padrão), ndtri (inversa), normalInterval; ★erfinv, ★erfcinv, ★gamma, ★gammaln, ★beta, ★betaln, ★factorial, ★nchoosek |
| signal.js | fft, ifft (vetores reais/complexos; saída em `{re,im}`), filter/lfilter (DF-II transposta; `{y,zf}`); ★lfilterZi, filtfilt, butter, fftshift, ifftshift, hamming, hann, blackman, xcorr, freqz (ver acima) |
| waveforms.js | ★sinc, rectpuls, tripuls, square, sawtooth (período 2π), chirpParams/chirp/chirpFrequency ('linear', 'quadratic', 'logarithmic'; fase em graus): núcleos escalares com as definições do MATLAB, usados por `fn-dsp.js` |
| psd.js | ★nextPow2, hilbert (sinal analítico por FFT), dataWrap, periodogram e welch (PSD de um lado normalizada por fs·Σw² ou 2π·Σw², nfft padrão max(256, 2^nextpow2(L)), padrões do MATLAB): ver docs/SCRIPT-RUNTIME.md (Sinais e espectro básicos) |
| random.js | mulberry32 (uniforme reproduzível em [0,1)), createRandom(seed) com `uniform()` e `normal(mean,std)` (Box–Muller) |
| quantization.js | `quantize`: quantização uniforme com saturação, níveis ou bits e arredondamento configurável. |
| source-coding.js | ★entropy, kraftSum, averageLength, huffmanCode, prefixEncode, prefixDecode, quantizeFrequencies, arithmeticEncode, arithmeticDecode, arithmeticIntervalTrace (ver Codificação de fonte) |
| adaptive-streaming.js | ★downloadTime, throughputAt, harmonicMean, highestBelow, throughputRule, bbaRateMap, bbaRule, bolaParameters, bolaChoose, bolaRule, simulateSession, qoeLinear (ver Streaming adaptativo) |
| transform-coding.js | ★DCT_MATRIX, dct8x8, idct8x8, dctBasis, ZIGZAG, JPEG_LUMINANCE_TABLE, scaleQuantizationTable, quantizeBlock, dequantizeBlock, sizeCategory, blockSymbols, imageDistortion (ver Codificação por transformada) |
| rounding.js | `round`, `floor`, `ceil`, `fix`: arredondamento de escalares reais ou complexos, vetores e matrizes, componente a componente. |
| coordinates.js | `cart2pol`, `pol2cart`, `cart2sph`, `sph2cart`, `deg2rad`, `rad2deg`: escalares, vetores e matrizes reais; conversões de coordenadas retornam arrays de saídas na ordem do Octave. |
| complex.js | ★objetos `{re,im}`: make, add, sub, mul, div, conj, scale, abs, arg, fromPolar/fromPolarDeg, toPolar/toPolarDeg, exp, sqrt, pow, fromPair/toPair, equalsWithin; ★sinh, cosh, tanh (estouro: componentes ±Infinity, sem lançar; tanh estável perto dos polos e assintótico para \|x\| > 20); ★sinhc (auxiliar, API ainda instável: sinh(z)/z, sinhc(0) = 1) |
| cmatrix.js | ★matrizes complexas: array de linhas de `{re,im}` (mesmo formato de complex.js; aritmética importada dele). czeros, ceye, fromReal, fromParts(Re, Im), realPart, imagPart, cadd, csub, cscale(A, z) (z real ou `{re,im}`), cmmul (retangulares), ctranspose (sem conjugar), chermitian (conjugada), ctrace, cdet, cinv(A, opts), csolve(A, B, opts) (lança `Error('Matriz singular')`, `code = 'SINGULAR_MATRIX'`), cnorm1, cnormInf, cnormFro |

| residue.js | ★residue, residuez, invres, invresz (porte de scipy.signal 1.18.1; polos agrupados por distância absoluta como o SciPy; precisão de resíduos cai com multiplicidade: ~1e-8 duplo, ~3e-6 triplo) |
| timeresp.js | ★tfToSS, lsim (entrada ZOH, passo uniforme; discreto = dlsim), step, impulse (C·e^{At}·B; D·δ ignorado), initial, stepinfo, defaultTime. Atraso de entrada opcional `sys.inputDelay` (contínuo em s, discreto em amostras inteiras) em lsim, step, impulse e defaultTime; exato com atraso fracionário do passo (ver o cabeçalho do módulo) |
| design.js | ★ctrb, obsv, acker, place (**só entrada única**; multi-entrada lança RangeError), lyap, dlyap (n ≤ 12, Kronecker) |
| solvers.js | ★fsolve (F(x) = 0, n×n, retorno `{x, fval, exitflag, output}` como o MATLAB; `algorithm: 'newton-raphson'` (padrão; Jacobiano analítico via `options.jacobian` ou diferenças finitas; `lineSearch` opcional) ou `'gauss-seidel'` (Newton escalar por componente, ou forma de ponto fixo via `options.update(x, i)`; `accel` = fator de aceleração/SOR; convergência linear, só condicional); `output.history` guarda ‖F‖∞ por iteração), numjac; ★fzero e fminbnd (ver "Fatorações, EDOs, ajuste polinomial e janelas") |
| optimize.js | `minimize` (BFGS sem restrições), `leastSquares` (Gauss?Newton amortecido) e `curveFit` (ajuste de curvas por mínimos quadrados) |
| eigen.js | ★eig (`{values, vectors}`, como `[V,D] = eig(A)`), eigvals (como `e = eig(A)`). A real n×n; autovalores `[re, im]` e `vectors[i][k] = [re, im]`. Balanceamento + Hessenberg + QR de Francis (forma de Schur real) + autovetores por Schur complexa; simétrica → autovalores crescentes e V ortonormal; autovetores com norma 1 e maior componente real positiva. Autovalores múltiplos de matriz defeituosa perdem precisão (ε^(1/m)) |
| riccati.js | ★care (função sinal matricial), dare (dobramento SDA), lqr, dlqr (com N), lqe, dlqe; autovalores de E via eigvals (eigen.js), precisos também para n ≥ 5 |
| analysis.js | ★pole, zero (SS só SISO), damp, tfdata, tf2zpk, zpk2tf, zpk2ss, ss2zpk, freqresp, bode, nyquist, evalfr, margin (com `sys.inputDelay` exato), delaySeconds, minreal, rlocus, gangof4, mag2db, db2mag, unwrap |
| models.js | ★tf, ss, zpk (construtores: validam e devolvem `{num,den}`, `{A,B,C,D}` com D matricial, `{z,p,k}`; `dt` só gravado se > 0; zpk aceita raiz como número ou `[re, im]`), negate (−sys: TF nega num, ZPK nega k, SS nega C e D), append (sempre devolve SS em blocos diagonais, MIMO; exige mesmo dt), modred (`elim` = índices base 0 ou máscara; `'matchdc'` padrão ou `'truncate'`; matchdc discreto usa (I − A₂₂)⁻¹, que o python-control 0.10.2 não implementa) |

**Contratos das extensões numéricas:** `ones(r,c)` cria matriz real; `diag(v,k)` cria matriz diagonal e `diag(A,k)` extrai a diagonal, com `k` positivo acima da diagonal. `reshape(A,r,c)` preserva a ordem por linhas (C order). `svd(A)` aceita matriz real e devolve a decomposição reduzida `{U,s,Vh}`, com valores singulares descendentes (Jacobi unilateral); U e V têm colunas ortonormais mesmo em matriz de posto deficiente ou nula (colunas de valor singular no nível do ruído, ≤ 10·max(m,n)·eps·σmax, são completadas por Gram–Schmidt com reortogonalização) e `U·diag(s)·Vh = A`; `expm(A)` sempre termina: entrada não finita dá `RangeError` e norma enorme (acima de ~9e307) dá resultado Inf/NaN como no MATLAB; `rank(A,tol?)` e `pinv(A,tol?)` usam corte absoluto informado ou, por padrão, `max(m,n)·eps·smax`.

`median`, `quantile(v,q)` e `percentile(v,p)` usam interpolação linear/type 7 do NumPy. **Atenção:** o `quantile` do MATLAB e do Octave usa outro método (o 5 do Octave, "Hazen": os valores ordenados são os quantis em (k − 0,5)/n); por exemplo, o quantil 0,25 de `[1 2 3 4]` é 1,75 aqui e 1,5 no MATLAB/Octave. `quantileSorted(sorted, p, method = 5)` calcula o quantil de um vetor JÁ ORDENADO e sem NaN (±Infinity permitidos) pelo método 5 (padrão) ou 7; é o que o runtime do EEVL Scripts usa em `quantile`, `prctile` e `iqr`, e deixa `quantile`/`percentile` como estão (método 7). `histogram(v,bins=10,range?)` devolve `{counts,edges}`, ignora amostras fora do intervalo e inclui a borda direita na última classe; pesos e normalização por densidade não fazem parte desta API. `simpson(y)` ou `simpson(x,y)` integra amostras; para número par de pontos aplica a correção Cartwright do SciPy. `quad(f,a,b,options?)` usa Simpson adaptativo em intervalo finito e devolve `{value,error,evaluations,converged}`; `options` aceita `epsAbs`, `epsRel` e `maxDepth`. Não é um porte do QUADPACK nem aceita limites infinitos.

`special.js` opera sobre escalares reais: `erf`, `erfc`, `qfunc`, `ndtr`, `ndtri` e `normalInterval(a,b)`. `erfc` usa aproximação racional de Cody; `ndtri(0)` e `ndtri(1)` devolvem infinidades.

**Funções especiais e combinatória (`special.js`).** Todas recebem escalares reais (`TypeError` para não número) e, ao contrário de `ndtri`, devolvem `NaN` (em vez de lançar) fora do domínio, como `Math.sqrt`:
`erfinv(y)` e `erfcinv(c)` (inversas de `erf` em [-1, 1] e de `erfc` em [0, 2]; `erfinv(±1) = ±Infinity`, `erfcinv(0) = Infinity`, `erfcinv(2) = -Infinity`) partem de `ndtri` (ou da série de Taylor, para y minúsculo) e refinam por iterações de Halley sobre `erf`/`erfc`, mantendo precisão relativa da ordem de 1e-15 na cauda (`erfcinv(1e-300)` ≈ 26,21) e perto de ±1 (a subtração `1 - |y|` é exata para |y| ≥ 0,5).
`gamma(x)` vale para reais, inclusive negativos não inteiros (reflexão Γ(x) = π/(sin πx · Γ(1−x))); inteiros positivos até 171 vêm de uma tabela arredondada corretamente (BigInt), então `gamma(n + 1) === factorial(n)`; os demais usam a fórmula de Stirling a partir de z ≥ 10 (recorrência Γ(x) = Γ(x+n)/(x…(x+n−1)) abaixo, com o erro de arredondamento de x + n realimentado), com erro relativo de poucos ulps (≤ ~1e-15). `gamma(0) = Infinity`, `gamma(-0) = -Infinity`, polos negativos dão `Infinity` (convenção do MATLAB/Octave; o `tgamma` do C dá NaN), `gamma(-Infinity) = NaN`, e x > 171,6243769563027 dá `Infinity`.
`gammaln(x)` é ln|Γ(x)| (o `lgamma` do C; o MATLAB só aceita x ≥ 0 e isso é imposto pelo runtime do EEVL Scripts, não pelo core), sem estouro para x grande (Stirling), com erro absoluto da ordem de 1e-15; `gammaln(1) = gammaln(2) = 0`, polos dão `Infinity`.
`beta(z, w)` e `betaln(z, w)` para z, w ≥ 0 (negativo e NaN dão `NaN`; `beta(0, w) = Infinity`); `beta` usa o quociente de gamas quando z + w ≤ 170 e `exp(betaln)` acima disso; `betaln` é `gammaln(z) + gammaln(w) − gammaln(z + w)` (perde dígitos relativos se o resultado for próximo de 0).
`factorial(n)` (inteiro ≥ 0; até 170 é o fatorial arredondado corretamente; acima, `Infinity`; outros valores, `NaN`) e `nchoosek(n, k)` (inteiros com 0 ≤ k ≤ n; aritmética exata em BigInt e um só arredondamento, portanto exato até 2^53; resultado acima do double dá `Infinity`; fora do domínio, `NaN`).
Referências: SciPy 1.18 (`tests/fixtures/script-stats-python.json`, gerado por `scripts/reference/gen_script_stats.py`) e identidades (`erf(erfinv(y)) = y`, `gamma(n + 1) = n!`, reflexão, recorrência), em `tests/core-special-gamma.test.mjs`. `signal.js` fornece `fft`/`ifft` (resultado complexo em objetos `{re,im}`; radix-2 e Bluestein para outros comprimentos) e `filter`/`lfilter` em forma direta II transposta, devolvendo `{y,zf}`. `random.js` fornece sequência Mulberry32 reproduzível e amostras normais Box–Muller; a sequência não tem igualdade bit a bit com o gerador NumPy.

**Referências numéricas.** As extensões `special`, `matrix`, `numeric` e `signal` são comparadas com
`tests/fixtures/core-extensions-python.json`, gerado por `scripts/reference/gen_core_extensions.py`
com NumPy 2.4.6 e SciPy 1.18.0. Aleatoriedade tem sequência própria Mulberry32; seus momentos
amostrais são comparados estatisticamente com referências NumPy, não bit a bit. Os módulos novos
também são comparados com fixtures JSON em
`tests/fixtures/core-*.json`, geradas por `scripts/reference/gen_*.py` (Python 3.10, NumPy 2.2.6,
SciPy 1.15.1, 26/11/2026) e conferidas contra o **python-control 0.10.2** real por
`scripts/reference/check_control.py` (`pip install control==0.10.2`; rode
`python3 scripts/reference/check_control.py` na raiz; sai com código 1 se algo passar de 1e-9).
Conferidos: `damp`, `margin`, `pole`, `zero`, `tf2zpk`, `ss2zpk`, `zpk2ss`, `freqresp`, `bode`,
`evalfr`, `rlocus`, `lqr/dlqr/lqe/dlqe`, `acker`, `place` (só casos de entrada única), `ctrb`, `obsv`,
`lyap`, `dlyap`, `stepinfo`, `lsim`, `impulse`, `initial` e `c2d`. Sem equivalente no control (SciPy/NumPy):
`residue*`, `invres*`, `unwrap`. Sem fixture contra o control: `minreal` e `gangof4` (testes analíticos).
`d2c` não existe no python-control: a referência é a função do autor (`scripts/reference/gen_d2c.py`),
validada por `c2d(d2c(sys)) = sys` (ZOH) e pela FT do protótipo (Tustin), e conferida de novo contra `ct.c2d`.
`fsolve` é comparado com `scipy.optimize.root` (`scripts/reference/gen_solvers.py`), inclusive um fluxo de
potência de 2 barras com Jacobiano analítico; o Gauss–Seidel/SOR é comparado varredura a varredura com um
laço NumPy em Ax = b; `numjac` é conferido contra o Jacobiano analítico de cada problema.
`eig`/`eigvals` são comparados com `scipy.linalg.eig`/`eigh` (`scripts/reference/gen_eig.py`: 27 matrizes, incluindo
defeituosas, repetidas, mal escaladas e simétricas) e por propriedades (A·V = V·D, Σλ = tr A, Πλ = det A, n até 30).
Convenções que diferem do control de propósito: `lsim` contínuo usa ZOH (o control interpola a entrada
linearmente, FOH; coincide com `scipy.signal.lsim(interp=True)`); `impulse` discreto usa delta de
Kronecker (o control usa impulso de área unitária, `u[0] = 1/dt`); em `stepinfo`, `settlingMin/Max` seguem
o control (mínimo e máximo de y a partir do fim da subida, limitados por yfinal). `margin` avalia L
diretamente e não reutiliza `control.margins`. Desde 19/12/2026, `control.makeFR` soma ∓2π
após cada ponto em que o atan2 de um fator saltava (raízes no semiplano direito com Im > 0;
no discreto, fora da região à esquerda do ponto do círculo na mesma altura), tornando a fase
contínua; sem esses pontos o resultado é idêntico ao original. Com isso `control.margins` deixou
de acusar cruzamentos de fase espúrios e concorda com `margin` (teste aleatório com 300
sistemas em core-control; o método do original divergia em cerca de 64% deles). O original
fornecido do SISO permanece intacto.

Diferenças deliberadas: `logspace(a,b,1)` devolve `[10^b]` (o SISO devolve NaN);
`mean`/`std` de vetor vazio lançam erro (MATLAB devolve NaN); `dcgain` devolve ±Infinity
ou NaN conforme o sinal do numerador em s=0; `complex.fromPolar` usa **radianos**, ao passo
que `cx.fromPolar` de nodal-analysis-ac usa graus. Ainda **não extraídos** para o núcleo: closedLoopSS,
simulate (em `simulators/control-systems/siso/model.js`), computeLocus e stepResponse (em `app.js`,
acoplados ao estado/UI do SISO). Testes:
tests/core-*.test.mjs. Comparações analíticas e de regressão não validam o SISO
cientificamente (classificação continua experimental).

## Codificação de fonte: assets/js/core/source-coding.js

Algoritmos gerais de compressão sem perdas, sem DOM. Símbolos são índices inteiros `0..K−1`;
o chamador mapeia seu alfabeto (caracteres, blocos). Entradas inválidas lançam TypeError/RangeError.

- `entropy(weights)` → entropia em bits de pesos não negativos (normalizados internamente; $0\log 0 = 0$).
- `kraftSum(lengths)` → $\sum 2^{-l_i}$; `averageLength(weights, lengths)` → $\sum p_i l_i$.
- `huffmanCode(weights, {maxSymbols=65536})` → `{codewords, lengths, nodes, root, merges}`. Pesos estritamente positivos;
  desempate determinístico por (peso, ordem de criação), primeiro nó retirado recebe `0`. `nodes` lista folhas e nós internos
  `{id, weight, symbol|null, children:[zero, one]|null}`. Com `K = 1`, palavra `'0'`.
- `prefixEncode(sequence, codewords)` → cadeia de `'0'`/`'1'`; `prefixDecode(bits, codewords)` → índices. Ambos verificam a
  propriedade de prefixo; bits que terminam no meio de uma palavra lançam RangeError.
- `quantizeFrequencies(weights, total=65536)` → frequências inteiras com soma `total` (maior resto; peso positivo ⇒ ≥ 1).
- `arithmeticEncode(sequence, frequencies)` → `{bits, bitLength, idealBits}`; `arithmeticDecode(bits, frequencies, length)`.
  Codificador inteiro de 32 bits de Witten–Neal–Cleary, modelo estático, soma das frequências em $[1, 2^{30}]$;
  $B \le$ `idealBits` $+ 2$. Símbolo com frequência nula lança RangeError.
- `arithmeticIntervalTrace(sequence, frequencies, steps=8)` → traço didático em ponto flutuante (`steps ≤ 40`) com
  `{symbol, low, high, boundaries, nextLow, nextHigh, informationBits}` por passo.

Testes: `tests/source-coding.test.mjs`. Detalhes em [ENTROPY-CODING.md](ENTROPY-CODING.md).

## Codificação de entropia: simulators/digital-communications/entropy-coding/model.js

`MODES`, `bounds`, `presets` (`dyadic`, `skewed`, `text`, `uniform`), `defaults`, `validate(input)`, `sampleSource(p, length, seed)`,
`textAlphabet(text)`, `extensionLengths(p, maxOrder=4, maxAlphabet=4096)` e `simulate(input=defaults)`. Entradas:
`{mode:'text', text}` (1 a 2000 caracteres) ou `{mode:'memoryless', symbols, probabilities, length, seed}` (1 a 8 símbolos,
probabilidades positivas normalizadas, `length` inteiro em [10, 5000], `seed` inteiro em [1, 2147483647]). `simulate` devolve
alfabeto com contagens, probabilidades, informação e palavras-código; entropia (e entropia empírica); métricas, bits e
verificação de ida e volta de Huffman e aritmética; totais; prévia do fluxo; traço do intervalo e extensão em blocos. Erros:
`RangeError` com `code` (`MODE`, `TEXT_EMPTY`, `TEXT_TOO_LONG`, `SYMBOL_COUNT`, `SYMBOL_INVALID`, `PROBABILITY_INVALID`,
`LENGTH_RANGE`, `SEED_RANGE`). Testes: `tests/entropy-coding.test.mjs`.

## Streaming adaptativo: assets/js/core/adaptive-streaming.js

Simulação por segmentos de um player HTTP adaptativo, sem DOM. Bitrates e vazão em kbit/s, tamanhos em kbit, tempos e buffer em s.

- Trilha `{dt, values}` constante por partes (último valor mantido após o fim): `checkTrace`, `throughputAt(trace, t)`,
  `downloadTime(trace, start, kbits)` (integração exata).
- `harmonicMean(samples, window=5)`, `highestBelow(ladder, rate)`.
- Regras `{id, choose(state)}` com `state = {ladder, buffer, bufferMax, previous, throughputs, segmentDuration, time, index}`:
  `throughputRule({window=5, safety=0.9})`, `bbaRule({reservoirFraction=0.2, cushionFraction=0.6})` (BBA-0 com histerese,
  mapa em `bbaRateMap`), `bolaRule()` (BOLA-BASIC; `bolaParameters(ladder, bufferTarget, bufferMin)` e `bolaChoose`).
- `simulateSession({ladder, segmentDuration, segments, bufferMax ≥ 2τ, trace, rule, startupBuffer=τ, latency=0})` → registros por
  segmento, bitrates, curva do buffer `[t, B]`, intervalos de travamento e de espera, atraso inicial, tempo e eventos de
  travamento, bitrate médio, trocas, fim do download e da reprodução.
- `qoeLinear(session, {lambda=1, mu, muStartup})` → componentes do QoE linear (q em Mbit/s; μ padrão = maior bitrate em Mbit/s).

Testes: `tests/adaptive-streaming.test.mjs`. Detalhes em [ADAPTIVE-STREAMING.md](ADAPTIVE-STREAMING.md).

## Streaming adaptativo: simulators/digital-communications/adaptive-streaming/model.js

`TRACES` (`constant`, `drop`, `oscillating`, `mobile`), `LADDERS` (`typical`, `gapped`, `fine`), `RULES`, `SEGMENT_DURATIONS`,
`bounds`, `presets`, `defaults`, `validate(input)`, `makeTrace(kind, meanMbps, seed, seconds)` e `simulate(input)`, que executa as
três regras sobre a mesma trilha e devolve sessões com QoE, horizonte e vazão média. Erros: `RangeError` com `code` (`TRACE`,
`MEAN`, `LADDER`, `SEGMENT`, `BUFFER`, `DURATION`, `SEED`).
## Codificação por transformada: assets/js/core/transform-coding.js

Blocos 8×8 em vetores de 64 elementos por linhas (`índice = 8·linha + coluna`), sem DOM.

- `DCT_MATRIX` (matriz ortonormal $\mathbf{A}$ da DCT-II), `dct8x8(block)` → $\mathbf{A}\mathbf{x}\mathbf{A}^\mathsf{T}$,
  `idct8x8(coefficients)` → $\mathbf{A}^\mathsf{T}\mathbf{X}\mathbf{A}$, `dctBasis(u, v)` → imagem de base 8×8. O deslocamento de nível
  (−128) é responsabilidade do chamador.
- `ZIGZAG`: `ZIGZAG[k]` é o índice por linhas do k-ésimo coeficiente (Figura 5 da ITU-T T.81).
- `JPEG_LUMINANCE_TABLE` (Anexo K, Tabela K.1) e `scaleQuantizationTable(quality, base)` com $Q$ inteiro em [1, 100] (convenção IJG,
  resultado em [1, 255]).
- `quantizeBlock(X, table)` → `Int32Array` com `round(X/Δ)`; `dequantizeBlock(levels, table)` → `Float64Array`.
- `sizeCategory(v)` → bits de |v| (0 para 0). `blockSymbols(levels, previousDc=0)` → `{dc:{difference,size}, ac:[{run,size,value,symbol}],
  eob, amplitudeBits}` com símbolos `16·run + size`, ZRL `0xF0` e EOB `0x00`.
- `imageDistortion(reference, test, peak=255)` → `{mse, psnr}` (PSNR infinito para MSE nulo).

Testes: `tests/transform-coding.test.mjs`. Detalhes em [IMAGE-COMPRESSION.md](IMAGE-COMPRESSION.md).

## Compressão de imagem: simulators/signal-processing/image-compression-dct/model.js

`IMAGES` (`scene`, `gradient`, `edges`, `texture`), `TABLES` (`jpeg`, `uniform`), `FLAT_TABLE`, `RD_QUALITIES`, `bounds`, `presets`,
`defaults`, `syntheticImage(name, size=256)`, `validateImage(image)`, `analyzeImage(image)` (DCT de todos os blocos, calculada
uma vez), `quantizationTable(quality, table)`, `encode(analysis, {quality, table, reconstruct=true})` → níveis, bits, bits/pixel,
razão de compressão, decomposição DC/AC/amplitudes, fração de zeros, reconstrução, MSE e PSNR; `rateDistortion(analysis, table,
qualities)`, `inspectBlock(analysis, encoded, bx, by)` e `simulate(input)`. Imagens `{width, height, pixels}` com lados em [8, 512]
e pixels em [0, 255]. Erros: `RangeError` com `code` (`QUALITY`, `TABLE`, `IMAGE`, `IMAGE_SIZE`, `IMAGE_DATA`, `BLOCK`).
Testes: `tests/image-compression-dct.test.mjs`.

## Legados encapsulados

### Arquivos de configuração (piloto)

`assets/js/project-files.js` exporta `encodeProject(application, data)`,
`decodeProject(text, application, validate)` e `saveProject(text, filename, handle?)`.
O JSON contém `application`, `kind: "configuration"`, `schemaVersion: 1` e `data`.
O leitor rejeita versões e aplicativos incompatíveis, JSON inválido, arquivos acima
de 2 MB e dados rejeitados pelo validador do aplicativo. Ele não executa código.
`saveProject` usa o seletor de arquivo quando disponível e, nos demais navegadores,
inicia um download; não pode confirmar que o usuário preservou o arquivo baixado.
Os aplicativos de busca de mínimo e de curvas fotovoltaicas são consumidores. Abertura, gravação e aviso
de alterações estão disponíveis nele. `assets/js/project-sessions.js` fornece
`createSessionStore(indexedDB, name?)` com métodos assíncronos `read`, `write` e
`remove`; cada snapshot é JSON validado pelo aplicativo. No piloto, alterações válidas
são armazenadas localmente após 400 ms e podem ser recuperadas ou descartadas ao abrir;
a cópia recuperada continua não salva. Campos inválidos preservam a última cópia válida.
No aplicativo fotovoltaico, o JSON guarda modelo, módulo selecionado ou personalizado,
dados de catálogo, condições de operação e arranjo. Parâmetros derivados e curvas são
recalculados ao abrir. `assets/js/project-controls.js` fornece os controles reutilizáveis
para aplicativos que implementem captura, validação e restauração dos próprios dados.
A recuperação depende do IndexedDB e pode ser apagada pelo navegador; não substitui
exportação. Cada aba grava uma cópia independente; a lista permite escolher e descartar
cópias, inclusive as da versão anterior. Recuperar cria uma nova cópia sem apagar a
selecionada, pois ela pode pertencer a outra aba ainda aberta. Cópias antigas devem ser
descartadas explicitamente. No fotovoltaico, arquivos abertos ou salvos com File System
Access API podem aparecer nos recentes; sua permissão é consultada novamente antes de
abrir, e entradas podem ser removidas sem apagar o arquivo. Upload/download convencional
não fornece uma referência reabrível e não entra na lista. A disponibilidade depende do
navegador e do armazenamento local; pasta e ZIP ainda não foram implementados. Nenhum
arquivo é enviado ao GitHub.

Buck, DAB, amp-ops e Buck PID não exportam módulos numéricos públicos. O SISO tem um modelo
específico em `simulators/control-systems/siso/model.js` e a API `window.siso` ([SISO.md](SISO.md#api)), não uma API geral. Funções
com nomes conhecidos no HTML não são imports de uma API geral. Inventário, assinatura
e estratégia de extração em [SISO.md](SISO.md). Modelos, convenções e testes de cada
aplicativo ficam em seus relatórios, sem promessa de compatibilidade MATLAB completa.


### Otimização e ajuste de curvas

`optimize.js` oferece `minimize(fun, x0, options)`, `leastSquares(fun, x0, options)` e `curveFit(model, xdata, ydata, p0, options)`. Todos trabalham com vetores reais e aceitam `maxIter` (padrão 500) e `tol` (padrão 1e-8). Retornam `success`, `status`, `iterations` e `evaluations`, além dos resultados; confira a convergência antes de usar a solução.

- `minimize`: BFGS com busca de passo por condições fortes de Wolfe; `options.gradient` fornece gradiente analítico, ou usa diferenças centrais. `maxEval` limita chamadas da função, incluindo diferenciação numérica; `c1` e `c2` configuram as condições de Wolfe e `history: true` registra iterados aceitos, avaliações acumuladas, direção e tamanho do passo usado para chegar a cada ponto. Retorna `x`, `fun`, `gradient`, `hessInv`, `evaluations`, `gradientEvaluations` e, opcionalmente, `history`. `status` distingue convergência, limite de iterações ou avaliações e falha de busca. Se o orçamento acabar antes do primeiro gradiente completo, `gradient` é `null`.
- `leastSquares`: minimiza metade da soma dos quadrados dos resíduos usando Gauss?Newton amortecido; aceita `options.jacobian` ou usa diferenças centrais. Retorna `x`, `fun` (resíduos), `cost` e `jac`.
- `curveFit`: modelo `model(x, params)`, dados e estimativa inicial; retorna os campos de `leastSquares`, `params` e `covariance` estimada a partir de resíduos quando há graus de liberdade e posto completo; caso contrário, `covariance` é `null`.

Estas rotinas não oferecem limites, restrições, pesos, perdas robustas nem equivalência completa de opções com SciPy. A convergência depende do ponto inicial e do condicionamento. Referências SciPy estão em `tests/fixtures/optimize-scipy.json`, geradas por `scripts/reference/gen_optimize.py`.


### Conversões de coordenadas

`coordinates.js` fornece `cart2pol(x,y[,z])`, `pol2cart(theta,r[,z])`, `cart2sph(x,y,z)`, `sph2cart(theta,phi,r)`, `deg2rad(x)` e `rad2deg(x)`. As funções de coordenadas retornam um array com as saídas na ordem do Octave: por exemplo, `const [theta,r] = cart2pol(x,y)`. Ângulos são em radianos; `phi` é a elevação medida a partir do plano XY. As funções aceitam escalares, arrays e `Float64Array`, propagando escalares sobre arrays de formato igual; as conversões também aceitam uma matriz cujas linhas são pontos. Em JavaScript as múltiplas saídas são sempre retornadas juntas, diferentemente da seleção de saídas do Octave.


`interp2(x,y,z,xq,yq)` faz interpolação bilinear em grade retangular: `z[j][i]` corresponde a `(x[i], y[j])`. Eixos devem ser estritamente crescentes ou decrescentes; consultas podem ser escalares ou arrays de mesmo formato, com expansão de escalar. Fora da grade, cada coordenada é limitada à borda mais próxima; `NaN` retorna `NaN`. `interp1` também satura consultas nos extremos. Esta API cobre a forma com vetores de eixos e consultas explícitas; não implementa as demais assinaturas, métodos ou extrapolação do Octave.


`rounding.js` segue as convenções do Octave: `round` arredonda empates para longe de zero; `floor` para menos infinito; `ceil` para mais infinito; `fix` para zero. Complexos `{re,im}` são arredondados por componente. Arrays e `Float64Array` são retornados como arrays JavaScript.


### Quantização uniforme

`quantize(input, {min, max, levels | bits, rounding})` limita a entrada a `[min,max]` e usa níveis uniformes que incluem os dois extremos. Informe exatamente um entre `levels` (inteiro seguro ≥ 2) e `bits` (inteiro de 1 a 52; `levels = 2**bits`). `rounding` é `nearest` (padrão, empate para o nível superior), `floor` ou `ceil`. Retorna `{values, indices, error, step, levels}`; `error = values - input` inclui erro por saturação. Escalares, arrays e `Float64Array` reais finitos são aceitos, preservando o formato em arrays JavaScript; índices são base zero.

Para `min=0`, `max=5`, `bits=8`, o passo é `5/255` V e os níveis incluem 0 e 5 V. Isso representa um quantizador ideal com extremos inclusos; ADCs podem usar outros limiares e uma convenção de LSB `5/256` V. Faixas simétricas com número par de níveis não incluem zero exato.

- **Polimento do EEVL Spice.** `routeOrthogonal`: pontuação por curvas e depois comprimento; o terminal de partida só exige que o primeiro segmento siga `startDir` (≥ uma grade). Para pinos que se encaram (`endDir = -startDir`, ex.: terra abaixo da fonte) a chegada não é forçada, o que dá um L em vez de um Z; nos demais casos a chegada segue `endDir`. `orthogonalizeTraceWithLeads(pontos, {grid, start, end, startDir, endDir, lead})` dá o mesmo terminal ao traço à mão livre (sem curva extra quando o traço já sai no eixo; `null` se dobrar sobre si). Rótulos de rede: inserção contínua, cada rótulo recebe o último nome usado (o primeiro, o primeiro `N<k>` livre), o inspetor mostra o rótulo sem roubar o foco (inserção única ainda abre o inspetor com o nome focado); "mostrar nome/valor" não existe para rótulos porque ocultar o nome o tornaria sem sentido. Inspetor: `refresh()` reconstrói o formulário em qualquer mudança do documento que afete o componente (inclusive desfazer/refazer com o foco dentro), restaurando o campo focado e o cursor e mantendo edições não aplicadas de campos cujo valor não mudou. Ferramenta de seleção: clicar num pino ou numa ponta livre de fio inicia o fio (clique-clique; arrastar traça).

## Exportação gráfica compartilhada (assets/js/graphics)

`image-export.js`: `svgToPng(svg,{width,height,dpi,background})` recebe SVG autossuficiente e dimensões em pixels CSS (96 por polegada); devolve Blob PNG com pHYs e limite de pixels. `svgDataUrl`, `decodeSvgDataUrl`, `pngDimensions`, `pngWithDpi` e `blobDataUrl` apoiam os consumidores. EEVL Scripts e AI Connection usam a mesma conversão PNG.

`latex-svg.js`: `renderLatexSvg(latex,{fontSize,displayMode,color,document})` devolve Promise de {svg,width,height,baseline}; `appendLatexSvg(svgElement,latex,{x,y,anchor,rotation,...options})` insere equação vetorial ancorada na linha de base, em coordenadas do SVG. KaTeX 0.16.22 local calcula o layout; contornos TrueType dos TTF existentes são convertidos em paths, e regras e SVGs extensíveis são reproduzidos. Sem foreignObject, imagem raster ou fontes externas na equação exportada. trust:false; erros de sintaxe e fontes sem contorno suportado são explícitos. O leitor TrueType é restrito a glyf/loca/cmap dos arquivos locais, não é engine de fontes geral; texto com shaping complexo, estilos CSS arbitrários, fidelidade tipográfica completa e outros navegadores ainda exigem validação. Não altera a linguagem nem adiciona anotações de figura nesta etapa. Para consumidor offline, declarar assets/vendor/katex/ (ou inventário equivalente dos TTF, CSS e módulos). Teste: node scripts/check-worker-browser.mjs --math-export.

## Infraestrutura de figuras científicas

Módulos independentes de aplicativo em `assets/js/graphics/` e `assets/js/math-notation/`. `identifierLatex(name,shape,{latex})` e `createNotationRegistry`: escalar/vetor itálico, duas dimensões não unitárias ou mais negrito romano para letras latinas, associação explícita prevalece. Não inferem significado físico. Gregas minúsculas em matrizes ainda precisam de validação de fonte upright bold no KaTeX. `splitMathText`, `mathTextLatex`, `appendMathText`: plain/latex/mixed com delimitadores $...$, escape de texto; erros explícitos. `coordinateTransform`: pixel SVG, figura/eixos normalizados com origem inferior esquerda, dados cartesianos lineares/log e reversos; frame fornecido pelo consumidor. `normalizeFigureAnnotations` e `renderFigureAnnotations`: objetos permanentes com id, pontos, estilo e rotação, sem alterar a transparência do apresentador. `createFigureEditor`: seleção por id, CRUD, transações de transformação em pixels, escala/rotação, cancelamento e histórico limitado; interface DOM, hit testing e gestos de ponteiro ficam a cargo do consumidor. `resolveFigureStyle`, `seriesAppearance`, `figureSize`, `plotlyStyle`: estilos compostos em ordem, overrides validados, mm/pt/DPI, adaptador parcial Plotly. SciencePlots MIT original selecionado em assets/vendor/scienceplots, com proveniência. IEEE double, thesis, presentation, monochrome são extensões EEVL, sem certificação editorial. `exportScientificFigure`: recebe SVG confiável já desenhado no frame, compõe anotações e exporta SVG físico ou PNG via exportador compartilhado. Não realiza relayout automático, nem converte texto comum já existente no SVG em contornos; o consumidor deve desenhar com dimensões adequadas. Não oferece PDF/EPS, suporte 3D, editor de UI nem comandos EEVL Scripts nesta entrega. Para offline, o consumidor deve incluir KaTeX e TTF locais conforme contrato anterior. Testes unitários e Chromium previstos; comparação visual completa ainda pendente.
# Equações dos laboratórios de transistores

`assets/js/circuits/transistor-lab-model.js` fornece `bjtLabEval(vbe, vbc, options)`
e `fetLabEval(vgs, vds, options)`, com tensões em V, correntes em A e temperatura
em °C. O parâmetro `k` do FET é expresso em A/V². A avaliação retorna correntes e
derivadas analíticas; a corrente do emissor do BJT segue a convenção de entrada no
terminal. O modelo FET do laboratório retorna corrente zero para tensão dreno-fonte
negativa no referencial do canal. As equações reproduzem os limites e aproximações
dos laboratórios, não um modelo SPICE geral. Estas funções ainda não estão conectadas
ao código original dos laboratórios. Os modelos BJT e FET estão integrados ao
ponto de operação, varredura CC, AC e transiente como `EEVLLAB=1` no cartão
`.model`. AC lineariza as equações e o transiente não inclui armazenamento de carga.
Essa extensão não é SPICE padrão. O editor ainda não transfere parâmetros aos
laboratórios.
# Guias de área de figura do Canvas

`assets/js/editor/view/figure-guide-geometry.js` expõe `FIGURE_PRESETS`, `UNITS_PER_MM`, `figureBox` e `rulerStep` para guias de publicação; a escala é de 96 unidades por polegada, com dimensões de 1 a 2000 mm na interface. `mountFigureGuide({view, getLang, getName, onError})` em `assets/js/editor/view/figure-guide.js` monta uma sobreposição removível com múltiplas áreas; a vista oferece `svg`, `getViewBox()`, `setViewBox()` e `addContextMenuProvider()`. `getGridSize()` é opcional e define o encaixe da origem (padrão: 10 unidades). O provedor recebe tipo do alvo, ponto em coordenadas do Canvas e seleção, e retorna itens com ação, estado marcado ou submenu; o registro retorna uma função para removê-lo. A montagem das guias retorna `refreshLabels()` e `destroy()`. A sobreposição não integra o documento ou o arquivo exportado. `exportCanvas(view, {area:{x,y,w,h}, format, dpi, name, onClipped})` recorta e apara o conteúdo visível da área e chama `onClipped` após salvar quando detecta conteúdo atravessando a borda; SVG registra dimensões em mm e PNG usa DPI para pixels e metadados. O recorte e a detecção de corte são estimados por amostragem transparente limitada; dimensões e limites estão descritos em [VISUAL-EDITOR.md](VISUAL-EDITOR.md).

`mountFigureGuide` também oferece `capture()` e `restore(snapshot)` para guardar as guias por aba, sem incluí-las no documento. `createDocTabs` aceita `captureAux`/`restoreAux`, mantém o handle de arquivo por aba e oferece `duplicate()` com cópia independente e sem handle. `saveCanvasProject` usa `saveProject` com seletor de arquivos quando disponível e download como alternativa; uma revisão impede marcar como salvas alterações feitas durante a gravação.

`insertCanvasImage(view, file, lang, options)` valida e decodifica uma imagem local antes de chamar `view.addImage`. O canvas compartilhado usa o evento `paste` para priorizar imagens da área de transferência e preserva a colagem interna de componentes e a edição de campos de texto. A inserção é descartada se a aba de origem deixar de ser a ativa antes do término da leitura.

`createDocTabs` oferece `move(id, delta)`, `closeOthers(id)` e `setTabActions(...)` para o menu contextual compartilhado; as ações de arquivo são fornecidas pelo aplicativo hospedeiro. O fechamento múltiplo aguarda a decisão de cada aba modificada e para em caso de cancelamento ou falha no salvamento.

`simulation-types.js` fornece `formatSimulationSummary(state)` e `mountSimulationSummary(play, {root, read})` para apresentar o resumo da análise com dados fornecidos pelo aplicativo; a unidade de uma varredura genérica só é mostrada quando o hospedeiro a conhece. Em análise transiente, se o hospedeiro informar `dt` (passo fixo) o resumo vira `t: dt → fim` e, com `resolution` (ver `formatEventResolution`, por exemplo `dt/64` ou `dt/64–256` no modo automático), ganha uma segunda linha; `read()` pode devolver `title` para o tooltip. `formatCompactQuantity` apresenta `1e-6` como `1 μs`. Sem `dt`, o resumo continua `t ≤ fim`. O resumo fica oculto no celular. O Circuit Editor (SPICE) usa a mesma linha `t: passo de saída → fim` (passo vazio = tempo total/500), sem linha de eventos; seu passo interno é adaptativo.

O domínio analógico distingue `parseEngineeringNumber`/`formatEngineeringNumber` para a interface (`M` mega, `m` mili, `u`/`μ` micro) de `parseSpiceNumber`/`formatSpiceNumber` para arquivos SPICE (`M` e `m` mili, `meg` mega). `formatEngineeringQuantity` apenas apresenta o número e a unidade separados; não converte valores nem substitui o analisador de netlist.

O componente também mantém os controles de nova aba e de lista fora da faixa rolável. A lista aparece apenas quando as abas não cabem e identifica a aba ativa e as modificadas; ao selecionar uma aba, a faixa a coloca à vista. O cálculo é atualizado quando a barra muda de tamanho.

`parseEngineeringQuantity` interpreta um escalar com prefixo SI e unidade esperada opcionais, como `1 MHz` ou `0.1 s`; unidades incompatíveis são rejeitadas. Essa função não interpreta netlists SPICE.

## Arquivos abertos por link: assets/js/remote-file.js

`parseLink(texto)` valida o endereço e o converte para o do conteúdo; `fetchLinkedText(link, {max})` baixa o texto com limite, sem credenciais, e confere `#sha256=`;
`pageLink(página, parâmetro)` lê o link do endereço da página; `linkSource(url)` diz de quem é, `linkRevision(url)` se o endereço aponta um
*commit* ou pode mudar, e `shareLink(página, url, {sha256})` monta o endereço que `pageLink` lê. Falhas são `LinkError`, com `kind` e `params`. Uso em
[FAST-SIM.md](FAST-SIM.md), «Abrir por link», e em [EVLIB.md](EVLIB.md). As origens têm de estar no `connect-src` da página.

## Bibliotecas de componentes: assets/js/component-library/

Contrato, limites e testes em [EVLIB.md](EVLIB.md). `parseLibrary(text, {lang})` devolve `{ok, library, errors}`, com a linha de cada erro; `printLibrary(library)`
escreve o arquivo. `putComponent`, `renameComponent`, `moveComponent` e `removeComponent` devolvem uma biblioteca nova. `componentHash(text)` identifica o conteúdo de um
componente. `createLibraryStore()` guarda no IndexedDB e `createLibraryCatalog({store})` junta as duas coisas. No FastSim (`assets/js/fastsim/component-library.js`):
`componentFromModel(model, key, {name, title, view})`, `readComponent(text)` e `placeComponent(submodels, component, provenance)`.

No EEVL Spice (`assets/js/circuits/component-library.js`): `readSpiceComponent(texto)` devolve a definição, os pinos e os parâmetros; `placeSpiceComponent(componente, {blocks, taken, origin})`,
os parâmetros do bloco `spice_subckt` que a leva; `componentFromSubckt` e `componentFromCircuit` escrevem o componente. Contrato em [EVLIB.md](EVLIB.md).

## FastSim: transformadores e referências

O contrato dos três níveis do transformador, o erro estruturado `FASTSIM_MISSING_REFERENCE` e os limites numéricos estão em [FAST-SIM.md](FAST-SIM.md#8-modelos-de-dispositivos-implementados). `assets/js/fastsim/reference.js` exporta `unreferencedRegions(elements)` → `{nodes,elements}[]` e `requireElectricalReferences(elements)` (lança o erro com `code` e `regions`). Operam sobre elementos elétricos expandidos, sem DOM. Não adicionam componentes nem modificam o modelo. A geometria de bobina `transformerWindingPath(a,b,width=60)` em `assets/js/editor/transformer-symbol.js` é compartilhada por Spice e FastSim; preserva os terminais fornecidos pelo descritor.
