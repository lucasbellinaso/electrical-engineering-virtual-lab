# EEVL Lecture — plano de implementação

**Coautores do EEVL Lecture** — Lucas Bellinaso e Bruno Boessio Vizzotto.

O professor e a IA editam o mesmo arquivo HTML. O aluno abre esse arquivo diretamente
no navegador para estudar e realizar atividades. O editor visual e o Modo do Apresentador
ficam no Lecture. As seções 7.5 e 7.6 detalham esse fluxo e os critérios de validação.

**Estado de planejamento.** Este documento orienta as próximas PRs. Consulte a
[investigação técnica](EEVL-LECTURE-RESEARCH.md) para a auditoria do Reveal.js,
a comparação de ferramentas, os experimentos e suas limitações.

A diretriz arquitetural geral está em
[ARCHITECTURE.md](../ARCHITECTURE.md#composição-e-incorporação-de-aplicativos); o resumo do
produto, em [ROADMAP.md](../ROADMAP.md#eevl-lecture-experimental-editor-em-desenvolvimento).

## 0. Como ler este documento

Cada afirmação relevante tem um rótulo:

- **[Verificado]** — conferido no código-fonte, no pacote publicado ou num experimento
  descrito na investigação técnica, ou lido no repositório do EEVL.
- **[Hipótese]** — plausível pelo que se leu, mas não demonstrada.
- **[Proposta]** — decisão sugerida por este documento, ainda sujeita à aprovação do autor.
- **[Pendente]** — depende de experimentação futura ou de decisão do autor.

## 1. Decisões de arquitetura

**Decisão de arquitetura (21/12/2026)** — O EEVL desenvolverá
um motor leve de apresentação em HTML, CSS e JavaScript e reutilizará a infraestrutura
do editor visual e do Modo Apresentador. O Reveal.js fica como referência funcional,
sem cópia de código, adaptador, instalação ou dependência nas aulas distribuídas.

A decisão vale para o núcleo de apresentação. Manter bibliotecas especializadas já
usadas pelo EEVL, como KaTeX para equações e CodeMirror para edição de código,
carregando-as apenas quando necessárias. O HTML continua sendo o documento da aula.

O primeiro incremento prioriza leitura, navegação acessível e escala. Transições
avançadas e efeitos ficam para depois da validação das sessões e dos controles interativos.

**Editor de equações:** o professor deve poder escrever equações de forma visual, sem saber
LaTeX, e editar o LaTeX quando quiser. O MathLive (MIT) foi estudado (seção 7.2 da investigação técnica): funciona e
preserva o LaTeX, mas **não renderiza sob a CSP atual do EEVL**. **Decisão do autor
(19/12/2026): construir um editor próprio sobre o KaTeX/SVG do EEVL**, reaproveitando de outros
projetos o que for bom (ideias e, após auditoria de licença, código MIT) e usando-os para
validar o resultado. A CSP não é relaxada.

**Decisões que dependem do autor:** seção 12.1.

## 2. Primeira aula de referência

Começar com os três slides da aula de Bruno Boessio Vizzotto (seção 11). O professor
edita a tabela, uma IA modifica a pergunta no HTML e o aluno abre o arquivo salvo
no navegador. A reabertura no Lecture deve preservar ambas as edições. Esse fluxo
orienta L1–L3. A correção interativa entra em L11.

## 3. O que verificar antes da implementação

Em L0, identificar os módulos do editor que funcionam com texto e imagem sem exigir
um circuito. Testar foco, escala, navegação e continuidade de sessão conforme 6.4.
Registrar separadamente o comportamento local e o comportamento com servidor.
Os [experimentos anteriores](EEVL-LECTURE-RESEARCH.md) avaliaram protótipos e
bibliotecas específicas. Repetir as verificações relevantes com o motor próprio.

O [primeiro ensaio L0](EEVL-LECTURE-L0.md) registra a abertura da aula de referência
em arquivo local e via HTTP, a sessão mínima em Worker e os candidatos a reuso no editor.

O [editor visual inicial do L2](EEVL-LECTURE-L2.md) usa o formato nativo nas aulas de Sistemas
de Arquivos Distribuídos e Circuito RC, com salvamento e reabertura do HTML.

Os [temas do L2b](EEVL-LECTURE-L2B.md) usam atributos na marcação da aula e do slide, com padrões
pessoais e do professor no navegador.

O [motor de apresentação do L3](EEVL-LECTURE-L3.md) vai incorporado ao HTML salvo e atende aos
critérios da seção 6.4 com sessões simuladas, em Chrome.

O [L4](EEVL-LECTURE-L4.md) traz texto formatado, equações, links, formas, setas e imagens SVG. O
[L4c](EEVL-LECTURE-L4C.md) acrescenta o recorte não destrutivo de imagens.

A [interface do editor](EEVL-LECTURE-UI.md) segue a barra de ícones dos demais aplicativos e permite
apresentar e editar no próprio slide.

Toda aula também abre em [modo leitura](EEVL-LECTURE-READING.md), em texto corrido, com um texto
próprio por slide e a escolha do que é só para a fala.

O [guia para IA](EEVL-LECTURE-AI.md) ensina um assistente externo a escrever ou converter uma aula neste formato. O
editor o copia, com o catálogo de aplicativos, e [confere](EEVL-LECTURE-UI.md#conferir-aula) o que a aula pronta tem a corrigir. A integração prevista no L12 continua pendente.

A [primeira parte do L1b](EEVL-LECTURE-L1B.md) converte HTML de fora da convenção, com relatório. Os
blocos opacos dependem da decisão 17 da seção 12.1.

O [L5](EEVL-LECTURE-L5.md) insere no slide os aplicativos do catálogo. Três deles oferecem o
[modo compacto](LESSON-VIEW.md), por partes e no idioma da aula; os demais aparecem com a página inteira.
Conteúdo externo entra como link. Na impressão, o próprio navegador mostra o estado do aplicativo aberto. O instantâneo nas miniaturas e a
sessão compartilhada continuam pendentes.

## 4. Inventário da infraestrutura existente do EEVL

Estado conferido no repositório em 19/12/2026. "Reutilizável" significa que existe e é
independente de um aplicativo; "extração" significa que existe, mas está acoplado a um
aplicativo ou editor e exige extração gradual com regressão; "novo" significa que não existe.

| Capacidade | Onde está | Situação para o Lecture |
|---|---|---|
| Canvas/editor visual | `assets/js/editor/` (núcleo agnóstico de domínio, documento versionado, comandos, vista SVG com zoom/pan por `viewBox`), [VISUAL-EDITOR.md](VISUAL-EDITOR.md) | **Extração.** É um editor de grafo de componentes com portas e fios, usado por EEVL Spice e FastSim; o *documento* de slides não é um grafo de portas. Reutilizar ideias e módulos de baixo nível, não o documento. |
| Geometria, seleção, mover, girar, redimensionar | `assets/js/editor/view/geometry.js` (snap, `viewBox`, hit-test, marquee), `interaction.js`, `artwork-resize.js`, `commands.js` | **Extração.** Funções de geometria são reutilizáveis; os gestos estão ligados à vista do circuito. |
| Agrupar, alinhar, distribuir, ordem de sobreposição | Não encontrados no código do editor (busca textual por alinhar, distribuir e ordem de sobreposição). O roadmap do Spice prevê "ordem visual" para desenhos, ainda não implementada | **Novo.** |
| Desenhos e anotações no Canvas | `assets/js/editor/drawing.js` (`pen`, `highlight`, `line`, `arrow`, `box`, `circle`, `image`, notas; limites de pontos e de imagem de 10 MB) e `assets/js/annotations/` (sessão, esquema, renderizador, vista) | **Reutilizável / extração.** Base natural para formas, setas, imagens e anotações manuscritas. |
| Inspetor de propriedades | `assets/js/editor/view/inspector.js`, esquema declarativo de parâmetros | **Extração.** Inspetor gerado de esquema; o esquema de objetos de slide seria novo. |
| Desfazer/refazer | `assets/js/editor/commands.js` (pilha com instantâneos imutáveis e agrupamento por chave), `assets/js/graphics/figure-editor.js` (histórico próprio) | **Extração.** Padrão existente e testado; o histórico do Lecture usaria o mesmo padrão sobre o documento da aula. |
| Editor de texto e de código | `assets/js/ui/code-editor.js`, CodeMirror 6 em `assets/vendor/codemirror/` (≈1,4 MB), `experiments/scripts/editor*.js` | **Reutilizável** para código. **Novo:** texto formatado (rich text) para slides; o editor atual é de código. |
| LaTeX/KaTeX | `assets/vendor/katex/` (≈1,8 MB, importado dinamicamente), `assets/js/graphics/latex-svg.js`, `math-text.js`; [UI-CONVENTIONS.md](UI-CONVENTIONS.md) | **Reutilizável para exibir.** Usar no lugar do plugin `math` do Reveal. **Não há editor visual de equações**: o EEVL só renderiza LaTeX escrito à mão (ver seção 7.2). |
| Gráficos científicos | Plotly 2.35.2 (≈4,4 MB, `assets/vendor/`), `assets/js/graphics/` (SVG cartesiano, eixos de engenharia, exportação científica e de imagem) | **Reutilizável.** A exportação em imagem serve de base para o PDF estático. |
| Modo Apresentador e anotações | `assets/js/presenter/` e `assets/js/annotations/`; [PRESENTER-MODE.md](PRESENTER-MODE.md), [PRESENTER-INTEGRATION.md](PRESENTER-INTEGRATION.md) | **Reutilizável, com limite.** A projeção é um **espelho do DOM** (`mirror.js`, `mirror-schema.js`); com Lecture a projeção teria de espelhar um palco com vários componentes ao vivo. É a maior incógnita aqui. |
| Arquivos e workspace | `assets/js/virtual-files.js`, [FILE-PROTOCOL.md](FILE-PROTOCOL.md), `project-files.js`, `project-directory*.js`, `project-recovery.js`, `project-sessions.js`, `ui/folder-panel.js`, `ui/doc-tabs.js` | **Reutilizável.** Projeto, pasta, recuperação, sessão e transporte de arquivos binários (`eevl-files/1`) cobrem a necessidade de guardar imagens, `.evlm` e scripts. |
| i18n e temas | `assets/js/i18n.js`, [I18N.md](I18N.md), tokens de tema | **Reutilizável.** Textos da interface do editor em pt-BR/en/es; o *conteúdo* da aula tem idioma próprio (decisão do autor, seção 12.1). |
| Offline | `data/offline-manifest.json`, `npm run offline:manifest`, service worker, [ARCHITECTURE.md](../ARCHITECTURE.md) | **Reutilizável.** O Lecture declara suas dependências; aulas com aplicativos incorporados dependem dos módulos desses aplicativos. |
| Comunicação programática | AI Connection ([AI-CONNECTION.md](AI-CONNECTION.md)); `assets/js/scripts-handoff.js` (entrega de código ao Scripts por `localStorage`, com prazo); `assets/js/workers/task-manager.js` ([WORKER-EXECUTION.md](WORKER-EXECUTION.md)) | **Extração.** São precedentes, não um barramento de sessões. Um canal entre quadros é **novo**. |
| Execução de código do usuário | EEVL Scripts em Worker por Blob URL, sem `eval` ([SCRIPT-STUDIO.md](SCRIPT-STUDIO.md)) | **Reutilizável.** Mantém a política: o Lecture nunca executa texto do usuário como JavaScript fora desse caminho. |
| Componentes dos aplicativos | EEVL Spice, FastSim, Scripts, SISO etc. | **Extração caso a caso.** Hoje cada um é uma página completa. O SISO foi convertido de iframe para página direta em 19/12/2026, e o Presenter usa um adaptador de página única (`createMirrorPresenter`). Nenhum dos aplicativos tem hoje um modo "somente o Canvas, sem cabeçalho" nem uma interface de montagem num contêiner. |

**Conclusão do inventário [Proposta]:** há infraestrutura suficiente para **texto de código,
LaTeX, gráficos, formas e anotações, arquivos, projetos, i18n e offline**; faltam, e são
trabalho novo, o **documento de slides**, o **palco de edição** (a seleção por
retângulo e o encaixe em grade já existem; faltam alinhar, distribuir, camadas e guias, que
são acréscimos relativamente simples sobre o Canvas compartilhado), o **texto formatado**, o **gerenciador de
sessões** e a **interface de montagem dos aplicativos**. O que for genérico (palco de edição,
gerenciador de sessões) segue a regra de AGENTS.md: módulos compartilhados com testes próprios; o
que depende do conteúdo de slides fica no pacote do Lecture. Funções de geometria e de
histórico devem ser extraídas do editor existente **com regressão**, sem duplicá-las.

## 5. Limites do motor de apresentação

O motor controla a navegação, o foco e a escala do slide. Os componentes controlam a
interação dentro de suas áreas. O gerenciador de sessões preserva o estado de execução
entre slides. A equipe mantém o suporte a teclado, toque, acessibilidade e impressão.
A [comparação das alternativas](EEVL-LECTURE-RESEARCH.md#5-comparação-das-alternativas)
registra os motivos da escolha.

## 6. Sessões compartilhadas e ciclo de vida dos slides

### 6.1 O problema

Vários quadros, em slides diferentes, devem enxergar a mesma sessão de um aplicativo
(exemplo: buck com circuito no slide 1, parâmetros no 2, gráficos no 3 e controlador no 4).
Alterar um parâmetro num quadro atualiza os demais.

### 6.2 Troca de slide

Ao navegar, preservar a sessão mesmo se o quadro sair do DOM. Usar instantâneos para
miniaturas e impressão. Encaminhar as teclas de navegação ao componente que detém o
foco antes de mudar de slide. Os [casos de conflito](EEVL-LECTURE-RESEARCH.md#6-ciclo-de-vida-e-sessões)
servem de referência para os testes.

### 6.3 Modelo proposto [Proposta]

- A **sessão** é um objeto próprio (estado + execução + resultados), mantido por um
  **gerenciador de sessões fora do DOM dos slides**. É o único dono do
  estado. Possivelmente executa em Worker, como já ocorre no FastSim e no Scripts.
- Cada quadro é uma **visualização** (vista) que se **vincula** a uma sessão, por um
  contrato de montagem do componente. O motor informa quando a vista entra ou sai do
  palco. Ao sair, suspender a atualização visual e liberar recursos da vista. Uma sessão
  compartilhada permanece disponível para outros quadros. Ao voltar, reconstruir a vista
  a partir da sessão. Encerrar a sessão ao fechar a aula ou por comando explícito.
- Nenhum quadro depende de `iframe[data-src]` para guardar estado; se algum aplicativo for
  incorporado por iframe, a sessão continua no gerenciador e o iframe apenas a exibe.
- **Estado do professor × alterações da aula:** cada sessão tem uma *linha de base* (estado
  preparado pelo professor, parte do documento) e uma *camada de alterações* (feitas durante a
  aula, em memória). **Restaurar** descarta a camada; **preservar** a exporta como um
  instantâneo à parte, nunca sobrescrevendo a linha de base sem ação explícita.
- Três níveis de interatividade por quadro: **somente visualização**, **parâmetros e
  execução**, **edição completa**; o nível é propriedade do quadro, não do aplicativo.
- **Versão simplificada [Primeira parte feita em 25/12/2026, pedido do autor]:** nos quatro aplicativos com modo compacto, o professor [define os valores, a parte inicial, os controles e a faixa do que o aluno muda](EEVL-LECTURE-L5.md#valores-e-controles). Os controles numéricos aceitam também mínimo, máximo e passo. Faltam os demais aplicativos. No nível "parâmetros e execução", o professor escolhe **quais parâmetros** o aluno pode mudar (lista de ids declarada pelo aplicativo, com limites e passo definidos pelo professor); os demais ficam fixos. Os parâmetros expostos fazem parte do documento do quadro, junto da linha de base. O aplicativo declara quais parâmetros são expostáveis (esquema do inspetor, seção 4), e o professor só escolhe entre eles; o aluno nunca edita o circuito. Ver 8.1.

### 6.4 Critérios de aceitação do motor próprio

L0 ensaia os casos com componentes mínimos. L3 verifica o motor no HTML salvo.
L5–L8 repetem os testes de sessão com os aplicativos reais.

1. Abrir localmente três slides sem rede, editor ou Reveal.js. Com JavaScript desativado,
   preservar a leitura sequencial do conteúdo estático.
2. Navegar por botões, teclado e toque. As setas dentro de código, perguntas e simuladores
   permanecem com o controle em foco. Anunciar o slide ativo e manter o foco visível.
3. Redimensionar a janela e alternar tela cheia. Conferir a posição do ponteiro e a nitidez
   de SVG, Canvas e gráficos em duas escalas e em tela estreita.
4. Alterar um parâmetro, avançar e voltar. Duas vistas da mesma sessão devem refletir o
   mesmo valor. Miniaturas e impressão usam instantâneos sem iniciar outra simulação.
5. Verificar a CSP sem relaxamentos e confirmar que o arquivo do aluno dispensa os controles
   docentes. Em L9, testar a projeção em duas telas sem duplicar o processamento.

## 7. Arquitetura futura

Camadas separadas, cada uma com contrato próprio **[Proposta]**:

```text
Documento da aula  ──(independente de qualquer motor)
      │
Editor visual  ── lê e escreve o documento por comandos (desfazer/refazer)
      │
Motor próprio  ── navegação, foco, escala e visibilidade sobre o HTML semântico
      │
Componentes incorporados  ── montam/desmontam, recebem uma sessão e um nível de interação
      │
Sessões de execução  ── gerenciador fora dos slides (Workers, estado, resultados)
      │
Persistência e exportação  ── HTML nativo (completo/leve), recursos, PDF
```

- **Documento:** descreve slides, objetos, posições, camadas, textos, referências a
  componentes e a sessões, notas, animações (revelação), nível de interação e linha de base
  das sessões. A marcação HTML preserva títulos, parágrafos, tabelas, código, equações e
  atividades. A árvore em memória é reconstruída a partir dessa marcação.
- **Reuso do Canvas em L0 e L2.** Testar seleção, transformação de coordenadas, grade,
  alinhamento, movimentação, redimensionamento e histórico de comandos com texto e imagem.
  Reutilizar módulos compatíveis de `assets/js/editor/`. Extrair apenas o que tiver uso
  comprovado nos dois editores. Manter portas, fios e topologia no editor de circuitos.
  A camada de seleção fica no editor. Evitar rasterizar o slide ou converter seu texto
  em desenho. Testar os consumidores existentes, FastSim e EEVL Spice, após cada extração.
- **Execução no navegador.** O motor aplica a navegação à marcação existente. Editor,
  prévia e apresentação usam o mesmo sistema de coordenadas do slide. O Modo Apresentador
  reutiliza a infraestrutura do EEVL para segunda tela e anotações, sem incluir essas
  ferramentas na aula do aluno.
- **Formato nativo [Decisão do autor, 21/12/2026]:** HTML (`.html`) aberto e versionado.
  A marcação dos slides é a fonte de verdade. O editor reconstrói seu modelo em memória
  a cada abertura. Usar identificadores estáveis, separar conteúdo, layout e tema e
  manter diferenças legíveis no Git. Dados específicos de um objeto, como o modelo
  de um circuito, podem usar JSON local ao objeto, sem duplicar o conteúdo dos slides.
  Documentar autoria, licença, versões e migrações. Tratar dados como dados, sem executar
  código durante a leitura. A [convenção inicial do L1](EEVL-LECTURE-FORMAT.md) especifica o subconjunto nativo e sua validação.
- **Componentes incorporados:** a interface de montagem é um **contrato do EEVL**
  (`montar(contêiner, {sessão, nível, parte})` → alça com `pausar`, `retomar`,
  `redimensionar`, `exportarEstado`, `restaurarEstado`, `destruir`; nome meramente ilustrativo).
  A tecnologia que o implementa (seção 7.1) é escolha de cada aplicativo e reversível.

### 7.1 Mecanismos de incorporação — comparação **[Hipótese, sem testes]**

Nenhum é adotado como obrigatório (ver [ARCHITECTURE.md](../ARCHITECTURE.md)).

| Mecanismo | Vantagens | Riscos |
|---|---|---|
| **iframe** (página do aplicativo em modo "embutido") | Isolamento de CSS, de identificadores DOM e de falhas; reaproveita a página existente; origem e CSP próprias | Estado se perde se o quadro for descarregado; comunicação por `postMessage` (serialização); sessão compartilhada exige que a sessão more **fora** do iframe ou num único iframe; custo de memória por quadro; incorporação **parcial** exige que o aplicativo tenha um modo de exibir só uma parte |
| **Módulo ES montado num contêiner** (`montar`) | Mesma origem e memória; sessões compartilhadas diretas; menos custo; melhor para offline e para *sessões em Worker*; tamanho e escala controláveis | Colisão de CSS e de `id`; exige disciplina de AGENTS.md/ARCHITECTURE.md (sem DOM global); mais trabalho de refatoração por aplicativo |
| **Web Components / Shadow DOM** | Encapsulamento de estilo e DOM; elemento declarativo no documento | A CSP `style-src 'self'` e a carga de folhas dentro da raiz sombra precisam ser testadas; bibliotecas que medem ou consultam o documento (Plotly, CodeMirror) podem ter atrito |
| **Sessão sem interface (Worker) + vistas leves** | A sessão independe de qualquer vista, o que resolve o estado entre slides | Só serve a aplicativos cujo núcleo já seja separável (FastSim, SISO e Scripts têm núcleo e Worker; outros, não) |

**Inclinação [Proposta]:** *sessão sem interface + vistas montadas como módulos ES*, com
iframe como solução intermediária para aplicativos ainda não refatorados. É apenas uma
inclinação para orientar a ordem de trabalho, a ser revista após L5–L7.

### 7.2 Editor visual de equações e princípio textual

**Princípio [Proposta]:** todo objeto da aula é **representado em texto estruturado** no
documento, e é editável por pessoas **e** por IAs pelo mesmo texto. Para equações isso significa
**guardar o LaTeX** (nunca imagem nem estado interno de um editor): a IA lê, escreve e valida o
LaTeX; o professor edita visualmente ou em LaTeX; a exibição usa o KaTeX/`latex-svg` do EEVL. O editor
visual é só uma interface sobre esse texto. Com isso, o contrato com a IA (AI Connection e o
formato textual da seção 7) cobre equações sem um formato à parte.

**Meta:** um editor visual tipo MathType, em que o professor escolhe frações, raízes, somatórios,
matrizes e símbolos, vê o resultado enquanto escreve e pode alternar para o LaTeX bruto.

**Decisão do autor (19/12/2026)** — desenvolver um editor próprio sobre o KaTeX/SVG do EEVL,
**reaproveitando o que for bom de outros projetos para poder validar**. Consequências
[Proposta, a detalhar na etapa L4b]:

- **A CSP atual do EEVL é mantida**; nenhuma exceção `unsafe-inline` é criada para o editor.
- **O MathLive não é dependência de execução.** Serve de referência: comportamento de edição
  (navegação por teclado, campos a preencher, estruturas como fração e raiz, seleção), mapa de
  atalhos e comandos LaTeX comuns, e como **referência de validação em desenvolvimento**: um
  corpus de equações de Engenharia Elétrica é carregado, editado e relido nos dois, e as
  divergências são analisadas. A comparação exige o MathLive só no ambiente de teste, e o
  AGENTS.md pede que ferramentas de desenvolvimento não sejam requisitos de execução.
- **Código de terceiros só com auditoria.** Antes de copiar qualquer trecho (MathLive ou outro
  MIT), seguem-se as regras de AGENTS.md: licença por arquivo, proveniência, atribuição e
  adaptador em vez de modificar o original. Sem auditoria, só ideias e comportamentos, não código.
- **Renderização única:** a edição e a exibição usam o mesmo KaTeX/`latex-svg` do EEVL, o que
  elimina as diferenças visuais entre editor e slide que seriam esperadas com o MathLive. O
  editor precisa lidar com a CSP no que desenha (SVG e CSSOM, sem atributos `style` inline).
- **Escopo inicial enxuto [Proposta]:** paleta de estruturas (fração, raiz, índices, somatório,
  integral, matrizes, símbolos gregos e operadores), campos preenchíveis, navegação por teclado,
  alternância visual ⇄ LaTeX, macros do EEVL. Funções avançadas (reconhecimento por caligrafia,
  fala) ficam fora.
- **Riscos [Hipótese]:** o custo de um editor de equações com cursor e seleção é alto (é o
  motivo de projetos como o MathLive terem anos de desenvolvimento); acessibilidade e toque
  exigem trabalho próprio; o escopo precisa ser contido por testes de ida e volta.
- **Validação:** corpus de equações reais das aulas, ida e volta LaTeX → estrutura → LaTeX
  idêntica (forma canônica própria), renderização sob a CSP sem violações, edição só por
  teclado, comparação com o MathLive como referência de desenvolvimento.

Em qualquer caso, o LaTeX é o formato guardado.

### 7.3 HTML como formato nativo; migração de aulas existentes por IAs **[Proposta]**

**Decisão do autor (19/12/2026)** **a princípio** o EEVL não terá importadores nem exportadores de `.pptx`
ou `.odp`, sem que isso seja uma proibição: pode ser reavaliado. **O destino das aulas é o HTML**:
o autor entende que o HTML é o futuro das aulas, porque comporta **aplicações JavaScript dentro
da aula**, o que o PowerPoint e o ODP não comportam. Por isso **não se converte de volta** para
esses formatos (eles perderiam justamente o que torna a aula interativa). Quem quiser **trazer**
uma apresentação existente usa **uma IA**, que lê o arquivo de origem e **escreve o documento do
Lecture** pelo formato textual da seção 7 e pelo AI Connection. Motivo: **os professores já têm suas aulas**, geralmente em PowerPoint, PDF ou LibreOffice.
O caso de uso principal é a **migração**: a IA transforma a aula existente para o formato do
Lecture, e o professor a **edita depois** no editor visual, com equações em LaTeX, tema próprio e
simuladores incorporados no lugar de figuras estáticas. Consequências para o desenho:

- O resultado da conversão deve ser **editável como qualquer aula nativa** (objetos de verdade,
  texto e equações, não imagens achatadas), e a IA deve **sugerir** onde um simulador do EEVL
  substituiria uma figura.
- O **formato textual** do Lecture precisa ser **bem documentado e autoexplicativo**: um esquema
  versionado, com exemplos e regras de validação publicados, para que uma IA consiga gerar e
  checar documentos sem ver o código do EEVL (critério reforçado na etapa L1).
- Deve haver **validação determinística** (o EEVL recusa e explica documentos inválidos), e a IA
  usa o resultado para se corrigir, em vez de depender de um conversor.
- O catálogo do AI Connection deve expor as operações de criar, ler, validar e alterar aulas (etapa L12).
- O que não tem equivalente no formato (animações complexas, SmartArt, macros) é **perdido ou
  aproximado**, e a IA deve avisar; **não se promete fidelidade** na conversão.
- O **HTML interativo** é o destino principal, e a **exportação estática** (PDF e imagens, seção 8) continua
  prevista como alternativa para impressão. O **download em HTML** (completo ou leve) é o formato de distribuição previsto (seção 8); sua viabilidade com os aplicativos reais ainda precisa de teste (E6 é só um experimento mínimo).

### 7.4 O Lecture é um editor de aulas em HTML: trazer uma aula HTML já pronta **[Proposta, requisito do autor]**

**Requisito do autor (19/12/2026):** o Lecture é, antes de tudo, **um editor de aulas em HTML**. Uma pessoa pode
ter feito a aula em HTML **antes** (à mão ou com ajuda de IA), fora do Lecture, e depois **trazê-la para o editor e
continuar editando**. Isso muda o desenho em relação à seção 7.3 (que previa trazer aulas de PowerPoint por IA):
**o HTML passa a ser também a entrada**, não só a saída.

**O problema central [Verificado como raciocínio, não como teste]:** um HTML qualquer **não** pode ser editado
visualmente com garantia. O editor só edita o que **entende**; o resto precisa ser **preservado** e **isolado**.

Três níveis de aula em HTML, do mais ao menos editável **[Proposta]**:

| Nível | O que é | Edição no editor |
|---|---|---|
| **1. Gerada pelo Lecture** | HTML nativo seguindo a convenção publicada, com os dados de cada objeto no próprio arquivo | **Sem perdas** para objetos suportados, inclusive após alterações externas válidas na marcação. |
| **2. Segue uma convenção documentada** | HTML escrito à mão ou por IA conforme a **convenção publicada do Lecture** (estrutura de slides, objetos, equações em LaTeX, quadros de simulador) | **Estrutural**: o editor lê a estrutura e edita os objetos; valida e recusa/explica o que não cabe. |
| **3. HTML livre** | Qualquer HTML/JavaScript feito sem conhecer o Lecture | **Importado como bloco opaco** por slide (visível e posicionável, mas editado só como código), ou **convertido por IA** para o nível 2, com aviso do que se perdeu. Sem promessa de fidelidade. |

**Conclusão do autor (19/12/2026): não é qualquer HTML.** Para ser editável, a aula tem de ser **pensada para o
Lecture**: a IA (ou a pessoa) já escreve o HTML **na convenção do Lecture** (nível 2), a partir da documentação e
do validador publicados. O **nível 3 (HTML livre)** deixa de ser um objetivo de edição: fica, no máximo, como
**bloco opaco** (preservado e visível, não editável visualmente) ou como entrada que uma IA **reescreve** para o
nível 2. O caminho principal para aulas feitas antes é, portanto, **pedir à IA que gere HTML para o Lecture**,
não um importador universal.

**Formato de registro (19/12/2026):** depois que a IA converte uma aula (de PowerPoint, por exemplo) para o HTML do
Lecture, **esse HTML é o arquivo da aula**: o editor o abre e o salva **no mesmo formato**, sem passar por outro.
Não há conversão de ida e volta nem formato intermediário. Para isso valer ao longo do tempo, o formato precisa de
**versão** e de **migrações** (aulas antigas continuam abrindo quando a convenção evoluir; L1).

Consequências para o desenho:

- **A convenção do nível 2 é o contrato que torna uma aula "editável"**, e deve ser publicada e versionada como o
  formato da seção 7 (L1), de modo que uma IA ou uma pessoa **escreva HTML já compatível**. A mesma fonte deve
  valer para o editor, o validador e o AI Connection.
- **Ida e volta (round-trip):** o que o editor lê precisa voltar a ser HTML **sem corromper** o que não entende.
  Elementos, atributos e scripts desconhecidos são **preservados como blocos opacos**, nunca descartados em
  silêncio. O editor reconstrói o documento a partir da marcação atual e nunca restaura uma cópia desatualizada.
- **Segurança (regra do repositório: nunca `eval`/`Function` sobre código do usuário; CSP sem `unsafe-eval`):** o
  JavaScript de uma aula importada é **código de terceiro**. **Não** deve ser executado na origem do editor.
  Hipótese: pré-visualizá-lo num **quadro isolado** (`iframe` com `sandbox`) e tratar o editor como não confiável
  para o conteúdo importado. **[Pendente]** testar sob a CSP do EEVL e dentro do Moodle (7.1, 8).
- **Simuladores em aulas importadas:** quadros de simulador do EEVL (nível 2) são reconhecidos e passam a ser
  objetos editáveis com o contrato de montagem; bibliotecas externas de terceiros dentro do HTML livre ficam
  como bloco opaco, sujeitas à regra de licenças do repositório.
- **Equações:** `<math>`/KaTeX/MathJax de uma aula importada são lidos, quando possível, para **LaTeX** (7.2); o que
  não for reconhecido permanece como bloco opaco.
- **IA:** a IA é a ferramenta natural para levar o nível 3 ao nível 2 (e para o PowerPoint, 7.3). O que torna isso
  confiável é o **validador determinístico** (7.3), não o conversor.
- O **editor visual** e a **entrada por HTML** compartilham o mesmo modelo de documento; o importador é uma etapa
  do roteiro (L1b), depois do modelo (L1) e do editor básico (L2).

**Pendente (decisão do autor):** o conteúdo mínimo da convenção do nível 2 (é o foco); se o nível 3 entra como bloco opaco já
na primeira versão ou fica só com reescrita por IA; e a política de segurança do importador (isolamento do código importado).

### 7.5 Um arquivo para autoria e estudo [Direção definida em 21/12/2026]

O professor cria ou altera a aula visualmente, sem programar. Uma IA pode editar o mesmo
HTML fora do Lecture, sem serviço de IA integrado. A convenção pública deve incluir exemplos
mínimos, atributos obrigatórios, identificadores, referências entre objetos e diagnósticos
para versões incompatíveis. Na reabertura, sinalizar referências quebradas antes de salvar.

| Onde | Experiência prevista |
|---|---|
| Lecture, edição | Organizar slides, editar equações e configurar experimentos e perguntas em formulários. |
| Lecture, Modo do Apresentador | Controlar a projeção em segunda tela e anotar sobre a aula. As anotações temporárias não alteram o arquivo. |
| Navegador do aluno | Abrir o arquivo local com duplo clique, navegar, experimentar e responder. O HTML inclui a lógica de estudo e dispensa a interface do editor e as ferramentas do professor. |

As duas modalidades da seção 8 guardam no HTML o conteúdo, os modelos, os parâmetros
iniciais, o código didático e as atividades. Na leve, carregar motores e bibliotecas
por demanda, com versão explícita. Se o motor estiver indisponível, manter a navegação,
o enunciado e as atividades independentes, mostrar um aviso no quadro afetado e permitir
nova tentativa. Na completa, testar os recursos incorporados com rede e cache desativados.
Avisar antes de salvar se alguma dependência impedir o uso integral offline.

### 7.6 Atividades de fixação e laboratório [Proposta]

Inserir uma atividade no ponto da explicação em que o aluno deve fazer uma previsão,
executar um experimento ou interpretar um resultado. Permitir configurar enunciado,
alternativas, pistas, tentativas, explicação e momento de exibição da solução.

- **Escolha, verdadeiro ou falso e resposta discursiva.** Oferecer feedback por alternativa.
  Para texto livre, apresentar uma resposta comentada para comparação pelo aluno.
- **Resposta numérica.** Definir unidade e tolerâncias. Aceitar quando a diferença absoluta
  for menor ou igual ao maior valor entre a tolerância absoluta e a relativa multiplicada
  pelo módulo da referência. Testar os limites e a referência zero.
- **Questão parametrizada.** Sortear valores em intervalos válidos e manter a mesma
  instância durante as tentativas. Recalcular a solução ao gerar uma nova variante.
- **Laboratório.** Vincular a questão à sessão e à grandeza medida. Por exemplo, prever
  a ondulação pico a pico da corrente de um Buck em condução contínua, simular e comparar
  com um período em regime permanente. Invalidar a medição se o circuito mudar. Distinguir
  simulação indisponível de resposta incorreta.

Preferir regras declarativas e JavaScript de execução conhecido. Isolar código importado
conforme 7.4, inclusive na prévia de questões. Não ativar scripts desconhecidos ao salvar.
Gabaritos locais são inspecionáveis. Usar a correção local para estudo formativo e retirar
notas privadas antes de compartilhar o arquivo.

## 8. Distribuição e portabilidade

| Meta | Situação |
|---|---|
| Projeto editável (documento + recursos) | **[Proposta]** Pasta/projeto no armazenamento do EEVL, pelos contratos de arquivo existentes. |
| **Formato padrão da aula: HTML** | **[Proposta, decisão do autor]** A aula é, por padrão, um documento HTML; o professor pode **baixá-la**, inclusive com simulador embutido. |
| Download **completo** (autossuficiente) | **[Proposta]** HTML com o documento, os recursos pequenos e o código dos aplicativos usados **embutidos**. Viabilidade com os aplicativos reais: **[Pendente]** (ver W1 na investigação técnica e limites). |
| Download **leve** (dependências no site) | **[Proposta, decisão do autor]** HTML com o documento e os recursos da aula, que **carrega do site do EEVL** o runtime e os aplicativos (bibliotecas grandes como KaTeX/Plotly ficam fora). Aceito para não gerar HTML muito grande; exige conexão ou cache offline. |
| Pacote portátil com recursos locais | **[Proposta]** Pasta ou ZIP com documento, recursos e o runtime necessário, servido estaticamente (qualquer servidor estático, ou o próprio site do EEVL). |
| Compartilhamento por URL | **[Proposta]** URL do site com o documento **vinculado** (arquivo hospedado) — um estado grande no próprio endereço não é proposto. |
| PDF estático | **[Proposta]** Usar CSS de impressão com quebra por slide e instantâneos de gráficos e circuitos. Validar legibilidade e paginação. |
| Execução offline | **[Proposta]** Pelo mecanismo de módulos offline existente; uma aula declara os aplicativos de que depende. |
| **Abrir no simulador completo** (aula baixada → site) | **[Feito nos quatro aplicativos com modo compacto](LESSON-VIEW.md#valores-no-endereço); proposta nos demais.** Botão discreto no quadro de um aplicativo que abre a página completa do EEVL **com o estado atual** (inclusive o que o aluno alterou em parâmetros), sem servidor. Depende do contrato `exportarEstado`/`restaurarEstado` (seção 7). Detalhes em 8.1. |
| **Simulação embutida × do site** (escolha do professor, por quadro) | **[Feito nos quatro aplicativos com modo compacto](EEVL-LECTURE-L5.md#dentro-da-aula); proposta nos demais.** Pedido do autor em 25/12/2026. O professor escolhe, por quadro, entre **embutida** (versão simplificada dentro do HTML, funciona sem o site) e **do site** (iframe do simulador completo, HTML pequeno). Nos dois casos o botão leva a simulação, como está na aula, ao simulador completo. Detalhes em 8.2. |
| Recursos incorporados × vinculados | **[Proposta]** Pequenos e essenciais (imagens, `.evlm`, scripts) **incorporados** ao projeto por padrão; grandes (vídeos) **vinculados**, com aviso no pacote. |

**Caso de uso: aula em HTML dentro do Moodle [Hipótese, decisão do autor de mirar nesse uso]:** o professor
enviaria o HTML baixado ao Moodle e o próprio Moodle o abriria (em página, recurso de arquivo ou quadro
incorporado). Nada disso foi testado; o que se sabe e o que falta:

- O modo **completo** é o mais adequado: não depende de acesso do Moodle ao site do EEVL. O modo **leve**
  exigiria que o site do EEVL aceite carregamento de outra origem (CORS) e que o Moodle permita conectar a ele.
- **[Relato do autor, não verificado por mim]** O HTML completo do SysOApp, com scripts embutidos, foi
  colocado no Moodle e **funcionou**. Isso indica que o Moodle em uso aceita scripts embutidos.
- **[Pendente]** O que o relato não cobre: **Workers por Blob**, `localStorage`/IndexedDB, `sandbox` de quadro
  incorporado e cabeçalhos/CSP do servidor, que podem variar por instalação. Testar com uma página de prova
  parecida com a do teste W1 no Moodle do autor, antes de prometer.
- **[Pendente]** Tamanho máximo de arquivo do Moodle (varia por instalação) versus o tamanho do modo completo.
- Pacotes padronizados (SCORM, LTI, H5P) **não estão planejados**; seriam uma decisão futura, à parte.

**Limitações técnicas [Verificado / Pendente]:**

- `file://`: **[Verificado]** `import()` de módulo ES falhou no teste E5 da investigação técnica. Os aplicativos do EEVL são
  módulos ES com Workers por Blob URL; uma apresentação aberta por duplo clique **não deve ser
  prometida**.
- Web Workers e Blob URLs sob `file://`, service worker (exige `https:` ou `localhost`) e
  restrições de origem para `localStorage`/IndexedDB: **[Pendente]** testes específicos.
- CSP: o HTML baixado deve declarar sua própria CSP, preferencialmente por **hash** dos scripts embutidos
  ([teste W1](EEVL-LECTURE-RESEARCH.md#8-execução-local-e-workers)), em vez de `unsafe-inline`. Isso exige **gerar** o HTML no momento do download (cálculo dos hashes).
- Modo completo: exige um **empacotamento** (bundle) dos módulos dos aplicativos usados; o tamanho cresce com
  as bibliotecas. O modo leve existe justamente para evitar HTML grande; o autor aceita dependências no site.
- Modo leve aberto por `file://`: carregar módulos do site depende de CORS e de `import()` entre origens;
  **[Pendente]** testar. Como alternativa, o modo leve pode ser servido/aberto pelo próprio site.

### 8.1 Abrir no simulador completo, com o estado da aula **[Primeira parte feita em 25/12/2026]**

**Feito:** Codificação de entropia, Streaming adaptativo, Modulação digital e Compressão com DCT levam os valores do slide para a página completa, no [formato proposto abaixo](LESSON-VIEW.md#valores-no-endereço). O link é do próprio aplicativo, e não da aula: em um arquivo local ou no Moodle, a aula está em outra origem e não lê o estado do quadro. A linha de base do professor usa o mesmo estado. **Falta:** os demais aplicativos (o SISO já lê a configuração do endereço, em outro formato), o download do estado que não couber no endereço e o instantâneo sem rede.

Origem: uma sugestão externa de prompt para o Lecture, avaliada em 25/12/2026. Do que ela propunha, só esta parte entra no plano; o restante está em "Não adotado" abaixo.

- **Versão simplificada na aula, completa no site.** A aula mostra a versão simplificada (só os parâmetros expostos pelo professor, seção 6.3). O botão leva à página completa com o estado atual, onde o aluno pode mexer em tudo. O estado no endereço inclui, portanto, a linha de base mais os valores atuais dos parâmetros expostos. O esquema de parâmetros expostáveis é o mesmo do contrato `exportarEstado`, e deve ser definido junto com ele (piloto no SISO).
- **Botão por quadro de aplicativo.** Em aulas baixadas, cada quadro de aplicativo ganha um botão discreto "Abrir no simulador completo". Hoje o quadro mostra o aplicativo em iframe (`assets/js/lecture/app.js`) e, sem rede, só avisa que precisa de internet; não há caminho do aluno para a página completa com o que ele fez.
- **Estado no endereço.** O estado serializado por `exportarEstado` vai no fragmento (`#`), nunca na query, para não ir ao servidor. Proposta: JSON → `CompressionStream('deflate-raw')` (já existe no navegador) → base64url, com prefixo de versão (por exemplo `#lecture-state=1.…`). Não adicionar LZ-String. O formato é um contrato **por aplicativo**, versionado, e o site recusa com mensagem clara estado de versão desconhecida ou inválido. O SISO já lê configuração de `location.hash` (`decodeConfigHash`) e serve de ponto de partida.
- **Limite de tamanho.** Definir um teto (a medir; endereços muito longos falham em alguns navegadores e no Moodle). Acima do teto, oferecer baixar o estado como arquivo (`.evlm` ou o formato do aplicativo) em vez de pôr no endereço. Isso preserva a decisão da seção 8 de não propor estado grande no endereço.
- **Sem rede.** Testar a conexão como o quadro já faz (imagem do próprio site), não só `navigator.onLine`. Sem resposta, mostrar mensagem amigável e oferecer baixar o estado.
- **Quadros que não funcionam sem o site** (aplicativo pesado, ou fora do modo completo): mostrar o instantâneo estático e destacar o botão. Coerente com o instantâneo já usado nas miniaturas (seção 9.1).
- **Ordem sugerida.** (1) definir o contrato de estado em um aplicativo piloto (o SISO, por já ter hash); (2) botão e teto de tamanho; (3) estender aos demais conforme exportem estado. Só depois discutir o aluno voltar da página completa para a aula.
- **Segurança.** O estado vindo do endereço é dado, não código: validar por esquema, sem `eval`, como na política das seções 4 e 7.4.

**Não adotado, e por quê:**

- **JSON oculto no HTML para reabrir no editor.** A aula já é HTML no formato Lecture e o editor a lê de volta (seção 7.3; `html.js` e `import.js`). Um JSON paralelo duplicaria a fonte de verdade.
- **Extração de funções por AST no navegador (tree-shaking).** Não no navegador, no momento do export: o analisador não enxerga acesso dinâmico, efeitos colaterais nem ordem de inicialização. A extração é mantida, mas feita **no build**, por grafo de dependências (seção 8.2).
- **Abrir o HTML baixado por duplo clique.** Continua não prometido (`file://`, seção 8).

### 8.2 Simulação embutida × do site, e extração do que a aula usa **[Primeira parte feita em 25/12/2026]**

**Feito na Codificação de entropia, no Streaming adaptativo, na Modulação digital e na Compressão com DCT:** o professor escolhe por quadro, o editor mostra o tamanho, e o aplicativo inteiro, em modo compacto, vai [dentro da aula, com 155 a 215 KB](EEVL-LECTURE-L5.md#dentro-da-aula). Do empacotamento, foi escolhida a opção (a) abaixo: um script clássico por aplicativo, gerado no build com esbuild e guardado em `data/lecture-apps/`. O estilo, os textos e as equações entram ao salvar. Abriu por duplo clique, sem rede, no Chrome 159 e no Firefox 162.

O piloto não foi o SISO porque o modo compacto, que é a versão simplificada, só existe em quatro aplicativos que não usam Plotly. O professor também [escolhe os valores e os controles](EEVL-LECTURE-L5.md#valores-e-controles). **Falta:** os aplicativos sem modo compacto, a divisão por vistas, o tamanho total antes de baixar, e os testes no Safari, no celular e no Moodle.

**Meta do autor:** a aula em HTML deve ser **pequena e ter tudo embutido** quando o professor quiser, e continuar podendo usar o simulador completo. O tamanho do arquivo é a questão central. Por isso o professor escolhe, **por quadro**:

| Opção | O que vai no HTML | Tamanho | Precisa do site? |
|---|---|---|---|
| **Embutida** | Versão simplificada do aplicativo (seção 6.3: só os parâmetros expostos), com apenas o código e as vistas que a aula usa | Maior; ver estimativa abaixo | Não (exceto no botão) |
| **Do site** | Só o link e o instantâneo; o quadro abre o aplicativo em iframe (como hoje, `app.js`) | Pequeno | Sim |

Nos dois casos vale o botão da seção 8.1: a simulação **como foi deixada na aula** (linha de base + parâmetros alterados pelo aluno) abre no simulador completo para mais modificações. Uma mesma aula pode misturar as opções. O editor mostra o tamanho estimado de cada quadro embutido e o total antes de baixar.

**Estimativa de tamanho para o piloto (SISO).** Medido em 25/12/2026 com esbuild, só como ordem de grandeza (não é implementação):

| Parte | Bruto | gzip |
|---|---|---|
| Código do SISO (`app.js`, `model.js`, núcleo numérico, textos), minificado, sem KaTeX nem Plotly | 143 KB | 50 KB |
| Plotly 2.35.2 completo (hoje em `assets/vendor`) | 4,56 MB | 1,33 MB |
| KaTeX (`katex.mjs` 610 KB) mais as fontes (60 arquivos, 1,07 MB em três formatos) | cerca de 0,6 MB mais fontes | a medir |

Conclusões: (1) o código do aplicativo é pequeno; quem decide o tamanho é o **Plotly** e, em segundo lugar, o KaTeX. (2) O HTML embutido não é comprimido ao ser enviado ao Moodle, então vale o tamanho bruto, e não o gzip. (3) Para a aula ficar pequena, a versão simplificada **não deve embutir o Plotly completo**: usar uma biblioteca de gráficos leve (uPlot candidata, mais um traçador SVG próprio; ver 8.3) ou, como alternativa, um pacote parcial do Plotly (só `scatter`, a medir), e **pré-renderizar as equações** no export (HTML+MathML com só o CSS e as fontes usadas), sem embutir o KaTeX. Meta de partida a validar: um quadro SISO simplificado abaixo de cerca de 0,5 MB.

**Extração do que a aula usa (requisito do autor).** Feita **no build**, não no navegador:

1. **Ponto de entrada simplificado por aplicativo** (por exemplo `lecture-entry.js`), que exporta `montar`, `exportarEstado` e `restaurarEstado` (seção 7) e chama as vistas por nome (`bode`, `degrau`, `lugar-das-raizes`…), sem importar o aplicativo inteiro.
2. **Grafo de dependências gerado pelo empacotador** (esbuild com `metafile`): cada vista vira uma parte; o metafile dá, de forma exata, quais módulos e funções cada parte alcança. Um **manifesto por aplicativo** (gerado, versionado) lista: vistas, partes, tamanho, parâmetros expostáveis e dependências externas (Plotly parcial, fontes).
   **Atenção (revisão da PR):** a divisão de código do esbuild (`splitting`) exige formato ESM e não equivale a concatenar partes em IIFE. A estratégia concreta de empacotamento é **[Pendente]** e será decidida no protótipo, entre: (a) um IIFE autocontido por par aplicativo e conjunto de vistas, gerado no build (código comum duplicado entre combinações); (b) uma parte comum em IIFE que registra funções num objeto de escopo fechado, mais uma IIFE por vista; (c) montar no export um único ponto de entrada sintético que importa só as vistas usadas e empacotá-lo ali. Medir tamanho e testar em `file://` cada uma antes de prometer a granularidade por vista.
3. **Montagem no export:** o editor sabe, pelo documento, quais aplicativos, vistas e parâmetros a aula usa; o export une as **partes necessárias** (mais a parte comum, uma vez só), como um único script clássico em IIFE por aplicativo, com a configuração da aula (JSON de dados, não código). Nada de análise de código no navegador.
4. **Granularidade:** o mínimo é por vista. Funções soltas dentro de uma vista são eliminadas pelo próprio empacotador (as dos módulos ES são analisáveis); onde houver efeito colateral ou acesso dinâmico, o módulo é marcado no manifesto e entra inteiro. Se um aplicativo não puder ser dividido em vistas, ele só tem a opção "do site" até ser refatorado.

**Como testar:**
- Por vista: montar a parte sozinha em navegador sem rede e comparar os números com o aplicativo completo (valores de referência: resposta ao degrau, margens, polos).
- Uma aula-exemplo por combinação de vistas; conferir que o HTML contém as partes esperadas e **não** contém as demais (por exemplo, texto único de uma vista ausente).
- Orçamento de tamanho por quadro e por aula, verificado em integração contínua.
- Aula com dois aplicativos juntos: sem colisão de nomes, de `id` e de CSS (IIFE, estilos com escopo).
- Conferência de que todo parâmetro exposto existe no manifesto, e de que um estado inválido é recusado.
- Ida e volta: salvar o export e reabri-lo no editor (seção 7.4) preserva escolha embutida/do site e os parâmetros.

**Riscos:**
- **`file://`:** `import()` de módulo ES falha (E5). Por isso o export usa **script clássico em IIFE**, sem módulos, o que remove essa causa; ainda é preciso testar o duplo clique em Chrome, Firefox e Safari.
- **Workers:** Workers por Blob e `file://`/Moodle são **[Pendente]**. Plano: a versão simplificada roda no fio principal quando a simulação for leve, com Worker por Blob só se o teste passar; sem Worker, avisar o tamanho do passo/tempo máximo.
- **CSP:** scripts embutidos exigem hash na CSP gerada no export (seção 8) e o Moodle pode impor a sua; `worker-src blob:` pode ser bloqueado. Testar no Moodle do autor (teste W1) antes de prometer.
- **Tamanho:** Plotly e fontes dominam; depende da medição do pacote parcial e do traçador próprio. Limite de arquivo do Moodle varia por instalação.
- **Divergência** entre a versão simplificada e o aplicativo completo (duas implementações de um mesmo gráfico): mitigar usando o mesmo núcleo numérico e testes de referência por vista.
- **Manutenção:** cada aplicativo exige um ponto de entrada e um manifesto; começar só pelo piloto (SISO) e ampliar conforme o contrato de estado (seção 7) existir.
- **Estado no botão:** o estado vem do contrato por aplicativo (8.1), com versão e teto de tamanho.

### 8.3 Biblioteca de gráficos leve para as simulações embutidas **[Proposta, sugerida em 25/12/2026]**

**Escopo:** vale para as simulações embutidas das aulas em geral, não só para o SISO. Em 25/12/2026, 23 arquivos de `simulators`, `assets/js` e `experiments` mencionam Plotly, e todos hoje dependem do pacote completo (4,56 MB). Contando os `type:` declarados no código, predomina o `scatter` (26 ocorrências), seguido por `scatter3d` (5), `table` (4), `contour` (2) e uma de cada de `surface`, `scatterpolar` e `bar`.

**Candidata: uPlot** (MIT, canvas 2D). Medido em 25/12/2026: `uPlot.iife.min.js` com 51 KB (22 KB com gzip) e CSS com 1,9 KB, contra 4,56 MB do Plotly completo, ou seja, cerca de 90 vezes menor. É uma biblioteca de séries com x ordenado, muito rápida, com escala logarítmica, vários eixos y, sincronização de cursores entre gráficos, legenda, zoom por arraste e ganchos de desenho para marcas e anotações. Roda como script clássico, o que combina com a seção 8.2 (`file://`).

| Gráfico das aulas | uPlot | Observação |
|---|---|---|
| Resposta no tempo, formas de onda, espectro, curvas I×V com x crescente | Cobre | Caso principal |
| Bode (módulo e fase, eixo de frequência logarítmico) | Cobre | Dois gráficos sincronizados, em vez dos dois eixos empilhados do Plotly; margens de ganho e fase por gancho de desenho |
| Lugar das raízes, Nyquist, Nichols, plano s e z, fasores | **Não cobre bem** | Curvas paramétricas, sem x ordenado; o modo XY do uPlot é experimental. Usar um traçador SVG próprio pequeno |
| Barras de harmônicas | Parcial | Há desenho em barras, mas é mais simples um SVG próprio |
| Polar, mapa de calor, contorno, superfície e 3D | **Não cobre** | Ficam só na opção "do site", ou como instantâneo estático |
| Tabela | Não é gráfico | HTML comum |
| Rótulos com LaTeX nos eixos | Não cobre | Texto simples ou equação pré-renderizada |

**Desenho proposto:** uma camada fina "gráfico da aula" (`lecture-plot`) com uma especificação comum de séries, eixos e anotações, e **dois traçadores**: uPlot para séries com x ordenado e SVG próprio (poucos KB) para curvas paramétricas, harmônicas e polar simples. O aplicativo completo continua com Plotly; só a versão simplificada usa a camada. A lista de gráficos que cada aplicativo precisa vem do manifesto (seção 8.2), para que o editor avise quando uma vista não tiver traçador leve e só puder ser usada na opção "do site".

**Teste previsto, antes de adotar:**
1. No SISO, trocar apenas na vista simplificada: resposta ao degrau e Bode em uPlot. Comparar os dados numéricos com o aplicativo completo (devem ser idênticos, pois o núcleo é o mesmo) e conferir a aparência em claro e escuro, no celular e na impressão.
2. Lugar das raízes e Nyquist no traçador SVG, comparados com o Plotly, com atenção ao desempenho ao arrastar um parâmetro.
3. Medir o tamanho do quadro SISO simplificado com a camada nova (meta: abaixo de cerca de 0,5 MB, seção 8.2) e repetir com um aplicativo de outra área, por exemplo um de eletrônica de potência (formas de onda), para confirmar que a camada serve às aulas em geral.
4. Registrar o que faltou e decidir entre ampliar o traçador próprio e manter a vista só na opção "do site".

**Alternativas a medir no mesmo teste:** um pacote parcial do Plotly (só `scatter`, que mantém a aparência atual, mas pesa mais que o uPlot) e outras bibliotecas leves. A escolha final depende da medição, e não está decidida.

## 9. Experiência de autoria visual **[Proposta]**

Meta: criar aulas como no PowerPoint, sem programar. Primeira versão simples
(**não** reproduzir tudo do PowerPoint):

| Capacidade | Origem prevista |
|---|---|
| Miniaturas, reordenar, criar/duplicar/excluir slides | **Nova** (lista de slides sobre o documento) |
| Temas (padrão do usuário e do professor) | **Novo**, na primeira versão; ver 9.1.4. Aproveitam tokens de tema e a identidade azul do EEVL |
| Layouts de slides | **Implementados** seis layouts básicos ([Layouts](EEVL-LECTURE-LAYOUTS.md)) |
| Slides mestres e layouts do usuário | **Nova**; **pós-MVP** |
| Posicionar livremente, redimensionar, girar | **Extração** de geometria e gestos do editor existente |
| Alinhar, distribuir, agrupar, camadas, guias e encaixe | **Nova** (encaixe/grade parcialmente existente em `geometry.js`) |
| Texto formatado, Markdown, LaTeX | **Novo** (rich text); LaTeX **reutilizável** (KaTeX/latex-svg) para exibir |
| **Equações com editor visual** (alternável para LaTeX), macros de engenharia | **Novo**; editor próprio sobre o KaTeX/SVG (decisão do autor), com o MathLive como referência de validação (seção 7.2); o documento guarda LaTeX |
| Imagens, SVG, vídeos, hyperlinks | Imagem já tratada em `drawing.js` (limite 10 MB); vídeo e hyperlink **novos** |
| **Recorte** de imagens, figuras e quadros, retangular e por forma geométrica | **Novo**; ver 9.1.3 |
| **Inserir simulador** (integral ou parte, nível de interação, sessão) | **Novo**; ver 9.1.2 |
| Formas, setas, desenhos | **Reutilizável** (`drawing.js`) |
| Tabelas | **Implementado** no editor; ver [Tabelas](EEVL-LECTURE-UI.md#tabelas) |
| Notas do professor | **Nova** no documento; exibição no Presenter |
| Animações e revelação progressiva | **Nova**; mapeia em *fragments* do motor |
| Anotações durante a apresentação | **Reutilizável** (`assets/js/annotations/`) |
| Canvas infinito e enquadramentos | **Futuro**; impress.js é uma referência de modelo, não de código |
| Copiar e colar objetos de outros aplicativos | **Pendente** de contrato: a colagem exigiria um formato de objeto "componente/figura" comum; começar com **figuras exportadas** (SVG/PNG) e avançar a componentes vivos depois |

### 9.1 Ferramentas essenciais de autoria **[Proposta]**

Além do que o PowerPoint oferece de básico (desfazer/refazer, copiar, colar e duplicar,
seleção múltipla, alinhar e distribuir, camadas, inspetor, atalhos conhecidos, texto alternativo
em imagens), quatro ferramentas são centrais para o Lecture:

**9.1.1 Visualizar os slides.** Painel lateral com **miniaturas** (criar, duplicar, excluir,
arrastar para reordenar), **organizador em grade** (visão geral), modo de edição, modo de
apresentação e um modo de **leitura/estudo** para o aluno. Miniaturas e visão geral de quadros
com simulador usam um **instantâneo estático** (imagem/SVG), e não instâncias vivas, para não
duplicar sessões nem consumir recursos (seção 6.2, item 2). **[Pendente]** O instantâneo exige
um contrato de captura por componente, também necessário ao PDF (seção 8).

**9.1.2 Inserir simulador.** Ferramenta de inserção guiada, sem programar:

1. **Escolher o aplicativo** numa galeria alimentada pelo catálogo, com exemplos prontos.
2. **Escolher integral ou parte:** aplicativo completo sem cabeçalho e menus, ou somente o
   circuito, o gráfico, o workspace, o código ou os controles (seção 7 e ARCHITECTURE.md).
3. **Escolher o nível de interação:** somente visualização, parâmetros e execução, ou edição completa.
4. **Escolher a sessão:** nova ou **compartilhada com outro quadro da aula** (seção 6.3),
   listando as sessões existentes por nome.
5. **Carregar o conteúdo inicial** (exemplo, arquivo do projeto, `.evlm`, script) e **capturar
   a figura** do estado atual como imagem estática.
6. Moldura **redimensionável e posicionável** como qualquer objeto do slide, com
   proporção preservável, **recorte** (9.1.3) e indicação das dependências offline do aplicativo.

Depende do contrato de montagem (etapa L5) e, para a sessão compartilhada, de L8.
**[Pendente]** O contrato mínimo entre a galeria e cada aplicativo (o que ele declara: partes,
níveis, exemplos, dependências).

**9.1.3 Recorte e máscaras.** Recortar imagens, SVG, figuras exportadas e quadros de simulador:

- **Recorte retangular** (com proporção) e **recorte por forma geométrica**: elipse, retângulo
  arredondado, polígono e outras formas do conjunto de formas do editor, mais, no futuro, caminho livre.
- **Não destrutivo:** o original fica preservado e o recorte é um parâmetro do objeto no
  documento (forma, posição e escala), reajustável e removível.
- Aplicável a **quadros de simulador**: **[Hipótese]** o recorte apenas limita a área visível,
  sem alterar o aplicativo; as interações do ponteiro devem respeitar a máscara. É diferente de
  mostrar só uma **parte** do aplicativo (9.1.2), que muda o que é montado.
- **Implementação provável [Hipótese, não testada]:** `clip-path` e `clipPath`/`mask` de SVG,
  definidos por atributos de SVG e CSSOM, sem atributos `style` inline, para respeitar a CSP do
  EEVL. A exportação em PDF e as miniaturas devem reproduzir o recorte.
- Também útil para **recortar figuras geradas pelo EEVL Scripts** e circuitos do Spice e do FastSim.

**9.1.4 Temas.** O professor define um **tema padrão** para suas aulas, e cada pessoa pode ter
o seu. Modelo em camadas, em que a mais específica vence:

1. **Tema da plataforma** (identidade azul, tokens, claro/escuro do EEVL).
2. **Tema padrão da pessoa** (preferência local, fora do documento).
3. **Tema padrão do professor ou do curso**, um arquivo de tema reutilizável referenciado pelo projeto.
4. **Tema da aula**, referenciado ou embutido no documento.
5. **Ajustes por slide** (e, depois, por slide mestre/layout).

Um tema reúne cores, fontes, tamanhos, espaçamentos, fundo, estilos de texto, equação, código,
formas, figuras e gráficos, e é **texto estruturado**, separado do conteúdo e legível por pessoas
e por IAs. **Os simuladores incorporados devem receber o tema** (claro/escuro e paleta) pelo
contrato de montagem, para a aula não ficar com visuais inconsistentes. Restrições a respeitar:
**fontes somente locais** (offline) e com licença verificada; contraste legível em projetor
(AGENTS.md: contraste e foco visíveis); sem atributos `style` inline por causa da CSP.
**[Pendente]** Conjunto inicial de temas e se o tema do professor pode ser distribuído com a aula.

**9.1.6 Narração em áudio [Proposta, ideia do autor; nada testado].** A aula pode ter **áudio gravado**
(do professor) que conduz a apresentação: o aluno aperta play e a aula **passa sozinha**, no ritmo da fala.

- **Modelo:** a narração é um recurso da aula, com **marcas de tempo** (cue points) ligadas a eventos do documento
  (troca de slide, fragmento, anotação). Tudo textual e editável por pessoas e IAs, como o resto (7.1).
- **Reprodução:** o áudio é o relógio. As marcas disparam a navegação pelo motor próprio.
  O aluno pode **pausar, voltar, avançar para um slide** (o áudio salta para a marca dele) e
  **interagir** com o simulador (a narração pausa ou continua, escolha do autor da aula).
- **Gravação no editor:** gravar por slide ou contínuo, regravar um trecho, ajustar marcas visualmente numa linha
  do tempo. Depende de `getUserMedia` (microfone), que exige contexto seguro e permissão; **[Pendente]** testar no
  site, em `file://` e no Moodle (quadro incorporado pode bloquear o microfone, mas não a reprodução).
- **Formato:** o navegador grava em WebM/Opus; Safari pode exigir MP4/AAC. **[Pendente]** escolher o formato e
  verificar a compatibilidade; sem conversão de áudio no servidor (hospedagem estática).
- **Tamanho:** áudio é o que mais engorda o HTML. No download **completo** (8) ele iria embutido (base64) e o
  arquivo cresce com a duração; no **leve**, o áudio fica em arquivo vinculado. **[Pendente]** medir e definir
  limite/aviso (o Moodle também limita upload).
- **Estado do simulador:** a narração pode **referir-se** a um simulador, mas reproduzir automaticamente as
  mudanças feitas no simulador durante a gravação é outro problema (exigiria registrar eventos e reexecutar de
  forma determinística). **Não proposto** no início; no máximo, **instantâneos** de estado por slide (já em L5).
- **Acessibilidade:** previsão de **legenda/transcrição** textual por slide (pode ser gerada por IA e revisada
  pelo professor), útil também para busca e para alunos surdos. **[Pendente]** escopo.
- **Relação com o modo apresentador (L9):** gravar a narração durante uma apresentação ao vivo é uma variante a
  avaliar depois; a gravação **por slide** no editor é a primeira versão proposta.

**Conclusões para a narração [Proposta]:**

- A narração pode ser **gravada ou sintetizada por IA** (voz sintética). O documento guarda, por slide, um
  **texto de narração** (que também serve de legenda/transcrição) e o **arquivo de áudio** associado, qualquer
  que seja a origem.
- A primeira versão deve **aceitar áudio pronto por slide**, em vez de depender de gravar no editor. Gravar no
  editor e a linha do tempo de marcas ficam para depois; as marcas de tempo podem ser **derivadas** (um arquivo
  por slide ou os instantes de troca).
- **Geração e compressão de áudio ficam fora do navegador** (hospedagem estática, sem servidor): o EEVL importa o
  arquivo já comprimido e documenta um fluxo recomendado com IA ou script externo. Codificar no navegador não é
  proposto.
- Com compressão adequada, o áudio de uma aula tende a ficar na **ordem de poucos a dezenas de megabytes**;
  **[Pendente]** medir no EEVL, porque define se o download **completo** (8) continua viável e qual limite ou aviso
  de tamanho mostrar (o Moodle também limita upload).
- **[Pendente]** Licença e condições de uso de cada modelo de voz usado para gerar o áudio (não auditadas). O EEVL
  **não deve embutir** modelo nem código de síntese sem a auditoria exigida pelas diretrizes do repositório.

**9.1.5 Fora do MVP [Proposta].** Tabelas; slides mestres e modelos; Canvas infinito; vídeo incorporado de grande porte. **Importar ou exportar `.pptx`/`.odp` não está planejado** (o destino é o HTML, 7.3): a conversão fica com as IAs (7.3).

## 10. Plano de implementação em PRs pequenas **[Proposta]**

Prioridade: **uma primeira versão funcional e simples** — uma aula com texto, LaTeX, imagem e
**um** miniaplicativo ao vivo. Cada etapa é uma PR (ou poucas) independente; todas respeitam
[AGENTS.md](../AGENTS.md) e só adicionam dependências após a auditoria exigida.

| # | Etapa | Depende de | Critérios de aceitação | Riscos | Testes |
|---|---|---|---|---|---|
| L0 | **Protótipos descartáveis** de reuso do Canvas, foco, sessões, escala, impressão, CSP, Workers e abertura local | este plano | Documentar em `docs/` os módulos reutilizáveis, limites e resultados das seções 6.4 e 8 | Acoplamento ao editor de circuitos | Testes reproduzíveis no navegador, com e sem rede |
| L1 | **Fundação do documento** e sua representação (modelo, esquema, versão, validação, serialização canônica, migrações; sem UI), com **esquema e exemplos publicados** para que IAs gerem e validem documentos (7.3) | L0 | Documento independente de motor; ida e volta sem perdas; esquema documentado o bastante para uma IA gerar um documento válido; recusa de entradas inválidas; **nenhuma menção ao Reveal** | Formato prematuro | Casos analíticos, ida e volta, entradas inválidas, estabilidade da ordem canônica. Validar a convenção HTML pública e a edição externa sem JSON paralelo |
| L1b | **Importar aula em HTML** (convenção do nível 2, leitura do nível 1 sem perdas, blocos opacos do nível 3, validação, relatório do que foi preservado/perdido, pré-visualização isolada) | L1, L2 | Aula do Lecture reabre sem perdas; HTML na convenção abre e é editável; HTML livre abre com blocos opacos e nada é descartado em silêncio; código importado não roda na origem do editor | Fidelidade; segurança do código de terceiros; escopo | Ida e volta nível 1; corpus de aulas de exemplo (nível 2 e 3); teste de navegador sob a CSP; teste de isolamento |
| L2 | **Editor visual mínimo** (reuso do Canvas conforme L0, palco com objetos de texto e imagem; seleção, mover/redimensionar, inspetor, desfazer/refazer, lista de slides com miniaturas e organizador em grade) | L1 | Criar, editar e salvar uma aula de 3 slides; teclado e foco visível; pt-BR/en/es | Duplicar o editor existente | Testes de comandos e de geometria; verificação em navegador. Salvar e reabrir o mesmo HTML após edição visual |
| L2b | **Temas**: modelo de tema em camadas (plataforma, pessoa, professor/curso, aula, slide), tema padrão do professor, aplicação aos objetos do editor e à apresentação, contrato de tema para os componentes incorporados (claro/escuro e paleta) | L1, L2 | Trocar o tema muda toda a aula sem editar o conteúdo; tema padrão do professor aplicado a aulas novas; fontes locais; contraste verificado; sem atributos `style` inline | Escopo de estilos amplo demais | Testes de resolução de camadas; teste de navegador sob a CSP; verificação de contraste |
| L3 | **Motor próprio de apresentação** em HTML, CSS e JavaScript, com navegação, tela cheia, foco e escala | L0, L1, L2 | Abrir a aula de L2 sem o editor e atender à seção 6.4 com sessões simuladas | Foco, toque e acessibilidade | Testar HTML local, teclado, toque, escala e CSP sem Reveal.js |
| L4 | **Textos, fórmulas e imagens** (rich text, LaTeX por KaTeX, Markdown, SVG, hyperlinks, formas e setas reutilizando `drawing.js`) | L2 | Equações legíveis e sem execução de HTML do usuário; sanitização | XSS por HTML do usuário | Testes de sanitização e de renderização. Preservar marcação, referências e LaTeX após edição externa |
| L4b | **Editor visual de equações próprio** sobre o KaTeX/SVG: modelo de árvore de equação ⇄ LaTeX, estruturas básicas, campos preenchíveis, cursor e seleção, navegação por teclado, alternância visual ⇄ LaTeX, macros do EEVL, carga sob demanda; auditoria de licença antes de reaproveitar qualquer código; comparação com o MathLive como referência de desenvolvimento. Pode se dividir em várias PRs (modelo e conversão; renderização e cursor; paleta e atalhos) | L4 | Equações do corpus de EE (L0) editáveis só com o teclado e só com o mouse; LaTeX gravado canônico e idêntico após ida e volta; a IA lê e escreve o mesmo LaTeX; **zero violações de CSP**; funciona num palco escalado; entrada por toque | Esforço maior que o previsto (cursor, seleção e acessibilidade); divergências com o LaTeX real | Ida e volta LaTeX ⇄ árvore; casos inválidos e comandos desconhecidos preservados; teste de navegador sob a CSP do EEVL; teste de teclado; teste em palco escalado; comparação com o MathLive só em desenvolvimento |
| L4c | **Recorte e máscaras** de imagens, SVG e figuras (retangular e por formas geométricas, não destrutivo), com exportação em miniaturas e PDF | L2, L4 | Recortar uma imagem por retângulo, elipse e polígono e reajustar depois; original intacto; recorte presente nas miniaturas e na impressão; sem violações de CSP | Atributos SVG sob a CSP; ponteiro e máscara em quadros vivos | Testes de modelo do recorte; teste de navegador sob a CSP; comparação visual das miniaturas |
| L5 | **Primeiro miniaplicativo incorporado** e a **ferramenta Inserir simulador** (galeria, integral ou parte, nível de interação, sessão, instantâneo), contrato de montagem, níveis de interação, suspensão/retomada, liberação de recursos | L3, L4 | Aula com o miniaplicativo inserido pela ferramenta, sem programar; navegar e voltar preserva o estado; fora da tela não consome CPU; instantâneo disponível | Contrato errado generalizado cedo | Testes do ciclo de vida; verificação de vazamentos. Carregar o motor sob demanda e testar falha de rede |
| L6 | **FastSim incorporado** (circuito e gráficos como quadros) | L5 | Slide com circuito, equações e formas de onda; só o Canvas, sem cabeçalho | Refatoração do FastSim | Regressão do FastSim + teste de navegador |
| L7 | **EEVL Scripts parcial** (editor de código, workspace, uma figura) | L5 | Quadros independentes do Scripts; código executa pelo caminho seguro | Foco/teclado do editor | Regressão do Scripts + testes de foco |
| L8 | **Sessões compartilhadas e comunicação** (gerenciador de sessões, vistas vinculadas, linha de base × alterações, restauração) | L6, L7 | Exemplo do buck em 4 slides funciona; fechar/descarregar uma vista não encerra a sessão; restaurar volta à linha de base | Escopo; condições de corrida | Testes do gerenciador (unidade); cenário de navegador. Associar questões a medições da sessão atual |
| L9 | **Reutilizar Modo Apresentador e anotações** | L3, L8 | Projeção e anotações com quadros ao vivo; **resolver o espelho de DOM** para vários componentes | Espelho de DOM não escala para componentes ao vivo | Regressão do Presenter; ensaio com dois monitores. Confirmar ausência de ferramentas docentes no HTML do aluno |
| L9b | **Narração em áudio** (gravar, marcas de tempo, reprodução guiada, legenda/transcrição) | L3, L8 | Aula com áudio passa os slides sozinha; pausar, voltar e pular funcionam; áudio no download completo e no leve; medida de tamanho | Microfone em `file://`/Moodle; tamanho; formatos entre navegadores | Testes do modelo de marcas; teste de navegador de reprodução; verificação de compatibilidade de formato |
| L10 | **Persistência e download em HTML** (HTML **completo** com simulador embutido e HTML **leve** com dependências no site; PDF estático com instantâneos; offline) | L8 | Aula baixada abre e o simulador roda, nos dois modos; PDF com figuras; documentar o que não é suportado e o tamanho dos arquivos | `file://`; Workers; empacotamento de módulos ES; tamanho | Testes de ida e volta; verificação do inventário offline. Testar versão leve sem servidor disponível e completa sem cache |
| L11 | **Atividades de fixação** (7.6) | L2, L4 para questões locais, L8 para medições | Professor configura visualmente e aluno responde no navegador | Gabarito visível e medição desatualizada | Testar variantes, tolerâncias, tentativas e mudança de parâmetros |
| L12 | **IA** (criação, edição e **migração de aulas existentes** via AI Connection e formato textual; equações em LaTeX) | L1, L4b, L11 | IA lê e escreve o documento e valida; uma aula existente é convertida em documento válido e editável no editor visual; sem credenciais no repositório | Alucinação; segurança | Testes de contrato e de validação. Alternar edição manual da marcação e edição visual no mesmo HTML |
| Futuro | Canvas infinito, slides mestres, tabelas, copiar/colar entre aplicativos | L10 | — | — | — |

### 10.1 Marcos de execução **[Proposta]**

As etapas se agrupam em marcos entregáveis. A **primeira versão utilizável** é o marco M1
somado ao primeiro simulador ao vivo (L5); o restante refina e amplia. Não há estimativas de
prazo neste documento.

| Marco | Etapas | Resultado verificável |
|---|---|---|
| **M0. Viabilidade** | L0 | Perguntas em aberto das seções 3, 6.4 e 8 respondidas com evidência; limites de reuso do Canvas registrados |
| **M1. Aula estática** | L1, L2, L2b, L3, L4, L4c | Criar, temar, recortar figuras, salvar e **apresentar** uma aula com texto, LaTeX digitado, imagens e formas |
| **M2. Equações** | L4b | Editor visual de equações próprio, com LaTeX guardado |
| **M3. Primeiro simulador** | L5, L6 | Inserir um miniaplicativo e depois o FastSim, por parte, num slide |
| **M4. Aula integrada** | L7, L8, L9 | EEVL Scripts parcial; sessões compartilhadas entre slides; modo apresentador e anotações com quadros vivos |
| **M5. Distribuição e avaliação** | L10, L11 | Download em HTML (completo e leve), offline, PDF estático, exercícios com verificação automática |
| **M6. IA e ampliações** | L12, futuro | Autoria assistida por IA; Canvas infinito, mestres, tabelas |

Princípios de execução: cada etapa é uma PR pequena, com testes e critérios próprios; uma etapa
só começa quando suas dependências estão aceitas; decisões pendentes (seção 12.1) são tomadas
**antes** das etapas que dependem delas; o documento é atualizado a cada marco, mudando rótulos
de **[Proposta]** para **[Verificado]** com evidência.

## 11. Aulas de validação futura **[Proposta]**

**Caso de referência da [PR #537](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/537) — Bruno Boessio Vizzotto (UNIPAMPA).** Usar o
[recorte original](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/209183464a8b6f2c746842904ab1841a91989c87/tests/fixtures/eevl-lecture/amostra_original.html) e a
[convenção experimental](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/209183464a8b6f2c746842904ab1841a91989c87/tests/fixtures/eevl-lecture/amostra_lecture_proposta.html).
O recorte contém os slides 3, 12 e 22. A correção interativa abaixo é uma proposta
para o Lecture, sem pressupor que a aula original já siga sua convenção.

1. Abrir a amostra adaptada, editar visualmente uma célula do slide 3 e salvar.
2. Alterar externamente a pergunta do slide 12 no HTML. Reabrir e conferir as duas
   edições, os quatro blocos de código, os três links, a nota e os identificadores.
3. Transformar a pergunta sobre atualização perdida em atividade. Se B publica um novo
   limite e A sobrescreve o arquivo com uma cópia antiga, explicar por que o limite de B
   desaparece. Testar erro, pista, nova tentativa e acerto.
4. Abrir o arquivo salvo diretamente no navegador e responder sem carregar o editor.
   Reabrir no Lecture e apresentar em duas telas. Conferir a separação das interfaces.


| Aula | Valida |
|---|---|
| Eletrônica de potência — **conversor Buck**: circuito, equações, parâmetros, gráficos | Sessão compartilhada entre quadros; FastSim; LaTeX; restauração |
| **Controle digital**: projeto do controlador no EEVL Scripts e validação no FastSim | Comunicação entre quadros (script → simulação → gráfico) |
| Eletrônica analógica — **laboratório interativo de FET** | Incorporação integral; nível "parâmetros e execução" |
| Sistemas elétricos de potência — **diagrama unifilar, falta trifásica e estabilidade transitória** | Aplicativo ainda inexistente: depende do futuro app de SEP; valida a abstração |

Os resultados esperados devem ser definidos com base em referências da disciplina e em
[VALIDATION.md](VALIDATION.md); **não há resultados nem medidas neste documento**.

## 12. Decisões pendentes e limitações

### 12.1 Decisões que dependem do autor

1. **Decidido em 21/12/2026** — motor próprio (B). L0 avalia os limites de reuso do Canvas e L3 valida o motor conforme 6.4.
2. O **idioma do conteúdo** de uma aula (um idioma por aula? traduções por slide?) e o das ferramentas.
3. **Formato decidido em 21/12/2026:** arquivo `.html` único (7.5). Definir em L1 a sintaxe dos objetos e as regras de migração.
4. **Slides mestres e layouts do usuário** (os seis layouts básicos [já existem](EEVL-LECTURE-LAYOUTS.md)): manter fora do MVP, como proposto (9.1.5), já que os **temas** entram na primeira versão (item 11)?
5. Prioridade do **Canvas infinito** (posterior ao modelo de slides?).
6. Se o Lecture ficará na **plataforma principal** ou terá catálogo próprio (a PR atual não altera o catálogo).
7. Política para **vídeos** (vinculados, tamanho máximo) e para **recursos de terceiros** em aulas distribuídas.
8. Quais aplicativos serão **os primeiros** a oferecer o modo de montagem (sugestão: FastSim, por já ter núcleo e Worker).
9. **Editor de equações: decidido** em 19/12/2026 — editor próprio sobre o KaTeX/SVG, reaproveitando e validando com o que for bom de outros (seção 7.2). Resta definir o escopo inicial e se haverá toque e teclado virtual na primeira versão.
10. Confirmar que **LaTeX é o formato guardado** para equações, com um conjunto de macros do EEVL a definir.
11. **Temas:** confirmar o modelo em camadas (9.1.4), se o tema do professor é distribuído com a aula, e o conjunto inicial de temas.
12. **Recorte:** escopo inicial (retângulo, elipse, polígono) e se vale também para quadros de simulador (9.1.3).
13. **DeckCraft e LibreOffice Impress: decidido** em 19/12/2026 — **aproveitar ideias**, não código (seções 5.3 e 5.4 da investigação técnica). Importar e exportar `.pptx`/`.odp` **não está planejado** (a princípio): a conversão fica com as IAs (7.3).
14. **Download em HTML: decidido (direção)** em 19/12/2026 — o formato padrão da aula é HTML; o professor baixa o HTML completo (com simulador embutido) ou, para não gerar arquivo grande, uma versão leve com dependências no site (8). Pendente: validar com os aplicativos reais (L0/L10) e escolher o padrão de download.
15. **Moodle:** confirmar se o uso em Moodle (HTML enviado e aberto pelo próprio Moodle) é requisito do MVP do download (o relato do autor com o SysOApp indica que scripts embutidos funcionam) e testar Workers e armazenamento no Moodle dele (8).
16. **Narração em áudio (9.1.6):** confirmar se entra no MVP ou depois do modo apresentador; se o áudio é por slide ou contínuo; limite de duração/tamanho no download completo; se a legenda/transcrição por IA é desejada; e se a primeira versão aceita só **áudio pronto por slide** (gerado por IA ou gravado fora) em vez de gravar no editor.
17. **Importar aula em HTML (7.4):** confirmar os três níveis, o conteúdo mínimo da convenção de HTML editável (nível 2), se o HTML livre entra como bloco opaco na primeira versão, e a política de isolamento do código importado.

## 13. Referências

- [Investigação técnica, experimentos e fontes](EEVL-LECTURE-RESEARCH.md)
- Documentos do EEVL: [ARCHITECTURE.md](../ARCHITECTURE.md), [ROADMAP.md](../ROADMAP.md), [AGENTS.md](../AGENTS.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [API.md](API.md), [VISUAL-EDITOR.md](VISUAL-EDITOR.md), [PRESENTER-MODE.md](PRESENTER-MODE.md), [PRESENTER-INTEGRATION.md](PRESENTER-INTEGRATION.md), [FILE-PROTOCOL.md](FILE-PROTOCOL.md), [AI-CONNECTION.md](AI-CONNECTION.md), [WORKER-EXECUTION.md](WORKER-EXECUTION.md), [UI-CONVENTIONS.md](UI-CONVENTIONS.md), [evlm/IR.md](evlm/IR.md)
