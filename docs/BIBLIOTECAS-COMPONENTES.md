# Bibliotecas de componentes (FastSim e EEVL Spice)

Estado: **plano (rascunho para revisão do autor). Nada aqui está implementado.** Este documento planeja bibliotecas de componentes que o usuário
inclui por arquivo ou por link, bibliotecas do próprio EEVL que não são carregadas por padrão, e bibliotecas criadas pelo usuário, que aparecem
na paleta como uma categoria. O **formato-envelope e o carregador são compartilhados** entre o FastSim (`experiments/fast-sim/`) e o EEVL Spice
(`experiments/circuit-editor/`); o **modelo de cada componente é separado por simulador**: blocos e submodelos no FastSim, `.subckt` e `.model`
no estilo Spice no EEVL Spice. É um plano à parte do [plano de melhorias do FastSim](FASTSIM-PLANO-MELHORIAS.md) (6 itens) para não disputar o
mesmo arquivo; se o autor preferir, vira o Item 7 dele sem mudar o conteúdo.

**Estado de cada afirmação:** *Decisão aprovada* = pedida pelo autor em 21/12/2026; *Proposta* = recomendação deste plano, ainda sem
aprovação; *Questão aberta* = depende do autor, com recomendação padrão para não travar; **a verificar** = depende de leitura do código
na implementação. Números de tamanho vêm de leitura da `main` (`9ab791a`); nenhuma medição de desempenho foi feita ainda.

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
4. **Um só mecanismo para os dois simuladores.** Formato-envelope, carregador, armazenamento, gerenciador e regras de segurança são os mesmos no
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

Um arquivo JSON versionado, **só dados**, que agrupa:

- **componentes**: cada um tem metadados de paleta comuns (rótulo, palavras de busca, descrição, ajuda) e **um modelo por simulador**:
  `models.fastsim` (um submodelo no formato existente `eevl-fastsim-model`) e/ou `models.spice` (um `.subckt` ou `.model` em texto Spice, seção 5.2);
- **conjuntos de parâmetros** (predefinições): no FastSim, o mesmo conceito de `eevl-fastsim-component`, agrupado (por exemplo, folhas de dados de
  IGBTs); no Spice, cartões `.model` com nome (diodo, BJT, MOSFET), que o «Buscar na pasta» já sabe aplicar;
- opcionalmente, **textos de ajuda** de cada componente (seção 11.3).

Biblioteca não contém JavaScript, HTML, SVG nem binários. Os scripts dos componentes do FastSim (`init`, `functions`) são texto do EEVL Scripts e só
rodam pelo caminho já seguro (seção 8.3); o texto Spice só passa pelo analisador do EEVL Spice (`netlist-expand.js` e o leitor de netlist).

**Modelos separados por simulador, identidade compartilhada.** Um componente da biblioteca tem um `id` conceitual, rótulo e símbolo comuns
(quando houver correspondência, como pede [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md), seção 1); `models.fastsim` e `models.spice` não precisam
ser equivalentes numericamente, e o carregador **não os converte um no outro**. Cada aplicativo mostra só os componentes que têm modelo para ele, e
a interface diz quando o outro simulador não tem (por exemplo, «sem modelo Spice»).

### 4.2 Três origens (Proposta)

| Origem | Onde está | Quando carrega | Identidade |
|---|---|---|---|
| **Do EEVL (opcional)** | `assets/libraries/<id>/library.json`, listada em `assets/libraries/index.json` (pasta compartilhada, **a decidir**, Questão 14) | só depois de o usuário **instalar**; nunca por padrão | prefixo reservado `eevl.` |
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

- **Camada A, dados (viável já).** Componentes compostos e predefinições vivem em arquivos JSON separados; a paleta só mostra, e o registro só
  conhece, os das bibliotecas instaladas. Ganho: paleta menor, menos miniaturas desenhadas na abertura, ajuda e textos fora de
  `locales.json`. **Não** reduz o JavaScript do motor.
