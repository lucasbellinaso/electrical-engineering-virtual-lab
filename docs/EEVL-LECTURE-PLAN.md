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
LaTeX, e editar o LaTeX quando quiser. **Decisão do autor, revista em 29/12/2026:** investigar
primeiro a adaptação do MathLive (MIT) à CSP do EEVL; se a integração completa não for
viável, reaproveitar seletivamente seu código ou o de outras bibliotecas MIT (Guppy),
e construir somente as partes necessárias sobre o KaTeX/SVG existente. O MathLive
sem adaptação falhou nos ensaios anteriores. O documento continua guardando LaTeX,
e o KaTeX continua responsável pela exibição final na aula. **A CSP não é relaxada**.
Ver 7.2 e a investigação técnica.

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

**Decisão do autor (29/12/2026, atualiza a decisão de 19/12/2026):** evitar escrever
um editor inteiramente do zero antes de medir o esforço de reaproveitamento. O MathLive
é a primeira candidata de integração e referência funcional; Guppy (MIT) é alternativa
de arquitetura/algoritmos. MathQuill (MPL-2.0) pode servir de referência funcional,
não é candidato preferencial à incorporação de código. A [investigação técnica §7.2](EEVL-LECTURE-RESEARCH.md#72-avaliação-do-mathlive)
registra evidências e hipóteses. Nenhuma biblioteca externa é aprovada para execução ainda.

**L4b.0 — ensaio técnico de decisão (sem refatorar o Lecture):**

1. Reproduzir a falha original, fixando versão/hash e a CSP real das páginas do EEVL. Testar
   a versão estável disponível da biblioteca, não supor que o problema persiste por mera
   referência histórica. Usar um campo visual e a renderização com a CSP estrita como requisito.
2. Investigar a menor adaptação no ponto de renderização: `Box.toMarkup()` gera atributos
   `style`, inclusive em SVG, e o editor os insere via `innerHTML` (auditoria de fonte na
   investigação). Ensaiar construção de DOM, CSSOM (`style.setProperty`) para a geometria
   calculada e folhas de estilo locais/estáticas. Como transição, avaliar parsing inerte de
   marcação gerada pelo próprio renderizador, retirando atributos de estilo antes da montagem
   no DOM vivo e aplicando somente propriedades/valores validados via CSSOM. **Hipótese, não solução comprovada.**
   Não transformar HTML/CSS arbitrário do usuário em estilos confiáveis, não usar regex
   genérica para alterar o HTML nem enfraquecer sanitização, validação ou Trusted Types.
   Auditar também inicialização, SVG, caret, seleção, menu, teclado virtual e folha de estilo.
3. Se a adaptação for pequena, robusta e mantida por um ponto controlado, preferir integração
   local via adaptador, com vendor original preservado, fonte/tag/hash e patch reproduzível
   separado (quando necessário); avaliar contribuição upstream. Usar apenas os componentes
   realmente necessários, carregar sob demanda no editor e evitar a duplicação de fontes.
   A aula distribuída não precisa carregar a biblioteca de edição para exibir equações.
4. Em paralelo no ensaio, verificar Guppy: árvore de edição e navegação, licença MIT,
   dependências, estado de manutenção, CSP, cobertura de LaTeX e round-trip. Seu formato
   interno XML/semântico não substitui o LaTeX do EEVL; só adotar se houver conversão fiel.
   Se MathLive exigir mudanças extensas no renderer ou não cumprir os critérios, comparar
   reaproveitamento **seletivo** de parser, árvore, cursor, seleção e comandos com uma
   implementação enxuta sobre KaTeX/SVG. Não copiar partes sem auditoria por arquivo,
   licença transitiva, proveniência, atribuição e testes. Registrar a decisão com evidência
   antes de incorporar código; não manter dois editores de produção.

**Restrições e contrato final:**

- A CSP atual permanece, sem `unsafe-inline`, `unsafe-eval` nem exceção em iframe de
  edição; zero violações em todos os fluxos, incluindo fonte local e teclado virtual.
  Não executar código do usuário. Offline e hospedagem estática.
- Guardar LaTeX em todos os consumidores (caixas de texto, equações independentes, notas,
  leitura e futuramente exercícios e aplicativos). Editor e renderizador separados por
  contrato compartilhado, sem dependência do palco do Lecture. Renderização final
  com KaTeX/`latex-svg` existente; se o candidato usar tipografia própria durante a
  edição, comparar visualmente e preservar o LaTeX, mesmo para comandos não suportados
  pelo editor visual. Não destruir macros ou expressões ao abrir/salvar sem editar.
- Paleta de frações, raízes, índices/expoentes, somatórios, integrais, matrizes,
  letras gregas, operadores, vetores e casos; campos preenchíveis, seleção, movimento
  2D do cursor, teclado físico, toque, undo/redo e alternância visual ⇄ LaTeX.
  Reconhecimento manuscrito e fala fora da primeira entrega.

**Critérios da investigação e implementação:** corpus real (frações aninhadas, raízes,
matrizes, casos, integrais, derivadas, fasores, transformações, macros do EEVL, símbolos
gregos e comandos não reconhecidos); ida e volta e preservação de comandos/semântica,
seleção e navegação teclado/toque, caracteres especiais e entrada hostil, zero eventos
`securitypolicyviolation`, visualização em palco escalado e no texto corrido. Comparar
com MathLive não modificado apenas no ambiente controlado de referência; medir tamanho
bruto/comprimido, custo de inicialização, memória, latência p50/p95 de teclado, dependências
e esforço de manutenção (patchs e pontos de adaptação). Comparar Chromium e Firefox,
avaliar Safari/telefone; documentar ambiente, versão e limitações. O ensaio não prova
viabilidade até executar esses testes. A escolha de integração/adaptação vs. extração
seletiva vs. editor próprio depende dos resultados, não de promessa do fornecedor.

Em qualquer caso, o LaTeX é o formato guardado.

**L4b.1 — integração do editor visual: requisitos que ficaram do ensaio.** Nenhum está feito. O registro das
medições e dos limites continua na [investigação, §7.2.2](EEVL-LECTURE-RESEARCH.md#722-ensaio-l4b0-resultados-29-e-30122026).

- [ ] **Equivalência do LaTeX.** Validar a estrutura, com normalização conservadora que preserve o agrupamento e os
  espaços com significado. O comparador do ensaio tira todas as chaves e espaços, e por isso aceita como iguais
  `x^{12}` e `x^12`, `\frac{ab}{c}` e `\frac{a}{bc}`, `\text{a b}` e `\text{ab}`. Incluir esses três casos nos testes.
- [ ] **Fonte original e alternativa segura.** Preservar o LaTeX original e oferecer a edição só em LaTeX para o que for
  incompatível ou ambíguo, também com comandos digitados ou colados direto no campo visual: o filtro do ensaio só
  age ao abrir o LaTeX.
- [ ] **`\doubleprime`.** Converter para `''` antes de guardar, porque o KaTeX não o desenha.
- [ ] **Ensaio hostil.** Fazer o teste falhar se algo for executado, se surgir um nó suspeito ou um pedido de rede em
  qualquer esquema pertinente, e não só `https`, e inspecionar as regras CSS geradas. Sem relaxar a CSP.
- [ ] **Plataformas.** Validar Safari, celular de verdade, leitor de tela e teclado, IME e o foco no Firefox em janela comum.
- [ ] **Sessões longas.** Avaliar o crescimento da memória e das regras CSS, e descartar as que não têm uso, se necessário.
- [ ] **Versão do MathLive.** Repetir os ensaios de compatibilidade e de segurança a cada atualização do pacote.

### 7.3 HTML como formato nativo; migração de aulas existentes **[Proposta]**

**Decisão revista pelo autor (31/12/2026):** a decisão inicial de 19/12/2026 de não planejar
importadores passa a admitir e priorizar a **importação direta de `.pptx`**, para reduzir a barreira
à adoção pelos professores que já possuem suas aulas em PowerPoint. **O destino das aulas continua
sendo o HTML**, que comporta as aplicações JavaScript interativas. Não se planeja exportar de volta
para PowerPoint/ODP, nem importar `.odp` nesta etapa. A migração por IA permanece complementar,
inclusive para outros formatos (PDF, ODP) e para enriquecimento pedagógico. A importação PPTX deve
ser local e determinística, sem IA ou servidor obrigatório; ver 7.3.1. O professor edita a aula nativa
resultante no Lecture, com equações em LaTeX, tema próprio e simuladores no lugar de figuras estáticas.
Consequências para o desenho:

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

#### 7.3.1 Importação de PowerPoint (PPTX): reduzir a barreira de adoção **[Proposta de 31/12/2026]**

**Objetivo:** permitir que o professor abra uma apresentação de sua autoria em `.pptx` no
Lecture e obtenha uma aula HTML nativa, editável e pronta para receber exercícios,
simuladores, narração e, quando disponível, exportação SCORM. Não exigir reconstrução
manual dos slides, envio a um serviço externo, conta de IA ou alteração do arquivo original.
É uma prioridade de adoção (P1), independente e paralela às entregas L11j/L11k.1; não as bloqueia.

**Ensaio feito em 31/12/2026:** [resultados e recomendação](EEVL-LECTURE-PPTX.md), a leitura do
PPTX2HTML com um adaptador próprio. Falta a decisão do autor e o teste com aulas reais.

**L1c.0 — prova de conceito e seleção técnica.** Comparar interpretadores existentes antes
de implementar OOXML do zero. Inventariar equivalentes internos (ZIP, imagens, SVG, HTML,
LaTeX, fontes e objetos) e preferir extrair o modelo de apresentação, não adotar um player ou
um editor externo. Candidatos localizados em 31/12/2026 (licença declarada em LICENSE e/ou
package.json; documentação/API e dependências consultadas, **sem ensaios de execução**):

| Projeto | Licença declarada | API/abordagem a investigar | Dependências de execução declaradas |
|---|---|---|---|
| [g21589/PPTX2HTML](https://github.com/g21589/PPTX2HTML) | MIT | `loadPresentation` / modelo; `renderSlides` para referência visual; diagnósticos | Nenhuma na versão 1.0.0 inspecionada |
| [meshesha/PPTXjs](https://github.com/meshesha/PPTXjs) | MIT | Modelo de documento, parser e renderer HTML/SVG; versão 2.0.0-alpha.0 inspecionada | fflate |
| [fefeding/pptx-parser](https://github.com/fefeding/pptx-parser) | MIT | `pptxToJson`, modelo semântico e notas; testar parser isolado do restante | JSZip, tinycolor2, docx, pdf-lib, fontkit, marked, parse5 no pacote completo |
| [aiden0z/pptx-renderer](https://github.com/aiden0z/pptx-renderer) | Apache-2.0 | `parseZip` / `buildPresentation`, HTML/SVG, OMML parcial e comparação visual com PowerPoint | echarts, jszip, mtx-decompressor |
| [javier-mora/pptx-to-html](https://github.com/javier-mora/pptx-to-html) | MIT | `pptxToHtml`, alternativa simples para slides posicionados | JSZip |
| [mdurbar/pptx-viewer](https://github.com/mdurbar/pptx-viewer) | MIT | `extractPPTX` / `parsePPTX` independentes do player | fflate |

Começar pelos quatro primeiros; usar os outros como alternativas de menor escopo. Avaliar
fidelidade real, capacidade de extrair dados estruturados, OMML e notas, manutenção, estabilidade
da API, tamanho de download, memória/tempo, CSP e isolamento, ausência de rede durante a
importação, licenças transitivas por arquivo e proveniência. A versão/commit e todos os avisos
de licença devem ser registrados antes de incorporar código. Preferir módulo vendorizado local,
carregado sob demanda, com adaptador pequeno e reproduzível; não incluir CDN, jQuery,
player/animador/editor externos ou dependências de conversões não usadas sem justificativa.
O resultado do ensaio é a escolha documentada de um candidato (ou a decisão de não adotar
nenhum); não pressupor que as capacidades anunciadas foram verificadas.

**L1c — primeira versão de importação PPTX.** Usar um adaptador do modelo OOXML para o modelo
nativo do Lecture (L1/L1b/L2/L4), com validação e serialização HTML já existentes.
Na ação de importar, selecionar um `.pptx`, pré-visualizar slides e o relatório de conversão,
confirmar e abrir uma nova aula sem sobrescrever a atual; preservar o original. Importar
ordem e dimensões/proporção dos slides, textos e formatação suportada, imagens e recortes,
formas, linhas/setas e conectores suportados, posições, tamanhos, rotação, ordem de camadas,
cores/fundos, temas e notas do apresentador quando compatíveis; resolver herança de tema,
layout e mestre para o aspecto inicial, sem exigir editor de mestres. Guardar cada recurso
compatível como objeto nativo efetivamente editável (não uma imagem do slide inteiro).
Preservar a aparência inicial tanto quanto possível e permitir retomar o tema do Lecture.
Converter equações OMML para LaTeX **quando houver conversão validada**, mantendo fallback
visual e diagnóstico quando não houver.

**Equações do MathType (requisito acrescentado em 31/12/2026).** Distinguir OMML nativo de
matemática do Office, MathType legado (objetos OLE/CFB com dados MTEF, eventualmente
prévia WMF/EMF) e equações que chegam apenas como imagens/SVG ou de add-ins modernos.
Inspecionar relações e conteúdo do pacote para identificar a representação real, sem assumir
que todo objeto MathType é OMML nem que toda prévia gráfica contém MTEF. Priorizar extração
determinística MTEF → LaTeX (ou MTEF → MathML → LaTeX, reutilizando a infraestrutura de
equações do Lecture). Investigar [SheetJS/js-cfb](https://github.com/SheetJS/js-cfb)
(JavaScript, Apache-2.0, leitura de contêiner OLE/CFB), [zhexiao/mtef-go](https://github.com/zhexiao/mtef-go)
(Go, Apache-2.0, candidato de referência para decodificação MTEF → LaTeX) e
[jure/mathtype_to_mathml](https://github.com/jure/mathtype_to_mathml)
(Ruby/XSLT, MIT declarado no gemspec; dependências/proveniência ainda a auditar).
Não incorporar runtime Ruby/Go ou software proprietário MathType por padrão; avaliar
reaproveitamento seletivo/porta JavaScript ou WASM apenas se justificado e auditado.
Nenhum conversor MTEF foi validado neste levantamento. Criar corpus de PPTX reais com
MathType e OMML (frações, matrizes, integrais, símbolos gregos, vetores, subscritos e
sobrescritos, fontes especiais, equações aninhadas), comparar representação visual e
semântica e testar edição e persistência LaTeX. Não ativar OLE nem macros; limitar
extração binária. Quando a estrutura não for recuperável ou a conversão for incerta,
preservar prévia visual sanitizada, posicionamento e diagnóstico, com possibilidade
de substituição manual por LaTeX; OCR/IA apenas opcional com revisão do professor e
aviso de possíveis erros matemáticos. O suporte integral a MTEF não bloqueia a primeira
versão de importação, mas a preservação visual e a indicação explícita de que a
equação não é editável são critérios desde a primeira entrega.

Não prometer fidelidade total de fontes, agrupamentos,
SmartArt, gráficos, tabelas, transições e animações; fallback estático por objeto (imagem/SVG
sanitizado) quando possível, marcado como não editável estruturalmente, com relatório por slide
e elemento de aproximações, perdas e incompatibilidades. Não converter slides completos em
imagens como solução padrão. As capacidades complexas podem ser acrescentadas depois.

**Segurança:** PPTX é entrada ZIP/XML não confiável. Limitar tamanho comprimido e descomprimido,
quantidade de partes, profundidade/nós XML, mídia e dimensões; tratar caminhos inválidos,
relações externas, XML malformado, arquivos corrompidos e cancelamento. Não executar macros,
OLE/ActiveX, scripts, ações/hyperlinks perigosos nem buscar URLs externas automaticamente;
sanitizar HTML/SVG/links e conteúdo de notas pelo caminho existente, respeitar CSP e não
executar código importado na origem do editor. Informar recursos rejeitados. Preferir
processamento pesado em Worker quando compatível com o parser escolhido.

**Aceitação:** corpus autorizado de aulas reais de professores de diferentes áreas e formatos (incluindo MathType legado)
(16:9/4:3, texto português com acentos, equações, imagens, formas e notas); comparar imagens de
referência de PowerPoint/LibreOffice, dimensões e conteúdo estrutural, medir proporção de objetos
efetivamente editáveis, tempo/memória e tamanho do carregamento sob demanda. Confirmar edição
de texto/figuras/formas, salvar e reabrir HTML nativo sem perdas adicionais, apresentar em
Slides/Leitura, exportar PDF e acrescentar uma questão e um simulador; repetir com SCORM após
L11k.1 sem alterar a exportação existente. Testar fontes ausentes, objetos não suportados,
arquivo inválido e malicioso, CSP, offline e cancelamento. Registrar diferenças e testes não
executados. Manter a migração assistida por IA como opção para enriquecer o conteúdo.

### 7.4 O Lecture é um editor de aulas em HTML: trazer uma aula HTML já pronta **[Proposta, requisito do autor]**

**Requisito do autor (19/12/2026):** o Lecture é, antes de tudo, **um editor de aulas em HTML**. Uma pessoa pode
ter feito a aula em HTML **antes** (à mão ou com ajuda de IA), fora do Lecture, e depois **trazê-la para o editor e
continuar editando**. **O HTML é também a entrada**, não só a saída, independentemente do caminho de migração
por IA ou pelo importador PPTX da seção 7.3.1.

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
nível 2. Para HTML livre, o caminho é pedir à IA que gere HTML para o Lecture, não um importador universal.
O importador PPTX (7.3.1) é uma entrada estruturada específica, não uma exceção à convenção.

**Formato de registro (19/12/2026):** depois que a IA ou o importador PPTX converte uma aula para o HTML do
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
- **IA:** a IA é a ferramenta natural para levar o nível 3 ao nível 2 e enriquecer aulas importadas. O caminho
  PPTX estruturado (7.3.1) e a IA passam pelo mesmo **validador determinístico** (7.3).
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

**Decisões do autor em 27/12/2026** sobre tipos, imagens, Moodle, script oculto e respostas do aluno, registradas abaixo.

Inserir uma atividade no ponto da explicação em que o aluno deve fazer uma previsão,
executar um experimento ou interpretar um resultado. Permitir configurar enunciado,
alternativas, pistas, tentativas, explicação e momento de exibição da solução. A discussão
e as decisões estão na [issue #866](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/issues/866).

**Uso pretendido:** estudo formativo. A aula não mostra nota ao aluno; a que ela calcula é para o Moodle (L11j). Tudo funciona offline, no próprio HTML da aula.

#### 7.6.1 Tipos de questão

| Tipo | Como o aluno responde | Como a resposta é conferida |
| --- | --- | --- |
| Múltipla escolha (uma ou várias) | Marca alternativas | Gabarito, com feedback por alternativa |
| Verdadeiro ou falso | Marca V ou F | Gabarito |
| Numérica | Número com unidade | Tolerância absoluta e relativa (abaixo) |
| Resposta curta | Palavra ou expressão | Lista de respostas aceitas, com ou sem diferença de maiúsculas |
| Associação | Liga itens de duas colunas | Pares corretos |
| Dissertativa | Texto livre | Sem correção automática; o aluno compara com a resposta comentada |
| Cloze (lacunas) | Preenche lacunas num texto, cada uma de um tipo (numérica, curta, escolha) | Cada lacuna pela sua regra, como no Moodle |
| Calculada | Número com unidade, para parâmetros sorteados | Script do professor calcula a referência; tolerância |
| Múltipla escolha calculada | Escolhe entre alternativas geradas pelo script | Script do professor gera a correta e os distratores |
| Exercício com algoritmo | Escreve uma função no EEVL Scripts | Função do aluno e do professor rodam com os mesmos parâmetros sorteados; saídas comparadas na tolerância |

- **Resposta numérica.** Definir unidade e tolerâncias. Aceitar quando a diferença absoluta
  for menor ou igual ao maior valor entre a tolerância absoluta e a relativa multiplicada
  pelo módulo da referência. Testar os limites e a referência zero.
- **Questão parametrizada.** Sortear valores em intervalos **e passos** definidos pelo
  professor e manter a mesma instância durante as tentativas. O aluno pode pedir uma nova
  variante, e a solução é recalculada. Sem identidade do aluno no HTML offline, a semente fica
  no armazenamento local do navegador. Aula, questão e variante têm identificadores estáveis
  (com a versão da questão), para que respostas guardadas de uma versão anterior não sejam
  aplicadas a outra.
- **Imagens e equações.** Enunciado, alternativas, lacunas do Cloze, feedback e resposta
  comentada aceitam imagem e LaTeX, com o que a [convenção HTML](EEVL-LECTURE-FORMAT.md) já
  define para texto: `img` ou `figure` com `alt` (arquivo ao lado ou Base64) e `data-math`.
- **Compatibilidade com o Moodle.** A maior parte das questões deve ter equivalente no Moodle
  e seguir os campos dele onde houver (enunciado, alternativas, notas parciais, feedback,
  tolerâncias, unidades, curingas da calculada). Ficam de fora as que dependem de scripts
  complexos do EEVL Scripts para calcular a resposta ou de funcionalidades sem equivalente.
  Planejar a exportação seletiva Moodle XML como complemento ao SCORM (7.6.8); importação de questões e GIFT ficam para
  decisão futura, sem restringir o formato nativo do Lecture.
- **Laboratório.** Vincular a questão à sessão e à grandeza medida. Por exemplo, prever
  a ondulação pico a pico da corrente de um Buck em condução contínua, simular e comparar
  com um período em regime permanente. Invalidar a medição se o circuito mudar. Distinguir
  simulação indisponível de resposta incorreta.

#### 7.6.2 Script do professor

O script do professor é uma função com nome e assinatura fixos, por exemplo
`function [y1, y2] = resposta(R, C, Vin)`, com as entradas na ordem dos parâmetros declarados
na questão. Ele roda pelo caminho já existente em `assets/js/script/exec/function-module.js`
(`compileScript`, `loadModule`, `bindFunction`): tradutor, Worker por Blob URL e CSP sem
`unsafe-eval`. Nenhum motor novo é necessário.

- **Sem WebAssembly.** O EEVL Scripts já compila o script para JavaScript. Compilar para WASM
  exigiria outro compilador e esconderia o algoritmo no mesmo nível que a cifra abaixo.
- **Sem JavaScript gravado.** O [AGENTS.md](../AGENTS.md) exige que todo JavaScript executado
  venha do tradutor a partir de AST validada. O arquivo guarda o código-fonte, e o tradutor o
  compila na hora de rodar.
- **Tamanho.** Tradutor, runtime e core somam cerca de 1,4 MB sem minificar. A aula completa
  deve embutir só o necessário para executar, sem editor nem figuras; a leve carrega do site.
  Medir antes de prometer (seção 8.2).

#### 7.6.3 Script oculto

O arquivo da aula guarda duas cópias do script, geradas pelo Lecture ao salvar:

1. **Cópia de edição**, cifrada com a senha do professor (AES-GCM pela WebCrypto, chave
   derivada por PBKDF2-SHA-256 com sal aleatório e muitas iterações, gravados junto). A senha
   nunca vai no arquivo. Só quem tem a senha abre e edita o script no Lecture.
2. **Cópia de execução**, cifrada com uma chave aleatória gravada no próprio arquivo. Serve só
   para o Lecture do aluno rodar a conferência. É ofuscação contra o aluno comum: o Lecture
   nunca a mostra nem deixa editar, mas quem souber depurar JavaScript chega nela.

Decisões do autor:

- A senha é **opcional** e **uma por aula**. Sem senha, o script fica visível no editor, para
  listas abertas.
- O editor impõe um **tempo de espera crescente** entre tentativas erradas. Isso só vale pela
  interface: quem copia o arquivo testa senhas fora do Lecture, e aí a defesa é o custo do
  PBKDF2 e a força da senha.
- Ao criar a senha, o editor **avisa para não reutilizar** uma senha de outro lugar, porque a
  proteção do arquivo não é forte o bastante para isso.

Para a cópia de execução não vazar pela interface: decifrar dentro do Worker e passar o texto
direto ao tradutor; rodar no modo rápido, sem depuração, sem workspace publicado e sem
figuras; mostrar erros genéricos, sem linha nem trecho do código. A chave da cópia de execução
está no próprio HTML: isso é ocultação na interface, não confidencialidade nem controle
antifraude, e por isso o uso continua restrito ao estudo formativo.

**Execução.** Definir tempo máximo, limite de memória (o navegador não limita a memória de um
Worker; ver [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md), seção 4) e cancelamento por `terminate()`. A
função do professor e a do aluno rodam em Workers separados, sem estado compartilhado.

Sem a senha, a cópia de edição não abre (a de execução continua rodando). O editor avisa na
primeira vez e oferece exportar o script em claro (`.evls`), que também serve para o
professor trabalhar com uma IA, que não lê a cópia cifrada. Ao importar um `.evls`, o
Lecture regenera as duas cópias juntas, para que nunca fiquem com versões diferentes do script.

#### 7.6.4 Exercício com algoritmo

O aluno escreve, no EEVL Scripts embutido (L7), uma função com a mesma assinatura da do
professor. O Lecture sorteia casos, roda as duas e compara as saídas na tolerância. O
professor escolhe, em cada exercício, **quantos casos** conferir (sem limite fixo pequeno) e
se o aluno vê **a entrada que falhou e o valor esperado** ou só "errado".

Antes de comparar, validar formato e dimensão das saídas, tratar `NaN` e `Inf` explicitamente
e incluir casos-limite (por exemplo extremos dos intervalos e zero). A comparação numérica usa
a mesma regra de tolerância da resposta numérica.

#### 7.6.5 Respostas do aluno

As respostas ficam guardadas no navegador entre aberturas do arquivo, com um botão para
recomeçar, e o aluno pode imprimi-las. Testar armazenamento negado ou indisponível e a
reabertura em `file://` e no Moodle; quando não for possível guardar, avisar o aluno.

**[Proposta de 30/12/2026]** Exportar os resultados do aluno em formato portátil, para entrega
como arquivo ou texto em tarefa no Moodle, inspeção ou validação por outro sistema. Estudar
separadamente o envio automatizado de notas formativas via SCORM (7.6.8). A correção por IA
pode ser estudada para respostas abertas, sem substituir critérios determinísticos.

**Opção futura para avaliações:** não guardar o script no HTML do aluno. O professor gera no
Lecture N conjuntos de parâmetros, e o HTML leva só os parâmetros e o hash de cada resposta
arredondada na tolerância. O formato deve deixar espaço para isso. É **hipótese a validar**,
não garantia: igualdade de hash não reproduz a tolerância absoluta e relativa (há fronteiras
de quantização), e respostas simples podem ser descobertas por enumeração.

#### 7.6.6 Regras gerais

Preferir regras declarativas e JavaScript de execução conhecido. Isolar código importado
conforme 7.4, inclusive na prévia de questões. Não ativar scripts desconhecidos ao salvar.
Gabaritos locais são inspecionáveis. Usar a correção local para estudo formativo e retirar
notas privadas antes de compartilhar o arquivo.

#### 7.6.7 Etapas (detalham L11)

| # | Etapa | Depende de |
| --- | --- | --- |
| L11a | Especificação do objeto de questão na convenção HTML v1, tipos, conferência, cópias cifradas e diagnósticos: [proposta das questões](EEVL-LECTURE-QUESTIONS.md). | este plano |
| L11b | Modelo e validação das questões locais (escolha, V/F, numérica, curta, associação, dissertativa, Cloze), sem UI; ida e volta; campos alinhados ao Moodle. **[Verificado]** Também confere as respostas. [Detalhes](EEVL-LECTURE-QUESTIONS.md#no-código) | L11a |
| L11c | Aluno responde às questões locais na apresentação e no HTML baixado; respostas guardadas, recomeçar e imprimir; pt-BR, en e es. **[Verificado]** no Chrome. O guia para IA ensina a escrevê-las | L11b, L3 |
| L11d | Editor das questões locais (formulário, imagens e LaTeX). **[Verificado]** no Chrome: [formulário](EEVL-LECTURE-QUESTIONS.md#formulário-do-editor), prévia e avisos em Conferir aula | L11b, L4 |
| L11e | Conferência por script num Worker do HTML da aula. **[Verificado]** no Chrome e no Firefox, como arquivo e em quadro isolado; [tamanho, tempo e limites](EEVL-LECTURE-QUESTIONS.md#execução). Falta o Moodle | L11b, L10 |
| L11f | Questão calculada e múltipla escolha calculada. **[Verificado]** no Chrome: aluno, formulário no editor e teste de 200 variantes | L11e |
| L11g | Script oculto: cópias cifradas, senha opcional por aula, espera entre tentativas, aviso de reutilização, erros genéricos, exportação em claro. **[Verificado]** no Chrome, com a senha no editor. Falta o Moodle | L11f |
| L11h | Exercício com algoritmo: editor do aluno, N casos e feedback escolhidos pelo professor. **[Verificado]** no Chrome: aluno, formulário e 1000 casos. O aluno escreve num campo de código da própria aula, que funciona sem internet, e não no EEVL Scripts do site | L11g, L7 |
| L11i | **Exportar questões Moodle XML** (complementar, depois do SCORM): seleção, equivalência por questão e relatório de incompatibilidades; importar o resultado no banco do Moodle real; tipos locais [feitos em 30/12/2026](EEVL-LECTURE-MOODLE-XML.md), e [calculadas](EEVL-LECTURE-MOODLE-XML.md#calculadas) em 31/12/2026 | L11b–L11h |
| L11j | **Núcleo de pontuação e resultados portáteis** (prioridade para SCORM): contrato versionado, respostas, variantes, medições disponíveis e notas locais; exportação manual e hash de integridade podem vir depois do núcleo | L11c, L11f, L11h |
| L11k | **Exportação SCORM 1.2 (prioridade de curto prazo)**: protótipo isolado com fluxo básico validado no Moodle da UFSM em 30/12/2026 (inclusive perfil de aluno); exportação da aula inteira, com nota formativa, [feita em 30/12/2026](EEVL-LECTURE-SCORM.md) | L11k.0 validado no fluxo observado; exportador após núcleo L11j e exportação HTML existente (L10), sem depender de L11i |
| L11l | **Investigar validação de notas no servidor** (plugin Moodle ou LTI 1.3/AGS), sem compromisso de implantação ou backend obrigatório no EEVL | L11j |
| L11m | **Rubricas estruturadas** para dissertativas e reutilização em outras atividades: critérios, níveis, pesos e avaliação manual/autoavaliação. L11m.0 [feita em 01/01/2027](EEVL-LECTURE-QUESTIONS.md#critérios-de-avaliação): critérios com pontos, autoavaliação fora da nota, papel e Moodle XML | L11d, núcleo L11j |
| L11n | **Projetos multietapas**: primeiro uma aula comum com atividades, rubricas opcionais, ferramentas existentes e entrega manual; agrupar etapas, dependências e revisão avançada somente depois de validar a necessidade | L11m, L11j; L8 para sessões/medições |
| L11o | **Correção assistida por IA e em lote** por rubricas, revisão do professor e publicação de resultados; integração Moodle posterior | L11m, L11n para projetos; L11j e L11k para registro de desempenho |

#### 7.6.8 Interoperabilidade com Moodle (proposta de 30/12/2026)

**Duas integrações distintas:** Moodle XML leva as **questões do professor** ao banco de questões
para uso em questionários nativos; um relatório de resultados ou SCORM leva o **desempenho do aluno**
em uma aula do Lecture. A exportação XML não envia notas nem equivale a exportar a aula inteira.
Manter o HTML nativo como fonte; não limitar novas funcionalidades do Lecture ao subconjunto do Moodle.

**Prioridade revista em 30/12/2026:** SCORM 1.2 é a primeira integração Moodle, pois preserva
os exercícios próprios do Lecture (incluindo algoritmos e simulações quando disponíveis) e
transmite o desempenho diretamente ao livro de notas, sem exigir plugin ou servidor próprio.
O autor confirmou que a atividade SCORM está habilitada no Moodle da UFSM (formulário aceita ZIP,
limite observado de 50 MB). Em 30/12/2026, a execução do protótipo isolado confirmou a viabilidade
no fluxo real observado (ver registro de L11k.0 abaixo). Isso não equivale a validar o exportador
ou os simuladores do Lecture. Ordem de entrega: L11k.0 (fluxo básico validado) → núcleo de
pontuação de L11j → L11k.1 (exportador da aula) → L11i
(Moodle XML complementar). A exportação manual de resultados e o hash de L11j não bloqueiam o SCORM;
L11l continua investigação posterior. Manter os identificadores de etapas para rastreabilidade.

**L11i — Moodle XML (complementar).** No editor, oferecer exportação das questões da aula ou de uma seleção em
arquivo XML UTF-8. Usar o modelo validado de questões (sem depender do DOM de apresentação).
Preservar enunciados, alternativas, notas parciais, tolerâncias, unidades, feedback, imagens,
LaTeX e categorias quando houver equivalência comprovada. O resultado é importado pelo professor
no banco de questões do Moodle, que fica responsável pelas tentativas e notas do seu questionário.
Começar pelos tipos locais compatíveis; tratar calculadas em uma PR subsequente apenas quando
o script puder ser convertido para fórmulas e conjuntos de dados equivalentes. Ver a
[tabela e critérios por tipo](EEVL-LECTURE-QUESTIONS.md#equivalência-com-o-moodle).
Não exportar automaticamente exercício com algoritmo, scripts arbitrários, questões dependentes
de simulação ou outros recursos sem equivalência validada. A decisão é por questão, não apenas
por tipo. Antes de baixar, informar questões exportáveis e incompatíveis (ID, slide, razão
e diferenças conhecidas); permitir seleção e confirmação explícita de qualquer aproximação
opcional, desativada por padrão. Não perder funcionalidade em silêncio, exportar notas falsas,
expor senha/chave ou transformar uma questão incompatível em dissertativa sem decisão do professor.
Se nenhuma questão puder ser exportada, informar o motivo, sem oferecer arquivo vazio como sucesso.
A exportação de gabaritos é ação exclusiva da interface de autoria; não enviar o XML ao aluno.

**Feito em 30/12/2026**, para os sete tipos locais, em **Mais → Exportar questões para o Moodle (XML)**, e
conferido num Moodle 4.5 instalado só para isto: ver [As questões no banco do Moodle](EEVL-LECTURE-MOODLE-XML.md).
As calculadas em que o script é uma fórmula foram [feitas em 31/12/2026](EEVL-LECTURE-MOODLE-XML.md#calculadas).
Falta repetir num Moodle institucional.

**L11j — contrato portátil de resultado.** Definir versão e esquema JSON independentes do Moodle,
com ID da aula (reusar `data-lesson-id`), revisão da atividade/questões, identificador da tentativa,
respostas efetivamente conferidas, parâmetros/variantes utilizados, medições quando disponíveis,
pontuação local por questão e total (obtida/máxima, incluindo pesos definidos pelo professor),
estado de conclusão e distinção entre questão não respondida, pendente de correção humana ou
incorreta. Definir antes a política de tentativas (por exemplo, última ou melhor), pontuação,
arredondamento e revisão de conteúdo. Oferecer download e opção de copiar quando o tamanho
permitir; a entrega em tarefa no Moodle é inicialmente manual. Não incluir gabaritos, scripts
do professor, credenciais ou histórico de simulação desnecessário. Identificação de aluno
opcional e mínima para o arquivo local; na integração, associar à identidade autenticada pelo Moodle.
Sem transmissão automática na aula HTML normal. Um SHA-256 de serialização canônica pode
detectar corrupção acidental e identificar a versão/tentativa, **não autenticar a nota**:
o aluno controla o navegador e pode recalcular o hash. Não confundir com assinatura ou
com o hash de gabarito da hipótese em 7.6.5.

**L11k — SCORM 1.2 (prioridade).**

- **L11k.0 — prova de viabilidade independente (fluxo básico validado em 30/12/2026).** O pacote
  experimental `EEVL-Lecture-SCORM-Teste.zip` (~7,3 kB) contém `imsmanifest.xml` na raiz e um SCO
  autocontido em HTML/JS, com três questões de sistemas discretos: múltipla escolha (30 pontos),
  cálculo numérico (30) e ajuste de parâmetro com gráfico interativo (40). Não utiliza o exportador
  ou os motores de simulação do Lecture. O adaptador usa a API SCORM 1.2 do Moodle para pontuação,
  conclusão e retomada (`cmi.core.score.raw`, `cmi.core.lesson_status` e `cmi.suspend_data`).
  Antes do teste institucional, foram verificados o ZIP, o cálculo de notas e a comunicação
  com uma API simulada. Não houve alteração administrativa nem instalação de plugin adicional.

  **Registro experimental — Moodle da UFSM, 30/12/2026.** Evidências: capturas do relatório
  SCORM e da página de entrada da atividade fornecidas pelo professor; confirmações do professor
  durante os testes; confirmação posterior do professor de que um aluno também validou a atividade.
  Não publicar capturas com dados pessoais nem identificar o aluno.

  | Verificação | Resultado observado |
  | --- | --- |
  | Importação do ZIP e abertura do HTML no Moodle | OK |
  | Exercícios interativos e envio automático de nota | OK: registro de 70/100 no relatório da tentativa do professor |
  | Identidade da sessão, número e horários da tentativa | OK: relatório do Moodle |
  | Página da atividade, nota recebida e política de tentativas | OK: 70%, tentativas ilimitadas, maior tentativa |
  | Nova tentativa | OK: inicia sem respostas anteriores |
  | Retomada da tentativa incompleta após sair e voltar ao Moodle | OK: valores anteriores preservados |
  | Tela cheia | OK, segundo confirmação do professor |
  | Acesso/validação com perfil de aluno real | OK, segundo confirmação do professor; não há relatório individual detalhado de cada teste do aluno |

  **Limites e verificações remanescentes:** versão exata do Moodle, publicação da nota no livro
  geral de notas (distinto do relatório SCORM e da nota recebida na atividade), nova janela,
  comparação de notas entre diferentes contas/tentativas, falhas de rede, dispositivos/navegadores
  e limites de persistência ainda não foram documentados em detalhe. O SCORM 1.2 padroniza
  4096 caracteres em `suspend_data`; não presumir que circuitos e scripts inteiros cabem nesse
  campo. O Moodle mostrou controles próprios de navegação; para um SCO por aula, recomendar
  ao professor ocultá-los em Aparência → Mostrar navegação → Não, mantendo os controles do Lecture.
  Um [segundo ensaio](EEVL-LECTURE-SCORM.md), com uma aula do Lecture num Moodle 4.5 instalado só para isto,
  cobriu parte desses itens: livro de notas, nova janela, duas contas, falhas de rede e limite de `suspend_data`.
  Na UFSM, eles continuam por conferir.
  O experimento sustenta avançar para L11j e L11k.1, sem declarar compatibilidade integral ou
  segurança de notas calculadas no cliente. Repetir os testes com aulas produzidas pelo exportador.
- **L11j — núcleo de scoring.** Reusar a correção existente, definir pontuação por questão e total
  ponderado, questões de prática sem nota, notas parciais, não respondidas/pendentes e regras de
  tentativas. Propor pesos iguais como padrão, configuráveis pelo professor, e uma escala normalizada
  de 0–100 para SCORM. Definir com os autores a política de pontuação antes de implementar; não
  alterar a correção individual existente. Separar pontuação, exportação manual e transporte SCORM.

  **Feito em 30/12/2026:** a nota por questão e o total de 0 a 100, com peso e desconto por erro no
  editor e no formato, e o evento `eevl-lecture-result`, que o adaptador SCORM vai ouvir. Fica a melhor
  resposta; ver a solução ou gastar as tentativas encerra a nota; a aula não a mostra ao aluno. As regras
  estão em [Nota da aula](EEVL-LECTURE-SCORE.md). Falta, nesta etapa: respostas, variantes e medições no
  resultado, e o arquivo para o aluno entregar, com o hash.
- **L11k.1 — exportador da aula inteira.** No menu de exportação, gerar ZIP com manifesto e o HTML
  completo da aula (e recursos necessários, se não embutidos), com um SCO por aula na primeira versão.
  Reusar o motor de apresentação, modos Slides/Leitura, exercícios, simuladores, áudio e tela cheia;
  acrescentar somente o adaptador SCORM. Sem duplicar o documento ou converter questões para Moodle XML.
  Manter o aluno na sessão SCORM iniciada pelo Moodle ao alternar modos ou tela cheia; se esta
  for bloqueada, orientar a configuração de nova janela pelo Moodle, sem abrir um HTML desconectado.
  Validar armazenamento/resumo de progresso nos limites do SCORM, reabertura e falha de envio;
  não exigir que o aluno informe matrícula, copie código ou entregue arquivo quando conectado.
  Avisar sobre tamanho do ZIP antes de baixar (limite do ambiente é configurável); não prometer
  funcionamento offline de simuladores que dependem do site. Não alterar a exportação HTML ou PDF.

  **Feito em 30/12/2026**, em **Mais → Exportar para o Moodle (SCORM)**, e conferido num Moodle 4.5
  instalado só para isto: ver [A aula dentro do Moodle](EEVL-LECTURE-SCORM.md). Falta repetir no Moodle
  da UFSM, em celular e nos outros navegadores.

Reportar
pontuação e conclusão (por exemplo, `cmi.core.score.raw` e `cmi.core.lesson_status`),
respeitando as regras de tentativas e a escala configuradas; só confirmar envio após retorno
do ambiente. Se aberto fora do Moodle ou sem serviço disponível, manter o estudo local,
avisar e oferecer o resultado portátil, sem presumir sincronização. Não inventar nota para
questões que aguardam correção. Usar para avaliação formativa: SCORM não torna confiável
um resultado calculado no cliente. Validar antes de ampliar aos simuladores dependentes de rede.

**L11l — avaliação formal (investigação posterior).** Um plugin Moodle ou serviço LTI 1.3
com Assignment and Grade Services (AGS) pode associar a tentativa a aluno autenticado e
recalcular as respostas por regras/variantes autorizadas no servidor antes de registrar nota.
IDs, timestamps, medições e hashes enviados pelo navegador são dados não confiáveis;
tratar adulteração, reenvios, duplicação, versões incompatíveis, limites de tamanho,
acesso e privacidade. Para simulações/algoritmos, validar independentemente entradas e
resultados e definir execução isolada e limitada; não executar código arbitrário no Moodle.
Credenciais e chaves privadas nunca entram no HTML. Requer autorização da instituição e
decisão separada sobre implantação, infraestrutura e operação. LTI e SCORM não são formatos
equivalentes; nenhum deles é obrigatório para abrir uma aula.

**Aceitação e testes** (os do XML, [feitos num Moodle 4.5 local](EEVL-LECTURE-MOODLE-XML.md#o-que-foi-conferido)): importar XML real no Moodle de teste, conferir enunciados,
gabaritos e notas (inclusive respostas erradas e parciais, tolerâncias e unidades) e registrar
a versão do Moodle e as diferenças. Testar XML válido, escaping, acentos, imagens e LaTeX,
casos incompatíveis, seleção, exportação vazia e não alteração da aula. Para resultados,
testar contrato, tamper/hash, revisão da aula, variantes, tentativa interrompida, correção
manual e offline, sem afirmar autenticidade. Para SCORM, testar lançamento e livro de notas,
conclusão, reabertura, múltiplas tentativas, falha de comunicação, duas contas de teste e
comportamento fora do Moodle; conferir CSP, Workers, celular e limites de upload. Não declarar
compatibilidade completa antes de verificação em uma instalação real.

Referências oficiais: [Moodle XML](https://docs.moodle.org/en/Moodle_XML_format),
[SCORM e notas](https://docs.moodle.org/en/SCORM_FAQ),
[LTI External tools](https://docs.moodle.org/en/LTI_External_tools) e
[Assignment and Grade Services](https://standards.1edtech.org/lti/specifications/services/assignments_grades/assignment-grade-services-spec).

#### 7.6.9 Rubricas e projetos multietapas (proposta de 30/12/2026)

A dissertativa tem enunciado, resposta comentada e, desde 01/01/2027, os
[critérios da L11m.0](EEVL-LECTURE-QUESTIONS.md#critérios-de-avaliação). Não tem correção automática. Acrescentar uma infraestrutura genérica de avaliação no modelo nativo
HTML do Lecture, reutilizável por diferentes áreas de conhecimento, sem limitar o modelo
ao Moodle. Implementar após o núcleo de pontuação L11j, de maneira incremental, sem bloquear
o protótipo SCORM L11k.0 nem a exportação das questões autocorrigíveis.

**Decisão de escopo (30/12/2026):** implementar a menor versão pedagogicamente útil.
O Lecture concentra-se em autoria, apresentação, execução e avaliação de experiências
educacionais; o Moodle continua responsável pela gestão de alunos, prazos, entregas e notas.
As capacidades avançadas descritas a seguir são visão de evolução, não critérios
obrigatórios da primeira versão. Ordem incremental:

1. L11k.0 (fluxo básico validado em 30/12/2026) → L11j/L11k.1: pontuação dos exercícios
   autocorrigíveis e exportação HTML completa, sem depender de rubricas/projetos nem de IA.
2. L11m.0: rubrica simples e opcional por atividade — lista de critérios, descrição,
   pontos máximos, pontos atribuídos e comentário. Autoavaliação identificada como tal
   ou correção pelo professor, sem serviço novo. Níveis avançados, modelos reutilizáveis
   e critérios híbridos ficam para expansão posterior.
3. L11n.0: o projeto é uma aula HTML normal; cada slide pode ser uma etapa, cada
   atividade pode valer pontos e ter uma rubrica opcional. Reusar navegação, questões,
   sessões, FastSim e Scripts já existentes; o aluno pode criar o circuito/modelo ou
   código e executá-lo usando as interfaces existentes (integral/parcial, conforme
   disponibilidade). Usar exportações de arquivos e entrega manual em uma tarefa
   do Moodle para artefatos, com identificação suficiente para revisão; sem novo
   backend, workflow de aprovações, editor de projetos, formato de projeto ou sistema
   de arquivos próprio. Somar pontos uma única vez e distinguir pendente de zero.
   Não exigir vínculo automático de arquivo, reenvio de nota SCORM já encerrada ou
   correção de anexos para declarar esta primeira versão funcional.
4. Só após experiências reais de ensino: avaliar necessidade de agrupamento explícito
   de atividades em etapas, rubrica global, dependências/bloqueios, versionamento
   de entregas, rastreabilidade e validação automática de artefatos, integração de
   correção em lote e IA (L11o). Não criar esses mecanismos por antecipação.

**Aceitação mínima L11m.0/L11n.0:** uma aula normal com questões pontuadas e rubrica
opcional permanece editável e abre após salvar, o aluno cria e executa um circuito e um
script com as ferramentas atuais, entrega os arquivos pela tarefa Moodle existente e
o professor consegue identificar o material e avaliar pelos critérios. Agregar pontos
automáticos sem duplicação e sem inventar nota para avaliação pendente; testar regressão
das aulas sem rubricas. A lista de aceitação ao final de 7.6.9 refere-se exclusivamente
às ampliações, não ao MVP.

**L11m — rubrica (visão de evolução).** O professor define critérios com ID estável, descrição, evidência esperada,
pontuação máxima/peso e, opcionalmente, níveis de desempenho com descritores e pontos.
Permitir critérios de pontuação contínua ou níveis discretos; evitar dupla aplicação de
pesos. Validar máximos, níveis, limites, IDs, edição e revisão, sem modificar retroativamente
uma tentativa já avaliada. A rubrica é estruturada e editável visualmente, não apenas texto do
gabarito; sua representação exata e evolução de versão serão definidas com testes de
ida e volta no HTML. Permitir copiar/reusar rubricas e configurar visibilidade de
critérios/descritores e do comentário docente; não colocar segredos no HTML do aluno.
Modalidades por atividade/critério: prática sem nota; autoavaliação (identificada como tal);
avaliação humana; sugerida por IA (revisão do professor); avaliação automática objetiva
por regras declarativas ou scripts existentes, quando pertinente. Uma mesma atividade
pode combinar critérios de diferentes modalidades. Registrar pontos e evidências por
critério, avaliador/tipo, estado e revisão; distinguir ausente, resposta entregue
aguardando correção, zero efetivamente atribuído e nota concluída. Autoavaliação não é
nota docente por padrão. Feedback da rubrica deve ser acessível em todos os modos relevantes.

**L11n — projeto multietapas (visão de evolução após L11n.0).** Um projeto é uma atividade composta por etapas com objetivos,
instruções e entregáveis, não necessariamente um tipo de questão monolítico. Reusar objetos
e questões existentes em um ou mais slides, código, simulações e sessões compartilhadas.
O professor define a ordem, as dependências (opcionais) e se o aluno pode revisitar/editar
etapas anteriores; o padrão não deve impedir navegação livre. Cada etapa aceita vários
critérios e evidências (respostas, cálculos, arquivos/modelos quando aplicável, código
e resultados, medições, gráficos, texto ou justificativa); pode ser apenas prática,
ter correção automática ou aguardar avaliação humana/IA. Prever também rubrica global para
qualidade, coerência, documentação e integração do projeto. Definir pesos por etapa e
critérios globais, totalizar uma única vez sem duplicar pontos já avaliados por questão.
O contrato deve permitir projetos de diferentes disciplinas; um modelo FastSim ou arquivo
EEVL Scripts é apenas um exemplo de evidência, não requisito para usar a funcionalidade.

- **Autoria de artefatos pelo aluno (requisito do autor):** permitir iniciar uma etapa com
  Canvas FastSim vazio ou modelo inicial fornecido pelo professor, inserir/ligar/configurar
  componentes, simular e consultar gráficos/medições na própria atividade. No EEVL Scripts,
  criar ou editar um script (em branco ou a partir de um modelo), executar e consultar
  workspace e figuras. O professor escolhe edição completa, controles limitados ou
  visualização conforme o objetivo. Para edição extensa, permitir acesso ao workspace
  completo com retorno/entrega explícitos, sem prometer sincronização inexistente.
  Reusar os contratos de sessões, arquivos e estado; preservar separadamente o modelo
  inicial do professor e o trabalho do aluno, inclusive entre etapas/slides, sem reescrever
  a aula original. Registrar uma entrega identificável do `.evlm` ou script `.evls`/texto,
  parâmetros, condições de simulação e evidências selecionadas, vinculando os resultados
  à versão realmente executada; permitir ao professor reabrir e reproduzir a entrega
  quando aplicável. Uma alteração após simular marca resultados anteriores como
  desatualizados. Critérios podem conferir desempenho (por exemplo, margem, erro,
  ripple, estabilidade ou tolerâncias), resultados calculados, requisitos de projeto
  e também avaliar justificativas e qualidade da solução por rubrica. Não exigir
  que o aluno reproduza uma topologia ou algoritmo único quando soluções alternativas
  atendem aos requisitos. Separar verificação objetiva da avaliação da estratégia.
  Testar edição, simulação, entrega e reabertura de um circuito criado pelo aluno e
  de um script criado pelo aluno; não confundir mera alteração de parâmetros com
  autoria de um projeto. Os mecanismos gerais serão extensíveis a outros aplicativos.
- **Fluxo do aluno:** visualizar etapas e rubricas públicas, trabalhar no seu ritmo,
  salvar progresso, executar verificações, entregar etapas e revisar as evidências.
  Distinguir rascunho, entregue, aguardando correção, requer revisão e concluído;
  conclusão da entrega e da avaliação não são equivalentes. Não enviar arquivos
  pessoais automaticamente; mostrar o que será entregue e exigir ação explícita.
- **Revisões:** uma entrega referencia a versão das instruções, rubrica, artefatos e
  resultados efetivamente avaliados. Mudanças no modelo, no código ou em uma etapa
  anterior invalidam ou marcam como desatualizadas as dependências relevantes, sem
  apagar o histórico de avaliação; nova entrega/reavaliação é explícita.
- **Cálculo:** manter o total máximo definido pelo professor e mostrar os pontos
  já atribuídos, os pendentes e a pontuação definitiva separadamente. Não tratar
  pendência como zero nem renormalizar a nota final para ignorar etapas pendentes.
  Política de tentativas e reentregas precisa ser definida antes da publicação.
- **Entrega e persistência:** projeto e progresso locais funcionam sem rede dentro
  das capacidades do HTML. Reusar protocolos de arquivos/estado e resultados de L11j;
  oferecer relatório/arquivo de evidências para entrega manual no Moodle, com tamanho
  e privacidade controlados. O SCORM pode registrar total, conclusão e objetivos/etapas
  quando suportados; não é um sistema completo de entrega de arquivos, avaliação de
  rubricas ou correção manual. Validar limites dos campos e evitar truncar respostas
  dissertativas ou anexos silenciosamente. A nota SCORM definitiva deve aguardar todos
  os critérios obrigatórios avaliáveis; quando houver correção externa posterior,
  prever fluxo de revisão/publicação no Moodle pelo professor antes de automatizar.
  Não prometer atualização de uma nota SCORM encerrada pelo navegador sem integração.

**L11o — revisão pelo professor e IA.** Primeira opção: exportar relatório e evidências
necessárias (ou relatório de interações SCORM se os dados couberem) para correção em lote
por professor/IA em ambiente autorizado; receber resultados por critério (ID da atividade,
etapa, rubrica, versão, tentativa, pontuação proposta, justificativa e feedback). Permitir
ao professor editar e aprovar as sugestões, conferir totais e associar ao aluno correto,
depois publicar/importar notas pelos mecanismos disponíveis no Moodle. Não presumir
que o SCORM oferece um formulário nativo de rubricas. Validar o relatório e a importação
na instalação real. Um plugin Moodle ou serviço integrado com IA e atualização de notas
é fase posterior, dependente de autorização institucional e infraestrutura apropriada.
Não exigir IA online para o Lecture, nem colocar chaves de API no HTML. Enviar somente
dados necessários, minimizados e conforme política institucional, e tratar respostas do
aluno como dados, não instruções para o modelo. A IA sugere avaliação com base nas
rubricas, não substitui o professor na publicação de notas formais; guardar indicação
da origem do parecer e revisão. Testar divergências, notas fora da faixa, tentativas de
injeção de instruções, respostas corretas alternativas, consistência entre avaliações
e possibilidade de contestação/revisão. Não divulgar respostas privadas/gabaritos em
relatórios de aluno. As decisões de modalidades, níveis, pesos, revisão e UI devem ser
validadas pelos autores antes da implementação.

**Aula de referência — projeto de controlador digital (exemplo, pesos a validar):**

| Etapa | Evidência | Avaliação | Pontos |
| --- | --- | --- | ---: |
| Especificações | Requisitos de desempenho e justificativa | Rubrica docente/IA | 15 |
| Modelagem | Modelo, hipóteses, parâmetros e equações | Verificações objetivas + rubrica | 20 |
| Projeto do controlador | Código, ganhos e método de projeto | Scripts/validação numérica + rubrica | 25 |
| Simulação e validação | Curvas, medições, limites e cenários | FastSim/Scripts + rubrica | 25 |
| Discussão e conclusões | Texto e interpretação dos resultados | Rubrica docente/IA | 15 |

Mesmo modelo aplicável, por exemplo, a um projeto de anatomia (identificação, descrição
de estruturas, relações funcionais e síntese), química ou computação. Não implementar
módulos científicos novos nesta etapa documental.

**Aceitação das ampliações posteriores (pendente; não bloqueia o MVP):** rubrica estruturada preservada ao salvar/reabrir a aula, critérios
editáveis e notas consistentes (incluindo pesos zero, parciais e máximos), projeto em
múltiplos slides com dependências opcionais, revisão/invalidação de evidências, reabertura,
isolamento das tentativas, avaliação híbrida automática/humana, correção em lote e aprovação,
SCORM registrando desempenho e conclusão sem nota definitiva fictícia, fallback manual
para textos/anexos grandes, testes de ausência de rede e regressão de aulas antigas.

## 8. Distribuição e portabilidade

| Meta | Situação |
|---|---|
| Projeto editável (documento + recursos) | **[Proposta]** Pasta/projeto no armazenamento do EEVL, pelos contratos de arquivo existentes. |
| **Formato padrão da aula: HTML** | **[Proposta, decisão do autor]** A aula é, por padrão, um documento HTML; o professor pode **baixá-la**, inclusive com simulador embutido. |
| Download **completo** (autossuficiente) | **[Proposta]** HTML com o documento, os recursos pequenos e o código dos aplicativos usados **embutidos**. Viabilidade com os aplicativos reais: **[Pendente]** (ver W1 na investigação técnica e limites). |
| Download **leve** (dependências no site) | **[Proposta, decisão do autor]** HTML com o documento e os recursos da aula, que **carrega do site do EEVL** o runtime e os aplicativos (bibliotecas grandes como KaTeX/Plotly ficam fora). Aceito para não gerar HTML muito grande; exige conexão ou cache offline. |
| Pacote portátil com recursos locais | **[Proposta]** Pasta ou ZIP com documento, recursos e o runtime necessário, servido estaticamente (qualquer servidor estático, ou o próprio site do EEVL). |
| Compartilhamento por URL | **[Proposta]** URL do site com o documento **vinculado** (arquivo hospedado) — um estado grande no próprio endereço não é proposto. |
| **Exportação em PDF** | **[Proposta, decisão do autor de 29/12/2026]** Converter a aula inteira em PDF estático em dois modos: slides (uma página por slide) e leitura (texto corrido, A4). Reutilizar a impressão existente e completar a preparação dos instantâneos, a interface de exportação e os testes; ver 8.4 (L10a). |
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
- **[Proposta de 30/12/2026]** Planejar SCORM 1.2 como exportação opcional para notas formativas (L11k),
  investigar plugin/LTI para avaliação validada (L11l) e manter H5P fora do escopo. Ver 7.6.8.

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

### 8.4 Conversor de aulas para PDF: slides e leitura **[Proposta, pedido do autor em 29/12/2026]**

A primeira parte está em [Exportar PDF](EEVL-LECTURE-PDF.md): os dois modos, no editor e na aula do
aluno, pela janela de impressão, com os [retratos dos simuladores](EEVL-LECTURE-PDF.md#simuladores),
**[Verificado]** no Chrome. Faltam a avaliação da geração direta e os testes no Safari, no
celular e no Moodle.

O PDF é um material estático para estudo, impressão, distribuição e arquivamento (inclusive
no Moodle), derivado do **mesmo HTML nativo**. Não substitui o HTML interativo nem se torna
um segundo formato editável. O [modo leitura](EEVL-LECTURE-READING.md) já possui regras
de impressão para A4 e o modo slides imprime uma página por slide; essa base deve ser
reutilizada. A funcionalidade planejada é uma exportação explícita, previsível e testada,
não apenas a existência de CSS de impressão.

**Interface:** ação **Exportar PDF** no editor, com escolha explícita de **Slides** ou
**Leitura**, independente do modo em que o professor está editando ou visualizando.
Oferecer a mesma ação na aula distribuída quando o ambiente permitir imprimir; sem controles
docentes. Exportar todos os slides na ordem do documento por padrão. Nome sugerido a partir
do título/nome da aula, com sufixo do modo. Prévia e seleção de páginas/slides são melhorias
opcionais; não obrigar um painel complexo para a primeira entrega. Textos da interface
em pt-BR, en e es.

| Modalidade | Regras para o PDF |
|---|---|
| **Slides** | Uma página por slide, tamanho/proporção do palco da aula (paisagem quando o slide assim for); preservar posições, tema, fontes, grupos, fundos, recortes, imagens, SVG, gráficos e equações. Mostrar todos os itens de revelação progressiva de cada slide no estado final, sem repetir páginas para cada clique ou marca de narração. Não incluir texto exclusivo da leitura nem notas privadas do apresentador. |
| **Leitura** | A4 em retrato como padrão, texto corrido, margens de impressão e paginação natural (sem forçar nova página a cada slide); utilizar a semântica, a ordem, os grupos de desenhos e as regras de visibilidade do modo leitura existente, inclusive seu texto complementar. Preservar títulos, numeração de equações/figuras, referências, tabelas, código e links; aplicar quebras que evitem linhas órfãs, títulos isolados, figuras cortadas e tabelas ilegíveis. Não incluir objetos exclusivos dos slides ou notas privadas. |

**Conteúdo interativo e fidelidade:**

- Priorizar texto pesquisável e selecionável, fontes disponíveis localmente e conteúdo vetorial
  (SVG/KaTeX/diagramas) quando o conversor preservar corretamente; não rasterizar páginas
  inteiras como implementação padrão. Para canvas ou outros componentes que não geram vetor,
  usar instantâneo raster com resolução suficiente, preservando proporção e recorte.
- Preparar todos os slides, inclusive os fora da tela, e aguardar imagens, fontes, equações
  e quadros prontos antes de imprimir. Usar o contrato de instantâneos dos aplicativos
  incorporados (6.2, L5/L8), sem iniciar simulação adicional nem alterar estado de sessões.
  **Decisão do autor: o PDF deve representar o estado atual da simulação no momento da
  exportação**, incluindo parâmetros/controles alterados, circuito, resultados, gráficos,
  leituras e demais elementos visíveis em cada quadro, sem interatividade. Capturar uma
  versão coerente de cada sessão (inclusive se várias vistas estão em slides distintos),
  sem continuar atualizando os instantâneos durante a conversão. Durante uma execução ao
  vivo, congelar a representação no instante de captura (com indicação do instante quando
  aplicável), sem interromper nem reiniciar a execução. O estado inicial do professor só
  representa o atual se a sessão ainda não sofreu alterações. Para vistas não montadas,
  obter instantâneo a partir da sessão existente sem disparar nova simulação; se não houver
  estado/resultado disponível, mostrar a condição real de não executado ou indisponível,
  nunca inventar resultados ou substituir silenciosamente pelo estado inicial. Avisar quais
  quadros ficaram sem representação e oferecer alternativa estática identificada,
  com link ao HTML/app se disponível; não deixar páginas vazias silenciosamente.
- Exercícios em PDF têm enunciados e figuras estáticos, sem execução ou correção automática;
  não revelar gabaritos protegidos, código do professor ou respostas individuais por padrão.
  Narrativas em áudio, animações e controles interativos não são executáveis no PDF:
  preservar apenas o texto destinado ao aluno no modo escolhido e, quando pertinente, links
  para a aula interativa. Não exportar estado de UI, botões, barras, guias ou cursores do editor.
- Preservar tema da aula por padrão; avaliar opção clara/econômica para impressão em papel
  sem comprometer contraste. A escolha de tema de exportação não modifica o HTML original.

**Estratégia técnica e limites:**

1. Primeira entrega (L10a): documento/vista de impressão isolada ou equivalente, reutilizando
   os renderizadores e estilos de impressão do Lecture, com preparação dos recursos e
   instantâneos. Usar o diálogo nativo do navegador para escolher **Salvar como PDF**;
   deixar claro que o navegador controla o destino e a confirmação, sem prometer download
   automático ou acesso ao arquivo resultante via `window.print()`. Restaurar modo, foco
   e posição de navegação ao sair, inclusive ao cancelar.
2. Avaliar uma geração direta de arquivo PDF no cliente, sem diálogo, **somente se** oferecer
   fidelidade, texto e vetores preservados, paginação, compatibilidade e tamanho aceitáveis
   frente ao caminho nativo. Antes de incorporar biblioteca, inventariar soluções internas,
   auditar licença, dependências e custos, e comparar resultados; não escolher biblioteca
   agora. Se a geração direta não atender aos critérios, manter o diálogo nativo como
   conversor oficial.
3. Hospedagem estática e offline: não enviar a aula a serviço externo e não exigir servidor
   de conversão, instalação de navegador headless pelo professor, Node ou Python em execução.
   Manter CSP e isolamento de conteúdo importado; não executar código de usuário para
   obter o PDF. O empacotamento dos recursos de exportação segue o offline modular existente.

**Candidata à geração direta (indicada pelo autor): [bloodpdf](https://github.com/ilyasakin/bloodpdf).**
**[Pendente de validação no EEVL]** O README do projeto declara motor MIT, SDK JavaScript
para navegador e WebAssembly de aproximadamente 1 MB (sem imports do host), geração de
PDF 1.7 em memória, paginação CSS, fontes TrueType, links e SVG vetorial. Os números de
desempenho são resultados publicados pelo próprio projeto, não medições do EEVL. Não é
um navegador completo: a equivalência com a saída do Lecture, sobretudo posicionamento
absoluto e transformações do slide, máscaras/recortes SVG, CSS e fontes do KaTeX,
precisa de verificação. O conversor receberia a **vista estática preparada** pelo Lecture,
com os estilos e recursos necessários resolvidos/localizados e os instantâneos, não
o HTML interativo bruto com scripts e iframes. As fontes também precisam de auditoria
(as distribuídas pelo projeto declaram OFL). Avaliar a versão publicada, proveniência,
licenças, compilação WASM sob a CSP atual (sem relaxá-la), uso offline, dependências,
tempo, memória e tamanho dos arquivos em comparação com o PDF nativo do Chromium,
em ambos os modos do Lecture. Só incorporar se passar pelos critérios de aceitação;
nenhum código externo é incluído nesta etapa documental.

**Aceitação e testes:** gerar PDFs reais de uma aula com texto longo, slides de proporções
distintas (em aulas distintas), equações, tabelas, links, imagens recortadas, revelação,
texto exclusivo de leitura, notas privadas, exercício e quadro de simulador com instantâneo.
Conferir número de páginas, dimensões, sequência, visibilidade, texto extraível, links,
numeração, nitidez e ausência de cortes/sobreposições. Verificar também aula longa,
tema escuro, alteração de parâmetros e resultados antes da exportação (comparar com os
quadros do PDF nos dois modos, inclusive uma sessão em execução ao vivo e vistas em slides
distintos), recursos indisponíveis, cancelamento sem mudar estado, uso offline e abertura
do PDF num leitor comum/Moodle. Automatizar em Chromium (modo de impressão/PDF de teste),
com inspeção visual e de texto; validar no Firefox e Safari e documentar divergências
antes de declarar suporte. Testar arquivo local e aula servida. A exportação estática
básica pode começar sobre L3/L4/L4c e o modo leitura já existente, sem esperar todos os
simuladores; a captura completa de aplicações depende dos respectivos contratos L5/L8.
Não anunciar L10a como concluído somente porque a impressão já existe.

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
| **Equações com editor visual** (alternável para LaTeX), macros de engenharia | **Novo**; primeiro ensaiar MathLive adaptado à CSP; fallback de reaproveitamento seletivo e editor sobre KaTeX/SVG (7.2); o documento guarda LaTeX |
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
**[Em andamento, ver 9.1.2a]** O contrato mínimo entre a galeria e cada aplicativo (o que ele declara: partes,
níveis, exemplos, dependências).

**9.1.2a Partes de uma simulação nos slides, e o início que a aula guarda.** **[Decidido em 27/12/2026; em implementação]**
Detalha a escolha "integral ou parte" e a sessão compartilhada de 9.1.2 para o FastSim e o EEVL Scripts. O contrato com os
aplicativos está em [Simulações num slide](LESSON-START.md) e o formato em [Partes de uma simulação](EEVL-LECTURE-FORMAT.md).

- **Partes genéricas.** O mecanismo vale para qualquer aplicativo do site: cada um diz ao Lecture quais partes tem. As partes
  usuais são o circuito (ou o código, no Scripts), uma figura (figura 1, figura 2, como uma FFT), a workspace e os parâmetros.
  O FastSim é o primeiro (PR #921, mesclada; anúncio das partes na #926), e o Scripts é o segundo: o próprio script é a base,
  e as partes são o código (editável e executável no slide), cada figura e a workspace, com as variáveis que o professor
  escolher (PR #936, mesclada). O Scripts não tem parte de parâmetros: não há tabela de parâmetros como a do FastSim, e
  a edição fica na parte do código. **[Decidido em 28/12/2026]**
- **Uma base, várias partes.** A aula guarda cada simulação uma vez: o `.evlm` (ou o script) que o professor montou e já
  simulou, com os gráficos, a workspace e o enquadramento do diagrama. Cada parte é um objeto do slide, posicionável onde o
  professor quiser, **inclusive em slides diferentes**, e todas continuam ligadas pela base durante a apresentação: uma
  execução, uma edição ou **Voltar ao início** numa parte vale para as outras, e uma parte que só abre num slide adiante mostra
  o que já foi feito na aula. Lecture: PR #926.
- **O slide abre com o gráfico já simulado**, sem rodar. **▶ Executar** e **↺ Voltar ao início** ficam sobre cada parte e
  aparecem só com o ponteiro sobre ela, como num vídeo; no toque, aparecem por alguns segundos. O ▶ roda a simulação; não é
  o botão de apresentar.
- **Salvar como início do slide.** Só no editor da aula: o professor abre o aplicativo inteiro, ajusta e simula, e salva o
  que está na tela (modelo, parâmetros, gráficos, workspace e enquadramento) como o início de todas as partes da base.
- **O que se muda durante a aula não vai para o arquivo.** Alunos e professor podem simular e mudar parâmetros no slide;
  só o salvar do professor no editor altera a aula.
- **Trecho do circuito.** A parte do circuito mostra o trecho do diagrama que estava enquadrado na tela do editor ao salvar.
- **Desenho sem simulação.** Quando basta o desenho do circuito do FastSim ou do Spice, ele entra como **imagem vetorial (SVG)**,
  sem quadro de aplicativo: é leve, abre sem internet e sai no papel. O menu do arquivo oferece as duas opções lado a lado
  ("Desenho do circuito (sem simulação)" e "Simulação no slide, em partes"), e a parte do circuito pode ser trocada pelo desenho
  e voltar. **[Decidido em 27/12/2026]**
- **Workspace com caixinhas.** No painel de propriedades da parte, uma caixinha por variável da última execução; todas
  marcadas mostram a tabela inteira.
- **Figura por número.** A parte de figura mostra a figura N do aplicativo, e o número continua valendo depois de uma nova
  execução.
- **Ao apresentar**, os quadros de uma base abrem um depois do outro, porque vários aplicativos carregando ao mesmo tempo
  esgotam as requisições do navegador.
- **[Feito]** Scripts em partes: na aba Arquivos, um `.evls` ou `.m` oferece **Simulação no slide, em partes**, com a parte do
  código; **Preparar início do slide** abre o Scripts inteiro, e **Salvar como início do slide** guarda o script, as figuras e a
  workspace da execução. No slide, cada parte tem a interface reduzida, ▶ roda o script numa sessão nova, e um aviso diz quando
  o resultado é anterior a uma edição do código ([contrato](LESSON-START.md#no-eevl-scripts)).
- **[Pendente]** FastSim e Scripts vivos no slide em edição (hoje mostram um rótulo); `.evlm` e script vinculados ao arquivo
  da pasta; conferir o número da figura com as figuras do início; ensaios de navegador com varredura, RMS e fluxo de potência
  em quadros separados; a Command Window do Scripts como parte, se o professor quiser mostrar a saída do script.

**9.1.2b Outras decisões de 27/12/2026.**

- **Apresentar** usa o ícone de uma tela de projeção, com o rótulo "Apresentar", e não um play, que se confundia com rodar
  uma simulação (PR #912, mesclada).
- **A tela espelhada mostra só a aula**, sem o editor, e acompanha as edições; os aplicativos não reiniciam ao editar
  (PR #903, mesclada), desde que a configuração do quadro não mude e o navegador tenha `Element.moveBefore`; sem ele, o
  aplicativo recarrega. Quando houver exercícios, eles também aparecem no espelho.
- **Bloco de código:** Tab e Shift+Tab indentam (não saem da caixa), Enter mantém a indentação, e as cores da linguagem
  aparecem enquanto se digita (PR #922, mesclada).
- **[Aprovado em 27/12/2026]** Instruções para IA: cada recurso novo do Lecture traz a sua seção no
  [texto para a IA](EEVL-LECTURE-AI.md), com um exemplo de HTML que o teste confere no editor.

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

**9.1.6 Narração em áudio [Proposta, ideia do autor].** A primeira parte, com MP3 pronto, texto da fala e tempos dos itens por slide, está em [Narração](EEVL-LECTURE-NARRATION.md), **[Verificado]** no Chrome e no Firefox. Gravação, linha do tempo visual e áudio em arquivo separado continuam propostos. A aula pode ter **áudio gravado**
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

**9.1.5 Fora do MVP [Proposta].** Tabelas; slides mestres e modelos; Canvas infinito; vídeo incorporado de grande porte. A **importação `.pptx`** é uma frente prioritária independente (L1c.0/L1c, 7.3.1), sem bloquear o MVP básico. Exportação PPTX/ODP e importação ODP não estão planejadas; o formato nativo é HTML.

**9.1.7 Editor visual de texto de leitura e anotações do apresentador [Proposta, aprovada pelo autor em 29/12/2026].**

No painel abaixo de cada slide, as abas **Texto de leitura** e **Anotações do apresentador**
devem oferecer edição rica visual, como uma caixa de texto do slide, sem obrigar o usuário
a escrever marcações. Continuam sendo textos independentes, não objetos posicionados
no palco. A [documentação atual do modo leitura](EEVL-LECTURE-READING.md) descreve a
visibilidade e a posição antes/depois do conteúdo do slide. Hoje, `notes-panel.js` utiliza
um campo de texto com atalhos de marcação e `notes.js` converte a árvore HTML para Markdown;
se a conversão não for fiel, o campo é somente leitura até o usuário autorizar a perda.
A edição visual deve permitir trabalhar diretamente com a estrutura preservada.

**Ferramentas iniciais (as mesmas nos dois campos):**

- Parágrafo normal e estilos de título 1, 2 e 3; níveis semânticos coerentes com a
  hierarquia da aula, sem criar novos slides ou seções de navegação involuntariamente.
  Reaproveitar estilos do tema (sem exigir tamanho fixo de caixa).
- Negrito, itálico, sublinhado; listas de marcadores e numeradas, com níveis de recuo,
  continuação e saída de listas pelo teclado; hyperlinks.
- Equações LaTeX em linha e em bloco, usando o editor/renderizador de equações das
  caixas de texto e guardando o LaTeX original. Integrar a [numeração e referências
  existentes](EEVL-LECTURE-NUMBERING.md): equações e citações do texto de leitura
  seguem a ordem pública da aula e sua posição antes/depois do slide; as anotações
  do apresentador não geram números públicos, nem alteram a bibliografia do aluno.
  Permitir referências válidas do apresentador a alvos públicos sem mudar a sua contagem.
- Barra de formatação contextual (ou a mesma barra do texto do slide, com ações
  pertinentes), teclado, foco visível, colar texto com formatação sanitizada,
  desfazer/refazer na história comum do documento e seleção preservada ao acionar
  a barra. A narração continua em aba própria, fora desta mudança.

**Implementação e interoperabilidade:**

- Reutilizar o editor de texto rico, modelo de texto, renderização LaTeX, diálogos de
  links/referências e comandos existentes no Lecture; se necessário, extrair apenas
  a parte de edição independente do palco para um módulo comum aos três contextos
  (caixa do slide, leitura e notas). Não criar três editores ou uma segunda
  representação do conteúdo em JSON.
- Manter o HTML nativo como fonte de verdade, o `aside[data-role="speaker-note"]`
  e o objeto exclusivo de leitura (`data-show="reading"`), os IDs e as referências.
  Auditar o subconjunto HTML permitido e evoluí-lo para títulos estruturados apenas
  se necessário, atualizando formato, validador/sanitizador, serializador, guia para
  IA e exemplos. A edição textual/Markdown pode permanecer como opção explícita,
  desde que seja ida e volta fiel para as estruturas suportadas.
- Abrir aulas existentes e HTML editado externamente sem descartar marcações,
  equações, referências, listas ou estruturas que o editor ainda não suporte;
  quando não houver edição fiel, manter o original e avisar. Nunca converter para
  texto simples silenciosamente. Preservar a ordem antes/depois, a separação entre
  abas, o estado de foco, o tamanho ajustável do painel e a navegação por slides.
- Renderizar a formatação no modo leitura e na área de notas destinada ao professor
  no Modo Apresentador, sem contaminar a tela projetada. O PDF de leitura inclui
  somente o texto destinado ao aluno; o PDF de slides não inclui texto exclusivo
  de leitura, e nenhum dos dois inclui anotações do apresentador por padrão.
  Ocultação das notas na interface não é proteção criptográfica: o HTML que
  contém as notas pode ser inspecionado, como já documentado.
- Respeitar CSP, offline, sanitização, acessibilidade, i18n pt-BR/en/es e tokens
  de tema. Não depender de servidor nem adotar biblioteca de edição adicional sem
  demonstrar que o editor existente é insuficiente e auditar a alternativa.

**Aceitação:** numa aula de referência, formatar ambos os textos visualmente
com três níveis de títulos, parágrafos, negrito/itálico/sublinhado, listas aninhadas,
links, LaTeX em linha e em bloco e referências. Salvar, reabrir e conferir a
marcação e a aparência no editor, na leitura e na tela de notas do apresentador,
sem vazamento para a projeção. Exportação em PDF respeita as visibilidades quando
a etapa de PDF estiver implementada. Verificar numeração e referências públicas
inalteradas por mudanças nas notas, ordenação do texto de leitura, duplicação
e remoção de slides, undo/redo, teclado, toque, colagem, temas e arquivos antigos
com conteúdo não representável em Markdown. Testes unitários de árvore HTML,
ida e volta e isolamento de modos, mais verificação em navegador sob CSP.
Não anunciar esta melhoria como implementada até validar o fluxo completo.

## 10. Plano de implementação em PRs pequenas **[Proposta]**

Prioridade: **uma primeira versão funcional e simples** — uma aula com texto, LaTeX, imagem e
**um** miniaplicativo ao vivo. Cada etapa é uma PR (ou poucas) independente; todas respeitam
[AGENTS.md](../AGENTS.md) e só adicionam dependências após a auditoria exigida.

| # | Etapa | Depende de | Critérios de aceitação | Riscos | Testes |
|---|---|---|---|---|---|
| L0 | **Protótipos descartáveis** de reuso do Canvas, foco, sessões, escala, impressão, CSP, Workers e abertura local | este plano | Documentar em `docs/` os módulos reutilizáveis, limites e resultados das seções 6.4 e 8 | Acoplamento ao editor de circuitos | Testes reproduzíveis no navegador, com e sem rede |
| L1 | **Fundação do documento** e sua representação (modelo, esquema, versão, validação, serialização canônica, migrações; sem UI), com **esquema e exemplos publicados** para que IAs gerem e validem documentos (7.3) | L0 | Documento independente de motor; ida e volta sem perdas; esquema documentado o bastante para uma IA gerar um documento válido; recusa de entradas inválidas; **nenhuma menção ao Reveal** | Formato prematuro | Casos analíticos, ida e volta, entradas inválidas, estabilidade da ordem canônica. Validar a convenção HTML pública e a edição externa sem JSON paralelo |
| L1b | **Importar aula em HTML** (convenção do nível 2, leitura do nível 1 sem perdas, blocos opacos do nível 3, validação, relatório do que foi preservado/perdido, pré-visualização isolada) | L1, L2 | Aula do Lecture reabre sem perdas; HTML na convenção abre e é editável; HTML livre abre com blocos opacos e nada é descartado em silêncio; código importado não roda na origem do editor | Fidelidade; segurança do código de terceiros; escopo | Ida e volta nível 1; corpus de aulas de exemplo (nível 2 e 3); teste de navegador sob a CSP; teste de isolamento |
| L1c.0 | **Prova de conceito de importação PPTX (P1, adoção)**: comparar projetos permissivos e mapear modelo, fidelidade, segurança, tamanho e dependências (7.3.1). Feito: [ensaio](EEVL-LECTURE-PPTX.md), que recomenda a leitura do PPTX2HTML; falta a decisão do autor | L1, L1b, L4 | Escolha técnica documentada com corpus e licença/proveniência auditada, ou decisão de não incorporar | Fidelidade, dependências, ZIP/XML não confiável | Ensaios de parser, comparação estrutural/visual, OMML/notas, CSP, offline, tempo e memória |
| L1c | **Importar PPTX para aula HTML nativa (P1)**, sem IA ou servidor obrigatório | L1c.0, L1, L1b, L2, L4 | Objetos suportados editáveis, relatório de perdas, salvar/reabrir, apresentar e enriquecer aula; sem sobrescrever original | Perda de formatação, recursos complexos, entradas maliciosas | Corpus real autorizado, testes de conversão/sanitização, edição e round-trip, PDF e SCORM quando disponível |
| L2 | **Editor visual mínimo** (reuso do Canvas conforme L0, palco com objetos de texto e imagem; seleção, mover/redimensionar, inspetor, desfazer/refazer, lista de slides com miniaturas e organizador em grade) | L1 | Criar, editar e salvar uma aula de 3 slides; teclado e foco visível; pt-BR/en/es | Duplicar o editor existente | Testes de comandos e de geometria; verificação em navegador. Salvar e reabrir o mesmo HTML após edição visual |
| L2b | **Temas**: modelo de tema em camadas (plataforma, pessoa, professor/curso, aula, slide), tema padrão do professor, aplicação aos objetos do editor e à apresentação, contrato de tema para os componentes incorporados (claro/escuro e paleta) | L1, L2 | Trocar o tema muda toda a aula sem editar o conteúdo; tema padrão do professor aplicado a aulas novas; fontes locais; contraste verificado; sem atributos `style` inline | Escopo de estilos amplo demais | Testes de resolução de camadas; teste de navegador sob a CSP; verificação de contraste |
| L3 | **Motor próprio de apresentação** em HTML, CSS e JavaScript, com navegação, tela cheia, foco e escala | L0, L1, L2 | Abrir a aula de L2 sem o editor e atender à seção 6.4 com sessões simuladas | Foco, toque e acessibilidade | Testar HTML local, teclado, toque, escala e CSP sem Reveal.js |
| L4 | **Textos, fórmulas e imagens** (rich text, LaTeX por KaTeX, Markdown, SVG, hyperlinks, formas e setas reutilizando `drawing.js`) | L2 | Equações legíveis e sem execução de HTML do usuário; sanitização | XSS por HTML do usuário | Testes de sanitização e de renderização. Preservar marcação, referências e LaTeX após edição externa |
| L4b.0 | **Investigação de viabilidade da adaptação à CSP**: MathLive, Guppy e infraestrutura existente (7.2), prova de conceito e decisão documentada. Feito: [ensaio](EEVL-LECTURE-RESEARCH.md#722-ensaio-l4b0-resultados-29-e-30122026), com zero violações e sem alterar o MathLive; falta a decisão do autor | L4 | Zero violações, corpus de equações, round-trip, comparação de tamanho/latência e esforço; licença/proveniência avaliadas antes de incorporar | Incompatibilidade do renderer ou manutenção da adaptação | Ensaios isolados, corpus real de EE, navegador com CSP, comparação de alternativas |
| L4b | **Editor visual de equações reutilizável**: integração MathLive adaptada se validada, ou reaproveitamento seletivo e editor próprio sobre KaTeX/SVG; cursor/seleção, estruturas, alternância LaTeX, teclado/toque, macros do EEVL, carga sob demanda | L4b.0 | Equações do corpus de EE editáveis por teclado e mouse; guardar LaTeX sem perda, inclusive comandos não suportados; zero violações de CSP, palco escalado e texto corrido | Fidelidade, acessibilidade e custo de manutenção | Round-trip, edição, CSP, regressão dos consumidores, comparação visual e teclado/toque |
| L4c | **Recorte e máscaras** de imagens, SVG e figuras (retangular e por formas geométricas, não destrutivo), com exportação em miniaturas e PDF | L2, L4 | Recortar uma imagem por retângulo, elipse e polígono e reajustar depois; original intacto; recorte presente nas miniaturas e na impressão; sem violações de CSP | Atributos SVG sob a CSP; ponteiro e máscara em quadros vivos | Testes de modelo do recorte; teste de navegador sob a CSP; comparação visual das miniaturas |
| L4d | **Editor visual rico para texto de leitura e notas do apresentador** (9.1.7). Feito: [edição visual dos dois textos](EEVL-LECTURE-UI.md#anotações-do-apresentador), com o editor das caixas do slide, três níveis de título e as notas formatadas na tela do apresentador | L4, modo leitura e painel de notas existentes; L4b para editor visual avançado de equações | Editar visualmente ambos os campos, preservar HTML, formatação e visibilidade no aluno/professor; nenhuma mudança na numeração pública pelas notas | Perda na conversão, foco/undo, vazamento das notas na projeção | Ida e volta, compatibilidade de aulas existentes, numeração, sanitização, testes de navegador editor/leitura/apresentador |
| L5 | **Primeiro miniaplicativo incorporado** e a **ferramenta Inserir simulador** (galeria, integral ou parte, nível de interação, sessão, instantâneo), contrato de montagem, níveis de interação, suspensão/retomada, liberação de recursos | L3, L4 | Aula com o miniaplicativo inserido pela ferramenta, sem programar; navegar e voltar preserva o estado; fora da tela não consome CPU; instantâneo disponível | Contrato errado generalizado cedo | Testes do ciclo de vida; verificação de vazamentos. Carregar o motor sob demanda e testar falha de rede |
| L6 | **FastSim incorporado** (circuito e gráficos como quadros) | L5 | Slide com circuito, equações e formas de onda; só o Canvas, sem cabeçalho | Refatoração do FastSim | Regressão do FastSim + teste de navegador |
| L7 | **EEVL Scripts parcial** (editor de código, workspace, uma figura) | L5 | Quadros independentes do Scripts; código executa pelo caminho seguro | Foco/teclado do editor | Regressão do Scripts + testes de foco |
| L8 | **Sessões compartilhadas e comunicação** (gerenciador de sessões, vistas vinculadas, linha de base × alterações, restauração) | L6, L7 | Exemplo do buck em 4 slides funciona; fechar/descarregar uma vista não encerra a sessão; restaurar volta à linha de base | Escopo; condições de corrida | Testes do gerenciador (unidade); cenário de navegador. Associar questões a medições da sessão atual |
| L9 | **Reutilizar Modo Apresentador e anotações** | L3, L8 | Projeção e anotações com quadros ao vivo; **resolver o espelho de DOM** para vários componentes | Espelho de DOM não escala para componentes ao vivo | Regressão do Presenter; ensaio com dois monitores. Confirmar ausência de ferramentas docentes no HTML do aluno |
| L9b | **Narração em áudio** (gravar, marcas de tempo, reprodução guiada, legenda/transcrição). Feito: [MP3 pronto, texto e tempos dos itens por slide](EEVL-LECTURE-NARRATION.md); falta gravar no editor e download leve | L3, L8 | Aula com áudio passa os slides sozinha; pausar, voltar e pular funcionam; áudio no download completo e no leve; medida de tamanho | Microfone em `file://`/Moodle; tamanho; formatos entre navegadores | Testes do modelo de marcas; teste de navegador de reprodução; verificação de compatibilidade de formato |
| L10 | **Persistência e download em HTML** (HTML **completo** com simulador embutido e HTML **leve** com dependências no site; offline) | L8 | Aula baixada abre e o simulador roda, nos dois modos; documentar o que não é suportado e o tamanho dos arquivos | `file://`; Workers; empacotamento de módulos ES; tamanho | Testes de ida e volta; verificação do inventário offline. Testar versão leve sem servidor disponível e completa sem cache |
| L10a | **Conversor de aulas para PDF** (Slides e Leitura; seção 8.4). Feito: [exportação nos dois modos](EEVL-LECTURE-PDF.md), com o estado atual dos simuladores no modo compacto e das partes de uma simulação | L3, L4, L4c, modo leitura; L5/L8 para instantâneos completos | Exportar a mesma aula inteira nos dois modos, com texto pesquisável, geometria ou paginação conforme o modo e instantâneos com fallback explícito; sem controles docentes nem mudança de estado | Paginação, fontes e SVG, iframes, impressão entre navegadores e arquivos grandes | PDFs reais de referência: páginas, dimensões, texto extraível, revisão visual, links, offline, recursos indisponíveis, cancelamento e compatibilidade |
| L11 | **Atividades de fixação** (7.6; subetapas L11a a L11o em 7.6.7–7.6.9) | L2, L4 para questões locais; L10 para scripts no HTML da aula; L7 para o exercício com algoritmo; L8 para medições | Professor configura visualmente e aluno responde no navegador, offline | Gabarito visível, script do professor exposto, tamanho do runtime embutido e medição desatualizada | Testar variantes, tolerâncias, tentativas, mudança de parâmetros, senha errada e ida e volta das cópias cifradas |
| L12 | **IA** (criação, edição e **migração de aulas existentes** via AI Connection e formato textual; equações em LaTeX) | L1, L4b, L11 | IA lê e escreve o documento e valida; uma aula existente é convertida em documento válido e editável no editor visual; sem credenciais no repositório | Alucinação; segurança | Testes de contrato e de validação. Alternar edição manual da marcação e edição visual no mesmo HTML |
| Futuro | Canvas infinito, slides mestres, tabelas, copiar/colar entre aplicativos | L10 | — | — | — |

### 10.1 Marcos de execução **[Proposta]**

As etapas se agrupam em marcos entregáveis. A **primeira versão utilizável** é o marco M1
somado ao primeiro simulador ao vivo (L5); o restante refina e amplia. Não há estimativas de
prazo neste documento.

| Marco | Etapas | Resultado verificável |
|---|---|---|
| **M0. Viabilidade** | L0 | Perguntas em aberto das seções 3, 6.4 e 8 respondidas com evidência; limites de reuso do Canvas registrados |
| **M1. Aula estática** | L1, L2, L2b, L3, L4, L4c, L4d | Criar, temar, recortar figuras, salvar e **apresentar** uma aula com texto, LaTeX digitado, imagens e formas; autoria rica do texto de leitura e das notas |
| **M2. Equações** | L4b.0, L4b | Escolha técnica validada e editor visual reutilizável, com LaTeX guardado |
| **M3. Primeiro simulador** | L5, L6 | Inserir um miniaplicativo e depois o FastSim, por parte, num slide |
| **M4. Aula integrada** | L7, L8, L9 | EEVL Scripts parcial; sessões compartilhadas entre slides; modo apresentador e anotações com quadros vivos |
| **M5. Distribuição e avaliação** | L10, L10a, L11 | Download em HTML (completo e leve), offline, PDF nos modos Slides e Leitura, exercícios com verificação automática; núcleo de pontuação e SCORM formativo prioritários, resultados portáteis, rubricas e projetos multietapas, correção assistida por IA e Moodle XML complementar; validação no servidor como investigação posterior |
| **M6. IA e ampliações** | L12, futuro | Autoria assistida por IA; Canvas infinito, mestres, tabelas |
| **Transversal P1. Adoção por professores** | L1c.0, L1c | Converter PPTX em aula HTML nativa, com objetos editáveis e relatório, em paralelo à avaliação/distribuição |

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
9. **Editor de equações: decisão revista em 29/12/2026** — investigar MathLive adaptado à CSP antes de escolher integração ou reaproveitamento seletivo/implementação própria; estudar Guppy como alternativa. KaTeX na exibição final e LaTeX armazenado; teclado e toque previstos. A escolha técnica depende do ensaio L4b.0 (7.2).
10. Confirmar que **LaTeX é o formato guardado** para equações, com um conjunto de macros do EEVL a definir.
11. **Temas:** confirmar o modelo em camadas (9.1.4), se o tema do professor é distribuído com a aula, e o conjunto inicial de temas.
12. **Recorte:** escopo inicial (retângulo, elipse, polígono) e se vale também para quadros de simulador (9.1.3).
13. **DeckCraft e LibreOffice Impress: decidido** em 19/12/2026 — **aproveitar ideias**, não código (seções 5.3 e 5.4 da investigação técnica). **Decisão revista em 31/12/2026:** planejar importação direta PPTX para reduzir a barreira de adoção, comparar bibliotecas permissivas antes de incorporar (L1c.0/L1c, 7.3.1). Exportar PPTX/ODP e importar ODP continuam fora do plano; IA complementar.
14. **Download em HTML: decidido (direção)** em 19/12/2026 — o formato padrão da aula é HTML; o professor baixa o HTML completo (com simulador embutido) ou, para não gerar arquivo grande, uma versão leve com dependências no site (8). Pendente: validar com os aplicativos reais (L0/L10) e escolher o padrão de download.
15. **Moodle:** confirmar se o uso em Moodle (HTML enviado e aberto pelo próprio Moodle) é requisito do MVP do download (o relato do autor com o SysOApp indica que scripts embutidos funcionam) e testar Workers e armazenamento no Moodle dele (8).
16. **Narração em áudio (9.1.6):** confirmar se entra no MVP ou depois do modo apresentador; se o áudio é por slide ou contínuo; limite de duração/tamanho no download completo; se a legenda/transcrição por IA é desejada; e se a primeira versão aceita só **áudio pronto por slide** (gerado por IA ou gravado fora) em vez de gravar no editor. A primeira parte adotou um MP3 pronto por slide, dentro da aula, com limite de 20 MB por slide.
17. **Importar aula em HTML (7.4):** confirmar os três níveis, o conteúdo mínimo da convenção de HTML editável (nível 2), se o HTML livre entra como bloco opaco na primeira versão, e a política de isolamento do código importado.

## 13. Referências

- [Investigação técnica, experimentos e fontes](EEVL-LECTURE-RESEARCH.md)
- Documentos do EEVL: [ARCHITECTURE.md](../ARCHITECTURE.md), [ROADMAP.md](../ROADMAP.md), [AGENTS.md](../AGENTS.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [API.md](API.md), [VISUAL-EDITOR.md](VISUAL-EDITOR.md), [PRESENTER-MODE.md](PRESENTER-MODE.md), [PRESENTER-INTEGRATION.md](PRESENTER-INTEGRATION.md), [FILE-PROTOCOL.md](FILE-PROTOCOL.md), [AI-CONNECTION.md](AI-CONNECTION.md), [WORKER-EXECUTION.md](WORKER-EXECUTION.md), [UI-CONVENTIONS.md](UI-CONVENTIONS.md), [evlm/IR.md](evlm/IR.md)
