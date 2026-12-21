# Arquitetura do EEVL

Referência normativa de princípios, decisões e contratos. Estado inspecionado em
10/12/2026; evolução proposta em [ROADMAP.md](ROADMAP.md).

## Propósito e limites

Plataforma aberta de aplicativos educacionais de Engenharia Elétrica para graduação,
pós-graduação, experimentação e projeto/teste de controle de baixa e média complexidade.
Não pretende substituir integralmente MATLAB, Simulink, PLECS ou outros ambientes
científicos. Seus pilares são **simplicidade de utilização**, **transparência matemática**
e **modularidade de desenvolvimento**.

O uso normal acontece exclusivamente no navegador: HTML, CSS e módulos JavaScript,
sem backend, servidor de processamento, cadastro ou instalação obrigatória. GitHub
Pages serve arquivos estáticos, inclusive em subdiretório. A instalação da PWA é opcional.
Node, Python, NumPy, SciPy, Python Control e Octave podem apoiar desenvolvimento e
validação; não integram os requisitos de execução dos aplicativos.

## Linguagens de desenvolvimento e publicação

JavaScript e TypeScript são permitidos no desenvolvimento. TypeScript é recomendado
para novas infraestruturas com contratos complexos, quando a tipagem trouxer benefício;
não há migração obrigatória dos módulos JavaScript existentes.

O navegador continua consumindo exclusivamente JavaScript estático. Fontes TypeScript
devem gerar módulos JavaScript locais, versionados e reproduzíveis antes da publicação.
A conversão ocorre durante o desenvolvimento; a CI pode verificar a reprodução dos arquivos; não deve exigir compilação no
navegador, backend, CDN, nem instalação de pacotes para executar o site. Preserve caminhos
relativos, CSP e funcionamento offline. A remoção de tipos pelo Node não substitui a
verificação estática: quando adotado um compilador para código próprio, fixe sua versão
e documente como executar a verificação de tipos. Ferramentas de desenvolvimento não são
dependências de execução. Preserve fontes, licenças e proveniência de bibliotecas externas.

## Estado implementado

| Camada | Implementação atual |
|---|---|
| Portal | index/about/contribute; CSS e temas compartilhados |
| Catálogo | JSON de simuladores/categorias, busca, dificuldade, estado e ordenação |
| Idiomas | pt-BR, en, es no portal; fallback inglês; idiomas reais por aplicativo |
| Navegação de legados | apresentações com iframe; arquivo de execução separado |
| Modelos puros | template RC, RC/RL/RLC, análise nodal resistiva e fasorial, magnetostática (fios, espira e solenoide em `simulators/electromagnetics/magnetostatics/`), eletrostática (cargas, esfera, fio e placas em `simulators/electromagnetics/electrostatics/`) |
| Núcleo matemático | `assets/js/core/`: polynomial, matrix, cmatrix, control, numeric, complex, residue, timeresp, design, riccati, analysis, solvers, eigen, models; LT consome complex/cmatrix/numeric; DC nodal analysis uses shared `msolve`; AC nodal analysis uses shared `complex`/`csolve`; fixtures SciPy |
| EEVL Scripts experimental | editor CodeMirror, linguagem matemática própria, tradutor/runtime em Worker, arquivos e pasta de dados, ajuda, figuras 2-D/3-D SVG, depuração e parfor numérico restrito com dois auxiliares por padrão e quantidade configurável por laço; disponível no catálogo, com preparo offline sob demanda |
| Editores e simuladores experimentais | EEVL Spice: editor em `experiments/circuit-editor/`, netlist editável e análises no subconjunto suportado; FastSim: motor e front-end `model … end` em `experiments/fast-sim/`; ambos reutilizam componentes do editor. As páginas estão fora do catálogo; compatibilidade SPICE integral e linguagem acausal geral continuam ausentes |
| Compartilhamento | modelo, Worker, gráficos e deduções em electrical-circuits/shared; sessão, transporte, controles e preferências em `assets/js/presenter/`; anotações independentes em `assets/js/annotations/`, com estilos compartilhados, consumidos por EEVL Scripts e SISO; captura passiva e vista comuns, adaptadores de conteúdo específicos |
| PWA | manifesto, cache versionado, shell pela rede com fallback offline e labs sob demanda |
| Validação | verificações de integridade, testes analíticos específicos e preservação por hash |

Há 24 entradas disponíveis no catálogo desta base; nos legados a tradução é parcial e o original segue em português. O espanhol das descrições, sozinho, **não** muda
essa classificação; vale o campo `languages` de cada entrada.
O template RC fica disponível no catálogo. A lista atualizável de arquivos e metadados é
[data/simulators.json](data/simulators.json), não este inventário datado.

