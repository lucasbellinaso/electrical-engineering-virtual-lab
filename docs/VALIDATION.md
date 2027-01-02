# Validação e verificação / Validation and verification

Referência atual de critérios. As evidências específicas ficam nos relatórios
versionados abaixo; o histórico de interface não é validação científica.

Nova amostra de compatibilidade com arquivos SPICE da Diodes Inc.: [resultados e hashes](validation/benchmarks/diodes-random-sample/results.md).

## Critérios gerais

- Experimental: sem verificação suficiente. Verificação analítica exige comparação
  com solução conhecida; validação numérica exige ferramenta/referência independente;
  validação experimental exige medições e dados reproduzíveis. Vários níveis só com
  evidência para cada um. Não inferir nível pela presença de testes ou pela autoria.
- Registrar versão/commit, ambiente/ferramentas, parâmetros, unidades, condições
  iniciais, hipóteses, tolerâncias, resultados, limitações e testes não executados.
- Cobrir, conforme aplicável: casos analíticos, extremos, entradas inválidas,
  resíduos, convergência, estabilidade, conservação de energia e condicionamento.
- NumPy/SciPy/Python Control e GNU Octave são referências de desenvolvimento,
  não dependências de execução. Python Control e SciPy podem compartilhar rotinas:
  não contá-los automaticamente como duas referências totalmente independentes.
- Criar progressivamente testes para matrizes, polinômios/raízes, autovalores,
  exponencial matricial, discretização, respostas temporais/frequência, margens,
  lugar das raízes, Riccati, integração, identificação e otimização quando existirem
  módulos correspondentes. A lista não implica implementação atual.

## Evidências atuais

