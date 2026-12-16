# Plano de incorporação MIT e simulador analógico

Plano incremental com partes implementadas experimentalmente. O motor nativo de circuitos, o editor analógico e análises de ponto de operação, varredura DC, AC e transiente já existem para subconjuntos documentados; isso não equivale a compatibilidade SPICE integral. O primeiro consumidor é a página experimental `experiments/circuit-editor/`, ainda fora do catálogo. O restante deste plano registra lacunas e etapas de validação. Referências normativas: [arquitetura](../ARCHITECTURE.md), [validação](VALIDATION.md), [API](API.md), [diagramas](SCHEMATIC.md) e [linguagem](LANGUAGE.md).

Progresso de infraestrutura em 04/12/2026: piloto real concluído e primeiro
[subconjunto MIT de álgebra esparsa incorporado](SPARSE-LINEAR.md), com fontes
preservadas, API compartilhada, benchmark e teste offline. Isso não implementa
o motor analógico nem encerra as auditorias de parser, dispositivos ou gráficos.
Uma [fundação RLCVI/DC limitada](LINEAR-SPICE.md) também foi incorporada, com
G/C/b, tokenizer numérico e Worker. Parser completo/BSIM4 e ruído permanecem
fora do fechamento elegível; a implementação do simulador completo segue proposta.

## Compatibilidade com bibliotecas LTspice: plano incremental

Objetivo: permitir que a pessoa utilize modelos da sua instalação local no EEVL
Spice, com diagnósticos e evidências por modelo e análise. Não distribuir as
bibliotecas do LTspice nem presumir compatibilidade completa. A inspeção local de
14/12/2026 encontrou LTspice 26.2.1.3 e 5.077 arquivos examinados. Uma revisão
posterior classificou 2.029 como textuais e 3.048 como não textuais por uma
heurística (NUL ou mais de 1% de bytes de controle, exceto tabulação e quebras
de linha). Destes últimos, 3.041 começam por `<Binary File>` e três arquivos
`standard` são UTF-16LE sem BOM, que a heurística não reconheceu; a natureza dos
demais dados não textuais não foi determinada. Nos arquivos
textuais, 132 continham 2.099 linhas com formato de cartão B de tensão ou corrente.
A contagem anterior de 1.839 arquivos com B e as contagens de declarações da
primeira varredura são inválidas, pois incluíam dados binários. A revisão não junta
linhas de continuação nem resolve dependências e não mede modelos suportados.

1. **Base de evidência.** Reutilizar os testes e benchmarks já existentes,
   inclusive [modelos de diodos](validation/benchmarks/diodes-vendor-models/results.md).
   Preparar circuitos próprios representativos e uma forma reproduzível de
   comparar EEVL com a instalação local do LTspice, sem versionar suas bibliotecas.
   Registrar versão, circuitos, hipóteses, erros, resíduos, convergência e limites;
   cobrir DC, AC e transiente quando pertinentes. Caracterizar bloqueios por modelo.
2. **Fontes comportamentais.** Ampliar gradualmente cartões B no pré-processador
   e no motor, reutilizando as expressões e fontes E/G existentes quando houver
   equivalência. Preservar escopos, polaridade e referências a nós; rejeitar
   explicitamente funções e sintaxes sem suporte. Validar DC, AC e transiente
   conforme o subconjunto, inclusive instâncias hierárquicas e casos inválidos.
3. **Funções e sintaxe.** Priorizar `.func`, condicionais e outras construções
   encontradas em modelos concretos, com avaliação limitada e sem execução de
   código arbitrário. Medir a cobertura por modelo e suas dependências.
4. **Bibliotecas locais.** Evoluir busca e carregamento seletivo de arquivos,
   resolução segura de caminhos e diagnóstico de conflitos/ausências, com limites
   explícitos, permissões opcionais e fallback sem acesso a pastas. Evitar carregar
   indiscriminadamente a instalação ou incorporar modelos de terceiros.
5. **Dispositivos.** Avaliar separadamente MOSFET nível 3, VDMOS e parâmetros
   BJT ausentes, conforme modelos priorizados. Antes de incorporar código externo,
   auditar equivalentes internos, alternativas MIT, licenças e proveniência; definir
   equações, análises, domínios e testes analíticos e comparações independentes.
   Não tratar reconhecimento de parâmetros como implementação física.