O laboratório de [LT como quadripolo](docs/TRANSMISSION-LINE.md), em Sistemas
Elétricos de Potência, usa modelo puro por fase RMS e é o primeiro consumidor
do núcleo matemático nos aplicativos. O núcleo também é armazenado sob demanda
para manter o laboratório disponível offline depois da primeira visita.

O núcleo oferece também integração ODE45/ODE23, otimização local e ajuste de curvas. O EEVL Scripts experimental tem parser, linguagem matemática própria, tradutor/runtime, arquivos e depuração; isso não constitui compatibilidade completa com MATLAB/Octave nem motor compartilhado de modelos. Detecção de eventos ODE, gerenciador geral de projetos e motor genérico de blocos permanecem pendentes. Consulte [docs/SCRIPT-GRAMMAR.md](docs/SCRIPT-GRAMMAR.md), [docs/SCRIPT-EXECUTION.md](docs/SCRIPT-EXECUTION.md) e [docs/SCRIPT-RUNTIME.md](docs/SCRIPT-RUNTIME.md) para o estado do EEVL Scripts. A análise nodal atual
não equivale a um editor simbólico/multifísico completo.

## Organização dos aplicativos

As áreas técnicas atuais continuam em `data/categories.json`. Uma segunda dimensão
conceitual orienta projeto e documentação, sem novos filtros obrigatórios nesta entrega:

| Finalidade | Atividade e interface |
|---|---|
| Concept Labs / Laboratórios Conceituais | modelos predefinidos, poucos parâmetros, gráficos e deduções; sem programação obrigatória; projetos opcionais |
| Engineering Labs / Laboratórios de Engenharia | plantas físicas configuráveis, estados iniciais, referências e perturbações; futuramente controle programável, múltiplas taxas e projetos |
| Modeling & Simulation / Modelagem e Simulação | futuro ambiente genérico de plantas, blocos, sistemas contínuos/discretos/híbridos, ODE não linear e subsistemas |
| Analysis & Design Tools / Análise e Projeto | SISO existente; evolução para MIMO, identificação, otimização, sinais e programação matemática |

Aplicativos conceituais devem permanecer simples mesmo que outros módulos ganhem
capacidades avançadas. 3D só deve entrar quando contribuir para a atividade; associação
de variáveis a objetos 3D é planejamento, não requisito de todo laboratório.

## Estrutura e dependências

A álgebra real esparsa em `assets/js/core/sparse.js` oferece CSC e refatoração
com padrão fixo sobre LU/AMD MIT spice-ts, com fontes preservadas e JS local
pré-compilado. É especialização independente dos aplicativos; não muda a escolha
da álgebra densa existente. [Contrato e decisão](docs/SPARSE-LINEAR.md).

A [fundação linear de netlists](docs/LINEAR-SPICE.md) em `assets/js/circuits/`
reutiliza tokenizer, assembly MNA e dispositivos RLC MIT do spice-ts, as fontes
DC extraídas do modelo nodal e o solver CSC compartilhado. Monta G/C/b e resolve
DC numérico; o parser completo, modelos não lineares, AC e transientes não estão
integrados. A proposta geral de linguagem/modelagem continua separada.

`assets/js/{i18n,common,app,document,lab}.js` cuida do portal. Modelos reutilizáveis
já estão separados da UI nos aplicativos originais. Consulte as interfaces reais em
[docs/API.md](docs/API.md) antes de implementar matemática semelhante.

`assets/js/core/` já contém os módulos listados em “Estado implementado”; podem vir
simulation, identification, symbolic e interpreter; `optimize.js` e `signal.js` já existem.
Não criar arquivos vazios.
Extrair quando houver necessidade real e contrato testável. Dependências de UI não
podem contaminar o modelo puro. Gráficos e 3D também devem ter interfaces próprias.

Plotly 2.35.2 é uma dependência local herdada do SISO; KaTeX 0.16.22 renderiza equações
localmente nos aplicativos originais. Licenças estão em `assets/vendor/`. O CodeMirror 6
(MIT) e suas dependências diretas ficam vendorizados em `assets/vendor/codemirror/`,
gerados sem npm por `scripts/vendor-codemirror.mjs` (versões, commits e a decisão sobre a
CSP no README dessa pasta). O EEVL Scripts experimental os usa no editor, montado num
ShadowRoot para não alterar a CSP (`experiments/scripts/editor.js`). A inclusão
de Math.js, ml-matrix ou Nerdamer exigirá avaliação de licença, tamanho, manutenção,
confiabilidade, compatibilidade offline e ganho efetivo. Nada foi incluído automaticamente.