- **Camada B, tipos nativos opcionais (só depois de medir).** Tirar do pacote padrão tipos que o motor implementa em código (por exemplo, um
  conjunto de máquinas ou de blocos pouco usados) exige dividir `fastsim.js`, `blocks.js` e `network.js` em pacotes carregados sob demanda
  e carregar também a ajuda e a tradução desses tipos. O registro aceita pacotes extras (`registry.register`), mas as tabelas do motor são
  estáticas (**a verificar**). Por risco de regressão numérica, é um plano à parte (PR 8 da seção 15), condicionado à medição da PR 0.

## 5. Formato da biblioteca (`eevl-component-library`, versão 1) (Proposta)

### 5.1 Envelope comum

```json
{
  "format": "eevl-component-library",
  "version": 1,
  "id": "joana.conversores",
  "libraryVersion": "1.2.0",
  "title": {"pt-BR": "Conversores prontos", "en": "Ready-made converters", "es": "Convertidores listos"},
  "description": {"pt-BR": "…", "en": "…", "es": "…"},
  "authors": ["Joana Silva"],
  "license": "CC-BY-4.0",
  "homepage": "https://exemplo.org/conversores",
  "simulators": ["fastsim", "spice"],
  "domains": ["electrical", "signal"],
  "components": {
    "buck": {
      "label": {"pt-BR": "Buck síncrono", "en": "Synchronous buck", "es": "Buck síncrono"},
      "description": {"en": "…"},
      "keywords": ["buck", "step-down", "abaixador"],
      "help": {"en": {"summary": "…"}},
      "models": {
        "fastsim": {"requires": {"blocks": ["resistor", "switch", "diode"]}, "model": {"format": "eevl-fastsim-model", "version": 1, "…": "submodelo completo, FAST-SIM.md seção 3"}},
        "spice":   {"kind": "subckt", "name": "BUCK_SYNC", "pins": [{"name": "vin", "side": "l", "role": "supply"}, {"name": "vout", "side": "r", "role": "out"}, {"name": "gnd", "side": "b", "role": "ground"}],
                    "text": ".subckt BUCK_SYNC vin vout gnd PARAMS: L=10u C=100u\n…\n.ends"}
      }
    }
  },
  "presets": [
    {"simulator": "fastsim", "kind": "igbt", "name": "FF300R12", "params": {"Vce0": 0.9, "rce": "4e-3"}},
    {"simulator": "spice", "kind": "model", "type": "NPN", "name": "Q2N2222", "text": ".model Q2N2222 NPN (Is=14.34f Bf=255)"}
  ]
}
```

Regras do envelope (valem para os dois simuladores; o validador comum cuida delas, os adaptadores cuidam de `models.*`):

- `format`/`version` identificam o esquema; `libraryVersion` é a versão da biblioteca (semver, seção 6). `id` é `autor.nome`
  (`^[a-z0-9]+(\.[a-z0-9_-]+)+$`, até 64 caracteres); o prefixo `eevl.` é reservado às bibliotecas do EEVL e **verificado pela origem**
  (só vale se o arquivo veio do índice do site), nunca pela declaração do arquivo.
- `simulators` lista para quais simuladores há ao menos um modelo (conferido: não pode declarar um sem modelo, nem ter modelo não declarado).
  Simulador desconhecido na versão atual é **ignorado com aviso**, não erro (uma biblioteca com modelo para um simulador futuro continua útil nos atuais).
- **Textos localizados** são `{pt-BR, en, es}`. `en` é obrigatório; falta de outro idioma cai em `en` e depois no nome da chave (a mesma
  regra de `localized()` e de `tr()`; [I18N.md](I18N.md)). Bibliotecas **do EEVL** exigem os três idiomas revisados, com teste de paridade.
- Chave de componente: `[A-Za-z0-9_]{1,48}`; cada componente tem **pelo menos um** modelo.
- **Limites** (validados no carregamento): arquivo até 2 MiB; até 200 componentes e 200 predefinições; textos de rótulo até 80 caracteres e de
  descrição até 2 000. Chaves `__proto__`, `constructor` e `prototype` são recusadas em qualquer nível. Limites de cada modelo estão em 5.2 e 5.3.
- **Forma canônica e *hash*.** `sha256` do JSON canônico (chaves ordenadas, UTF-8, sem espaços) identifica o conteúdo. Serve para fixar versão
  (seção 6), detectar alteração e saber se dois arquivos são iguais.