Cada etapa deve preservar regressões e documentar aproximações, recursos não
suportados e testes realizados. A varredura anterior confirmou convergência de um
1N4148 em um único ponto DC; BS170 nível 3 e 4N25 com parâmetro BJT `C2` foram
rejeitados pelo motor. Nenhuma comparação com LTspice decorre desses três testes.
Uma [comparação inicial com LTspice](validation/ltspice-behavioral.md) cobre
fontes B, `.func` inclusive em `LAPLACE`, `Rpar`, `Cpar` e sondas de fontes independentes e resistores em 84 circuitos próprios de OP, AC e transiente, sem modelos comerciais.
Uma amostragem local em 16/12/2026 examinou arquivos de texto em `lib/sub`,
ignorando arquivos identificados como binários e considerando apenas declarações
`.func` com corpo entre chaves na mesma linha. Foram identificados 1.306 corpos,
dos quais 612 excedem 512 caracteres; entre 1.179 chamadas `TABLE` simples,
sem parênteses internos nos argumentos, o máximo foi de 61 pares. Essa contagem
é heurística, não mede modelos executáveis nem cobre continuações, codificações
não reconhecidas ou arquivos binários. Corpos de `.func` aceitam até 4.096 caracteres e expansões até 32.768 caracteres; tabelas continuam limitadas a 64 pares e a
avaliação de expressões numéricas de parâmetros a 512 caracteres.
Em 16/12/2026, uma expansão exploratória do subcircuito textual instalado
C3M0016120D, com instância e nós sintéticos, passou de oito para quatro
diagnósticos de erro após o suporte a sondas E/G, `LOG` e expressões maiores.
Os quatro restantes correspondem a duas fontes que usam `DDT` com coeficientes
dependentes de tensão, ainda não implementados (cada uma também gera um
diagnóstico de cartão não suportado). A inspeção cobre apenas o pré-processador; não demonstra que o
modelo completo seja simulável. O arquivo do fabricante não é incluído no
repositório. O modelo também usa atributos `Rpar` em fontes G, agora expandidos em
elementos paralelos. Pode encontrar outras limitações após `DDT`.
O subconjunto de `DDT` de coeficiente constante foi normalizado para capacitor equivalente ou realização com buffer, conforme os terminais, e comparado em OP, AC e transiente. Para a realização controlada, UIC ainda é recusado; `DDT` com coeficiente dependente de tensão continua pendente.
Limites `UPLIM`/`DNLIM` com largura positiva e zero constante foram comparados em OP, AC e transiente; no canto não diferenciável, a política AC do EEVL difere da saída do LTspice.
A importação de fontes B também normaliza `IF`, cujo limiar LTspice é `x >= 0,5`; testes incluem chamadas em `.func`, OP, AC e transiente.
O suporte a `I(elemento)` distingue fontes de tensão independentes
das correntes quase estáticas de outros dispositivos: o LTspice documenta que
estas últimas não contribuem com componente AC de pequeno sinal e não devem ser
substituídas indiscriminadamente por expressões instantâneas de tensão.
`I(R)` em resistores lineares simples está disponível com aviso: DC e transiente
usam aproximação instantânea, e AC mantém a corrente no ponto de operação sem
contribuição incremental. Casos e limites estão na comparação acima.

## Plano original de implementação e estado atual