## Contratos atuais e evolução

### Catálogo e idioma

Títulos, descrições e palavras-chave do catálogo e nomes de categorias têm en/pt-BR/es.
Cada aplicativo tem uma categoria principal (`category`) e pode pertencer a outras
(`additionalCategories`); filtros, busca e contadores por categoria consideram todas
as associações, sem multiplicar a entrada no catálogo.
`languages` informa a interface e documentação realmente disponíveis no **aplicativo**.
Identificador, caminho relativo, autores, colaboradores, versão, datas, dificuldade,
estado, referências, validação e evidência são preservados. `planned` exige caminho
nulo e não pode simular disponibilidade. Não inferir validação pela aparência.

A seleção e fallback estão definidos em [docs/I18N.md](docs/I18N.md). O modelo matemático
é único para todos os idiomas; número formatado não deve voltar ao algoritmo como string.

### Matemática e dados

Os modelos atuais têm formatos diferentes; não há contrato universal já implantado.
Matrizes numéricas são arrays de linhas, polinômios do SISO usam coeficientes em ordem
decrescente, e a análise fasorial usa complexos `{re, im}`. Esses detalhes estão na API.
Priorizar comportamento MATLAB/GNU Octave em futuras interfaces, com adaptadores
explícitos para evitar mudanças silenciosas de orientação, unidades, índices e sinais.

Proposta futura: envelopes JSON com `kind`, `schemaVersion`, identificação, unidades,
parâmetros e dados. Plantas terão representação TF/SS/ZPK, discreta ou ODE; sinais terão
tempo, canais, unidades e amostragem; controladores terão portas, parâmetros, memória,
inicialização e tarefas. Os esquemas não estão congelados nem implementados. Separar
versão do formato, versão do modelo e identificação do aplicativo. Validar e migrar
formatos explicitamente antes de consumi-los; rejeitar versões desconhecidas.

### Simulação futura

Plantas não lineares devem separar entradas, saídas, parâmetros, estados contínuos,
condições iniciais, derivadas e equações de saída. O motor integra estados; a interface
apenas configura e apresenta. Deve poder acomodar TF, SS, ZPK, sistemas discretos,
modelos identificados, circuitos e blocos sem obrigar cada app a implementar tudo.

Editor futuro: fontes, álgebra, saturação, integrador, atraso discreto, TF/SS, plantas
e controladores programáveis, subsistemas, osciloscópios e 3D pertinente. Ordenar
dependências, distinguir integração e eventos, detectar laços algébricos e informar
quais podem ser resolvidos. Não alegar suporte genérico a DAE por existir uma solução
específica de MNA ou realimentação no SISO.

### Compilação C experimental

A infraestrutura compartilhada de compilação C com WCC, suas limitações,
procedência e uso offline estão descritos em [docs/C-COMPILER.md](docs/C-COMPILER.md).
Ainda não há consumidor no FastSim nem laboratório de algoritmos.

### Controladores programáveis futuros

Campos separados: entradas, saídas, parâmetros/constantes, memória explícita,
inicialização, código periódico e período. Entradas vêm da planta ou de outros blocos;
parâmetros ficam constantes durante a execução normal. Memória persiste, locais vivem
só na chamada atual, e saídas mantêm valor entre atualizações (ZOH).

Múltiplas tarefas devem operar no **tempo virtual**, não por `setInterval` físico.
Proposta de política: eventos simultâneos ordenados por prioridade declarada e ID
estável; definir se leituras veem o snapshot anterior ou atualizações já confirmadas,
antes de oferecer acoplamentos diretos. Controladores em cascata exigirão dependência
explícita. Monitorar memória/variáveis internas e registrar ordem no resultado.
A memória explícita tem finalidade didática. Sintaxe e exemplo PI em
[docs/LANGUAGE.md](docs/LANGUAGE.md); nada desse runtime foi implementado nesta tarefa.

### Projetos e armazenamento

Os aplicativos de busca de mínimo e curvas fotovoltaicas abrem e salvam configurações JSON por `assets/js/project-files.js`,
valida aplicativo e versão e avisa sobre alterações não salvas. O navegador pode oferecer
File System Access API ou abertura/download convencional. Cada aplicativo valida seus dados;
não se enviam arquivos ao GitHub. Cópias locais dos parâmetros válidos são mantidas no
IndexedDB para recuperação explícita, separadas por aba e sem substituir arquivos. O aplicativo
fotovoltaico oferece arquivos recentes quando o navegador permite guardar referências.
Documentação e limites em [docs/API.md](docs/API.md).

