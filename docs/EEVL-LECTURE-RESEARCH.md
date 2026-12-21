# EEVL Lecture — investigação técnica e comparação de ferramentas

Este documento reúne os experimentos e as comparações que fundamentaram o
[plano de implementação](EEVL-LECTURE-PLAN.md). A decisão de 21/12/2026 foi desenvolver
o motor de apresentação no EEVL. As ferramentas examinadas aqui são referências.
Os resultados descrevem os ambientes testados e não garantem o comportamento do futuro Lecture.

A numeração das seções acompanha o estudo original. Para arquitetura, distribuição e
ferramentas de autoria, consulte as seções 7, 8 e 9 do plano.

## 1. Escopo e método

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
  descompactado, número de dependências diretas) vêm do registro npm. Os links da seção 13
  são referências para o leitor; seu conteúdo não foi lido aqui.
- Os experimentos são **verificações de viabilidade**, não benchmarks. Não há medições de
  desempenho neste documento. Os arquivos dos experimentos não fazem parte desta PR.
- Tamanhos "descompactados" do npm incluem testes, tipos e fontes, e **não** são o que o
  navegador baixaria; os tamanhos úteis estão na seção 2.1.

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
| PDF e distribuição | **[Verificado, parcial]** Existem `view: 'print'`, `pdfMaxPagesPerSlide`, `pdfSeparateFragments`, `pdfPageHeightOffset` e o `printview`, ou seja, o PDF sai pela impressão do navegador. **[Pendente]** Qualidade do PDF com Canvas, SVG e gráficos científicos; componentes interativos precisam de uma imagem estática (seção 8 do plano). |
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

## 4. Infraestrutura de referência

O [inventário do EEVL](EEVL-LECTURE-PLAN.md#4-inventário-da-infraestrutura-existente-do-eevl) fica no plano de implementação.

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

## 6. Ciclo de vida e sessões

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

## 7. Edição matemática

### 7.2 Avaliação do MathLive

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

A opção 3 foi escolhida. O escopo está na [seção 7.2 do plano](EEVL-LECTURE-PLAN.md#72-editor-visual-de-equações-e-princípio-textual).

## 8. Execução local e Workers

- **W1 [Verificado, escopo mínimo]:** uma página HTML **única**, aberta por `file://` em Chrome 158
  headless, com CSP restritiva por **hash** (`default-src 'none'`, `script-src` só com hashes SHA-256 dos
  scripts embutidos, `worker-src blob:`, `style-src` por hash) executou um `<script type="module">` embutido,
  criou um **Worker por Blob URL** e obteve resposta, e `localStorage` e IndexedDB funcionaram. `import()` de
  `data:` **falhou** (e gerou violação). Isso mostra que o **mecanismo** (script embutido por hash + Worker por
  Blob) é compatível com a CSP, **sem** `unsafe-inline`. **Não** testado: os aplicativos reais do EEVL
  (módulos ES com `import` entre arquivos precisariam ser **empacotados** em um só módulo), Plotly/KaTeX
  embutidos, Firefox/Safari, tamanho final, service worker (indisponível em `file://`).

## 12. Limites da pesquisa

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