- **Erros** listam caminho e motivo (`components.buck.models.spice.text: linha 3 …`).

### 5.2 Modelo do FastSim (`models.fastsim`)

Um submodelo no formato vigente, **sem formato novo** para o conteúdo: abrir, simular e achatar usam `flattenModel` sem mudança. O adaptador valida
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

- **Esquema (`version`).** Inteiro; mudança incompatível sobe o número, e o EEVL recusa versões maiores que a conhecida com mensagem clara. Campos
  novos opcionais não sobem o número (chaves desconhecidas são ignoradas **com aviso**, nunca copiadas para o modelo).
- **Biblioteca (`libraryVersion`, semver).** Patch = correção sem mudar interface; minor = componentes novos ou parâmetros novos com padrão; major =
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
   chave **ativa** (a paleta mostra a categoria ou não, sem desinstalar), **Atualizar**, **Remover** e **Exportar** (baixa o JSON).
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

Hoje `connect-src 'self'` impede qualquer busca externa. Alternativas:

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

- **Validação antes de tudo:** `JSON.parse` com limite de tamanho prévio, validação estrutural por esquema, chaves proibidas (5), listas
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
- Textos **da biblioteca** (título, descrição, rótulos, ajuda) vivem no arquivo, `{pt-BR, en, es}`, `en` obrigatório, queda em `en`.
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
- **Nome da chave.** Para não colidir com um submodelo do usuário, a cópia usa `<idDaBiblioteca>__<chave>` normalizado ao alfabeto de tipos do
  registro (`[A-Za-z0-9_.-]`, FAST-SIM.md seção 3); o rótulo mostrado continua o da biblioteca.
- **Texto `.evlm`** ([FAST-SIM-TEXT.md](FAST-SIM-TEXT.md)): como a cópia é um submodelo comum, o texto o representa como já representa os submodelos;
  se `origin` e `libraries` não tiverem sintaxe, **perdem-se só na ida e volta pelo texto** e isso é documentado (a simulação não muda). **A verificar**
  na implementação; decisão em Questão 6.
- **Exemplos do repositório e modelos existentes** não mudam. Um teste de regressão abre todos os exemplos e confere o mesmo modelo achatado antes
  e depois (bit a bit nos resultados de uma simulação curta).
### 12.2 EEVL Spice

- O `.subckt`/`.model` fica **dentro da netlist salva**, exatamente como se o usuário o tivesse digitado, e a procedência vai numa linha de comentário
  de layout `* @lib <id> <libraryVersion> <sha256> <componente>` (as linhas `* @…` já são o mecanismo do EEVL Spice para o que o desenho precisa e a netlist não
  diz; um simulador externo as ignora como comentário). Sem a linha, o circuito é igual e perde só a procedência. **A verificar** o tratamento de linhas
  `@` desconhecidas na leitura (precisam ser preservadas e não rejeitadas).
- Isso mantém a netlist **portátil** para exportação ([SPICE-DIALECTS.md](SPICE-DIALECTS.md)) e **não** depende de `.include` nem de pasta aberta.
  Alternativa de referenciar sem copiar: Questão 15.
- Circuitos e exemplos existentes não mudam; teste de regressão: analisar todos os exemplos antes e depois com o mesmo resultado.

### 12.3 Comum

- Biblioteca removida ou atualizada **nunca** altera um modelo ou circuito aberto ou salvo; remoção só tira a categoria da paleta.

## 13. Criar a própria biblioteca (Decisão 3, forma proposta)

Reaproveita as telas que já existem em cada aplicativo em vez de criar um editor de componentes novo.

**FastSim** (submodelos):

1. O usuário cria o componente como hoje (aba Modelo › Submodelos, «criar a partir da seleção», portas com domínio, parâmetros, símbolo externo).
2. **Salvar na minha biblioteca**: escolhe a biblioteca `user.<apelido>` (cria na primeira vez), rótulo nos idiomas que quiser, palavras de busca e
   descrição. O submodelo é copiado para a biblioteca local (IndexedDB). A categoria aparece na paleta na hora, com o título escolhido.