O aplicativo fotovoltaico também oferece Novo e arquivos recentes; o EEVL Scripts experimental oferece abas e acesso opcional a uma pasta para dados. Ainda faltam formatos e migrações de projeto compartilhados, múltiplos arquivos/ZIP e adoção desse fluxo por outros aplicativos. Sem extensões específicas por tipo; usar
JSON, CSV, ZIP, SVG e GLB/glTF conforme o conteúdo. Um projeto poderá guardar planta/parâmetros, estados iniciais,
controladores/memória/código, períodos, referências, perturbações, configuração de
simulação/gráficos e resultados opcionais. CSV e SVG/PNG quando pertinentes.

File System Access API é opcional: o EEVL Scripts já permite escolher pasta por gesto do usuário, guardar
handles em IndexedDB (não cookies), restaurar referências e verificar permissões;
solicitar autorização novamente quando necessário. Sem suporte, usar IndexedDB e
importação/exportação convencional. O aplicativo deve funcionar sem pasta obrigatória.
Nunca enviar arquivos pessoais automaticamente ao GitHub. O gerenciador completo ainda não existe.

## Contratos, diagramas e visualização futuros

O contrato de modelo deve separar matemática da interface e identificar entradas,
saídas, portas físicas acausais, parâmetros, estados, unidades, dimensões, referenciais,
períodos, equações, eventos e versão. Será validado com consumidores reais antes de
qualquer motor universal. Os protocolos dos Workers continuam específicos. O piloto em
`assets/js/workers/task-manager.js` oferece uma fila FIFO limitada, uma tarefa ativa,
cancelamento, prazo real e encaminhamento de progresso/buffers, consumido por RC/RL/RLC.
Pool e paralelismo permanecem futuros; ver [WORKER-EXECUTION.md](docs/WORKER-EXECUTION.md). Tempo virtual é distinto de tempo real.

Diagramas futuros terão layout interno de componentes e conexões, layout externo
do símbolo e portas públicas, e posição/rotação/escala/espelhamento por instância.
Blocos poderão ser gerados pelas portas declaradas ou usar SVG customizado. Geometria
não altera matemática; sinais direcionais e conexões físicas devem ser distintos.
Uma eventual visualização 3D de GLB/glTF, orientação e trajetórias será independente
do modelo e da linguagem; CesiumJS é opção para aplicações georreferenciadas, não
dependência atual. IA será opcional e não recebe credenciais no repositório.

## Plataforma EEVL e workspaces

O EEVL deve ser tratado arquiteturalmente como **uma plataforma**, não como uma coleção de
aplicativos independentes que duplicam infraestrutura. EEVL Scripts, FastSim, EEVL Spice,
SisoApp, MRAC Design e os demais simuladores/laboratórios são superfícies ou workspaces
especializados sobre serviços compartilhados. Um workspace escolhe quais serviços usa e pode
manter sua própria metáfora de interação, modelo e apresentação quando isso for necessário.

Serviços transversais candidatos à reutilização incluem: shell/navegação, catálogo, projetos
e arquivos, sessões e preferências, i18n/tema, execução em Worker, utilidades numéricas,
gráficos e resultados, transporte de arquivos, Presenter Mode/anotações, AI Connection,
validação/proveniência e gerenciamento offline. A extração continua guiada por consumidores
reais: não criar abstrações apenas para uniformizar código nem obrigar um laboratório
especializado a abandonar sua interface adequada.

Essa regra também vale para aplicações de controle. O SisoApp e o MRAC Design devem participar
do mesmo ecossistema compartilhado à medida que seus contratos permitirem, preservando seus
algoritmos, validações e UX específicas. Integrações com EEVL Scripts ou IA devem chamar
modelos/APIs reutilizáveis, não automatizar cliques ou duplicar algoritmos.

### Editor visual compartilhado e publicação

EEVL Spice e FastSim devem consumir o **mesmo núcleo de editor/Canvas**, com o mesmo
comportamento de navegação e edição — zoom, pan, seleção, seleção múltipla, arraste,
snap, alinhamento, distribuição, rotação, espelhamento, copiar/colar, desfazer/refazer,
agrupamento e edição de conexões. Diferenças entre os workspaces devem ficar nos
componentes, tipos de porta, regras de conexão, modelos e adaptadores de domínio, não
em duas implementações paralelas do editor.

