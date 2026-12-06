# Roadmap do EEVL

Planejamento incremental; estado revisto em 03/12/2026. Para contratos implementados consulte
[ARCHITECTURE.md](ARCHITECTURE.md) e [docs/API.md](docs/API.md). Propostas não são
funcionalidades prontas. Não criar módulos vazios nem implementar infraestrutura sem
consumidor ou testes. A [PR #27](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/27)
atualiza a proposta de linguagem em [docs/MODELING-LANGUAGE.md](docs/MODELING-LANGUAGE.md) e
[docs/NETLIST-GENERALIZADA.md](docs/NETLIST-GENERALIZADA.md); ainda é proposta, em revisão, e
[docs/LANGUAGE.md](docs/LANGUAGE.md) aponta para ela.

## Estado verificado

| Área | Disponível ou parcial | Pendente |
|---|---|---|
| Aplicativos e PWA | 18 aplicativos; cache sob demanda e botão offline por aplicativo | Validar caminhos dinâmicos e limites de armazenamento por aplicativo |
| Matemática | Matrizes, complexos, FFT/Bluestein, filtros, interpolação 1D/2D, quantização, solvers, ODE45 (Dormand–Prince 5(4)), ODE23 (Bogacki–Shampine 3(2)), otimização BFGS e ajuste de curvas; veja a API | Detecção/localização de eventos e integração híbrida; outras funções conforme casos concretos |
| Cálculo em segundo plano | Piloto de fila/cancelamento/prazo compartilhado em RC/RL/RLC; Workers específicos em outros apps | Adoção incremental e pool somente com cargas independentes comprovadas |
| Arquivos | JSON e recuperação local na busca de mínimo e no fotovoltaico; o fotovoltaico tem Novo e recentes; o Script Studio experimental tem abas, sessão IndexedDB, abrir/salvar arquivos e pasta para leitura/gravação de dados | Adoção de projetos e pastas em outros aplicativos, formatos/migrações compartilhados e ZIP/múltiplos arquivos conforme necessidade |
| Interface | Idiomas, temas, KaTeX, gráficos e componentes pontualmente compartilhados | Extrair controles repetidos de maneira gradual |
| Modelos e linguagem | Modelos puros em vários apps; o Script Studio experimental implementa parser/AST, tradutor, runtime, depuração e funções matemáticas próprias; parsers de campos no SISO | Contrato compartilhado de modelos, netlists e motor genérico de simulação; a proposta de [LANGUAGE.md](docs/LANGUAGE.md) não é executável |

## Ordem e divisão em pequenas PRs

1. **Arquivos e projetos:** JSON e recuperação explícita já existem na busca de mínimo e no fotovoltaico; recentes/permissões no fotovoltaico e abas/sessão/arquivos/pasta de dados no Script Studio experimental. Avaliar adoção por outros apps e formatos/migrações compartilhados; ZIP e múltiplos arquivos continuam opções futuras, com testes. Evitar perda de dados e documentar
   que downloads não confirmam gravação. Não exigir pasta nem enviar dados ao GitHub.
2. **Workers:** inventário e piloto RC/RL/RLC implementados, com fila limitada,
   cancelamento, prazo e contrato de progresso/transferências. Próxima adoção:
   AI Connection/MRAC e magnetostática, preservando seus adaptadores. Avaliar pool
   somente com cargas independentes e medições; `parfor` experimental do Studio usa dois auxiliares por padrão
   e aceita quantidade por laço em um subconjunto independente, preservando for e integração sequenciais.
   Expandir apenas com análise e regressão; ver [SCRIPT-PARFOR.md](docs/SCRIPT-PARFOR.md).
   Ver [WORKER-EXECUTION.md](docs/WORKER-EXECUTION.md).
3. **Interface:** extrair controles de arquivos e progresso após validação do piloto;
   gradualmente campos numéricos, tabelas e gráficos comuns, com idiomas e temas.
4. **Benchmarks:** medições reproduzíveis de matrizes, integração, sistemas lineares,
   FFT e simulação; comparar precisão e desempenho com NumPy/SciPy e Numba quando
   possível. TypedArrays, reutilização de memória e workers conforme evidência;
   WebAssembly e WebGPU apenas para gargalos demonstrados e precisão adequada.
   O [piloto real EEVL / spice-ts](docs/validation/spice-lu-benchmark.md) exercitou
   o runner compartilhado em Node/Chromium, com solução conhecida, fases e
   dados brutos; não migrou consumidores nem encerrou as auditorias gerais.
   Na integração posterior, o [solver CSC MIT](docs/SPARSE-LINEAR.md) ganhou
   API compartilhada explícita e benchmark da interface publicada; parser,
   dispositivos e análises SPICE continuam pendentes de auditoria/incorporação.
   Etapa seguinte entregue: [fundação RLCVI/DC](docs/LINEAR-SPICE.md), parser
   numérico limitado, G/C/b e Worker compartilhado. Parser completo/BSIM4 e
   fontes com ruído têm bloqueios/pendências explícitos; AC, transientes e
   dispositivos não lineares continuam planejados.
5. **Matemática:** ODE45 e ODE23 já existem no core e no runtime do Studio; avaliar detecção/localização de eventos e sistemas híbridos. Avaliar lookup tables, Jacobianas,
   transformações de coordenadas, quatérnions, Clarke/Park/Fortescue, por unidade e
   matrizes esparsas conforme aplicações reais. Documentar convenções e usar referências
   independentes; comparar contratos antes de extrair funções legadas do SISO.
6. **Modelos:** propor contrato independente do DOM para portas direcionais e físicas
   acausais, parâmetros, estados, unidades, dimensões, referenciais, eventos, versões e
   testes; validar com modelos existentes antes de criar registro ou motor universal.
7. **Diagramas:** especificar layout interno, símbolo externo e layout de instância;
   distinguir conexões de sinais e físicas, tipos, sistemas trifásicos, junções e temas.
   Protótipos pequenos primeiro, sem editor universal imediato.
8. **Visualização 3D:** gráficos 3-D SVG já existem no Script Studio; continua futura a visualização de modelos físicos GLB/glTF, independente do modelo e da linguagem. Avaliar referenciais, quatérnions e sincronização; CesiumJS apenas para uso georreferenciado concreto.
9. **Linguagem:** o Script Studio experimental já possui lexer/parser/AST, tradutor para execução em Worker, modos Run/Fast Run, Function Registry, ajuda, editor CodeMirror, arquivos, diagnósticos, figuras 2-D/3-D e depuração. Continua experimental e disponível no catálogo, com preparo offline sob demanda. Consulte [docs/SCRIPT-GRAMMAR.md](docs/SCRIPT-GRAMMAR.md) para sintaxe implementada, [docs/SCRIPT-RUNTIME.md](docs/SCRIPT-RUNTIME.md) para funções e evidências e [docs/SCRIPT-EXECUTION.md](docs/SCRIPT-EXECUTION.md) para editor/execução e pendências. Não confundir esse subconjunto com MATLAB/Octave completo nem com a proposta de netlist/modelagem em [docs/LANGUAGE.md](docs/LANGUAGE.md). Pendências e verificações de navegador devem permanecer descritas nos documentos de estado do Studio, evitando duplicar aqui inventários que envelhecem rapidamente.
10. **Motor e editor:** somente após contratos e consumidores comprovados; não prometer
    DAE universal a partir de solvers específicos. Proposta do editor:
    [docs/VISUAL-EDITOR.md](docs/VISUAL-EDITOR.md).
11. **IA:** documentação, skills, APIs e validação determinística primeiro. Integrações
    futuras não podem exigir IA nem expor credenciais no repositório.

## Modo Apresentador (entregue; manutenção incremental)

A extração compartilhada para Studio e SISO foi integrada pela PR #128; as 10
etapas dessa entrega estão concluídas. Em 03/12/2026 o autor relatou testes
satisfatórios no Edge e Firefox, com dois monitores e ferramentas. Evidências,
escopo e limitações em [SCRIPT-STUDIO-STATUS.md](docs/SCRIPT-STUDIO-STATUS.md) e
[PRESENTER-MODE.md](docs/PRESENTER-MODE.md). Ensaios de acessibilidade e outros
navegadores podem ampliar a cobertura; não são pré-requisito retroativo para
encerrar este plano. A classificação experimental do Studio permanece.

## Primeiro simulador analógico (planejado)

Priorizar o [plano de incorporação MIT e SPICE](docs/ANALOG-SPICE-PLAN.md),
com auditoria e benchmarks comparativos matemáticos e gráficos, reutilização gráfica e importação de modelos por pasta.
Esta frente não implica motor universal nem compatibilidade SPICE integral.

O motor em desenvolvimento já inclui um recorte BJT Gummel–Poon nível 1 para ponto de operação e varredura DC; equações, limites e resultados da comparação estão em [GUMMEL-POON.md](docs/GUMMEL-POON.md). Esse avanço parcial não encerra a auditoria SPICE nem torna o simulador completo.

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
- A proposta atualizada da PR #27 deve ser revista contra a PR #190 (front-end textual) antes
  de incorporar. Nada disso autoriza executar código arbitrário do usuário.
