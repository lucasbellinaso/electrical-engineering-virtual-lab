# Bibliotecas de componentes (FastSim e EEVL Spice)

Estado: **plano; as PRs A, 1 e 2 (seção 15) estão implementadas no FastSim**, com o contrato em [EVLIB.md](EVLIB.md), que vale onde este texto divergir. Este documento planeja bibliotecas de componentes que o usuário
inclui por arquivo ou por link, bibliotecas do próprio EEVL que não são carregadas por padrão, e bibliotecas criadas pelo usuário, que aparecem
na paleta como uma categoria. O **formato de arquivo (`.evlib`) e o carregador são compartilhados** entre o FastSim (`experiments/fast-sim/`) e o EEVL Spice
(`experiments/circuit-editor/`); o **modelo de cada componente é separado por simulador**: blocos e submodelos no FastSim, `.subckt` e `.model`
no estilo Spice no EEVL Spice. É um plano à parte do [plano de melhorias do FastSim](FASTSIM-PLANO-MELHORIAS.md) (6 itens) para não disputar o
mesmo arquivo; se o autor preferir, vira o Item 7 dele sem mudar o conteúdo.

**Estado de cada afirmação:** *Decisão aprovada* = pedida pelo autor em 21/12/2026; *Proposta* = recomendação deste plano, ainda sem
aprovação; *Questão aberta* = depende do autor, com recomendação padrão para não travar; **a verificar** = depende de leitura do código
na implementação. Números de tamanho vêm de leitura da `main` (`9ab791a`); nenhuma medição de desempenho foi feita ainda.

Continuação em estudo (símbolos próprios, seletores e catálogo oficial): [COMPONENTES-PERSONALIZADOS.md](COMPONENTES-PERSONALIZADOS.md), plano ainda não aprovado.

Contratos vigentes (não duplicados aqui): [FAST-SIM.md](FAST-SIM.md) (formato do modelo, submodelos, modelos de componente),
[SHARED-COMPONENTS.md](SHARED-COMPONENTS.md) (identidade compartilhada entre Spice e FastSim), [VISUAL-EDITOR.md](VISUAL-EDITOR.md) («Subcircuito SPICE»,
«Buscar na pasta»), [SPICE-DIALECTS.md](SPICE-DIALECTS.md), [ANALOG-SPICE-PLAN.md](ANALOG-SPICE-PLAN.md), [COMPONENT-HELP.md](COMPONENT-HELP.md),
[I18N.md](I18N.md), [UI-CONVENTIONS.md](UI-CONVENTIONS.md), [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md) (execução segura),
[ARCHITECTURE.md](../ARCHITECTURE.md).

## 1. Objetivo e não objetivos

**Objetivo.** Hoje todo componente do FastSim vem no pacote da página, mesmo que o usuário só use meia dúzia. Queremos:

1. **Incluir bibliotecas** de componentes feitas por outras pessoas, a partir de um arquivo ou de um link da internet.
2. **Bibliotecas do próprio EEVL, opcionais**, que existem no site mas não são carregadas por padrão: o carregamento fica mais leve e a
   paleta mostra só o que importa ao usuário.
3. **Biblioteca própria**: o usuário cria componentes (com seu domínio físico: elétrico, mecânico, térmico ou de sinal), agrupa-os numa
   biblioteca, e ela aparece como uma **categoria na paleta**.
4. **Um só mecanismo para os dois simuladores.** Formato de arquivo, carregador, armazenamento, gerenciador e regras de segurança são os mesmos no
   FastSim e no EEVL Spice. Cada componente traz o **modelo de cada simulador separado** (no Spice, modelado no estilo Spice); um componente
   pode ter um modelo só ou os dois.

**Não objetivos.** Não cria novo motor nem novo domínio físico (o motor tem elétrico, mecânico, térmico e sinais; ver 4.3). Não executa
código vindo da biblioteca fora do caminho já seguro dos scripts (sem `eval`, sem `Function`, só AST validada em Worker, conforme
[AGENTS.md](../AGENTS.md)). Não traz Wasm dentro de biblioteca na primeira versão (ver 8.5). Não é um repositório central nem exige
servidor: a hospedagem continua estática. Não altera equações nem resultados de simulação existentes. **Não une os motores**: o FastSim continua causal e multidomínio, o EEVL Spice continua
especializado em circuitos ([SHARED-COMPONENTS.md](SHARED-COMPONENTS.md), seção 1); só a embalagem, o carregamento e a paleta são comuns.

## 2. Decisões aprovadas (Lucas, 21/12/2026)

1. O usuário pode incluir **bibliotecas de componentes por arquivo e por link da internet**.
2. O EEVL terá **bibliotecas próprias que não são carregadas por padrão**, para deixar o carregamento mais leve: só o que importa ao
   usuário é carregado.
3. O usuário pode **criar a própria biblioteca** de componentes, **com seu domínio físico**, e ela fica **carregada como uma categoria**
   da paleta de componentes.
4. O mecanismo deve servir **também ao EEVL Spice**, com componentes modelados no estilo Spice; o formato e o carregador são compartilhados e o
   modelo de cada simulador é separado.
5. Entrega inicial é **só plano** (esta PR documental); a implementação vem em PRs separadas (seção 15).

Revisão da PR pelo autor (21/12/2026), incorporada ao plano:

6. **Coexistência de versões.** Componentes da versão 1 e da versão 2 de uma mesma biblioteca podem coexistir no mesmo circuito; cada cópia é
   identificada por **biblioteca, componente e conteúdo**, preservando inclusive modificações locais (seção 12.4).
7. **Procedência preservada**, inclusive no `.evlm`, em vez de aceitar a perda: autor e instituição, biblioteca e versão, identificação do componente,
   *hash* do conteúdo, referência bibliográfica e DOI quando houver, e licença (seção 12.5). Liga-se à política de citações do EEVL ([CITATION.md](../CITATION.md)).
8. **O editor de componentes cobre quatro partes:** modelo interno, representação gráfica externa com posicionamento de pinos, caixa de propriedades
   e parâmetros configuráveis, e documentação e ajuda (seção 13.1). É recurso fundamental para colaboradores desenvolverem bibliotecas completas.
9. ~~Primeira biblioteca oficial «Conversores Estáticos».~~ Retirada pela Decisão 16.

Formato do arquivo, decidido pelo autor em 21/12/2026 (substitui o envelope JSON da primeira redação):

10. **Formato próprio `.evlib`, em texto** (não JSON nem ZIP), com vários modelos EVLM dentro. A biblioteca serve para armazenar os modelos que a pessoa criou.
11. **Só os modelos do primeiro nível são componentes** e aparecem na paleta. Um modelo dentro de outro é peça auxiliar e não aparece.
12. **A paleta copia para o circuito só o modelo do componente colocado** (com o que está dentro dele), nunca a biblioteca inteira.
13. **Sem bloco de exemplo** (`example`) na biblioteca.
14. **A biblioteca serve somente para colocar componentes na paleta.** O circuito não a referencia: usa a cópia do componente.
15. **Funciona como uma *playlist*.** O usuário cria componentes no FastSim (modelos com portas e entradas) e os coloca na biblioteca personalizada que quiser.
    É o uso principal, e por isso entra já na PR 2.

Decisões de 22/12/2026 (valem sobre o texto anterior das seções seguintes):

16. **A biblioteca oficial «Conversores Estáticos» não é necessária.** Quem cria as bibliotecas é o usuário. A seção 4.5, a Questão 4 e a PR 6 ficam sem efeito.
17. **O EEVL Spice também tem bibliotecas, com o mesmo `.evlib`** e o modelo em netlist Spice.
18. **Instalação por link:** sim, só de `raw.githubusercontent.com`, `gist.githubusercontent.com` e `cdn.jsdelivr.net` (seção 8.2, opção C).
19. **Sem editor de componente próprio** (substitui a Decisão 8): os canvas do FastSim e do EEVL Spice são o editor. A PR 4 fica sem efeito.
20. **Ajuda** logo depois do Spice; a lista de componentes no botão **Citar** fica para depois.
21. **Paleta menor sem mexer no motor** (substitui a camada B, PR 8): os grupos de componentes do próprio EEVL entram na janela **Bibliotecas…** com «Mostrar na paleta».
    Um grupo escondido sai só da paleta: os circuitos que o usam abrem e simulam igual. **Por ora, tudo vem ligado.**

22. **Citação por componente.** Alguns componentes, poucos e específicos, são propostos num trabalho (por exemplo, a PLL de Cardoso, que ainda não existe no EEVL) e precisam
    dizer o que citar. O campo é opcional, e o botão **Citar** só mostra essa parte quando o circuito usa um deles. Antecipa a parte da Decisão 20 que ficaria para depois.

Todo o resto abaixo é *Proposta* ou *Questão aberta* (seção 16).

## 3. Estado atual (lido na `main`)