Durante o desenvolvimento experimental de EEVL Spice e FastSim, os formatos
internos e os parâmetros podem evoluir sem garantia de retrocompatibilidade.
Ao alterar um contrato, atualizar os exemplos distribuídos, os testes e a
documentação na mesma PR. Evitar migrações e caminhos de execução dedicados
apenas a versões experimentais anteriores. Manter os formatos externos
suportados e validar a fidelidade numérica com referências independentes.

Componentes do FastSim devem favorecer **identidade única com modos e parâmetros
configuráveis**, evitando variantes duplicadas na paleta. Parâmetros elegíveis podem
ser marcados no Inspector como **Controle externo**; nesse caso, o componente passa a
expor uma porta de entrada de sinal correspondente, existente somente enquanto esse
controle estiver habilitado.

Por exemplo, existe uma única **Fonte de tensão**. Sua forma de onda é uma propriedade
do componente — DC, senoidal ou outra forma suportada. Ao selecionar senoide, os
parâmetros pertinentes, como amplitude, frequência, fase e offset, tornam-se disponíveis;
cada um pode ser externalizado individualmente, sem criar uma "fonte senoidal controlada"
como componente separado. Entradas de controle são sinais e permanecem distintas das
portas físicas do componente.

Esse mecanismo de **Controle externo** é específico do FastSim e não define a UX do
EEVL Spice. No Spice, priorizar uma configuração mais simples e coerente com os
elementos, fontes, parâmetros e análises SPICE suportados, sem criar por padrão
portas de sinal para externalizar parâmetros de componentes.

O editor visual também é uma **ferramenta de desenho técnico**, sem pretender substituir
um editor vetorial genérico. O mesmo diagrama usado para modelar e simular deve poder
gerar figuras vetoriais publicáveis, preservando componentes, conexões, textos,
matemática, widgets e gráficos como elementos vetoriais sempre que possível. Ferramentas
complementares devem partir das primitivas já compartilhadas pelo Presenter Mode
(Pointer, Pen, Highlight, Line, Arrow, Box, Circle e Text) e acrescentar, quando
necessário, estilos de linha e seta, preenchimento/transparência e ordem visual. Boxes
podem ficar atrás dos componentes para demarcar regiões. A representação gráfica deve
permanecer separada da identidade e da matemática do componente: trocar estilo,
preenchimento ou forma de um símbolo não altera o modelo.

Widgets de comando e visualização pertencem ao mesmo Canvas do modelo, sem um Canvas
supervisório separado. Widgets de comando funcionam como **sources** de sinal e widgets
de visualização como **sinks**; scopes e demais instrumentos usam os mesmos contratos
gráficos e de sinais compartilhados. Preferências gerais de apresentação devem permitir,
no canto superior direito conforme o padrão do EEVL Scripts, configurar a aparência
das conexões. O padrão visual usa **cor** para distinguir domínio/tipo e **espessura**
para multiplicidade somente nos tipos que a suportam. Portas elétricas podem ser
unitárias ou agrupar múltiplas linhas; portas mecânicas e térmicas são sempre
unitárias e permanecem finas. Sinais reais, complexos, booleanos e inteiros podem
ser unitários ou múltiplos. Estilos de linha adicionais não são obrigatórios no
padrão, mas ficam disponíveis nas opções gerais para personalização, daltonismo ou
reprodução monocromática. O detalhamento de página, régua, escala, estilos e exportação está em
[docs/UI-CONVENTIONS.md](docs/UI-CONVENTIONS.md).

### Pacotes offline modulares

O mecanismo atual prepara recursos por aplicativo a partir do inventário offline. A direção
arquitetural é evoluí-lo para um grafo de pacotes/dependências: núcleo EEVL compartilhado,
pacotes por workspace/aplicativo e recursos opcionais (exemplos, documentação, bibliotecas,
modelos e assets maiores). Dependências idênticas devem ser armazenadas uma única vez.

A UX padrão permanece simples — preparar o workspace/aplicativo atual offline. Uma opção
avançada pode montar uma seleção com EEVL Scripts, FastSim, EEVL Spice, SisoApp, MRAC Design
ou outros laboratórios, calculando o tamanho antes da preparação. Cache de aplicação é
recriável e pode ser removido pelo navegador; arquivos/projetos do usuário exigem mecanismos
de persistência, exportação ou pasta independentes do cache.

