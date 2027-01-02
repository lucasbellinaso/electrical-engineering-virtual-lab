# Roadmap do EEVL

Planejamento incremental. Para contratos implementados consulte
[ARCHITECTURE.md](ARCHITECTURE.md) e [docs/API.md](docs/API.md). Propostas não são
funcionalidades prontas. Não criar módulos vazios nem implementar infraestrutura sem
consumidor ou testes. A [PR #27](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/27)
foi integrada em 10/12/2026 como atualização documental de [docs/MODELING-LANGUAGE.md](docs/MODELING-LANGUAGE.md) e
[docs/NETLIST-GENERALIZADA.md](docs/NETLIST-GENERALIZADA.md). A linguagem geral de modelos continua sendo proposta e não está
implementada; [docs/LANGUAGE.md](docs/LANGUAGE.md) explica esse limite. A linguagem `.evlm` do FastSim, com especificação
própria, é outra coisa e já está implementada como candidata à versão 1.0 ([docs/evlm/PLANO.md](docs/evlm/PLANO.md)).

## Prioridades e horizontes

Revisão de 29/12/2026 sobre a [base auditada](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/tree/3a13994503c40bc2c4c5476321d2df38a0516622). A ordem abaixo orienta a escolha de PRs. Os horizontes indicam dependências, sem datas de lançamento.

| Horizonte | Prioridade | Próxima entrega | Como verificar |
|---|---|---|---|
| Curto | P0 | Proteger projetos, bibliotecas e uso offline | Abrir, salvar e reabrir com dependências locais, testar sem rede e recuperar uma sessão após perda de permissão. |
| Curto | P0 | Estabilizar o CI | Repetir os testes de pasta, celular, gráficos e instalação de bibliotecas que falhavam (#957, #959, #960). Registrar novas falhas intermitentes e suas causas. |
| Curto | P1 | [Widgets do Canvas compartilhado](#widgets-do-canvas-compartilhado) | Testar os widgets sem motor e integrar o mesmo conjunto ao FastSim. |
| Curto | P1 | Validar FastSim e EEVL Spice | Publicar, para cada motor, modelo, referência independente, condições iniciais, passo, tolerâncias e erro medido. Começar pelo buck em CCM e DCM no FastSim e por um circuito de referência do subconjunto SPICE suportado. |
| Curto | P1 | Preparar o Lecture para uso em aula | Abrir uma aula exportada sem rede, executar exercício com feedback e reproduzir narração com legenda em computador e celular. |
| Curto | P1 | Exportar aulas Lecture em SCORM 1.2 | Protótipo na UFSM com fluxo básico validado em 30/12/2026, inclusive perfil de aluno; próximo: núcleo de pontuação e exportação da aula HTML inteira com adaptador SCORM. Confirmar livro geral de notas e repetir testes com o exportador. |
| Curto | P1 | Importar PowerPoint no Lecture para facilitar a adoção | Comparar bibliotecas permissivas em corpus real e converter PPTX em HTML nativo com objetos editáveis e relatório de perdas, sem IA obrigatória. L1c.0/L1c; em paralelo à integração SCORM. |
| Curto | P1 (implementado, piloto pendente) | [EEVL Desktop: piloto offline para laboratórios universitários](docs/EEVL-DESKTOP-PLAN.md) | Etapas D1 a D9 implementadas e testadas no CI (Windows e Linux, x64 e ARM64). Falta o piloto: instalar num laboratório, testar projetor e atualização pela rede da universidade e publicar a primeira release assinada com a chave institucional. Pendentes: empacotar o EEVL Spice (D5) e, no chat de IA, a pasta autorizada e a edição nos outros aplicativos além do FastSim (D8). macOS fora do escopo. |
| Médio | P2 | Integrar Scripts, FastSim e Spice | Reproduzir na API e na interface o mesmo caso de cada motor, com parâmetros, sinais e tolerâncias explícitos. |
| Médio | P2 | Publicar bibliotecas, tutoriais e artigos reproduzíveis | Partir da referência bibliográfica, abrir o modelo ou script com dependências identificadas e recuperar uma figura ou tabela do artigo. |
| Longo | P3 | Ampliar a automação por IA | Reexecutar um estudo a partir dos arquivos gerados, sem depender da conversa original. |
| Longo | P3 | Visualizar modelos físicos em 3D | Sincronizar uma cena GLB/glTF com sinais de um exemplo e conferir posição, orientação e tempo. |

## Maturidade por aplicativo

O [catálogo](data/simulators.json) registra 28 aplicativos disponíveis. A coluna `validation` descreve a evidência declarada para cada um. Uma verificação analítica cobre os casos indicados em `validationEvidence`. A disponibilidade no portal, o rótulo Beta e a validação numérica são avaliações distintas.

| Validação no catálogo | Aplicativos |
|---|---|
| Verificação analítica (12) | [Análise Nodal · Circuitos Resistivos](simulators/electrical-circuits/nodal-analysis/index.html) · [RC e RL · Circuitos de 1ª Ordem](simulators/electrical-circuits/rl-rc/index.html) · [RLC · Circuitos de 2ª Ordem](simulators/electrical-circuits/rlc-series-parallel/index.html) · [Análise Nodal Fasorial · R, L, C](simulators/electrical-circuits/nodal-analysis-ac/index.html) · [Campos Magnetostáticos](simulators/electromagnetics/magnetostatics/index.html) · [Campo Eletrostático 2D](simulators/electromagnetics/electrostatics/index.html) · [Linha de transmissão: do quadripolo à carga](simulators/power-systems/transmission-line/index.html) · [Modulação digital M-ária e canal AWGN](simulators/digital-communications/digital-modulation/index.html) · [Codificação de entropia: Huffman e aritmética](simulators/digital-communications/entropy-coding/index.html) · [Streaming adaptativo de vídeo (ABR)](simulators/digital-communications/adaptive-streaming/index.html) · [ADC: Amostragem e quantização](simulators/signal-processing/adc-sampling-quantization/index.html) · [Compressão de imagem com DCT (estilo JPEG)](simulators/signal-processing/image-compression-dct/index.html) |
| Experimental (16) | [Projeto de Controladores SISO](simulators/control-systems/siso/index.html) · [Conversor Buck · Regime Permanente](simulators/power-electronics/buck/index.html) · [Conversor Buck · Degrau de Razão Cíclica](simulators/power-electronics/buck-step/index.html) · [Dual Active Bridge · Interface de Bateria](simulators/power-electronics/dab/index.html) · [Laboratório Virtual de Amplificadores Operacionais](simulators/analog-electronics/opamp/index.html) · [Laboratório de FETs](simulators/analog-electronics/fet-lab/index.html) · [Laboratório de TBJs](simulators/analog-electronics/bjt-lab/index.html) · [Amplificador Emissor-Comum com TBJ](simulators/analog-electronics/bjt-amp/index.html) · [Amplificador Fonte-Comum com FET](simulators/analog-electronics/fet-amp/index.html) · [Conversor Buck · Controle PID](simulators/control-systems/buck-pid/index.html) · [MRAC Design · Controle Adaptativo por Modelo de Referência](simulators/control-systems/mrac-design/index.html) · [Busca de mínimos](simulators/numerical-methods/minimum-search/index.html) · [Curvas de módulos e arranjos fotovoltaicos](simulators/renewable-energy/photovoltaic/index.html) · [Transformada discreta de Fourier: espectro, ruído e filtragem](simulators/signal-processing/dft-spectrum/index.html) · [Scripts](experiments/scripts/index.html) · [EEVL FastSim](experiments/fast-sim/index.html) |

### Entregas e lacunas das frentes principais

| Frente | Disponível na base auditada | Trabalho em aberto |
|---|---|---|
| [FastSim](docs/FAST-SIM.md) | Beta no catálogo, cenários, Região SEP, exemplos HVDC em EMT e fluxo CA/CC (#958) | Integração dos widgets da infraestrutura geral, comparação de transitórios e documentação dos limites dos modelos. |
| [EEVL Scripts](docs/SCRIPT-STUDIO-STATUS.md) | Editor, depuração, figuras, `parfor` restrito e `simulate()` para FastSim | Ampliar cobertura de regressão e expor as análises suportadas pelo Spice. |
| [SisoApp](docs/SISO.md) | Polos e zeros interativos, planta paramétrica, Nyquist/Nichols e primeira comparação com python-control | Atraso exato na malha fechada e integração com AI Connection. |
| [EEVL Spice](docs/ANALOG-SPICE-PLAN.md) | Editor e análises parciais fora do catálogo | Validação independente, API para Scripts e botão do Apresentador. |
| [Lecture](docs/EEVL-LECTURE-PLAN.md) | Editor experimental fora do catálogo, exercícios com algoritmo (#961), questões verificadas em celular (#962), MP3 e legenda por slide (#965) | Gravação no editor, sessões compartilhadas e incorporação de FastSim e Scripts. |
| [Apresentador](docs/PRESENTER-MODE.md) | Scripts, SISO e FastSim | Ampliar cobertura de acessibilidade e integrar ao Spice e ao Lecture. |
| [Modelos e bibliotecas](docs/evlm/PLANO.md) | Instalação pelo catálogo de bibliotecas (#944), inversores de dois níveis e NPC (#963) | Comparação de versões, dependências remotas e etapas da linguagem listadas abaixo. |
| Artigos e [AI Connection](docs/AI-CONNECTION.md) | Busca por autor, links de publicação e envio de modelo `.evlm` (#964) | Verificar a reprodução por Scripts e os guias para IA antes de marcar a entrega. |

A cada revisão, conferir o catálogo, os testes e o plano do módulo. Registrar o que entrou na `main`, a evidência e a próxima lacuna. Manter decisões e histórico técnico nas seções abaixo. O [plano de validação](docs/VALIDATION.md) orienta a escolha dos ensaios.

## Estado verificado

| Área | Disponível ou parcial | Pendente |
|---|---|---|
| Aplicativos e PWA | 28 aplicativos no catálogo (o FastSim entrou pela PR #568); cache sob demanda e botão offline por aplicativo | Validar caminhos dinâmicos e limites de armazenamento por aplicativo |
| Matemática | Matrizes, complexos, FFT/Bluestein, filtros, interpolação 1D/2D, quantização, solvers, ODE45 (Dormand–Prince 5(4)), ODE23 (Bogacki–Shampine 3(2)), otimização BFGS e ajuste de curvas; transformadas de Clarke/Park (#577), componentes simétricas ABC/012 (#585) e por unidade (#580); veja a API | Detecção/localização de eventos e integração híbrida; outras funções conforme casos concretos |
| Cálculo em segundo plano | Piloto de fila/cancelamento/prazo compartilhado em RC/RL/RLC; Workers específicos em outros apps | Adoção incremental e pool somente com cargas independentes comprovadas |
| Arquivos | JSON e recuperação local na busca de mínimo e no fotovoltaico; o fotovoltaico tem Novo e recentes; o EEVL Scripts experimental tem abas, sessão IndexedDB, abrir/salvar arquivos e pasta para leitura/gravação de dados; o FastSim abre e salva `.evlm`, abre um modelo por link (#670) e compartilha por link (#679) | Adoção de projetos e pastas em outros aplicativos, formatos/migrações compartilhados e ZIP/múltiplos arquivos conforme necessidade |
| Interface | Idiomas, temas, KaTeX, gráficos e componentes pontualmente compartilhados | Extrair controles repetidos de maneira gradual |
| Modelos e linguagem | Modelos puros em vários apps; o EEVL Scripts experimental implementa parser/AST, tradutor, runtime, depuração e funções matemáticas próprias; o FastSim já possui modelo hierárquico e motor próprio; a linguagem `.evlm` tem leitor, validador, representação intermediária e compilação para o FastSim (etapas 1 a 6c), `checks`, janela de parâmetros e `simulate()` no EEVL Scripts (#531 a #540); o núcleo de circuitos já oferece recortes SPICE reutilizáveis | Contratos explícitos entre modelos e motores; evolução para motores gerais sem exigir um único método numérico; API direta do EEVL Scripts para o EEVL Spice; etapas pendentes do `.evlm` (13, 18, Comparar versões da 16 e partes da 15; a 14, bibliotecas `.evlib` na pasta, está feita, e da 15 já estão as bibliotecas por link e os arquivos `remote(...)`; a 19, `c_function` e `blackbox`, segue a pilha do C Code Block e do BlackBox Controller); a proposta de [LANGUAGE.md](docs/LANGUAGE.md) não é executável |
| Motores de simulação | FastSim em Beta no catálogo (#568) para sistemas rápidos multidomínio, inclusive elétricos, com Região SEP (fluxo de potência, RMS, ABC/012; #583 a #589, #689); cenários de simulação (#743, #760); fundação SPICE em desenvolvimento para circuitos/dispositivos | Separar claramente os domínios numéricos, expor o EEVL Spice ao EEVL Scripts (o FastSim já é exposto por `simulate()`) e criar extração/validação de modelos reduzidos EEVL Spice → FastSim |

## Ordem e divisão em pequenas PRs

Os itens abaixo detalham a divisão técnica por assunto. Para escolher a próxima entrega, seguir as [prioridades e horizontes](#prioridades-e-horizontes).

1. **Arquivos e projetos:** JSON e recuperação explícita já existem na busca de mínimo e no fotovoltaico; recentes/permissões no fotovoltaico e abas/sessão/arquivos/pasta de dados no EEVL Scripts experimental. Avaliar adoção por outros apps e formatos/migrações compartilhados; ZIP e múltiplos arquivos continuam opções futuras, com testes. Evitar perda de dados e documentar
   que downloads não confirmam gravação. Não exigir pasta nem enviar dados ao GitHub.
2. **Workers:** inventário e piloto RC/RL/RLC implementados, com fila limitada,
   cancelamento, prazo e contrato de progresso/transferências. Próxima adoção:
   AI Connection/MRAC e magnetostática, preservando seus adaptadores. Avaliar pool
   somente com cargas independentes e medições; `parfor` experimental do EEVL Scripts usa dois auxiliares por padrão
   e aceita quantidade por laço em um subconjunto independente, preservando for e integração sequenciais.
   Expandir apenas com análise e regressão; ver [SCRIPT-PARFOR.md](docs/SCRIPT-PARFOR.md).
   Ver [WORKER-EXECUTION.md](docs/WORKER-EXECUTION.md).
3. **Interface:** extrair controles de arquivos e progresso após validação do piloto;
   gradualmente campos numéricos, tabelas e gráficos comuns, com idiomas e temas.
4. **Benchmarks e EEVL Spice:** medições reproduzíveis de matrizes, integração,
   sistemas lineares, FFT e simulação; comparar precisão e desempenho com referências
   independentes e NumPy/SciPy/Numba quando pertinente. TypedArrays, reutilização de
   memória e Workers conforme evidência; WebAssembly e WebGPU apenas para gargalos
   demonstrados e precisão adequada. O [piloto real EEVL / spice-ts](docs/validation/spice-lu-benchmark.md)
   levou ao [solver CSC MIT](docs/SPARSE-LINEAR.md) com API compartilhada. A fundação
   de circuitos evoluiu além do recorte RLCVI/DC inicial e já possui partes de ponto
   de operação, varredura DC, AC e transiente, inclusive modelos não lineares e
   validações específicas; isso **não** significa que o simulador SPICE esteja
   concluído ou que exista compatibilidade SPICE integral. Continuar a auditoria e
   incorporação incremental de parser, dispositivos, modelos de fabricantes,
   subcircuitos e análises conforme evidência. BSIM4/ECL e fontes/efeitos de ruído
   permanecem com bloqueios ou auditorias próprias; referências externas como ngspice
   e Xyce devem ser usadas somente nos escopos efetivamente validados.
5. **Matemática:** ODE45 e ODE23 já existem no core e no runtime do EEVL Scripts; avaliar detecção/localização de eventos e sistemas híbridos. Avaliar lookup tables, Jacobianas,
   transformações de coordenadas, quatérnions, Clarke/Park/Fortescue, por unidade e
   matrizes esparsas conforme aplicações reais. Documentar convenções e usar referências
   independentes; comparar contratos antes de extrair funções legadas do SISO.
6. **Modelos e contratos:** definir contratos independentes do DOM para parâmetros,
   estados, unidades, dimensões, portas, eventos, versões e resultados. Os motores podem
   evoluir para escopos gerais ou universais quando houver consumidores reais, mas
   universalidade de domínio não significa adotar um único solver ou método numérico.
   FastSim e EEVL Spice podem compartilhar infraestrutura, solvers e contratos quando
   houver equivalência comprovada, preservando especializações e seleção do método
   adequado a cada problema.
7. **Diagramas, editores e componentes compartilhados:** o editor visual compartilhado já
   possui uma base experimental reutilizável. EEVL Spice e FastSim devem reutilizar a
   mesma identidade de componente, símbolos, convenções de portas, designadores, categorias
   e experiência de menu sempre que representarem o mesmo elemento físico. O FastSim não
   é um subconjunto do catálogo SPICE: por ser multidomínio, tende a possuir **mais tipos de
   componentes**; o EEVL Spice concentra **mais níveis e profundidade de modelagem eletrônica**
   nos componentes de sua área. Parâmetros, terminais e níveis específicos permanecem
   adaptáveis por motor quando a semântica numérica exigir. Continuar a evolução de fios,
   junções, hierarquia, submodelos/subcircuitos, toque, teclado e persistência sem transformar
   a camada gráfica no motor matemático. O circuito/modelo deve continuar simulável sem abrir
   a interface gráfica.
8. **Visualização 3D:** gráficos 3-D SVG já existem no EEVL Scripts; continua futura a visualização de modelos físicos GLB/glTF, independente do modelo e da linguagem. Avaliar referenciais, quatérnions e sincronização; CesiumJS apenas para uso georreferenciado concreto.
9. **EEVL Scripts como ambiente programável:** o EEVL Scripts experimental já possui
   lexer/parser/AST, tradutor para execução em Worker, Run/Fast Run, Function Registry,
   ajuda, CodeMirror, arquivos, diagnósticos, figuras 2-D/3-D, depuração e `parfor`.
   Além da compatibilidade matemática incremental, deve tornar-se a camada programável
   para chamar diretamente motores do EEVL sem controlar suas interfaces gráficas.
   Priorizar APIs para carregar/criar modelos, alterar parâmetros, executar simulações
   e obter resultados do **EEVL Spice** e do **FastSim**. Sobre essas APIs, permitir
   varreduras paramétricas, otimização de controladores e componentes, Monte Carlo,
   análise de robustez e execução em lote; usar `parfor` somente quando as simulações
   forem independentes e o custo justificar Workers adicionais. Cada motor mantém seus
   modos específicos e seus contratos de resultado. **Estado em 29/12/2026:** `simulate()` e `validate()`
   de modelos `.evlm` do FastSim já existem no EEVL Scripts (#540), inclusive com `parfor`; a API do
   EEVL Spice para o EEVL Scripts continua pendente. Consulte [docs/SCRIPT-GRAMMAR.md](docs/SCRIPT-GRAMMAR.md),
   [docs/SCRIPT-RUNTIME.md](docs/SCRIPT-RUNTIME.md) e [docs/SCRIPT-EXECUTION.md](docs/SCRIPT-EXECUTION.md).
10. **Motores de simulação:** permitir motores gerais com seleção numérica adequada ao problema.
    **FastSim** é o motor rápido de sistemas multidomínio, inclusive sistemas elétricos,
    conversores, máquinas, controle, mecânica e térmica, com modelos orientados ao sistema.
    Deve priorizar métodos eficientes para a escala do sistema, mas pode usar integração
    explícita ou implícita, solução algébrica, eventos, métodos híbridos e formulações DAE
    quando o modelo e a estabilidade numérica justificarem. A eletrônica de dispositivo
    detalhada continua sendo uma especialização do **EEVL Spice**, não porque o FastSim
    seja proibido de usar métodos implícitos, mas porque o Spice trabalha com modelos,
    netlists e análises próprias de circuitos e dispositivos, como MNA, Newton, ponto de
    operação, pequenos sinais e transiente. Os dois motores podem compartilhar solvers
    e infraestrutura quando os contratos forem equivalentes, sem subordinar a matemática à UI.
11. **IA observável e reprodutível:** documentação, skills, APIs e validação determinística
    primeiro. A IA deve operar os mesmos motores e formatos acessíveis ao usuário e deixar
    artefatos inspecionáveis do trabalho realizado, em vez de entregar apenas um resultado
    final opaco. Circuitos, modelos, parâmetros, scripts, configurações de simulação,
    algoritmos de otimização, funções objetivo, restrições, resultados e diagnósticos devem
    poder ser abertos, vistos, editados e reexecutados no EEVL. Registrar quando pertinente
    versões/commit dos motores, entradas, tolerâncias, sementes, avisos e convergência para
    permitir auditoria e reprodução. Integrações não podem exigir IA nem expor credenciais
    no repositório; o usuário mantém controle explícito sobre execução e arquivos.
    **Estado em 26/12/2026:** ferramentas `evlm.catalog`, `evlm.validate` e `evlm.simulate` e a linha
    de comando `node scripts/evlm.mjs` (#534), com `checks` conferidos depois de cada simulação (#532);
    a Action que roda os checks a cada PR fica para quando for pedida.

## IA, inspeção do processo e reprodutibilidade

Uma integração de IA com o EEVL não deve ser avaliada somente pela resposta numérica final.
O objetivo é permitir que o usuário **acompanhe e verifique o processo técnico executado**.
A IA deve usar interfaces programáveis dos simuladores e produzir ou modificar artefatos
normais do EEVL, que permaneçam acessíveis ao usuário depois da execução.

Quando uma tarefa envolver circuitos ou sistemas, o usuário deve poder abrir no editor
correspondente o circuito, diagrama, modelo ou submodelo efetivamente usado. Quando houver
análise programática, varredura, identificação ou otimização, o EEVL Scripts deve permitir
inspecionar o script executado, os parâmetros variados, a função objetivo, as restrições,
o algoritmo escolhido e as configurações relevantes. Resultados intermediários úteis,
curvas, medidas, diagnósticos de convergência e arquivos gerados devem permanecer disponíveis
quando fizerem parte da justificativa técnica.

A trilha observável é operacional e reproduzível: comandos, arquivos, parâmetros, modelos,
configurações e resultados. Ela não depende de expor raciocínio interno da IA. Sempre que
possível, uma tarefa concluída pela IA deve poder ser **reexecutada pelo usuário** com os
mesmos artefatos e configurações, modificada manualmente e comparada com outra execução.

O fluxo desejado é:

`pedido do usuário → IA monta/edita artefatos → motores EEVL executam → usuário inspeciona
modelo + script + configuração + resultados → usuário reproduz ou modifica`

Esse princípio vale para EEVL Spice, FastSim e demais simuladores. A AI Connection deve
priorizar chamadas estruturadas às APIs reais e referências aos artefatos produzidos,
evitando respostas que escondam o modelo, o algoritmo ou as condições que originaram o
resultado. Transparência do processo não substitui validação científica: métodos, modelos
e resultados continuam sujeitos aos critérios de [docs/VALIDATION.md](docs/VALIDATION.md).

## Uso pedagógico: aula, exploração e avaliação

A mesma transparência que torna o trabalho da IA inspecionável deve servir ao ensino.
Em aula, o professor pode usar o **Modo Apresentador** para mostrar o circuito, sistema,
script, parâmetros, anotações e resultados enquanto constrói ou discute a solução. Isso
permite apresentar não só a resposta, mas o processo técnico que a produz, inclusive
artefatos criados ou modificados com auxílio de IA.

Para avaliações, os simuladores preparados para uso **offline** devem continuar funcionais
sem rede depois que seus recursos forem previamente armazenados. O professor pode então
fornecer projetos, circuitos, modelos ou scripts que o aluno abre, executa, modifica e
analisa localmente, preservando a possibilidade de inspeção e reprodução do trabalho.
Resultados e arquivos produzidos devem continuar exportáveis ou recuperáveis conforme os
contratos de projeto de cada aplicativo.

O modo offline, por si só, **não é um mecanismo de segurança de prova nem de bloqueio de
outros aplicativos**. Se futuramente houver um modo específico de avaliação controlada,
restrições adicionais devem ser especificadas e testadas separadamente. O objetivo atual
é garantir uma experiência local, determinística e independente de serviços externos,
adequada para atividades didáticas e avaliações em que essa condição seja suficiente.

A composição de aulas que reúnam texto, equações e aplicativos interativos em um só ambiente está em desenvolvimento no [EEVL Lecture](#eevl-lecture-experimental-editor-em-desenvolvimento).

## Modo Apresentador (entregue; manutenção incremental)

A extração compartilhada para EEVL Scripts e SISO foi integrada pela PR #128; as 10
etapas dessa entrega estão concluídas. O FastSim ganhou o botão do Modo do apresentador
pela PR #419. **Falta no EEVL Spice**, que ainda não tem o botão. Em 03/12/2026 o autor relatou testes
satisfatórios no Edge e Firefox, com dois monitores e ferramentas. Evidências,
escopo e limitações em [SCRIPT-STUDIO-STATUS.md](docs/SCRIPT-STUDIO-STATUS.md) e
[PRESENTER-MODE.md](docs/PRESENTER-MODE.md). Ensaios de acessibilidade e outros
navegadores podem ampliar a cobertura; não são pré-requisito retroativo para
encerrar este plano. A classificação experimental do EEVL Scripts permanece.

## EEVL Lecture (experimental; editor em desenvolvimento)

**Coautores do EEVL Lecture** — Lucas Bellinaso e Bruno Boessio Vizzotto.

O arquivo `.html` é a fonte da aula. Professor e IA poderão alternar a edição visual e a
edição direta da marcação, sem manter uma segunda cópia dos slides em JSON. O aluno
abrirá o mesmo arquivo no navegador para experimentar, responder a questões de fixação
e receber feedback. O editor e o Modo do Apresentador ficarão no Lecture. O plano
detalha questões parametrizadas e atividades ligadas a medições dos simuladores (7.5–7.6).

Proposta de um aplicativo de **autoria e apresentação de aulas interativas** de Engenharia
Elétrica em HTML (no catálogo, simplesmente "Lecture"). O professor apresentaria teoria,
equações, circuitos, códigos e simulações no mesmo ambiente; o aluno abriria depois a mesma
aula, alteraria parâmetros e reproduziria os experimentos no navegador. **Estado em 26/12/2026:** o
editor é experimental e ainda não entra no catálogo. Já existem o formato HTML nativo v1 (#599), o
editor visual (#601), os temas (#655), o motor de apresentação offline (#661), texto, equações
em LaTeX, formas e imagens (#669, #683), o recorte (#686), a importação de HTML (#709) e os
aplicativos no slide com modo compacto (#739, #748, #854, #856, #857). Também foram integrados a proteção dos scripts do professor (#954), os exercícios com algoritmo (#961) e a primeira parte da [narração por slide](docs/EEVL-LECTURE-NARRATION.md) (#965). Faltam o editor visual de
equações (L4b), FastSim e EEVL Scripts no slide (L6, L7), as sessões compartilhadas (L8) e o Modo
Apresentador dentro do Lecture (L9). O Modo Apresentador
(acima) é outra funcionalidade, que projeta e anota aplicativos já existentes. O plano do Lecture acompanha a evolução da incorporação e do formato HTML. A diretriz que orienta, desde já, os demais
desenvolvimentos está em [Composição e incorporação de aplicativos](ARCHITECTURE.md#composição-e-incorporação-de-aplicativos).

Capacidades pretendidas, sem ordem de entrega:

- **Autoria:** editor visual de apresentações interativas em HTML; slides e, opcionalmente,
  Canvas infinito com enquadramentos de apresentação; textos formatados, Markdown, LaTeX,
  imagens, vídeos, hyperlinks, desenhos e anotações manuscritas; quadros interativos
  redimensionáveis e posicionáveis livremente.
  Equações com **editor visual** (tipo MathType, alternável para LaTeX) e guardadas como LaTeX,
  de modo que pessoas e IAs editem o mesmo texto. Decisão do autor (29/12/2026): ensaiar
  primeiro a adaptação do MathLive (MIT) à CSP do EEVL (L4b.0); se inviável, reaproveitar
  seletivamente módulos MIT (avaliar também Guppy) e construir somente o restante.
  KaTeX/SVG na exibição final, LaTeX no documento e **sem relaxar a CSP**; a integração
  só será escolhida após validação ([plano, seção 7.2](docs/EEVL-LECTURE-PLAN.md#72-editor-visual-de-equações-e-princípio-textual)).
- **Ferramentas de autoria:** visualização de slides (miniaturas e organizador), **ferramenta
  Inserir simulador** (integral ou parte, nível de interação, sessão), **recorte** de imagens,
  figuras e quadros por retângulo e por forma geométrica (não destrutivo) e **temas** em camadas
  (padrão da pessoa e do professor); ver o [plano, seção 9.1](docs/EEVL-LECTURE-PLAN.md#91-ferramentas-essenciais-de-autoria-proposta).
- **Layouts de slides (implementados no editor experimental):** seis layouts básicos, galeria, áreas de
  conteúdo e troca de layout sem perda, independentes do tema ([documentação](docs/EEVL-LECTURE-LAYOUTS.md)).
  Próximos passos, sem data: áreas com tabelas e gráficos quando o editor puder inseri-los;
  temas institucionais (UFSM, DERlab, EEVL) sobre os mesmos layouts; layouts do usuário e slide mestre.
- **Aplicativos incorporados:** incorporação integral ou parcial de EEVL Spice, FastSim, EEVL
  Scripts, SISO Design, laboratórios de componentes semicondutores e demais miniaplicativos,
  atuais e futuros; mostrar somente o circuito, o gráfico, o workspace, o código ou os controles
  de um aplicativo.
- **Sessões e comunicação:** mesma sessão compartilhada entre quadros e slides; comunicação
  entre quadros, por exemplo um script que projeta um controlador, o FastSim que executa a
  simulação e outro quadro que apresenta os resultados.
- **Uso em aula e depois dela:** modos de visualização, de alteração de parâmetros e de edição
  completa; preservar as modificações feitas na aula ou restaurar as condições originais do
  professor; apresentação em tela cheia, navegação por teclado, zoom e anotações.
- **Avaliação:** exercícios interativos e critérios automáticos de verificação de resultados, para estudo formativo: dez tipos de questão (escolha, V/F, numérica, curta, associação, dissertativa, Cloze, calculadas e exercício com algoritmo no EEVL Scripts), a maioria compatível com o Moodle, imagens e LaTeX, e script do professor oculto por senha opcional ([plano, seção 7.6](docs/EEVL-LECTURE-PLAN.md#76-atividades-de-fixação-e-laboratório-proposta); issue #866).
- **Rubricas e projetos avaliáveis (proposta de 30/12/2026):** rubricas estruturadas, critérios e pesos para dissertativas, além de projetos multidisciplinares com etapas, entregas e critérios automáticos ou de revisão humana/assistida por IA. Primeira versão: aula comum com atividades avaliáveis, rubricas simples, simuladores existentes e entrega manual de artefatos no Moodle; não criar um gerenciador de projetos. Reusar o núcleo de pontuação do Lecture e a integração SCORM; distinguir nota parcial, pendente e definitiva. Dependências entre etapas, versionamento avançado e IA automática ficam para fases posteriores. Ver [plano, seção 7.6.9](docs/EEVL-LECTURE-PLAN.md#769-rubricas-e-projetos-multietapas-proposta-de-30122026).
- **Integração com Moodle (proposta de 30/12/2026):** priorizar SCORM 1.2 para notas formativas e a experiência completa da aula HTML dentro do Moodle. **Marco experimental (30/12/2026):** protótipo HTML independente validado no Moodle da UFSM, com nota automática registrada (70/100), nova tentativa sem respostas anteriores, retomada após sair do Moodle, tela cheia e validação posterior com um aluno. O exportador do Lecture e a confirmação no livro geral de notas continuam pendentes; avançar para L11j e L11k.1. Usar um contrato comum de pontuação e resultados; manter Moodle XML como exportação complementar posterior (somente equivalências verificadas, com relatório das incompatíveis). A nota calculada no cliente não é autenticada por hash. Validação no servidor para avaliações formais fica como etapa de investigação, sem exigir backend para o HTML nativo. Ver [plano, seção 7.6.8](docs/EEVL-LECTURE-PLAN.md#768-interoperabilidade-com-moodle-proposta-de-30122026).
- **Distribuição:** aulas editáveis e interativas com os recursos necessários para execução
  offline, na mesma arquitetura estática e modular do EEVL.
- **Editor de aulas em HTML (requisito):** uma aula em HTML feita antes (à mão ou por IA) poderá ser **trazida para o editor e editada** (níveis: gerada pelo Lecture, segue a convenção, HTML livre como bloco opaco); código importado não roda na origem do editor (plano, seção 7.4).
- **Narração em áudio (proposta):** a aula poderá ter áudio gravado com marcas de tempo que conduzem os slides para o aluno (plano, seção 9.1.6); sem testes ainda.
- **Migração de aulas existentes (decisão revista em 31/12/2026, P1):** planejar importação direta de `.pptx` para reduzir a barreira de adoção pelos professores, sem servidor ou IA obrigatória. Fazer prova de conceito comparando PPTX2HTML, PPTXjs, pptx-parser, pptx-renderer e alternativas permissivas; auditar licenças, dependências e segurança antes de incorporar. Converter para objetos HTML nativos editáveis, com diagnóstico de perdas e fallback por objeto; manter IA complementar. Preservar editor/motor próprios e arquivo original. Ver [plano, seção 7.3.1](docs/EEVL-LECTURE-PLAN.md#731-importação-de-powerpoint-pptx-reduzir-a-barreira-de-adoção-proposta-de-31122026) (L1c.0/L1c).
- **Destino e futuro:** o **HTML interativo** é o destino das aulas (com aplicações JavaScript
  dentro delas); não há exportação para PowerPoint/ODP ou importação de ODP planejada. Formato padrão da aula é HTML: o professor poderá baixá-lo **completo** (com simulador embutido) ou **leve** (dependências carregadas do site, para não gerar HTML grande); viabilidade com os aplicativos reais ainda a validar (plano, seção 8). **Conversor de aulas para PDF estático** nos modos slides (uma página por slide) e leitura (A4, texto corrido), com instantâneos de simulações e exportação explícita ([L10a, plano 8.4](docs/EEVL-LECTURE-PLAN.md#84-conversor-de-aulas-para-pdf-slides-e-leitura-proposta-pedido-do-autor-em-29122026)); autoria e edição de
  aulas por inteligência artificial, com as mesmas exigências de inspeção e reprodutibilidade
  da seção de IA.

Exemplos que o desenho deve poder atender: aula de conversores estáticos com circuito do Fast
Sim, equações e formas de onda no mesmo slide; aula de controle com código do EEVL Scripts,
workspace e resposta temporal; aula de eletrônica com laboratório interativo de FET no slide;
aula de sistemas elétricos de potência com diagrama unifilar e simulação de estabilidade
transitória na própria apresentação.

A [investigação técnica](docs/EEVL-LECTURE-RESEARCH.md) reúne os testes e a comparação de ferramentas.
O [plano de implementação](docs/EEVL-LECTURE-PLAN.md) adota um **motor próprio de
apresentação** em HTML, CSS e JavaScript. L0 verifica quais funções do Canvas existente
podem servir ao editor de slides. L2 reutiliza essas funções e L3 valida navegação,
foco e escala no HTML do aluno. L9 integra o Modo Apresentador existente: a primeira versão (26/12/2026) projeta o
editor ou, durante a apresentação, o slide na tela, com uma transparência de anotações por slide e, na Tela de anotações,
o próximo slide, Voltar/Avançar e as notas ([integração](docs/PRESENTER-INTEGRATION.md#slides-o-lecture)); aplicativos
incorporados nos slides aparecem na projeção pelo espelho dos iframes e dos canvas. O editor também tem o botão **Disponibilizar offline** dos outros
aplicativos (pacote `lecture` do inventário offline). O conteúdo
permanece em HTML semântico. O Reveal.js serve apenas como referência funcional.
KaTeX e CodeMirror continuam disponíveis para as funções especializadas.

Limites do planejamento: nenhum aplicativo existente é refatorado em função do Lecture, o
catálogo não muda e nenhuma tecnologia específica de incorporação é imposta. Cada etapa
futura deve partir das diretrizes de arquitetura, de consumidores reais e de testes, em PRs
pequenas, como o restante deste roadmap.

## SisoApp (em evolução desde 19/12/2026)

O autor decidiu que o SISO integrado passa a evoluir, com o original como referência de
regressão ([SISO.md](docs/SISO.md)). Entregue na primeira etapa: núcleo compartilhado no lugar
das cópias internas, arquivo JSON e link, API `window.siso`, tipo do sistema e constantes de erro,
aviso quando o erro em regime é lido antes da acomodação. Histórico das etapas e pendências:

1. **Interação direta nos gráficos:** arrastar polos e zeros do controlador no lugar das raízes
   e no Bode; clicar no lugar das raízes para escolher K. Entregue em 19/12/2026 ([SISO.md](docs/SISO.md#interação-direta-nos-gráficos-19122026)).
2. **Planta paramétrica:** parâmetros com valor nominal e faixa nos campos da planta; família
   de plantas (vértices, grade, Monte Carlo com semente) sobreposta nos gráficos e métricas de
   pior caso para projetar considerando variações paramétricas. Entregue em 19/12/2026 ([SISO.md](docs/SISO.md#planta-paramétrica-19122026)); próximos passos possíveis: busca
   do pior caso por otimização, sensibilidade das métricas a cada parâmetro e incerteza multiplicativa.
3. **Nyquist/Nichols** em gráfico separado, aberto opcionalmente. Entregue em 19/12/2026 pela PR #495 ([SISO.md](docs/SISO.md#exemplos-nyquistnichols-e-layout-19122026)).
4. **Idiomas nativos:** substituir a sobreposição de textos por i18n pt-BR/en/es. Adiado por decisão do
   autor (a sobreposição já traduz o app). As funções de transferência já são renderizadas com KaTeX local
   desde 19/12/2026 (Gp, Gf, Gc com os fatores, Gc expandido e T), com HTML simples como alternativa.
5. **Apresentador nativo** no lugar do espelhamento do iframe. Adiado por decisão do autor (o
   espelhamento atual funciona).
6. **Validação** com referências independentes (python-control) para margens, raízes e respostas. Primeira comparação entregue em 19/12/2026 ([relatório](docs/validation/siso-python-control.md)).
7. **AI Connection:** ferramenta do SISO sobre a API do aplicativo.
8. **Atraso exato na malha fechada:** o EEVL Scripts já tem atrasos internos (etapa 2: `feedback` e paralelo com
   atraso contínuo, resposta em frequência exata e simulação com memória do atraso, `core/delay-lft.js`). Falta o
   SisoApp simular degrau e distúrbios com o atraso exato em vez de Padé e o código gerado deixar de usar `pade`.
   A etapa 1 (atraso de entrada) foi entregue em 19/12/2026.

Fora do escopo por decisão do autor: simulação híbrida (planta contínua com controlador
amostrado), que fica no FastSim. Adiados: blocos de avanço/atraso e PID e saturação com
anti-windup; funções de sensibilidade, a avaliar.

## EEVL Spice (em desenvolvimento)

**EEVL Spice** é a frente de simulador de circuitos e dispositivos do EEVL. O editor
esquemático é um consumidor desse motor, não a definição do simulador. A implementação
deve continuar seguindo o [plano de incorporação MIT e SPICE](docs/ANALOG-SPICE-PLAN.md),
com auditoria, validação independente, reutilização de infraestrutura e importação
controlada de modelos. O suporte atual é parcial e evolutivo; não classificar esta
frente como concluída ou avançada e não alegar compatibilidade SPICE integral.

A arquitetura deve permitir que o mesmo circuito seja executado sem UI e chamado
diretamente pelo EEVL Scripts. Essa API programável deve permitir variar parâmetros,
executar ponto de operação, varreduras e análises suportadas, processar sinais e
resultados, ajustar parâmetros e usar otimização/execução em lote conforme os contratos
efetivamente disponíveis.

Uma finalidade estratégica do EEVL Spice é **caracterizar dispositivos para gerar
modelos reduzidos do FastSim**. Para IGBTs e MOSFETs com seus diodos, planejar ensaios
reproduzíveis sobre as variáveis relevantes do modelo suportado — por exemplo corrente,
tensão, temperatura de junção e parâmetros de acionamento quando representados — para
extrair comportamento de condução e energias/perdas de comutação. A representação
reduzida pode usar equações simples e/ou tabelas interpoladas, mas deve registrar
unidades, origem, domínio de validade, método de ajuste e erro de validação.

O pipeline desejado é:

`modelo SPICE → EEVL Spice → caracterização/ajuste no EEVL Scripts → modelo reduzido → FastSim`

Antes de publicar um modelo reduzido, comparar suas grandezas de interesse contra o
EEVL Spice no domínio declarado e rejeitar extrapolações silenciosas. Essa redução de
ordem não torna FastSim um simulador SPICE e não implica que o modelo detalhado esteja
cientificamente validado fora das referências e faixas documentadas.

Exportação dos blocos comportamentais por dialeto (API pronta; ngspice verificado em ponto de operação e, para Gain/Product/Math Function, em AC de pequenos sinais, LTspice/PSpice/Xyce pendentes de execução, opção no editor pendente): [SPICE-DIALECTS.md](docs/SPICE-DIALECTS.md).

Portas lógicas suavizadas (`vs`), bloco Delay (aproximação racional de e^{-sT}) e exemplos de latch SR e flip-flop D já rodam no EEVL Spice como aproximação analógica; lógica por eventos (atrasos de transporte, setup/hold, metaestabilidade) continua dependendo do motor híbrido/eventos acima: [VISUAL-EDITOR.md](docs/VISUAL-EDITOR.md#latches-e-flip-flops-por-portas-suavizadas).

Blocos Latch (SR, D) e Flip-flop (D, JK, T; bordas; PRE/CLR) na paleta Logic do EEVL Spice (instância `X` + `.subckt` gerado, mesma aproximação analógica; ngspice-41 verificado); FastSim já possui SR latch com eventos; ampliação para flip-flops com clock proposta no [plano de blocos de controle](docs/FASTSIM-CONTROL-BLOCKS-PLAN.md).

## FastSim (em desenvolvimento)

**Próximos blocos de controle (proposta):** [plano C1–C4](docs/FASTSIM-CONTROL-BLOCKS-PLAN.md), na ordem Timer lógico sem buffer, Triggered Sample and Hold, ampliação do latch para flip-flops com clock e Lookup Table 2D no mesmo componente LUT, reutilizando interp2. Preservar modelos existentes e validar eventos dentro do passo; cada grupo em PR separada. Nenhuma funcionalidade nova é declarada pronta por este plano.

**Diretriz geral da biblioteca de controle:** [domínios, taxas e execução](docs/FAST-SIM.md#diretriz-geral-da-biblioteca-de-controle-domínios-taxas-e-execução-evolução-planejada). Preferir herança automática para álgebra pura, opção contínuo/discreto com taxa definida ou herdada quando pertinente e fronteiras temporais explícitas. Evoluir a compilação/agenda para evitar avaliações redundantes quando a equivalência for comprovada, com validação e benchmarks em PRs próprias.

FastSim é o motor rápido de simulação de sistemas do EEVL. Seu escopo inclui sinais e
controle e também domínios físicos, inclusive **sistemas elétricos**, eletrônica de
potência em nível de sistema, máquinas elétricas, mecânica e térmica. Os modelos de
semicondutores devem ser apropriados à escala do sistema. O FastSim pode usar métodos
implícitos quando necessário; a eletrônica fina baseada em modelos e análises SPICE
continua sendo especialização do EEVL Spice por nível de modelagem e finalidade.

Componentes devem manter identidade única e oferecer modos/configurações no Inspector
em vez de multiplicar variantes na paleta. Uma única **Fonte de tensão**, por exemplo,
escolhe sua forma de onda como propriedade; ao selecionar senoide, amplitude, frequência,
fase e demais parâmetros pertinentes aparecem no Inspector. Parâmetros elegíveis podem
ser marcados individualmente como **Controle externo**, criando entradas de sinal somente
para os parâmetros selecionados. Esse comportamento é específico do **FastSim**; o EEVL Spice
deve manter uma interface mais simples e não adotar automaticamente a mesma externalização
de parâmetros por portas de sinal.

O EEVL Scripts já chama o FastSim por `simulate()` (#540), sem automação da interface
gráfica. Essa integração deve permitir carregar/criar um modelo, alterar parâmetros,
executar simulações e recuperar sinais/medidas para varreduras, projeto e otimização de
controladores, tolerâncias, Monte Carlo, estudos de eficiência e robustez. Simulações
independentes poderão usar `parfor` quando houver benefício medido e limites explícitos
de recursos.

Modelos reduzidos gerados a partir do EEVL Spice devem poder entrar no FastSim como
componentes versionados, com domínio de validade e proveniência. Para semicondutores,
priorizar grandezas úteis à simulação de sistema, como perdas de condução, perdas por
comutação, comportamento do diodo e dependência térmica, sem importar para o FastSim
toda a complexidade numérica do modelo SPICE.

## Ecossistema único e workspaces especializados

O **EEVL é a plataforma comum**. EEVL Scripts, FastSim, EEVL Spice, SisoApp, MRAC Design
e os demais laboratórios/aplicativos não devem evoluir como ecossistemas paralelos. Cada um
é um workspace ou aplicação especializada que consome as partes pertinentes da mesma
infraestrutura EEVL. Isso não exige uma interface única nem um formato matemático único:
o esquemático eletrônico, o diagrama multidomínio, o editor de scripts e as interfaces
especializadas de projeto de controle podem permanecer adequados à tarefa.

A infraestrutura compartilhada deve abranger, conforme houver consumidores reais e contratos
compatíveis: projetos e arquivos, sessões, preferências, internacionalização e temas, Workers
e execução, matemática reutilizável, gráficos/resultados, Presenter Mode e anotações, AI
Connection, transporte de arquivos, validação/proveniência e suporte offline. Editores,
componentes e símbolos também devem ser compartilhados quando a semântica for comum, sem
forçar SisoApp, MRAC Design ou outros laboratórios a adotar uma metáfora visual inadequada.

O uso offline deve seguir a mesma arquitetura modular. Cada workspace/aplicativo declara seus
recursos obrigatórios e opcionais; dependências comuns são armazenadas uma vez. A ação simples
continua sendo **Disponibilizar este aplicativo/workspace offline**, enquanto uma interface
avançada pode permitir selecionar vários workspaces, exemplos, documentação ou bibliotecas e
mostrar o tamanho estimado. Projetos do usuário não devem depender apenas do cache da PWA.

Para tornar esse grafo realmente seletivo, a infraestrutura compartilhada deve favorecer
**módulos menores e coesos**, separados por responsabilidade e consumo independente real.
Um workspace deve importar somente os módulos que utiliza, permitindo que o inventário offline
siga esses imports e exclua os demais. Evitar tanto arquivos ou diretórios monolíticos que
arrastem funcionalidades não usadas quanto fragmentação artificial em arquivos mínimos sem
fronteira semântica. A unidade de divisão deve ser uma capacidade reutilizável — por exemplo,
abas, gráficos, álgebra linear, FFT, ODE, otimização ou interpolação — e não cada operação
elementar isolada.

### EEVL Desktop

O [plano do EEVL Desktop](docs/EEVL-DESKTOP-PLAN.md) complementa o portal web e a PWA com um Launcher Electron (MIT) multiplataforma, catálogo híbrido, instalação modular de aplicativos realmente offline, instalador completo para laboratórios universitários e integração opcional com agentes de IA via MCP, reutilizando AI Connection. FastSim é o piloto; os demais aplicativos prioritários entram após verificação de suas dependências e fluxos. A distribuição desktop não altera algoritmos, maturidade do catálogo, nem exige Node ou instalação para usar a web. O funcionamento offline deve ser demonstrado com instalação limpa e rede bloqueada, sem depender do cache. Estado em 01/01/2027: as etapas D1 a D9 estão implementadas (PRs #1073 a #1093, reunidas com o plano na PR de integração #1095) e testadas no CI em Windows e Linux, x64 e ARM64. Isso não é prontidão operacional: o piloto institucional (instalação num laboratório, projetor, atualização pela rede da universidade) e a primeira release assinada com a chave institucional ainda estão pendentes. Também ficam para depois o empacotamento do EEVL Spice (D5) e, no chat de IA, a pasta autorizada e a edição do conteúdo dos outros aplicativos além do FastSim (D8). macOS está fora do escopo: no Mac, o EEVL é a PWA.

### Editor visual compartilhado e figuras publicáveis

Convergir EEVL Spice e FastSim para o mesmo núcleo de editor/Canvas, preservando a
semântica própria de cada motor por adaptadores. O comportamento de edição deve ser
idêntico nos dois workspaces, de modo que o usuário aprenda uma única linguagem de
seleção, conexão, navegação, alinhamento, cópia e organização do diagrama.

Evoluir o editor também como ferramenta de desenho técnico e publicação: exportar
**seleção** ou **todo o desenho** em SVG vetorial; oferecer página/régua e presets como
IEEE single column, IEEE double column e formatos adicionais; permitir escala global
de componentes e fontes (pequeno, normal, grande e personalizado) com override por
objeto; e manter variantes gráficas do mesmo componente no Inspector, sem duplicar
sua identidade na paleta. Exemplos incluem resistor em zigzag ou retângulo, ganho em
triângulo ou retângulo e estilos alternativos para medidores de corrente e tensão.

A biblioteca conceitual compartilhada de componentes, blocos matemáticos/lógicos,
instrumentos e widgets está especificada em [docs/SHARED-COMPONENTS.md](docs/SHARED-COMPONENTS.md).
Ela deve preservar o mesmo símbolo e interação quando o conceito for comum, usando adaptadores
distintos para portas elétricas no EEVL Spice e sinais tipados no FastSim.

Widgets de comando (sources), widgets de visualização (sinks) e scopes devem poder ser
colocados no próprio Canvas do circuito/sistema; não criar um Canvas supervisório
separado. A página e os estilos de publicação afetam apenas a representação gráfica,
nunca a matemática ou os resultados da simulação. O conjunto de desenho complementar
deve permanecer enxuto e reutilizar as ferramentas do Presenter Mode (Pointer, Pen,
Highlight, Line, Arrow, Box, Circle e Text), ampliadas no editor com estilos de linha
e seta, preenchimento/transparência e ordem visual; boxes podem ficar atrás dos
componentes para demarcar regiões. As opções gerais do editor, no canto superior
direito seguindo o padrão do EEVL Scripts, também devem permitir configurar a aparência
das conexões. O padrão usa cor para distinguir portas/domínios e tipos de sinal. A linha
grossa indica multiplicidade apenas onde ela existe: portas elétricas podem agrupar
múltiplas linhas e sinais podem carregar múltiplos valores; portas mecânicas e térmicas
são sempre unitárias e permanecem finas. Estilos de linha adicionais permanecem
opcionais e configuráveis para personalização, daltonismo ou impressão monocromática.

#### Evolução planejada do roteamento automático

A base por domínio (#1008) e o candidato de série/paralelo (#1021) já foram
integrados. A próxima evolução inclui as entregas independentes abaixo, sem
alterar os tetos aprovados. A especificação de posicionamento e os critérios de
aceitação estão em [Editor visual — posicionamento hierárquico por domínio](docs/VISUAL-EDITOR.md#posicionamento-hierárquico-por-domínio-proposta).

- [ ] Acabamento dos esquemas: pontas órfãs, ramificações, labels redundantes e
  regressões de conectividade/edição pendentes da #1021.
- [ ] Posicionamento hierárquico: regiões SEP declaradas, eletrônica de potência
  e mecânica, térmica e mecânica, controle e, na faixa inferior, widgets
  (controles à esquerda, resultados à direita). Preservar associações SEP; compactar faixas ausentes;
  aproximar conversores, máquinas e interfaces térmicas dos respectivos domínios.
  Uma segunda tentativa experimental desloca faixas conectadas pelos pinos físicos, sob as mesmas guardas; integração SEP e refinamento por componente ainda pendentes.
  Finalizar widgets/medidores/rótulos por último.
- [ ] Barramentos, referências e retornos comuns (plano em etapas: [docs/BARRAMENTOS-PLANO.md](docs/BARRAMENTOS-PLANO.md)).
- [ ] Associação série/paralelo recursiva e filtros LC/LCL.
- [ ] Refinamento de inversores, retificadores e sistemas trifásicos.
- [ ] Fluxo esquerdo-direito de sinais e realimentações.
- [ ] Validação visual, determinismo, desempenho e escalabilidade (comparação
  antes/depois por etapa, além do conjunto final).

### Widgets do Canvas compartilhado

**P1 · Infraestrutura geral do EEVL.** O Canvas compartilhado oferece os widgets de comando e visualização descritos na seção 3.5 de [Componentes compartilhados](docs/SHARED-COMPONENTS.md). A proposta é centralizar desenho, posicionamento, edição de propriedades, interação por mouse, toque e teclado e configuração persistente. Cada aplicativo conecta os valores e eventos do widget ao seu próprio modelo por um adaptador.

**Critério de reutilização.** Exercitar o mesmo controle e mostrador com dados de teste no Canvas sem carregar um motor de simulação. Reutilizar esses componentes no FastSim sem duplicar desenho ou tratamento de interação.

**Primeira integração proposta — FastSim.** O adaptador traduz comandos em sinais tipados e encaminha amostras para os instrumentos. O escopo visual deve aproveitar a aquisição do `probe` existente. No EEVL Spice, uma futura integração usará adaptadores elétricos explícitos para comandos e sondas para leitura.

1. **Comandos.** Começar com controle deslizante, entrada numérica, chave e botão momentâneo. No FastSim, cada widget de comando fornece um sinal tipado para uma entrada compatível, inclusive uma porta de Controle externo. Definir valor inicial, unidade, limites e passo quando aplicáveis. Distinguir o estado mantido da chave dos eventos de pressionar e soltar o botão.
2. **Visualização.** Começar com mostrador numérico, LED e escopo temporal. Consumir sinais sem alterar o passo do solver. Atualizar a tela em cadência independente e preservar os dados usados na análise.
3. **Interação e reprodução.** Distinguir arrastar o componente de operar o controle. Registrar alterações com o instante efetivo da simulação. Salvar configuração, conexões e valores iniciais no `.evlm`. Permitir repetir a sequência por Scripts sem exigir o Canvas. Definir o comportamento ao pausar, reiniciar e abrir um modelo anterior.
4. **Expansão.** Após validar o primeiro conjunto, avaliar botão giratório, seletor, controle XY, medidor analógico, barra e escopo XY.

**Ensaio de aceitação proposto.** Ligar um controle deslizante a um ganho 2 e a saída a um mostrador e um escopo. Mudar a entrada de 1 para 3 e conferir a saída de 2 para 6 no instante registrado. Reabrir o arquivo e reproduzir a sequência por `simulate()`. Comparar os sinais com e sem visualização. Testar também chave e LED, toque, teclado, limites inválidos e rejeição de conexão incompatível.

## Biblioteca compartilhada de componentes

EEVL Spice e FastSim devem compartilhar uma biblioteca conceitual e visual de componentes
nas regiões em que seus domínios se sobrepõem. Um resistor, capacitor, diodo, MOSFET, IGBT,
transformador ou outro elemento físico comum deve ter, sempre que a semântica for equivalente,
a mesma identidade, símbolo, nomenclatura, categoria, designador e convenções de interação.
Os menus de componentes elétricos/eletrônicos dos dois editores devem permanecer muito
semelhantes, preferencialmente derivados de metadados compartilhados em vez de listas
independentes que possam divergir.

Os catálogos, porém, não têm relação de subconjunto simples. **FastSim tem escopo mais amplo**
e deve incluir componentes de sinais e controle, sistemas elétricos, eletrônica de potência,
máquinas elétricas, mecânica, térmica e outros domínios que não pertencem ao foco do EEVL
Spice. **EEVL Spice tem maior profundidade nos componentes eletrônicos**, com níveis de modelo,
parâmetros, `.model`, `.subckt` e modelos de fabricantes conforme o suporte real. Para o mesmo
semicondutor, FastSim pode oferecer menos níveis, orientados à escala de sistema, inclusive
modelos reduzidos de perdas gerados a partir da caracterização no EEVL Spice.

Primeiros componentes da biblioteca entregues nos dois editores: o **voltímetro** e o **amperímetro**
únicos com tipos de desenho no Inspector (`assets/js/editor/meter-symbols.js`); a próxima etapa é a
detecção automática da saída do amperímetro nas fontes controladas por corrente.

A especialização deve ficar principalmente nos **níveis de modelo e adaptadores por motor**,
e não em cópias independentes do mesmo componente. Quando portas ou parâmetros precisarem
diferir por causa da abstração matemática, a diferença deve ser explícita e documentada.
Conversão entre motores deve mapear níveis compatíveis e avisar quando não houver equivalente;
nunca assumir equivalência silenciosa. Modelos reduzidos Spice → FastSim devem preservar a
identidade do componente e a proveniência do modelo detalhado que originou a redução.

## Integração EEVL Scripts ↔ motores

O EEVL Scripts é a camada programável de experimentação do EEVL. A integração com
EEVL Spice e FastSim deve ocorrer pelas APIs puras dos motores/Workers, e **não** por
cliques, DOM ou controle remoto dos editores. O mesmo arquivo ou modelo deve poder ser
simulado pela interface gráfica ou por script usando o mesmo motor matemático.
Para o FastSim isso já vale com `simulate()` no EEVL Scripts (#540); para o EEVL Spice ainda não.

Buscar uma convenção de alto nível consistente — carregar modelo, consultar/alterar
parâmetros, simular e acessar resultados — sem esconder capacidades específicas de cada
motor. Essa camada deve servir a estudos paramétricos, otimização, identificação,
geração de modelos reduzidos, comparação entre modelos e automação reprodutível.

## Dependências e riscos

- IndexedDB e permissões podem ser negados ou apagados pelo navegador; usar recuperação
  e exportação explícitas, sem assumir persistência. Testar versões e arquivos inválidos.
- O inventário offline cobre referências estáticas e as declaradas, não garante todas
  as dependências dinâmicas; testar o aplicativo completo sem rede.
- Pool, cancelamento, limites de memória e segurança de execução dependem dos protocolos
  dos workers e de um contrato de tarefas; não confundir cancelamento com interrupção
  segura do estado matemático.
- Interfaces de modelos e convenções numéricas precisam ser acordadas antes de sintaxe,
  netlist, símbolos ou persistência genéricos. Definir versões e migrações antes de
  compartilhar arquivos; layouts gráficos não alteram a matemática.
- EEVL Spice e FastSim têm especializações diferentes, embora possam compartilhar métodos
  numéricos, solvers e infraestrutura. Não forçar equivalência entre modelos nem converter
  automaticamente representações sem declarar hipóteses, domínio de validade, unidades,
  proveniência e erro de validação.
- Modelos reduzidos de perdas gerados a partir de caracterização SPICE podem extrapolar mal;
  o FastSim deve detectar ou sinalizar uso fora da faixa validada e preservar a referência
  ao modelo/dados usados na extração.
- A proposta de modelagem em [docs/MODELING-LANGUAGE.md](docs/MODELING-LANGUAGE.md) e
  [docs/NETLIST-GENERALIZADA.md](docs/NETLIST-GENERALIZADA.md) deve permanecer alinhada ao front-end textual
  experimental do FastSim, integrado pela PR #190. A linguagem acausal geral segue futura. Nada disso autoriza
  executar código arbitrário do usuário.

Continuidade dos medidores, fontes controladas por sinal e demais etapas: [docs/METERS-CONTROLLED-SOURCES-HANDOFF.md](docs/METERS-CONTROLLED-SOURCES-HANDOFF.md).