3. **Domínio físico:** o sistema lê as portas e mostra os domínios usados (informativo); o usuário não digita domínio à mão, para não divergir do
   que o motor aceita.
4. **Editar:** duplo clique em um item da categoria abre o submodelo da biblioteca no editor de submodelos; ao voltar, a biblioteca é atualizada
   (patch automático de `libraryVersion` com diferença de interface mostrada, como na seção 6). Modelos que já usam a versão antiga não mudam.
5. **Exportar:** baixa o JSON da biblioteca (`eevl-component-library`) para compartilhar por arquivo ou hospedar num link. Importação é o mesmo caminho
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
  envelope e validação genérica (limites, chaves proibidas, forma canônica, *hash*, comparação de versões), armazenamento IndexedDB, busca segura por URL com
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

- **Envelope e adaptadores:** biblioteca só com `models.fastsim`, só com `models.spice` e com os dois; simulador desconhecido ignorado com aviso;
  `simulators` incoerente com os modelos; componente sem modelo; o mesmo componente aparece só no aplicativo que tem modelo para ele; instalar num
  aplicativo e listar no outro; remover em um remove nos dois.
- **Spice:** `.subckt` válido com pinos/lados/papéis; pinos incoerentes com a linha `.subckt`; `.include`, `.lib`, `.control`, `.end` e linhas `* @` recusados;
  `.model` de tipo fora da lista recusado; limites de tamanho e aninhamento; inserção copia o `.subckt` uma vez e é **uma** entrada de desfazer; conflito de nome
  com texto diferente pede decisão; circuito salvo abre **sem** a biblioteca e simula igual; linha `* @lib` preservada na ida e volta netlist ↔ diagrama e
  ignorada na exportação; regressão: todos os exemplos do Spice analisam igual (nós, elementos e resultado de ponto de operação) antes e depois.
- **Esquema e limites:** biblioteca válida; `format`/`version` errados; `id` inválido ou `eevl.` de origem externa; tamanhos acima do limite;
  profundidade e contagens; chaves `__proto__`/`constructor`/`prototype`; tipos nativos desconhecidos; JSON malformado; campos desconhecidos.
- **Forma canônica e *hash*:** ordem de chaves e espaços não mudam o *hash*; um byte alterado muda.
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
- **Ajuda:** biblioteca do EEVL com `help` nos três idiomas e exemplo que passa por `parseModelText`.
- **Navegador:** gerenciador em tela larga e celular (alvos de 44 px, foco visível, teclado), evidência visual conforme o padrão dos planos
  anteriores; `node scripts/check.mjs` e `npm test`.

## 15. Divisão em PRs de implementação (Proposta)

Cada PR é independente do ponto de vista de merge, com testes, i18n e documentação do que muda; nenhuma muda equações.

| PR | Conteúdo | Depende de |
|---|---|---|
| 0 | **Medição de base** (seção 10) nos dois aplicativos: script de carga/paleta e relatório com ambiente, mediana e p95 | — |
| 1 | **Núcleo compartilhado** `assets/js/component-library/`: envelope, validação, forma canônica, *hash*, semver, limites, armazenamento IndexedDB, contrato de adaptador; testes; `API.md` | — |
| 2 | **Gerenciador comum e adaptador FastSim, instalação por arquivo:** diálogo em `assets/js/ui/`, categoria `lib.<id>` na paleta do FastSim, cópia para `model.submodels` com `origin`, i18n, ajuda derivada | 1 |
| 3 | **Adaptador EEVL Spice, instalação por arquivo:** validar `models.spice`, categoria na paleta, inserção de `.subckt`/`.model` copiado para a netlist com `* @lib`, i18n; reutiliza o gerenciador da PR 2 | 1, 2 (gerenciador) |
| 4 | **Biblioteca do usuário:** salvar/editar/exportar, no FastSim (submodelos) e no Spice (netlist); anexar o outro modelo ao mesmo componente | 2, 3 |
| 5 | **Instalação por link:** ajuste de CSP **nas duas páginas**, busca segura, *hash* fixado, confirmação com resumo; testes de segurança | 2 |
| 6 | **Bibliotecas opcionais do EEVL:** índice, aba «Disponíveis», instalação sob demanda e cópia local, manifesto offline; **primeira biblioteca** (Questão 4) com três idiomas, ajuda e testes de referência, para o(s) simulador(es) que ela cobrir | 2 (e 3 se tiver Spice) |
| 7 | **Ajuda de biblioteca:** páginas de ajuda vindas do arquivo (seção 11.3) e tutorial curto «Minha biblioteca» | 2, 4 |
| 8 | **(Condicional) Tipos nativos opcionais** (camada B), plano próprio, só se a PR 0 mostrar ganho; regressão numérica bit a bit | 0, 6 |