O desenho dos módulos compartilhados deve apoiar essa seletividade. Preferir arquivos/módulos
**menores e coesos**, com responsabilidade única o bastante para serem importados de forma
independente por workspaces diferentes. Imports explícitos devem permitir que o gerador derive
o grafo de arquivos realmente necessários. Não usar diretórios inteiros como dependência quando
houver fronteiras estáveis mais precisas; ao mesmo tempo, não decompor utilidades intimamente
acopladas em arquivos minúsculos apenas para reduzir contagem de bytes. A divisão é justificada
quando a capacidade possui contrato próprio e pode ter consumidores independentes.

Essa modularidade deve permitir, por exemplo, que um workspace carregue álgebra linear e
otimização sem também carregar FFT, ODE ou SPICE, enquanto outro reutiliza exatamente os mesmos
módulos compartilhados. O objetivo é reduzir download, atualização e armazenamento offline sem
duplicar implementação nem transformar o EEVL em um conjunto de bundles monolíticos.

## Composição e incorporação de aplicativos

Diretriz permanente de **orientação**: os aplicativos e workspaces devem poder ser compostos
em outros ambientes do EEVL, em especial o futuro **EEVL Lecture** (aulas interativas em
HTML; ver [ROADMAP.md](ROADMAP.md)). Nada aqui descreve funcionalidade implementada, define
API, formato de arquivo ou tecnologia obrigatória de incorporação (iframe, Web Components,
módulo ES, Shadow DOM ou outra). Não exige refatorar os aplicativos existentes nem
generalizar antes de haver consumidor real; aplica-se a novos desenvolvimentos e a
alterações arquiteturais relevantes. Os contratos que surgirem devem seguir a regra de
extração por consumidores reais da seção anterior e ser documentados ao serem adotados.

**Separação de camadas.** Em cada aplicativo, distinguir (1) *estado* serializável, (2)
*processamento matemático* sem DOM, (3) *controles* e (4) *visualizações*. O processamento
não depende da interface; controles e visualizações operam sobre o estado e os resultados
por contratos explícitos. Isso já é a regra para matemática e traduções (ver
[AGENTS.md](AGENTS.md)) e é o que torna cada camada reutilizável isoladamente.

**Incorporação integral.** Um aplicativo deve poder ser exibido sem cabeçalho, menus
globais, barra EEVL e demais elementos que só fazem sentido na página completa. O que for
"casca" da página (navegação, idioma, tema, instalação, citação) fica separável do que é
o aplicativo.

**Incorporação parcial.** Componentes visuais úteis por si só devem poder ser exibidos
de forma independente: Canvas/esquemático, gráficos, workspace, editor de código, console,
inspetor de propriedades, parâmetros e controles de simulação. Cada componente declara de
que estado e de quais resultados depende, e não de outro componente da mesma página.

**Instâncias e sessões.**

- O mesmo aplicativo pode existir em várias instâncias independentes na mesma página; nenhuma
  instância pode afetar outra por estado global mutável, identificadores DOM globais
  (`id` fixos, `document.getElementById`), seletores globais, atalhos de teclado
  capturados globalmente ou armazenamento sem chave de instância.
- Várias visualizações podem se vincular à **mesma sessão** de simulação ou cálculo, inclusive
  em quadros ou slides diferentes. A sessão (estado + execução + resultados) é distinta de
  cada visualização que a observa; fechar uma visualização não encerra a sessão.

**Comunicação programática.** A troca entre aplicativos ou componentes (por exemplo, um
script que projeta um controlador, um simulador que o executa e outro quadro que apresenta os
resultados) deve usar canais explícitos, com compartilhamento **controlado** de parâmetros,
sinais e resultados: o que é exposto é declarado, tipado, com unidades, e validado nos dois
lados. Não automatizar cliques nem acessar o DOM de outro componente. Reutilizar contratos
existentes antes de criar outros, entre eles os modelos/APIs dos núcleos, o transporte de
arquivos ([FILE-PROTOCOL.md](docs/FILE-PROTOCOL.md)), o protocolo de execução de Workers
([WORKER-EXECUTION.md](docs/WORKER-EXECUTION.md)), a captura e o estado do Presenter Mode
([PRESENTER-INTEGRATION.md](docs/PRESENTER-INTEGRATION.md)) e, quando pertinente, o
contrato de entrada/saída de [AI Connection](docs/AI-CONNECTION.md).

**Ciclo de vida do estado.** O estado do aplicativo ou componente deve poder ser carregado,
exportado, restaurado e reinicializado **em memória**, sem depender de página, arquivo em
disco ou armazenamento do navegador; persistência continua sendo decisão do ambiente que
hospeda (projetos, arquivos e recuperação, conforme "Projetos e armazenamento"). Restaurar
as condições originais definidas por quem preparou o conteúdo deve ser possível.