- **Paleta por categorias fixas.** `FASTSIM_CATEGORIES` (`assets/js/editor/domains/fastsim.js`) lista 12 ids (`electrical`, `measures`, `io`,
  `math`, `linear`, `discrete`, `logic`, `routing`, `scripts`, `machines`, `mechanical`, `thermal`), cada um com os tipos cujo `cat` coincide.
  `buildPalette()` (`experiments/fast-sim/app.js`) cria uma seção por categoria (`addCategory`) e uma miniatura (`previewSvg`) **para cada tipo**,
  no carregamento. O nome vem de `tr('cat.<id>')`; o recolhimento fica em `localStorage['eevl-fast-sim-categories']`
  (`assets/js/ui/palette-categories.js` cuida só do DOM, filtro e abrir/fechar).
- **Categoria dinâmica já existe: `submodels`.** Depois das fixas, `buildPalette` acrescenta a seção `cat.submodels` com um item por submodelo
  do modelo (`model.submodels`, tipo `sub.<chave>`). É o mecanismo mais próximo de «componente definido pelo usuário».
- **Submodelos = componentes do usuário.** [FAST-SIM.md](FAST-SIM.md) (seção 3, «Submodelos») define um modelo completo dentro de outro: portas
  (componentes `port`, com `portKind` e domínio), parâmetros com padrão, `init`, `functions`, `post`, símbolo externo (`external`), bibliotecas
  aninhadas e detecção de ciclos. `createFastSimRegistry(submodels, extraPackages)` (`assets/js/fastsim/submodel.js`) já aceita **pacotes extras**
  e `registry.register(pkg)`; `flattenModel` achata tudo antes de simular. A GUI (aba Modelo › Submodelos) cria, abre, renomeia e exclui.
- **Spice: o equivalente já existe em pedaços.** O EEVL Spice (`experiments/circuit-editor/`) trata a **netlist de texto como fonte da verdade**
  (o diagrama é sincronizado por `analog-sync.js`). Já tem: o bloco `spice_subckt` (`analog-subckt-block.js`: uma caixa-preta de um `.subckt` com
  pinos e lados escolhidos; netlist `X<n> … <nome>` mais `.include "<arquivo>"`, **sem copiar** a definição), definições `.subckt`/`.model`/`.param`
  dentro da netlist, o pré-processador `netlist-expand.js` (`.include`, `.lib seção`, subcircuitos aninhados) que lê arquivos de um mapa
  `{nome: texto}`, o painel **Pasta** e **Buscar na pasta** (catálogo de `.model` e `.subckt` de uma pasta aberta, só Chromium) e a paleta por
  categorias (`CAT_KEY = 'eevl-circuit-editor-categories'`, mesmo `createPaletteCategories`). A CSP é igual à do FastSim, só sem `blob:`. **Não há** biblioteca
  instalável do navegador, por link nem do site: sem pasta aberta, um `.include` é erro explícito.
- **Modelos de parâmetros.** `eevl-fastsim-component` (versão 1; `assets/js/fastsim/component-models.js`) preenche os parâmetros de diodo, IGBT
  e MOSFET a partir de arquivos da pasta do projeto («Buscar na pasta»). Não define componentes novos, só valores.
- **Armazenamento.** Pasta do projeto pelo File System Access (handle no IndexedDB `eevl-fast-sim`, só Chromium), preferências em `localStorage`
  (`assets/js/ui/editor-prefs.js`), abas de projeto em memória (`assets/js/ui/doc-tabs.js`).
- **CSP da página:** `default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none';
  style-src 'self'; img-src 'self' data:`. Hoje a página **não pode** buscar nada fora da própria origem.
- **Tamanhos atuais** (bytes no repositório, sem compressão de rede): `fastsim.js` do domínio 127 588, `blocks.js` 149 589, `network.js` 77 526,
  `model.js` 116 327, `submodel.js` 27 553, `app.js` 125 782 e `locales.json` do aplicativo 260 576 (um só arquivo, com os três idiomas). A ajuda
  tem 280 arquivos em `assets/js/help/components/fastsim/`. O manifesto offline do `fast-sim` lista 869 arquivos.
- **Offline.** O service worker pré-armazena só a casca; cada aplicativo é preparado sob demanda a partir de `data/offline-manifest.json`
  (gerado e conferido por `scripts/build-offline-manifest.mjs`, que `node scripts/check.mjs` executa). Regra do projeto: não precachear todos os
  aplicativos.

**Conclusão do levantamento.** O que o usuário chama de «componente definido por ele» já é o **submodelo**. O motor, porém, **não** é
modular por tipo: tipos nativos estão em módulos grandes e estáticos. Por isso o plano separa duas coisas bem diferentes (seção 4): bibliotecas
de **dados** (viáveis já, reutilizando submodelos) e **tipos nativos opcionais** (exigem dividir o código; só depois de medir).

## 4. Conceitos

### 4.1 O que é uma biblioteca (Proposta)

Um arquivo de texto `.evlib` (Decisão 10, seção 5), **só dados**, com os metadados da biblioteca e um bloco `model … end` por componente. Peças auxiliares
ficam dentro do modelo que as usa (Decisão 11), de modo que cada componente é autossuficiente. Predefinições de parâmetros (folhas de dados, cartões
`.model`) e textos de ajuda no arquivo ficam para depois da primeira versão.

Biblioteca não contém JavaScript, HTML nem SVG. Os scripts dos componentes do FastSim (`init`, `functions`) são texto do EEVL Scripts e só
rodam pelo caminho já seguro (seção 8.3); o texto Spice só passa pelo analisador do EEVL Spice (`netlist-expand.js` e o leitor de netlist).

**Modelos separados por simulador, identidade compartilhada.** Um componente da biblioteca tem um `id` conceitual, rótulo e símbolo comuns
(quando houver correspondência, como pede [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md), seção 1); `models.fastsim` e `models.spice` não precisam
ser equivalentes numericamente, e o carregador **não os converte um no outro**. Cada aplicativo mostra só os componentes que têm modelo para ele, e
a interface diz quando o outro simulador não tem (por exemplo, «sem modelo Spice»).

### 4.2 Três origens (Proposta)

| Origem | Onde está | Quando carrega | Identidade |
|---|---|---|---|
| **Do EEVL (opcional)** | `assets/libraries/<id>.evlib`, listada em `assets/libraries/index.json` (pasta compartilhada, **a decidir**, Questão 14) | só depois de o usuário **instalar**; nunca por padrão | prefixo reservado `eevl.` |
| **De arquivo** | escolhido no computador (seletor de arquivo ou arrastar) | ao instalar; copia para o armazenamento local | `autor.nome` declarado no arquivo |
| **De link** | URL https escolhida pelo usuário | ao instalar; copia para o armazenamento local e guarda a origem | idem, mais a URL e o *hash* |
| **Do usuário** | criada no próprio aplicativo | desde a criação; fica no armazenamento local | `user.<apelido>` |

Instalada, uma biblioteca de qualquer origem é só uma cópia local (seção 9); a origem serve para atualizar e para mostrar a procedência. Como os dois
aplicativos são da mesma origem web, **instalar uma vez vale para os dois**.

### 4.3 Domínio físico (Decisão 3, forma proposta)

Cada componente declara o **domínio de cada porta** com os mesmos tipos que o motor já entende: elétrica (`kind:'electrical', domain:'electrical'`),
mecânica (`domain:'mechanical'`), térmica (`domain:'thermal'`) e sinal (`signal-in`/`signal-out`), como as portas `port` do submodelo
([FAST-SIM.md](FAST-SIM.md), seção 4). A biblioteca resume em `domains: [...]` quais domínios usa (informação de busca e de aviso, não regra).
**Domínio novo** (por exemplo, hidráulico) exige novo adaptador no motor e **não** faz parte deste plano (Questão 3). No Spice o domínio é sempre
elétrico (nós e correntes); os pinos de `models.spice` não têm domínio, só nome e papel (entrada, saída, alimentação, terra).

### 4.4 Duas camadas de «não carregar por padrão» (Proposta)

- **Camada A, dados (viável já).** Componentes compostos vivem em arquivos `.evlib` separados; a paleta só mostra, e o registro só
  conhece, os das bibliotecas instaladas. Ganho: paleta menor, menos miniaturas desenhadas na abertura, ajuda e textos fora de
  `locales.json`. **Não** reduz o JavaScript do motor.
- **Camada B, tipos nativos opcionais (só depois de medir).** Tirar do pacote padrão tipos que o motor implementa em código (por exemplo, um
  conjunto de máquinas ou de blocos pouco usados) exige dividir `fastsim.js`, `blocks.js` e `network.js` em pacotes carregados sob demanda
  e carregar também a ajuda e a tradução desses tipos. O registro aceita pacotes extras (`registry.register`), mas as tabelas do motor são
  estáticas (**a verificar**). Por risco de regressão numérica, é um plano à parte (PR 8 da seção 15), condicionado à medição da PR 0.

### 4.5 Primeira biblioteca oficial: «Conversores Estáticos» (retirada pela Decisão 16)

Mantida só como registro; não será feita.

Serve para validar toda a infraestrutura (arquivo, instalação sob demanda, paleta, cópia para o documento, procedência, ajuda e três idiomas) **antes** de
expandi-la. Regras:

