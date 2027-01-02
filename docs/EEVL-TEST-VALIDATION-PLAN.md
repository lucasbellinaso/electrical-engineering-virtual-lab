# EEVL — campanha de testes de integração, precisão e desempenho

**Plano (02/01/2027), não resultados.** Base consultada: `d78606a785cd2a4394cfa81fac9f26b02d4f5bd0` da `main`. Complementa [VALIDATION.md](VALIDATION.md), que permanece a referência normativa de evidências, e o [ROADMAP](../ROADMAP.md). A campanha sucede às integrações Desktop (#1095), controle do FastSim (#1096/#1097) e subsistemas condicionados (#1098/#1099). Não reabre automaticamente entregas validadas; procura lacunas, regressões de integração e evidências reproduzíveis que ainda faltam.

**Decisão do autor:** somente ensaios de software, verificação analítica e comparação com referências/simuladores de código aberto. Não usar equipamentos físicos, ensaios de bancada, CHIL/HIL, medições experimentais, projetores reais ou instalações em laboratório físico como requisitos. Windows/Linux podem ser testados em runners/VMs; dispositivos e monitores podem ser representados por emulação/software. Não depender de simuladores proprietários, licenças pagas, conta de IA ou serviço externo de produção. A eventual falta de uma referência aberta equivalente é uma limitação a registrar, não motivo para fabricar equivalência.

## 1. Inventário primeiro: preservar o que já foi validado

Na etapa V0, **antes de escrever um teste novo**, cruzar o índice de [VALIDATION.md](VALIDATION.md), os relatórios em `docs/validation/`, os scripts e fixtures existentes, os contratos de [API.md](API.md), as PRs integradas e logs CI no SHA efetivo. Registrar a evidência atual com versão, escopo e tolerância; buscar lacunas por combinação de caso, domínio, método e ambiente. Não duplicar suites, reproduzir relatórios por obrigação ou ignorar resultados negativos históricos. Reexecutar regressões por mudança de dependência, integração recente ou necessidade de estabelecer baseline atual.

| Frente | Exemplos de evidência existente (escopo restrito) | Lacuna candidata — confirmar na V0 |
|---|---|---|
| Biblioteca matemática | RC/RL/RLC, nodal DC/AC, ODE, raízes/solvers, matrizes e benchmarks; [VALIDATION](VALIDATION.md), [API](API.md) | Composição de rotinas e divergência entre backends; não repetir casos unitários sem razão |
| FastSim | [Auditoria #543](validation/fastsim-auditoria-543.md) com transformador k=1, IGBT, parasitas e medição; SCR RL/retificador de 12 pulsos com evidência parcial; [FAST-SIM](FAST-SIM.md) com regressões por componente | Casos completos de conversores com comutação, malha fechada, energia e referência independente; não extrapolar os ensaios existentes |
| Controle FastSim | Testes C1–C7, domínio automático, integração #1096/#1097; `tests/fastsim-enable.test.mjs` e `tests/fastsim-trigger.test.mjs` (#1098/#1099) | Composições temporais com múltiplas taxas, gates aninhados e casos de fronteira; C8b tem limitações na primeira entrega |
| SEP | [IEEE 33 barras](SEP-IEEE33.md): 33 cenários contra sweep radial independente; demais casos e testes de fluxo/ABC/012/RMS existentes | Comparação com MATPOWER/pandapower ou outra referência aberta de semântica compatível; foco dinâmico e faltas além do que a V0 confirmar |
| EEVL Spice | [VALIDATION](VALIDATION.md): Xyce/ngspice, circuitos lineares, Gummel–Poon DC, Zener, fontes comportamentais, LAPLACE, modelos/subcircuitos selecionados; resultados positivos e divergências registrados | Executar somente os casos abertos do [roteiro Spice](validation/spice-cross-check-plan.md) com referências abertas e ampliar cobertura onde houver lacuna comprovada; não repetir a campanha inteira |
| SisoApp | [python-control, 11 casos](validation/siso-python-control.md): margens, polos, degraus; escopo e tolerâncias documentados | Distúrbios, famílias paramétricas, lugar das raízes e atraso exato quando suportado |
| Scripts | Fixtures Octave, testes de parser/runtime, matemática, figures, Worker, parfor e simulate; [estado Scripts](SCRIPT-STUDIO-STATUS.md) | Estudos completos que comparem serial/parfor, Canvas/API e preservação de parâmetros/resultados; não confundir sintaxe com validação científica |
| Canvas | Regeneração, paridade, proteção de nomes, topologia CC-CC e métricas das PRs #1036–#1057; barramentos em desenvolvimento (#1060/#1067) | Regressões nos modelos novos/compostos, com comparação por terminal; não exigir perfil experimental em produção |
| Desktop | D1–D9 integradas (#1095): CI Linux/Windows x64/ARM64, execução sem rede, instalação, atualizações e testes com provedores simulados; [plano Desktop](EEVL-DESKTOP-PLAN.md) e [D9](EEVL-DESKTOP-D9.md) | Teste de release simulada com chave de teste e fluxo completo aplicação/arquivos/IA após as integrações; não exigir intervenção física ou credenciais reais |
| Lecture | [SCORM L11k.1](EEVL-LECTURE-SCORM.md): Moodle 4.5.17+ instalado para teste, Chrome, LMS simulado e fluxo do editor; PDF, apps embutidos, questões e CSP têm regressões | Aula ponta a ponta com motores e persistência; validar mudanças de versão e limites da nota formativa, somente software |

Inventário proposto com uma linha por caso: id; requisito/contrato; implementação/commit; referência e versão; teste/fixture/relatório existente; método e tolerância; escopo; evidência positiva/negativa; cobertura atual; lacuna; prioridade; próxima ação (`reusar`, `reexecutar`, `ampliar`, `novo`, `adiar`); justificativa. A V0 deve também identificar lacunas **não** listadas acima e retirar as já cobertas. Uma funcionalidade implementada, uma suíte verde ou um teste por regressão não é automaticamente validação numérica independente.

## 2. Etapas e dependências (PRs pequenas)

| Etapa | Prioridade | Entrega | Aceite |
|---|---|---|---|
| V0 | P0 | Inventário e baseline | Matriz rastreável, lacunas justificadas, comandos disponíveis e resultado da suite efetivamente executada/CI |
| V1 | P0 | Integração temporal do FastSim | Contratos de C1–C8 disponíveis, multi-rate, eventos e submodelos combinados, sem perda/duplicação de eventos suportados |
| V2 | P0/P1 | Fluxos integrados de software e persistência | Mesmos modelos do Canvas, EVLM, runner, Scripts, Lecture e Desktop; preservação de arquivos e saídas; falhas recuperáveis |
| V3 | P1 | Campanha numérica FastSim (conversores primeiro) | Soluções analíticas/referência aberta, convergência, energia, formas de onda e casos de fronteira |
| V4 | P1 | SEP | Fluxo, faltas e dinâmica RMS/EMT nas partes comparáveis, com referência e resíduos independentes |
| V5 | P1/P2 | Spice, Scripts e SISO | Somente lacunas da V0; comparações abertas e, quando disponível, fluxo de modelos reduzidos |
| V6 | P1/P2 | Desempenho, escala e backends | Baseline e comparações de tempo/memória na mesma precisão, com dados brutos e sem afrouxar critérios |
| V7 | P1 | Consolidação e regressão | Índice de relatórios, cobertura e limitações, critérios de release de software, sem alegações além da evidência |

V1 e V2 podem avançar após V0 em paralelo com V3; V4/V5 servem a domínios distintos. V6 mede casos já corretos. V7 consolida, não oculta falhas. Cada grupo pode ser subdividido por caso/consumidor em PR própria. Não incluir implementação de componentes novos na PR de testes; se surgir defeito, registrar reprodução mínima, severidade e referência e corrigir em PR própria com regressão, sem mudar silenciosamente o modelo ou a tolerância. PRs de estudo não precisam modificar produção. O plano #1055 (controle) e #1035 (Canvas) continuam responsáveis pelas implementações ainda pendentes.

## 3. V1 — Integração temporal do FastSim

Reusar fixtures e testes C1–C8. Foco no que os testes isolados não demonstram:

- Cadeia Timer → detector → contador → FSM → chave física simulada; oráculo analítico de instantes e estados. Pulsos menores que dt e duas ou mais bordas em um dt com origem rastreável, eventos coincidentes, reset, saturação, wrap perto do limite seguro, cancelação bidirecional, prioridade e ausência de duplicação em cortes alheios. Comparar traços consumidos nos cortes, não apenas pulsos agregados na grade. Distinguir resolução por evento da observação na grade.
- S/H, flip-flops, LUT 1D/2D, relay, backlash, unwrap, rate limiter e Clarke/Park em cadeias de taxas iguais e distintas, constantes, Ts/offset explícito/herdado/auto, caminhos contínuos; verificar semântica da compilação, saídas mantidas e ausência de atraso adicional não declarado. Permutar ordem de declaração e verificar invariantes.
- Enable e Trigger em submodelos aninhados, reset/hold, nível inicial, execução uma vez, coincidências, desabilitação/reabilitação, portos sem ligação, ciclos e combinação dos gates, via EVLM/JSON e pelo Canvas quando edição estiver implementada. Testar recusas descritivas dos blocos/tipos não suportados.
- **Limite de C8b** (#1099): primeira entrega observa na grade e recusa blocos com período próprio ou dependência de passo; não declarar localização de bordas, execução de PI dentro do trigger ou Ts efetivo como já implementados. Após as próximas entregas de C8, testar localização de múltiplos disparos subpasso, Ts efetivo/aperiódico, sincronismo de portadora/ADC/PWM a duty 0%, 50%, 100%, controle discreto e chaves; até lá, manter como pendente e testar o contrato atual, incluindo suas recusas e avisos.
- Realimentação e relógios em cascata; zero/NaN, condições iniciais, reinício, execução parcial/provisória, dt refinado e decimação. Não exigir igualdade de formas de onda em instantes distintos.

Aceite: contagem/estados discretos e sequências de eventos **exatos** quando o contrato os define; sem atualização fora do evento/tick; instantes de evento dentro da resolução documentada (referência analítica mais tolerância numérica pré-fixada); quando só houver grade, verificar explicitamente a limitação. Comparar com script Python/Octave independente ou tabelas calculadas à mão, sem importar o motor testado.

## 4. V2 — Integração ponta a ponta e robustez

### V2a — Projetos, motores, Canvas e Scripts

- Um conjunto pequeno de modelos canônicos existentes (RC, buck chaveado, controle discreto, submodelo, SEP) aberta no Canvas, salvar/reabrir EVLM, JSON onde suportado, runner e `simulate()` do Scripts. Comparar semântica, conectividade por identidade de terminal, nomes, tipos, parâmetros, estados, sinais, unidades, taxas, avisos, análises e exportação CSV/JSON. Comparar execução serial/parfor de cenários independentes, incluindo cancelamento e limite de concorrência; mesma seed quando aplicável.
- Exercitar arquivos de projeto, dependências locais/links suportados, bibliotecas versionadas, ausência/corrupção de arquivo, perda de permissão, caminhos com espaços/Unicode e mudanças externas quando suportadas. Não salvar automaticamente em origem remota nem perder projeto em falha. Verificar round-trip da versão anterior para a atual, desfazer/refazer e sem mutação silenciosa de originais.
- Layout: usar casos e métricas já existentes (#1035 e PRs derivadas), detectar pontas soltas, colisões, cruzamentos proibidos e perda de nomes. Regenerar só cópia; não alterar geometria manual. Acrescentar apenas modelos que exerçam lacuna nova, incluindo portas condicionais quando presentes. Validar semântica antes de qualidade estética e custo.
- Reutilizar checadores de navegador afetados; validar PC e viewport móvel, PT/EN/ES, teclado e toque emulado, redimensionamento e gráficos/exportação. Não inferir comportamento físico de hardware ou toque real por emulação.

### V2b — Offline, Desktop e segurança de software

- Navegador/PWA: preparar o app pelo mecanismo oficial, remover rede de verdade, reabrir e executar/salvar modelo; verificar versão do recurso e não depender de CDN. Diferenciar preparo offline da primeira abertura fria. Preservar cache sob demanda e contratos de atualização/falha.
- Desktop: reaproveitar checadores D1–D9 e matrizes de CI já existentes, sem repetir manualmente todas as rotinas. Release de teste (chaves descartáveis; nunca credenciais institucionais), instalação limpa por VM/runner, abertura inicial sem rede/cache, modelo e arquivos, múltiplos perfis simulados quando suportados, atualização interrompida/corrompida, rollback, desinstalação, permissão e versão efetivamente servida. Testar Windows/Linux x64/ARM64 conforme disponibilidade de runners; não afirmar cobertura de plataforma não executada. Projeção em displays virtuais quando suportado. macOS Desktop fora do escopo.
- MCP/IA: mock determinístico de provedor, cliente MCP de teste, catálogo e ferramentas de leitura/simulação, aprovação e diff de edição do FastSim, desfazer, cancelamento, revogação, falha de armazenamento seguro e isolamento de origem/IPC. Não exigir API/conta real nem usar credenciais ou serviços de produção; não enviar projetos/dados de alunos. Validar operação recusada antes de execução. Spice offline, pasta compartilhada e edição de outros apps só após implementação; registrar claramente o que não se pode testar.
- Aceite: zero perda/corrupção de arquivos no fluxo suportado; nenhuma ação sem autorização, nada depende de rede no caminho offline declarado, versão e integridade corretas. Qualquer dependência ausente deve gerar aviso/erro descritivo, não sucesso falso.

### V2c — Lecture e uso didático simulado

- Aula HTML canônica com equações, gráficos, questão parametrizada, um miniapp, FastSim e Scripts quando suportados: editar, simular, salvar, reabrir, apresentar, voltar ao slide, exportar HTML/PDF, conferir estados e gráficos e integrar novamente. Reusar regressões de estado portátil, CSP e importação de HTML.
- SCORM: reusar o LMS simulado e a referência do Moodle local em contêiner/VM, com perfis sintéticos; notas/ponderação, tentativas, retomar sessão, falha/reconexão e resultado exportado. Não usar ambiente institucional real nem dados de alunos. A nota formativa calculada no cliente não prova segurança de prova. PowerPoint/novas rubricas e funcionalidades ainda não prontas ficam em validação própria quando implementadas.
- Aceite: os dados e estado exportados/reabertos correspondem ao previsto, resultados numéricos usam o mesmo motor e parâmetros, sem exceções ou violações CSP novas, sem alegar equivalência de questões/exportações não suportadas.

## 5. V3 — Precisão numérica do FastSim

Começar por ensaios novos ou ampliados de **buck CCM/DCM** que tenham lacuna comprovada, e não por reproduzir a auditoria de componentes já publicada. Fixar modelo físico, parâmetros SI, topologia, convenções de corrente, comando, condições iniciais, resistências e modelos de chave/diodo equivalentes. Comparar regimes, transitório e balanço de potência:

| Família | Casos candidatos | Referência aberta / analítica | Métricas |
|---|---|---|---|
| Buck | CCM, DCM, transição de regime, degrau de carga/duty; ideal primeiro | Solução por trechos e ngspice/Xyce com elementos equivalentes | ganho, ripple, duração de condução, v/i, potência, erro temporal |
| Boost e buck-boost | CCM/DCM, degrau e condições iniciais | Equações por trechos e ngspice/Xyce | polaridade, energia, regime, comutação |
| DAB | deslocamento de fase, fluxo reverso, limite de corrente | equações por trechos/integração Python independente; ngspice quando equivalente | potência, corrente RMS, energia, ZVS se equações definirem o critério |
| Inversores | ponte mono/trifásica, carga RL, deadtime, PWM | formas fechadas/Fourier, ngspice/Xyce (subconjunto equivalente) | fundamental, THD com janela definida, potência, eventos |
| Máquinas e mecânica | motor CC, PMSM/indução com caso documentado, degrau de torque | equações independentes em SciPy/Octave | velocidade, torque, dq/abc, balanço eletromecânico |
| Eletrotérmica | RC térmica, condução/comutação parametrizada, degrau de carga, acoplamento multirate | solução RC e integração independente das potências/energias | Tj, calor, energia, erro da média e sensibilidade ao passo |
| PV e controle | modelo I–V e conversor com MPPT/controle suportado | equações independentes (Python/Octave) e modelos abertos equivalentes | curva I–V/P–V, ponto de máxima potência, regimes, energia simulada |

Não importar modelo de dispositivo de outro simulador e supor equivalência: os parâmetros, idealizações e equações precisam coincidir; divergência de nível de modelo fica explícita. Para casos sem equivalente aberto, usar solução analítica independente ou referência numérica de alta precisão formulada separadamente. Refinamento do próprio FastSim mede convergência, mas não é validação independente.

Para cada caso: rodar dt, dt/2 e dt/4 (e referência suficientemente refinada), condições iniciais e regime conhecidos, eventos ligados/desligados nos limites suportados. Comparar sem interpolar através de descontinuidades: grade comum por trechos, instantes de chaveamento à parte, métricas por janela (regime e transitório). Calcular KCL/KVL e balanço de energia, incluindo perdas e armazenamento quando pertinentes. Medir RMS/NMRSE conforme definição, erro máximo/absoluto próximo de zero, médio em regime, ripple e frequência/fase. Para incerteza de parâmetros, usar varredura definida e seed fixa, não alterar tolerâncias após observar erro.

## 6. V4 — SEP (fluxo, contingências, faltas, RMS e EMT)

- Reaproveitar casos e evidências de fluxo existentes (incluindo IEEE 33 e contingências) e identificar lacunas antes de executar. Comparar com MATPOWER (GNU Octave) ou pandapower quando aplicável: barras PQ/PV/slack, limites Q e mudança PV→PQ, taps, perdas, ilhas e contingências N-1. Exigir as mesmas bases, convenções de sinal, status de circuito, cargas e política de limites/ilhas; comparar somente barras energizadas e registrar o estado de cada ilha.
- Faltas ABC/012: usar Fortescue e redes equivalentes calculadas independentemente, incluindo 3φ, linha-terra, linha-linha e dupla linha-terra, impedância de falta, sequência zero, trafo e aterramento. Referência externa aberta quando representar o mesmo caso; não comparar curto IEC com transitório EMT sem qualificação.
- Dinâmica RMS: inicialização a partir do fluxo, mudança de carga, falta/eliminação, resposta de máquinas e controle suportado. Comparar com equações integradas independentemente (SciPy/Octave) ou ANDES/OpenModelica após confirmar disponibilidade, licença e igualdade de modelo. EMT: casos RLC/fonte/rede simples contra ngspice ou equações por trechos, depois aumentar complexidade. Não declarar equivalência universal entre RMS e EMT; comparar grandezas compatíveis e regime, explicitando janelas de cálculo do fasor.
- Métricas: V em pu, ângulo com mesma referência, P/Q, resíduos de potência, correntes de falta nas três sequências/fases, tempo de evento, frequência, velocidade e balanço conforme classe. Tolerâncias separadas para fluxo e dinâmica. Usar casos de referência abertos com proveniência/licença preservadas; dados novos não podem ocultar falhas históricas.

## 7. V5 — Spice, Scripts, SisoApp e integração entre motores

- **Spice:** partir da matriz aberta já existente em [spice-cross-check-plan](validation/spice-cross-check-plan.md). Priorizar os OP/DC/AC/transientes não cobertos ou com divergência documentada. Testar dispositivos e modelos de fabricante somente se uso permitido, com mesma netlist/modelo/temperatura/opções e referência ngspice/Xyce. Separar incompatibilidade de parser, parâmetro não suportado, convergência e diferença de modelo. Não publicar arquivos sem direito de redistribuição; registrar proveniência/hash quando permitido. Não expandir para dialetos inteiros ou repetir os ensaios externos registrados sem lacuna.
- **Scripts:** fixtures de GNU Octave e Python/SciPy independentes que faltarem, priorizando resultados de projeto de controle, discretização, robustez/Monte Carlo, FFT/matrizes conforme inventário; serial/parfor e importação/exportação. Reusar referências existentes; distinguir compatibilidade da sintaxe da precisão numérica. Sementes e ordenação determinísticas.
- **SisoApp:** aumentar o corpus de [11 casos já existentes](validation/siso-python-control.md) somente para lacunas, como lugar das raízes, distúrbios, famílias e quando implementado atraso exato; python-control/Octave e solução analítica. Fixar definição de margem, frequência, ganhos e resposta; não misturar Padé com atraso exato. MRAC: complementar somente lacunas de casos documentados, usando equações independentes; estabilidade em casos suportados, rastreamento, esforço de controle, parâmetros e limites.
- **Integração Spice → Scripts → FastSim:** dependência de funcionalidades ainda não prontas; não simular disponibilidade inexistente. Após API e modelos reduzidos estarem disponíveis, caso inicial com MOSFET/diodo compatível, caracterização estática e perdas por temperatura/corrente/tensão quando o modelo suportar, tabelas com unidades/domínio e fit em conjunto de treino; comparar contra referência independente em pontos reservados, testar extrapolação e saturação, simular um conversor eletrotérmico. Não alegar fidelidade experimental de modelo de fabricante a partir de dois simuladores.

## 8. V6 — Desempenho, memória e escalabilidade

Usar a infraestrutura de benchmark do repositório (inclusive perfis smoke/full), não criar runner concorrente antes de inventariar. Casos representativos: rede linear/esparsa, conversor com eventos frequentes (topologias e cache), circuito grande, múltiplas taxas/subsistemas, SEP 9/33 barras e caso maior aberto, cenário parfor, Canvas com 10/50/100+ componentes, abertura fria e offline de Desktop/web. Escalas propostas, ajustar ao corpus/limites existentes antes de medir.

- Comparar mesma entrada, modelo, método, precisão, janela, seed, saída, hardware/runner e versões. Reportar Node e navegador/Electron em separado. Separar importação/compilação, montagem, kernel de solução, agenda, renderização/exportação, latência de abertura e I/O. Medir JS/Wasm/SIMD quando disponíveis, fallback sem SIMD, igualdade bit a bit apenas nos contratos que a exigem; demais, tolerância numérica explícita. Nunca trocar algoritmo/precisão silenciosamente para ganhar velocidade.
- Repetição full: pelo menos 5 aquecimentos e 30 amostras por variante quando viável (como o benchmark full existente); intercalar variantes, mesmo processo de coleta, controlar concorrência e reportar mediana, p95, dispersão, pico de memória e, para Canvas, métricas de qualidade/topologia e expansões. Smoke é funcional e não serve para afirmar ganho de p95. Registrar timeouts e falhas, não excluir outliers sem regra prévia.
- Reportar passos/eventos/s, fator de tempo simulado/real, tamanho do modelo, número de topologias, hit/miss de cache, memória/crescimento em execução longa e custo por evento. Testar escalabilidade, estabilidade de recursos e cancelamento.
- Proposta de triagem (não novo teto obrigatório): investigar regressão sustentada de mediana >10% ou p95 >20%, repetida em ambiente comparável; manter limites já existentes e não afrouxar guardas. Se a variação do CI dominar, medir em runner controlado ou marcar inconclusivo, sem declarar regressão/ganho por uma só execução. Nenhum teste funcional deve falhar apenas por ruído de benchmark.

## 9. Critérios numéricos, evidências e reprodução

Fixar tolerância **antes** da execução, por grandeza e referência. Preservar tolerâncias existentes mais estritas; qualquer mudança justificada em PR separada. Valores abaixo são pontos de partida propostos, não resultados nem tolerâncias universais:

| Classe | Proposta inicial de critério |
|---|---|
| Lógica, contagem, topologia, round-trip | Igualdade exata de estados, eventos suportados, valores inteiros, portas e partição; não exigir igualdade de layout manualmente equivalente |
| Referência analítica de álgebra/linear | `abs(err) <= atol + rtol*abs(ref)`, escala/unidade declarada, rtol 1e-9 quando condicionamento permite; erro de resíduo separado |
| Eventos | Erro de tempo limitado pela resolução do localizador e precisão da referência; em grade, limite derivado de dt/Ts quando o contrato permitir; nenhuma borda/tick inventado |
| Fluxo de potência | Propor 1e-6 pu em V e resíduo P/Q em pu, 1e-5 rad em ângulo; alinhar tolerâncias dos solvers e estados PV/PQ |
| Transitórios | Propor NRMSE <= 1% da escala e erro em grandeza de regime <= 1% no caso ideal comparável, além de análise de pico/ripple, tempo e convergência; especificar escalas para valores próximos de zero |
| Energia/consistência | Resíduo absoluto e normalizado por energia de entrada/armazenamento, alvo inicial <=1% em casos chaveados comparáveis e mais estrito em casos analíticos; incluir perdas previstas e avaliar com refinamento |

Aprovar cada critério de cada caso com justificativa matemática antes de usar como gate. Casos numéricos rígidos, perto de bifurcação ou com modelos não idênticos podem exigir critério diferente; marcar limitação/inconclusivo, nunca flexibilizar após falha para aprovar. Mostrar valores reais e tolerâncias lado a lado. Hipóteses físicas, unidades, escala e sinais devem ser idênticos ou diferenças explicitadas. Não usar saída do motor avaliado como única referência, nem tratar ferramentas que compartilham a mesma rotina subjacente como oráculos independentes.

Artefatos por caso (reusar a organização `docs/validation/`, `scripts/validation/`, `tests/fixtures/` quando apropriado): README/relatório com id, requisito, nível de evidência, SHA EEVL, modelo/fixture, referência aberta e versão/licença, comandos, ambiente, configuração/seed, equações ou resumo do modelo, tolerâncias, status, resultados brutos/CSV/JSON ou artefato identificado por hash, gráficos com unidades, discrepâncias, limitações e testes não executados. Preferir arquivos pequenos e determinísticos; dados grandes como artefatos CI com hash e receita de reprodução. Sem dados de alunos, credenciais ou resultados não executados.

Estado de cada caso: `validado no escopo`, `regressão passou`, `divergente`, `não executado`, `inconclusivo`, `aguarda implementação` ou `fora do escopo`; indicar se analítico, referência independente, integração ou desempenho. Nenhum resultado de software é validação experimental física. Atualizar [VALIDATION.md](VALIDATION.md) e metadados de catálogo somente após evidência pertinente, sem converter uma amostra em validação de todos os modos.

## 10. Execução e critérios de fechamento

- **CI existente:** `npm test` (local Node 22+) e `npm run test:ci`, `node scripts/check.mjs`, testes específicos e checadores do navegador/desktop afetados conforme [CONTRIBUTING](../CONTRIBUTING.md). Reusar seleção por diff, suite completa na main/manual/semanal e auditoria do mapa. Não exigir ferramenta externa em toda PR: fixtures versionadas para regressão determinística; comparação externa opcional/manual ou CI dedicado com versão fixada quando viável.
- Dependências abertas de referência (GNU Octave, NumPy/SciPy/python-control, ngspice, Xyce, MATPOWER/pandapower, Moodle local, outras após verificar licença e equivalência) são ferramentas de desenvolvimento, nunca dependências adicionais do navegador/EEVL. Se não instaladas/disponíveis, indicar skip; não contar skip como teste executado. Não exigir instalação em máquinas do usuário.
- P0: perda/corrupção de dados, ações sem autorização, cálculo/eventos incorretos em contrato essencial e falha de offline suportado devem bloquear o fechamento da frente. P1: divergência de precisão, erro de configuração silencioso, integração quebrada ou limite anunciado falsamente; corrigir ou delimitar explicitamente a funcionalidade antes de declarar conclusão. P2/P3: aprimoramentos de cobertura/UX/performance sem quebra de contrato; registrar e priorizar. Classificar defeitos por impacto e abrir PRs separadas.
- V7: reconciliar a matriz V0, registrar resultados por commit e listar as limitações remanescentes; critérios de release são da versão e dos casos efetivamente testados, não promessa de compatibilidade integral. Encerrar cada frente somente quando não houver bloqueadores no escopo declarado, com evidência reproduzível e limitações publicadas. Nenhuma meta de validação experimental ou piloto de hardware faz parte desta campanha.

Este documento é exclusivamente planejamento: não altera código, testes, modelos, tolerâncias, CI, catálogo nem declara execução ou aprovação científica.