1. Inventariar o código já integrado pela PR #132 e as fontes candidatas, começando pelo spice-ts no commit 21159f75ea841530c8cdcaf64e5a98a844d79d47 e pelos módulos gráficos tscircuit. Mapear dependências transitivas, licença por arquivo, hashes, contratos, lacunas e equivalentes EEVL. Esgotar alternativas MIT adequadas antes de escrever código equivalente. Não importar GPL, backend ngspice-WASM ou componentes com licenças distintas (por exemplo, BSIM4/ECL) nesta etapa; se uma dependência impedir a extração, documentar e propor alternativa antes de prosseguir.
2. Criar benchmarks compartilhados para funções matemáticas e algoritmos gráficos equivalentes, conforme os protocolos abaixo. Auditar e comparar o código gráfico existente em assets/js/schematic/ e os módulos vendor com alternativas MIT antes de ampliar a infraestrutura. Consolidar as melhores implementações conforme evidência, preservando contratos e regressões. Priorizar msolve/csolve, LU, matrizes densas/esparsas, complexos, Newton-Raphson/fsolve, integração, interpolação e eventos. Não substituir rotinas existentes sem evidência e regressão dos consumidores.
3. Incorporar o menor conjunto coerente do núcleo nativo spice-ts necessário para parser, MNA, dispositivos e análises CC, CA e transiente. Preservar fontes originais, avisos, hashes e versão; adaptar fora do vendor. Gerar JS local reproduzível, sem compilação em execução, CDN, backend ou instalação para usuários. Auditar expressões comportamentais e rejeitar execução arbitrária, comandos de shell e acesso externo. Validar dependências e CSP antes de expor ao navegador.
4. Validar o motor isoladamente: divisores resistivos, RC/RL/RLC, fontes dependentes, diodos, BJT/MOSFET e amplificador por subcircuito conforme suporte comprovado. Comparar soluções analíticas e referências independentes, incluindo KCL, resíduos, convergência, estabilidade e falhas explícitas. Testar limites de recursos e cancelamento em Worker. Não alegar compatibilidade SPICE integral.
5. Completar infraestrutura gráfica compartilhada: portas arbitrárias, símbolos analógicos, subcircuitos, junções, edição de fios, seleção, movimento, rotação, zoom/pan e undo/redo. Auditar primeiro os módulos MIT candidatos e os serviços já existentes. Não duplicar layout, roteamento ou renderização da PR #132. Separar netlist e layout; preservar conectividade em edições e testar no navegador.
   Editor visual experimental implementado em `experiments/circuit-editor/`; escopo, estado e limitações: [VISUAL-EDITOR.md](VISUAL-EDITOR.md).
6. Integrar importação de modelos SPICE ao serviço de arquivos/pastas utilizado pelo EEVL Scripts, extraindo somente lacunas genéricas comprovadas. Catalogar .MODEL e .SUBCKT; resolver .INCLUDE e .LIB por caminhos relativos autorizados, detectar ciclos, ausências e ambiguidades, limitar tamanho/profundidade e rejeitar escapes da pasta. Preservar originais, permissões opcionais e fallback de importação convencional; nunca enviar arquivos pessoais ao GitHub. Testar .PARAM, .FUNC e fontes comportamentais conforme suporte real; informar extensões não suportadas. Gerar símbolo genérico a partir das portas de subcircuitos quando não houver símbolo específico. Respeitar licenças dos modelos de fabricantes.
7. **Página experimental existente; fechamento ainda pendente:** `experiments/circuit-editor/` já oferece editor, parâmetros, sondas e análises CC (ponto de operação e varredura), CA e transiente nos limites implementados. Continuar validando os fluxos completos, toque, teclado, idiomas, execução offline e caminhos relativos; reutilizar gráficos, arquivos, anotações, apresentador e Workers quando adequados. A página não está no catálogo; atualizar catálogo, manifesto e VERSION somente quando houver uma versão publicada.
8. Evoluir a linguagem e representação interna com consumidores reais. Não impor MNA a diagramas causais: futuro motor de blocos pode ordenar dependências, compilar equações explícitas, tratar laços algébricos localmente e executar tarefas discretas no tempo virtual. Eletrônica de potência pode usar modelos médios ou híbridos com eventos de comutação; escolher método e tolerâncias pelo fenômeno, não presumir menor precisão universal. Compartilhar primitivas numéricas e contratos quando equivalentes, não forçar um motor universal.

## Protocolo de benchmark matemático

- Inventariar contratos e convenções antes de comparar; usar adaptadores explícitos para formatos, unidades, índices, tolerâncias e condições iniciais.
- Usar entradas idênticas, sementes fixas, dimensões e condicionamentos variados, casos densos/esparsos, reais/complexos e casos representativos de circuitos e controle. Verificar resultados contra solução analítica ou referência independente; concordância entre duas rotinas não prova correção.
- Definir previamente tolerâncias absolutas/relativas adequadas à escala e aplicação. Registrar erro, resíduo, convergência, falhas, estabilidade e memória quando pertinente. Para integradores comparar custo a precisão equivalente, não apenas número de passos.
- Medir separadamente inicialização, conversões, alocações e cálculo; aquecer JIT, repetir amostras, alternar ordem, registrar mediana e p95, versões, hardware e navegador. Testar Node e Chromium, ampliar navegadores conforme necessidade. Registrar dados brutos e comandos reproduzíveis.
- Preferir implementação mais rápida entre as que satisfazem contratos e precisão; manter a existente se superior. Em empate, considerar simplicidade, manutenção, dependências e tamanho. Seleção por dimensão/estrutura somente com cruzamento de desempenho comprovado e testes. Preservar rotinas especializadas quando não equivalentes; justificar duplicações internas de vendor necessárias à atualização.
- Separar testes determinísticos de correção de benchmarks de tempo; não bloquear CI por limiares absolutos de tempo em runners compartilhados. Documentar resultados e decisão antes de migrar consumidores; executar regressões e manter proveniência.