- Id `eevl.conversores-estaticos`, opcional (nunca carregada por padrão), com título e descrição em pt-BR, en e es. **Nada sai da instalação padrão**: um
  teste confere que a paleta e os tipos do FastSim e do Spice, sem a biblioteca instalada, são idênticos aos de antes.
- Componentes (**estágios de potência** compostos de peças que o EEVL já tem: chaves, diodos, indutores, capacitores): **Buck**, **Boost**, **Buck-Boost**,
  **ponte completa** (ponte H) e **inversor trifásico** (dois níveis). Pinos de entrada e saída de potência e pinos de comando das chaves; o gerador de PWM
  e a carga **não** entram (o usuário usa os blocos existentes), para o componente continuar didático e reutilizável. Parâmetros iniciais: indutância,
  capacitância e resistências parasitas opcionais, com padrões coerentes. O conteúdo exato (por exemplo, se o capacitor de saída faz parte do componente)
  é **Questão 4**.
- **Modelos:** `models.fastsim` para os cinco (submodelos). `models.spice` (`.subckt` com chaves controladas e diodos) **só quando houver teste de
  equivalência qualitativa contra o FastSim**; o componente sem modelo Spice aparece no Spice como indisponível, sem erro (seção 4.1).
- **Validação** conforme [VALIDATION.md](VALIDATION.md): casos analíticos em regime permanente e condução contínua (relações de tensão de cada topologia em
  função da razão cíclica, ondulação de corrente do indutor), reaproveitando o caso de referência do buck já existente no repositório
  (`tests/fastsim-buck-reference.test.mjs`) e o conferido contra o FastSim sem biblioteca (o mesmo circuito montado peça a peça dá o mesmo resultado).
  Fórmulas e referências bibliográficas só entram **depois de verificadas na fonte**; nenhum valor é afirmado antes.
- **Procedência:** autoria, instituição, licença e referências preenchidas (seção 12.5), pois a biblioteca é também o exemplo de como preencher.

## 5. Formato da biblioteca (`.evlib`, versão 1) (Decisões 10 a 15; detalhes propostos)

### 5.1 Arquivo

```
evlib 1
library conversores
  title = text(pt_BR='Conversores prontos', en='Ready-made converters', es='Convertidores listos')
  id = 'joana.conversores'
  version = '1.2.0'
  authors = ['Joana Silva']
  license = 'CC-BY-4.0'

  model buck                       % primeiro nível: componente da paleta
    title = text(pt_BR='Buck síncrono', en='Synchronous buck')
    ports ... end
    parameters ... end
    netlist
      X1 = celula(...)
    end
    model celula ... end           % dentro de outro modelo: peça auxiliar, fora da paleta
  end

  model boost ... end
end
```

- `.evlm` se abre e simula; `.evlib` se instala na paleta. Cada `model` tem a sintaxe do `.evlm` ([evlm/README.md](evlm/README.md)) e é lido pelo mesmo leitor;
  são novos o cabeçalho `evlib 1`, o bloco `library … end`, os metadados e vários `model` lado a lado (hoje o segundo dá E113).
- A ordem dos modelos no arquivo é a ordem na paleta. Um modelo de primeiro nível **não usa** outro de primeiro nível: a peça comum a dois componentes é
  repetida dentro de cada um, o que mantém a cópia (Decisão 12) completa sem buscar dependências.
- `simulation`, `analysis` e `checks` não valem na biblioteca. Um modelo `.evlm` salvo na biblioteca perde essas linhas, com aviso.
- `id` é `autor.nome` (`^[a-z0-9]+(\.[a-z0-9_-]+)+$`, até 64 caracteres); o prefixo `eevl.` é reservado às bibliotecas do EEVL e **verificado pela origem**,
  nunca pela declaração do arquivo. `version` é semver (seção 6).
- **Metadados na biblioteca do usuário:** só o nome é pedido; `id` e `version` são preenchidos pelo aplicativo. Bibliotecas do EEVL exigem `title` nos três
  idiomas, autor e licença. Nas de terceiros, a falta de autor ou licença gera aviso. Instituição, ORCID, referências e DOI (Decisão 7): sintaxe a definir na PR 1.
  São campos **declarados**: o EEVL não os confirma.
- Nome de componente: `^[A-Za-z][A-Za-z0-9_]{0,47}$`, sem `__`. Sem `title`, a paleta mostra o nome.
- **Limites** (validados antes de instalar): arquivo até 2 MiB e até 200 componentes; rótulos até 80 caracteres, descrições até 2 000.
- ***Hash* por componente:** `sha256` da forma normalizada do bloco `model`, com o que está dentro dele; mudar o `boost` não marca o `buck` como alterado.
  O *hash* do **arquivo** é outro valor, usado só para fixar um link (seção 6).
- **Erros** dizem arquivo, linha e motivo, como no `.evlm`.
- **Sem referência a partir do circuito (Decisão 14):** um `.evlm` não aponta para um `.evlib`. O `library('arquivo.evlm')` das etapas 14 e 15 de
  [evlm/PLANO.md](evlm/PLANO.md) é outro recurso, entre modelos, e não faz parte deste plano.

**Leitura deste documento:** `models.fastsim` é o bloco `model` do componente; `models.spice` é o código Spice que o acompanhará, cuja sintaxe no `.evlib` está
em aberto (Questão 22).

**Pré-requisito, corrigido na PR A** (`tests/evlm-nested-models.test.mjs`). Como era na `main` `74ef6c4`, em Node, com resistores: dois modelos que têm, cada um, uma peça auxiliar **de mesmo nome** (`celula`)
eram simulados com uma só das duas, **sem erro nem aviso**. Com 10 Ω em um e 40 Ω no outro, em série em 10 V, a corrente deu 0,5 A em vez de 0,2 A; o
mesmo ocorria por `component('lib.evlm#buck')`. Agora o nome da peça auxiliar vale só dentro do modelo que a contém ([evlm/README.md](evlm/README.md), «Escopo dos submodelos»).

### 5.2 Modelo do FastSim (`models.fastsim`)

Um `model` na sintaxe vigente do `.evlm`, **sem formato novo** para o conteúdo: abrir, simular e achatar usam `flattenModel` sem mudança. O adaptador valida
com `validateModel`, confere `requires.blocks` contra os tipos conhecidos (tipo desconhecido **bloqueia a instalação desse componente**, por exemplo,
biblioteca feita para uma versão mais nova) e limita a profundidade de submodelos aninhados a 8. Predefinições `simulator: "fastsim"` usam o validador
de `eevl-fastsim-component`.

### 5.3 Modelo do EEVL Spice (`models.spice`)

O modelo é **texto Spice** no dialeto que o EEVL Spice já lê ([SPICE-DIALECTS.md](SPICE-DIALECTS.md)), nunca um formato de grafo:

- `kind: "subckt"`: `text` contém **uma** definição `.subckt … .ends` de nível superior (subcircuitos aninhados e `.param`/`.func` dentro dela
  seguem `netlist-expand.js`); `name` é o nome do subcircuito; `pins` dá, para cada pino da linha `.subckt`, `side` (`l`, `r`, `b`, como o bloco
  `spice_subckt`) e `role` opcional (`in`, `out`, `supply`, `ground`, o mesmo vocabulário de `suggestPinRoles`); parâmetros com padrão vêm do
  `PARAMS:`. A coerência (mesmos pinos, mesma ordem, no máximo um pino embaixo, até `SUBCKT_MAX_PINS` = 32) é conferida no carregamento.
- `kind: "model"`: `text` é um `.model` único com tipo `D`, `NPN`, `PNP`, `NMOS` ou `PMOS` (os que o «Buscar na pasta» entende); outros tipos são
  recusados na v1.
- **Proibidos no texto da biblioteca:** `.include`, `.lib` e `.control` e qualquer diretiva que leia arquivo (uma biblioteca é **autossuficiente**; leitura
  de arquivo por link ou por caminho seria vazamento ou exfiltração), `.end`, linhas de layout `* @…` (o desenho é do EEVL, não da biblioteca) e
  caracteres de controle. Tudo é conferido por `netlist-expand.js` em modo de análise **sem** arquivos.
- **Limites:** até 64 KiB de texto por componente, 32 pinos, 5 níveis de subcircuito aninhado e o limite de elementos já aplicado pelo analisador.
- **Validação sem simular:** o adaptador expande a definição num circuito de teste (cada pino em um nó), exige que o analisador aceite sem erros e relata
  os diagnósticos já existentes (`ignored-model-param`, `model-level-approximated`…) como avisos ao usuário.

## 6. Versionamento (Proposta)

- **Esquema (`evlib 1`).** Inteiro; mudança incompatível sobe o número, e o EEVL recusa versões maiores que a conhecida com mensagem clara. Campos
  novos opcionais não sobem o número (chaves desconhecidas são ignoradas **com aviso**, nunca copiadas para o modelo).
- **Biblioteca (`version`, semver; `libraryVersion` na cópia local).** Patch = correção sem mudar interface; minor = componentes novos ou parâmetros novos com padrão; major =
  portas ou parâmetros removidos/renomeados, ou semântica alterada. O validador compara a interface de cada componente com a versão instalada e
  **avisa** quando uma atualização marcada como minor/patch alterou portas (erro do autor da biblioteca).
