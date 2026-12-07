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

| Modelo | Relatório | Limite da evidência |
|---|---|---|
| Template RC | seção abaixo | solução analítica de primeira ordem |
| RC/RL/RLC | [linear-circuits.md](validation/linear-circuits.md) | comparação analítica, energia e convergência |
| Nodal resistivo | [nodal-analysis.md](validation/nodal-analysis.md) | soluções conhecidas, KCL e potência |
| Nodal fasorial | [nodal-analysis-ac.md](validation/nodal-analysis-ac.md) | fasores analíticos, ressonância e potência complexa |
| BJT Gummel–Poon transitório | [xyce-opampal-transient/results.md](validation/benchmarks/xyce-opampal-transient/results.md) | deck original OPAMPAL, XyceNF 7.10.0 e Node; similaridade, correlação e erros agregados; um deck, sem equivalência geral |
| Subcircuitos BJT Gummel–Poon transitórios | [xyce-gp-subcircuits-transient/results.md](validation/benchmarks/xyce-gp-subcircuits-transient/results.md) | latch MCNC hierárquico e RCA, XyceNF 7.10.0; latch diverge em dois traços e RCA usa adaptação explícita de `.options` só para EEVL |
| Modelos comerciais Diodes | [diodes-vendor-models/results.md](validation/benchmarks/diodes-vendor-models/results.md) | modelos originais representativos em transiente comparados com XyceNF 7.10.0, incluindo AS2333 nos dialetos LTspice e PSpice; os arquivos e decks permanecem fora do repositório; não representa cobertura do catálogo completo |
| Macromodelos TI de amp-op | [ti-opamp-models/results.md](validation/benchmarks/ti-opamp-models/results.md) | TLV9062 validado em ponto DC, varredura e transiente vs. XyceNF 7.10.0; LMx58/LM2904 falha nos dois motores na mesma bancada; bibliotecas proprietárias permanecem fora do repositório |
| Compatibilidade de novos modelos comerciais | [vendor-model-smoke/results.md](validation/benchmarks/vendor-model-smoke/results.md) | testes locais do parser/DC/transiente para BAT54S, BAV70W e IRFR6215; sem referência independente, sem alegação de precisão; um parâmetro físico do BAT54S ainda bloqueia AC/transiente |
| MOSFET nível 1 em subcircuito/transiente | [xyce-mos1-transient/results.md](validation/benchmarks/xyce-mos1-transient/results.md) | fixture inspirada em topologia da regressão Xyce, XyceNF 7.10.0; saída transitória diverge e não valida equivalência de modelo |
| LT como quadripolo | [transmission-line.md](validation/transmission-line.md) | linha sem perdas, Ferranti, limites, π/cascata, resíduos e balanço de potência; sem medições ou simulador independente |
| Magnetostática | [magnetostatics.md](validation/magnetostatics.md) | soluções analíticas (Ampère, Biot–Savart), simetria, superposição e convergência; sem FEM nem medições |
| Eletrostática | [electrostatics.md](validation/electrostatics.md) | soluções analíticas (Coulomb, Gauss), E = −∇V, simetria e superposição; sem FEM nem medições |
| Modulação digital M-ária | [digital-modulation.md](validation/digital-modulation.md) | função Q/erfc por quadratura, normalização/Gray, Craig, Cho–Yoon, erro de fase e consistência Monte Carlo; sem hardware de RF |
| ADC: Amostragem e quantização | [adc-sampling-quantization.md](validation/adc-sampling-quantization.md) | quantizadores mid-tread/mid-rise/truncate, aliasing analítico/FFT, SQNR/ENOB e filtro Butterworth 2ª ordem; sem hardware de aquisição |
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

`npm test` usa apenas Node.js (22+). `scripts/check.mjs` verifica sintaxe JS e
scripts inline, JSON, chaves e placeholders de tradução, metadados, arquivos,
identificadores únicos, categorias, links locais e dimensões dos PNGs.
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