## Protocolo de benchmark gráfico

- Inventariar os módulos de geometria, conectividade, layout, roteamento e renderização da PR #132, incluindo spice-ts, MST/A* e símbolos tscircuit, além dos serviços existentes de interação, zoom/pan e edição. Identificar equivalentes MIT, lacunas e dependências; não reimplementar serviços adequados.
- Comparar candidatos com as mesmas netlists, dimensões de símbolos, posições/portas fixadas quando aplicável, obstáculos, regras de junção e sequências de edição. Usar casos pequenos, densos, hierárquicos, com múltiplas portas e escalas crescentes; incluir circuitos analógicos, blocos e redes elétricas quando o contrato permitir. Fixar sementes e registrar configurações.
- Exigir conectividade correta: nenhum curto ou circuito aberto introduzido pelo layout, portas corretas, junções inequívocas e preservação da netlist após edição. Registrar conexões não roteadas e falhas; não ocultar casos inválidos nem premiar algoritmos que omitam fios.
- Medir colisões com componentes e rótulos, cruzamentos entre redes, sobreposições, comprimento total de fios, número de curvas, área ocupada e estabilidade do layout após pequenas edições. Avaliar legibilidade por capturas comparáveis e revisão visual, incluindo temas, zoom e tamanhos de tela.
- Medir separadamente layout, roteamento, geração SVG, renderização real e latência de interação no navegador; registrar mediana/p95, memória quando mensurável e escalabilidade. Aplicar os cuidados de repetibilidade do protocolo matemático e separar correção de desempenho variável em CI.
- Eliminar candidatos que violem invariantes topológicos. Entre os válidos, comparar qualidade visual, desempenho, manutenção e dependências; documentar compromissos e justificar seleção ou especialização por tipo de diagrama. Não escolher apenas pelo tempo. Manter uma API compartilhada, preservar vendor e executar regressões dos consumidores antes de substituir código.

## Critérios de entrega

PRs pequenas e revisáveis, sem merge automático. Cada etapa informa escopo, licenças, dependências, evidências, limitações e testes não executados. Não anunciar implementação ou validação antes de evidência. A etapa documental não incorpora código nem executa benchmarks.

Progresso em 04/12/2026 (diodo): modelo de diodo nativo e solução DC não linear
com Newton esparso, limitador de junção, gmin/source stepping e validação
estrutural, descritos em [NONLINEAR-DC.md](NONLINEAR-DC.md). Sem BJT/MOSFET, AC,
transiente, Worker ou modelos de fabricantes. Comparação externa com ngspice pendente.