- **Atualização.** Nunca automática e nunca silenciosa. O diálogo mostra a diferença (componentes novos, removidos, interface alterada) e pede
  confirmação. **Modelos já salvos não mudam** (seção 12): uma atualização só afeta o que o usuário colocar depois, ou o que ele pedir
  explicitamente para atualizar num modelo (Questão 7).
- **Fixação.** Link com `#sha256=<hash>` só instala se o conteúdo coincidir; o arquivo instalado guarda o *hash* e a versão.
- **Compatibilidade de motor.** `requires.blocks` do modelo FastSim e o dialeto do Spice (seção 5). O versionamento é da **biblioteca inteira**, mas o aviso
  de interface alterada é calculado **por simulador**: mudar um `.subckt` não é «major» do modelo FastSim. Nenhuma biblioteca declara versão do site por data.

## 7. Ciclo de vida e interface do gerenciador (Proposta)

Diálogo **Bibliotecas** (botão ao lado da busca da paleta, nos dois aplicativos; no celular, folha como o inspetor), com três abas. É **um só componente
de interface compartilhado** (`assets/js/ui/`), que recebe do aplicativo o simulador atual e os textos; a lista mostra todas as bibliotecas instaladas
e marca as que não têm modelo para o simulador aberto (esmaecidas, com o motivo em texto):

1. **Instaladas**: lista com título, versão, origem (EEVL, arquivo, link, minha), domínios, número de componentes, selo «contém scripts»,
   chave **ativa** (a paleta mostra a categoria ou não, sem desinstalar), **Atualizar**, **Remover** e **Exportar** (baixa o `.evlib`).
2. **Disponíveis do EEVL**: o `index.json` das bibliotecas do site (id, título nos 3 idiomas, tamanho, domínios, descrição curta). Nada além desse índice
   é baixado até o usuário pedir **Instalar**.
3. **Adicionar**: escolher arquivo ou arrastar; ou colar um link https. Em ambos, antes de instalar o diálogo mostra o **resumo** (id, versão,
   autor, licença, quantidade, selo de scripts, domínios, origem e *hash*) e só instala com **Confirmar**.

Remover uma biblioteca não altera modelos abertos nem salvos (eles carregam sua própria cópia, seção 12). Teclado e foco seguem
[UI-CONVENTIONS.md](UI-CONVENTIONS.md); alvos de 44 px no celular.

## 8. Segurança e CSP

### 8.1 Princípios (Proposta)

Biblioteca é **dado não confiável**, como qualquer arquivo de modelo aberto. Nunca vira HTML, nunca vira JavaScript fora do tradutor de
scripts, nunca dispara rede por si, e nada do projeto do usuário é enviado a lugar algum.

### 8.2 Carregar por link e a CSP

Antes da PR 5, `connect-src 'self'` impedia qualquer busca externa. Alternativas avaliadas (escolhida a **C**, Decisão 18):

| Opção | Descrição | Prós | Contras |
|---|---|---|---|
| A. Só arquivo | sem CSP nova; o usuário baixa e importa | superfície mínima | contraria a Decisão 1 (link) |
| B. `connect-src https:` | qualquer https | simples | enfraquece a CSP de toda a página: qualquer falha de injeção poderia exfiltrar dados |
| C. **Lista de origens** em `connect-src` | `'self'` mais poucas origens com CORS aberto (`raw.githubusercontent.com`, `cdn.jsdelivr.net`, `gist.githubusercontent.com`) | preserva a CSP, cobre onde bibliotecas costumam ficar | link fora da lista é recusado com explicação (baixar e importar o arquivo) |
| D. Proxy próprio | servidor do EEVL busca | contorna CORS | exige backend, contraria hospedagem estática |

**Proposta: C**, com o arquivo (A) sempre disponível para qualquer origem. A CSP é uma `<meta>` estática em cada página (`experiments/fast-sim/index.html` e `experiments/circuit-editor/index.html`, hoje com
`connect-src 'self'`); mudá-la é uma PR própria (PR 5), **igual nas duas páginas**, com teste que compara a CSP exata e confirma que `script-src`, `object-src` e `base-uri` não mudaram. A lista só cresce por PR
revisada (Questão 2).

### 8.3 Conteúdo e execução

- **Validação antes de tudo:** limite de tamanho prévio, leitura pelo analisador do `.evlm` (nada é executado), nomes proibidos (`__proto__`, `constructor`, `prototype`), listas
  fechadas de tipos nativos; nada é mesclado ao modelo antes de passar.
- **Apresentação:** nome, descrição e rótulos só entram na interface por `textContent`; nunca `innerHTML`. A miniatura de cada componente é
  **gerada** pelo desenhista de símbolos do próprio editor (como o `previewSvg` de hoje); **SVG vindo da biblioteca não é aceito** na versão 1.
- **Texto Spice:** `models.spice.text` só passa por `netlist-expand.js` e pelo leitor de netlist, no mesmo modo de análise sem arquivos (nenhum
  `.include`/`.lib`/`.control`, seção 5.3), e só vira texto na netlist do usuário **depois** da confirmação e do posicionamento explícito do
  componente. Mensagens de erro do analisador que citam o texto da biblioteca são mostradas como texto.
- **Scripts de componente (FastSim):** `init`/`functions` são EEVL Scripts e passam pelo mesmo tradutor com AST validada, Worker e CSP sem `unsafe-eval`
  ([SCRIPT-STUDIO.md](SCRIPT-STUDIO.md)); sem rede, sem DOM. O risco que sobra é **consumo de CPU/memória**, coberto pelo cancelamento e pelos
  limites já existentes do simulador; a biblioteca ganha só o selo «contém scripts» e o aviso na confirmação. Modelos Spice não executam código: o risco
  equivalente é um circuito grande ou mal condicionado, coberto pelos limites e diagnósticos do analisador e do simulador.
- **Colisões e falsificação:** o `id` com autor reduz colisão; um id já instalado com outro *hash* é tratado como **atualização** (com diferença
  visível), não como substituição silenciosa; `eevl.*` vindo de arquivo ou link é recusado.

### 8.4 Rede (somente link)

Apenas `https:`; sem credenciais na URL; `fetch` com `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, `redirect: 'follow'` limitado ao
conjunto de origens permitidas (redirecionamento para fora da lista é recusado), tempo limite de 10 s, corpo lido em fluxo com corte em 2 MiB
**antes** de analisar, e `cache: 'no-store'` nas atualizações. Erro de CORS, rede ou limite vira mensagem traduzida que diz o que fazer
(«baixe o arquivo e use *Adicionar › Arquivo*»). Link fixado por `#sha256=` exige coincidência. O aplicativo **nunca** instala sozinho a partir de
parâmetro de endereço (`?lib=`), nem ao abrir um modelo (Questão 5).

### 8.5 Wasm fora da primeira versão (Proposta)

O controlador caixa-preta ([FASTSIM-PLANO-MELHORIAS.md](FASTSIM-PLANO-MELHORIAS.md), Itens 4 e 6) tem requisitos próprios de limite de memória,
combustível e supervisão. Binário dentro de biblioteca multiplicaria esse risco por link. **Fora da versão 1**; uma versão futura só depois
de os Itens 4 e 6 estarem implementados e revisados.

## 9. Persistência e uso offline (Proposta)

- **Onde:** IndexedDB próprio, `eevl-component-libraries`, **um só para os dois aplicativos** (mesma origem web; o EEVL Spice já usa bancos
  próprios para a pasta, `eevl-circuit-folder:<caminho>`, e o FastSim `eevl-fast-sim`; este é separado deles para não acoplar versões de esquema), um
  *object store* `libraries` com `{id, libraryVersion, sha256, origin: {kind: 'builtin'|'file'|'url'|'user', url?, installedAt}, enabled, text}`.
  `localStorage` fica só para preferências pequenas (as chaves de categorias recolhidas de cada aplicativo, `eevl-fast-sim-categories` e `eevl-circuit-editor-categories`, passam a conhecer `lib.<id>`). Se IndexedDB
  estiver indisponível (navegação privada restrita), o gerenciador funciona só na sessão e avisa que nada será guardado.
- **Offline:** como a biblioteca instalada é uma **cópia local** no IndexedDB, ela funciona sem rede independentemente do service worker. A busca
  por link e a lista de «Disponíveis» precisam de rede; sem ela mostram o que está instalado. Bibliotecas do EEVL são buscadas do próprio site
  (passam pelo cache de páginas visitadas do service worker) e depois copiadas, de modo que o uso offline não depende do cache.
- **Manifesto offline:** o `index.json` das bibliotecas entra no manifesto do `fast-sim` e do aplicativo do EEVL Spice; as bibliotecas opcionais **não** entram na preparação offline
  padrão (continua valendo «não precachear tudo»). O teste de `scripts/build-offline-manifest.mjs --check` precisa continuar passando e o
  índice precisa listar só arquivos existentes.