Ordem sugerida: 0 e 1 em paralelo; 2; depois 3 (ou 3 e 5 em paralelo); 4 e 6; 7; 8 só com decisão do autor. As PRs 2 e 3 compartilham o gerenciador, então a 3
só começa depois que a interface da 2 estiver aprovada. Se o autor quiser o Spice antes do FastSim, basta trocar a ordem dos adaptadores: o núcleo e o
gerenciador não dependem de nenhum dos dois.

## 16. Questões abertas (com recomendação padrão)

As decisões da seção 2 estão aprovadas e **não** voltam aqui.

1. **Escopo da primeira versão:** só camada A (dados) agora, camada B em plano à parte? **Recomendado: sim.**
2. **Origens permitidas por link** (seção 8.2): lista curta `raw.githubusercontent.com`, `cdn.jsdelivr.net`, `gist.githubusercontent.com`
   (opção C), ou qualquer https (opção B)? **Recomendado: C**, ampliada só por PR.
3. **Domínio novo** (hidráulico, pneumático etc.): fora de escopo? **Recomendado: sim**; o componente da biblioteca só combina os quatro domínios do motor.
4. **Primeira biblioteca do EEVL e o que sai do pacote padrão:** quais conjuntos virariam opcionais (por exemplo, máquinas, fotovoltaico, térmico)?
   Nenhuma lista foi definida. **Recomendado: começar com uma biblioteca composta nova** (sem mover nada do padrão) para validar o mecanismo, e
   decidir o que migrar depois da PR 0.
5. **Instalar por `?lib=` ou ao abrir um modelo que cite uma biblioteca:** **Recomendado: nunca instalar sozinho**; o aplicativo apenas oferece
   «Instalar <título> (de <origem>)» num aviso.
6. **Procedência no texto `.evlm`:** dar sintaxe a `origin`/`libraries` ou aceitar a perda na ida e volta por texto? **Recomendado: aceitar a perda na
   v1** e documentar.
7. **Atualizar a cópia de um modelo existente:** só por ação explícita no inspetor (e em lote por modelo)? **Recomendado: sim, nunca automático.**
8. **Pedir armazenamento persistente** (`navigator.storage.persist()`) ao criar a primeira biblioteca do usuário? **Recomendado: sim, com explicação,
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
15. **Spice: copiar ou referenciar.** Copiar o `.subckt` para a netlist (**recomendado**: portátil, autossuficiente, igual ao que o usuário digitaria) ou
    gravar `.include` apontando para a biblioteca (netlist menor, mas depende de arquivo virtual do navegador e quebra a exportação)? Se o autor quiser a
    referência, só como opção avançada com o arquivo embutido na exportação.
16. **Dialeto Spice** das bibliotecas: aceitar só o subconjunto que o EEVL Spice lê hoje (**recomendado**), avisando as divergências do
    [SPICE-DIALECTS.md](SPICE-DIALECTS.md), ou permitir `dialect: ltspice | ngspice` no modelo e converter na instalação?
17. **Componente com os dois modelos:** o mesmo símbolo e nome para FastSim e Spice, sem garantir equivalência numérica (**recomendado**, com o selo
    «modelos independentes» na ajuda), ou exigir um teste de comparação para declarar os dois no mesmo componente do EEVL?
18. **Pinos e papéis no Spice:** exigir `side`/`role` no arquivo (**recomendado: `side` obrigatório, `role` opcional**) ou inferi-los na instalação
    por `suggestPinRoles`?