**Layout e recursos.**

- Componentes se adaptam ao tamanho do contêiner em que são colocados, e não apenas à janela
  (layout responsivo ao contêiner, redesenho de gráficos e Canvas no redimensionamento).
- Execução **suspensa e retomada**: laços de animação, simulações contínuas, temporizadores e
  Workers de componentes não visíveis (quadro fora da tela, slide inativo, aba oculta) devem
  poder pausar sem perder o estado e retomar depois, evitando consumo desnecessário.

**Hospedagem e offline.** A incorporação não pode exigir servidor, backend ou rede: preserva
hospedagem estática, caminhos relativos, CSP (sem `unsafe-eval`; ver [AGENTS.md](AGENTS.md))
e o funcionamento offline por módulos. Um ambiente que componha vários aplicativos
declara suas dependências para o inventário offline, que continua seletivo e sem
precache global de aplicativos.

**O que evitar.** Acoplamento desnecessário com a página completa (o aplicativo só
funcionar com seu `index.html`), estado global mutável, identificadores DOM globais,
efeitos colaterais na importação do módulo e dependência do processamento matemático em
relação à interface. Uma restrição particular da tecnologia de incorporação (por exemplo,
isolamento de origem, CSP ou comunicação entre contextos) deve ser avaliada quando a
escolha for feita, não pressuposta aqui.

## Biblioteca compartilhada de componentes

A identidade de um componente físico deve ser independente do motor de simulação quando a
semântica for comum. EEVL Spice e FastSim devem reutilizar, sempre que aplicável, símbolos,
nomes, designadores, categorias, metadados de apresentação, regras de rotação/espelhamento e
convenções de portas. A paleta e os menus das categorias elétricas e eletrônicas compartilhadas
devem ser derivados da mesma fonte de metadados ou de adaptadores sobre uma fonte comum, evitando
duas taxonomias paralelas para o mesmo elemento.

Essa biblioteca comum **não implica catálogos idênticos**. FastSim é multidomínio e pode possuir
um conjunto maior de tipos — sinais, controle, sistemas elétricos, eletrônica de potência, máquinas,
mecânica, térmica e outros domínios. EEVL Spice é especializado em circuitos e eletrônica e pode
possuir maior profundidade de modelagem para um conjunto menor de tipos físicos, incluindo níveis
SPICE, `.model`, `.subckt` e modelos de fabricantes conforme suporte documentado.

Um componente compartilhado pode expor níveis de modelo diferentes por motor. Por exemplo, a mesma
identidade MOSFET pode ter modelos SPICE detalhados no EEVL Spice e, no FastSim, chave ideal,
modelo com condução/diodo e modelo reduzido de perdas. Parâmetros e portas comuns devem conservar
nomes, unidades e significado; diferenças exigidas pela formulação matemática ficam em descritores
ou adaptadores específicos do motor. Não duplicar símbolos ou metadados apenas porque o solver é
diferente.

A conversão de um modelo entre motores é uma transformação explícita, não uma equivalência implícita.
Quando houver correspondência, preservar identidade, parâmetros comuns, layout e proveniência; quando
não houver, exigir escolha de nível/modelo ou emitir diagnóstico. Modelos reduzidos produzidos pelo
pipeline EEVL Spice → FastSim devem continuar associados ao componente físico original e registrar
a origem e o domínio de validade da redução.

A especificação da biblioteca compartilhada — incluindo componentes elétricos, **Math functions**,
**Logic**, instrumentos, widgets e a diferença de semântica entre portas elétricas do EEVL Spice e
sinais tipados do FastSim — está em [docs/SHARED-COMPONENTS.md](docs/SHARED-COMPONENTS.md).

## SISO: referência e reutilização

`simulators/control-systems/siso/` é a aplicação integrada e, desde 19/12/2026, evolui
(`app.html`, `app.js`, `model.js`, núcleo compartilhado); o original de referência continua
em `Control Systems/`, com hash em `docs/provenance.json` (`adaptations`).
O [inventário confirmado](docs/SISO.md) distingue funções numéricas de funções ligadas
à UI. Extrair, generalizar, adaptar convenções, testar e migrar progressivamente,
comparando comportamento antes/depois. Não criar outro app que duplique o SISO.
O núcleo já reúne funções extraídas e ampliadas, com contratos e testes próprios,
e o SISO integrado as usa, com regressão contra o original. As funções ainda não
extraídas estão identificadas em [docs/SISO.md](docs/SISO.md). Interface funcional
e regressão numérica não provam validação científica completa.

## PWA, transparência e validação