- **Cota e limpeza:** conferir `navigator.storage.estimate()` ao instalar; erro de cota é mensagem traduzida. Remover apaga a cópia. Opção
  de pedir armazenamento persistente (`navigator.storage.persist()`) como Questão 8.
- **Compartilhamento entre abas de projeto:** o catálogo de bibliotecas é do aplicativo, não do projeto: `projectTabs` mantém modelo e figuras
  por aba, e cada aba só vê as bibliotecas **ativas** no momento (o registro é reconstruído ao trocar de aba, como já ocorre com
  `setSubmodels`). Ver [estado por aba](FASTSIM-PLANO-MELHORIAS.md) como contexto do trabalho em curso (**a verificar** na implementação).

## 10. Desempenho de carga

Hoje a abertura monta a paleta inteira e desenha uma miniatura por tipo. Com bibliotecas:

- **Os dois aplicativos** leem o mesmo catálogo instalado; no Spice o ganho esperado é menor (a paleta do Spice é menor e os modelos entram como texto na netlist, só quando o usuário os coloca).
- **Camada A** não adiciona nada ao carregamento padrão: o catálogo instalado é lido do IndexedDB depois da primeira pintura, em fatia
  assíncrona, e só categorias de bibliotecas **ativas** são montadas. Quem não instala nada paga apenas a leitura de um *store* vazio.
- **Miniaturas das bibliotecas** são desenhadas ao **abrir a categoria** pela primeira vez, não na abertura (a busca da paleta continua
  funcionando: o filtro usa texto e palavras de busca, e uma categoria fechada com resultado é aberta, como hoje).
- **Ajuda e traduções** de componentes de biblioteca ficam no próprio arquivo, fora de `locales.json` (260 576 bytes), então não o aumentam.
- **Camada B** só tem ganho real se tirar JavaScript do carregamento; por isso a PR 0 mede antes de qualquer divisão do código.

**PR 0 (medição de base, sem mudar comportamento, nos dois aplicativos):** script reproduzível, em Node e no navegador, que registra bytes transferidos e
descomprimidos da página, tempo até a paleta pronta (`performance.mark`), tempo de `buildPalette` e de `createFastSimRegistry`, mediana e p95
de N cargas, e o ambiente. Serve para decidir a camada B com evidência e para provar que a camada A não regride. Nenhum número é afirmado antes
dessa medição.

## 11. Paleta, Inspetor, ajuda e i18n

### 11.1 Paleta (Proposta)

- **Nos dois aplicativos**, cada biblioteca **ativa e com modelo para aquele simulador** vira uma categoria `lib.<id>` depois das fixas e, no FastSim, **antes**
  de `submodels` (os do modelo atual), com o título localizado
  da biblioteca e a contagem de componentes. Reaproveita `addCategory` e `createPaletteCategories`: o recolhimento, o filtro e «abrir/fechar
  todas» já funcionam. Estado de recolhimento por `lib.<id>` em `eevl-fast-sim-categories`.
- Busca: rótulo, id, palavras de busca da biblioteca (`keywords`) e título da categoria, sem acento nem caixa, via o mesmo contrato de
  `aliasMatches` (alias vem do arquivo em vez de `palette-aliases.js`).
- Ícone da categoria: ícone neutro de biblioteca, com o selo de origem (EEVL, minha, externa) como texto acessível, não só cor.
- **Colocar um componente (Spice):** insere o `.subckt` **copiado na netlist** do circuito (uma vez por nome) e uma instância `X<n> … <nome>`, ou o `.model`
  correspondente com o dispositivo `D`/`Q`/`M`, **numa única entrada de desfazer**, com nós livres (`freeNodes`) e o desenho do bloco `spice_subckt`
  (pinos e lados do `pins`), como o «Buscar na pasta» já faz; um nome já presente com **outro** texto vira diálogo de conflito (renomear ou reusar), nunca
  substituição silenciosa.
- **Colocar um componente (FastSim):** insere uma instância `sub.<chave>` (seção 12). Se o modelo ainda não tem aquele submodelo, ele é **copiado para
  `model.submodels`** nesse momento, com a procedência em `origin` (um passo de desfazer). O editor de submodelos existente abre a cópia.

### 11.2 Inspetor

Nada novo: no FastSim, parâmetros do submodelo já aparecem como campos de texto com padrão; no Spice, os `PARAMS:` do `.subckt` já aparecem como campos do bloco
`spice_subckt` (**a verificar**). Um bloco de procedência (biblioteca, versão, *hash* curto) é
somado ao final do inspetor da instância, só leitura, mais **Atualizar a cópia a partir da biblioteca** (Questão 7).

### 11.3 Ajuda por componente

No FastSim, o botão **Help** do inspetor usa `helpUrl` (`componentHelpUrl(HELP_PAGE, comp)`) e as páginas em `assets/js/help/components/fastsim/` mantidas
no repositório, uma por tipo nativo. Componentes de biblioteca **não** têm página no repositório. Proposta: a biblioteca traz `help.<idioma>`
(resumo, pinos, parâmetros e exemplo, num subconjunto do esquema `eevl-help-component`), e a página de ajuda do FastSim renderiza esse texto por
DOM (`textContent`), sem KaTeX livre nem HTML. Sem `help`, o Help mostra descrição, portas e parâmetros derivados do submodelo, como os fatos que o
descritor já fornece. O teste `tests/component-help.test.mjs` continua cobrindo só os tipos nativos; bibliotecas do EEVL ganham teste próprio
(seção 14). A regra do CONTRIBUTING de atualizar a ajuda ao mudar um tipo se estende às bibliotecas do EEVL.

### 11.4 i18n (pt-BR, en, es)

- Textos da **interface do gerenciador** vão em `experiments/fast-sim/locales.json` (chaves novas `lib.*`) nos três idiomas, com o teste de paridade.
- Textos **da biblioteca** (título, descrição, rótulos, ajuda) vivem no arquivo, em `text(pt_BR=…, en=…, es=…)`, com queda em `en`, depois no idioma que houver e por fim no nome.
- Bibliotecas do EEVL só entram com os três idiomas revisados (regra de [I18N.md](I18N.md): declarar apenas idiomas realmente revisados);
  bibliotecas de terceiros podem ter só um.
- Identificadores, unidades e LaTeX independem do idioma; números por `Intl`.

## 12. Compatibilidade com arquivos salvos (Proposta)

**Princípio: o documento é autossuficiente**, nos dois aplicativos. Colocar um componente de biblioteca **copia** o modelo para dentro do documento
(seção 11.1), e o arquivo salvo continua no formato de sempre. Consequências:

### 12.1 FastSim

Colocar o componente copia o submodelo para `model.submodels`, e o arquivo salvo é o `eevl-fastsim-model` versão 1 de sempre:

- Abrir o arquivo em outro computador, em outra versão do EEVL ou sem a biblioteca instalada **funciona**: os componentes são submodelos comuns.
- Nenhuma migração do formato; **não há campo obrigatório novo**. Dois campos opcionais, ignorados por versões antigas (**a verificar** se
  `validateModel` rejeita chave desconhecida; se rejeitar, a PR 2 inclui a tolerância):
  `submodels.<chave>.origin = {library, libraryVersion, sha256, component}` (procedência) e, no nível do modelo,
  `libraries: [{id, libraryVersion, sha256, source?}]` (lista informativa das bibliotecas de origem, que permite oferecer instalação/atualização).
- **Nome da chave (corrigido).** O registro do editor aceita tipos `[A-Za-z0-9_.-]`, mas a **chave do submodelo** é validada por `KEY_RE`
  (`/^[A-Za-z][A-Za-z0-9_]*$/`, `assets/js/fastsim/submodel.js`): só letras, dígitos e `_`, começando por letra; **ponto e hífen não valem**. A chave da cópia é
  gerada assim, e o `id` da biblioteca (`autor.nome`) **nunca** vai cru para a chave:
  `lib_<slugBiblioteca>_<componente>_<h8>`, onde `slugBiblioteca` é o `id` com todo caractere fora de `[A-Za-z0-9]` trocado por `_` (repetições de `_`
  colapsadas, **sem `__`**, porque o achatamento usa `__` como separador, `<chave>__<função>` em [FAST-SIM.md](FAST-SIM.md) seção 3) e `h8` são os 8
  primeiros caracteres hexadecimais do *hash* do conteúdo da cópia. Como a troca de `.` e `-` por `_` **perde informação** (`a.b` e `a_b` dariam o mesmo
  slug), a unicidade **não** vem do slug: vem de `h8` mais a conferência de que a chave ainda não existe em `model.submodels` (e na biblioteca aninhada
  que enxerga); havendo colisão com **outro** conteúdo, acrescenta-se `_2`, `_3`… até ser livre. Limite de 64 caracteres; se passar, o slug e o
  componente são truncados e `h8` fica. O rótulo mostrado continua o da biblioteca. Teste: ids `a.b`, `a_b`, `a-b` no mesmo modelo geram chaves diferentes
  e todas passam em `KEY_RE`.