Progresso em 04/12/2026 (transiente linear): análise transiente nativa de R, C, L, V e I (`.tran`, PULSE/SIN/PWL,
IC/UIC, Euler implícito/trapezoidal, erro local e pontos de quebra), em [LINEAR-SPICE.md](LINEAR-SPICE.md#análise-transiente).
Sem diodo em transiente, AC, Worker ou interface.


Progresso em 04/12/2026 (AC e transiente não lineares + painel de simulação): capacitâncias de diodo, MOSFET e BJT, AC de pequenos sinais
linearizado no ponto de operação e transiente não linear orientado a carga ([NONLINEAR-DC.md](NONLINEAR-DC.md#capacitâncias-ac-de-pequenos-sinais-e-transiente-não-linear)),
e o painel "Simulação" do editor (lista de tipo, campos e botão Simular; os campos são gravados como cartões `.ac`/`.tran`).
`.step` e `.measure` seguem como etapa futura (diretivas de texto SPICE). Sem comparação externa com ngspice.

Progresso em 05/12/2026 (varredura DC): `.dc` sobre o ponto de operação não linear (diodo, MOSFET, BJT), no editor e no Worker, conferida contra soluções analíticas (divisor, resistor com fonte de corrente) e contra a equação do diodo por bissecção; comparação externa com o ngspice segue pendente.

Progresso em 05/12/2026 (editor e modelos, madrugada): abrir/salvar netlist `.cir` e exportar SVG; fontes dependentes E, G, F e H no editor (o motor já as resolvia); biblioteca de exemplos (oito circuitos, todos conferidos à mão e com teste de conectividade ao abrir); copiar/colar/duplicar/recortar; diodo Zener (parâmetros `BV`/`IBV` do `.model D`, termo de ruptura reversa suave no ponto de operação, DC, AC e transitório, conferido contra bisseção). Ainda pendente: comparação externa com o ngspice, transformador/chave, `.subckt`/`.model` importados, `.step`/`.measure`. Detalhes em [VISUAL-EDITOR.md](VISUAL-EDITOR.md).

Progresso em 05/12/2026 (BJT): subconjunto nativo Gummel–Poon nível 1 para ponto de operação e `.dc`, com efeito Early e alta injeção, seleção no editor e parâmetros zerados preservando o caminho Ebers–Moll. AC, transiente e cargas GP continuam fora do escopo. Equações e domínio em [GUMMEL-POON.md](GUMMEL-POON.md); auditoria de reuso em [REUSE-AUDIT.md](REUSE-AUDIT.md#gp-dc-001-subconjunto-gummelpoon-nível-1-nativo). A comparação analítica e com Xyce em Node e Chromium está registrada em [results.md](validation/benchmarks/xyce-gummel-poon/results.md); seu escopo e limitações não equivalem à compatibilidade completa com SPICE.

Progresso em 05/12/2026 (GP transitório e subcircuitos): cargas GP com Jacobiana
cruzada, resistência `RB` para `IRB=0`, `RC`/`RE`, substrato/CJS, parâmetros
`NF`/`NR` e recombinação; menu do editor agora deixa configurar as cargas
transitórias. O expansor existente achata o deck original OPAMPAL, que converge
no EEVL e no XyceNF 7.10.0. O relatório
[xyce-opampal-transient](validation/benchmarks/xyce-opampal-transient/results.md)
compara 1.001 instantes Xyce; similaridade definida por RMSE/RMS: 99,9999998%
na entrada, 99,21% na última saída. AC GP, `IRB>0` e efeitos listados no relatório
seguem não suportados; não há alegação de compatibilidade SPICE completa.

Progresso em 10/12/2026 (dialetos): auditoria das expressões comportamentais dos blocos Math functions/Logic por
dialeto e exportador puro `netlist-dialect.js` (ngspice com fonte B, LTspice, PSpice, Xyce), em
[SPICE-DIALECTS.md](SPICE-DIALECTS.md). Primeira comparação externa com o ngspice-41, restrita ao ponto de operação
desses blocos ([VALIDATION.md](VALIDATION.md#exportação-para-o-ngspice)); LTspice, PSpice e Xyce não foram executados.

Progresso em 10/12/2026 (`LAPLACE`): fonte dinâmica `E … LAPLACE {v(a[,b])} = {H(s)}` realizada como rede linear de
estados (capacitores e VCCS) em DC, AC e transitório, sem mudar os motores; blocos Integrator, Derivative (filtrado) e
Transfer Function no editor; exportação para LTspice/PSpice (`LAPLACE` nativo, não verificado) e ngspice/Xyce
(realização linear). Validação analítica, de convergência e contra o ngspice-41 (realizações físicas, XSPICE `s_xfer` e
a netlist exportada) em [validation/laplace-source.md](validation/laplace-source.md).

Atualização em 05/12/2026: além do OPAMPAL, foram comparados os decks MCNC BJT
latch (subcircuitos hierárquicos) e RCA; consulte
[resultados](validation/benchmarks/xyce-gp-subcircuits-transient/results.md).
RCA mostrou alta concordância nos três sinais; o latch ainda tem divergência
material em duas saídas. Uma fixture própria de inversor CMOS MOS1 subcircuitado
foi comparada em [relatório separado](validation/benchmarks/xyce-mos1-transient/results.md):
a entrada coincide, mas o índice de similaridade da saída é 97,17%. Um exemplo CMOS MOS1 oficial foi executado no Xyce e
delimitou a próxima extensão necessária: corpo, resistências série e cargas de
junção/overlap, além da inicialização `NOOP` para o oscilador 4049. Não aceitar
esses parâmetros sem equações e implementação é requisito para manter os
resultados comparáveis.
