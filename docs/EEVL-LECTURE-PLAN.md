# EEVL Lecture — investigação técnica e plano de implementação

**Coautores do EEVL Lecture** — Lucas Bellinaso e Bruno Boessio Vizzotto.

O professor e a IA editam o mesmo arquivo HTML. O aluno abre esse arquivo diretamente
no navegador para estudar e realizar atividades. O editor visual e o Modo do Apresentador
ficam no Lecture. As seções 7.5 e 7.6 detalham esse fluxo e os critérios de validação.

**Estado: planejamento. Nada neste documento está implementado.** Não há código do
EEVL Lecture, código do Reveal.js, formato de arquivo, API ou entrada no catálogo. Este
texto registra uma investigação (19/12/2026), uma recomendação e um plano incremental, para
orientar PRs futuras. A diretriz arquitetural geral está em
[ARCHITECTURE.md](../ARCHITECTURE.md#composição-e-incorporação-de-aplicativos); o resumo do
produto, em [ROADMAP.md](../ROADMAP.md#eevl-lecture-planejado-sem-implementação).

## 0. Como ler este documento

Cada afirmação relevante tem um rótulo:

- **[Verificado]** — conferido no código-fonte, no pacote publicado ou num experimento
  descrito na seção 3, ou lido no repositório do EEVL.
- **[Hipótese]** — plausível pelo que se leu, mas não demonstrada.
- **[Proposta]** — decisão sugerida por este documento, ainda sujeita à aprovação do autor.
- **[Pendente]** — depende de experimentação futura ou de decisão do autor.

### Método e limites da investigação

- O código do Reveal.js foi lido a partir do **pacote npm `reveal.js@6.0.2`** (publicado em
  10/09/2026), baixado e extraído numa pasta temporária fora do repositório, junto com seu
  `package.json`, `LICENSE`, `README.md`, `dist/` e `js/`. Os experimentos usaram esse
  pacote, Google Chrome for Testing 158 em modo headless e um servidor HTTP local.
- **Não foram consultados** o site de documentação (revealjs.com), as páginas de issues e
  releases do GitHub, os termos de uso do Slides.com, nem a documentação dos demais projetos
  comparados. Os metadados dos demais projetos (versão, licença, data de publicação, tamanho
  descompactado, número de dependências diretas) vêm do registro npm. Os links da seção 12
  são referências para o leitor; seu conteúdo não foi lido aqui.
- Os experimentos são **verificações de viabilidade**, não benchmarks. Não há medições de
  desempenho neste documento. Os arquivos dos experimentos não fazem parte desta PR.
- Tamanhos "descompactados" do npm incluem testes, tipos e fontes, e **não** são o que o
  navegador baixaria; os tamanhos úteis estão na seção 2.1.

## 1. Resumo e recomendação

**Decisão de arquitetura (21/12/2026)** — Adotar a alternativa B. O EEVL desenvolverá
um motor leve de apresentação em HTML, CSS e JavaScript e reutilizará a infraestrutura
do editor visual e do Modo Apresentador. O Reveal.js fica como referência funcional,
sem cópia de código, adaptador, instalação ou dependência nas aulas distribuídas.

A decisão vale para o núcleo de apresentação. Manter bibliotecas especializadas já
usadas pelo EEVL, como KaTeX para equações e CodeMirror para edição de código,
carregando-as apenas quando necessárias. O HTML continua sendo o documento da aula.

**O que a investigação do Reveal.js identificou como referência**

- **[Verificado]** Licença MIT, sem dependências de execução, módulos ES (`dist/reveal.mjs`),
  sem `eval` nem `new Function`, e funcionou sob a CSP do EEVL sem nenhuma violação.
- **[Verificado]** O núcleo é pequeno: ~34 KB (gzip) de JavaScript e ~11 KB (gzip) de CSS.
- **[Verificado]** Duas instâncias coexistem na mesma página; há API programática, eventos
  de slide, fragments, transições, visão geral, tela cheia, rolagem, toque, teclado e
  impressão em PDF pelo navegador.
- Resolve um conjunto de problemas (palco com escala, navegação, fragments, transições,
  impressão) que o EEVL teria de reescrever e manter.

Por que ele **não** deve ser a base do produto:

- Não é um editor: o editor visual de slides do mesmo autor é o Slides.com, um serviço
  comercial separado, **fora** da licença MIT e **não utilizável** aqui.
- O modelo de estado dele (HTML em `<section>`, índices, atributos `data-*`) é um formato de
  renderização, não de documento. Usá-lo como formato prenderia os projetos a ele.
- Os pontos de atrito com o diferencial do EEVL — sessões compartilhadas entre slides e
  componentes interativos ao vivo — estão na seção 6 e exigem arquitetura própria
  independentemente do motor.

O primeiro incremento prioriza leitura, navegação acessível e escala. Transições
avançadas e efeitos ficam para depois da validação das sessões e dos controles interativos.

**Editor de equações:** o professor deve poder escrever equações de forma visual, sem saber
LaTeX, e editar o LaTeX quando quiser. O MathLive (MIT) foi estudado (seção 7.2): funciona e
preserva o LaTeX, mas **não renderiza sob a CSP atual do EEVL**. **Decisão do autor
(19/12/2026): construir um editor próprio sobre o KaTeX/SVG do EEVL**, reaproveitando de outros
projetos o que for bom (ideias e, após auditoria de licença, código MIT) e usando-os para
validar o resultado. A CSP não é relaxada.

**Decisões que dependem do autor:** seção 12.1.

## 2. Auditoria do Reveal.js

### 2.1 Licença, proveniência, tamanho e dependências

| Item | Resultado |
|---|---|
| Licença | **[Verificado]** MIT, "Copyright (C) 2011-2026 Hakim El Hattab, http://hakim.se, and reveal.js contributors" (arquivo `LICENSE` do pacote; campo `license` do `package.json`). |
| Versão auditada | **[Verificado]** 6.0.2, publicada em 10/09/2026; `dist-tags.latest = 6.0.2`, `beta = 6.0.0-beta.1`. |
| Dependências de execução | **[Verificado]** Nenhuma (`dependencies` ausente). As `devDependencies` (vite, typescript, esbuild, marked, highlight.js, puppeteer…) servem à construção e ao teste e já vêm embutidas em `dist/`. |
| Distribuição pré-compilada | **[Verificado]** O pacote traz `dist/reveal.mjs` (ES), `dist/reveal.js` (UMD/clássico), tipos `.d.ts`, `reset.css`, `reveal.css`, 14 temas e plugins `highlight`, `markdown`, `math`, `notes`, `search`, `zoom`, cada um em `.mjs` e `.js`. |
| Tamanho útil (bruto / gzip -9) | **[Verificado]** `reveal.mjs` 141.133 B / 33.752 B; `reveal.css` 53.963 B / 11.400 B; `reset.css` 594 B / 375 B. Plugins: `markdown` 49.498 B / 15.112 B; `notes` 67.789 B / 19.282 B; `math` 4.015 B / 1.313 B; `search` 2.870 B / 1.486 B; `zoom` 2.877 B / 1.182 B; `highlight` **920.644 B / 303.561 B**. O pacote `dist/` inteiro tem 5,1 MB por incluir os temas e o `highlight`. |
| Licença por arquivo e transitivas | **[Pendente]** Os bundles de `plugin/markdown` (marked) e `plugin/highlight` (highlight.js) incorporam código de terceiros; suas licenças e avisos devem ser inventariados arquivo a arquivo **antes** de qualquer inclusão, como exige [AGENTS.md](../AGENTS.md). Se só o núcleo for usado, esse inventário se reduz ao núcleo e aos temas escolhidos. |
| Slides.com | **[Verificado]** O `README.md` apenas recomenda o Slides.com como editor visual, "feito pelos mesmos autores". **[Pendente]** Os termos do Slides.com não foram lidos; trate-o como serviço comercial de terceiros: nenhuma parte dele é usada, replicada ou presumida MIT. |

### 2.2 Compatibilidade com a arquitetura do EEVL

| Requisito | Resultado |
|---|---|
| Incorporação local, sem CDN, npm ou backend em execução | **[Verificado]** O núcleo não carrega nada externo. O plugin `math` busca KaTeX ou MathJax em `cdn.jsdelivr.net` por padrão (`katex.local` troca a origem). O plugin `math` espera `<local>/dist/katex.min.js` como script clássico, e `assets/vendor/katex/` do EEVL só tem `katex.mjs`: **não é compatível sem adaptação**, e o EEVL já tem renderização própria de LaTeX, de modo que o plugin não deve ser usado. |
| CSP do EEVL, sem `unsafe-eval` | **[Verificado]** Nenhum `eval(`/`Function(` nos bundles do núcleo nem dos plugins. Núcleo e plugin `markdown` rodaram sob `default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; style-src 'self'; img-src 'self' data:` (a mesma do EEVL Scripts) com **zero** eventos `securitypolicyviolation`. O Reveal altera estilos pelo CSSOM (`element.style…`), que `style-src 'self'` permite; atributos `style` no HTML escrito à mão e `<style>` injetado seriam bloqueados. |
| Plugin `notes` (visão do orador do Reveal) | **[Hipótese]** Abre `about:blank` com `window.open` e escreve nele um HTML que contém `<script>` por `document.write`. Isso tende a ser bloqueado por `script-src` sem `unsafe-inline`. **Não testado.** O EEVL já tem Presenter Mode e anotações; recomenda-se **não usar** o plugin `notes`. |
| Módulos ES e JavaScript puro | **[Verificado]** `import Reveal from './dist/reveal.mjs'` e `new Reveal(elemento, config)`, sem framework. Há também o build UMD. |
| Hospedagem estática, PWA, offline | **[Verificado]** São arquivos estáticos locais. Integração com `data/offline-manifest.json` e com o service worker é trabalho de integração, não limitação do Reveal. |
| Estabilidade das APIs, manutenção e maturidade | **[Verificado, parcial]** Projeto de 2011, com publicação em 2026 e tipos TypeScript próprios; a API pública (`initialize`, `slide`, `next`, `sync`, `layout`, `configure`, `getState`/`setState`, `on`/`off`, `registerPlugin`, `destroy`) existe no código. **[Pendente]** Histórico de quebras entre versões maiores, atividade de issues e contribuidores não foram consultados. |

### 2.3 Comportamentos relevantes

| Pergunta | Resultado |
|---|---|
| Várias instâncias na mesma página | **[Verificado]** `new Reveal(el, {embedded: true, …})` permite duas decks independentes; não há `window.Reveal` global no build ES (`typeof window.Reveal === 'undefined'`). Cada instância navegou sem afetar a outra. Cuidados: vários `keydown`/`pointerdown`/`wheel`/`resize`/`hashchange` ficam registrados em `document` ou `window` por instância; use `keyboardCondition: 'focused'` e `hash: false`. **[Hipótese]** Muitas instâncias simultâneas multiplicam esses *listeners*; não medido. |
| Controle programático | **[Verificado]** API acima. |
| Eventos de entrada e saída de slide | **[Verificado]** `ready`, `slidechanged`, `slidetransitionend`, `beforeslidechange` (cancelável), `fragmentshown`/`fragmenthidden`, `overviewshown`, `paused`, `resize`. Os eventos de entrada e saída observados no experimento foram `slidechanged` e `slidetransitionend`. |
| Carregamento sob demanda | **[Verificado]** `data-src` em `img`, `video`, `audio` e `iframe` carrega o recurso quando o slide fica perto (`viewDistance`, `mobileViewDistance`). Ao sair, apenas `iframe[data-src]` é **descarregado** (`src` removido), e com `unloadIframes: true`. Ver conflito na seção 6. |
| Foco, teclado, mouse e toque | **[Verificado]** Controladores separados para teclado, toque, ponteiro, foco e roda do mouse, com `keyboard`, `touch`, `mouseWheel`, `keyboardCondition` e `controls` configuráveis. **[Pendente]** Disputa de teclado e foco com componentes incorporados (editor de código, Canvas): requer teste. |
| Desativar comportamentos nativos | **[Verificado]** Opções `controls`, `progress`, `keyboard`, `touch`, `overview`, `help`, `pause`, `jumpToSlide`, `hash`, `history`, `mouseWheel`, `postMessage`, `disableLayout`. |
| Tela cheia, modo orador, segundo monitor, notas | **[Verificado]** Tela cheia no núcleo; visão do orador e notas no plugin `notes` (ver acima). O EEVL tem seu próprio Presenter Mode para dois monitores. |
| Transições, animações, fragments, navegação não linear | **[Verificado]** `transition`, `backgroundTransition`, `autoAnimate`, `fragments`, slides verticais (`navigationMode: 'default'|'linear'|'grid'`), `shuffle`, visão geral. Navegação por índices `h/v/f`; saltos por `slide(h, v, f)`. |
| PDF e distribuição | **[Verificado, parcial]** Existem `view: 'print'`, `pdfMaxPagesPerSlide`, `pdfSeparateFragments`, `pdfPageHeightOffset` e o `printview`, ou seja, o PDF sai pela impressão do navegador. **[Pendente]** Qualidade do PDF com Canvas, SVG e gráficos científicos; componentes interativos precisam de uma imagem estática (seção 8). |
| Escala e Canvas, SVG, gráficos e aplicativos | **[Verificado]** O palco tem tamanho de projeto fixo (`width: 960`, `height: 700` por padrão), e é escalado com `transform: scale(...)` (`minScale: 0.2`, `maxScale: 2.0`). No experimento, um `<canvas>` de 400 px de largura (layout) ocupava 188 px na tela com escala 0,47. Consequências **[Hipótese]**: coordenadas de ponteiro de componentes que usam `getBoundingClientRect()` dividido por `offsetWidth` já se corrigem sozinhas, mas código que assume 1:1 entre pixel de layout e de tela, bitmaps de Canvas sem `devicePixelRatio × escala` (borrados) e bibliotecas que medem o DOM (por exemplo Plotly) precisam de teste. O `zoom` CSS aparece como alternativa interna do Reveal (`dom.slides.style.zoom`). |
| Contêiner estreito | **[Verificado]** Com `scrollActivationWidth` padrão de **435 px**, uma instância num contêiner de 300 px **entrou sozinha em modo de rolagem**, e `slide()`/`next()` deixaram de mudar o slide. Com `scrollActivationWidth: 0` funcionou. Importante para celulares e para quadros pequenos: o EEVL deve definir esse valor explicitamente. |

## 3. Experimentos de viabilidade realizados (temporários, fora desta PR)

Ambiente: Google Chrome for Testing 158.0.8127.107, headless, servidor HTTP local,
`reveal.js@6.0.2`. **Resultados qualitativos; sem medidas de desempenho.**

| # | Experimento | Resultado |
|---|---|---|
| E1 | Duas instâncias `embedded` na mesma página, sob a CSP do EEVL Scripts, com `slide()` e eventos | Zero violações de CSP; ambas inicializaram (`isReady`); `window.Reveal` indefinido; navegação independente (após ajustar E2). |
| E2 | Mesma página, contêiner de 300 px de largura | Segunda instância não navegava; causa confirmada: modo de rolagem automático (`scrollActivationWidth` 435). Com `0`, navegou normalmente. Foram necessárias quatro tentativas para isolar a causa; a primeira leitura (instância "quebrada") era artefato do experimento. |
| E3 | `<canvas>` de 400 px dentro do palco escalado | Escala 0,47: largura na tela 188 px (razão 0,47), `transform: translate(-50%, -50%) scale(0.47)` no elemento `.slides`. |
| E4 | Plugin `markdown` (`data-markdown`/`<textarea data-template>`) sob a CSP do EEVL | Renderizou título e lista; zero violações. |
| E5 | `import()` de `dist/reveal.mjs` a partir de uma página `file://` | **Falhou** ("Failed to fetch dynamically imported module"). O build UMD clássico (`dist/reveal.js`) existe, mas **não foi testado** sob `file://`. |

**Experimentos E6–E9 (MathLive)** estão na seção 7.2.

**Não testados:** plugin `notes` (janela do orador), PDF, `highlight`, toque, leitores de
tela, Firefox e Safari, iframes dentro de slides, Plotly e Canvas do EEVL dentro do palco
escalado, desempenho com várias instâncias, Workers e Blob URLs sob `file://`.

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

## 5. Comparação das alternativas

Dados de pacote: registro npm em 19/12/2026 (versão, licença, última publicação, tamanho
**descompactado**, dependências diretas). Itens de qualidade marcados **[Hipótese]** são
avaliações a partir do tipo de projeto, não de leitura do código dele.

### 5.1 Candidatos

| Projeto | Licença | Versão / última publicação | Papel | Observação |
|---|---|---|---|---|
| **Reveal.js** | MIT | 6.0.2 / 10/09/2026 | Motor de apresentação | 0 dependências de execução. Ver seção 2. |
| impress.js | MIT | 1.1.0 / 19/06/2022 | Motor com palco 3D "infinito" | 0 dependências; sem publicação desde 2022. Útil como referência para o Canvas infinito. |
| Marp (`@marp-team/marp-core`) | MIT | 4.4.0 / 04/09/2026 | Markdown → slides | 7 dependências; **sem editor visual**; Markdown é o modelo, o que conflita com posicionamento livre. |
| Slidev (`@slidev/cli`) | MIT | 53.5.1 / 17/12/2026 | Slides em Markdown/Vue | 69 dependências; exige ferramenta de construção (Vite/Vue). **Incompatível** com "sem compilação no navegador/backend" do EEVL. |
| Spectacle | MIT | 10.2.4 / 27/10/2026 | Slides em React | 23 dependências, React. Fora do padrão (JavaScript puro, sem framework). |
| Shower (`shower-core`) | MIT | 2.1.0 / 01/2025 | Motor mínimo | **[Hipótese]** Muito menos recursos que o Reveal. |
| Bespoke.js | campo de licença **ausente** no npm | 1.1.0 / 2022 | Motor mínimo | Licença não verificada: **não considerar**. |
| Konva | MIT | 10.14.0 / 09/12/2026 | Canvas 2D com objetos, seleção, transformações | 0 dependências. Candidato a **palco de edição**, não a motor de slides. |
| Fabric.js | MIT | 7.4.0 / 12/12/2026 | Editor de objetos em Canvas | 0 dependências; pacote grande (22 MB descompactados). Edita bitmaps/objetos em Canvas, mas **o conteúdo do EEVL é DOM/SVG** e se misturaria mal. |
| Excalidraw (`@excalidraw/excalidraw`) | MIT | 0.18.1 / 17/12/2026 | Quadro de desenho | React, 31 dependências, 47 MB descompactados. Fora do padrão. |
| tldraw | "SEE LICENSE IN LICENSE.md" (não MIT) | 5.7.0 / 11/12/2026 | Quadro infinito | **Excluído:** licença própria. |
| GrapesJS | BSD-3-Clause | 0.23.9 / 03/11/2026 | Construtor visual de páginas HTML | Licença permissiva, **não MIT**. 5 dependências, 12 MB descompactados. Editor de páginas, não de slides; não prevê palco escalado. **[Hipótese]** Difícil de integrar ao modelo de componentes do EEVL. |
| PptxGenJS | MIT | 4.0.1 / 06/2025 | Gerar `.pptx` | Apenas exportação de arquivos, **não** motor nem editor. Fora do escopo (a conversão será feita por IAs, 7.3). |
| **DeckCraft** (`storytold/deckcraft`) | MIT OU Apache-2.0 | 0.20.0 / commit de 19/12/2026 | Editor e apresentador de slides **em Rust**, com formato `.pptx` | Alfa; não é web/DOM. **Referência de design e fonte de ideias**, não dependência. Ver 5.3. |
| **MathLive** | MIT | 0.111.4 / 31/10/2026 | **Editor visual de equações** (`<math-field>`) | 0 dependências. Estudado na seção 7.2. |
| MathQuill | MPL-2.0 | 0.10.1 / 08/2022 | Editor de equações | Licença não MIT e sem publicação desde 2022: não considerar. |

Não foram encontrados, nesta investigação, editores visuais de slides HTML **MIT, mantidos e
sem framework** que possam ser incorporados diretamente. A busca foi feita apenas no registro
npm; é provável que existam projetos que a busca por nome não cobriu: **[Pendente]** nova busca
antes da etapa L3, incluindo repositórios no GitHub, que não foram acessados.

### 5.2 Avaliação das alternativas A, B e C

A — **editor próprio do EEVL + Reveal.js como motor**; B — **editor e motor próprios, com a
infraestrutura existente**; C — **adotar um editor/motor de terceiros** (as melhores
candidatas são Konva para o palco de edição e impress.js/Shower para o motor, ou GrapesJS como
base do editor).

| Critério | A. Editor próprio + Reveal.js | B. Tudo próprio | C. Editor/motor de terceiros |
|---|---|---|---|
| Complexidade de implementação | Média: palco de edição e adaptador; o motor já existe | **Alta:** palco, navegação, fragments, transições, escala, impressão, além do editor | Média a alta, mais a adaptação de um modelo alheio ao EEVL |
| Manutenção futura | Menor para o motor; o adaptador isola mudanças de versão | Maior e totalmente nossa | Depende do projeto e do seu modelo de dados; risco de abandono (impress.js, Bespoke) |
| Dependências | 1 de execução (Reveal), sem sub-dependências | Nenhuma nova | Variável; React/Vue/Vite excluem várias |
| Tamanho (núcleo) | ≈ 34 KB + 11 KB (gzip) | Código nosso (estimativa não feita) | Konva ≈ 2 MB descompactados; Fabric ≈ 22 MB; GrapesJS ≈ 12 MB |
| Desempenho | **[Pendente]** não medido | **[Pendente]** | **[Pendente]** |
| Liberdade de personalização | Alta no conteúdo e no editor; o motor impõe seu modelo de navegação e de DOM | Total | Limitada ao modelo do projeto |
| Experiência de autoria visual | Totalmente nossa (o motor não ajuda aqui) | Totalmente nossa | Pode acelerar um editor de objetos, mas com uma identidade de interface alheia ao EEVL |
| Integração com aplicativos do EEVL | Via contêineres de componentes; **conflitos de sessão** tratáveis fora do motor (seção 6) | Mais direta; sem conflitos de motor | O DOM/SVG do EEVL se mistura mal com editores de Canvas (Fabric/Konva) |
| Funcionamento offline | Sim | Sim | Depende do projeto |
| Acessibilidade | Reveal tem foco, teclado e ARIA básicos **[Hipótese; não testado com leitor de tela]**; o editor precisa de trabalho próprio | Totalmente nossa | Heterogênea; editores de Canvas costumam ser pouco acessíveis |
| Segurança | CSP do EEVL respeitada (E1, E4); plugin `notes` a evitar | Controlada | Mais código de terceiros para auditar |
| Dispositivos móveis | Toque e rolagem no motor; mas contêineres estreitos mudam de modo (E2) | Nossa responsabilidade | Heterogênea |
| Distribuição independente | O HTML exportado precisaria do Reveal e do runtime dos aplicativos; `file://` não funciona com módulos (E5) | Idem, sem o Reveal | Idem |

**Decisão — alternativa B.** A opção A reduziria o trabalho inicial com navegação e
transições. Mesmo com ela, o EEVL precisaria gerenciar o foco nos simuladores, as sessões,
a edição visual e a projeção. Usar uma única regra de escala e de visibilidade no editor,
na apresentação e no HTML do aluno simplifica os testes dessas interações. A equipe assume
a manutenção de teclado, toque, acessibilidade e impressão. L0 mede os riscos com exemplos
mínimos. A opção C exigiria substituir ferramentas que o EEVL já oferece.

### 5.3 DeckCraft (Rust) como referência de ideias **[Verificado em parte]**

Estudado a pedido do autor, lendo `README.md`, `Cargo.toml`, `docs/architecture.md`,
`ATTRIBUTION.md`, `NOTICE`, as licenças e a estrutura de `crates/` do commit de 19/12/2026
(clone raso, somente leitura). **Não** foram lidos, compilados nem executados os códigos
específicos; o que está abaixo sobre implementação é inferência a partir dessa documentação.

**Fatos verificados:**

- **Licença:** `LICENSE-MIT` e `LICENSE-APACHE` ("MIT OR Apache-2.0"). As marcas e logotipos do
  ArtCraft **não** são código aberto (`docs/brand/LICENSE-brand.txt`) e não devem ser usados.
- **Escopo:** apresentador e editor de slides nativo, escrito em Rust (≈190 mil linhas nos
  `crates/`), com mestres e layouts com *placeholders* que herdam posição e formatação, temas com
  esquemas de cor e fonte, seções, notas, 150+ formas predefinidas, conectores, mesclar formas
  (união, combinar, fragmentar, interseção, subtração), recorte de imagens, tabelas, gráficos,
  transições (inclusive *Morph*), animações, organizador de slides, modo apresentador, caneta,
  abrir e salvar `.pptx` e exportar PDF. Declara-se em **alfa** (projeto afirma ≈55% de prontidão
  estimada); versão 0.20.0.
- **Comandos:** "toda ação é um comando com id estável" (200+ comandos, com desfazer), acionável
  pela interface, por CLI, por canal de controle JSON e por **servidor MCP para agentes de IA**.
- **Formato próprio:** `.deckcraft` (zip com `presentation.json` e `media/`).
- **Web:** existe um aplicativo `deckcraft-web` (Rust compilado para WebAssembly com egui e
  WebGPU/WebGL2); a interface é desenhada em **canvas**, não em DOM.
- **Dependências:** vários componentes vêm de outro repositório do mesmo grupo, `craft-libs`
  (por referência Git). **[Pendente]** licenças e conteúdo desse repositório não foram lidos.

**O que dá para aproveitar [Proposta]:**

| Aspecto | Aproveitamento |
|---|---|
| Linguagem e interface Rust/egui | **Não** reutilizar código: o EEVL é JavaScript no navegador, com DOM/SVG, e os simuladores do EEVL precisam estar no DOM da página. Uma interface em canvas isolaria os aplicativos incorporados e prejudicaria teclado, foco e acessibilidade. |
| **Modelo de comandos com id estável** (interface, script e IA usam os mesmos verbos) | **Alta relevância.** Combina com o princípio textual da seção 7.2 e com a etapa L12: expor as operações do editor do Lecture como comandos nomeados, com desfazer, que a IA possa chamar (por AI Connection). Reaproveita-se a **ideia**, não o código. |
| Mestres, layouts, placeholders que herdam, temas com esquema de cor e de fonte | Referência para o modelo de temas e, depois, de mestres (9.1.4). |
| Recorte de imagens e **mesclar formas** (união/interseção/subtração) | Referência para o recorte por forma geométrica (9.1.3), inclusive operações booleanas entre formas. |
| Organizador de slides, miniaturas, animações e *Morph*, caneta | Referência de experiência para 9.1.1 e para animações. |
| Abrir e salvar `.pptx` | **Não está planejado** (decisão do autor, 19/12/2026: a princípio não será feito, sem excluir reavaliação): a conversão entre formatos é feita **por IAs**, a partir do formato textual do Lecture (ver 7.3). |
| WebAssembly como núcleo | O EEVL já prevê núcleos em WebAssembly ([WASM-KERNELS.md](WASM-KERNELS.md)); um núcleo derivado do DeckCraft é possível em tese, mas exigiria uma cadeia de construção Rust apenas de desenvolvimento, com artefato versionado e verificado. **[Hipótese]**, sem teste. |

**Decisão do autor (19/12/2026): aproveitar ideias.** **Regras para qualquer reaproveitamento de código:** licença por arquivo e dependências
transitivas auditadas, atribuição preservada (MIT ou Apache-2.0, à escolha), adaptador em vez de
modificar o original, e nada de marcas do ArtCraft. **Sem essa auditoria, só ideias.**

### 5.4 LibreOffice Impress como referência de ideias **[Hipótese; não estudado]**

**Decisão do autor (19/12/2026):** aproveitar **ideias** do DeckCraft (5.3) e do LibreOffice
Impress. Diferentemente do DeckCraft, o LibreOffice **não foi examinado nesta investigação**:
não houve acesso ao seu código nem à sua documentação, e a lista abaixo vem de conhecimento
geral sobre o programa, a ser **conferida** antes de virar requisito (etapa L0).

Ideias a examinar, por área:

| Área | Ideia a examinar no Impress |
|---|---|
| Visões | Visão normal, **organizador de slides**, visão de **tópicos** (outline, texto corrido da aula), páginas de **notas** e de **folhetos**; a de tópicos combina com o formato textual e com a edição por IA |
| Mestres | **Slides mestres** com estilos nomeados e campos de rodapé, número e data; painel de estilos; herança do mestre para o slide |
| Formas | Mesclar, subtrair e intersectar formas; combinar; **recorte** de imagem; texto em forma (Fontwork); conectores que acompanham as formas |
| Interação | Ação ao clicar, **hyperlinks internos** entre slides, apresentações personalizadas (sequências alternativas de slides: útil para aulas com navegação não linear) |
| Formato | **ODF** (`.odp`) como formato aberto e documentado, em XML compactado: referência para o formato textual da seção 7, como o PPTX para o DeckCraft |
| Exportação | PDF com notas/folhetos; exportação para HTML (no EEVL, o HTML é o destino das aulas; 7.3) |

**Cuidados de licença [Hipótese, a verificar]:** o LibreOffice é, pelo que se sabe, licenciado
sob MPL-2.0 (cópia por arquivo), **não MIT**. Por isso valem as regras de AGENTS.md: o EEVL só
reaproveita **ideias, comportamentos e formatos documentados**; nenhum código do LibreOffice
é copiado. O formato ODF é uma especificação aberta, mas a leitura e a escrita de `.odp` **não estão
planejadas** (a princípio, por decisão do autor em 19/12/2026; ver 7.3). Nomes e marcas do LibreOffice e do PowerPoint não são
usados no produto.

## 6. Sessões compartilhadas e ciclo de vida dos slides

### 6.1 O problema

Vários quadros, em slides diferentes, devem enxergar a mesma sessão de um aplicativo
(exemplo: buck com circuito no slide 1, parâmetros no 2, gráficos no 3 e controlador no 4).
Alterar um parâmetro num quadro atualiza os demais.

### 6.2 Conflitos com o gerenciamento de slides do Reveal.js

1. **Ciclo de vida do DOM.** **[Verificado]** O Reveal mantém só os slides próximos no DOM
   ativo (`viewDistance`) e esconde os demais; `iframe[data-src]` é **descarregado** ao sair
   do slide (a `src` é removida). Qualquer estado dentro desses iframes é perdido.
2. **Visão geral, rolagem e impressão.** **[Hipótese]** Nesses modos vários slides são
   exibidos ao mesmo tempo; N visualizações ao vivo de uma mesma sessão seriam renderizadas
   simultaneamente, ou seria preciso mostrar imagens estáticas. Isso exige tratamento
   explícito.
3. **Escala do palco.** **[Verificado]** O palco usa `transform: scale`. Componentes que
   medem o DOM precisam ser testados.
4. **Foco e teclado.** **[Hipótese]** As setas do teclado navegam slides; um editor de código
   ou um Canvas focado precisam capturá-las. `keyboardCondition: 'focused'` ajuda; o resto
   depende de teste.
5. **Contêiner estreito.** **[Verificado]** E2.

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
  código durante a leitura. A sintaxe detalhada será especificada em L1.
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

**Candidato estudado: MathLive** (pacote npm `mathlive@0.111.4`, lido e testado como na seção 2, em pasta
temporária fora do repositório).

| Item | Resultado |
|---|---|
| Licença e dependências | **[Verificado]** MIT, "Copyright (c) 2017 - present Arno Gourdol"; **sem dependências** de execução. **[Pendente]** inventário de licenças por arquivo (fontes, sons e CSS). |
| Distribuição | **[Verificado]** ES (`mathlive.min.mjs`) e UMD; elemento personalizado `<math-field>` com Shadow DOM (`shadowRoot` presente). Também há módulo SSR e adaptador Vue, que não interessam ao EEVL. |
| Tamanho | **[Verificado]** `mathlive.min.mjs`: 846.701 B / **228.192 B** (gzip -9). CSS estático: 13.205 B / 2.972 B. Fontes: 300 KB, com nomes `KaTeX_*.woff2` (as mesmas famílias de `assets/vendor/katex/fonts`, que já existem no EEVL: **[Hipótese]** `fontsDirectory` pode apontar para elas, sem duplicar; versões não comparadas). Sons: 244 KB, desativáveis (`soundsDirectory = null`). É grande: só deve ser carregado sob demanda, no modo de edição. |
| Código executável | **[Verificado]** Nenhum `eval(`/`new Function(` no bundle. |
| Tipografia | **[Verificado]** Dependências zero: o bundle traz o próprio tipógrafo (não importa o KaTeX) e usa as fontes do KaTeX. **[Hipótese]** Pode haver diferenças visuais pequenas entre a edição (MathLive) e a exibição final (KaTeX). |
| **CSP do EEVL** | **[Verificado — problema]** Com `style-src 'self'` (a política do EEVL Scripts), o MathLive gerou **761 violações** `style-src-attr` na página de teste: ele define atributos `style` inline nos nós da equação. O resultado é visível: o campo **ficou sem a equação** (captura de tela comparada), e a altura medida caiu de 38,5 px para 27,7 px. Com a diretiva `style-src-attr 'unsafe-inline'` (só atributos `style`; `script-src` e `style-src` inalterados) renderizou corretamente. As folhas de estilo do próprio componente (`adoptedStyleSheets`) não foram bloqueadas. |
| Funcionamento básico | **[Verificado]** Definir e ler LaTeX; inserção programática (`executeCommand`); evento `input`; teclado virtual (apareceu); saídas `latex`, `ascii-math` e `math-ml`. |
| Saída para IA | **[Verificado]** `getValue('math-json')` retornou vazio: o formato MathJSON depende de outro pacote (Compute Engine), não incluído. Para a IA, o **LaTeX** é o formato de troca; MathML e ASCII-math existem como saídas auxiliares. |
| Fidelidade do LaTeX | **[Verificado]** 11 expressões típicas (`\mathrm{j}\omega L`, matriz `bmatrix`, `\dfrac`, `\operatorname{Re}`, `aligned`, `\underbrace`, `\hat`/`\vec`/`\bar`, integral, `\text{…}`, `\sum`) voltaram **idênticas** após carregar e ler. Comando desconhecido (`\SI{5}{V}`, `\foo{`) é **preservado como texto** (sem exceção), mas **[Hipótese]** não é exibido como equação. Após uma edição, o LaTeX é **normalizado** (`V_o` virou `V_{o}`), o que gera diferenças inócuas em controle de versão: o documento deve gravar uma forma canônica própria. |
| Notação de engenharia | **[Verificado]** Macros próprias se registram (`macros`): `\phasor{V}` virou `\dot{V}`, e o campo preserva o comando original. Útil para fasores, unidades e símbolos do EEVL. |
| Várias instâncias, toque, teclado virtual, acessibilidade, Firefox/Safari, ponteiro em palco escalado | **[Pendente]** Não testados. O experimento usou um palco com `transform: scale(.5)`, mas só se mediu o tamanho; a seleção e o cursor com o mouse **não** foram testados. |

Experimentos desta seção: E6 (CSP estrita: 761 violações e equação ausente), E7 (CSP com
`style-src-attr 'unsafe-inline'`: renderizou), E8 (11 expressões, ida e volta idêntica), E9
(macros, tamanho e teclado virtual). Chrome 158 headless; sem medidas de desempenho.

**Opções para a CSP consideradas:**

1. **Aceitar `style-src-attr 'unsafe-inline'` apenas nas páginas de edição do Lecture** (não no apresentador nem nos demais aplicativos). Risco menor que `style-src 'unsafe-inline'` (não permite `<style>` nem scripts), mas **enfraquece** a política atual e exige ajustar as verificações de CSP existentes do EEVL.
2. **Isolar o editor de equações num documento próprio** (iframe de mesma origem, com sua própria CSP), comunicando-se por mensagens; a página principal mantém a CSP estrita. Custa uma camada de comunicação e o foco entre documentos.
3. **Editor próprio mais simples** sobre o KaTeX/SVG do EEVL (paleta de estruturas e campos preenchíveis), sem o MathLive. Mantém a CSP, mas é bem mais trabalho e dá uma experiência mais limitada.
4. **Pedir ao projeto MathLive** uma opção sem atributos `style` inline. **[Pendente]** Não consultado o repositório nem os issues do projeto.

**Decisão do autor (19/12/2026): opção 3**, um editor próprio sobre o KaTeX/SVG do EEVL,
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

**Decisão do autor (19/12/2026):** **a princípio** o EEVL não terá importadores nem exportadores de `.pptx`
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
| Download **completo** (autossuficiente) | **[Proposta]** HTML com o documento, os recursos pequenos e o código dos aplicativos usados **embutidos**. Viabilidade com os aplicativos reais: **[Pendente]** (ver E6 abaixo e limites). |
| Download **leve** (dependências no site) | **[Proposta, decisão do autor]** HTML com o documento e os recursos da aula, que **carrega do site do EEVL** o runtime e os aplicativos (bibliotecas grandes como KaTeX/Plotly ficam fora). Aceito para não gerar HTML muito grande; exige conexão ou cache offline. |
| Pacote portátil com recursos locais | **[Proposta]** Pasta ou ZIP com documento, recursos e o runtime necessário, servido estaticamente (qualquer servidor estático, ou o próprio site do EEVL). |
| Compartilhamento por URL | **[Proposta]** URL do site com o documento **vinculado** (arquivo hospedado) — um estado grande no próprio endereço não é proposto. |
| PDF estático | **[Proposta]** Usar CSS de impressão com quebra por slide e instantâneos de gráficos e circuitos. Validar legibilidade e paginação. |
| Execução offline | **[Proposta]** Pelo mecanismo de módulos offline existente; uma aula declara os aplicativos de que depende. |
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
  parecida com a do E6 no Moodle do autor, antes de prometer.
- **[Pendente]** Tamanho máximo de arquivo do Moodle (varia por instalação) versus o tamanho do modo completo.
- Pacotes padronizados (SCORM, LTI, H5P) **não estão planejados**; seriam uma decisão futura, à parte.

**Limitações técnicas [Verificado / Pendente]:**

- `file://`: **[Verificado]** `import()` de módulo ES falha (E5). Os aplicativos do EEVL são
  módulos ES com Workers por Blob URL; uma apresentação aberta por duplo clique **não deve ser
  prometida**.
- Web Workers e Blob URLs sob `file://`, service worker (exige `https:` ou `localhost`) e
  restrições de origem para `localStorage`/IndexedDB: **[Pendente]** testes específicos.
- **E6 [Verificado, escopo mínimo]:** uma página HTML **única**, aberta por `file://` em Chrome 158
  headless, com CSP restritiva por **hash** (`default-src 'none'`, `script-src` só com hashes SHA-256 dos
  scripts embutidos, `worker-src blob:`, `style-src` por hash) executou um `<script type="module">` embutido,
  criou um **Worker por Blob URL** e obteve resposta, e `localStorage` e IndexedDB funcionaram. `import()` de
  `data:` **falhou** (e gerou violação). Isso mostra que o **mecanismo** (script embutido por hash + Worker por
  Blob) é compatível com a CSP, **sem** `unsafe-inline`. **Não** testado: os aplicativos reais do EEVL
  (módulos ES com `import` entre arquivos precisariam ser **empacotados** em um só módulo), Plotly/KaTeX
  embutidos, Firefox/Safari, tamanho final, service worker (indisponível em `file://`).
- CSP: o HTML baixado deve declarar sua própria CSP, preferencialmente por **hash** dos scripts embutidos
  (E6), em vez de `unsafe-inline`. Isso exige **gerar** o HTML no momento do download (cálculo dos hashes).
- Modo completo: exige um **empacotamento** (bundle) dos módulos dos aplicativos usados; o tamanho cresce com
  as bibliotecas. O modo leve existe justamente para evitar HTML grande; o autor aceita dependências no site.
- Modo leve aberto por `file://`: carregar módulos do site depende de CORS e de `import()` entre origens;
  **[Pendente]** testar. Como alternativa, o modo leve pode ser servido/aberto pelo próprio site.

## 9. Experiência de autoria visual **[Proposta]**

Meta: criar aulas como no PowerPoint, sem programar. Primeira versão simples
(**não** reproduzir tudo do PowerPoint):

| Capacidade | Origem prevista |
|---|---|
| Miniaturas, reordenar, criar/duplicar/excluir slides | **Nova** (lista de slides sobre o documento) |
| Temas (padrão do usuário e do professor) | **Novo**, na primeira versão; ver 9.1.4. Aproveitam tokens de tema e a identidade azul do EEVL |
| Slides mestres e modelos (layouts) | **Nova**; **pós-MVP** |
| Posicionar livremente, redimensionar, girar | **Extração** de geometria e gestos do editor existente |
| Alinhar, distribuir, agrupar, camadas, guias e encaixe | **Nova** (encaixe/grade parcialmente existente em `geometry.js`) |
| Texto formatado, Markdown, LaTeX | **Novo** (rich text); LaTeX **reutilizável** (KaTeX/latex-svg) para exibir |
| **Equações com editor visual** (alternável para LaTeX), macros de engenharia | **Novo**; editor próprio sobre o KaTeX/SVG (decisão do autor), com o MathLive como referência de validação (seção 7.2); o documento guarda LaTeX |
| Imagens, SVG, vídeos, hyperlinks | Imagem já tratada em `drawing.js` (limite 10 MB); vídeo e hyperlink **novos** |
| **Recorte** de imagens, figuras e quadros, retangular e por forma geométrica | **Novo**; ver 9.1.3 |
| **Inserir simulador** (integral ou parte, nível de interação, sessão) | **Novo**; ver 9.1.2 |
| Formas, setas, desenhos | **Reutilizável** (`drawing.js`) |
| Tabelas | **Nova**; **pós-MVP** |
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
4. **Slides mestres e modelos (layouts):** manter fora do MVP, como proposto (9.1.5), já que os **temas** entram na primeira versão (item 11)?
5. Prioridade do **Canvas infinito** (posterior ao modelo de slides?).
6. Se o Lecture ficará na **plataforma principal** ou terá catálogo próprio (a PR atual não altera o catálogo).
7. Política para **vídeos** (vinculados, tamanho máximo) e para **recursos de terceiros** em aulas distribuídas.
8. Quais aplicativos serão **os primeiros** a oferecer o modo de montagem (sugestão: FastSim, por já ter núcleo e Worker).
9. **Editor de equações: decidido** em 19/12/2026 — editor próprio sobre o KaTeX/SVG, reaproveitando e validando com o que for bom de outros (seção 7.2). Resta definir o escopo inicial e se haverá toque e teclado virtual na primeira versão.
10. Confirmar que **LaTeX é o formato guardado** para equações, com um conjunto de macros do EEVL a definir.
11. **Temas:** confirmar o modelo em camadas (9.1.4), se o tema do professor é distribuído com a aula, e o conjunto inicial de temas.
12. **Recorte:** escopo inicial (retângulo, elipse, polígono) e se vale também para quadros de simulador (9.1.3).
13. **DeckCraft e LibreOffice Impress: decidido** em 19/12/2026 — **aproveitar ideias**, não código (5.3 e 5.4). Importar e exportar `.pptx`/`.odp` **não está planejado** (a princípio): a conversão fica com as IAs (7.3).
14. **Download em HTML: decidido (direção)** em 19/12/2026 — o formato padrão da aula é HTML; o professor baixa o HTML completo (com simulador embutido) ou, para não gerar arquivo grande, uma versão leve com dependências no site (8). Pendente: validar com os aplicativos reais (L0/L10) e escolher o padrão de download.
15. **Moodle:** confirmar se o uso em Moodle (HTML enviado e aberto pelo próprio Moodle) é requisito do MVP do download (o relato do autor com o SysOApp indica que scripts embutidos funcionam) e testar Workers e armazenamento no Moodle dele (8).
16. **Narração em áudio (9.1.6):** confirmar se entra no MVP ou depois do modo apresentador; se o áudio é por slide ou contínuo; limite de duração/tamanho no download completo; se a legenda/transcrição por IA é desejada; e se a primeira versão aceita só **áudio pronto por slide** (gerado por IA ou gravado fora) em vez de gravar no editor.
17. **Importar aula em HTML (7.4):** confirmar os três níveis, o conteúdo mínimo da convenção de HTML editável (nível 2), se o HTML livre entra como bloco opaco na primeira versão, e a política de isolamento do código importado.

### 12.2 Limitações desta investigação

- Documentação oficial (revealjs.com), histórico de issues, versões anteriores do Reveal e termos do Slides.com **não foram lidos**; a avaliação de estabilidade de API e de manutenção é, por isso, parcial.
- Os experimentos cobrem **apenas Chrome headless**; Firefox, Safari, dispositivos móveis, leitores de tela e toque **não foram testados**.
- Não houve medição de desempenho nem de memória.
- A busca por alternativas foi feita no registro npm; repositórios do GitHub e catálogos de projetos não foram consultados.
- O LibreOffice Impress **não foi estudado**; a seção 5.4 é uma lista de pontos a examinar, sem verificação.
- O DeckCraft foi estudado apenas pela documentação, licenças e estrutura de pastas; seu código, testes e o repositório `craft-libs` não foram lidos.
- O MathLive foi estudado pelo pacote publicado, com buscas no bundle e experimentos em Chrome headless; o código-fonte do projeto, a documentação, os issues e a acessibilidade (leitor de tela) **não** foram consultados.
- As afirmações rotuladas **[Hipótese]** devem ser tratadas como perguntas a responder em L0.

## 13. Referências

Consultadas: **pacote npm `reveal.js@6.0.2`** (código, `package.json`, `LICENSE`,
`README.md`, `dist/`, `js/`) e **registro npm** para as demais bibliotecas. Referências
para o leitor, **não lidas** nesta investigação:

- Reveal.js — código-fonte: <https://github.com/hakimel/reveal.js>; documentação: <https://revealjs.com>; pacote: <https://www.npmjs.com/package/reveal.js>
- Slides.com (serviço comercial dos mesmos autores, **fora da licença MIT**): <https://slides.com>
- MathLive <https://github.com/arnog/mathlive> · <https://mathlive.io> (referências para o leitor, **não lidas**; o estudo usou o pacote npm `mathlive@0.111.4`)
- LibreOffice <https://www.libreoffice.org> e a especificação ODF (OASIS) — referências para o leitor, **não lidas**
- DeckCraft <https://github.com/storytold/deckcraft> (clone raso de 19/12/2026; leitura de documentação, licenças e estrutura)
- impress.js <https://github.com/impress/impress.js> · Marp <https://marp.app> · Slidev <https://sli.dev> · Spectacle <https://github.com/FormidableLabs/spectacle> · Konva <https://konvajs.org> · Fabric.js <https://fabricjs.com> · Excalidraw <https://github.com/excalidraw/excalidraw> · tldraw <https://tldraw.dev> · GrapesJS <https://grapesjs.com> · PptxGenJS <https://gitbrent.github.io/PptxGenJS/>
- Documentos do EEVL: [ARCHITECTURE.md](../ARCHITECTURE.md), [ROADMAP.md](../ROADMAP.md), [AGENTS.md](../AGENTS.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [API.md](API.md), [VISUAL-EDITOR.md](VISUAL-EDITOR.md), [PRESENTER-MODE.md](PRESENTER-MODE.md), [PRESENTER-INTEGRATION.md](PRESENTER-INTEGRATION.md), [FILE-PROTOCOL.md](FILE-PROTOCOL.md), [AI-CONNECTION.md](AI-CONNECTION.md), [WORKER-EXECUTION.md](WORKER-EXECUTION.md), [UI-CONVENTIONS.md](UI-CONVENTIONS.md), [evlm/IR.md](evlm/IR.md)