- **Texto `.evlm`** ([FAST-SIM-TEXT.md](FAST-SIM-TEXT.md)): a cópia é um submodelo comum e o texto já o representa (`model … end`). **A procedência é
  preservada, não perdida** (Decisão 7): ver 12.5 para a sintaxe proposta e o teste de ida e volta.
- **Exemplos do repositório e modelos existentes** não mudam. Um teste de regressão abre todos os exemplos e confere o mesmo modelo achatado antes
  e depois (bit a bit nos resultados de uma simulação curta).
### 12.2 EEVL Spice

- O `.subckt`/`.model` fica **dentro da netlist salva**, exatamente como se o usuário o tivesse digitado, e a procedência vai numa linha de comentário
  de layout `* @lib <id> <libraryVersion> <sha256> <componente>` (as linhas `* @…` já são o mecanismo do EEVL Spice para o que o desenho precisa e a netlist não
  diz; um simulador externo as ignora como comentário). Sem a linha, o circuito é igual e perde só a procedência. **A verificar** o tratamento de linhas
  `@` desconhecidas na leitura (precisam ser preservadas e não rejeitadas).
- Isso mantém a netlist **portátil** para exportação ([SPICE-DIALECTS.md](SPICE-DIALECTS.md)) e **não** depende de `.include` nem de pasta aberta.
  Referenciar sem copiar foi descartado (Decisões 12 e 14).
- Circuitos e exemplos existentes não mudam; teste de regressão: analisar todos os exemplos antes e depois com o mesmo resultado.

- **Coexistência no Spice (12.4).** Se a netlist já tem um `.subckt` de **mesmo nome** com texto diferente, o novo é inserido com nome único (`<nome>_<h8>`,
  trocado na linha `.subckt` e na instância `X`) e a linha `* @lib` guarda o nome original; o mesmo texto reutiliza a definição existente.

### 12.3 Comum

- Biblioteca removida ou atualizada **nunca** altera um modelo ou circuito aberto ou salvo; remoção só tira a categoria da paleta.

### 12.4 Coexistência de versões no mesmo circuito (Decisão 6)

Cada cópia no documento é identificada pela **tripla (biblioteca, componente, conteúdo)**: `origin.library`, `origin.component` e o *hash* do conteúdo
que veio da biblioteca (`origin.sha256`), mais o *hash* do conteúdo **atual** da cópia. Regras:

1. **Mesmo conteúdo, mesma cópia.** Colocar de novo um componente cujo conteúdo (`sha256`) já está no documento e **não foi modificado** reaproveita a
   cópia existente (mesma chave); não duplica.
2. **Conteúdo diferente, cópia nova.** A v2 com conteúdo diferente da v1 gera **outra chave** (o `h8` difere) e as duas coexistem; cada instância usa a
   cópia que foi colocada. Elas aparecem na seção de submodelos do modelo com a versão no rótulo (`Buck (joana.conversores 1.2.0)` e `Buck (… 2.0.0)`).
3. **Modificação local é preservada.** Editar uma cópia no editor de submodelos **não** troca a chave nem apaga a procedência: `origin.sha256` continua o do
   original e o *hash* atual passa a divergir, marcando a cópia como **modificada** (selo no inspetor e na lista). Colocar de novo o mesmo componente da
   biblioteca quando só existe uma cópia modificada pergunta: **reusar a cópia modificada** ou **adicionar uma cópia nova, sem modificações** (chave nova).
4. **Atualizar é por cópia, nunca em massa.** «Atualizar a cópia a partir da biblioteca» mostra a diferença de interface (portas e parâmetros, como em
   `reconcileModel`) e oferece **substituir a cópia** (as instâncias passam à versão nova; uma cópia modificada avisa que perderá as modificações) ou
   **adicionar ao lado** (nenhuma instância muda). Interface incompatível só entra por «adicionar ao lado» ou por revisão manual das portas.
5. **Mesmo princípio no Spice:** a identidade é o `.subckt` copiado (nome original, versão, *hash* na linha `* @lib`); duas versões coexistem com nomes únicos
   (12.2).

Testes: v1 e v2 no mesmo modelo; reutilização sem duplicar; modificação local detectada e preservada; atualizar substituindo e ao lado; chaves sempre
válidas em `KEY_RE`; simulação do modelo com v1+v2 igual à de dois modelos separados.

### 12.5 Procedência, citação e `.evlm` (Decisão 7)

**O que se preserva** (copiado do arquivo, seção 5.1, para dentro do documento no momento da colocação): autor(es) e instituição (e ORCID quando houver),
`library` e `libraryVersion`, `component`, `sha256` do conteúdo de origem, `license`, `references` com DOI, `homepage`/`source` (arquivo, link ou EEVL) e a data
de instalação. Em `submodels.<chave>.origin` no JSON; em `* @lib` no Spice (campos longos em linhas de continuação do mesmo comentário, **a verificar** o
limite de linha).

**No `.evlm`.** A forma `provenance = library(...)` abaixo **não serve como está**: `library(...)` já é a referência a arquivo da linguagem. Implementado:
`provenance = source(…)` ([EVLIB.md](EVLIB.md), seção 3). Redação original, no que vale para campos e requisitos: proposta de sintaxe, no estilo do texto atual (`title = text(…)`, `x = param(…)`; [FAST-SIM-TEXT.md](FAST-SIM-TEXT.md) seção 2): dentro do
bloco `model … end` da cópia, uma atribuição `provenance = library(...)` com os campos acima (`id`, `version`, `component`, `sha256`, `license`, `authors`,
`institution`, `doi`, `references`, `source`, `modified`); no modelo raiz, `libraries = list(…)` com as bibliotecas de origem. Requisitos: (a) toda a
procedência sobrevive à ida e volta modelo → texto → modelo, **sem perda e sem reordenação que mude o *hash***; (b) texto e JSON são equivalentes para
a procedência; (c) uma versão antiga do EEVL que não conheça `provenance` **recusa com mensagem clara ou ignora com aviso**, nunca descarta em silêncio
um submodelo (**a verificar** a tolerância do analisador de `text-model.js`). Alteração do analisador e do gerador é parte da PR 2.

**Citação.** O botão **Citar** do EEVL (`assets/js/citation.js`, `assets/js/cite-button.js`; ABNT, APA e BibTeX) ganha, no FastSim e no Spice, a lista
«Componentes de biblioteca usados neste modelo», gerada da procedência (autores, título da biblioteca, versão, DOI ou link, licença). A regra atual de
[CITATION.md](../CITATION.md) diz que «bibliotecas e componentes internos não têm DOI individual; cite a plataforma»: ela continua valendo para o **núcleo**,
e a PR 2 propõe estender a política (em `data/citation.json`, de onde `CITATION.md` é gerado) para **bibliotecas instaláveis, que têm autoria e podem ter
DOI próprios** (Questão 19). Nada disso afirma validação científica de bibliotecas de terceiros.

## 13. Criar a própria biblioteca (Decisão 3, forma proposta)

Reaproveita as telas que já existem em cada aplicativo em vez de criar um editor de componentes novo, **organizadas num único fluxo «Editor de componente»**
com as quatro partes da Decisão 8.

### 13.1 As quatro partes do editor de componente (Decisão 8)

| Parte | FastSim | EEVL Spice | Já existe |
|---|---|---|---|
| **1. Modelo interno** | diagrama interno, `init`, `functions`, `post` do submodelo | texto do `.subckt` ou `.model` (com análise sem arquivos) | editor de submodelos; editor de netlist |
| **2. Representação gráfica externa e pinos** | lado e ordem das portas, título, tamanho e **símbolo** (`external`), pré-visualização do bloco na paleta | tabela de pinos com `side` (`l`, `r`, `b`) e `role`, pré-visualização do bloco `spice_subckt` | editor de layout externo do submodelo; `subckt-pins-panel.js` e `suggestPinRoles` |
| **3. Caixa de propriedades** | parâmetros do submodelo com valor padrão, **unidade, descrição, ordem e agrupamento**; pré-visualização do inspetor | `PARAMS:` do `.subckt` com os mesmos atributos | `parameters.x = {value, unit?, description?}` ([FAST-SIM.md](FAST-SIM.md) seção 3); limites, listas de opções e dependências entre campos são **extensão** (**a verificar** como o descritor do submodelo os aceita) |
| **4. Documentação e ajuda** | resumo, descrição de portas e parâmetros, equações (LaTeX), exemplos, referências, nos idiomas escolhidos, com pré-visualização da página de Help | idem | esquema `eevl-help-component` ([COMPONENT-HELP.md](COMPONENT-HELP.md)); a PR 7 liga o texto ao Help |

Regras do editor: (i) cada parte tem **validação própria e um painel de pendências** (por exemplo, «falta o rótulo em inglês», «pino sem lado», «parâmetro
sem unidade», «sem resumo na ajuda») e o componente só entra numa biblioteca **exportável** sem erros bloqueantes (avisos não bloqueiam); (ii) cada parte
pode ser feita aos poucos, e o que ainda não foi preenchido cai no padrão derivado (seção 11.3); (iii) a ordem de uso é livre, mas o fluxo sugerido
é 1 → 2 → 3 → 4; (iv) para quem **só importa** uma biblioteca nada muda; (v) campos de documentação seguem as mesmas regras de texto (sem HTML, LaTeX
só pela página de ajuda); (vi) o editor é a ferramenta para os colaboradores produzirem bibliotecas completas, como a da seção 4.5.