O [inventário de evidências](validation/INVENTARIO.md) (etapa V0 do plano de validação numérica, PR #1101) cataloga caso a caso, com referência, versão, tolerância, escopo, lacunas e a linha de onde veio cada número, as frentes SEP e FastSim (conversores, controle e eventos, bibliotecas `.evlib`). Ele é gerado por `scripts/build-validation-inventory.mjs` a partir de `docs/validation/inventario/*.json` e conferido por `tests/validation-inventory.test.mjs`; Spice e as demais frentes ficam para depois. Nenhuma referência externa (OpenDSS, SciPy, OpenModelica, Scilab/Xcos) é reexecutada no CI: os testes comparam com saídas congeladas ou com formulações escritas no próprio teste.

A [cobertura por componente](validation/COBERTURA-COMPONENTES.md) diz, para cada tipo do catálogo do FastSim, qual é a evidência mais forte de validação numérica. A [cobertura por modo](validation/COBERTURA-MODOS.md) desce a cada valor dos parâmetros de escolha (nível do modelo, domínio, método, fases): `node scripts/validation/mode-trace/run.mjs` roda a suíte com um gancho em `assets/js/fastsim/model.js` (netlist e diagrama do editor), que vê cada componente como o editor o escreve, e anota quais testes simulam cada modo; os modos nunca rodados ficam listados.

| Modelo | Relatório | Limite da evidência |
|---|---|---|
| FastSim SEP: IEEE 13 barras desequilibrado, fluxo trifásico | [SEP-VALIDACAO-RMS-EMT.md](SEP-VALIDACAO-RMS-EMT.md) | 35 tensões de nó contra o OpenDSS (versão do dss-python não registrada), erro máximo 2,8·10⁻⁵ pu; taps fixos, sem controle de tap, sem transformador da subestação e sem passar pelo editor ou `.evlm`; `tests/sep-ieee13-opendss.test.mjs` guarda 1e-4 pu e 0,006°, a convergência padrão do OpenDSS |
| FastSim SEP: IEEE 30 barras, fluxo e curto trifásico | [SEP-IEEE30.md](SEP-IEEE30.md) | fluxo contra OpenDSS (dss-python 0.15.7), maior diferença de tensão 2,8·10⁻⁴ pu, limitada pela convergência da barra PV do OpenDSS (1,0097 em vez de 1,01 pu); curto trifásico até 0,75 %; Newton–Raphson independente a 2,7·10⁻⁷ pu; sem faltas assimétricas nem Qmax/Qmin |
| FastSim SEP: RMS × EMT (síncrona, inversor com PLL, motor de indução, ZIP e outros) | [SEP-VALIDACAO-RMS-EMT.md](SEP-VALIDACAO-RMS-EMT.md), [SEP-EMT-VS-RMS.md](SEP-EMT-VS-RMS.md) | referência é a EMT do próprio FastSim e contas analíticas, não ferramenta externa; vários casos só em script; o inversor com PLL depende de um capacitor de 20 µF na EMT |
| FastSim SEP: MATPOWER case9 | [SEP-REGION-ADAPTER.md](SEP-REGION-ADAPTER.md) | solução polar independente em SciPy 1.18.0 sobre os dados publicados; só regime de sequência positiva |
| FastSim: Buck com PI, transição CCM/DCM | [README](../scripts/validation/fastsim-buck-ccm-dcm/README.md) | SciPy 1.17.0 e OpenModelica 1.26.1, um circuito e um conjunto de ganhos; sem limite automático de aprovação; o `npm test` reconfere só o PI e as janelas CCM/DCM |
| FastSim: inversor trifásico com máquina de indução e meia-ponte | [threephase-om](../scripts/validation/fastsim-threephase-om/README.md), [halfbridge](../scripts/validation/fastsim-halfbridge/README.md) | OpenModelica 1.28.0-dev com limites programados, malha aberta; sem teste no `npm test` |
| FastSim: planta RL com PWM | [README](../scripts/validation/fastsim-xcos/README.md) | Scilab/Xcos 2027.0.0 e solução por trechos; sem tempo morto, motor ou semicondutores reais |
| FastSim: localização da extinção de diodos (FOC e DAB) | [README](../scripts/validation/fastsim-diode-merged/README.md) | OpenModelica e mpmath 1.3.0; raízes mpmath congeladas em `tests/fastsim-diode-localization.test.mjs` |
| FastSim SEP: IEEE 33 barras, contingências N-1 | [SEP-IEEE33.md](SEP-IEEE33.md) | 33 casos vs. sweep radial independente; sem ferramenta externa nem ensaio |
| Template RC | seção abaixo | solução analítica de primeira ordem |
| Tiristor RL e retificador de 12 pulsos | [evidências parciais](../scripts/validation/fastsim-rectifier-12-pulse/README.md) | solução analítica para um SCR RL; comparação externa completa do retificador pendente |
| RC/RL/RLC | [linear-circuits.md](validation/linear-circuits.md) | comparação analítica, energia e convergência |
| FastSim: transformador k = 1, IGBT convencional, resistências parasitas e corrente do indutor (auditoria #543) | [fastsim-auditoria-543.md](validation/fastsim-auditoria-543.md) | formas fechadas, redes independentes e balanços de energia; trifásico só por regressão; `Err` e comparação externa pendentes; a auditoria #316 é separada |
| Nodal resistivo | [nodal-analysis.md](validation/nodal-analysis.md) | soluções conhecidas, KCL e potência |
| Nodal fasorial | [nodal-analysis-ac.md](validation/nodal-analysis-ac.md) | fasores analíticos, ressonância e potência complexa |
| BJT Gummel–Poon transitório | [xyce-opampal-transient/results.md](validation/benchmarks/xyce-opampal-transient/results.md) | deck original OPAMPAL, XyceNF 7.10.0 e Node; similaridade, correlação e erros agregados; um deck, sem equivalência geral |
| Subcircuitos BJT Gummel–Poon transitórios | [xyce-gp-subcircuits-transient/results.md](validation/benchmarks/xyce-gp-subcircuits-transient/results.md) | latch MCNC hierárquico e RCA, XyceNF 7.10.0; latch diverge em dois traços e RCA usa adaptação explícita de `.options` só para EEVL |
| Modelos comerciais Diodes | [diodes-vendor-models/results.md](validation/benchmarks/diodes-vendor-models/results.md) | modelos originais representativos em transiente comparados com XyceNF 7.10.0, incluindo AS2333 nos dialetos LTspice e PSpice; os arquivos e decks permanecem fora do repositório; não representa cobertura do catálogo completo |
| Macromodelos TI de amp-op | [ti-opamp-models/results.md](validation/benchmarks/ti-opamp-models/results.md) | TLV9062 validado em ponto DC, varredura e transiente vs. XyceNF 7.10.0; LMx58/LM2904 falha nos dois motores na mesma bancada; bibliotecas proprietárias permanecem fora do repositório |
| Expressões comportamentais SPICE | [spice-expression-cross-check-20261210.md](validation/benchmarks/spice-expression-cross-check-20261210.md) | sondas selecionadas de Math/Logic, semântica e `LAPLACE` exportado no XyceNF 7.10.0; não valida o dialeto por completo; fora do domínio há resultados divergentes sem erro fatal |
| Compatibilidade de novos modelos comerciais | [vendor-model-smoke/results.md](validation/benchmarks/vendor-model-smoke/results.md) | testes locais do parser/DC/transiente para BAT54S, BAV70W e IRFR6215; sem referência independente, sem alegação de precisão; um parâmetro físico do BAT54S ainda bloqueia AC/transiente |
| MOSFET nível 1 em subcircuito/transiente | [xyce-mos1-transient/results.md](validation/benchmarks/xyce-mos1-transient/results.md) | fixture inspirada em topologia da regressão Xyce, XyceNF 7.10.0; saída transitória diverge e não valida equivalência de modelo |
| Fonte dinâmica `LAPLACE` (EEVL Spice) | [laplace-source.md](validation/laplace-source.md) | relatório principal: integrador, passa-baixas 1ª/2ª ordem, derivador filtrado e ordem 3, com referências analíticas e ngspice-41; XyceNF 7.10.0 e ordens 4–8 foram medidos em casos selecionados no [cross-check separado](validation/benchmarks/spice-expression-cross-check-20261210.md); sem LTspice/PSpice e sem cobertura completa Xyce |
| Fontes comportamentais B e `.func` | [ltspice-behavioral.md](validation/ltspice-behavioral.md) | 84 circuitos próprios, incluindo `IF`, limites suaves, funções em `LAPLACE`, `Rpar`, `Cpar`, sondas de fontes independentes e `I(R)`, comparados com LTspice 26.2.1.3 em OP, AC e transiente; não cobre modelos de fabricantes nem a linguagem B completa |
| LT como quadripolo | [transmission-line.md](validation/transmission-line.md) | linha sem perdas, Ferranti, limites, π/cascata, resíduos e balanço de potência; sem medições ou simulador independente |
| Magnetostática | [magnetostatics.md](validation/magnetostatics.md) | soluções analíticas (Ampère, Biot–Savart), simetria, superposição e convergência; sem FEM nem medições |
| Eletrostática | [electrostatics.md](validation/electrostatics.md) | soluções analíticas (Coulomb, Gauss), E = −∇V, simetria e superposição; sem FEM nem medições |
| Modulação digital M-ária | [digital-modulation.md](validation/digital-modulation.md) | função Q/erfc por quadratura, normalização/Gray, Craig, Cho–Yoon, erro de fase e consistência Monte Carlo; sem hardware de RF |
| ADC: Amostragem e quantização | [adc-sampling-quantization.md](validation/adc-sampling-quantization.md) | quantizadores mid-tread/mid-rise/truncate, aliasing analítico/FFT, SQNR/ENOB e filtro Butterworth 2ª ordem; sem hardware de aquisição |
| SisoApp (cadeia de cálculo) | [siso-python-control.md](validation/siso-python-control.md) | python-control 0.10.2 em 11 casos: margens (com atraso exato), polos de malha fechada e degrau; sem distúrbios, lugar das raízes ou família; classificação no catálogo inalterada |
| Legados | [INTEGRATION.md](INTEGRATION.md) e [SISO.md](SISO.md) | preservação; classificação experimental |

Não transferir a evidência de um modelo a outro. API disponível em [API.md](API.md).

### Biblioteca numérica compartilhada

A [validação Gummel–Poon DC](validation/gummel-poon.md) registra nove circuitos
próprios, 84 pontos, comparação real EEVL/Xyce e repetição no navegador,
810 amostras e 135 aquecimentos válidos. Cobre Early e alta injeção do
subconjunto DC nativo; não inclui GP AC/transiente nem validação experimental.

A [validação de componentes recentes](validation/benchmarks/xyce-main-components/results.md)
compara sete casos da `main`: transformador acoplado em transiente, chave nos
estados firme desligado/ligado, expansão de divisor `.SUBCKT`, polarização DC
e dois transientes de amplificador BJT. Inclui referências analíticas, Xyce
7.10.0 real, Node e Edge, medições 5/30 e dados brutos com hashes. A chave não
é comparada na região de transição. Um transiente BJT desativa cargas
intrínsecas; o outro ativa CJE/CJC/TF/TR e compara Ebers–Moll com Gummel–Poon
para esse circuito e conjunto de parâmetros.

A [validação estendida EEVL/Xyce](validation/xyce-extended.md) acrescenta 22
casos DC/Zener, fontes dependentes, ondas e sondas, dados brutos e uma correção
de arredondamento do transiente com sonda ideal. Registra também diferença
legítima de modelo na fuga reversa; não implica compatibilidade SPICE integral.

A [validação externa linear com Xyce](validation/xyce-linear.md) registra sete
circuitos próprios DC/AC/transientes, referências analíticas, execução real
EEVL/Xyce e repetição EEVL em Node/Chromium, com dados brutos e hashes. O escopo
não inclui dispositivos não lineares nem compatibilidade SPICE completa.

A [fundação RLCVI/DC](LINEAR-SPICE.md) tem referência analítica, KCL, potência,
matrizes dinâmicas C/L, regressão dos presets nodais e testes de Worker/offline.
Seu parser é deliberadamente limitado e não valida SPICE completo ou transientes.

A [integração CSC MIT](SPARSE-LINEAR.md) acrescenta testes da API pública,
proveniência, refatoração e recuperação, além de medições separadas do adaptador
e teste de carregamento offline/subdiretório com CSP. A evidência do piloto
continua histórica, com seus próprios dados e hashes preservados.

O [piloto EEVL / spice-ts](validation/spice-lu-benchmark.md) registra a comparação
de sistemas lineares reais com solução conhecida e MNA analítica, usando o
executor compartilhado em Node e Chromium. Inclui dados brutos, tolerâncias,
fases, proveniência e limites; não constitui validação de um motor SPICE completo.

### Exportação para o ngspice

`tests/netlist-dialect.test.mjs` (parte opcional, ignorada quando não há executável; `NGSPICE=/caminho/ngspice`)
compara o ponto de operação de cada bloco Math functions/Logic e de expressões avulsas no EEVL (`solveNonlinearDC`,
reltol/vntol 1e-12, abstol 1e-15) e no ngspice, a partir da netlist gerada por `translateNetlist(…, 'ngspice')`.
Execução de 10/12/2026: ngspice-41 (conda-forge `ngspice-exe-41-hb224a76_0`, Linux x86_64, sem `spinit`), Node
v22.23.5; 6 pontos de entrada; 247 valores comparados; erro absoluto máximo 5,33e-15 V, relativo máximo 1,46e-15.
Tolerância do teste: 1e-12 + 1e-9·|valor| (literais da fonte B do ngspice ficam com 11 algarismos; impressão com 15).
Pontos fora do domínio do EEVL (por exemplo `sqrt` de entrada negativa) não são comparados; cada caso é comparado em
ao menos um ponto. Escopo: só ponto de operação com entradas de fontes DC ideais, longe de limiares exatos; não cobre
AC, transiente, convergência em laços de realimentação, LTspice, PSpice nem Xyce. Detalhes e divergências em
[SPICE-DIALECTS.md](SPICE-DIALECTS.md). O roteiro para repetir essas medições com ngspice e Xyce (inclui o que ainda não foi executado) está em
[validation/spice-cross-check-plan.md](validation/spice-cross-check-plan.md).

**AC de pequenos sinais das fontes comportamentais** (`tests/behavioral-ac.test.mjs`). Parte determinística: blocos Gain,
Sum, Product, Divide, Math Function (12 funções de uma variável e `atan2`), Limiter, Table, Min/Max, Comparator e portas contra as derivadas
analíticas em vários pontos de operação (tolerância relativa 1e-12, 1e-9 para funções transcendentais e laços), laço de
realimentação não linear (`10·tanh(v(in)−0,5·v(o))`, ganho `f′/(1+0,5f′)`), G comportamental, RC após o bloco (fase),
recusa `AC_BEHAVIORAL_NONDIFFERENTIABLE` exatamente nos limiares e regressão do AC de diodo, MOSFET, BJT e linear contra
números da implementação anterior (1e-13; a comparação completa antes/depois de 4 circuitos AC e do DC/transiente de 2
circuitos comportamentais foi idêntica bit a bit). Parte opcional (`NGSPICE=/caminho/ngspice`): Gain, Product (2 e 3
entradas) e Math Function (`sqrt exp sin cos ln log10 tanh atan sinh atan2`) em 3 pontos de operação e o laço com `tanh` em
2 pontos, exportados como fontes B por `translateNetlist(…, 'ngspice')`, AC a 2 kHz com uma entrada através de RC (fase não
nula). Execução de 10/12/2026: ngspice-41 (mesmo binário conda-forge acima, Linux x86_64), Node v22.23.5; 41 fasores
comparados; erro complexo máximo 1,40e-12 V, relativo máximo 8,40e-13, erro de fase máximo 4,44e-15 rad. Tolerância:
1e-12 + 1e-9·|fasor| e fase ≤ 1e-8 rad. Medido também, no mesmo ngspice, o valor que ele devolve num limiar (o EEVL
recusa): `min(max(v(a),-0.5),0.5)` em `v(a)=0,5` dá ganho 0 e `abs(v(a)-0.5)` em `v(a)=0,5` dá ganho 1. Escopo: não
cobre os blocos lógicos, Limiter, Table, Min/Max e Divide no ngspice, nem LTspice, PSpice ou Xyce.

**Portas suavizadas, bloco Delay e latches** (10/12/2026; Node v22.23.5; ngspice-41, o mesmo binário conda-forge acima;
números medidos pelos testes, salvo quando marcado como analítico).

- `tests/logic-smooth.test.mjs`: com `vs = 0` o cartão é idêntico ao anterior (byte a byte); tabela verdade de todas
  as portas (2–4 entradas) e do NOT com `vs = 1e-3·Δ` e níveis 0/1, 0/5 e −1,2/3,3 V: saída bit a bit igual à da porta
  ideal nos níveis (contra o literal JS, ≤ 1e-15·Δ, porque o leitor de números lê 3,3 como 3,3000000000000003 nas duas)
  e a ≤ 1e-12·Δ com entradas a 0,1·Δ dentro dos níveis; valores em pontos aleatórios contra a forma fechada em
  1e-11·max(1, Δ); AC no limiar = ±Δ/(2·vs) (NOT, `vs = 0.05`: −10) e contra diferença finita central em
  ≤ 1e-5 relativo; `vs = 0` continua recusado no limiar. ngspice (opcional): 20 comparações de OP e AC (NOT, NAND,
  XOR de 3 entradas, NOR, Comparator), tolerância 1e-9 relativa no OP e 1e-8 no AC, aprovadas.
- `tests/editor-delay-block.test.mjs` (T = 1 ms, degrau `PULSE` com borda de 1 ns, `reltol = 1e-6`): `lag1` cruza
  50 % em 0,99999657 ms (analítico: T) e é monótono; `pade1` vale −0,999998 1 ns após a borda (analítico y(0+) = −1);
  `pade2` dá 0,991 na primeira amostra (analítico +1), mínimo −0,39891 em ≈ 0,3 ms (analítico −0,3987146 em
  t = πT/(6√3) ≈ 0,3023 ms) e cruza 0,5 três vezes. Erro máximo contra a solução fechada do degrau (UIC): 1,46e-6
  (`lag1`), 2,37e-5 (`pade1`), 1,02e-4 (`pade2`). Ordem com passo fixo (seno de 200 Hz, h = 20/10/5 µs): trapezoidal
  1,983/1,992 (`lag1`), 1,953/1,977 (`pade1`), 1,854/1,928 (`pade2`); Euler implícito 0,997–0,999, 0,996–0,998 e
  0,974–0,987. AC = H(jω) em 1e-9. FastSim (`tf`, ZOH): erro do degrau 1,2e-13 a 2,9e-13 (tolerância 1e-9).
  ngspice (opcional): erro do degrau 3,5e-7, 6,0e-6 e 5,7e-5; AC igual em 1e-9.
- `tests/logic-latches.test.mjs` (5 V, `vs = 0.1`, `lag1` com tpd = 1 µs por porta, `.tran 0.1u`): latch SR — Q sobe em
  12,0523 µs (set em 10,05 µs: 2,0023 tpd) e cai em 36,0495 µs (reset em 35,05 µs: 0,9995 tpd); Q̄ cruza em 11,0495,
  37,0523, 61,0502 e 71,1322 µs (liberação de S = R = 1: 1,08 tpd); 1250 pontos, ≈ 95 ms. Latch D: Q em 33,0812,
  43,0483 e 53,0755 µs. Flip-flop D: Q em 63,0533 µs (3,0033 tpd após a borda) e 182,0506 µs (2,0006 tpd); `qm` em
  44,0547, 123,0527, 138,081 e 163,0527 µs; 3799 pontos, ≈ 362 ms. Sensibilidade: `tstep = 1u` desloca os instantes
  ≈ 4,5 % de tpd; 0,02u contra 0,1u, < 0,1 %; `reltol = 1e-4` sem mudança relevante; `reltol = 1e-2` falha (passo
  pequeno demais em ≈ 71,8 µs); com `vs = 0` (degraus) o SR também roda, com instantes a 0,5 % de tpd (12,0505 µs). ngspice
  (opcional; tolerância 1 % de tpd no SR, 2 % no flip-flop, 3 % após S = R): diferenças, em fração de tpd, q 0,0021 e
  0,0010, qb 0,0010, 0,0021, 0,0003 e −0,0168 (SR); q 0,0084 e 0,0073, qm 0,0109, 0,0091, 0,0090 e 0,0091 (flip-flop).
- `tests/logic-latch-flipflop-blocks.test.mjs` (blocos Latch e Flip-flop: instância `X` + `.subckt` gerado; 5 V,
  `vs = 0.1`, tpd = 1 µs, `.tran 0.1u`): os blocos SR e flip-flop D repetem os instantes de cruzamento dos exemplos por
  portas acima com diferença ≤ 1e-12 s (tolerância do teste). Latch D: Q em 33,081, 43,048 e 53,075 µs; flip-flop D de
  descida: Q em 44,055 e 123,053 µs; JK: Q em 103,052, 142,051, 183,052, 222,051, 263,052 e 302,051 µs; PRE (clock
  alto): Q em 33,053 µs. Contra a contagem de estágios à mão (analítica: n·tpd após o evento), diferença máxima de 3,1 %
  de tpd (tolerância do teste: 5 %; 2 % no SR). AC (`vs = 1`, 5 V, 1 Hz): ponto de operação q = 0,03814554853796448 V
  (`q0 = low`) e 4,930679306928232 V (`q0 = high`); |dq/ds| igual à diferença finita do ponto de operação em 1e-5
  relativo. ngspice (opcional; tolerância 2 % de tpd; sentidos de cruzamento iguais; estado final em 1e-2 V): diferenças
  ngspice − EEVL, em fração de tpd, entre −0,0006 e 0,0102 nos sete casos (latch SR, latch D, flip-flop D de subida e
  de descida, JK, T com `q0 = high`, PRE/CLR), exceto a corrida após liberar S = R = 1 no SR (−0,0168).

Escopo e limites: os tempos de execução variam com a máquina e não são critério de aprovação. Não cobre Xyce, LTspice
nem PSpice ([roteiro](validation/spice-cross-check-plan.md), seções 3.12–3.14); setup/hold e metaestabilidade não foram
caracterizados; o vencedor de uma liberação simétrica é decidido por arredondamento e não é resultado. São aproximações
analógicas de lógica, não validação de simulação digital.

`assets/js/core/` também contém testes de contrato e comparações reproduzíveis
com referências independentes para funções matemáticas específicas. Por exemplo,
`tests/core-ode.test.mjs` verifica os integradores `ode23` e `ode45` em problemas
analíticos e convergência; `tests/core-fzero.test.mjs` e `tests/core-fminbnd.test.mjs`
cobrem os solvers escalares; fixtures e scripts de referência de otimizadores,
solvers de sistemas, matrizes e sistemas de controle estão descritos junto à API.
Esses testes sustentam apenas os casos, contratos, tolerâncias e versões registrados
para cada rotina. Eles não validam fisicamente um simulador que use essas rotinas,
não garantem compatibilidade completa com MATLAB/Octave e não alteram a classificação
experimental do aplicativo SISO ou dos outros legados.

## O que cada teste demonstra

`npm test` usa apenas Node.js (22+). A execução local limita a concorrência a dois arquivos de teste para reduzir interferência nos testes sensíveis ao tempo e no layout; os casos e critérios permanecem os mesmos. `scripts/check.mjs` verifica sintaxe JS e
scripts inline, JSON, chaves e placeholders de tradução, metadados, arquivos,
identificadores únicos, categorias, links locais e dimensões dos PNGs.
No CI, as verificações de integridade rodam sempre. Em pull requests, `scripts/run-ci-tests.mjs` seleciona os testes que
alcançam os arquivos alterados (grafo de imports e de caminhos lidos), os testes do módulo afetado e uma base curta;
infraestrutura compartilhada, arquivos do CI, caminhos não mapeados, remoções, diffs indisponíveis e seleções amplas executam
a suíte completa. Na main e nas execuções semanais e manuais a suíte é sempre completa, e uma auditoria compara os arquivos
que cada teste usou de fato com o mapa de seleção (`scripts/ci/test-map.mjs`), falhando quando uma mudança deixaria de
selecionar um teste que depende dela. O CI não instala o ngspice, então as comparações externas com ele são ignoradas lá.
A seleção não substitui as evidências e os testes específicos exigidos para mudanças de modelos ou algoritmos.
No ambiente local, as comparações com ngspice só rodam quando `NGSPICE` é definida (um `ngspice` no PATH é ignorado). `NGSPICE` pode apontar para o executável e `NGSPICE_CODEMODELS` para o arquivo `analog.cm`.
Sem eles, as comparações correspondentes são ignoradas e não contam como validação externa. Registre a versão do ngspice usada.
`tests/preservation.test.mjs` compara hashes dos originais e dependência Plotly e
confirma que os arquivos integrados correspondem somente às transformações documentadas
sobre os originais: guarda de inicialização do SISO e observação/apresentação da escala
do Buck PID. Os hashes das fontes originais são preservados; os algoritmos físicos
e do controlador não são alterados pelas transformações de escala.
**Esses testes não validam cientificamente os simuladores herdados.**

`tests/service-worker.test.mjs` exercita escopo em subdiretório, cache essencial,
armazenamento seletivo, acesso offline, parâmetros na URL e migração de cache.
O relatório `IMPLEMENTATION-REPORT.md` registra as verificações em Edge real.

`tests/i18n.test.mjs` verifica o módulo real de idiomas com DOM/storage/fetch controlados:
seleção, fallback, persistência, paridade, placeholders, formatos e valores numéricos.
Testes de cache exercitam espanhol e módulos em subdiretório. Esses testes não provam
qualidade física dos modelos nem substituem acessibilidade e responsividade em dispositivo real.

## Template RC 1.0.0: evidência analítica reproduzível

Modelo: circuito série RC ideal, fonte CC constante, sem carga. KVL e relação
constitutiva do capacitor resultam em `dv/dt = (Vs − v)/(R C)` e solução exata
`v(t) = Vs + (v0 − Vs) exp(−t/(R C))`.

Método: RK4 clássico, `h ≤ RC/50` e pelo menos 600 passos. Duração limitada a
100 constantes de tempo para custo e estabilidade. SI interno: Ω, F, s e V.
Entradas em µF e ms são convertidas explicitamente.

Execute `node --test tests/rc-model.test.mjs` ou `npm test`. Casos:

| Caso | Parâmetros / critério |
|---|---|
| Condição inicial e transitório | Vs=5 V, R=1 kΩ, C=100 µF, v0=0 V, T=500 ms; erro máximo <2 nV |
| Uma constante de tempo | v(100 ms) comparada a 5(1−exp(−1)) |
| Regime em 5τ | v(500 ms) comparada a 5(1−exp(−5)), sem fingir equilíbrio exato |
| Condições não nulas / fonte negativa | v0=10 V, Vs=−5 V e equilíbrio v0=Vs; erro <10 nV |
| Consistência dimensional | R duplicada e C dividida por dois: trajetória idêntica |
| Convergência | y′=−y, y(0)=1, h=0.1 e h=0.05; razão de erro entre 15 e 18 |
| Energia | integral trapezoidal de Vs·i e R·i²; erro relativo de balanço <2×10⁻⁵ |
| Monotonicidade | carga padrão limitada a [0, Vs] |
| Estabilidade/limites | 100τ com h/τ≤0.02; dados finitos e erro <30 nV |
| Entradas inválidas | R≤0, C≤0, T≤0, NaN, infinito, tipo string e duração excessiva rejeitados |

Essa evidência sustenta apenas **comparação analítica do template RC**, não uma
comparação com SPICE ou dados experimentais, e não se transfere aos outros modelos.
Os critérios numéricos são tolerâncias de teste, não especificações de componentes.
Novos modelos precisam de relatórios próprios e testes relevantes às suas hipóteses.

## English

Run `npm test` with Node 22+. Integrity checks verify structure, syntax, translations,
paths and preservation of supplied numerical code. They do not establish scientific
validity of any imported application. The ideal RC template is compared with the
closed-form first-order solution, including initial conditions, transients, 5τ,
negative inputs, equilibrium, dimensional scaling, RK4 convergence, energy balance,
bounds and invalid values. Parameters and numerical tolerances are listed above.
No independent simulator comparison or experimental validation is claimed.