Cada simulador oferece um botão próximo ao seletor de idioma para preparar seus recursos offline. O inventário `data/offline-manifest.json` é gerado por `npm run offline:manifest`, com dependências estáticas e possíveis adições declaradas em `offlineDependencies`; veja [CONTRIBUTING.md](CONTRIBUTING.md). O service worker baixa os recursos em cache temporário e só confirma a disponibilidade após conferir todos. A confirmação é específica do navegador e da versão do cache; remova ou reprepare dados conforme necessário. Recursos externos, como fichas técnicas em sites de terceiros, não são incluídos.

As [convenções de apresentação](docs/UI-CONVENTIONS.md) exigem equações e variáveis
renderizadas a partir de LaTeX em toda a interface, inclusive controles e desenhos,
e escala Y estável nos gráficos atualizados continuamente, com reenquadramento
explícito e indicação de valores fora da faixa. O documento define o padrão;
a adequação dos aplicativos existentes é progressiva e deve ser verificada.

Preservar manifesto, ícones, escopo relativo, instalação opcional e atualização.
O shell usa rede primeiro com cache offline; módulos, bibliotecas e simuladores são
armazenados quando visitados ou preparados explicitamente. Traduções oficiais fazem parte do shell.
O navegador pode remover dados; offline não é garantia de armazenamento permanente.

Cada gráfico deve declarar unidades, escalas, eixos, referências, normalizações e
convenções. Quando houver coordenadas não cartesianas, mostrar também posição cartesiana;
distinguir posição, componentes vetoriais e vetores unitários. Explicar singularidades
e limites físicos em detalhes acessíveis sem sobrecarregar a tela principal.

Critérios científicos e evidências em [docs/VALIDATION.md](docs/VALIDATION.md).
Registros históricos em SPECIFICATION e IMPLEMENTATION-REPORT não são certificações
atuais. Nesta entrega, nenhuma equação ou algoritmo de aplicativo foi modificado.

A infraestrutura compartilhada de arquivos virtuais em memória (`assets/js/virtual-files.js`) e o contrato [eevl-files/1](docs/FILE-PROTOCOL.md) formam a base do transporte binário independente de aplicativo. Ainda não estão conectados aos runners nem ao disco.

## Carregamento de página

Infraestrutura compartilhada, independente de aplicativo, para páginas de módulos ES sem empacotador (primeira abertura em redes de alta latência):

- **Barra de carregamento** (`assets/js/ui/page-loading.js` e `assets/css/page-loading.css`): mostra "Carregando…" com o progresso (arquivos que já chegaram), avisa quando a espera é longa e, se um módulo falhar ou o aplicativo sinalizar erro, exibe a falha com botão de recarregar. Textos próprios em pt-BR, en e es (o `locales.json` do aplicativo ainda está em download). Contrato: o HTML traz o bloco `<div class="eevl-loading" id="eevl-loading" data-app="Nome">` (copie de `experiments/fast-sim/index.html`), o CSS e o `<script type="module" data-loader>` antes do módulo do aplicativo; o aplicativo define `document.documentElement.dataset.ready = '1'` ao terminar (ou `dataset.error`).
- **Lista `modulepreload`** (`scripts/build-module-preload.mjs`, `npm run preload:build`): o navegador só descobre um módulo depois de baixar e ler o que o importa; com 200+ arquivos e latência alta, a espera é a profundidade da árvore vezes a latência. O bloco entre os marcadores `modulepreload:begin/end` do HTML é gerado a partir dos imports estáticos do módulo de entrada (mais as importações dinâmicas do início, em `PAGES[].extra`) e pedido todo de uma vez. Adotada no FastSim, no Spice e no Scripts; para adotar em outra página, inclua-a em `PAGES` (com `extra` para importações dinâmicas feitas já na abertura) e adicione os marcadores. O sinal de pronto pode estar em `<html>` ou `<body>`. Os testes (`tests/module-preload.test.mjs`) falham se o bloco estiver desatualizado. O KaTeX (~600 KB, `assets/js/graphics/latex-svg.js`) é importado dinamicamente na primeira equação, fora do caminho crítico: o editor fica utilizável enquanto ele chega.
- **Um módulo, uma URL**: o navegador identifica o módulo pela URL completa, `?v=` incluído; importar `x.js` e `x.js?v=1.1.183` baixa e executa duas vezes (estado duplicado). Ao trocar a etiqueta `?v=` de um arquivo, troque em todos os importadores; `tests/module-preload.test.mjs` falha se algum módulo de `assets/` ou `experiments/` for importado com URLs diferentes.