**FastSim** (submodelos):

1. O usuário cria o componente como hoje (aba Modelo › Submodelos, «criar a partir da seleção», portas com domínio, parâmetros, símbolo externo).
2. **Adicionar à biblioteca…** (Decisão 15), no menu do componente e na lista de submodelos: mostra as bibliotecas do usuário e **Nova biblioteca…**, que só
   pede o nome. O modelo é copiado para a biblioteca local (IndexedDB) e aparece na paleta na hora. O usuário pode ter várias bibliotecas, e o mesmo
   componente pode estar em mais de uma; cada uma guarda a sua cópia (Proposta). Na biblioteca dá para renomear, reordenar, remover e copiar ou mover para outra.
   Título em outros idiomas, palavras de busca e descrição são opcionais. Nome repetido na mesma biblioteca pergunta: substituir ou guardar com outro nome.
3. **Domínio físico:** o sistema lê as portas e mostra os domínios usados (informativo); o usuário não digita domínio à mão, para não divergir do
   que o motor aceita.
4. **Editar:** duplo clique em um item da categoria abre o submodelo da biblioteca no editor de submodelos; ao voltar, a biblioteca é atualizada
   (patch automático de `libraryVersion` com diferença de interface mostrada, como na seção 6). Modelos que já usam a versão antiga não mudam.
5. **Exportar:** baixa o `.evlib` da biblioteca para compartilhar por arquivo ou hospedar num link. Importação é o mesmo caminho
   da seção 7.
6. **Do modelo para a biblioteca em lote:** «Exportar submodelos do modelo como biblioteca» agrupa todos os submodelos do modelo aberto.

**EEVL Spice** (netlist):

1. O usuário escreve ou importa um `.subckt` ou `.model` na netlist (ou na pasta, como hoje). **Salvar na minha biblioteca** (menu do `.subckt` ou da
   seleção) lê a definição do texto, pede rótulo, palavras de busca e descrição, confere pinos e lados (reaproveita `parsePins` e o cabeçalho do
   `.subckt`) e grava `models.spice` em `user.<apelido>`.
2. O componente pode ter **também** um `models.fastsim` (e vice-versa): o gerenciador permite anexar o outro modelo ao mesmo componente, que continuam
   separados e são validados separadamente (seção 4.1). O usuário nunca precisa ter os dois.
3. Editar, exportar e avisos de interface alterada seguem os itens 4 e 5 acima, com o editor de texto da netlist no lugar do editor de submodelos.

Não há conta nem nuvem: a biblioteca do usuário vive no navegador dele e sai por arquivo. Aviso na interface de que limpar os dados do site apaga a
biblioteca se ela não tiver sido exportada.

## 14. Infraestrutura compartilhada e testes

### 14.1 Onde fica o código (Proposta, segue [AGENTS.md](../AGENTS.md))

- **Compartilhado e agnóstico de simulador** (já com **dois consumidores**, então não é generalização prematura): `assets/js/component-library/` — esquema do
  arquivo e validação genérica (limites, nomes proibidos, forma normalizada, *hash*, comparação de versões), armazenamento IndexedDB, busca segura por URL com
  os limites da seção 8.4, regras de conflito de `id`/*hash* e o contrato de **adaptador de simulador** (`validateModel(models[sim])`, `describe`, `place`,
  `interfaceOf` para o aviso de versão). Não conhece blocos nem `.subckt`. Interface comum do gerenciador em `assets/js/ui/` (diálogo, abas, resumo de
  confirmação), recebendo textos e adaptador do aplicativo, no padrão de `createPaletteCategories`.
- **Específico do FastSim:** `assets/js/fastsim/component-library.js` (adaptador: valida `models.fastsim` com `validateModel`, predefinições com
  `parseComponentModel`, cópia para `model.submodels`, registro de categorias) e a ligação do gerenciador em `experiments/fast-sim/`.
- **Específico do EEVL Spice:** `assets/js/circuits/component-library.js` (**a verificar** o melhor lugar; ao lado de `netlist-expand.js`): adaptador que valida
  `models.spice.text` com o analisador existente sem arquivos, extrai pinos e parâmetros do `.subckt`, e insere na netlist (reaproveitando `folder-core.js`
  e a inserção do «Buscar na pasta»); ligação do gerenciador em `experiments/circuit-editor/`.
- Infraestrutura nova com API documentada em [API.md](API.md) quando entrar o módulo compartilhado. Verificar antes (regra do repositório) se já existe
  equivalente: o armazenamento de pasta (`createFolderPanel`) e `editor-prefs.js` não cobrem IndexedDB estruturado nem busca por URL.

### 14.2 Testes

- **Chaves, coexistência e procedência (Decisões 6 e 7):** toda chave gerada passa em `KEY_RE` de `submodel.js` e não tem `__`; ids `a.b`, `a_b` e `a-b`
  não colidem; v1 e v2 coexistem, reutilização sem duplicar, modificação local detectada e preservada, atualizar substituindo e ao lado; procedência idêntica
  após modelo → `.evlm` → modelo e JSON → `.evlm` → JSON, no FastSim, e netlist → diagrama → netlist (`* @lib`), no Spice; citação gerada da procedência (ABNT,
  APA, BibTeX) com e sem DOI.
- **Editor de componente (Decisão 8):** cada uma das quatro partes valida e mostra pendências; pré-visualização do símbolo, do inspetor e da ajuda; exportar
  recusa erro bloqueante; ida e volta editar → exportar → importar sem perda.
- **Biblioteca «Conversores Estáticos» (Decisão 9):** paleta e tipos padrão idênticos sem a biblioteca; casos analíticos dos cinco componentes; peça a peça
  igual ao componente; três idiomas; ajuda.
- **Arquivo e adaptadores:** componente só com modelo do FastSim, só com modelo Spice e com os dois;
  componente sem modelo; o mesmo componente aparece só no aplicativo que tem modelo para ele; instalar num
  aplicativo e listar no outro; remover em um remove nos dois.
- **Spice:** `.subckt` válido com pinos/lados/papéis; pinos incoerentes com a linha `.subckt`; `.include`, `.lib`, `.control`, `.end` e linhas `* @` recusados;
  `.model` de tipo fora da lista recusado; limites de tamanho e aninhamento; inserção copia o `.subckt` uma vez e é **uma** entrada de desfazer; conflito de nome
  com texto diferente pede decisão; circuito salvo abre **sem** a biblioteca e simula igual; linha `* @lib` preservada na ida e volta netlist ↔ diagrama e
  ignorada na exportação; regressão: todos os exemplos do Spice analisam igual (nós, elementos e resultado de ponto de operação) antes e depois.
- **Peças auxiliares:** dois componentes com peça interna de mesmo nome e conteúdo diferente simulam cada um com a sua; a paleta
  lista só o primeiro nível; colocar um componente não traz os outros da biblioteca; ida e volta do `.evlib` e do `.evlm` com modelos aninhados.
- **Esquema e limites:** biblioteca válida; cabeçalho `evlib` ausente ou de versão maior; `id` inválido ou `eevl.` de origem externa; tamanhos acima do limite;
  profundidade e contagens; chaves `__proto__`/`constructor`/`prototype`; tipos nativos desconhecidos; texto malformado; campos desconhecidos.
- **Forma normalizada e *hash*:** espaços e comentários não mudam o *hash* do componente; um valor alterado muda; mudar um componente não altera o dos outros.
- **Versionamento:** comparação semver; interface alterada em patch/minor gera aviso; versão de esquema maior é recusada.
- **Segurança:** nome e descrição com `<img onerror>` e `<script>` aparecem como texto (DOM, sem `innerHTML`); SVG na biblioteca é rejeitado; URL
  `http:`, com credenciais, fora da lista, com redirecionamento para fora, resposta acima de 2 MiB e tempo esgotado são recusados com a mensagem
  esperada; `#sha256=` errado recusa; nenhuma instalação automática por `?lib=`. Teste da CSP exata dos dois `index.html` (FastSim e Spice).
- **Persistência:** instalar, reiniciar (novo contexto), listar, ativar/desativar, atualizar e remover; cota excedida; IndexedDB indisponível.
- **Paleta:** categoria por biblioteca ativa, contagem, busca por rótulo e por palavra, recolhimento persistido, ordem antes de `submodels`,
  miniaturas só ao abrir; comportamento idêntico ao atual sem bibliotecas (paleta, ordem e contagens iguais).
- **Compatibilidade:** todo exemplo e modelo existente abre e simula igual; modelo salvo com componente de biblioteca abre **sem** a biblioteca
  instalada; resultados idênticos antes e depois de desinstalar; ida e volta pelo `.evlm`; arquivo salvo na versão nova abre numa árvore sem os
  campos opcionais (`origin`, `libraries`).
- **Simulação:** cada componente de biblioteca do EEVL tem teste de caso analítico ou de referência (conforme [VALIDATION.md](VALIDATION.md)); a
  biblioteca de terceiros não é validada pelo EEVL e a interface diz isso.
- **i18n:** paridade de chaves e de `{placeholders}` de `lib.*` nos três idiomas; bibliotecas do EEVL com `pt-BR`, `en` e `es` completos.
- **Ajuda:** biblioteca do EEVL com ajuda nos três idiomas (PR 7).
- **Navegador:** gerenciador em tela larga e celular (alvos de 44 px, foco visível, teclado), evidência visual conforme o padrão dos planos
  anteriores; `node scripts/check.mjs` e `npm test`.

## 15. Divisão em PRs de implementação (Proposta)

Cada PR é independente do ponto de vista de merge, com testes, i18n e documentação do que muda; nenhuma muda equações.

| PR | Conteúdo | Depende de |
|---|---|---|
| A | **Correção no `.evlm`:** peça auxiliar vale só dentro do modelo que a contém (defeito descrito em 5.1); submodelos aninhados preservados ao salvar. **Feita.** | — |
| 0 | **Medição de base** (seção 10) nos dois aplicativos: script de carga/paleta e relatório com ambiente e mediana. **Feita:** [carga-das-paginas.md](validation/carga-das-paginas.md), que recomenda não fazer a PR 8 | — |
| 1 | **Núcleo compartilhado** `assets/js/component-library/`: leitor e gravador do `.evlib`, validação, forma normalizada, *hash*, semver, limites, armazenamento IndexedDB, contrato de adaptador; testes; `API.md`. **Feita.** | A |
| 2 | **Feita.** **Biblioteca personalizada no FastSim:** «Adicionar à biblioteca…», criar, organizar e exportar `.evlib` (seção 13, itens 1 a 5). **Gerenciador comum e adaptador FastSim, instalação por arquivo:** diálogo em `assets/js/ui/`, categoria `lib.<id>` na paleta do FastSim, cópia para `model.submodels` com chave válida em `KEY_RE`, `origin` e coexistência de versões (12.4), procedência no `.evlm` e no botão Citar (12.5), i18n, ajuda derivada | 1 |
| 3 | **Feita.** **EEVL Spice:** modelo na cerca `spice`, categoria na paleta, bloco com a própria definição, procedência na linha `* @block`, circuito ou subcircuito para a biblioteca ([EVLIB.md](EVLIB.md), seção 4); reutiliza o gerenciador da PR 2 | 2 |
| 4 | ~~Editor de componente~~ Sem efeito (Decisão 19) | — |
| 5 | **Feita.** **Instalação por link:** ajuste de CSP **nas duas páginas**, busca segura, *hash* fixado, confirmação com resumo; testes de segurança | 2 |
| 6 | ~~Bibliotecas opcionais do EEVL e «Conversores Estáticos»~~ Sem efeito (Decisão 16) | — |
| 7 | **Feita.** **Ajuda:** descrição de cada componente no próprio arquivo, na dica da paleta e nas propriedades; página «Bibliotecas de componentes» na ajuda, em três idiomas. A ajuda estruturada da seção 11.3 (pinos, parâmetros e exemplo por componente) não foi feita | 2, 3 |
| 8 | **Feita.** **Grupos do EEVL na janela Bibliotecas** com «Mostrar na paleta» (Decisão 21), no lugar dos tipos nativos opcionais; tudo ligado por ora | 2, 3 |

Ordem sugerida: A primeiro; 0 e 1 em paralelo; 2; depois 3 (ou 3 e 5 em paralelo); 4 e 6; 7; 8 só com decisão do autor. As PRs 2 e 3 compartilham o gerenciador, então a 3
só começa depois que a interface da 2 estiver aprovada. Se o autor quiser o Spice antes do FastSim, basta trocar a ordem dos adaptadores: o núcleo e o
gerenciador não dependem de nenhum dos dois.

## 16. Questões abertas (com recomendação padrão)

As decisões da seção 2 estão aprovadas e **não** voltam aqui.

1. **Escopo da primeira versão:** só camada A (dados) agora, camada B em plano à parte? **Recomendado: sim.**
2. **Origens permitidas por link** (seção 8.2): lista curta `raw.githubusercontent.com`, `cdn.jsdelivr.net`, `gist.githubusercontent.com`
   (opção C), ou qualquer https (opção B)? **Recomendado: C**, ampliada só por PR.
3. **Domínio novo** (hidráulico, pneumático etc.): fora de escopo? **Recomendado: sim**; o componente da biblioteca só combina os quatro domínios do motor.
4. **Conteúdo exato dos «Conversores Estáticos»** (Decisão 9): o capacitor de saída e o indutor fazem parte do componente ou ficam de fora? As chaves
   são ideais ou com perdas (`levels` existentes)? A ponte completa é só a ponte H monofásica ou já traz a opção bipolar/unipolar? O inversor trifásico
   inclui o filtro? **Recomendado: só o estágio de potência (chaves, diodos e indutor/capacitor do conversor), chaves ideais por padrão com perdas
   opcionais, ponte H com pinos de comando separados por braço, inversor trifásico sem filtro.** O que migrar do padrão para bibliotecas opcionais
   continua em aberto e só depois da PR 0.
5. **Instalar por `?lib=` ou ao abrir um modelo que cite uma biblioteca:** **Recomendado: nunca instalar sozinho**; o aplicativo apenas oferece
   «Instalar <título> (de <origem>)» num aviso.
6. **Forma da procedência no `.evlm`** (a **preservação** já é decisão, seção 2): a sintaxe `provenance = library(…)` e `libraries = list(…)` da seção 12.5
   serve, ou outra? **Implementado: `provenance = source(…)`**, no estilo de `title = text(…)`, porque `library(…)` já significa referência a arquivo.
7. **(Feito, só por ação explícita.) Atualizar a cópia de um modelo existente:** só por ação explícita no inspetor (e em lote por modelo)? **Recomendado: sim, nunca automático.**
8. **(Feito, depois de cada primeira gravação da página, sem janela própria.) Pedir armazenamento persistente** (`navigator.storage.persist()`) ao criar a primeira biblioteca do usuário? **Recomendado: sim, com explicação,
   uma vez.**
9. **Compartilhar bibliotecas entre dispositivos do usuário:** só por arquivo/link (sem conta)? **Recomendado: sim.**
10. **Selo de confiança** para bibliotecas externas (por exemplo, «não revisada pelo EEVL»): sempre visível? **Recomendado: sim**, na confirmação e na
    lista.
11. **Idiomas de bibliotecas de terceiros:** aceitar só `en`, com queda automática? **Recomendado: sim**, exigindo os três apenas das do EEVL.
12. **AI Connection** ([AI-CONNECTION.md](AI-CONNECTION.md)): expor listar/instalar bibliotecas a ferramentas? **Recomendado: não na v1** (instalar altera
    estado local e baixa conteúdo; avaliar depois do núcleo estável).
13. **Limites** (2 MiB, 200 componentes, profundidade 8; 64 KiB e 32 pinos por componente Spice): servem? **Recomendado: sim**, configuráveis em constantes testadas e revisáveis pela medição.
14. **Pasta das bibliotecas do EEVL:** `assets/libraries/` (compartilhada, **recomendado**, já que servem aos dois aplicativos) ou uma pasta por
    aplicativo (duplica arquivos que tenham os dois modelos)?
15. **Spice: copiar ou referenciar.** Resolvida pelas Decisões 12 e 14: copiar o `.subckt` para a netlist.
16. **Dialeto Spice** das bibliotecas: aceitar só o subconjunto que o EEVL Spice lê hoje (**recomendado**), avisando as divergências do
    [SPICE-DIALECTS.md](SPICE-DIALECTS.md), ou permitir `dialect: ltspice | ngspice` no modelo e converter na instalação?
17. **Componente com os dois modelos:** o mesmo símbolo e nome para FastSim e Spice, sem garantir equivalência numérica (**recomendado**, com o selo
    «modelos independentes» na ajuda), ou exigir um teste de comparação para declarar os dois no mesmo componente do EEVL?
18. **Pinos e papéis no Spice:** exigir `side`/`role` no arquivo (**recomendado: `side` obrigatório, `role` opcional**) ou inferi-los na instalação
    por `suggestPinRoles`?
19. **Política de citação de bibliotecas instaláveis** (12.5): estender [CITATION.md](../CITATION.md) para que bibliotecas com autoria e DOI próprios sejam
    citadas ao lado da plataforma? **Recomendado: sim**, mantendo que o núcleo do EEVL cita a plataforma e que as bibliotecas oficiais do EEVL citam a
    plataforma e a autoria da biblioteca.
20. **Obrigatoriedade de licença e autoria** em bibliotecas de terceiros (5.1): só aviso (**recomendado**) ou recusar a instalação sem elas?
21. **Rótulo «modificada»** (12.4): bastar o *hash* divergente (**recomendado**) ou também guardar o diff da cópia?
22. **Código Spice no `.evlib`.** Resolvida na PR 3: uma cerca `spice` dentro do `model`, com um `.subckt`.
