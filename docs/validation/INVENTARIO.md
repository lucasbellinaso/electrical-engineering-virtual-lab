# Inventário de evidências de validação (V0)

<!-- Gerado por scripts/build-validation-inventory.mjs a partir de docs/validation/inventario/*.json. Não edite à mão. -->

Etapa V0 do plano de validação numérica (PR #1101): catalogar a evidência que já existe antes de escrever ensaios novos. Este inventário **não reexecuta** referências externas, não altera tolerâncias nem a classificação do catálogo e não é, por si, evidência nova. Cada afirmação numérica cita o arquivo e a linha de onde veio (campo `fontes` no JSON). Os critérios gerais ficam em [VALIDATION.md](../VALIDATION.md).

Legenda. **Nível**: `analitico` (solução fechada), `referencia-independente` (ferramenta externa ou formulação separada do motor; o tipo diz qual), `regressao` (guarda de não mudança, sem referência independente), `desempenho`, `diagnostico` (estudo para explicar uma diferença). **Tipo da referência**: `externa` (outra ferramenta), `analitica`, `interna-independente` (formulação separada escrita no repositório; pode compartilhar dados e parte do código, então não conta como ferramenta externa). **Ação proposta**: `reusar` (não repetir), `reexecutar`, `ampliar` (há lacuna registrada), `novo`, `adiar`. Prioridade e ação são propostas para revisão.

## Resumo

| Frente | Casos | Validado no escopo | Regressão passou | Divergente | Inconclusivo | Outros | Com teste no `npm test` | Referência externa reexecutada no CI | Ação `ampliar`/`novo` |
|---|---|---|---|---|---|---|---|---|---|
| [SEP: fluxo de potência, faltas, RMS e EMT](#frente-sep) | 31 | 30 | 1 | 0 | 0 | 0 | 27 | 0 | 6 |
| [FastSim: conversores, acionamentos, máquinas e eletrotérmica](#frente-fastsim-conversores) | 39 | 20 | 14 | 1 | 4 | 0 | 27 | 0 | 13 |
| [FastSim: blocos de controle, tempo discreto, eventos e subsistemas condicionados](#frente-fastsim-controle) | 18 | 0 | 18 | 0 | 0 | 0 | 18 | 0 | 12 |
| [FastSim: bibliotecas .evlib (origem, fixação por sha256, atualização e remote sem rede)](#frente-fastsim-bibliotecas-evlib) | 6 | 0 | 5 | 0 | 1 | 0 | 4 | 0 | 0 |

## Lacunas prioritárias

Casos com ação `ampliar` ou `novo` e prioridade P0 ou P1, com a primeira lacuna registrada. Ponto de partida das etapas V1 (controle e eventos), V3 (conversores) e V4 (SEP).

- **[SEP-IEEE13-FLUXO-OPENDSS](#sep-ieee13-fluxo-opendss)** (P1): «Ficam de fora: o regulador com o controle de tap (aqui os taps são fixos), o transformador da subestação, e o caminho pelo editor (Região SEP e arquivo .evlm)»
- **[SEP-IEEE30-FLUXO-OPENDSS](#sep-ieee30-fluxo-opendss)** (P1): «Não foi tentado: faltas assimétricas, sequência zero (o exemplo usa sequência zero = positiva) e os limites de potência reativa (Qmax/Qmin) dos geradores, que o OpenDSS foi mantido sem limite.»
- **[SEP-IEEE30-CURTO-OPENDSS](#sep-ieee30-curto-opendss)** (P1): «Não foi tentado: faltas assimétricas, sequência zero (o exemplo usa sequência zero = positiva)»
- **[SEP-WSCC9-RMS-INTEGRADOR-INDEPENDENTE](#sep-wscc9-rms-integrador-independente)** (P1): «Verificação do motor RMS no WSCC de 9 barras (não é validação contra a literatura)»
- **[SEP-RMS-EMT-INVERSOR-PLL](#sep-rms-emt-inversor-pll)** (P1): «A correção não alcança o comando realimentado; o contorno do capacitor de 20 µF fica.»
- **[FASTSIM-LIB-CC-CC](#fastsim-lib-cc-cc)** (P1): "Condução contínua. Com carga leve, o chaveado entra em condução descontínua e a tensão sobe acima de d Vin. O médio não representa isso"
- **[FASTSIM-FOC-MALHA-FECHADA](#fastsim-foc-malha-fechada)** (P1): "A sensibilidade remanescente da referência é comparável às diferenças entre simuladores; ampliar partida, carga, saturação e recuperação na implementação atual."
- **[FASTSIM-DAB-ZVS](#fastsim-dab-zvs)** (P1): "O ensaio não garante ZVS na partida, em toda a rampa ou em outras cargas. Os parâmetros de perda são ilustrativos."
- **[FASTSIM-RETIFICADOR-12-PULSOS](#fastsim-retificador-12-pulsos)** (P1): "O retificador completo ainda não está validado"
- **[FASTSIM-ELETROTERMICO-E-ENERGIA](#fastsim-eletrotermico-e-energia)** (P1): "Falta balanço energético completo e referência externa para perdas e térmica acoplada."
- **[FASTSIM-CTRL-ENABLE](#fastsim-ctrl-enable)** (P1): "a simulação recusa, com o nome do bloco, componente físico, `timer`, `pwm`, `carrier`, `acgen`, `gatedelay`, `deadtime`, blocos de código externo, integração de vários estágios e `nlss`"
- **[FASTSIM-CTRL-TRIGGER](#fastsim-ctrl-trigger)** (P1): "Só os passos que **começam na grade nominal** `dt` observam e confirmam o disparo"; "duas bordas dentro do mesmo `dt` contam uma só vez; o compilador avisa a aproximação."
- **[FASTSIM-CTRL-MULTITAXA-AGENDA](#fastsim-ctrl-multitaxa-agenda)** (P1): "Sem eventos, `Ts` e `offset` devem ser múltiplos inteiros de `dt`."

## Frente: SEP

SEP: fluxo de potência, faltas, RMS e EMT. Fonte: [docs/validation/inventario/sep.json](../../docs/validation/inventario/sep.json). Base consultada: `0157fd9be4c9` (2027-01-02).

Observações gerais:

- Nenhum workflow em .github/workflows roda OpenDSS, Octave, MATPOWER, pandapower ou SciPy (não há Python nem pip nos workflows); toda referência externa é comparada contra saída congelada (dss_ieee30.json, dss_volts_si.json, tests/fixtures/sep-case9.json) ou nem isso.
- O IEEE 13 contra o OpenDSS não tinha teste na V0 (só o script scripts/validacao-distribuicao/ieee13.mjs, sem tolerância de aprovação; reexecutado: 35 nós, 2,84e-5 pu e 0,0009°). Na V4 passou a ter tests/sep-ieee13-opendss.test.mjs.
- Várias comparações RMS × EMT (inversor com PLL, fonte shunt de fem, degraus da síncrona, ZIP no afundamento, curvas completas da síncrona) ficam só em scripts/emt-vs-rms/ e não são guardadas por teste; apenas a partida da síncrona e o motor de indução estão na suíte.
- A maioria das referências «independentes» é interna: EMT do próprio FastSim, RK4/Newton/varredura escritos nos testes. São independentes do algoritmo, mas compartilham dados e, no caso da EMT, parte do carregamento de componentes.
- Tolerâncias dos testes são mais folgadas que os resultados registrados nos relatórios (ex.: IEEE 30 NR 1e-5 pu no teste contra 2,7e-7 registrado; Zbus 2e-4 contra 5,2e-5; OpenDSS 5e-4 pu contra 2,8e-4; curto 1 % contra 0,75 %).
- Tolerância do PV do OpenDSS confirmada no JSON congelado: barra 5 em 1,00972 pu (pedido 1,01) e barra 2 em 1,04517 pu (pedido 1,045). O comentário do teste cita a barra 2 e o relatório a barra 5; as duas são verdadeiras.
- As versões da referência externa só estão registradas para o IEEE 30 (dss-python 0.15.7) e o case9 (NumPy 2.4.6, SciPy 1.18.0); para o IEEE 13 a versão do dss-python não está registrada.
- Três referências citadas como «Python» (40 redes sorteadas dos ramais, exemplo do regulador de tensão, tabela de bases) não estão versionadas no repositório.
- Testes catalogados reexecutados na V0 (02/01/2027, Node 22.24.0): 68 + 207 testes aprovados e tests/reference-examples.test.mjs com 43 aprovados; os scripts de scripts/emt-vs-rms/ não foram reexecutados.
- Lacunas confirmadas nos relatórios: controle de tap do IEEE 13 e caminho pelo editor/.evlm (SEP-VALIDACAO-RMS-EMT.md:41); IEEE 34 não tentado (SEP-VALIDACAO-RMS-EMT.md:41); IEEE 30 sem faltas assimétricas e sem Qmax/Qmin (SEP-IEEE30.md:72); PV do OpenDSS a 1,0097 em vez de 1,01 pu (SEP-IEEE30.md:69).

| Caso | Referência | Nível | Estado | Teste no `npm test` | Ação |
|---|---|---|---|---|---|
| [SEP-IEEE13-FLUXO-OPENDSS](#sep-ieee13-fluxo-opendss) IEEE 13 barras: fluxo trifásico desequilibrado contra o OpenDSS | OpenDSS (EPRI) via dss-python, arquivo IEEE13Nodeckt.dss do repositório dss-extensions/electricdss-tst (versão não registrada) | referencia-independente | validado no escopo | sim | ampliar (P1) |
| [SEP-IEEE30-FLUXO-OPENDSS](#sep-ieee30-fluxo-opendss) IEEE 30 barras: fluxo de potência do exemplo contra o OpenDSS (com e sem GD) | OpenDSS via dss-python (EPRI, BSD-3), montado a partir dos mesmos dados em pu (case_ieee30 do MATPOWER + despacho do artigo) (dss-python 0.15.7) | referencia-independente | validado no escopo | sim | ampliar (P1) |
| [SEP-IEEE30-CURTO-OPENDSS](#sep-ieee30-curto-opendss) IEEE 30 barras: corrente de curto trifásica franca por barra contra o estudo de falta do OpenDSS | OpenDSS via dss-python (estudo de falta, X′d = 0,3 pu na base de cada máquina, GD aberta, fonte ideal) (dss-python 0.15.7) | referencia-independente | validado no escopo | sim | ampliar (P1) |
| [SEP-IEEE30-FLUXO-NR-INDEPENDENTE](#sep-ieee30-fluxo-nr-independente) IEEE 30 barras: fluxo contra Newton–Raphson independente, solução publicada e despacho do artigo | Newton–Raphson independente escrito no auxiliar de teste (tests/helpers/ieee30-verification.mjs) (versão não registrada); Solução publicada no arquivo de dados case_ieee30 (MATPOWER, formato comum IEEE) (versão não registrada); Tabela I do artigo Chekembou et al., ETASR 16(2), 2026 (PSAT) (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P2) |
| [SEP-IEEE30-THEVENIN-ZBUS](#sep-ieee30-thevenin-zbus) IEEE 30 barras: impedância de Thévenin de sequência positiva por barra contra Zbus independente | Matriz Zbus montada e resolvida no auxiliar de teste (ybus/solveLinear em tests/helpers/ieee30-verification.mjs) (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P3) |
| [SEP-IEEE33-N1-VARREDURA](#sep-ieee33-n1-varredura) IEEE 33 barras (Baran–Wu): 33 cenários N-1 contra varredura radial independente | Varredura backward/forward radial em fasores de fase e unidades SI escrita no teste, sem módulos numéricos do EEVL (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P2) |
| [SEP-CASE9-FLUXO-SCIPY](#sep-case9-fluxo-scipy) MATPOWER case9: fluxo de sequência positiva contra solução polar independente em SciPy | SciPy root (hybr) em coordenadas polares, dados transcritos da tabela pública do case9 (MATPOWER 6.0) (NumPy 2.4.6, SciPy 1.18.0) | referencia-independente | validado no escopo | sim | reusar (P3) |
| [SEP-WSCC9-RMS-INTEGRADOR-INDEPENDENTE](#sep-wscc9-rms-integrador-independente) WSCC 9 barras: curvas de ângulo e tempo crítico da RMS contra integrador clássico independente | Integrador clássico independente (redução de Kron + RK4) escrito no teste (versão não registrada) | referencia-independente | validado no escopo | sim | ampliar (P1) |
| [SEP-RMS-EMT-SINCRONA-FALTA](#sep-rms-emt-sincrona-falta) RMS × EMT: síncrona de campo externo, falta de 60 ms com e sem abertura de linha (3ª ordem) | EMT trifásica do FastSim (mesmo circuito, steadyStart), sequência positiva por DFT de 1 ciclo (versão não registrada); Conta analítica de pequenas oscilações com fluxo congelado e termo de saliência (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P2) |
| [SEP-RMS-EMT-FONTE-SHUNT-FEM](#sep-rms-emt-fonte-shunt-fem) RMS × EMT: fonte shunt de tensão (fem constante) com máquina de ímãs e falta | EMT trifásica do FastSim (vsine3p com R-L em série) (versão não registrada) | referencia-independente | validado no escopo | não | reusar (P3) |
| [SEP-RMS-EMT-INVERSOR-PLL](#sep-rms-emt-inversor-pll) RMS × EMT: inversor com PLL e controle de P e Q, degrau de Q e afundamento a 0,66 pu | EMT trifásica do FastSim (icontrolled comandada pela malha P/Q com PLL) (versão não registrada) | referencia-independente | validado no escopo | não | ampliar (P1) |
| [SEP-RMS-EMT-MOTOR-INDUCAO](#sep-rms-emt-motor-inducao) RMS × EMT: motor de indução de 5 kW em afundamento por falta (4 durações e profundidades) | EMT trifásica do FastSim (steadyStart aplicado) (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P3) |
| [SEP-RMS-EMT-SINCRONA-DEGRAUS](#sep-rms-emt-sincrona-degraus) RMS × EMT: síncrona com degrau de −20 % no torque e de +5 % na tensão de campo | EMT trifásica do FastSim (versão não registrada) | referencia-independente | validado no escopo | não | reusar (P3) |
| [SEP-RMS-EMT-ZIP-AFUNDAMENTO](#sep-rms-emt-zip-afundamento) RMS × EMT: carga ZIP (cpl_ac3) em afundamento por falta, três misturas e três profundidades | EMT trifásica do FastSim (cpl_ac3) (versão não registrada) | referencia-independente | validado no escopo | não | ampliar (P2) |
| [SEP-RMS-CONTROLES-RK4](#sep-rms-controles-rk4) RMS: CER, OLTC e AVR desenhado contra cálculos independentes escritos nos testes | RK4 independente escrito no teste (CER e AVR) (versão não registrada); Sequência de manobras prevista com o equilíbrio independente de cada tap (OLTC) (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P2) |
| [SEP-RMS-MAQUINAS-RK4](#sep-rms-maquinas-rk4) RMS: síncrona de 3ª ordem, duas máquinas sem barra infinita e fonte shunt contra RK4 independente | RK4 independente com equações de eixo d/q ou redução de Kron escritas à mão nos testes (h = 0,1 ms) (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P3) |
| [SEP-RMS-NUCLEO-ANALITICO](#sep-rms-nucleo-analitico) RMS: núcleo clássico contra casos analíticos, ordem do Tustin e equivalência do cache da rede | Soluções analíticas (rotor isolado) e ode45 de tolerância apertada (versão não registrada); O próprio motor sem cache e sem Jacobiano guardado (networkCache: false, reuseJacobian: false) (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [SEP-CURTO-FORTESCUE-EMT](#sep-curto-fortescue-emt) Curto-circuito da Região SEP: fórmulas de sequência, ABC = 012 e seis circuitos contra a EMT | Fórmulas de sequência (Fortescue) e divisores escritos nos testes (versão não registrada); EMT do FastSim no mesmo desenho, depois que a componente contínua se extingue (versão não registrada) | analitico | validado no escopo | sim | reusar (P2) |
| [SEP-FLUXO-DESENHO-EMT](#sep-fluxo-desenho-emt) Fluxo da Região SEP desenhada (sequência positiva, ABC e 012) contra a EMT do mesmo desenho | Solução analítica de duas barras (versão não registrada); EMT do FastSim no mesmo desenho (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P2) |
| [SEP-FLUXO-SEQPOS-ANALITICO](#sep-fluxo-seqpos-analitico) Fluxo de sequência positiva e rede fasorial: casos analíticos de duas e três barras | Soluções analíticas e solução retangular especificada de três barras escritas nos testes (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [SEP-FLUXO-TRIFASICO-ANALITICO](#sep-fluxo-trifasico-analitico) Fluxo trifásico desequilibrado (ABC/012): equivalência, casos analíticos e EMT com cpl_ac3 | Fluxo de sequência positiva e solução analítica monofásica de duas barras (versão não registrada); EMT do FastSim com cpl_ac3 por fase em Y e Δ (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [SEP-VARREDURA-RADIAL-NEWTON](#sep-varredura-radial-newton) Varredura radial igual ao Newton e à varredura do livro-texto | Newton do próprio motor (versão não registrada); Varredura do livro-texto escrita no teste (correntes para trás, quedas para a frente) (versão não registrada) | regressao | validado no escopo | sim | reusar (P3) |
| [SEP-ALIMENTADOR-EXEMPLO-FLUXO-EMT](#sep-alimentador-exemplo-fluxo-emt) Alimentador de distribuição do exemplo: fluxo × EMT e Newton = varredura = 012 | EMT do FastSim no mesmo desenho (versão não registrada) | regressao | validado no escopo | sim | reusar (P3) |
| [SEP-LINHAS-KERSTING](#sep-linhas-kersting) Linhas com neutro e MRT: matrizes primitivas e reduzidas contra valores publicados (Kersting) e circuitos escritos à mão | Valores publicados em Kersting, Distribution System Modeling and Analysis (versão não registrada); Malhas e laços escritos à mão nos testes; EMT do FastSim (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P3) |
| [SEP-RAMAIS-FLUXO-CURTO](#sep-ramais-fluxo-curto) Ramais de uma e duas fases: divisor analítico, EMT e 40 redes sorteadas contra solução em Python | Divisor de tensão e V/Z escritos à mão (versão não registrada); EMT do FastSim no mesmo desenho (versão não registrada); Solução nodal independente em Python, por ponto fixo nas correntes (conferência avulsa) (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [SEP-MAQUINAS-FLUXO-CURTO-EMT](#sep-maquinas-fluxo-curto-emt) Máquinas no fluxo e no curto: equações de regime e EMT do mesmo desenho | Equações de regime da máquina e barra PV da rede equivalente (versão não registrada); EMT do FastSim (rede de 380 V, velocidade imposta) (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P3) |
| [SEP-REGULADOR-TENSAO](#sep-regulador-tensao) Regulador de tensão por degraus: posições fixas, relé automático, compensação de queda e tempo | Relação a e divisor escritos à mão; a·E/Z (versão não registrada); Varredura e relés escritos à parte, em Python (exemplo voltage-regulator) (versão não registrada); EMT do FastSim (versão não registrada) | analitico | validado no escopo | sim | reusar (P2) |
| [SEP-BASES-PU](#sep-bases-pu) Bases e pu da Região SEP: tabela da proposta conferida por cálculo independente | Outro cálculo em Python (não versionado) (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [SEP-HVDC-ELO-FLUXO-EMT](#sep-hvdc-elo-fluxo-emt) Elo HVDC ponto a ponto: fluxo CA/CC contra lei de Ohm/balanço e contra a EMT (modelo médio) | Lei de Ohm e balanço refeitos à parte no teste (versão não registrada); EMT do FastSim (média de 6 ciclos no fim de 0,6 s) (versão não registrada) | referencia-independente | validado no escopo | sim | reusar (P3) |
| [SEP-PARTIDA-EMT-REGIME](#sep-partida-emt-regime) Partida da EMT em regime: primeiro ciclo igual ao de regime e igual ao fluxo do mesmo desenho | EMT após longo assentamento e fluxo de potência do mesmo desenho (versão não registrada) | regressao | validado no escopo | sim | reusar (P3) |
| [SEP-EXEMPLOS-REFERENCIA-REGRESSAO](#sep-exemplos-referencia-regressao) Referências versionadas dos exemplos SEP (IEEE 30, IEEE 33, máquina/motor EMT e RMS, elo HVDC) | Números congelados do próprio motor (versão não registrada) | regressao | regressão passou | sim | reusar (P3) |

### SEP-IEEE13-FLUXO-OPENDSS

**IEEE 13 barras: fluxo trifásico desequilibrado contra o OpenDSS.** Fluxo trifásico desequilibrado (ABC) com cargas ZIP por fase em Y e Δ, linhas acopladas, ramais de uma e duas fases e regulador como tap fixo por fase.

- **Referência:** OpenDSS (EPRI) via dss-python, arquivo IEEE13Nodeckt.dss do repositório dss-extensions/electricdss-tst (versão não registrada). Tipo: externa. Reexecutada no CI: não.
- **Método:** O script monta a rede à mão no motor puro (matrizes por milha do OpenDSS, fase ausente como 10⁷ Ω) e compara as tensões de nó com a saída congelada do OpenDSS, com os taps publicados fixos (1,0625; 1,05; 1,06875) e ControlMode=OFF.
- **Tolerância:** Teste tests/sep-ieee13-opendss.test.mjs (V4, 02/01/2027): 35 nós, módulo ≤ 1e-4 pu e ângulo ≤ 0,006°, derivados da tolerância de convergência padrão da solução do OpenDSS (1e-4 pu), não alterada no caso; um passo de tap a mais em qualquer fase precisa exceder 10× a tolerância. O script continua só imprimindo os erros.
- **Escopo:** 35 tensões de nó do IEEE 13, taps fixos; sem transformador da subestação, sem controle de tap e sem passar pelo editor (Região SEP/.evlm).
- **Resultado registrado:** 35 tensões de nó: erro máximo 2,8·10⁻⁵ pu no módulo (nó 611.c) e 0,0009° no ângulo; sem os ZIP e Δ seria 3,4·10⁻³ pu. Reexecutado na V0 (02/01/2027, Node 22.24.0): 2,84e-5 pu e 0,0009°, 3 iterações.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Ficam de fora: o regulador com o controle de tap (aqui os taps são fixos), o transformador da subestação, e o caminho pelo editor (Região SEP e arquivo .evlm)»
  - «o teste usa o motor trifásico puro, com a fase ausente de um ramal como impedância de 10⁷ Ω»
  - «a tabela publicada em si não foi lida» (as tensões do OpenDSS batem com os valores publicados «de memória» a 10⁻³)
  - «O IEEE 34 não foi tentado.»
  - Inferido: a versão do dss-python usada para gerar dss_volts_si.json não está registrada (o IEEE 30 registra 0.15.7).
- **Ação proposta:** ampliar (P1). Evidência externa reproduzível e agora guardada por teste no npm test; o próprio relatório deixa de fora o controle de tap, o transformador da subestação e o caminho pelo editor/.evlm; IEEE 34 não tentado.
- **Evidência:** [docs/SEP-VALIDACAO-RMS-EMT.md](../../docs/SEP-VALIDACAO-RMS-EMT.md), [docs/SEP-THREE-PHASE-FLOW.md](../../docs/SEP-THREE-PHASE-FLOW.md), [scripts/validacao-distribuicao/ieee13.mjs](../../scripts/validacao-distribuicao/ieee13.mjs), [scripts/validacao-distribuicao/ieee13-opendss.py](../../scripts/validacao-distribuicao/ieee13-opendss.py), [scripts/validacao-distribuicao/IEEE13Nodeckt.dss](../../scripts/validacao-distribuicao/IEEE13Nodeckt.dss), [scripts/validacao-distribuicao/dss_volts_si.json](../../scripts/validacao-distribuicao/dss_volts_si.json), [scripts/validacao-distribuicao/dss_line_powers.json](../../scripts/validacao-distribuicao/dss_line_powers.json), [tests/sep-ieee13-opendss.test.mjs](../../tests/sep-ieee13-opendss.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/three-phase-flow.js`
- **Fontes:** `docs/SEP-VALIDACAO-RMS-EMT.md:15`, `docs/SEP-VALIDACAO-RMS-EMT.md:38`, `docs/SEP-VALIDACAO-RMS-EMT.md:39`, `docs/SEP-VALIDACAO-RMS-EMT.md:40`, `docs/SEP-VALIDACAO-RMS-EMT.md:41`, `scripts/validacao-distribuicao/ieee13.mjs:1`, `scripts/validacao-distribuicao/ieee13.mjs:59`, `scripts/validacao-distribuicao/ieee13.mjs:86`, `scripts/validacao-distribuicao/ieee13-opendss.py:5`, `scripts/validacao-distribuicao/ieee13-opendss.py:8`, `tests/sep-ieee13-opendss.test.mjs:10`

### SEP-IEEE30-FLUXO-OPENDSS

**IEEE 30 barras: fluxo de potência do exemplo contra o OpenDSS (com e sem GD).** Fluxo de sequência positiva da Região SEP desenhada (exemplo ieee30-gd-faltas.evlm), com taps fora do nominal em malha, barras PV por máquinas e GD como fonte de corrente.

- **Referência:** OpenDSS via dss-python (EPRI, BSD-3), montado a partir dos mesmos dados em pu (case_ieee30 do MATPOWER + despacho do artigo) (dss-python 0.15.7). Tipo: externa. Reexecutada no CI: não.
- **Método:** O motor resolve o exemplo e o teste compara tensão, ângulo, potência da fonte, perdas e Q de cada máquina com a saída congelada do OpenDSS; o teste não roda o OpenDSS.
- **Tolerância:** Teste: \|ΔV\| < 5e-4 pu e \|Δθ\| < 0,02° nas 30 barras; barras PV a 1e-6 pu no motor e a 5e-4 pu no OpenDSS; potência da fonte a 0,2 %; perdas a 0,5 %; Q das máquinas a 2 % + 100 kvar.
- **Escopo:** 30 barras, cenário sem falta, com a GD padrão (10 MW na barra 12 e 6 MW na 18) e sem GD; OpenDSS sem limites de Q nos geradores.
- **Resultado registrado:** Maior diferença de tensão 2,8e-4 pu (com GD) e 2,4e-4 pu (sem GD); ângulo 0,011°; fonte 194,57 × 194,38 MW e 212,04 × 211,82 MW; perdas 10,976 × 10,964 MW e 12,421 × 12,406 MW. Reexecutado na V0 (02/01/2027): 2,83e-4 pu e 0,0112° (barra 5).
- **Divergências registradas:** O PV do OpenDSS fecha com tolerância própria (1,0097 em vez de 1,01 pu na barra 5; 1,0452 em vez de 1,045 na barra 2), o que limita a concordância a ~3e-4 pu; Q das máquinas difere até 2 %.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Não foi tentado: faltas assimétricas, sequência zero (o exemplo usa sequência zero = positiva) e os limites de potência reativa (Qmax/Qmin) dos geradores, que o OpenDSS foi mantido sem limite.»
  - «A maior diferença de tensão (barra 5) vem do gerador PV do OpenDSS, que fecha a tensão com tolerância própria (1,0097 em vez de 1,01 pu)»
  - Inferido: pela tolerância do PV do OpenDSS, tolerâncias da ordem de 1e-6 pu contra o OpenDSS não têm sentido neste caso; o teste usa 5e-4 pu.
- **Ação proposta:** ampliar (P1). Comparação externa aprovada e guardada por teste, mas o relatório registra como não tentados os limites Qmax/Qmin, que importam para fluxo de transmissão.
- **Evidência:** [docs/SEP-IEEE30.md](../../docs/SEP-IEEE30.md), [scripts/validacao-ieee30/ieee30-opendss.py](../../scripts/validacao-ieee30/ieee30-opendss.py), [scripts/validacao-ieee30/ieee30-dados.mjs](../../scripts/validacao-ieee30/ieee30-dados.mjs), [scripts/validacao-ieee30/ieee30-motor.mjs](../../scripts/validacao-ieee30/ieee30-motor.mjs), [scripts/build-ieee30-example.mjs](../../scripts/build-ieee30-example.mjs), [scripts/validacao-ieee30/dss_ieee30.json](../../scripts/validacao-ieee30/dss_ieee30.json), [experiments/fast-sim/examples/ieee30-gd-faltas.evlm](../../experiments/fast-sim/examples/ieee30-gd-faltas.evlm), [scripts/lib/ieee30-data.mjs](../../scripts/lib/ieee30-data.mjs), [tests/sep-ieee30-opendss.test.mjs](../../tests/sep-ieee30-opendss.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-flow.js`, `assets/js/fastsim/sep-flow-network.js`, `assets/js/fastsim/sep-voltage-control.js`, `assets/js/power-systems/nodal-flow.js`
- **Fontes:** `docs/SEP-IEEE30.md:59`, `docs/SEP-IEEE30.md:61`, `docs/SEP-IEEE30.md:63`, `docs/SEP-IEEE30.md:64`, `docs/SEP-IEEE30.md:65`, `docs/SEP-IEEE30.md:66`, `docs/SEP-IEEE30.md:69`, `docs/SEP-IEEE30.md:70`, `docs/SEP-IEEE30.md:72`, `docs/SEP-IEEE30.md:73`, `tests/sep-ieee30-opendss.test.mjs:1`, `tests/sep-ieee30-opendss.test.mjs:25`, `tests/sep-ieee30-opendss.test.mjs:26`, `tests/sep-ieee30-opendss.test.mjs:33`, `tests/sep-ieee30-opendss.test.mjs:40`, `tests/sep-ieee30-opendss.test.mjs:41`, `tests/sep-ieee30-opendss.test.mjs:44`, `scripts/validacao-ieee30/dss_ieee30.json:2`, `scripts/validacao-ieee30/ieee30-opendss.py:5`

### SEP-IEEE30-CURTO-OPENDSS

**IEEE 30 barras: corrente de curto trifásica franca por barra contra o estudo de falta do OpenDSS.** Níveis de curto-circuito por barra (Thévenin 3×3, máquinas atrás de X′d, cargas como admitância pré-falta) da Região SEP.

- **Referência:** OpenDSS via dss-python (estudo de falta, X′d = 0,3 pu na base de cada máquina, GD aberta, fonte ideal) (dss-python 0.15.7). Tipo: externa. Reexecutada no CI: não.
- **Método:** Corrente trifásica franca de cada barra (29, a barra 1 é fonte ideal) do motor contra a saída congelada do OpenDSS; o teste exige também diferença > 1e-4 para provar que os cálculos são distintos.
- **Tolerância:** Teste: erro relativo < 1 % por barra.
- **Escopo:** Só faltas trifásicas francas, com X′d = 0,3 pu (hipótese do exemplo), GD aberta e fonte ideal.
- **Resultado registrado:** Até 0,75 %, motor sempre abaixo do OpenDSS.
- **Divergências registradas:** A causa da diferença de até 0,75 % não foi isolada (o motor liga a carga pelas tensões pré-falta e o OpenDSS pelas suas regras de carga).
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Não foi tentado: faltas assimétricas, sequência zero (o exemplo usa sequência zero = positiva)»
  - «não isolei a causa da diferença de até 0,75 %»
  - «Correntes de curto do IEEE 30 barras: não achei tabela publicada em fonte aberta»
- **Ação proposta:** ampliar (P1). Única comparação externa de curto-circuito do SEP, restrita à falta trifásica; faltas assimétricas e sequência zero não têm referência externa.
- **Evidência:** [docs/SEP-IEEE30.md](../../docs/SEP-IEEE30.md), [docs/SEP-SHORT-CIRCUIT.md](../../docs/SEP-SHORT-CIRCUIT.md), [scripts/validacao-ieee30/ieee30-opendss.py](../../scripts/validacao-ieee30/ieee30-opendss.py), [scripts/validacao-ieee30/ieee30-motor.mjs](../../scripts/validacao-ieee30/ieee30-motor.mjs), [scripts/validacao-ieee30/dss_ieee30.json](../../scripts/validacao-ieee30/dss_ieee30.json), [experiments/fast-sim/examples/ieee30-gd-faltas.evlm](../../experiments/fast-sim/examples/ieee30-gd-faltas.evlm), [tests/sep-ieee30-opendss.test.mjs](../../tests/sep-ieee30-opendss.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-short-circuit.js`, `assets/js/fastsim/sep-flow.js`, `assets/js/power-systems/nodal-flow.js`
- **Fontes:** `docs/SEP-IEEE30.md:67`, `docs/SEP-IEEE30.md:71`, `docs/SEP-IEEE30.md:72`, `docs/SEP-IEEE30.md:36`, `tests/sep-ieee30-opendss.test.mjs:49`, `tests/sep-ieee30-opendss.test.mjs:53`, `tests/sep-ieee30-opendss.test.mjs:54`, `tests/sep-ieee30-opendss.test.mjs:55`

### SEP-IEEE30-FLUXO-NR-INDEPENDENTE

**IEEE 30 barras: fluxo contra Newton–Raphson independente, solução publicada e despacho do artigo.** Fluxo da Região SEP com taps, ramos π e limite de reativo da barra 2, a partir do exemplo desenhado.

- **Referência:** Newton–Raphson independente escrito no auxiliar de teste (tests/helpers/ieee30-verification.mjs) (versão não registrada); Solução publicada no arquivo de dados case_ieee30 (MATPOWER, formato comum IEEE) (versão não registrada); Tabela I do artigo Chekembou et al., ETASR 16(2), 2026 (PSAT) (versão não registrada). Tipo: interna-independente, externa. Reexecutada no CI: não.
- **Método:** O teste resolve o exemplo e compara tensões e ângulos com o Newton independente (mesmos dados), com a solução publicada e com a geração da referência da Tabela I.
- **Tolerância:** Teste: NR independente \|ΔV\| < 1e-5 pu e \|Δθ\| < 2e-3°; solução publicada \|ΔV\| < 1,5e-3 pu e \|Δθ\| < 0,5°; Tabela I: P da referência a 1 %, tensões a 0,03 pu e ângulos a 0,02 rad.
- **Escopo:** Caso sem GD (Rs das máquinas → 0) e despacho do artigo; só regime.
- **Resultado registrado:** NR independente: \|ΔV\| ≤ 2,7e-7 pu, \|Δθ\| ≤ 1,2e-4°; solução publicada: \|ΔV\| ≤ 6,1e-4 pu, \|Δθ\| ≤ 0,43°, referência 260,95 vs 260,2 MW; Tabela I: 2,118 pu contra 2,115 (0,14 %).
- **Divergências registradas:** Tensões diferem até 0,012–0,024 pu da Tabela I do artigo, porque taps e limites de Q do PSAT não são publicados; não reproduzível.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «O exemplo é uma adaptação: não reproduz os resultados do artigo (que usa MATLAB/PSAT e estabilidade transitória).»
  - «As tensões diferem até 0,012–0,024 pu da Tabela I, porque os taps e limites de Q do PSAT não são publicados; não é reproduzível.»
  - Inferido: as tolerâncias do teste (1e-5 pu, 2e-3°) são bem mais folgadas que o resultado registrado (2,7e-7 pu, 1,2e-4°).
- **Ação proposta:** reusar (P2). Referência independente aprovada e guardada por teste em npm test; as lacunas (PSAT) não são reproduzíveis com dados abertos.
- **Evidência:** [docs/SEP-IEEE30.md](../../docs/SEP-IEEE30.md), [scripts/build-ieee30-example.mjs](../../scripts/build-ieee30-example.mjs), [experiments/fast-sim/examples/ieee30-gd-faltas.evlm](../../experiments/fast-sim/examples/ieee30-gd-faltas.evlm), [scripts/lib/ieee30-data.mjs](../../scripts/lib/ieee30-data.mjs), [scripts/lib/ieee30-example.mjs](../../scripts/lib/ieee30-example.mjs), [tests/fastsim-ieee30.test.mjs](../../tests/fastsim-ieee30.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-flow.js`, `assets/js/fastsim/sep-flow-network.js`, `assets/js/fastsim/sep-voltage-control.js`
- **Fontes:** `docs/SEP-IEEE30.md:11`, `docs/SEP-IEEE30.md:12`, `docs/SEP-IEEE30.md:13`, `docs/SEP-IEEE30.md:8`, `tests/fastsim-ieee30.test.mjs:52`, `tests/fastsim-ieee30.test.mjs:56`, `tests/fastsim-ieee30.test.mjs:63`, `tests/fastsim-ieee30.test.mjs:67`, `tests/fastsim-ieee30.test.mjs:96`, `tests/fastsim-ieee30.test.mjs:100`, `tests/helpers/ieee30-verification.mjs:60`

### SEP-IEEE30-THEVENIN-ZBUS

**IEEE 30 barras: impedância de Thévenin de sequência positiva por barra contra Zbus independente.** Níveis de curto por barra (Z1) com ramos π, taps, cargas como admitâncias pré-falta, máquinas atrás de X′d e referência ideal.

- **Referência:** Matriz Zbus montada e resolvida no auxiliar de teste (ybus/solveLinear em tests/helpers/ieee30-verification.mjs) (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Z1 de cada barra do motor contra a Zbus independente; faltas trifásicas por cenário contra V/Z1 clássico.
- **Tolerância:** Teste: erro relativo de Z1 < 2e-4; corrente de falta trifásica a 5 % de V/Z1 (diferença da saliência das máquinas).
- **Escopo:** Sequência positiva; sequência zero = positiva no exemplo; faltas trifásicas FLT2/4/5/8/12/18.
- **Resultado registrado:** Erro relativo máximo 5,2e-5.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «O artigo não traz correntes de curto-circuito (só tempos críticos de abertura), então as faltas não têm referência numérica nele.»
  - «a verificação segue sendo contra a Zbus independente (erro 5,2e-5)»
- **Ação proposta:** reusar (P3). Conferência independente aprovada e guardada por teste; a comparação externa de curto fica na entrada SEP-IEEE30-CURTO-OPENDSS.
- **Evidência:** [docs/SEP-IEEE30.md](../../docs/SEP-IEEE30.md), [experiments/fast-sim/examples/ieee30-gd-faltas.evlm](../../experiments/fast-sim/examples/ieee30-gd-faltas.evlm), [tests/fastsim-ieee30-faults.test.mjs](../../tests/fastsim-ieee30-faults.test.mjs), [tests/fastsim-ieee30.test.mjs](../../tests/fastsim-ieee30.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-short-circuit.js`, `assets/js/power-systems/nodal-flow.js`
- **Fontes:** `docs/SEP-IEEE30.md:14`, `docs/SEP-IEEE30.md:15`, `docs/SEP-IEEE30.md:36`, `tests/fastsim-ieee30-faults.test.mjs:12`, `tests/fastsim-ieee30-faults.test.mjs:31`, `tests/fastsim-ieee30-faults.test.mjs:36`, `tests/fastsim-ieee30-faults.test.mjs:44`

### SEP-IEEE33-N1-VARREDURA

**IEEE 33 barras (Baran–Wu): 33 cenários N-1 contra varredura radial independente.** Fluxo de sequência positiva do exemplo ieee33-contingencias.evlm por cenário (aberturas N-1, ilhas desenergizadas, demanda atendida e balanço).

- **Referência:** Varredura backward/forward radial em fasores de fase e unidades SI escrita no teste, sem módulos numéricos do EEVL (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Para cada um dos 33 casos (base + 32 aberturas), conectividade por busca a partir da barra 1 e varredura independente; compara tensões, perdas, P/Q atendidas e balanço.
- **Tolerância:** 1e-7 pu para tensão, 0,05 W para perdas ativas, 1 W/var para balanço (perdas do caso base conferidas a 0,001 kW de 202,677 kW).
- **Escopo:** Alimentador radial equilibrado, base 10 MVA/12,66 kV, cargas PQ constantes, interligações abertas; sem reconfiguração, proteção ou energia não suprida.
- **Resultado registrado:** Máximo desvio em todas as contingências: 1,52e-9 pu de tensão e 0,00572 W de perdas ativas; caso base Vmin 0,913090 pu, perdas 202,677 kW.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Limites: comparação numérica com implementação independente, não execução do MATPOWER/OpenDSS nem validação experimental.»
  - «Não há reconfiguração automática, GD ilhada, proteção dinâmica, duração de interrupção nem energia não suprida.»
- **Ação proposta:** reusar (P2). Referência independente aprovada com folga e guardada por teste; a falta de execução externa é menor para um alimentador equilibrado já coberto pelo OpenDSS no IEEE 13/30.
- **Evidência:** [docs/SEP-IEEE33.md](../../docs/SEP-IEEE33.md), [scripts/ieee33-contingencies.mjs](../../scripts/ieee33-contingencies.mjs), [scripts/build-ieee33-example.mjs](../../scripts/build-ieee33-example.mjs), [experiments/fast-sim/examples/ieee33-contingencias.evlm](../../experiments/fast-sim/examples/ieee33-contingencias.evlm), [scripts/lib/ieee33-data.mjs](../../scripts/lib/ieee33-data.mjs), [data/reference-examples.json](../../data/reference-examples.json), [tests/fastsim-ieee33.test.mjs](../../tests/fastsim-ieee33.test.mjs), [tests/fastsim-sep-contingency.test.mjs](../../tests/fastsim-sep-contingency.test.mjs), [tests/reference-examples.test.mjs](../../tests/reference-examples.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-flow.js`, `assets/js/fastsim/sep-contingency.js`, `assets/js/fastsim/scenarios.js`
- **Fontes:** `docs/SEP-IEEE33.md:64`, `docs/SEP-IEEE33.md:65`, `docs/SEP-IEEE33.md:69`, `docs/SEP-IEEE33.md:70`, `docs/SEP-IEEE33.md:76`, `docs/SEP-IEEE33.md:81`, `docs/SEP-IEEE33.md:82`, `docs/SEP-IEEE33.md:86`, `docs/SEP-IEEE33.md:87`, `docs/SEP-IEEE33.md:88`, `tests/fastsim-ieee33.test.mjs:22`, `tests/fastsim-ieee33.test.mjs:61`, `tests/fastsim-ieee33.test.mjs:81`, `tests/fastsim-ieee33.test.mjs:85`, `tests/fastsim-ieee33.test.mjs:88`

### SEP-CASE9-FLUXO-SCIPY

**MATPOWER case9: fluxo de sequência positiva contra solução polar independente em SciPy.** solveLoadFlow (Newton-Raphson e Gauss-Seidel) em 9 barras/3 geradores, com ramos π.

- **Referência:** SciPy root (hybr) em coordenadas polares, dados transcritos da tabela pública do case9 (MATPOWER 6.0) (NumPy 2.4.6, SciPy 1.18.0). Tipo: externa. Reexecutada no CI: não.
- **Método:** Newton e GS do EEVL comparados com a solução congelada na fixture; a referência não é execução do MATPOWER.
- **Tolerância:** Erro complexo máximo < 1e-8 pu e resíduo < 1e-10 pu.
- **Escopo:** 9 barras; só dados de entrada publicados.
- **Resultado registrado:** Referência com resíduo 2,89e-13 pu; Newton e GS abaixo de 1e-8 pu.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «A referência não é uma execução do MATPOWER, só utiliza os dados de entrada publicados.»
  - «Comparação contra o programa MATPOWER e escala maior ainda pendentes.»
- **Ação proposta:** reusar (P3). Evidência independente aprovada; a escala maior já tem IEEE 30 contra o OpenDSS.
- **Evidência:** [docs/SEP-REGION-ADAPTER.md](../../docs/SEP-REGION-ADAPTER.md), [docs/SEP-LOAD-FLOW.md](../../docs/SEP-LOAD-FLOW.md), [docs/SEP-STATUS.md](../../docs/SEP-STATUS.md), [scripts/reference/gen_sep_case9.py](../../scripts/reference/gen_sep_case9.py), [tests/fixtures/sep-case9.json](../../tests/fixtures/sep-case9.json), [tests/sep-case9.test.mjs](../../tests/sep-case9.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/load-flow.js`
- **Fontes:** `docs/SEP-REGION-ADAPTER.md:54`, `docs/SEP-REGION-ADAPTER.md:56`, `docs/SEP-REGION-ADAPTER.md:57`, `docs/SEP-REGION-ADAPTER.md:59`, `docs/SEP-REGION-ADAPTER.md:60`, `docs/SEP-LOAD-FLOW.md:54`, `docs/SEP-STATUS.md:17`, `tests/sep-case9.test.mjs:10`, `tests/sep-case9.test.mjs:18`, `scripts/reference/gen_sep_case9.py:1`

### SEP-WSCC9-RMS-INTEGRADOR-INDEPENDENTE

**WSCC 9 barras: curvas de ângulo e tempo crítico da RMS contra integrador clássico independente.** Dinâmica RMS (simulateRms, Tustin e ode45) com modelo clássico: falta trifásica na barra 7 e abertura da linha 5–7.

- **Referência:** Integrador clássico independente (redução de Kron + RK4) escrito no teste (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Compara as curvas de ângulo para 100, 150 e 250 ms de falta e o CCT por bisseção (resolução 0,5 ms), com H na base do sistema e na base de cada máquina; inclui a ligação fictícia da barra 1 nos dois.
- **Tolerância:** Teste: Δδ < 0,3° (ou 3° no caso instável de 250 ms); CCT motor × independente < 2 ms; ode45 × Tustin < 1 ms; passo fino < 1 ms; ponto de operação δ0 a 1e-6.
- **Escopo:** Modelo clássico; dados de máquina de Anderson & Fouad «de memória»; barra 1 como PV ligada a referência fictícia (j1 pu).
- **Resultado registrado:** Curvas: diferença máxima 0,024° (100 ms), 0,087° (150 ms) e 0,32° (250 ms, instável); CCT 149,6 ms (H na base do sistema) e 189,5 ms (base de cada máquina), coincidentes.
- **Divergências registradas:** O motor não aceita máquina na barra de referência; a ligação fictícia muda o CCT em 12 ms (162,0 ms sem ela; repositório MIT de terceiros informa 161 ms, só como ordem de grandeza).
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Verificação do motor RMS no WSCC de 9 barras (não é validação contra a literatura)»
  - «Dados de máquina (X′d 0,0608/0,1198/0,1813; H 23,64/6,4/3,01 s) vêm do livro de Anderson & Fouad, de memória, não de um artigo aberto verificado»
  - «Limite do motor encontrado: não aceita máquina na barra de referência, o que obriga a ligação fictícia (ela ancora o ângulo e muda o CCT em 12 ms neste caso).»
  - «Procurei referências Open Access para comparar a RMS (falta e abertura por tempo)» e não achou CCT publicado utilizável para o modelo clássico.
- **Ação proposta:** ampliar (P1). Verifica o motor, mas o próprio relatório diz que não é validação contra a literatura e que os dados vêm de memória; falta referência externa para estabilidade RMS.
- **Evidência:** [docs/SEP-IEEE30.md](../../docs/SEP-IEEE30.md), [tests/sep-rms-wscc9-verificacao.test.mjs](../../tests/sep-rms-wscc9-verificacao.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/rms-simulation.js`, `assets/js/power-systems/load-flow.js`
- **Fontes:** `docs/SEP-IEEE30.md:35`, `docs/SEP-IEEE30.md:37`, `docs/SEP-IEEE30.md:39`, `docs/SEP-IEEE30.md:40`, `docs/SEP-IEEE30.md:41`, `docs/SEP-IEEE30.md:42`, `docs/SEP-IEEE30.md:43`, `docs/SEP-IEEE30.md:44`, `tests/sep-rms-wscc9-verificacao.test.mjs:101`, `tests/sep-rms-wscc9-verificacao.test.mjs:115`, `tests/sep-rms-wscc9-verificacao.test.mjs:125`, `tests/sep-rms-wscc9-verificacao.test.mjs:126`, `tests/sep-rms-wscc9-verificacao.test.mjs:128`, `tests/sep-rms-wscc9-verificacao.test.mjs:132`

### SEP-RMS-EMT-SINCRONA-FALTA

**RMS × EMT: síncrona de campo externo, falta de 60 ms com e sem abertura de linha (3ª ordem).** Modelo RMS de 3ª ordem da wfsm (queda de fluxo e Xq) contra a EMT trifásica do mesmo circuito, sem ajuste de parâmetro.

- **Referência:** EMT trifásica do FastSim (mesmo circuito, steadyStart), sequência positiva por DFT de 1 ciclo (versão não registrada); Conta analítica de pequenas oscilações com fluxo congelado e termo de saliência (versão não registrada). Tipo: interna-independente, analitica. Reexecutada no CI: não.
- **Método:** Roda o circuito de 13,8 kV nos dois modos e compara período, amplitude de δ, tensão terminal e Δω fora de ±1 ciclo dos eventos; os testes da suíte só conferem a partida/regime e a concordância grosseira dos exemplos irmãos.
- **Tolerância:** Testes: regime Vt a 2e-3·13,8 kV e Pe a 5e-3·P0; exemplos irmãos M.speed com diferença < 15 % da excursão e M.d_delta < 25 %. As curvas completas não têm tolerância de aprovação (só scripts).
- **Escopo:** Rede forte, falta trifásica de 60 ms no terminal, máquina típica Xq = Xd; janela de 1,5 s.
- **Resultado registrado:** Período 0,596/0,593 s (0,5 %) e 0,718/0,714 s (0,6 %); amplitude ±44,5°/±41,6° e ±53,1°/±49,7° (+7 %); Vt erro eficaz 0,105 e 0,129 kV; δ erro eficaz 2,3° e 2,8°; Δω 0,0011 e 0,0012 pu. Com a falta 45° adiante: 41,6° × 42,7° (2,6 %).
- **Divergências registradas:** A EMT balança cerca de 7 % mais (razão 1,025 a 1,059 conforme a fase da falta); atribuído à componente contínua do estator e ao torque pulsante que a RMS não representa. Com o modelo clássico o período era 13 % diferente.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Tensão e potência da máquina na EMT (M.Vt, M.Pe) ainda não são registradas pelos exemplos irmãos (falta um medidor fasorial trifásico).»
  - «AVR em malha fechada na EMT: o steadyStart recusa fonte comandada por controlador»
  - «Não isolei a causa» da ondulação no dobro da frequência da oscilação na tensão da EMT.
  - Inferido: as curvas completas (falta e abertura, 2 s de EMT) ficam só nos scripts; a suíte guarda apenas o trecho rápido.
- **Ação proposta:** reusar (P2). Comparação feita sem ajuste e com causa da diferença investigada; a partida e os exemplos irmãos estão guardados por teste. Lacunas de Vt/Pe e AVR na EMT estão registradas.
- **Evidência:** [docs/SEP-EMT-VS-RMS.md](../../docs/SEP-EMT-VS-RMS.md), [docs/SEP-VALIDACAO-RMS-EMT.md](../../docs/SEP-VALIDACAO-RMS-EMT.md), [docs/SEP-RMS-ANATEM.md](../../docs/SEP-RMS-ANATEM.md), [scripts/emt-vs-rms/run.mjs](../../scripts/emt-vs-rms/run.mjs), [scripts/emt-vs-rms/run2.mjs](../../scripts/emt-vs-rms/run2.mjs), [scripts/emt-vs-rms/analyze.py](../../scripts/emt-vs-rms/analyze.py), [scripts/emt-vs-rms/causa-balanco.mjs](../../scripts/emt-vs-rms/causa-balanco.mjs), [scripts/build-emt-rms-examples.mjs](../../scripts/build-emt-rms-examples.mjs), [experiments/fast-sim/examples/maquina-rede-falta-emt.evlm](../../experiments/fast-sim/examples/maquina-rede-falta-emt.evlm), [experiments/fast-sim/examples/maquina-rede-falta-rms.evlm](../../experiments/fast-sim/examples/maquina-rede-falta-rms.evlm), [data/reference-examples.json](../../data/reference-examples.json), [tests/sep-emt-vs-rms.test.mjs](../../tests/sep-emt-vs-rms.test.mjs), [tests/fastsim-emt-rms-examples.test.mjs](../../tests/fastsim-emt-rms-examples.test.mjs), [tests/sep-rms-sincrona-3a-ordem.test.mjs](../../tests/sep-rms-sincrona-3a-ordem.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/rms-simulation.js`, `assets/js/fastsim/sep-rms.js`, `assets/js/fastsim/sep-rms-result.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/SEP-EMT-VS-RMS.md:3`, `docs/SEP-EMT-VS-RMS.md:4`, `docs/SEP-EMT-VS-RMS.md:5`, `docs/SEP-EMT-VS-RMS.md:8`, `docs/SEP-EMT-VS-RMS.md:12`, `docs/SEP-EMT-VS-RMS.md:13`, `docs/SEP-EMT-VS-RMS.md:15`, `docs/SEP-EMT-VS-RMS.md:17`, `docs/SEP-EMT-VS-RMS.md:20`, `docs/SEP-EMT-VS-RMS.md:24`, `docs/SEP-EMT-VS-RMS.md:35`, `docs/SEP-VALIDACAO-RMS-EMT.md:8`, `docs/SEP-VALIDACAO-RMS-EMT.md:9`, `docs/SEP-VALIDACAO-RMS-EMT.md:10`, `docs/SEP-VALIDACAO-RMS-EMT.md:24`, `docs/SEP-VALIDACAO-RMS-EMT.md:25`, `docs/SEP-VALIDACAO-RMS-EMT.md:43`, `docs/SEP-VALIDACAO-RMS-EMT.md:47`, `tests/sep-emt-vs-rms.test.mjs:2`, `tests/sep-emt-vs-rms.test.mjs:40`, `tests/sep-emt-vs-rms.test.mjs:41`, `tests/fastsim-emt-rms-examples.test.mjs:73`, `tests/fastsim-emt-rms-examples.test.mjs:74`

### SEP-RMS-EMT-FONTE-SHUNT-FEM

**RMS × EMT: fonte shunt de tensão (fem constante) com máquina de ímãs e falta.** Fonte shunt de tensão da RMS (kind=voltage, R e X em série) contra vsine3p com o mesmo R-L na EMT.

- **Referência:** EMT trifásica do FastSim (vsine3p com R-L em série) (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Falta trifásica de 60 ms (Rf 5 Ω) no terminal da máquina; compara partida e 1,5 s de resposta fora de um ciclo dos eventos.
- **Tolerância:** não registrado (comparação por script, sem teste).
- **Escopo:** fem constante (sem controle), máquina de ímãs sem saliência; rede de 13,8 kV, 300 MVA.
- **Resultado registrado:** Partida: tensão 0,9049 × 0,9046 pu, ângulo 4,59° × 4,81°; tensão da barra 0,0036 pu eficaz (0,007 máx.); ângulo da barra 0,46° eficaz; ângulo do rotor 2,3° eficaz (4,9° máx.) para excursão de 64°; balanço 6 % maior na EMT, período igual.
- **Divergências registradas:** Com fonte de corrente ideal (kind=current) a EMT deu tensões sem sentido; degrau na fem não foi comparado porque a EMT comandada por sinal parte do repouso e perde o sincronismo.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «a comparação com a fonte de corrente fica para quando houver G e B realistas em paralelo nos dois modos»
  - «Degrau na fem em vez de falta: a EMT comandada por sinal parte do repouso e a máquina perde o sincronismo na energização, então não foi comparada.»
  - Inferido: resultado só em script; nenhum teste da suíte guarda estes números.
- **Ação proposta:** reusar (P3). Caso coberto de forma mais completa pelo inversor com PLL (SEP-RMS-EMT-INVERSOR-PLL); reusar como histórico.
- **Evidência:** [docs/SEP-EMT-VS-RMS.md](../../docs/SEP-EMT-VS-RMS.md), [scripts/emt-vs-rms/inverter.mjs](../../scripts/emt-vs-rms/inverter.mjs), [scripts/emt-vs-rms/analyze_inverter.py](../../scripts/emt-vs-rms/analyze_inverter.py)
- **Implementação exercitada:** `assets/js/power-systems/rms-simulation.js`, `assets/js/fastsim/sep-rms.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/SEP-EMT-VS-RMS.md:46`, `docs/SEP-EMT-VS-RMS.md:47`, `docs/SEP-EMT-VS-RMS.md:48`, `docs/SEP-EMT-VS-RMS.md:49`, `docs/SEP-EMT-VS-RMS.md:50`

### SEP-RMS-EMT-INVERSOR-PLL

**RMS × EMT: inversor com PLL e controle de P e Q, degrau de Q e afundamento a 0,66 pu.** Fonte shunt comandada por blocos de controle (mesmos blocos nos dois modos) na RMS contra a EMT.

- **Referência:** EMT trifásica do FastSim (icontrolled comandada pela malha P/Q com PLL) (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Mesmo circuito nos dois modos, sem ajustar parâmetro; capacitor de 20 µF na barra nos dois modos como contorno; a EMT parte com aquecimento de 4 s.
- **Tolerância:** não registrado (comparação por script, sem teste).
- **Escopo:** Degrau de Q e afundamento a 0,66 pu, com o capacitor de 20 µF na barra.
- **Resultado registrado:** V no afundamento 0,6604 × 0,6623 pu; P 0,1439 × 0,1436 pu; Q 0,0752 × 0,0754 pu; V final 1,0142 × 1,0141; P volta a 2 % em 1,218 × 1,223 s.
- **Divergências registradas:** Erro da EMT com fonte de corrente ideal num nó só com indutores (esperado 377 V, resulta 344/290/12,8/0 V conforme R); a PR 829 corrige o caso mínimo mas não o comando realimentado: sem o capacitor a tensão no degrau de Q não responde (+0,0000 na EMT contra +0,0040 na RMS) e Q fica −0,118 pu aos 0,2 s contra +0,051.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «A correção não alcança o comando realimentado; o contorno do capacitor de 20 µF fica.»
  - «Com 5 µF a malha da EMT ainda não assenta.»
  - «O steadyStart da EMT recusa fonte comandada por sinal que não seja constante nem degrau, então o inversor em malha fechada e o AVR em malha fechada partem do repouso com um aquecimento de 4 s»
  - Inferido: resultado só em script; nenhum teste da suíte guarda estes números.
- **Ação proposta:** ampliar (P1). A concordância depende de um contorno na referência EMT (capacitor de 20 µF) por um erro da EMT registrado e não corrigido para comando realimentado; importa para RMS/EMT de conversores.
- **Evidência:** [docs/SEP-VALIDACAO-RMS-EMT.md](../../docs/SEP-VALIDACAO-RMS-EMT.md), [docs/SEP-RMS-INVERTER.md](../../docs/SEP-RMS-INVERTER.md), [scripts/emt-vs-rms/inversor-pll.mjs](../../scripts/emt-vs-rms/inversor-pll.mjs), [scripts/emt-vs-rms/repro-fonte-corrente-indutor.mjs](../../scripts/emt-vs-rms/repro-fonte-corrente-indutor.mjs), [experiments/fast-sim/examples/inverter-pll-pq.evlm](../../experiments/fast-sim/examples/inverter-pll-pq.evlm)
- **Implementação exercitada:** `assets/js/fastsim/sep-rms.js`, `assets/js/fastsim/sep-rms-control.js`, `assets/js/power-systems/rms-simulation.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/SEP-VALIDACAO-RMS-EMT.md:11`, `docs/SEP-VALIDACAO-RMS-EMT.md:26`, `docs/SEP-VALIDACAO-RMS-EMT.md:27`, `docs/SEP-VALIDACAO-RMS-EMT.md:28`, `docs/SEP-VALIDACAO-RMS-EMT.md:29`, `docs/SEP-VALIDACAO-RMS-EMT.md:30`, `docs/SEP-VALIDACAO-RMS-EMT.md:31`, `docs/SEP-VALIDACAO-RMS-EMT.md:32`, `docs/SEP-VALIDACAO-RMS-EMT.md:33`, `docs/SEP-VALIDACAO-RMS-EMT.md:34`, `scripts/emt-vs-rms/inversor-pll.mjs:17`

### SEP-RMS-EMT-MOTOR-INDUCAO

**RMS × EMT: motor de indução de 5 kW em afundamento por falta (4 durações e profundidades).** Motor de indução de 3ª ordem na RMS (torque de carga constante) contra a EMT do mesmo circuito.

- **Referência:** EMT trifásica do FastSim (steadyStart aplicado) (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Exemplos irmãos nos dois modos; compara o mínimo do desvio de velocidade M.speed = ω/ωs − 1 e o tempo de reaceleração; confere que a carga é a mesma nos dois modos.
- **Tolerância:** Teste: partida a 1e-3; mínimo do caso curto a 5e-4 de −3,04 % (RMS) e −3,10 % (EMT) e razão a 8 %; por cenário mínimos a 0,01 e razão a 5 %, reaceleração a 0,5 %; torque de carga a 1e-4.
- **Escopo:** Três cenários do exemplo (curto, longo, profundo) e quatro no script; RMS parte do ponto do fluxo (sem partida do repouso).
- **Resultado registrado:** Mínimo do desvio −3,04 % × −3,10 %; −6,08 % × −6,53 %; −13,6 % × −14,0 %; −22,6 % × −23,3 %; reaceleração 1,633 × 1,642 s e 2,267 × 2,276 s.
- **Divergências registradas:** Diferença de mínimo de 2 a 7 % entre os modos, atribuída ao fluxo do estator e ao torque pulsante que a RMS não representa.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Partida do motor de indução do repouso: a RMS parte do ponto do fluxo (velocidade de regime), então só o afundamento e a reaceleração foram comparados.»
  - «Ainda não comparado (evolução, não bloqueante): tensão terminal RMS, corrente, potência ativa e torque elétrico entre EMT e RMS»
- **Ação proposta:** reusar (P3). Comparação aprovada e guardada por teste na suíte; lacunas registradas como não bloqueantes.
- **Evidência:** [docs/SEP-VALIDACAO-RMS-EMT.md](../../docs/SEP-VALIDACAO-RMS-EMT.md), [scripts/emt-vs-rms/motor-inducao.mjs](../../scripts/emt-vs-rms/motor-inducao.mjs), [scripts/build-motor-examples.mjs](../../scripts/build-motor-examples.mjs), [experiments/fast-sim/examples/motor-afundamento-emt.evlm](../../experiments/fast-sim/examples/motor-afundamento-emt.evlm), [experiments/fast-sim/examples/motor-afundamento-rms.evlm](../../experiments/fast-sim/examples/motor-afundamento-rms.evlm), [data/reference-examples.json](../../data/reference-examples.json), [tests/fastsim-motor-afundamento-examples.test.mjs](../../tests/fastsim-motor-afundamento-examples.test.mjs), [tests/reference-examples.test.mjs](../../tests/reference-examples.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/rms-simulation.js`, `assets/js/fastsim/sep-rms.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/SEP-VALIDACAO-RMS-EMT.md:12`, `docs/SEP-VALIDACAO-RMS-EMT.md:42`, `docs/SEP-VALIDACAO-RMS-EMT.md:52`, `docs/SEP-VALIDACAO-RMS-EMT.md:54`, `docs/SEP-VALIDACAO-RMS-EMT.md:57`, `docs/SEP-VALIDACAO-RMS-EMT.md:59`, `docs/SEP-VALIDACAO-RMS-EMT.md:60`, `tests/fastsim-motor-afundamento-examples.test.mjs:55`, `tests/fastsim-motor-afundamento-examples.test.mjs:57`, `tests/fastsim-motor-afundamento-examples.test.mjs:58`, `tests/fastsim-motor-afundamento-examples.test.mjs:79`, `tests/fastsim-motor-afundamento-examples.test.mjs:80`, `tests/fastsim-motor-afundamento-examples.test.mjs:91`

### SEP-RMS-EMT-SINCRONA-DEGRAUS

**RMS × EMT: síncrona com degrau de −20 % no torque e de +5 % na tensão de campo.** Resposta da wfsm de 3ª ordem na RMS a degraus de torque mecânico e de campo (malha aberta) contra a EMT.

- **Referência:** EMT trifásica do FastSim (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Degraus aplicados no mesmo circuito nos dois modos; compara picos de Δω, Δδ e ΔVt final.
- **Tolerância:** não registrado (comparação por script, sem teste).
- **Escopo:** Degrau de torque e degrau de campo em malha aberta; AVR não rodado em malha fechada na EMT.
- **Resultado registrado:** Torque: Δω máx. 6,41·10⁻⁴ × 6,67·10⁻⁴ pu (4 %), Δδ máx. −0,0517 × −0,0527 rad (2 %), instantes dos picos iguais. Campo: ΔVt final +426,6 × +422,1 V (1 %), Δδ −0,01585 × −0,01604 rad.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «O AVR não foi rodado em malha fechada na EMT: o degrau de campo é a resposta a malha aberta que ele comanda.»
  - Inferido: resultado só em script; nenhum teste da suíte guarda estes números.
- **Ação proposta:** reusar (P3). Concordância de 1 a 4 % registrada sem ajuste; o AVR em malha fechada tem conferência independente em SEP-RMS-CONTROLES-RK4.
- **Evidência:** [docs/SEP-VALIDACAO-RMS-EMT.md](../../docs/SEP-VALIDACAO-RMS-EMT.md), [scripts/emt-vs-rms/maquina-degraus.mjs](../../scripts/emt-vs-rms/maquina-degraus.mjs)
- **Implementação exercitada:** `assets/js/power-systems/rms-simulation.js`, `assets/js/fastsim/sep-rms.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/SEP-VALIDACAO-RMS-EMT.md:13`, `docs/SEP-VALIDACAO-RMS-EMT.md:14`, `docs/SEP-VALIDACAO-RMS-EMT.md:35`, `docs/SEP-VALIDACAO-RMS-EMT.md:43`, `docs/SEP-VALIDACAO-RMS-EMT.md:44`

### SEP-RMS-EMT-ZIP-AFUNDAMENTO

**RMS × EMT: carga ZIP (cpl_ac3) em afundamento por falta, três misturas e três profundidades.** Carga ZIP da RMS (com piso zipVmin) contra a carga cpl_ac3 da EMT no afundamento.

- **Referência:** EMT trifásica do FastSim (cpl_ac3) (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Mesmo circuito nos dois modos com misturas Z, mista e P; compara V da carga na falta e a oscilação de δ; variável ZVMIN troca o piso.
- **Tolerância:** não registrado (comparação por script, sem teste).
- **Escopo:** Carga acima de 0,7 pu (validado); 0,48 e 0,16 pu registrados como divergentes.
- **Resultado registrado:** Acima de 0,7 pu: V da carga 0,7529 × 0,7535 pu (0,08 %); Z 0,7571 × 0,7574; P 0,7470 × 0,7480; δ a 0,5–2,4 %.
- **Divergências registradas:** 0,48 pu: V da carga −0,3 % a −2 %, δ 2 %; 0,16 pu: V −5 % a −17 %, δ 6 % (com zipVmin = 0,1 a tensão fecha em 0,3 % e δ difere 13 %).
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Carga ZIP abaixo de 0,5 pu: RMS e EMT tratam a carga de modo diferente (piso zipVmin da RMS × regularização do cpl_ac3); não confie nesse trecho.»
  - Inferido: resultado só em script; nenhum teste da suíte guarda estes números.
- **Ação proposta:** ampliar (P2). Validado acima de 0,7 pu, mas o relatório declara não confiável abaixo de 0,5 pu, faixa comum em faltas próximas.
- **Evidência:** [docs/SEP-VALIDACAO-RMS-EMT.md](../../docs/SEP-VALIDACAO-RMS-EMT.md), [docs/SEP-RMS-CANVAS.md](../../docs/SEP-RMS-CANVAS.md), [scripts/emt-vs-rms/zip-afundamento.mjs](../../scripts/emt-vs-rms/zip-afundamento.mjs)
- **Implementação exercitada:** `assets/js/power-systems/rms-simulation.js`, `assets/js/fastsim/sep-rms.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/SEP-VALIDACAO-RMS-EMT.md:17`, `docs/SEP-VALIDACAO-RMS-EMT.md:18`, `docs/SEP-VALIDACAO-RMS-EMT.md:46`, `docs/SEP-RMS-CANVAS.md:22`

### SEP-RMS-CONTROLES-RK4

**RMS: CER, OLTC e AVR desenhado contra cálculos independentes escritos nos testes.** Compensador estático (susceptância com inclinação, limites e atraso), OLTC (banda morta, atrasos, passos) e AVR proporcional na 3ª ordem com saliência.

- **Referência:** RK4 independente escrito no teste (CER e AVR) (versão não registrada); Sequência de manobras prevista com o equilíbrio independente de cada tap (OLTC) (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Degrau reativo numa barra de Thévenin (CER, dentro dos limites e saturado), sequência de taps para cima e para baixo (OLTC) e degrau de potência mecânica com AVR, comparados sinal a sinal.
- **Tolerância:** Teste: CER B < 2e-4 e V < 5e-5 pu, Vref a 1e-6; OLTC instantes a 0,11 s e tensão final a 1e-5 pu; AVR δ < 3e-4 rad, Pe < 1e-4, Vt < 2e-5, Efd < 1e-4, Vf0 a 0,1 %.
- **Escopo:** Redes mínimas (barra de Thévenin); sem comparação com a EMT.
- **Resultado registrado:** CER: B pior diferença 5,3·10⁻⁵ e 5·10⁻⁶ pu, V 1,4·10⁻⁵ e 2,6·10⁻⁵ pu; OLTC: mesmos taps e instantes a 0,11 s, tensão final a 10⁻⁵ pu; AVR: δ 1,9·10⁻⁵ rad numa oscilação de 0,26 rad, Pe 7,6·10⁻⁵, Vt 2,4·10⁻⁷, Efd 1,9·10⁻⁶.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «CER e OLTC na EMT: não há equivalente no tempo; foram conferidos só contra cálculos independentes (linhas da tabela), não contra a EMT.»
  - «O AVR foi conferido contra um integrador independente, não contra a EMT.»
- **Ação proposta:** reusar (P2). Conferência independente aprovada e guardada por teste; a falta de referência EMT/externa está registrada e depende de modelos que a EMT não tem.
- **Evidência:** [docs/SEP-VALIDACAO-RMS-EMT.md](../../docs/SEP-VALIDACAO-RMS-EMT.md), [docs/SEP-RMS-ANATEM.md](../../docs/SEP-RMS-ANATEM.md), [tests/sep-rms-svc-independente.test.mjs](../../tests/sep-rms-svc-independente.test.mjs), [tests/sep-rms-oltc-sequencia.test.mjs](../../tests/sep-rms-oltc-sequencia.test.mjs), [tests/sep-rms-avr-independente.test.mjs](../../tests/sep-rms-avr-independente.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/rms-simulation.js`, `assets/js/fastsim/sep-rms.js`, `assets/js/fastsim/sep-rms-control.js`
- **Fontes:** `docs/SEP-VALIDACAO-RMS-EMT.md:19`, `docs/SEP-VALIDACAO-RMS-EMT.md:20`, `docs/SEP-VALIDACAO-RMS-EMT.md:21`, `docs/SEP-VALIDACAO-RMS-EMT.md:44`, `docs/SEP-VALIDACAO-RMS-EMT.md:45`, `tests/sep-rms-svc-independente.test.mjs:52`, `tests/sep-rms-svc-independente.test.mjs:61`, `tests/sep-rms-oltc-sequencia.test.mjs:48`, `tests/sep-rms-oltc-sequencia.test.mjs:50`, `tests/sep-rms-avr-independente.test.mjs:76`, `tests/sep-rms-avr-independente.test.mjs:86`

### SEP-RMS-MAQUINAS-RK4

**RMS: síncrona de 3ª ordem, duas máquinas sem barra infinita e fonte shunt contra RK4 independente.** Modelo de 3ª ordem com saliência (e o clássico), máquina como referência do fluxo com centro de inércia, e fonte shunt comandada em corrente/tensão.

- **Referência:** RK4 independente com equações de eixo d/q ou redução de Kron escritas à mão nos testes (h = 0,1 ms) (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Degrau de potência mecânica numa rede de Thévenin (3ª ordem), falta de 120 ms entre duas máquinas de fem constante, e degraus de corrente e de fem na fonte shunt, comparados sinal a sinal.
- **Tolerância:** Teste: 3ª ordem δ < 2e-4 rad, Pe < 1e-4, Vt < 1e-5; duas máquinas ângulo relativo < 1,7e-4 rad, velocidades < 0,1 % do pico, partida a 0,1 %; fonte shunt ângulo < 2e-4 rad e tensão < 2e-4 pu.
- **Escopo:** Redes pequenas; sem amortecedores nem saturação; Rs não entra na rede da wfsm.
- **Resultado registrado:** 3ª ordem: δ dentro de 2·10⁻⁴ rad numa oscilação de mais de 0,1 rad; duas máquinas: 0,002° numa oscilação de 5,9°; fonte shunt: ângulo < 2·10⁻⁴ rad, tensão < 2·10⁻⁴ pu.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Limites: a resistência do estator Rs não entra na rede da wfsm (como antes); sem amortecedores (subtransitório) e sem saturação (§7).»
  - «não há aqui uma referência independente do modelo de dois eixos (um caso publicado de Kundur ou uma integração própria de dois eixos) para comparar.»
  - «Limites: a referência do fluxo é uma única máquina»
- **Ação proposta:** reusar (P3). Conferência independente aprovada e guardada por teste; a lacuna de modelo de dois eixos é de implementação futura.
- **Evidência:** [docs/SEP-RMS-ANATEM.md](../../docs/SEP-RMS-ANATEM.md), [docs/SEP-RMS-INVERTER.md](../../docs/SEP-RMS-INVERTER.md), [tests/sep-rms-sincrona-3a-ordem.test.mjs](../../tests/sep-rms-sincrona-3a-ordem.test.mjs), [tests/sep-rms-reference.test.mjs](../../tests/sep-rms-reference.test.mjs), [tests/sep-rms-inverter.test.mjs](../../tests/sep-rms-inverter.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/rms-simulation.js`, `assets/js/fastsim/sep-rms.js`
- **Fontes:** `docs/SEP-RMS-ANATEM.md:72`, `docs/SEP-RMS-ANATEM.md:74`, `docs/SEP-RMS-ANATEM.md:79`, `docs/SEP-RMS-ANATEM.md:96`, `docs/SEP-RMS-ANATEM.md:98`, `docs/SEP-RMS-ANATEM.md:99`, `docs/SEP-RMS-INVERTER.md:52`, `tests/sep-rms-sincrona-3a-ordem.test.mjs:80`, `tests/sep-rms-sincrona-3a-ordem.test.mjs:81`, `tests/sep-rms-reference.test.mjs:68`, `tests/sep-rms-reference.test.mjs:77`, `tests/sep-rms-reference.test.mjs:78`, `tests/sep-rms-inverter.test.mjs:94`, `tests/sep-rms-inverter.test.mjs:95`

### SEP-RMS-NUCLEO-ANALITICO

**RMS: núcleo clássico contra casos analíticos, ordem do Tustin e equivalência do cache da rede.** simulateRms: equilíbrio no ponto do fluxo, aceleração de rotor isolado, eventos no instante exato, ordem 2 do trapezoidal, e igualdade com e sem cache/Jacobiano guardado.

- **Referência:** Soluções analíticas (rotor isolado) e ode45 de tolerância apertada (versão não registrada); O próprio motor sem cache e sem Jacobiano guardado (networkCache: false, reuseJacobian: false) (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Casos analíticos e refinamento de passo; comparação do resultado com e sem cache da rede e Jacobiano reaproveitado.
- **Tolerância:** Casos analíticos 1e-8; refinamento δ 1e-6 rad e Δω 1e-7 pu; Tustin × ode45 erro de δ < 1e-4 com h = 1 ms; cache 1e-9 relativo e Jacobiano guardado 1e-8.
- **Escopo:** Redes pequenas; modelo clássico; a parte de cache é regressão (mesmo motor).
- **Resultado registrado:** Razão ≥ 8 ao quadruplicar o passo (ordem 2); Jacobiano guardado: diferença máxima 2,8e-10 (3 trechos) e 3,9e-12 (30 trechos).
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - «Sem validação externa de estabilidade»
  - «limitadores geram descontinuidade (o ode45 encolhe o passo e o Tustin perde ordem naquele instante); blocos amostrados e laços algébricos entre controlador e rede ainda não são tratados.»
- **Ação proposta:** reusar (P3). Base analítica aprovada e guardada por teste; a falta de validação externa é tratada em SEP-WSCC9-RMS-INTEGRADOR-INDEPENDENTE.
- **Evidência:** [docs/SEP-RMS.md](../../docs/SEP-RMS.md), [docs/SEP-RMS-PERFORMANCE.md](../../docs/SEP-RMS-PERFORMANCE.md), [tests/sep-rms.test.mjs](../../tests/sep-rms.test.mjs), [tests/sep-rms-cache-rede.test.mjs](../../tests/sep-rms-cache-rede.test.mjs), [tests/phasor-network-solver-cache.test.mjs](../../tests/phasor-network-solver-cache.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/rms-simulation.js`, `assets/js/power-systems/phasor-network.js`
- **Fontes:** `docs/SEP-RMS.md:70`, `docs/SEP-RMS.md:71`, `docs/SEP-RMS.md:72`, `docs/SEP-RMS.md:73`, `docs/SEP-RMS.md:66`, `docs/SEP-RMS.md:75`, `docs/SEP-RMS-PERFORMANCE.md:25`, `docs/SEP-RMS-PERFORMANCE.md:54`, `docs/SEP-RMS-PERFORMANCE.md:55`, `docs/SEP-RMS-PERFORMANCE.md:57`, `tests/sep-rms.test.mjs:5`, `tests/sep-rms.test.mjs:63`

### SEP-CURTO-FORTESCUE-EMT

**Curto-circuito da Região SEP: fórmulas de sequência, ABC = 012 e seis circuitos contra a EMT.** Solução com faltas desenhadas e níveis por barra (trifásica, fase-terra, bifásica, bifásica-terra), com cargas lineares e máquinas atrás da impedância transitória.

- **Referência:** Fórmulas de sequência (Fortescue) e divisores escritos nos testes (versão não registrada); EMT do FastSim no mesmo desenho, depois que a componente contínua se extingue (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Níveis da barra contra as fórmulas de sequência e faultCurrents, falta desenhada igual ao nível, ABC igual a 012, neutro isolado, e seis circuitos (Δ–Y com ag/bc/cag/abc, relógio 5 com neutro por resistor, núcleo acoplado e linha não transposta) contra a EMT.
- **Tolerância:** Fórmulas a 1e-9; EMT erro fasorial < 0,3 % (tol 3e-3) e 0,2° nas correntes de falta e tensões de todas as barras.
- **Escopo:** Regime senoidal com a falta; contribuição inicial das máquinas; não é cálculo por norma.
- **Resultado registrado:** Erro fasorial abaixo de 0,3 % nas correntes de falta e nas tensões de todas as barras (seis circuitos).
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - «Não é um cálculo por norma: não há fator de tensão c, corrente de pico nem corrente de interrupção da IEC 60909.»
  - «A contribuição das máquinas é a inicial, sem o decaimento. Conversores não têm limite de corrente.»
  - Inferido: faltas assimétricas não têm referência externa (o OpenDSS só conferiu faltas trifásicas no IEEE 30).
- **Ação proposta:** reusar (P2). Base analítica e consistência com a EMT aprovadas e guardadas por teste; a referência externa para faltas assimétricas é a ampliação de SEP-IEEE30-CURTO-OPENDSS.
- **Evidência:** [docs/SEP-SHORT-CIRCUIT.md](../../docs/SEP-SHORT-CIRCUIT.md), [docs/SEP-THREE-PHASE.md](../../docs/SEP-THREE-PHASE.md), [tests/sep-short-circuit.test.mjs](../../tests/sep-short-circuit.test.mjs), [tests/sep-three-phase.test.mjs](../../tests/sep-three-phase.test.mjs), [tests/sep-fault.test.mjs](../../tests/sep-fault.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-short-circuit.js`, `assets/js/fastsim/sep-flow-abc.js`, `assets/js/power-systems/nodal-flow.js`, `assets/js/fastsim/sep-flow.js`, `assets/js/power-systems/three-phase.js`
- **Fontes:** `docs/SEP-SHORT-CIRCUIT.md:36`, `docs/SEP-SHORT-CIRCUIT.md:37`, `docs/SEP-SHORT-CIRCUIT.md:41`, `docs/SEP-SHORT-CIRCUIT.md:42`, `docs/SEP-THREE-PHASE.md:50`, `docs/SEP-THREE-PHASE.md:53`, `tests/sep-short-circuit.test.mjs:40`, `tests/sep-short-circuit.test.mjs:71`, `tests/sep-short-circuit.test.mjs:90`, `tests/sep-short-circuit.test.mjs:104`, `tests/sep-short-circuit.test.mjs:105`, `tests/sep-short-circuit.test.mjs:106`

### SEP-FLUXO-DESENHO-EMT

**Fluxo da Região SEP desenhada (sequência positiva, ABC e 012) contra a EMT do mesmo desenho.** Fluxo por condutor a partir do desenho, com Δ–Y, relógio, tap, núcleo acoplado, terciário, linha não transposta, cargas por fase e chaves.

- **Referência:** Solução analítica de duas barras (versão não registrada); EMT do FastSim no mesmo desenho (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Três alimentadores em sequência positiva e oito desequilibrados fase a fase contra a EMT; cargas por fase e ZIP.
- **Tolerância:** Módulo a 0,2 % e ângulo a 0,15°; cargas por fase a 0,05 % e ZIP a 0,6 %.
- **Escopo:** Circuitos pequenos de teste; no EMT as três fases da carga usam o mesmo θ (o teste desconta esse desvio, exceto no ZIP).
- **Resultado registrado:** Aprovado nas tolerâncias (0,2 %/0,15°; 0,05 %; 0,6 %).
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - Inferido: a referência é a EMT do próprio FastSim; a concordância com ferramenta externa no desenho desequilibrado não existe (o IEEE 13 passou só pelo motor puro).
- **Ação proposta:** reusar (P2). Cobertura ampla de consistência fluxo × EMT guardada por teste; a ampliação externa pelo editor fica em SEP-IEEE13-FLUXO-OPENDSS.
- **Evidência:** [docs/SEP-FLOW-CANVAS.md](../../docs/SEP-FLOW-CANVAS.md), [tests/sep-flow-canvas.test.mjs](../../tests/sep-flow-canvas.test.mjs), [tests/sep-flow-canvas-abc.test.mjs](../../tests/sep-flow-canvas-abc.test.mjs), [tests/sep-flow-switch.test.mjs](../../tests/sep-flow-switch.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-flow.js`, `assets/js/fastsim/sep-flow-abc.js`, `assets/js/fastsim/sep-flow-network.js`, `assets/js/power-systems/nodal-flow.js`
- **Fontes:** `docs/SEP-FLOW-CANVAS.md:84`, `docs/SEP-FLOW-CANVAS.md:86`, `docs/SEP-FLOW-CANVAS.md:87`, `docs/SEP-FLOW-CANVAS.md:92`, `tests/sep-flow-canvas.test.mjs:31`, `tests/sep-flow-canvas.test.mjs:61`, `tests/sep-flow-canvas-abc.test.mjs:63`

### SEP-FLUXO-SEQPOS-ANALITICO

**Fluxo de sequência positiva e rede fasorial: casos analíticos de duas e três barras.** solveLoadFlow (Newton e Gauss-Seidel) com PQ, PV, limites de Q, ZIP, ilhas e não convergência; núcleo fasorial (Ybus, taps, bases).

- **Referência:** Soluções analíticas e solução retangular especificada de três barras escritas nos testes (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Casos analíticos, balanço de potência, invariância angular e rotações de ilhas.
- **Tolerância:** Verificação 1e-8 pu; resíduo padrão 1e-9; núcleo fasorial tipicamente 1e-12 pu.
- **Escopo:** Redes de duas e três barras.
- **Resultado registrado:** Aprovado nas tolerâncias.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - «Comparação contra o programa MATPOWER e escala maior ainda pendentes.»
- **Ação proposta:** reusar (P3). Base analítica aprovada e guardada por teste.
- **Evidência:** [docs/SEP-LOAD-FLOW.md](../../docs/SEP-LOAD-FLOW.md), [docs/SEP-PHASOR.md](../../docs/SEP-PHASOR.md), [tests/sep-load-flow.test.mjs](../../tests/sep-load-flow.test.mjs), [tests/sep-phasor.test.mjs](../../tests/sep-phasor.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/load-flow.js`, `assets/js/power-systems/phasor-network.js`, `assets/js/power-systems/per-unit.js`
- **Fontes:** `docs/SEP-LOAD-FLOW.md:50`, `docs/SEP-LOAD-FLOW.md:53`, `docs/SEP-LOAD-FLOW.md:54`, `docs/SEP-PHASOR.md:54`, `docs/SEP-PHASOR.md:56`, `tests/sep-load-flow.test.mjs:11`, `tests/sep-load-flow.test.mjs:37`

### SEP-FLUXO-TRIFASICO-ANALITICO

**Fluxo trifásico desequilibrado (ABC/012): equivalência, casos analíticos e EMT com cpl_ac3.** solveThreePhaseFlow com cargas ZIP por fase em Y (aterrado, com impedância, isolado) e Δ; rede ABC/012 com faltas estacionárias.

- **Referência:** Fluxo de sequência positiva e solução analítica monofásica de duas barras (versão não registrada); EMT do FastSim com cpl_ac3 por fase em Y e Δ (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Equivalência com sequência positiva, ABC contra 012 com matriz acoplada e defasagem de 30°, Jacobiano por diferenças finitas, balanço e o mesmo caso em EMT.
- **Tolerância:** EMT 0,2 % na tensão e 2 % na corrente; casos trifásicos da rede tipicamente 1e-10 pu.
- **Escopo:** Redes pequenas; sem PV, limites ou controles.
- **Resultado registrado:** Aprovado nas tolerâncias.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - «Barras PV não são suportadas»
  - «A CIs e a comparação independente em casos maiores, bem como transformadores Δ/Y e falta ideal, são etapas futuras.»
- **Ação proposta:** reusar (P3). Base analítica aprovada e guardada por teste; a comparação externa do motor trifásico é SEP-IEEE13-FLUXO-OPENDSS.
- **Evidência:** [docs/SEP-THREE-PHASE-FLOW.md](../../docs/SEP-THREE-PHASE-FLOW.md), [docs/SEP-THREE-PHASE.md](../../docs/SEP-THREE-PHASE.md), [tests/sep-three-phase-flow.test.mjs](../../tests/sep-three-phase-flow.test.mjs), [tests/sep-three-phase.test.mjs](../../tests/sep-three-phase.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/three-phase-flow.js`, `assets/js/power-systems/three-phase.js`
- **Fontes:** `docs/SEP-THREE-PHASE-FLOW.md:14`, `docs/SEP-THREE-PHASE-FLOW.md:53`, `docs/SEP-THREE-PHASE-FLOW.md:54`, `docs/SEP-THREE-PHASE-FLOW.md:55`, `docs/SEP-THREE-PHASE.md:53`, `docs/SEP-THREE-PHASE.md:54`, `tests/sep-three-phase-flow.test.mjs:46`, `tests/sep-three-phase-flow.test.mjs:72`

### SEP-VARREDURA-RADIAL-NEWTON

**Varredura radial igual ao Newton e à varredura do livro-texto.** Método backward/forward sweep (com admitância) em sequência positiva, ABC e 012.

- **Referência:** Newton do próprio motor (versão não registrada); Varredura do livro-texto escrita no teste (correntes para trás, quedas para a frente) (versão não registrada). Tipo: interna-independente, analitica. Reexecutada no CI: não.
- **Método:** Mesmos alimentadores resolvidos pelos dois métodos; iteração a iteração contra o livro-texto.
- **Tolerância:** não registrado no relatório (igualdade com o Newton).
- **Escopo:** Alimentadores com relógio e tap, ZIP, geração, cargas por fase, neutro isolado ou por resistor, secundário em Δ, três enrolamentos, linha não transposta e duas ilhas.
- **Resultado registrado:** Igual ao Newton e iteração a iteração igual ao livro-texto.
- **Divergências registradas:** Neutro isolado só com cargas de potência constante para com flow-sweep-singular (limitação do método).
- **Nível e estado:** regressao; validado no escopo.
- **Ação proposta:** reusar (P3). Consistência entre métodos guardada por teste; a validação externa de rede radial está no IEEE 33 e IEEE 13.
- **Evidência:** [docs/SEP-RADIAL-SWEEP.md](../../docs/SEP-RADIAL-SWEEP.md), [tests/sep-radial-sweep.test.mjs](../../tests/sep-radial-sweep.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/radial-sweep.js`, `assets/js/power-systems/load-flow.js`, `assets/js/power-systems/nodal-flow.js`
- **Fontes:** `docs/SEP-RADIAL-SWEEP.md:25`, `docs/SEP-RADIAL-SWEEP.md:26`, `docs/SEP-RADIAL-SWEEP.md:42`, `docs/SEP-RADIAL-SWEEP.md:43`, `tests/sep-radial-sweep.test.mjs:81`

### SEP-ALIMENTADOR-EXEMPLO-FLUXO-EMT

**Alimentador de distribuição do exemplo: fluxo × EMT e Newton = varredura = 012.** Exemplo de alimentador com ramais, resolvido no fluxo e no tempo a partir do mesmo desenho.

- **Referência:** EMT do FastSim no mesmo desenho (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Balanço, quedas no sentido da carga, Newton contra varredura e 012, e tensão RMS dos últimos 3 ciclos da EMT contra o fluxo.
- **Tolerância:** Newton = varredura = 012 a 1e-7; balanço a 1e-7; EMT a 0,3 % (3e-3).
- **Escopo:** Um exemplo do menu.
- **Resultado registrado:** Fluxo igual à EMT a menos de 0,3 % da tensão; Newton = varredura = 012 a 10⁻⁷.
- **Nível e estado:** regressao; validado no escopo.
- **Ação proposta:** reusar (P3). Consistência interna guardada por teste.
- **Evidência:** [docs/SEP-VALIDACAO-RMS-EMT.md](../../docs/SEP-VALIDACAO-RMS-EMT.md), [docs/SEP-LATERALS.md](../../docs/SEP-LATERALS.md), [tests/fastsim-distribution-feeder.test.mjs](../../tests/fastsim-distribution-feeder.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-flow.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/SEP-VALIDACAO-RMS-EMT.md:16`, `docs/SEP-LATERALS.md:81`, `tests/fastsim-distribution-feeder.test.mjs:28`, `tests/fastsim-distribution-feeder.test.mjs:36`, `tests/fastsim-distribution-feeder.test.mjs:43`

### SEP-LINHAS-KERSTING

**Linhas com neutro e MRT: matrizes primitivas e reduzidas contra valores publicados (Kersting) e circuitos escritos à mão.** Impedâncias de quatro condutores, redução de Kron, coeficientes de potencial, linha pelo condutor e pelo solo, ramais com neutro e MRT no fluxo e no curto.

- **Referência:** Valores publicados em Kersting, Distribution System Modeling and Analysis (versão não registrada); Malhas e laços escritos à mão nos testes; EMT do FastSim (versão não registrada). Tipo: externa, analitica. Reexecutada no CI: não.
- **Método:** Matrizes contra o livro; fluxo e curto de ramais e da MRT contra malhas escritas à mão (Newton, varredura, 012); exemplo no tempo.
- **Tolerância:** Kersting 5·10⁻⁴ Ω/milha (impedâncias) e 10⁻⁴ (coeficientes); malhas 10⁻⁶; neutro interrompido 10⁻⁵; MRT 10⁻⁶ na tensão e 10⁻⁴ na corrente; EMT 0,3 % (neutro) e 0,6 % na tensão do neutro (MRT).
- **Escopo:** Primeiro termo de Carson, solo homogêneo, R e L constantes.
- **Resultado registrado:** Aprovado nas tolerâncias.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Só o primeiro termo de Carson e solo homogêneo; R e L constantes com a frequência.»
  - «Os aterramentos são resistências independentes: o acoplamento pelo solo entre eletrodos próximos e as tensões de passo e de toque não são calculados.»
  - «A dinâmica RMS é de sequência positiva e não resolve uma MRT.»
- **Ação proposta:** reusar (P3). Referência publicada e casos escritos à mão aprovados e guardados por teste.
- **Evidência:** [docs/SEP-NEUTRAL.md](../../docs/SEP-NEUTRAL.md), [docs/SEP-MRT.md](../../docs/SEP-MRT.md), [tests/sep-neutral.test.mjs](../../tests/sep-neutral.test.mjs), [tests/sep-mrt.test.mjs](../../tests/sep-mrt.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-flow-abc.js`, `assets/js/power-systems/nodal-flow.js`, `assets/js/power-systems/radial-sweep.js`
- **Fontes:** `docs/SEP-NEUTRAL.md:33`, `docs/SEP-NEUTRAL.md:34`, `docs/SEP-NEUTRAL.md:38`, `docs/SEP-NEUTRAL.md:40`, `docs/SEP-MRT.md:46`, `docs/SEP-MRT.md:47`, `docs/SEP-MRT.md:49`, `docs/SEP-MRT.md:51`, `docs/SEP-MRT.md:55`, `docs/SEP-MRT.md:56`, `docs/SEP-MRT.md:57`, `tests/sep-neutral.test.mjs:35`, `tests/sep-mrt.test.mjs:24`

### SEP-RAMAIS-FLUXO-CURTO

**Ramais de uma e duas fases: divisor analítico, EMT e 40 redes sorteadas contra solução em Python.** Parâmetro phases em linhas, bancos e transformadores; fluxo e curto-circuito com as fases presentes.

- **Referência:** Divisor de tensão e V/Z escritos à mão (versão não registrada); EMT do FastSim no mesmo desenho (versão não registrada); Solução nodal independente em Python, por ponto fixo nas correntes (conferência avulsa) (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Tabela de conferência do relatório: matrizes, pinos, bancos, divisor analítico, alimentadores contra EMT, curto num ramal e 40 redes sorteadas fora da suíte.
- **Tolerância:** Matrizes 10⁻¹²; divisor 10⁻⁹; EMT 0,2 % e 0,15°; curto 10⁻⁷; redes sorteadas 6·10⁻¹¹ na tensão (avulsa); exemplo 0,3 %.
- **Escopo:** Redes de teste e o exemplo do alimentador.
- **Resultado registrado:** Aprovado nas tolerâncias; 40 redes sorteadas a 6·10⁻¹¹ na tensão.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - «conferência avulsa, fora da suíte: 6·10⁻¹¹ na tensão» (40 redes sorteadas)
  - «Fontes, rede equivalente e máquinas só existem com as três fases. Não há PV em ABC e 012.»
  - Inferido: o script Python das 40 redes sorteadas não está no repositório (scripts/ não tem esse arquivo).
- **Ação proposta:** reusar (P3). Casos analíticos e EMT guardados por teste; a conferência em Python é avulsa e não reprodutível pelo repositório.
- **Evidência:** [docs/SEP-LATERALS.md](../../docs/SEP-LATERALS.md), [tests/sep-laterals.test.mjs](../../tests/sep-laterals.test.mjs), [tests/fastsim-distribution-feeder.test.mjs](../../tests/fastsim-distribution-feeder.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-flow-abc.js`, `assets/js/fastsim/sep-short-circuit.js`, `assets/js/power-systems/radial-sweep.js`
- **Fontes:** `docs/SEP-LATERALS.md:73`, `docs/SEP-LATERALS.md:76`, `docs/SEP-LATERALS.md:77`, `docs/SEP-LATERALS.md:78`, `docs/SEP-LATERALS.md:79`, `docs/SEP-LATERALS.md:80`, `docs/SEP-LATERALS.md:81`, `docs/SEP-LATERALS.md:85`, `tests/sep-laterals.test.mjs:93`, `tests/sep-laterals.test.mjs:123`, `tests/sep-laterals.test.mjs:148`

### SEP-MAQUINAS-FLUXO-CURTO-EMT

**Máquinas no fluxo e no curto: equações de regime e EMT do mesmo desenho.** Máquinas síncronas e de indução no ponto de operação (controle de tensão, limites de Q) e no curto (tensão atrás da impedância transitória).

- **Referência:** Equações de regime da máquina e barra PV da rede equivalente (versão não registrada); EMT do FastSim (rede de 380 V, velocidade imposta) (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Solução contra as equações com e sem desequilíbrio, Newton = varredura, ABC = sequência positiva, e pré-falta e correntes de falta contra a EMT.
- **Tolerância:** Pré-falta < 0,2 %; correntes de falta < 0,3 % (ímãs), 0,4 % (com cargas RL e capacitor) e 2,5 % (indução e campo externo, componente inicial ajustada), em relação à maior corrente de fase.
- **Escopo:** Circuitos de teste pequenos.
- **Resultado registrado:** Aprovado nas tolerâncias.
- **Divergências registradas:** O erro de fase pré-falta da indução na EMT é de primeira ordem em dt (limite do acoplamento da máquina).
- **Nível e estado:** referencia-independente; validado no escopo.
- **Ação proposta:** reusar (P3). Consistência com equações e EMT guardada por teste.
- **Evidência:** [docs/SEP-MACHINES.md](../../docs/SEP-MACHINES.md), [tests/sep-flow-machines.test.mjs](../../tests/sep-flow-machines.test.mjs), [tests/sep-voltage-control.test.mjs](../../tests/sep-voltage-control.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-machine.js`, `assets/js/fastsim/sep-voltage-control.js`, `assets/js/fastsim/sep-short-circuit.js`
- **Fontes:** `docs/SEP-MACHINES.md:66`, `docs/SEP-MACHINES.md:67`, `docs/SEP-MACHINES.md:69`, `tests/sep-flow-machines.test.mjs:138`, `tests/sep-flow-machines.test.mjs:149`

### SEP-REGULADOR-TENSAO

**Regulador de tensão por degraus: posições fixas, relé automático, compensação de queda e tempo.** voltage_regulator no fluxo (sequência positiva, ABC, 012), no curto e no tempo.

- **Referência:** Relação a e divisor escritos à mão; a·E/Z (versão não registrada); Varredura e relés escritos à parte, em Python (exemplo voltage-regulator) (versão não registrada); EMT do FastSim (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Tabela de conferência do relatório: posições fixas, automático por fase, compensação de queda, curto, exemplo contra Python e sequência no tempo.
- **Tolerância:** 10⁻⁵ e 10⁻⁹ (posições fixas); 10⁻⁹ (compensação); 10⁻⁴ (curto); exemplo posições exatas e 10⁻⁶ pu; tempo posições exatas e 0,2 %; instante de troca 3 % do pico.
- **Escopo:** Só ligação em estrela; comutador ideal.
- **Resultado registrado:** Aprovado nas tolerâncias.
- **Divergências registradas:** Na simulação no tempo, tensão muito perto do limite da banda pode parar numa posição vizinha à do fluxo (erro de rede ~0,3 % com passo de 50 µs).
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - «Só a ligação em estrela. As ligações em triângulo aberto e fechado não têm modelo.»
  - Inferido: o script Python citado como referência do exemplo não está no repositório.
  - Inferido: este controle de tap não foi usado na comparação do IEEE 13 com o OpenDSS (taps fixos lá).
- **Ação proposta:** reusar (P2). Conferências guardadas por teste; é o modelo que falta exercitar no IEEE 13 (ampliação registrada naquela entrada).
- **Evidência:** [docs/SEP-VOLTAGE-REGULATOR.md](../../docs/SEP-VOLTAGE-REGULATOR.md), [tests/sep-voltage-regulator.test.mjs](../../tests/sep-voltage-regulator.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/voltage-regulator.js`
- **Fontes:** `docs/SEP-VOLTAGE-REGULATOR.md:3`, `docs/SEP-VOLTAGE-REGULATOR.md:38`, `docs/SEP-VOLTAGE-REGULATOR.md:42`, `docs/SEP-VOLTAGE-REGULATOR.md:43`, `docs/SEP-VOLTAGE-REGULATOR.md:45`, `docs/SEP-VOLTAGE-REGULATOR.md:49`, `docs/SEP-VOLTAGE-REGULATOR.md:52`, `docs/SEP-VALIDACAO-RMS-EMT.md:40`

### SEP-BASES-PU

**Bases e pu da Região SEP: tabela da proposta conferida por cálculo independente.** Cálculo de Zb e Ib por zona, mudança de base, impedância de placa, Δ/Y, tap, terciário e malha inconsistente.

- **Referência:** Outro cálculo em Python (não versionado) (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Valores numéricos da tabela (100 MVA; 230, 69 e 13,8 kV) conferidos no teste.
- **Tolerância:** não registrado no relatório.
- **Escopo:** Núcleo de bases.
- **Resultado registrado:** 251,02 A e 529 Ω; 836,74 A e 47,61 Ω; 4.183,70 A e 1,9044 Ω.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - Inferido: o cálculo em Python citado não está no repositório.
- **Ação proposta:** reusar (P3). Base aritmética simples, guardada por teste.
- **Evidência:** [docs/SEP-BASES.md](../../docs/SEP-BASES.md), [tests/sep-bases-core.test.mjs](../../tests/sep-bases-core.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/per-unit.js`
- **Fontes:** `docs/SEP-BASES.md:61`

### SEP-HVDC-ELO-FLUXO-EMT

**Elo HVDC ponto a ponto: fluxo CA/CC contra lei de Ohm/balanço e contra a EMT (modelo médio).** Fluxo híbrido CA/CC com estações conversoras e vsc_station (biblioteca eevl.hvdc) na EMT.

- **Referência:** Lei de Ohm e balanço refeitos à parte no teste (versão não registrada); EMT do FastSim (média de 6 ciclos no fim de 0,6 s) (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Comparação manual e por teste das potências CA e tensões CC das duas estações no regime.
- **Tolerância:** Potências CA a 1 %, tensões CC a 0,5 V e 1 V, perdas do elo a 2·10⁻³·\|P\|; lei de Ohm a 1e-6.
- **Escopo:** Um elo de 10 kW, 800 V; conversores sem perdas na EMT.
- **Resultado registrado:** P CA de S1 10 117,9 × 10 127,0 W; Vcc de S2 794,955 × 794,953 V; perdas 117,9 × 127,0 W (diferença de 9 W, 0,09 % de 10 kW, atribuída à discretização da EMT).
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - «Smax é só verificado no fluxo, e a falta CC e o disjuntor CC só existem na EMT»
- **Ação proposta:** reusar (P3). Consistência guardada por teste; possivelmente pertence à frente de conversores/HVDC e não ao fluxo CA.
- **Evidência:** [docs/SEP-HVDC-ELO.md](../../docs/SEP-HVDC-ELO.md), [docs/SEP-HYBRID-FLOW.md](../../docs/SEP-HYBRID-FLOW.md), [data/reference-examples.json](../../data/reference-examples.json), [tests/hvdc-elo-examples.test.mjs](../../tests/hvdc-elo-examples.test.mjs), [tests/sep-hybrid-flow.test.mjs](../../tests/sep-hybrid-flow.test.mjs), [tests/sep-hvdc-vsc-station.test.mjs](../../tests/sep-hvdc-vsc-station.test.mjs), [tests/sep-converter-station-independente.test.mjs](../../tests/sep-converter-station-independente.test.mjs)
- **Implementação exercitada:** `assets/js/power-systems/hybrid-flow.js`, `assets/js/power-systems/converter-station.js`, `assets/libraries/hvdc.evlib`
- **Fontes:** `docs/SEP-HVDC-ELO.md:25`, `docs/SEP-HVDC-ELO.md:29`, `docs/SEP-HVDC-ELO.md:30`, `docs/SEP-HVDC-ELO.md:32`, `docs/SEP-HVDC-ELO.md:38`, `docs/SEP-HVDC-ELO.md:43`, `tests/hvdc-elo-examples.test.mjs:64`, `tests/hvdc-elo-examples.test.mjs:67`, `tests/hvdc-elo-examples.test.mjs:69`

### SEP-PARTIDA-EMT-REGIME

**Partida da EMT em regime: primeiro ciclo igual ao de regime e igual ao fluxo do mesmo desenho.** steadyStart da EMT com linhas π, transformador Δ–Y, cargas, chaves e máquinas.

- **Referência:** EMT após longo assentamento e fluxo de potência do mesmo desenho (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Primeiro ciclo contra vários ciclos depois; tensões, escorregamento e ângulo contra o fluxo; falta após a partida contra a mesma falta após assentamento.
- **Tolerância:** não registrado no relatório.
- **Escopo:** Circuitos de teste; recusa fontes comandadas por sinal não constante.
- **Resultado registrado:** Aprovado (teste da suíte).
- **Divergências registradas:** O steadyStart recusa fonte comandada por controlador, o que obriga aquecimento nas comparações RMS × EMT com controle.
- **Nível e estado:** regressao; validado no escopo.
- **Lacunas:**
  - «settled só aceita constantes, degraus e uma senoide» (citado como limite em SEP-VALIDACAO-RMS-EMT).
- **Ação proposta:** reusar (P3). Pré-requisito das comparações RMS × EMT, guardado por teste.
- **Evidência:** [docs/SEP-EMT-START.md](../../docs/SEP-EMT-START.md), [tests/fastsim-steady-start.test.mjs](../../tests/fastsim-steady-start.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/runner.js`, `assets/js/fastsim/sep-flow.js`
- **Fontes:** `docs/SEP-EMT-START.md:50`, `docs/SEP-VALIDACAO-RMS-EMT.md:33`, `docs/SEP-VALIDACAO-RMS-EMT.md:43`

### SEP-EXEMPLOS-REFERENCIA-REGRESSAO

**Referências versionadas dos exemplos SEP (IEEE 30, IEEE 33, máquina/motor EMT e RMS, elo HVDC).** Os exemplos oficiais dão os números guardados em data/reference-examples.json (solução da região por id, sem depender do passo).

- **Referência:** Números congelados do próprio motor (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Regressão: recalcula cada exemplo e compara com a referência guardada; mudança deliberada exige --update com motivo.
- **Tolerância:** não registrado no relatório.
- **Escopo:** ieee30-gd-faltas, ieee33-contingencias, maquina-rede-falta-emt/rms, motor-afundamento-emt/rms, hvdc-elo-emt/fluxo.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027): 43 testes, 43 aprovados (inclui os seis exemplos SEP listados).
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - «Mudanças deliberadas no caso base precisam de nova versão do registro de referência.»
  - Inferido: guarda contra regressão, não é evidência de exatidão.
- **Ação proposta:** reusar (P3). Regressão útil para não repetir cálculo; não substitui as referências independentes.
- **Evidência:** [docs/SEP-IEEE30.md](../../docs/SEP-IEEE30.md), [docs/SEP-IEEE33.md](../../docs/SEP-IEEE33.md), [scripts/reference-examples.mjs](../../scripts/reference-examples.mjs), [data/reference-examples.json](../../data/reference-examples.json), [tests/reference-examples.test.mjs](../../tests/reference-examples.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/sep-flow.js`, `assets/js/fastsim/sep-rms.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/SEP-IEEE30.md:52`, `docs/SEP-IEEE33.md:82`, `docs/SEP-IEEE33.md:94`, `tests/reference-examples.test.mjs:1`, `tests/reference-examples.test.mjs:11`

#### Arquivos da frente deixados fora do inventário

- [docs/SEP-DESENHO-UNIFILAR.md](../../docs/SEP-DESENHO-UNIFILAR.md): Regras de desenho do unifilar (interface), sem comparação numérica.
- [docs/SEP-REGION-CANVAS.md](../../docs/SEP-REGION-CANVAS.md): Catálogo, persistência e interface da Região SEP; só conferências de compatibilidade e de desenho.
- [docs/SEP-RMS-CANVAS.md](../../docs/SEP-RMS-CANVAS.md): Adaptador e interface da RMS; as verificações citadas são coerência interna (Tustin × ode45, ramal contra equivalente escrito à mão) e o próprio relatório diz «sem validação contra programa externo» para os controladores.
- [docs/SEP-RMS-CONTROL.md](../../docs/SEP-RMS-CONTROL.md): AVR/regulador por blocos conferidos só por Tustin × ode45 e partida sem transitório; a conferência independente do AVR está em SEP-RMS-CONTROLES-RK4.
- [docs/SEP-STATUS.md](../../docs/SEP-STATUS.md): Índice de estado e próximas etapas; sem comparação própria (citado em SEP-CASE9-FLUXO-SCIPY).
- [docs/SEP-RMS-PERFORMANCE.md](../../docs/SEP-RMS-PERFORMANCE.md): Medidas de tempo não são validação numérica; só a equivalência com/sem cache foi catalogada (SEP-RMS-NUCLEO-ANALITICO).
- [scripts/emt-vs-rms/exemplos.mjs](../../scripts/emt-vs-rms/exemplos.mjs): Não aberto em detalhe; nenhum relatório cita resultado numérico dele.

## Frente: FastSim conversores

FastSim: conversores, acionamentos, máquinas e eletrotérmica. Fonte: [docs/validation/inventario/conversores.json](../../docs/validation/inventario/conversores.json). Base consultada: `0157fd9be4c9` (2027-01-02).

Observações gerais:

- Nenhum workflow em .github/workflows executa SciPy, OpenModelica, Scilab/Xcos ou ngspice; todas as referências externas estão congeladas em números de README ou em JSON (ex.: scripts/validation/fastsim-diode-merged/reference-results.json, fastsim-rectifier-12-pulse/openmodelica-1ms-metrics.json, fastsim-predictive-merged/accuracy-results.json). O Buck CCM/DCM foi executado uma vez em workflow de PR (OPENMODELICA.md:17, :44), não habilitado depois.
- No npm test só há comparação com referência independente congelada em tests/fastsim-diode-localization.test.mjs (raízes mpmath nas fixtures tests/fixtures/fastsim-diode-foc.json e fastsim-dab-extinction.json) e em tests/core-expm-taylor.test.mjs (dupla-dupla). Os demais testes citados usam fórmulas fechadas no próprio teste (buck-reference, crosscheck, library-cc-cc, library-inversores, audit-543) ou regressão/especificação (fastsim-dab, fastsim-buck-transition, reference-examples).
- Nenhum teste do npm lê os JSON de resultado em scripts/validation/fastsim-*; tests/fastsim-buck-transition.test.mjs importa só o gerador do modelo (scripts/validation/fastsim-buck-ccm-dcm/model.mjs) e tests/fastsim-expm-deviation.test.mjs e core-expm-taylor importam funções de scripts/validation/fastsim-expm-trajectories.mjs.
- Scripts de validação que rodam só com Node: na V3 (02/01/2027) entraram no npm test, por tests/fastsim-validation-scripts.test.mjs, fastsim-thermal-analytic, fastsim-pwm-gates, fastsim-clarke-park-analytic, fastsim-dab/check.mjs, fastsim-rectifier-12-pulse/analytic-rl.mjs e fastsim-induction/validate.mjs; fastsim-dab-recovery/compare.mjs falhava (withoutPeriodAnalyses escrevia analysisSwitch no amperímetro), foi corrigido e entrou com o passo de 100 ns.
- Reexecução na V0 (02/01/2027, Node v22.24.0, base 0157fd9b; não é relatório versionado): os testes citados passaram (156/156 em dois lotes, mais tests/reference-examples.test.mjs 43/43); pwm-gates, clarke-park-analytic (1,33e-15), analytic-rl (4,857e-7/1,011e-6 A) e induction/validate.mjs reproduziram os números dos README; thermal-analytic deu erro máx. 2,20e-13 °C (README registra 3,00e-12 °C) com o mesmo resíduo de energia 0,001667 J.
- Famílias da tabela V3 do plano (#1101): Sem evidência própria no repositório: boost e buck-boost com transitório/DCM/malha fechada (só regime analítico da biblioteca .evlib), DAB contra referência independente, inversores de biblioteca (2 níveis/NPC) contra referência externa, máquinas síncronas/PMSM/WFSM em conversor (não catalogadas aqui), eletrotérmico com referência externa, balanço de energia completo do acionamento, PV/MPPT contra referência externa.
- docs/validation/fastsim-componentes.md é citado por testes (ex.: tests/fastsim-igbt-reverse.test.mjs:1) mas não existe na main; fastsim-auditoria-543.md:3 explica que ficou no ramo docs/fastsim-componentes-validacao.
- docs/FAST-SIM.md:862 cita um estudo V2 de refinamento de diodos em scripts/validation/fastsim-diode-refinement, que só existe em commit histórico (link externo), não no clone.
- Quase todos os ensaios externos declaram não ter limite de aceite prévio ('exploratórios'); só halfbridge (1e-4 A/1e-3 V), threephase-* (0,03 A, 0,1 V, 1e-3 N·m, 1e-4 rad/s), pwm-gates, thermal-analytic e foc-control (1e-9) têm critério programado.
- Várias versões do OpenModelica foram usadas (1.26.1 e 1.28.0-dev.beta.1.19 a .1.29) e três de Scilab (2024.1.0, 2027.0.0); a maioria das bases é 7bc9490c ou a3f7b8d3, anteriores às mudanças de expmTaylor (#902) e de IGBT (#553): Inferido que os números históricos podem não refletir a main atual.

| Caso | Referência | Nível | Estado | Teste no `npm test` | Ação |
|---|---|---|---|---|---|
| [FASTSIM-BUCK-CCM-DCM](#fastsim-buck-ccm-dcm) Buck assíncrono com PI: transição CCM para DCM por degrau de carga | SciPy solve_ivp RK45 (planta, PI e PWM reimplementados em Python) (SciPy 1.17.0); OpenModelica DASSL (BuckOpenModelica.mo) (OpenModelica 1.26.1) | referencia-independente | validado no escopo | sim | reusar (P2) |
| [FASTSIM-BUCK-ANALITICO-PWM-PRESCRITO](#fastsim-buck-analitico-pwm-prescrito) Buck com PWM prescrito: CCM, fronteira e DCM contra solução analítica por trechos | Solução analítica ideal por trechos escrita no teste (versão não registrada) | analitico | regressão passou | sim | reusar (P3) |
| [FASTSIM-CROSSCHECK-BASICO](#fastsim-crosscheck-basico) Cruzamento básico: RLC, tf/dtf, mecânico, térmico, máquina de indução e Buck médio | ode45 do próprio EEVL (assets/js/core/ode.js) e timeresp (versão não registrada); Fórmulas fechadas e circuito equivalente fasorial no teste (versão não registrada) | analitico | regressão passou | sim | reusar (P3) |
| [FASTSIM-LIB-CC-CC](#fastsim-lib-cc-cc) Biblioteca .evlib CC-CC: buck, boost, buck-boost, bidirecional e ponte H (chaveado e médio) | Fórmula de regime Vo = G(d)·Vin/(1 + rL/(k²R)) e balanço de potência (versão não registrada) | analitico | regressão passou | sim | ampliar (P1) |
| [FASTSIM-LIB-INVERSORES](#fastsim-lib-inversores) Biblioteca .evlib de inversores: dois níveis e NPC (chaveado e médio) | Fórmula M·Vcc/(2√2·\|Z\|), KCL e balanço de potência (versão não registrada) | analitico | regressão passou | sim | ampliar (P2) |
| [FASTSIM-PWM-GATES](#fastsim-pwm-gates) Comandos PWM e tempo morto contra portadora analítica (F4, parte 1) | Expressões T(m+1)/4 da portadora triangular (versão não registrada) | analitico | validado no escopo | sim | reusar (P2) |
| [FASTSIM-XCOS-RL-PWM](#fastsim-xcos-rl-pwm) Planta RL com PWM: FastSim contra Scilab/Xcos | Scilab/Xcos (diagrama CLR, tolerâncias 1e-10/1e-10/1e-12) (Scilab 2027.0.0); Solução analítica por trechos (confere o Xcos) (versão não registrada) | referencia-independente | validado no escopo | não | reusar (P3) |
| [FASTSIM-HALFBRIDGE](#fastsim-halfbridge) Meia-ponte com diodos antiparalelos e portas comuns contra OpenModelica | OpenModelica (HalfBridge.mo, tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.23) | referencia-independente | validado no escopo | não | reusar (P3) |
| [FASTSIM-INVERSOR-MOTOR-PORTAS-COMUNS](#fastsim-inversor-motor-portas-comuns) Inversor trifásico e máquina de indução em malha aberta com portas comuns (F5) | OpenModelica (modelo gerado, noEvent nos diodos, tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.23 (om) e v1.28.0-dev.beta.1.24+gc4fe18b.cmake (demais)) | referencia-independente | validado no escopo | não | reusar (P2) |
| [FASTSIM-THREEPHASE-ZERO](#fastsim-threephase-zero) Extinção de corrente de diodo no tempo morto do inversor (caso com divergência registrada) | OpenModelica (condutância de bloqueio 1e-9 S, noEvent) (OpenModelica v1.28.0-dev.beta.1.24+gc4fe18b.cmake) | diagnostico | divergente | não | reusar (P3) |
| [FASTSIM-INDUCAO-MAQUINA-ISOLADA](#fastsim-inducao-maquina-isolada) Máquina de indução isolada: circuito equivalente fasorial, OpenModelica e formas de onda (F1) | Circuito equivalente fasorial (álgebra complexa) (versão não registrada); OpenModelica (modelos αβ próprios, tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.20+g920d726.cmake (regime) e v1.28.0-dev.beta.1.23+gb8f4677 (formas de onda)) | referencia-independente | validado no escopo | sim | reusar (P2) |
| [FASTSIM-INTEGRADORES-SINAL](#fastsim-integradores-sinal) Métodos dos integradores de sinal contra OpenModelica e solução analítica | OpenModelica (Signal.mo, Decay.mo, tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.23) | referencia-independente | validado no escopo | não | adiar (P3) |
| [FASTSIM-OMC-REPLAY-PLANTA](#fastsim-omc-replay-planta) Replay da planta inversor+motor com tensões de linha gravadas (OpenModelica) | OpenModelica DASSL (Replay.mo, tolerância 1e-9) (OpenModelica v1.28.0-dev.beta.1.19+ge970447.cmake) | referencia-independente | inconclusivo | não | reusar (P3) |
| [FASTSIM-FOC-MALHA-FECHADA](#fastsim-foc-malha-fechada) Acionamento FOC de 600 V em malha fechada (1 s) contra referência independente em Scilab | Scilab CLI, RK4 próprio com controlador, inversor ideal e máquina independentes (não Xcos) (Scilab 2027.0.0 (original) e Scilab CLI 2024.1.0.988271013 (reensaios)) | referencia-independente | inconclusivo | não | ampliar (P1) |
| [FASTSIM-FOC-CONTROLE-DISCRETO](#fastsim-foc-controle-discreto) Controlador FOC discreto: mesma especificação em OpenModelica e Scilab com entradas sintéticas (F3) | OpenModelica (reference.mo, reimplementação das mesmas equações) (OpenModelica v1.28.0-dev.beta.1.24+gc4fe18b.cmake); Scilab CLI (reference.sce) (Scilab 2024.1.0.988271013) | referencia-independente | validado no escopo | não | ampliar (P2) |
| [FASTSIM-FOC-BORDAS-DIAGNOSTICO](#fastsim-foc-bordas-diagnostico) FOC de 600 V: formas de onda entre amostras, bordas e replay alinhado (investigação) | Scilab CLI RK4 0,25 µs (malha independente e replay de portas) (Scilab CLI 2024.1.0.988271013); OpenModelica com estado e portas do FastSim (OpenModelica v1.28.0-dev.beta.1.24+gc4fe18b.cmake e 1.28.0-dev.beta.1.29+g92298d6.cmake) | diagnostico | inconclusivo | não | reusar (P3) |
| [FASTSIM-ACOPLAMENTO-PREDITIVO](#fastsim-acoplamento-preditivo) Predição de velocidade entre atualizações mecânicas: janelas alinhadas contra OpenModelica | OpenModelica partindo do estado capturado e com as portas da execução (tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.24+gc4fe18b.cmake (estudo) e v1.28.0-dev.beta.1.29+g92298d6.cmake (integrado)) | referencia-independente | validado no escopo | não | reusar (P3) |
| [FASTSIM-LOCALIZACAO-DIODO-PRECISA](#fastsim-localizacao-diodo-precisa) Localização precisa de extinção de diodos (FOC 600 V e DAB) contra OpenModelica e mpmath | OpenModelica, reinício local com eventos nas condições de condução (OpenModelica v1.28.0-dev.beta.1.29+g92298d6.cmake); mpmath 60 dígitos (exponencial aumentada e raiz da corrente) (mpmath 1.3.0) | referencia-independente | validado no escopo | sim | reusar (P2) |
| [FASTSIM-DAB-ZVS](#fastsim-dab-zvs) DAB com bateria: rampa de corrente e condições de ZVS antes das ligações | Referência de especificação (rampa prescrita) e verificação de sinais, sem simulador independente (versão não registrada) | regressao | regressão passou | sim | ampliar (P1) |
| [FASTSIM-SCR-RL-ANALITICO](#fastsim-scr-rl-analitico) Tiristor com carga RL e porta sempre ligada contra solução analítica | Solução fechada por trechos (t_on, t_off) (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [FASTSIM-RETIFICADOR-12-PULSOS](#fastsim-retificador-12-pulsos) Retificador controlado de 12 pulsos: evidências parciais | OpenModelica com MSL 4.1.0, IDA, tolerância 1e-7 (OpenModelica 1.28.0-dev.beta.1.29+g92298d6); ngspice (tentativa) (versão não registrada) | referencia-independente | inconclusivo | não | ampliar (P1) |
| [FASTSIM-CLARKE-PARK-ANALITICO](#fastsim-clarke-park-analitico) Blocos de Clarke e Park contra projeções trigonométricas (F2) | Projeções diretas sobre três eixos de fase (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [FASTSIM-TERMICO-ANALITICO](#fastsim-termico-analitico) Dissipador com potência prescrita: temperatura e energia contra solução analítica | T(t) = Tamb + P·Rth·(1 − e^(−t/(Rth·Cth))) e balanço por trapézio (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [FASTSIM-ELETROTERMICO-E-ENERGIA](#fastsim-eletrotermico-e-energia) Acoplamento eletrotérmico e balanço de energia do inversor | Próprio FastSim preditivo com passo térmico de 100 µs (versão não registrada); Ponto fixo analítico ΔT = 24 + 0,04 ΔT (IGBT) (versão não registrada) | analitico | validado no escopo | sim | ampliar (P1) |
| [FASTSIM-AUDIT543-TRANSFORMADOR](#fastsim-audit543-transformador) Transformador k = 1 e níveis (auditoria #543, item 1) | Forma fechada Ip = t/L1 + N²/RL (versão não registrada); cinductor + resistores explícitos (versão não registrada) | analitico | validado no escopo | sim | ampliar (P2) |
| [FASTSIM-AUDIT543-IGBT](#fastsim-audit543-igbt) IGBT convencional: condução reversa, perdas e meia ponte (auditoria #543, item 2) | Fórmulas fechadas e balanço de Tellegen (versão não registrada); Rede de primitivas SW + diodo + diodo antiparalelo (versão não registrada) | analitico | validado no escopo | sim | ampliar (P2) |
| [FASTSIM-AUDIT543-PARASITAS](#fastsim-audit543-parasitas) Resistências parasitas rser e rpar (auditoria #543, item 3) | Exponenciais fechadas e contabilidade de energia por trapézio (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [FASTSIM-AUDIT543-CORRENTE-INDUTOR](#fastsim-audit543-corrente-indutor) Corrente terminal do indutor com Rpar (auditoria #543, item 4) | Amperímetro em série, sonda de tensão independente e identidade de potência (versão não registrada) | analitico | validado no escopo | sim | reusar (P3) |
| [FASTSIM-EXPM-DISCRETIZACAO](#fastsim-expm-discretizacao) Exponencial da discretização (expmTaylor) contra exponencial em dupla-dupla nos exemplos | Exponencial em aritmética dupla-dupla no script, conferida com mpmath de 90 dígitos (não registrado (Node 22)) | referencia-independente | validado no escopo | sim | reusar (P3) |
| [FASTSIM-EXEMPLOS-REFERENCIA](#fastsim-exemplos-referencia) Exemplos oficiais como referência de regressão (dab-battery, buck, inverter-motor, retificadores, pv-boost) | Resultado congelado do próprio FastSim (versão por exemplo em data/reference-examples.json) | regressao | regressão passou | sim | reusar (P3) |
| [FASTSIM-PV-BOOST-MPPT](#fastsim-pv-boost-mppt) Gerador fotovoltaico e exemplo boost com MPPT (pv-boost-mrac) | De Soto por Lambert W contra bisseção; funções do modelo IEC (versão não registrada); Conversor médio contra chaveado no próprio FastSim (versão não registrada) | regressao | regressão passou | sim | ampliar (P2) |
| [FASTSIM-DESEMPENHO](#fastsim-desempenho) Tempos de execução: FastSim contra OpenModelica/FMU e variantes de acoplamento e localização | OpenModelica FMU 2.0 CVODE e executável DASSL (OpenModelica v1.28.0-dev.beta.1.23) | desempenho | validado no escopo | não | adiar (P3) |
| [FASTSIM-AUDITORIA-SF-F1-INSTANTE-MEDICAO](#fastsim-auditoria-sf-f1-instante-medicao) Auditoria Spice/FastSim F1: instante das medições elétricas | sin(2π·1000·t) no instante registrado (versão não registrada) | analitico | regressão passou | sim | reusar (P3) |
| [FASTSIM-AUDITORIA-SF-F2-LIMITE-ITERACOES](#fastsim-auditoria-sf-f2-limite-iteracoes) Auditoria Spice/FastSim F2: limite de iterações de dispositivos | Retificador de meia onda: vo = 9,3·100/100,001 V (versão não registrada) | analitico | regressão passou | sim | reusar (P3) |
| [FASTSIM-AUDITORIA-SF-F3-MEMORIA-DISCRETOS](#fastsim-auditoria-sf-f3-memoria-discretos) Auditoria Spice/FastSim F3: orçamento de memória dos sinais discretos | Contagem de números gravados feita à mão (72 no total, 36 discretos) (versão não registrada) | regressao | regressão passou | sim | reusar (P3) |
| [FASTSIM-AUDITORIA-SF-F4-DURACAO-EFETIVA](#fastsim-auditoria-sf-f4-duracao-efetiva) Auditoria Spice/FastSim F4: duração efetiva da simulação | steps = round(tStop/dt) e último ponto da grade de gravação calculados à mão (versão não registrada) | regressao | regressão passou | sim | reusar (P3) |
| [FASTSIM-MAQ-PMSM](#fastsim-maq-pmsm) Máquina síncrona de ímãs permanentes (pmsm): regime dq, saliência, Rc e fem | Solução algébrica dq em regime (com Ld, Lq e Rc), λ·ωe e 1,5·p·λ·iq escritas no teste (versão não registrada) | analitico | regressão passou | sim | ampliar (P2) |
| [FASTSIM-MAQ-WFSM](#fastsim-maq-wfsm) Máquina síncrona de campo externo (wfsm): fem, balanço, equivalência com a pmsm e degrau de campo contra RK4 | RK4 independente das equações dq com campo (h = 2e-5 s) escrito no teste (versão não registrada); Fasor por fase E/\|Rs + RL + jωe·Ls\| e tensão de linha √3·Maf·if·ωe (versão não registrada) | referencia-independente | regressão passou | sim | ampliar (P2) |
| [FASTSIM-MAQ-SINCRONA-GERADORES-PARALELO](#fastsim-maq-sincrona-geradores-paralelo) Máquina síncrona em sistema: três geradores wfsm em paralelo com regulação (exemplo) | Fasores da carga em Y sem neutro (Vn = ΣYk·Vk/ΣYk) e 20 N·m × 188,5 rad/s (versão não registrada); Mesmo exemplo com dt = 2e-4 s contra 1e-4 s (versão não registrada) | regressao | regressão passou | sim | ampliar (P2) |

### FASTSIM-BUCK-CCM-DCM

**Buck assíncrono com PI: transição CCM para DCM por degrau de carga.** Corrente no indutor, tensão de saída e razão cíclica de um Buck em malha fechada (PI amostrado a 100 µs, PWM 10 kHz) na passagem de CCM para DCM após retirada de carga aos 30 ms.

- **Referência:** SciPy solve_ivp RK45 (planta, PI e PWM reimplementados em Python) (SciPy 1.17.0); OpenModelica DASSL (BuckOpenModelica.mo) (OpenModelica 1.26.1). Tipo: externa. Reexecutada no CI: não.
- **Método:** Referências externas integram planta, PI e PWM próprios e comparam nos instantes de salvamento do FastSim (dt 2 e 1 µs, 0–80 ms); ensaio adicional com as 1.600 bordas do FastSim impostas ao OpenModelica. O teste do npm reconfere o PI discreto e as janelas CCM/DCM sem referência externa.
- **Tolerância:** Scripts externos: só imprimem métricas, sem limite automático de aprovação. Teste: duty do PI < 1e-11; iL mín. > 2 A em 20–30 ms; iL > −2 mA e fração em zero entre 30% e 50% em 70–80 ms; \|vo médio − 24\| < 0,2 V.
- **Escopo:** Um circuito (48→24 V, 1 mH, 100 µF, 100→~8 Ω), um conjunto de ganhos, Ron 1 mΩ, Roff 1 GΩ (referências com bloqueio ideal).
- **Resultado registrado:** SciPy: erro RMS/máx. iL 0,442/1,699 mA (2 µs) e 0,170/0,819 mA (1 µs); vo 1,139/4,032 mV e 0,436/2,007 mV. OpenModelica 1 µs: iL 0,442/1,699 e 0,170/0,819 mA; vo máx. 15,575 e 14,795 mV. PWM comum 0–80 ms: iL 0,000729/0,190 mA.
- **Divergências registradas:** Corrente mínima amostrada −0,692 mA (2 µs) e −0,190 mA (1 µs); OpenModelica avisou condições iniciais incompletas; a interpolação do exportador pode afetar máximos perto de eventos.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "A comparação não cobre tolerâncias físicas, perdas dos semicondutores, histerese, condução reversa real ou ruído."
  - "O ensaio e os gráficos são pontuais e não ficam habilitados como workflow das demais PRs."
  - Inferido: não há limite de aceite pré-registrado para a comparação externa; o teste do npm não compara com SciPy nem OpenModelica.
- **Ação proposta:** reusar (P2). Cobre o item Buck CCM/DCM com duas referências externas concordantes; basta citar e, se desejado, fixar critérios por grandeza antes de nova execução.
- **Evidência:** [scripts/validation/fastsim-buck-ccm-dcm/README.md](../../scripts/validation/fastsim-buck-ccm-dcm/README.md), [scripts/validation/fastsim-buck-ccm-dcm/OPENMODELICA.md](../../scripts/validation/fastsim-buck-ccm-dcm/OPENMODELICA.md), [scripts/validation/fastsim-buck-ccm-dcm](../../scripts/validation/fastsim-buck-ccm-dcm/README.md), [tests/fastsim-buck-transition.test.mjs](../../tests/fastsim-buck-transition.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/runner.js`, `assets/js/fastsim/engine.js`, `assets/js/fastsim/network.js`
- **Fontes:** `scripts/validation/fastsim-buck-ccm-dcm/README.md:3`, `scripts/validation/fastsim-buck-ccm-dcm/README.md:12`, `scripts/validation/fastsim-buck-ccm-dcm/README.md:32`, `scripts/validation/fastsim-buck-ccm-dcm/README.md:36`, `scripts/validation/fastsim-buck-ccm-dcm/README.md:41`, `scripts/validation/fastsim-buck-ccm-dcm/OPENMODELICA.md:3`, `scripts/validation/fastsim-buck-ccm-dcm/OPENMODELICA.md:21`, `scripts/validation/fastsim-buck-ccm-dcm/OPENMODELICA.md:27`, `scripts/validation/fastsim-buck-ccm-dcm/OPENMODELICA.md:38`, `scripts/validation/fastsim-buck-ccm-dcm/OPENMODELICA.md:44`, `tests/fastsim-buck-transition.test.mjs:22`, `tests/fastsim-buck-transition.test.mjs:33`

### FASTSIM-BUCK-ANALITICO-PWM-PRESCRITO

**Buck com PWM prescrito: CCM, fronteira e DCM contra solução analítica por trechos.** Tensão, corrente e instante de extinção do diodo de um Buck em malha aberta desde a partida, com três cargas fixas.

- **Referência:** Solução analítica ideal por trechos escrita no teste (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** runModel com dt 0,5 µs, 160 ciclos, eventos dt/256; compara cada amostra com a solução ideal e a extinção com a raiz analítica.
- **Tolerância:** Tensão < 2e-4 V; corrente < 2e-3 A; extinção dentro de um período de salvamento (0,5 µs); \|média − Vin·ganho\| < 0,1 V.
- **Escopo:** 2 Ω (CCM), 3,3 Ω (perto da fronteira, DCM) e 8 Ω (DCM); Ron 1e-6 Ω, Roff 1e7 Ω.
- **Resultado registrado:** Limites do teste (o valor medido não está registrado em relatório).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - Inferido: só malha aberta e PWM prescrito; não cobre boost nem buck-boost primitivos.
- **Ação proposta:** reusar (P3). Verificação analítica automática no npm test, complementar ao ensaio em malha fechada.
- **Evidência:** [scripts/validation/fastsim-buck-ccm-dcm/README.md](../../scripts/validation/fastsim-buck-ccm-dcm/README.md), [tests/fastsim-buck-reference.test.mjs](../../tests/fastsim-buck-reference.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/runner.js`, `assets/js/fastsim/network.js`
- **Fontes:** `scripts/validation/fastsim-buck-ccm-dcm/README.md:43`, `tests/fastsim-buck-reference.test.mjs:18`, `tests/fastsim-buck-reference.test.mjs:89`, `tests/fastsim-buck-reference.test.mjs:111`, `tests/fastsim-buck-reference.test.mjs:112`, `tests/fastsim-buck-reference.test.mjs:132`

### FASTSIM-CROSSCHECK-BASICO

**Cruzamento básico: RLC, tf/dtf, mecânico, térmico, máquina de indução e Buck médio.** Rede ZOH do FastSim contra ode45, fórmulas fechadas e circuito equivalente em casos elementares.

- **Referência:** ode45 do próprio EEVL (assets/js/core/ode.js) e timeresp (versão não registrada); Fórmulas fechadas e circuito equivalente fasorial no teste (versão não registrada). Tipo: interna-independente, analitica. Reexecutada no CI: não.
- **Método:** Oito casos no npm test; maxRel = maxAbs / pico da referência.
- **Tolerância:** RLC, mecânico e térmico: rel < 1e-9; máquina de indução s = 3%: torque médio rel < 0,03; Buck ideal: média de Vout rel < 1e-3 contra fórmula com Ron e < 1% contra D·Vin.
- **Escopo:** Máquina com velocidade fixa e parâmetros do teste; Buck com período fixo e comutação na grade de 1 µs.
- **Resultado registrado:** Limites do teste (valores impressos pelo teste, não registrados em relatório).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - Inferido: a tolerância de 3% no torque é folgada frente ao ensaio fasorial dedicado (FASTSIM-INDUCAO-MAQUINA-ISOLADA).
- **Ação proposta:** reusar (P3). Guarda-chuva de regressão já automático; não precisa ser repetido na campanha.
- **Evidência:** [tests/fastsim-crosscheck.test.mjs](../../tests/fastsim-crosscheck.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/devices.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `tests/fastsim-crosscheck.test.mjs:14`, `tests/fastsim-crosscheck.test.mjs:47`, `tests/fastsim-crosscheck.test.mjs:153`, `tests/fastsim-crosscheck.test.mjs:169`, `tests/fastsim-crosscheck.test.mjs:209`, `tests/fastsim-crosscheck.test.mjs:212`, `tests/fastsim-crosscheck.test.mjs:238`

### FASTSIM-LIB-CC-CC

**Biblioteca .evlib CC-CC: buck, boost, buck-boost, bidirecional e ponte H (chaveado e médio).** Regime permanente dos conversores da biblioteca eevl.cc_cc em malha aberta com carga resistiva, nos níveis médio e chaveado.

- **Referência:** Fórmula de regime Vo = G(d)·Vin/(1 + rL/(k²R)) e balanço de potência (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Médio comparado com o regime analítico e o balanço de potência; chaveado com 100 e 200 passos por período (fsw 20 kHz), exigindo erro decrescente.
- **Tolerância:** Médio: 1e-3 na tensão e na potência; chaveado: < 0,6% na tensão e < 1% na potência de entrada.
- **Escopo:** Malha aberta, razão cíclica fixa, CCM; DCM só qualitativo (chaveado acima de d·Vin, médio não).
- **Resultado registrado:** Limites do teste; valores medidos não registrados em relatório.
- **Divergências registradas:** O nível médio não representa DCM (limitação documentada).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Condução contínua. Com carga leve, o chaveado entra em condução descontínua e a tensão sobe acima de d Vin. O médio não representa isso"
  - Inferido: boost e buck-boost só têm evidência de regime analítico via biblioteca; não há transitório, DCM quantitativo, malha fechada nem referência externa para eles.
- **Ação proposta:** ampliar (P1). Única evidência existente para boost e buck-boost; a campanha V3 precisa de transitório/DCM com referência independente.
- **Evidência:** [docs/BIBLIOTECA-CC-CC.md](../../docs/BIBLIOTECA-CC-CC.md), [tests/library-cc-cc.test.mjs](../../tests/library-cc-cc.test.mjs)
- **Implementação exercitada:** `assets/libraries/cc-cc.evlib`, `assets/js/fastsim/component-library.js`, `assets/js/evlm/compile-fastsim.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/BIBLIOTECA-CC-CC.md:37`, `docs/BIBLIOTECA-CC-CC.md:54`, `docs/BIBLIOTECA-CC-CC.md:61`, `tests/library-cc-cc.test.mjs:1`, `tests/library-cc-cc.test.mjs:62`, `tests/library-cc-cc.test.mjs:66`, `tests/library-cc-cc.test.mjs:71`, `tests/library-cc-cc.test.mjs:76`

### FASTSIM-LIB-INVERSORES

**Biblioteca .evlib de inversores: dois níveis e NPC (chaveado e médio).** Fundamental da corrente de fase, níveis de tensão do braço e balanço de potência CC/CA dos inversores da biblioteca eevl.inversores.

- **Referência:** Fórmula M·Vcc/(2√2·\|Z\|), KCL e balanço de potência (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Carga RL em estrela de neutro flutuante, 600 V, 50 Hz, últimos dois ciclos; fundamental por projeção em seno e cosseno.
- **Tolerância:** Fundamental: médio 0,2%, chaveado 1%; potência: médio 0,1%, chaveado 1% (dois níveis) e 1,5% (NPC).
- **Escopo:** Malha aberta, M = 0,8; sem terceiro harmônico, SVPWM, balanceamento do ponto neutro ou tipo T.
- **Resultado registrado:** Limites do teste; valores medidos não registrados em relatório.
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Sem modulação de terceiro harmônico, SVPWM, balanceamento do ponto neutro e tipo T: não estão na biblioteca."
  - Inferido: sem referência externa nem transitório para os inversores da biblioteca.
- **Ação proposta:** ampliar (P2). Inversores já têm evidência externa no caso inversor+motor com portas comuns; falta cobrir as topologias da biblioteca com referência independente.
- **Evidência:** [docs/BIBLIOTECA-INVERSORES.md](../../docs/BIBLIOTECA-INVERSORES.md), [tests/library-inversores.test.mjs](../../tests/library-inversores.test.mjs)
- **Implementação exercitada:** `assets/libraries/inversores.evlib`, `assets/js/fastsim/component-library.js`, `assets/js/evlm/compile-fastsim.js`
- **Fontes:** `docs/BIBLIOTECA-INVERSORES.md:37`, `docs/BIBLIOTECA-INVERSORES.md:42`, `docs/BIBLIOTECA-INVERSORES.md:45`, `tests/library-inversores.test.mjs:74`, `tests/library-inversores.test.mjs:78`, `tests/library-inversores.test.mjs:117`, `tests/library-inversores.test.mjs:121`

### FASTSIM-PWM-GATES

**Comandos PWM e tempo morto contra portadora analítica (F4, parte 1).** Instantes de transição efetivamente aplicados às chaves, tempo morto e exclusão mútua, para um e três braços.

- **Referência:** Expressões T(m+1)/4 da portadora triangular (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Seis configurações (dt 37 e 10 µs, dt/64 e dt/256, bordas simultâneas) com analysisSwitch; script Node que falha se algum critério não for atendido.
- **Tolerância:** Erro de borda ≤ metade da resolução dt/divisões + 1 ps; desvio do tempo morto ≤ uma resolução + 1 ps; sem comando simultâneo no braço (definidos antes das execuções).
- **Escopo:** Modulantes constantes, cargas resistivas independentes; sem ponte de potência, diodos ou motor.
- **Resultado registrado:** Todos os critérios passaram; maior erro de borda 281,25 ns (37 µs, dt/64), 70,3125 ns (dt/256), 15,625 ns (10 µs, dt/256).
- **Divergências registradas:** Tempo morto efetivo mínimo de 0,578125 µs (cerca de 58% de 1 µs) com dt/64.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - "Esses critérios verificam a quantização esperada; não garantem que o tempo morto efetivo seja pelo menos 1 µs"
  - "Também não cobre modulantes variáveis, tempo morto próximo ao período de pulso, condições de fronteira de 0%/100%"
- **Ação proposta:** reusar (P2). Critérios pré-definidos e aprovados; reexecução é barata (só Node) se o motor de eventos mudar.
- **Evidência:** [scripts/validation/fastsim-pwm-gates/README.md](../../scripts/validation/fastsim-pwm-gates/README.md), [scripts/validation/fastsim-pwm-gates](../../scripts/validation/fastsim-pwm-gates/README.md), [tests/fastsim-validation-scripts.test.mjs](../../tests/fastsim-validation-scripts.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/engine.js`, `assets/js/fastsim/blocks.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `scripts/validation/fastsim-pwm-gates/README.md:13`, `scripts/validation/fastsim-pwm-gates/README.md:21`, `scripts/validation/fastsim-pwm-gates/README.md:25`, `scripts/validation/fastsim-pwm-gates/README.md:29`, `scripts/validation/fastsim-pwm-gates/README.md:36`, `scripts/validation/fastsim-pwm-gates/README.md:40`, `tests/fastsim-validation-scripts.test.mjs:28`

### FASTSIM-XCOS-RL-PWM

**Planta RL com PWM: FastSim contra Scilab/Xcos.** Corrente de uma carga RL alimentada por PWM 0/48 V a 10 kHz, com e sem eventos de comutação.

- **Referência:** Scilab/Xcos (diagrama CLR, tolerâncias 1e-10/1e-10/1e-12) (Scilab 2027.0.0); Solução analítica por trechos (confere o Xcos) (versão não registrada). Tipo: externa, analitica. Reexecutada no CI: não.
- **Método:** 200 instantes comuns de 0 a 1,99 ms; createNetwork com PWM pré-amostrado e runModel com carrier/pwm e eventos dt/64 e dt/256.
- **Tolerância:** Xcos contra analítico: erro máximo admissível 1e-4 A; FastSim contra Xcos: não registrado (sem limite).
- **Escopo:** R 1 Ω, L 1 mH, razão 0,37, 2 ms; sem tempo morto, motor ou semicondutores reais.
- **Resultado registrado:** Xcos × analítico 9,440888e-6 A; FastSim 1 µs × Xcos 9,234696e-6 A; com eventos dt/256 a 10 µs 0,003411365 A contra 1,306435 A sem eventos.
- **Divergências registradas:** Sem eventos, dt 10/5 µs: erro máximo 1,306 A (borda fora da grade).
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "Os resultados são específicos desta fase e razão cíclica; não garantem esse fator para outros pulsos ou sistemas."
- **Ação proposta:** reusar (P3). Evidência externa simples e documentada do efeito da localização de eventos.
- **Evidência:** [scripts/validation/fastsim-xcos/README.md](../../scripts/validation/fastsim-xcos/README.md), [scripts/validation/fastsim-xcos](../../scripts/validation/fastsim-xcos/README.md)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/runner.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `scripts/validation/fastsim-xcos/README.md:3`, `scripts/validation/fastsim-xcos/README.md:5`, `scripts/validation/fastsim-xcos/README.md:15`, `scripts/validation/fastsim-xcos/README.md:19`, `scripts/validation/fastsim-xcos/README.md:23`, `scripts/validation/fastsim-xcos/README.md:37`, `scripts/validation/fastsim-xcos/README.md:48`

### FASTSIM-HALFBRIDGE

**Meia-ponte com diodos antiparalelos e portas comuns contra OpenModelica.** Corrente de carga e dos ramos e tensão do nó nos dois lados de quatro bordas, com condução reversa no tempo morto.

- **Referência:** OpenModelica (HalfBridge.mo, tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.23). Tipo: externa. Reexecutada no CI: não.
- **Método:** network.stepEvents com localização de diodos; instantes quantizados medidos passados ao Modelica; comparação na grade e nos dois lados das bordas, sem interpolação.
- **Tolerância:** < 1e-4 A (carga e ramos) e < 1e-3 V (nó), programados no comparador.
- **Escopo:** 100 V, R 1 Ω, L 10 mH, i0 = ±2 A sem cruzar zero, 100 µs, dt 1 e 0,5 µs.
- **Resultado registrado:** Todos os limites passaram; corrente ≤ 8,77e-10 A, tensão ≤ 9,25e-12 V.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "Este ensaio não cobre uma ponte trifásica, corrente cruzando zero, PWM fechado em controle vetorial, transitórios longos, parâmetros de perdas reais ou validação experimental."
- **Ação proposta:** reusar (P3). Critérios programados e aprovados para o braço isolado.
- **Evidência:** [scripts/validation/fastsim-halfbridge/README.md](../../scripts/validation/fastsim-halfbridge/README.md), [scripts/validation/fastsim-halfbridge](../../scripts/validation/fastsim-halfbridge/README.md)
- **Implementação exercitada:** `assets/js/fastsim/network.js`
- **Fontes:** `scripts/validation/fastsim-halfbridge/README.md:14`, `scripts/validation/fastsim-halfbridge/README.md:18`, `scripts/validation/fastsim-halfbridge/README.md:26`, `scripts/validation/fastsim-halfbridge/README.md:28`, `scripts/validation/fastsim-halfbridge/README.md:34`, `scripts/validation/fastsim-halfbridge/README.md:45`

### FASTSIM-INVERSOR-MOTOR-PORTAS-COMUNS

**Inversor trifásico e máquina de indução em malha aberta com portas comuns (F5).** Correntes, tensões de fase, torque e velocidade de ponte trifásica + máquina de indução com a mesma sequência de portas no FastSim e no OpenModelica.

- **Referência:** OpenModelica (modelo gerado, noEvent nos diodos, tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.23 (om) e v1.28.0-dev.beta.1.24+gc4fe18b.cmake (demais)). Tipo: externa. Reexecutada no CI: não.
- **Método:** FastSim gera o PWM e exporta os estados das chaves; o OpenModelica recebe a mesma sequência; comparação na grade comum sem interpolar, excluindo tensões exatamente na borda; matched-edges compara pontos a 50 e 100 ns de cada uma das 600 bordas.
- **Tolerância:** Limites exploratórios por amostra fixados antes: 0,03 A, 0,1 V, 1e-3 N·m e 1e-4 rad/s; em matched-edges 0,2 V para a variação através da borda.
- **Escopo:** 100 V, modulantes constantes, 1 ms (om) e 5 ms (long, matched, speeds, load); velocidades iniciais 0, −152,367, 152,367 e 300 rad/s; degrau de 2 N·m alinhado à grade.
- **Resultado registrado:** Todos os limites passaram. om: ia/ib/ic ≤ 6,67e−5 A; long: 66,67 µA; matched 1 µs: 0,192 µA e 2,90 nV; load 1 µs: 0,377 µA; matched-edges 50 ns: 0,432 mV antes, 0,197 µA.
- **Divergências registradas:** matched a 0,05 µs: 4,889 mV no transitório de extinção de fase B (dentro do limite). O maior erro de long já existe na inicialização.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "O ensaio compara a grade de saída; não compara o limite esquerdo e direito nas 120 bordas."
  - "Não contempla rampa de velocidade, degrau de carga, modulantes variáveis, FOC em malha fechada, corrente cruzando zero no tempo morto, dinâmica térmica, perdas ou uma máquina física."
  - "Further tests should include a non-grid-aligned load step, other loads and closed-loop operation."
- **Ação proposta:** reusar (P2). Família mais completa de evidência externa para inversor+máquina; ampliar só em malha fechada (ver FASTSIM-FOC-MALHA-FECHADA).
- **Evidência:** [scripts/validation/fastsim-threephase-om/README.md](../../scripts/validation/fastsim-threephase-om/README.md), [scripts/validation/fastsim-threephase-long/README.md](../../scripts/validation/fastsim-threephase-long/README.md), [scripts/validation/fastsim-threephase-matched/README.md](../../scripts/validation/fastsim-threephase-matched/README.md), [scripts/validation/fastsim-threephase-speeds/README.md](../../scripts/validation/fastsim-threephase-speeds/README.md), [scripts/validation/fastsim-threephase-load/README.md](../../scripts/validation/fastsim-threephase-load/README.md), [scripts/validation/fastsim-matched-edges/README.md](../../scripts/validation/fastsim-matched-edges/README.md), [scripts/validation/fastsim-threephase-om](../../scripts/validation/fastsim-threephase-om/README.md), [scripts/validation/fastsim-threephase-long](../../scripts/validation/fastsim-threephase-long/README.md), [scripts/validation/fastsim-threephase-matched](../../scripts/validation/fastsim-threephase-matched/README.md), [scripts/validation/fastsim-threephase-speeds](../../scripts/validation/fastsim-threephase-speeds/README.md), [scripts/validation/fastsim-threephase-load](../../scripts/validation/fastsim-threephase-load/README.md), [scripts/validation/fastsim-matched-edges](../../scripts/validation/fastsim-matched-edges/README.md)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/devices.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `scripts/validation/fastsim-threephase-om/README.md:7`, `scripts/validation/fastsim-threephase-om/README.md:29`, `scripts/validation/fastsim-threephase-om/README.md:35`, `scripts/validation/fastsim-threephase-om/README.md:42`, `scripts/validation/fastsim-threephase-long/README.md:5`, `scripts/validation/fastsim-threephase-long/README.md:24`, `scripts/validation/fastsim-threephase-long/README.md:27`, `scripts/validation/fastsim-threephase-matched/README.md:28`, `scripts/validation/fastsim-threephase-matched/README.md:33`, `scripts/validation/fastsim-threephase-matched/README.md:36`, `scripts/validation/fastsim-threephase-speeds/README.md:5`, `scripts/validation/fastsim-threephase-load/README.md:10`, `scripts/validation/fastsim-threephase-load/README.md:13`, `scripts/validation/fastsim-matched-edges/README.md:9`, `scripts/validation/fastsim-matched-edges/README.md:12`

### FASTSIM-THREEPHASE-ZERO

**Extinção de corrente de diodo no tempo morto do inversor (caso com divergência registrada).** Tensão da perna flutuante quando a corrente de fase B se extingue durante o tempo morto.

- **Referência:** OpenModelica (condutância de bloqueio 1e-9 S, noEvent) (OpenModelica v1.28.0-dev.beta.1.24+gc4fe18b.cmake). Tipo: externa. Reexecutada no CI: não.
- **Método:** Mesmos limites de threephase-long em 2, 1, 0,25 e 0,05 µs; análise pela lei dos nós da perna aberta.
- **Tolerância:** 0,03 A, 0,1 V, 0,001 N·m, 0,0001 rad/s (exploratórios).
- **Escopo:** Modulantes (−0,5, −0,05, 0,5), 5 ms, uma extinção perto de 3,152 ms.
- **Resultado registrado:** 2, 1 e 0,25 µs dentro dos limites.
- **Divergências registradas:** A 0,05 µs a tensão de fase B diverge 3,189 V em 3,15215 ms (acima de 0,1 V); ANALYSIS.md atribui à resistência paralela de 1 MΩ ausente na referência; com ela (threephase-matched) a diferença cai para 4,889 mV.
- **Nível e estado:** diagnostico; divergente.
- **Lacunas:**
  - "These observations do not identify which solver or approximation causes it; convergence of the event handling and an independent reference are needed before drawing that conclusion."
- **Ação proposta:** reusar (P3). Divergência registrada e explicada; o caso alinhado (matched) a substitui como evidência.
- **Evidência:** [scripts/validation/fastsim-threephase-zero/README.md](../../scripts/validation/fastsim-threephase-zero/README.md), [scripts/validation/fastsim-threephase-zero/ANALYSIS.md](../../scripts/validation/fastsim-threephase-zero/ANALYSIS.md), [scripts/validation/fastsim-threephase-zero](../../scripts/validation/fastsim-threephase-zero/README.md)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/devices.js`
- **Fontes:** `scripts/validation/fastsim-threephase-zero/README.md:5`, `scripts/validation/fastsim-threephase-zero/README.md:16`, `scripts/validation/fastsim-threephase-zero/README.md:20`, `scripts/validation/fastsim-threephase-zero/README.md:22`, `scripts/validation/fastsim-threephase-zero/ANALYSIS.md:9`, `scripts/validation/fastsim-threephase-matched/README.md:36`

### FASTSIM-INDUCAO-MAQUINA-ISOLADA

**Máquina de indução isolada: circuito equivalente fasorial, OpenModelica e formas de onda (F1).** Corrente RMS, torque médio em regime (s = 1, 3, 5%) e formas de onda de partida da máquina com velocidade imposta.

- **Referência:** Circuito equivalente fasorial (álgebra complexa) (versão não registrada); OpenModelica (modelos αβ próprios, tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.20+g920d726.cmake (regime) e v1.28.0-dev.beta.1.23+gb8f4677 (formas de onda)). Tipo: analitica, externa. Reexecutada no CI: não.
- **Método:** 2 s com dt 10 e 5 µs, janela 1,8–2 s; formas de onda 0–65 ms em 6.501 instantes; repetição pelo simulate com acoplamento explícito e preditivo.
- **Tolerância:** Nenhum limite pré-estabelecido ("os números são informativos").
- **Escopo:** 380 V, 50 Hz, parâmetros do exemplo FOC, sem filtro, saturação ou perdas no ferro; sem chaves.
- **Resultado registrado:** Erro de corrente ≤ 0,000022%; torque +0,39165% (1%, 10 µs) a +0,03912% (5%, 5 µs), cai pela metade com o passo; formas de onda: RMS ia 0,03927 A (10 µs) e 0,01963 A (5 µs); pelo simulate ≈ 7e-5 A RMS.
- **Divergências registradas:** Replay PWM com tensões interpoladas: erro RMS ia 0,79280 A (2 µs, eventos ligados) contra 0,00852 A (eventos desligados); o README declara que isso não demonstra perda de precisão e exige replay com patamares.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "Formas de onda durante transitórios, acionamento com inversor e investigação da defasagem temporal permanecem fora deste ensaio."
  - "Para avaliar o acoplamento eletromecânico, é preciso um ensaio com velocidade variável e parâmetros equivalentes nas duas ferramentas."
  - Na V3 (02/01/2027) a parte fasorial entrou no npm test só com guarda de regressão (corrente ≤ 1e-4 %, torque ≤ 0,5 % e razão 1,8–2,2 entre os passos), porque o README não fixou critério de aceite.
- **Ação proposta:** reusar (P2). Regime da máquina bem coberto por duas referências; a lacuna de velocidade variável é tratada pelas janelas alinhadas do FOC.
- **Evidência:** [scripts/validation/fastsim-induction/README.md](../../scripts/validation/fastsim-induction/README.md), [docs/validation/fastsim-foc.md](../../docs/validation/fastsim-foc.md), [scripts/validation/fastsim-induction](../../scripts/validation/fastsim-induction/README.md), [tests/fastsim-validation-scripts.test.mjs](../../tests/fastsim-validation-scripts.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/devices.js`, `assets/js/fastsim/network.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `scripts/validation/fastsim-induction/README.md:7`, `scripts/validation/fastsim-induction/README.md:23`, `scripts/validation/fastsim-induction/README.md:30`, `scripts/validation/fastsim-induction/README.md:34`, `scripts/validation/fastsim-induction/README.md:52`, `scripts/validation/fastsim-induction/README.md:56`, `scripts/validation/fastsim-induction/README.md:67`, `scripts/validation/fastsim-induction/README.md:71`, `scripts/validation/fastsim-induction/README.md:88`, `docs/validation/fastsim-foc.md:20`, `tests/fastsim-validation-scripts.test.mjs:57`

### FASTSIM-INTEGRADORES-SINAL

**Métodos dos integradores de sinal contra OpenModelica e solução analítica.** Erro das opções simulation.integration (Tustin, Euler, Heun, RK4, Rosenbrock) em entrada senoidal e sistema realimentado.

- **Referência:** OpenModelica (Signal.mo, Decay.mo, tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.23). Tipo: externa. Reexecutada no CI: não.
- **Método:** 1 s, dt 100 µs, 10.001 pontos comuns.
- **Tolerância:** Nenhum limite definido previamente.
- **Escopo:** Dois modelos escalares de sinais; não é a rede elétrica.
- **Resultado registrado:** Realimentado: RK4 erro máx. 9,12e-10; Euler 1,85e-3; seno: Tustin 2,94e-7.
- **Divergências registradas:** Com fonte externa, Heun, RK4 e Rosenbrock coincidem com Euler (1,00e-4): comportamento a investigar.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "A diferença é um comportamento específico a investigar, não uma conclusão geral de que os métodos sejam equivalentes."
- **Ação proposta:** adiar (P3). Não é conversor; registrar para a frente de blocos de sinal.
- **Evidência:** [scripts/validation/fastsim-induction/README.md](../../scripts/validation/fastsim-induction/README.md), [scripts/validation/fastsim-induction](../../scripts/validation/fastsim-induction/README.md)
- **Implementação exercitada:** `assets/js/fastsim/engine.js`, `assets/js/fastsim/blocks.js`
- **Fontes:** `scripts/validation/fastsim-induction/README.md:94`, `scripts/validation/fastsim-induction/README.md:102`, `scripts/validation/fastsim-induction/README.md:109`, `scripts/validation/fastsim-induction/README.md:121`

### FASTSIM-OMC-REPLAY-PLANTA

**Replay da planta inversor+motor com tensões de linha gravadas (OpenModelica).** Correntes, torque e velocidade da planta do exemplo inverter-motor quando as tensões Vab e Vbc do FastSim são impostas a um modelo independente.

- **Referência:** OpenModelica DASSL (Replay.mo, tolerância 1e-9) (OpenModelica v1.28.0-dev.beta.1.19+ge970447.cmake). Tipo: externa. Reexecutada no CI: não.
- **Método:** FOC real no FastSim (2 µs); tensões interpoladas linearmente no CSV de entrada do OpenModelica; todas as amostras por janela.
- **Tolerância:** Nenhum critério de aceitação pré-estabelecido.
- **Escopo:** 1 s, partida, rampa e degrau de 15 N·m; replay de planta, não malha fechada independente.
- **Resultado registrado:** 0–1 s: RMS ia/ib/ic 0,0626/0,0707/0,0624 A, máx. até 0,618 A; torque RMS 0,205 N·m; velocidade RMS 0,0993 rad/s.
- **Divergências registradas:** Diferenças incluem a interpolação do replay, não atribuídas.
- **Nível e estado:** referencia-independente; inconclusivo.
- **Lacunas:**
  - "As diferenças remanescentes incluem interpolação do replay, discretização/acoplamento do FastSim e aproximações da rede. Não há validação de parâmetros físicos reais, nem critério de aceitação pré-estabelecido."
- **Ação proposta:** reusar (P3). Histórico; superado pelas janelas com portas e estado alinhados.
- **Evidência:** [scripts/validation/fastsim-omc/README.md](../../scripts/validation/fastsim-omc/README.md), [scripts/validation/fastsim-omc](../../scripts/validation/fastsim-omc/README.md)
- **Implementação exercitada:** `assets/js/fastsim/devices.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `scripts/validation/fastsim-omc/README.md:3`, `scripts/validation/fastsim-omc/README.md:13`, `scripts/validation/fastsim-omc/README.md:15`, `scripts/validation/fastsim-omc/README.md:19`, `scripts/validation/fastsim-omc/README.md:29`

### FASTSIM-FOC-MALHA-FECHADA

**Acionamento FOC de 600 V em malha fechada (1 s) contra referência independente em Scilab.** Correntes de fase e velocidade do exemplo inverter-motor com partida, rampa até 1000 rpm e degrau de 15 N·m.

- **Referência:** Scilab CLI, RK4 próprio com controlador, inversor ideal e máquina independentes (não Xcos) (Scilab 2027.0.0 (original) e Scilab CLI 2024.1.0.988271013 (reensaios)). Tipo: externa. Reexecutada no CI: não.
- **Método:** 10.001 instantes de controle; referência refinada de 1 µs até 0,125 µs; FastSim com passo elétrico 10, 5, 2 e 1 µs; repetido após a integração da predição (#423).
- **Tolerância:** Nenhum limite de aceite fixado antes (resultados exploratórios).
- **Escopo:** Um conjunto de parâmetros e uma condição de operação; PWM e tempo morto quantizados na referência; inversor ideal sem quedas nem térmica.
- **Resultado registrado:** Contra Scilab 0,125 µs, após #423: corrente RMS 0,00485–0,00502 A, máx. ≤ 0,02808 A; velocidade RMS 0,00086–0,00089 rad/s.
- **Divergências registradas:** A diferença entre as próprias referências 0,25 e 0,125 µs (0,01042 A, 0,00184 rad/s RMS) supera as diferenças FastSim–Scilab.
- **Nível e estado:** referencia-independente; inconclusivo.
- **Lacunas:**
  - "A sensibilidade remanescente da referência é comparável às diferenças entre simuladores; ampliar partida, carga, saturação e recuperação na implementação atual."
  - "Saturação e recuperação ainda exigem casos próprios."
  - "A validação externa da malha fechada permanece pendente." (docs/FAST-SIM.md)
- **Ação proposta:** ampliar (P1). Malha fechada é lacuna documentada: referência ainda não convergida, sem critério por grandeza e sem casos de saturação/recuperação.
- **Evidência:** [scripts/validation/fastsim-foc/README.md](../../scripts/validation/fastsim-foc/README.md), [scripts/validation/fastsim-foc-recheck/README.md](../../scripts/validation/fastsim-foc-recheck/README.md), [docs/validation/fastsim-foc.md](../../docs/validation/fastsim-foc.md), [scripts/validation/fastsim-foc](../../scripts/validation/fastsim-foc/README.md), [scripts/validation/fastsim-foc-recheck](../../scripts/validation/fastsim-foc-recheck/README.md)
- **Implementação exercitada:** `assets/js/fastsim/runner.js`, `assets/js/fastsim/engine.js`, `assets/js/fastsim/devices.js`, `assets/js/fastsim/network.js`
- **Fontes:** `scripts/validation/fastsim-foc/README.md:3`, `scripts/validation/fastsim-foc/README.md:13`, `scripts/validation/fastsim-foc/README.md:15`, `scripts/validation/fastsim-foc/README.md:37`, `scripts/validation/fastsim-foc-recheck/README.md:3`, `scripts/validation/fastsim-foc-recheck/README.md:48`, `docs/validation/fastsim-foc.md:25`, `docs/validation/fastsim-foc.md:84`, `docs/validation/fastsim-foc.md:88`, `docs/validation/fastsim-foc.md:95`, `docs/FAST-SIM.md:611`

### FASTSIM-FOC-CONTROLE-DISCRETO

**Controlador FOC discreto: mesma especificação em OpenModelica e Scilab com entradas sintéticas (F3).** Saídas da função foc do exemplo (dq medido, referências, fluxo, escorregamento, modulantes) em 4.000 amostras, incluindo saturações.

- **Referência:** OpenModelica (reference.mo, reimplementação das mesmas equações) (OpenModelica v1.28.0-dev.beta.1.24+gc4fe18b.cmake); Scilab CLI (reference.sce) (Scilab 2024.1.0.988271013). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Mesmas entradas sintéticas a 100 µs nas duas implementações; comparação sem interpolação e checagem de cobertura de saturação.
- **Tolerância:** 1e-9 (consistência numérica exploratória).
- **Escopo:** Só o algoritmo de controle; sem PWM, motor ou realimentação.
- **Resultado registrado:** 4.000 comparações aprovadas; OpenModelica: dq 2,90e-13 A, modulantes 6,71e-14; Scilab: dq 9,11e-15 A.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "An independently designed Xcos implementation and closed-loop tests remain to be done."
  - "it does not establish full anti-windup recovery in closed loop."
- **Ação proposta:** ampliar (P2). Confirma a transcrição do algoritmo, não a sua correção física; falta controlador projetado independentemente.
- **Evidência:** [scripts/validation/fastsim-foc-control/README.md](../../scripts/validation/fastsim-foc-control/README.md), [scripts/validation/fastsim-foc-control/README-scilab.md](../../scripts/validation/fastsim-foc-control/README-scilab.md), [scripts/validation/fastsim-foc-control](../../scripts/validation/fastsim-foc-control/README.md)
- **Implementação exercitada:** `experiments/fast-sim/examples/inverter-motor.json`, `assets/js/fastsim/runner.js`
- **Fontes:** `scripts/validation/fastsim-foc-control/README.md:3`, `scripts/validation/fastsim-foc-control/README.md:5`, `scripts/validation/fastsim-foc-control/README.md:14`, `scripts/validation/fastsim-foc-control/README.md:28`, `scripts/validation/fastsim-foc-control/README-scilab.md:3`, `scripts/validation/fastsim-foc-control/README-scilab.md:12`, `docs/validation/fastsim-foc.md:22`

### FASTSIM-FOC-BORDAS-DIAGNOSTICO

**FOC de 600 V: formas de onda entre amostras, bordas e replay alinhado (investigação).** Explicar as diferenças de tensão e corrente na janela de 2 ms após o degrau de carga (0,600–0,602 s).

- **Referência:** Scilab CLI RK4 0,25 µs (malha independente e replay de portas) (Scilab CLI 2024.1.0.988271013); OpenModelica com estado e portas do FastSim (OpenModelica v1.28.0-dev.beta.1.24+gc4fe18b.cmake e 1.28.0-dev.beta.1.29+g92298d6.cmake). Tipo: externa. Reexecutada no CI: não.
- **Método:** Comparação de 2.000 amostras a 1 µs; replay das 240 transições de porta; OpenModelica partindo do estado capturado; variação do passo mecânico.
- **Tolerância:** Sem limite de aceite; classificação descritiva de amostras com diferença > 100 V.
- **Escopo:** Janelas de 2 ms em 0,1, 0,6 e 0,9 s do exemplo de 600 V.
- **Resultado registrado:** Alinhado com OpenModelica: corrente 0,858 mA, tensão 6,678 mV (1 µs); com velocidade retida replicada 0,000270 mA; após #423 (foc-precision) 8,314 µA e 9,811 mV em 0,6 s.
- **Divergências registradas:** Scilab malha independente: 7 de 2.000 amostras com diferença > 100 V (máx. 601,00 V); no replay de portas a diferença RMS de corrente aumentou (14,82 mA).
- **Nível e estado:** diagnostico; inconclusivo.
- **Lacunas:**
  - "It does not show that the FastSim method is incorrect, characterize every operating case, quantify unobserved peaks, or identify all remaining numerical differences."
  - "variação na tensão imediatamente posterior precisa de mais investigação com referência que localize os eventos internos por sua própria condição e com controle das condições iniciais."
- **Ação proposta:** reusar (P3). Estudos diagnósticos; identificaram o retentor de velocidade (resolvido pela predição) e a sensibilidade da perna aberta; não repetir sem nova hipótese.
- **Evidência:** [scripts/validation/fastsim-foc-waveform/README.md](../../scripts/validation/fastsim-foc-waveform/README.md), [scripts/validation/fastsim-foc-edges/README.md](../../scripts/validation/fastsim-foc-edges/README.md), [scripts/validation/fastsim-foc-aligned/README.md](../../scripts/validation/fastsim-foc-aligned/README.md), [scripts/validation/fastsim-foc-diagnose/README.md](../../scripts/validation/fastsim-foc-diagnose/README.md), [scripts/validation/fastsim-foc-precision/README.md](../../scripts/validation/fastsim-foc-precision/README.md), [docs/validation/fastsim-foc.md](../../docs/validation/fastsim-foc.md), [scripts/validation/fastsim-foc-waveform](../../scripts/validation/fastsim-foc-waveform/README.md), [scripts/validation/fastsim-foc-edges](../../scripts/validation/fastsim-foc-edges/README.md), [scripts/validation/fastsim-foc-aligned](../../scripts/validation/fastsim-foc-aligned/README.md), [scripts/validation/fastsim-foc-diagnose](../../scripts/validation/fastsim-foc-diagnose/README.md), [scripts/validation/fastsim-foc-precision](../../scripts/validation/fastsim-foc-precision/README.md), [scripts/validation/fastsim-foc-precision/results.json](../../scripts/validation/fastsim-foc-precision/results.json), [scripts/validation/fastsim-foc-precision/edge-events-results.json](../../scripts/validation/fastsim-foc-precision/edge-events-results.json)
- **Implementação exercitada:** `assets/js/fastsim/engine.js`, `assets/js/fastsim/network.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `scripts/validation/fastsim-foc-waveform/README.md:15`, `scripts/validation/fastsim-foc-waveform/README.md:20`, `scripts/validation/fastsim-foc-edges/README.md:11`, `scripts/validation/fastsim-foc-edges/README.md:35`, `scripts/validation/fastsim-foc-edges/README.md:38`, `scripts/validation/fastsim-foc-aligned/README.md:13`, `scripts/validation/fastsim-foc-aligned/README.md:17`, `scripts/validation/fastsim-foc-diagnose/README.md:16`, `scripts/validation/fastsim-foc-diagnose/README.md:19`, `scripts/validation/fastsim-foc-diagnose/README.md:25`, `scripts/validation/fastsim-foc-precision/README.md:3`, `scripts/validation/fastsim-foc-precision/README.md:12`, `scripts/validation/fastsim-foc-precision/README.md:65`

### FASTSIM-ACOPLAMENTO-PREDITIVO

**Predição de velocidade entre atualizações mecânicas: janelas alinhadas contra OpenModelica.** Erro de corrente, torque e velocidade do acoplamento eletromecânico (retido × extrapolado/integrado) em quatro janelas de 2 ms.

- **Referência:** OpenModelica partindo do estado capturado e com as portas da execução (tolerância 1e-10) (OpenModelica v1.28.0-dev.beta.1.24+gc4fe18b.cmake (estudo) e v1.28.0-dev.beta.1.29+g92298d6.cmake (integrado)). Tipo: externa. Reexecutada no CI: não.
- **Método:** Cada variante roda sua malha desde t = 0; replay de 2 ms em 0,02, 0,1, 0,6 e 0,9 s; passos mecânicos 10, 5 e 1 µs.
- **Tolerância:** Nenhum limite de aceite selecionado antes.
- **Escopo:** Janelas curtas do exemplo de 600 V; não é erro da execução inteira.
- **Resultado registrado:** Integrado (#423), passo mecânico 10 µs: corrente máx. 607,1010 → 0,4746 µA (0,1 s) e 857,9231 → 8,3142 µA (0,6 s).
- **Divergências registradas:** Tensão perto da extinção não melhora: 6,678 mV retido contra 9,811 mV previsto em 0,6 s.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "A previsão usa inclinação passada e pode errar após mudanças bruscas. Não foram verificadas todas as configurações ou estabilidade geral."
- **Ação proposta:** reusar (P3). Sustenta a opção predictive já integrada; tempos de execução estão em FASTSIM-DESEMPENHO.
- **Evidência:** [scripts/validation/fastsim-speed-prediction/README.md](../../scripts/validation/fastsim-speed-prediction/README.md), [scripts/validation/fastsim-predictive-merged/README.md](../../scripts/validation/fastsim-predictive-merged/README.md), [scripts/validation/fastsim-speed-prediction](../../scripts/validation/fastsim-speed-prediction/README.md), [scripts/validation/fastsim-predictive-merged](../../scripts/validation/fastsim-predictive-merged/README.md), [scripts/validation/fastsim-speed-prediction/accuracy-results.json](../../scripts/validation/fastsim-speed-prediction/accuracy-results.json), [scripts/validation/fastsim-predictive-merged/accuracy-results.json](../../scripts/validation/fastsim-predictive-merged/accuracy-results.json)
- **Implementação exercitada:** `assets/js/fastsim/engine.js`, `assets/js/fastsim/devices.js`
- **Fontes:** `scripts/validation/fastsim-speed-prediction/README.md:11`, `scripts/validation/fastsim-speed-prediction/README.md:21`, `scripts/validation/fastsim-speed-prediction/README.md:24`, `scripts/validation/fastsim-predictive-merged/README.md:9`, `scripts/validation/fastsim-predictive-merged/README.md:14`, `scripts/validation/fastsim-predictive-merged/README.md:15`, `scripts/validation/fastsim-predictive-merged/README.md:18`

### FASTSIM-LOCALIZACAO-DIODO-PRECISA

**Localização precisa de extinção de diodos (FOC 600 V e DAB) contra OpenModelica e mpmath.** Instante e estado após a extinção de diodos no modo precise, recuperação das sete falhas da matriz de 45 execuções e do DAB abaixo da grade PWM.

- **Referência:** OpenModelica, reinício local com eventos nas condições de condução (OpenModelica v1.28.0-dev.beta.1.29+g92298d6.cmake); mpmath 60 dígitos (exponencial aumentada e raiz da corrente) (mpmath 1.3.0). Tipo: externa, interna-independente. Reexecutada no CI: não.
- **Método:** Reinícios OpenModelica do estado capturado (Q1, Q2); raízes mpmath das matrizes capturadas congeladas nas fixtures; o npm test confere as sete extinções FOC e MQ6/MQ7 do DAB.
- **Tolerância:** Teste: instante ≤ 1e-13 s da raiz de referência, resíduo ≤ 1e-12 A, ≤ 8 cortes de recuperação.
- **Escopo:** Janelas de Q1/Q2 em 0,6016 s (FOC, 1 GΩ) e comutação de MQ6/MQ7 perto de 505 µs (DAB).
- **Resultado registrado:** Precise a 1 µs/256: Δt −3,07 ps (Q1) e −10,94 ps (Q2) contra OpenModelica; recuperação: \|Δt\| ≤ 0,154 fs contra mpmath; matriz 45/45 após a correção; DAB 149,283274786 ps contra 149,283275171 ps.
- **Divergências registradas:** Antes da correção, precise completou 8/15 (sete falhas DIODE_REFINEMENT_FAILED); modo fast com Δt até +12.786,26 ps e Vab −539,796 V após a extinção. Em 02/01/2027 o script de comparação do DAB falhava na main porque withoutPeriodAnalyses escrevia analysisSwitch num amperímetro; corrigido (assets/js/fastsim/analysis.js) e reexecutado: as verificações do script passaram em 25, 50 e 100 ns; em 100 ns, média final 15,0033 A, 160 ligações com ZVS e 12 recuperações.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "O modo continua experimental e ainda pode falhar quando o limite de cortes se esgota ou a subdivisão não avança o relógio."
  - "A montagem da rede e a física do motor não são validadas por essa comparação."
  - "Não houve nova execução do OpenModelica nesta etapa."
- **Ação proposta:** reusar (P2). Regressão numérica automática com raízes independentes congeladas; reexecutar OpenModelica só se o localizador mudar.
- **Evidência:** [scripts/validation/fastsim-diode-merged/README.md](../../scripts/validation/fastsim-diode-merged/README.md), [scripts/validation/fastsim-diode-merged/reference-notes.md](../../scripts/validation/fastsim-diode-merged/reference-notes.md), [scripts/validation/fastsim-diode-merged/diagnosis.md](../../scripts/validation/fastsim-diode-merged/diagnosis.md), [scripts/validation/fastsim-diode-recovery/README.md](../../scripts/validation/fastsim-diode-recovery/README.md), [scripts/validation/fastsim-dab-recovery/README.md](../../scripts/validation/fastsim-dab-recovery/README.md), [scripts/validation/fastsim-foc-precision/README.md](../../scripts/validation/fastsim-foc-precision/README.md), [scripts/validation/fastsim-diode-merged](../../scripts/validation/fastsim-diode-merged/README.md), [scripts/validation/fastsim-diode-recovery](../../scripts/validation/fastsim-diode-recovery/README.md), [scripts/validation/fastsim-dab-recovery](../../scripts/validation/fastsim-dab-recovery/README.md), [scripts/validation/fastsim-foc-precision](../../scripts/validation/fastsim-foc-precision/README.md), [tests/fixtures/fastsim-diode-foc.json](../../tests/fixtures/fastsim-diode-foc.json), [tests/fixtures/fastsim-dab-extinction.json](../../tests/fixtures/fastsim-dab-extinction.json), [scripts/validation/fastsim-diode-merged/reference-results.json](../../scripts/validation/fastsim-diode-merged/reference-results.json), [scripts/validation/fastsim-diode-merged/boundaries.json](../../scripts/validation/fastsim-diode-merged/boundaries.json), [scripts/validation/fastsim-diode-merged/matrix-final-0.json](../../scripts/validation/fastsim-diode-merged/matrix-final-0.json), [scripts/validation/fastsim-diode-merged/matrix-final-1.json](../../scripts/validation/fastsim-diode-merged/matrix-final-1.json), [scripts/validation/fastsim-foc-precision/diode-study-results.json](../../scripts/validation/fastsim-foc-precision/diode-study-results.json), [tests/fastsim-diode-localization.test.mjs](../../tests/fastsim-diode-localization.test.mjs), [tests/fastsim-validation-scripts.test.mjs](../../tests/fastsim-validation-scripts.test.mjs), [tests/fastsim-analysis-strip.test.mjs](../../tests/fastsim-analysis-strip.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/engine.js`, `assets/js/fastsim/analysis.js`, `assets/js/fastsim/period-analysis.js`
- **Fontes:** `scripts/validation/fastsim-diode-merged/README.md:5`, `scripts/validation/fastsim-diode-merged/README.md:14`, `scripts/validation/fastsim-diode-merged/README.md:40`, `scripts/validation/fastsim-diode-merged/reference-notes.md:11`, `scripts/validation/fastsim-diode-recovery/README.md:15`, `scripts/validation/fastsim-diode-recovery/README.md:19`, `scripts/validation/fastsim-diode-recovery/README.md:29`, `scripts/validation/fastsim-dab-recovery/README.md:14`, `scripts/validation/fastsim-dab-recovery/README.md:26`, `tests/fastsim-diode-localization.test.mjs:86`, `tests/fastsim-diode-localization.test.mjs:104`, `tests/fastsim-diode-localization.test.mjs:119`, `tests/fastsim-diode-localization.test.mjs:127`, `docs/FAST-SIM.md:860`, `tests/fastsim-validation-scripts.test.mjs:70`

### FASTSIM-DAB-ZVS

**DAB com bateria: rampa de corrente e condições de ZVS antes das ligações.** Média de corrente por período seguindo a rampa 0–15 A, tempo morto de 200 ns e diodo em condução antes de cada ligação nos últimos períodos.

- **Referência:** Referência de especificação (rampa prescrita) e verificação de sinais, sem simulador independente (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Observador do último instante aceito antes de cada ligação; dt 50 e 25 ns; teste do npm confere rampa, tempo morto e VDS negativo antes da ligação.
- **Tolerância:** Teste: média por período < 1 A da rampa; média final \|x − 15\| < 0,02 A; tempo morto 200 ns ± 0,21 ns; −2 V < VDS < 0 antes de ligar.
- **Escopo:** Ponto nominal do exemplo, 4 ms, modo rápido (e precise no estudo de recuperação).
- **Resultado registrado:** 160 acionamentos com VDS de −1,065 a −1,055 V; média de AM3 15,0035 A (50 e 25 ns); erro máximo da média por período ≤ 0,555 A.
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - "O ensaio não garante ZVS na partida, em toda a rampa ou em outras cargas. Os parâmetros de perda são ilustrativos."
  - Inferido: não há comparação do DAB com simulador externo nem com solução analítica de fluxo de potência SPS.
- **Ação proposta:** ampliar (P1). DAB está na tabela V3 e só tem verificação interna; falta referência independente de correntes e potência.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [scripts/validation/fastsim-dab-recovery/README.md](../../scripts/validation/fastsim-dab-recovery/README.md), `scripts/validation/fastsim-dab`, [scripts/validation/fastsim-dab-recovery](../../scripts/validation/fastsim-dab-recovery/README.md), [tests/fastsim-dab.test.mjs](../../tests/fastsim-dab.test.mjs), [tests/fastsim-validation-scripts.test.mjs](../../tests/fastsim-validation-scripts.test.mjs)
- **Implementação exercitada:** `experiments/fast-sim/examples/dab-battery.json`, `assets/js/fastsim/engine.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/FAST-SIM.md:1265`, `tests/fastsim-dab.test.mjs:23`, `tests/fastsim-dab.test.mjs:41`, `tests/fastsim-dab.test.mjs:42`, `tests/fastsim-dab.test.mjs:50`, `scripts/validation/fastsim-dab-recovery/README.md:22`, `tests/fastsim-validation-scripts.test.mjs:44`

### FASTSIM-SCR-RL-ANALITICO

**Tiristor com carga RL e porta sempre ligada contra solução analítica.** Corrente de um SCR com fonte senoidal 100 V/50 Hz e carga RL, incluindo trechos bloqueados.

- **Referência:** Solução fechada por trechos (t_on, t_off) (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** FastSim até 60 ms, localização precise com dt/64; diferença na corrente em todas as amostras.
- **Tolerância:** Não registrado (sem limite de aceitação).
- **Escopo:** Porta permanente; fuga aproximada por zero na referência.
- **Resultado registrado:** RMS/máx. 4,8570e-7/1,0114e-6 A (2 µs) e 1,3224e-7/2,5285e-7 A (1 µs).
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - "Não foi comparado o instante de comutação diretamente, nem foi testado desligamento por Ih."
  - Na V3 (02/01/2027) o script entrou no npm test só com guarda de regressão (erro ≤ 1 ppm do pico e caindo com o passo), porque o README não fixou critério de aceite.
- **Ação proposta:** reusar (P3). Caso analítico fechado e barato; serve de base para o retificador.
- **Evidência:** [scripts/validation/fastsim-rectifier-12-pulse/README.md](../../scripts/validation/fastsim-rectifier-12-pulse/README.md), [scripts/validation/fastsim-rectifier-12-pulse](../../scripts/validation/fastsim-rectifier-12-pulse/README.md), [scripts/validation/fastsim-rectifier-12-pulse/analytic-rl-metrics.json](../../scripts/validation/fastsim-rectifier-12-pulse/analytic-rl-metrics.json), [tests/fastsim-validation-scripts.test.mjs](../../tests/fastsim-validation-scripts.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `scripts/validation/fastsim-rectifier-12-pulse/README.md:7`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:11`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:15`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:18`, `tests/fastsim-validation-scripts.test.mjs:48`

### FASTSIM-RETIFICADOR-12-PULSOS

**Retificador controlado de 12 pulsos: evidências parciais.** Tensão de saída, correntes e comutações do exemplo rectifier-12-pulse-scr em 300 ms contra referência independente.

- **Referência:** OpenModelica com MSL 4.1.0, IDA, tolerância 1e-7 (OpenModelica 1.28.0-dev.beta.1.29+g92298d6); ngspice (tentativa) (versão não registrada). Tipo: externa. Reexecutada no CI: não.
- **Método:** FastSim 300 ms; OpenModelica independente (1 ms concluiu, 300 ms interrompido); replay condicionado das comutações do FastSim.
- **Tolerância:** Não definida ("Definir critérios por grandeza antes de aceitar resultados").
- **Escopo:** 12 SCR, Ron 0,01 Ω, Roff 1 GΩ, Vf 1 V, Ih 10 mA, passo 1 µs.
- **Resultado registrado:** Até 1 ms (51 amostras): VM1 RMS 1,409 mV, máx. 2,161 mV; AM1/AM2/AM3 RMS 0,503/0,183/0,672 mA. FastSim: 800,868 V (180–200 ms) e 399,348 V (280–300 ms), sem comparação.
- **Divergências registradas:** OpenModelica de 300 ms interrompido perto de 1,365 ms por repetição de eventos; replay falhou em 8,9017 ms com diferença RMS 0,363 V e corrente máx. 3,842 A; ngspice não concluiu.
- **Nível e estado:** referencia-independente; inconclusivo.
- **Lacunas:**
  - "O retificador completo ainda não está validado"
  - "Obter execução independente e convergente dos 300 ms com modelos, condições iniciais e sinais de controle equivalentes"
  - "Definir critérios por grandeza antes de aceitar resultados e estudar sensibilidade ao passo e às tolerâncias."
  - "A tentativa inicial com ngspice não concluiu o retificador."
- **Ação proposta:** ampliar (P1). Lacuna explícita em VALIDATION.md: comparação externa completa do retificador pendente.
- **Evidência:** [scripts/validation/fastsim-rectifier-12-pulse/README.md](../../scripts/validation/fastsim-rectifier-12-pulse/README.md), [docs/VALIDATION.md](../../docs/VALIDATION.md), [scripts/validation/fastsim-rectifier-12-pulse](../../scripts/validation/fastsim-rectifier-12-pulse/README.md), [scripts/validation/fastsim-rectifier-12-pulse/domain.json](../../scripts/validation/fastsim-rectifier-12-pulse/domain.json), [scripts/validation/fastsim-rectifier-12-pulse/fastsim-300ms-metrics.json](../../scripts/validation/fastsim-rectifier-12-pulse/fastsim-300ms-metrics.json), [scripts/validation/fastsim-rectifier-12-pulse/openmodelica-1ms-metrics.json](../../scripts/validation/fastsim-rectifier-12-pulse/openmodelica-1ms-metrics.json), [scripts/validation/fastsim-rectifier-12-pulse/replay-partial-metrics.json](../../scripts/validation/fastsim-rectifier-12-pulse/replay-partial-metrics.json)
- **Implementação exercitada:** `experiments/fast-sim/examples/rectifier-12-pulse-scr.json`, `assets/js/fastsim/network.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `scripts/validation/fastsim-rectifier-12-pulse/README.md:3`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:22`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:24`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:26`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:28`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:36`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:40`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:42`, `scripts/validation/fastsim-rectifier-12-pulse/README.md:43`, `docs/VALIDATION.md:32`, `docs/FAST-SIM.md:1215`

### FASTSIM-CLARKE-PARK-ANALITICO

**Blocos de Clarke e Park contra projeções trigonométricas (F2).** Saídas algébricas dos seis blocos de transformação em todas as opções de escala, eixo e sequência zero.

- **Referência:** Projeções diretas sobre três eixos de fase (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** 16 configurações, seis ângulos e seis vetores; inversas e conservação de norma na escala de potência.
- **Tolerância:** 1e-12 (script); 1e-9 (teste).
- **Escopo:** Saídas algébricas; não cobre agendamento de sinais, integração do ângulo nem malha fechada.
- **Resultado registrado:** 9.360 verificações escalares, diferença máxima 1,33e-15.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - "it is not an Xcos comparison, nor does it verify signal scheduling, numeric angle integration, or a complete closed-loop controller."
- **Ação proposta:** reusar (P3). Completo para o que propõe; teste automático cobre a regressão.
- **Evidência:** [scripts/validation/fastsim-clarke-park-analytic/README.md](../../scripts/validation/fastsim-clarke-park-analytic/README.md), [scripts/validation/fastsim-clarke-park-analytic](../../scripts/validation/fastsim-clarke-park-analytic/README.md), [tests/fastsim-clarke-park.test.mjs](../../tests/fastsim-clarke-park.test.mjs), [tests/fastsim-validation-scripts.test.mjs](../../tests/fastsim-validation-scripts.test.mjs), [tests/fastsim-transforms-analitico.test.mjs](../../tests/fastsim-transforms-analitico.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`, `assets/js/fastsim/transforms.js`
- **Fontes:** `scripts/validation/fastsim-clarke-park-analytic/README.md:3`, `scripts/validation/fastsim-clarke-park-analytic/README.md:5`, `tests/fastsim-clarke-park.test.mjs:16`, `tests/fastsim-clarke-park.test.mjs:41`, `tests/fastsim-validation-scripts.test.mjs:38`, `tests/fastsim-transforms-analitico.test.mjs:1`

### FASTSIM-TERMICO-ANALITICO

**Dissipador com potência prescrita: temperatura e energia contra solução analítica.** Rede térmica linear Rth-Cth com 100 W constantes e balanço de energia amostrado.

- **Referência:** T(t) = Tamb + P·Rth·(1 − e^(−t/(Rth·Cth))) e balanço por trapézio (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** 500 s (10 constantes de tempo), passos 0,1 e 0,05 s; script Node que falha acima dos limites.
- **Tolerância:** 1e-6 °C na temperatura e 0,1 J no resíduo de energia (exploratórios).
- **Escopo:** Rede térmica isolada; não cobre perdas de semicondutores nem o balanço do inversor.
- **Resultado registrado:** Erro máx. 3,00e-12 °C e resíduo 0,001667 J (0,1 s); 4,01e-12 °C e 0,000417 J (0,05 s).
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - "it is not evidence that arbitrary coupled thermal models have this accuracy."
- **Ação proposta:** reusar (P3). Base analítica da rede térmica; o acoplamento eletrotérmico é outra entrada.
- **Evidência:** [scripts/validation/fastsim-thermal-analytic/README.md](../../scripts/validation/fastsim-thermal-analytic/README.md), [scripts/validation/fastsim-thermal-analytic](../../scripts/validation/fastsim-thermal-analytic/README.md), [tests/fastsim-crosscheck.test.mjs](../../tests/fastsim-crosscheck.test.mjs), [tests/fastsim-validation-scripts.test.mjs](../../tests/fastsim-validation-scripts.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `scripts/validation/fastsim-thermal-analytic/README.md:3`, `scripts/validation/fastsim-thermal-analytic/README.md:5`, `scripts/validation/fastsim-thermal-analytic/README.md:18`, `scripts/validation/fastsim-thermal-analytic/README.md:21`, `tests/fastsim-crosscheck.test.mjs:153`, `tests/fastsim-validation-scripts.test.mjs:21`

### FASTSIM-ELETROTERMICO-E-ENERGIA

**Acoplamento eletrotérmico e balanço de energia do inversor.** Temperatura e tensão de um MOSFET com Ron dependente da temperatura; ponto fixo do IGBT; fechamento elétrico da ponte do FOC.

- **Referência:** Próprio FastSim preditivo com passo térmico de 100 µs (versão não registrada); Ponto fixo analítico ΔT = 24 + 0,04 ΔT (IGBT) (versão não registrada). Tipo: interna-independente, analitica. Reexecutada no CI: não.
- **Método:** MOSFET 20 A, 40 ms, passo térmico 2 ms contra 100 µs; IGBT 400 ms contra ponto fixo; balanço DC − AC − dispositivos em 0,600–0,620 s.
- **Tolerância:** IGBT: Vce a 0,02 V (bin de 1%); demais sem limite registrado.
- **Escopo:** Condução constante (MOSFET), um ponto de operação (IGBT), janela de 20 ms do inversor.
- **Resultado registrado:** MOSFET: temperatura RMS 0,008185 K (preditivo) contra 0,07078 K (explícito); IGBT: Tj 50,00 °C, Vce 1,250 V, P 25,0 W; ponte: resíduo < 3e-10 J de cerca de 34,408 J.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - "Falta balanço energético completo e referência externa para perdas e térmica acoplada."
  - "O fechamento elétrico não valida as perdas térmicas."
  - "A referência é o próprio FastSim preditivo com passo térmico de 100 µs, não uma referência independente."
- **Ação proposta:** ampliar (P1). Eletrotérmico e balanço de energia completo são lacunas documentadas (F7) sem referência externa.
- **Evidência:** [scripts/validation/fastsim-predictive-merged/README.md](../../scripts/validation/fastsim-predictive-merged/README.md), [scripts/validation/fastsim-diode-merged/energy-notes.md](../../scripts/validation/fastsim-diode-merged/energy-notes.md), [docs/validation/fastsim-igbt-reverso.md](../../docs/validation/fastsim-igbt-reverso.md), [docs/validation/fastsim-foc.md](../../docs/validation/fastsim-foc.md), [scripts/validation/fastsim-predictive-merged](../../scripts/validation/fastsim-predictive-merged/README.md), [scripts/validation/fastsim-diode-merged](../../scripts/validation/fastsim-diode-merged/README.md), [scripts/validation/fastsim-predictive-merged/thermal-results.jsonl](../../scripts/validation/fastsim-predictive-merged/thermal-results.jsonl), [scripts/validation/fastsim-diode-merged/energy-results.json](../../scripts/validation/fastsim-diode-merged/energy-results.json), [tests/fastsim-igbt-reverse.test.mjs](../../tests/fastsim-igbt-reverse.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/engine.js`, `assets/js/fastsim/network.js`, `assets/js/fastsim/devices.js`
- **Fontes:** `scripts/validation/fastsim-predictive-merged/README.md:22`, `scripts/validation/fastsim-predictive-merged/README.md:28`, `scripts/validation/fastsim-predictive-merged/README.md:31`, `scripts/validation/fastsim-diode-merged/README.md:64`, `scripts/validation/fastsim-diode-merged/energy-notes.md:9`, `docs/validation/fastsim-igbt-reverso.md:50`, `docs/validation/fastsim-igbt-reverso.md:54`, `docs/validation/fastsim-igbt-reverso.md:58`, `docs/validation/fastsim-foc.md:26`

### FASTSIM-AUDIT543-TRANSFORMADOR

**Transformador k = 1 e níveis (auditoria #543, item 1).** Corrente primária, tensão secundária e derivada magnetizante com k = 1, campos residuais de outros níveis e k < 1 contra indutores acoplados.

- **Referência:** Forma fechada Ip = t/L1 + N²/RL (versão não registrada); cinductor + resistores explícitos (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** dt 1 µs, 2 ms, nove combinações de campos residuais; falha antes e passa depois.
- **Tolerância:** 1e-8 relativo.
- **Escopo:** Nível coupled monofásico; trifásico só regressão.
- **Resultado registrado:** 2,87e-14; 8,34e-14 (r1, r2); 3,04e-15 (k < 1).
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - "Trifásico compartilhado sem referência analítica própria (apenas regressão)."
  - "O nível ideal do transformador não tem magnetização de referência."
- **Ação proposta:** ampliar (P2). Monofásico fechado; falta referência para o núcleo trifásico usado no retificador de 12 pulsos.
- **Evidência:** [docs/validation/fastsim-auditoria-543.md](../../docs/validation/fastsim-auditoria-543.md), [docs/validation/fastsim-transformador-k1.md](../../docs/validation/fastsim-transformador-k1.md), [tests/fastsim-audit-543-transformer.test.mjs](../../tests/fastsim-audit-543-transformer.test.mjs), [tests/fastsim-transformer3ph.test.mjs](../../tests/fastsim-transformer3ph.test.mjs), [tests/fastsim-transformer-levels.test.mjs](../../tests/fastsim-transformer-levels.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/model.js`, `assets/js/fastsim/network.js`
- **Fontes:** `docs/validation/fastsim-auditoria-543.md:56`, `docs/validation/fastsim-auditoria-543.md:141`, `docs/validation/fastsim-auditoria-543.md:186`, `docs/validation/fastsim-auditoria-543.md:187`, `docs/validation/fastsim-transformador-k1.md:43`

### FASTSIM-AUDIT543-IGBT

**IGBT convencional: condução reversa, perdas e meia ponte (auditoria #543, item 2).** Vce, divisão canal/diodo, perdas de condução e comutação, balanço de energia de meia ponte com tempo morto.

- **Referência:** Fórmulas fechadas e balanço de Tellegen (versão não registrada); Rede de primitivas SW + diodo + diodo antiparalelo (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Matriz corrente × porta × diodo × MOSFET; meia ponte 20 kHz, 100 períodos, dt 50 ns; chopper 10 kHz com Eon/Eoff.
- **Tolerância:** 1 mV; 0,02 W; 1e-6 A; balanço 0,1%; perdas 0,2%; chopper 0,5% e 0,2%.
- **Escopo:** Modelo ideal por partes, sem capacitâncias; Err não exercitado.
- **Resultado registrado:** Vce −0,800000000 V; rede de primitivas 1,11e-16 V; balanço −3,17e-4 J de 0,3606 J (0,088%); chopper 0,13% e 0,010%.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - "Err do diodo antiparalelo e a comutação com carga indutiva não foram verificados com referência externa; sem comparação externa (SPICE/PLECS) dos exemplos de inversor."
- **Ação proposta:** ampliar (P2). Componente fechado analiticamente; falta Err e referência externa de comutação.
- **Evidência:** [docs/validation/fastsim-auditoria-543.md](../../docs/validation/fastsim-auditoria-543.md), [docs/validation/fastsim-igbt-reverso.md](../../docs/validation/fastsim-igbt-reverso.md), [tests/fastsim-audit-543-igbt.test.mjs](../../tests/fastsim-audit-543-igbt.test.mjs), [tests/fastsim-igbt-reverse.test.mjs](../../tests/fastsim-igbt-reverse.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/model.js`, `assets/js/fastsim/devices.js`
- **Fontes:** `docs/validation/fastsim-auditoria-543.md:69`, `docs/validation/fastsim-auditoria-543.md:74`, `docs/validation/fastsim-auditoria-543.md:76`, `docs/validation/fastsim-auditoria-543.md:81`, `docs/validation/fastsim-auditoria-543.md:190`, `docs/validation/fastsim-igbt-reverso.md:33`

### FASTSIM-AUDIT543-PARASITAS

**Resistências parasitas rser e rpar (auditoria #543, item 3).** Recusa de valores inválidos e resposta livre/energia com rser e rpar válidos em L, C, acoplados, transformadores e motores.

- **Referência:** Exponenciais fechadas e contabilidade de energia por trapézio (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Passo τ/400, 12 τ; convergência da energia ao dividir dt.
- **Tolerância:** 1e-9 na resposta; energia 2e-4 com razão > 3; acoplados 1e-3.
- **Escopo:** Respostas livres lineares.
- **Resultado registrado:** Desvio ~1e-14; energia 5,21e-7 (dt/2), razão 4,00.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - "A verificação do inspetor só julga literais numéricos; expressões e variáveis são recusadas na compilação do modelo."
- **Ação proposta:** reusar (P3). Fechado nos critérios originais.
- **Evidência:** [docs/validation/fastsim-auditoria-543.md](../../docs/validation/fastsim-auditoria-543.md), [docs/validation/fastsim-resistencias-parasitas.md](../../docs/validation/fastsim-resistencias-parasitas.md), [tests/fastsim-audit-543-parasitics.test.mjs](../../tests/fastsim-audit-543-parasitics.test.mjs), [tests/fastsim-parasitic-resistances.test.mjs](../../tests/fastsim-parasitic-resistances.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/model.js`
- **Fontes:** `docs/validation/fastsim-auditoria-543.md:96`, `docs/validation/fastsim-auditoria-543.md:155`, `docs/validation/fastsim-auditoria-543.md:156`, `docs/validation/fastsim-resistencias-parasitas.md:28`

### FASTSIM-AUDIT543-CORRENTE-INDUTOR

**Corrente terminal do indutor com Rpar (auditoria #543, item 4).** iTerminal = iL + vL/Rpar, igualdade com amperímetro em série, identidade de potência e balanço de energia.

- **Referência:** Amperímetro em série, sonda de tensão independente e identidade de potência (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Sete configurações, 600 passos com degrau de 10 V para −4 V.
- **Tolerância:** 1e-9 (identidades); 5e-4 relativo no balanço.
- **Escopo:** Indutor linear e saturável; indutores internos de motores e transformadores fora.
- **Resultado registrado:** 3,85e-16; 3,29e-16 contra amperímetro; balanço 6,40e-6 J de 3,5e-2 J.
- **Nível e estado:** analitico; validado no escopo.
- **Lacunas:**
  - "Não foi tratada a corrente terminal dos indutores internos de motores e transformadores."
- **Ação proposta:** reusar (P3). Fechado nos critérios originais.
- **Evidência:** [docs/validation/fastsim-auditoria-543.md](../../docs/validation/fastsim-auditoria-543.md), [docs/validation/fastsim-corrente-terminal-indutor.md](../../docs/validation/fastsim-corrente-terminal-indutor.md), [tests/fastsim-audit-543-inductor-terminal.test.mjs](../../tests/fastsim-audit-543-inductor-terminal.test.mjs), [tests/fastsim-inductor-terminal-current.test.mjs](../../tests/fastsim-inductor-terminal-current.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/model.js`
- **Fontes:** `docs/validation/fastsim-auditoria-543.md:113`, `docs/validation/fastsim-auditoria-543.md:118`, `docs/validation/fastsim-auditoria-543.md:159`, `docs/validation/fastsim-corrente-terminal-indutor.md:24`

### FASTSIM-EXPM-DISCRETIZACAO

**Exponencial da discretização (expmTaylor) contra exponencial em dupla-dupla nos exemplos.** Desvio das trajetórias de inverter-motor, rectifier-12-pulse e motor-afundamento-emt causado pela exponencial matricial.

- **Referência:** Exponencial em aritmética dupla-dupla no script, conferida com mpmath de 90 dígitos (não registrado (Node 22)). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Mesmo modelo, passo e grade com três exponenciais; desvio RMS relativo do pior sinal; perturbação de 1 ± 2^-52.
- **Tolerância:** Teste: referência < 4e-16 em casos fechados; expmTaylor < 1e-7 e menor que Padé em redes rígidas.
- **Escopo:** Só a exponencial é de alta precisão; não compara com outro simulador.
- **Resultado registrado:** motor-afundamento-emt: 1,07e-5 → 7,9e-7; inverter-motor: 8,4e-2 → 5,4e-2; rectifier 1 µs: 2,15e-2 → 2,18e-2.
- **Divergências registradas:** No retificador a nova exponencial não é mais precisa ponto a ponto; corrente de linha instantânea não confiável melhor que cerca de 2%.
- **Nível e estado:** referencia-independente; validado no escopo.
- **Lacunas:**
  - "Isto não compara os exemplos com outro simulador nem com medições."
  - "Em matrizes não normais de rigidez extrema (razão de 1e16 entre os modos) as duas exponenciais perdem o modo lento."
- **Ação proposta:** reusar (P3). Quantifica o piso numérico da discretização; útil para fixar tolerâncias dos exemplos chaveados.
- **Evidência:** [docs/validation/fastsim-expm.md](../../docs/validation/fastsim-expm.md), [scripts/validation/fastsim-expm-trajectories.mjs](../../scripts/validation/fastsim-expm-trajectories.mjs), [data/reference-examples.json](../../data/reference-examples.json), [tests/core-expm-taylor.test.mjs](../../tests/core-expm-taylor.test.mjs), [tests/fastsim-expm-deviation.test.mjs](../../tests/fastsim-expm-deviation.test.mjs)
- **Implementação exercitada:** `assets/js/core/matrix.js`, `assets/js/fastsim/network.js`
- **Fontes:** `docs/validation/fastsim-expm.md:10`, `docs/validation/fastsim-expm.md:20`, `docs/validation/fastsim-expm.md:25`, `docs/validation/fastsim-expm.md:65`, `docs/validation/fastsim-expm.md:70`, `docs/validation/fastsim-expm.md:71`, `tests/core-expm-taylor.test.mjs:64`

### FASTSIM-EXEMPLOS-REFERENCIA

**Exemplos oficiais como referência de regressão (dab-battery, buck, inverter-motor, retificadores, pv-boost).** Mesmo arquivo (sha256) e mesmas estatísticas por sinal (mín., máx., média, RMS, último e oito médias) a cada execução.

- **Referência:** Resultado congelado do próprio FastSim (versão por exemplo em data/reference-examples.json). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** O teste simula cada exemplo como ele abre e compara com o registro; mudança intencional gera nova versão com motivo.
- **Tolerância:** Relativa ao maior valor do sinal: 1e-6; 1e-3 nos exemplos com chaveamento, máquinas ou controle que comuta.
- **Escopo:** 33 exemplos oficiais, incluindo os conversores e acionamentos.
- **Resultado registrado:** Não registrado em relatório (o teste apenas aprova ou reprova).
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - "Não vale como erro do modelo em relação à realidade."
- **Ação proposta:** reusar (P3). Protege contra mudanças involuntárias; não é evidência de exatidão.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [data/reference-examples.json](../../data/reference-examples.json), [tests/reference-examples.test.mjs](../../tests/reference-examples.test.mjs)
- **Implementação exercitada:** `scripts/reference-examples.mjs`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/FAST-SIM.md:1550`, `docs/FAST-SIM.md:1551`, `docs/FAST-SIM.md:1555`, `tests/reference-examples.test.mjs:21`, `tests/reference-examples.test.mjs:23`

### FASTSIM-PV-BOOST-MPPT

**Gerador fotovoltaico e exemplo boost com MPPT (pv-boost-mrac).** Curva do gerador PV (forma fechada) e comportamento do boost médio × chaveado e do MPPT no exemplo do artigo.

- **Referência:** De Soto por Lambert W contra bisseção; funções do modelo IEC (versão não registrada); Conversor médio contra chaveado no próprio FastSim (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Testes do npm: curva e tabela do gerador; média dos sinais do boost médio e chaveado nos últimos 60 ms; energia capturada no MPPT.
- **Tolerância:** Pmp < 0,35% (12 a 1400 W/m²); médio × chaveado < 3%; energia disponível ± 0,003 Wh; captura entre 98% e 100,3%.
- **Escopo:** Exemplo do artigo; os limites verificam o comportamento da simulação.
- **Resultado registrado:** Limites do teste; valores não registrados em relatório.
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - "The limits are wide: they check the behaviour of this simulation, they do not validate the paper."
  - Inferido: sem referência externa para o boost chaveado nem para o MPPT.
- **Ação proposta:** ampliar (P2). PV/MPPT aparece na tabela V3 e só tem verificação interna.
- **Evidência:** [docs/PHOTOVOLTAIC.md](../../docs/PHOTOVOLTAIC.md), [tests/fastsim-pv-generator.test.mjs](../../tests/fastsim-pv-generator.test.mjs), [tests/fastsim-example-pv-boost.test.mjs](../../tests/fastsim-example-pv-boost.test.mjs), [tests/fastsim-pv-generator-catalogo.test.mjs](../../tests/fastsim-pv-generator-catalogo.test.mjs)
- **Implementação exercitada:** `assets/js/core/photovoltaic.js`, `experiments/fast-sim/examples/pv-boost-mrac.evlm`, `assets/js/fastsim/runner.js`
- **Fontes:** `tests/fastsim-example-pv-boost.test.mjs:2`, `tests/fastsim-example-pv-boost.test.mjs:80`, `tests/fastsim-example-pv-boost.test.mjs:91`, `tests/fastsim-pv-generator.test.mjs:58`, `tests/fastsim-pv-generator.test.mjs:69`

### FASTSIM-DESEMPENHO

**Tempos de execução: FastSim contra OpenModelica/FMU e variantes de acoplamento e localização.** Medianas de tempo de simulação em casos escalares, inversor+motor de 1 ms e FOC de 1 s.

- **Referência:** OpenModelica FMU 2.0 CVODE e executável DASSL (OpenModelica v1.28.0-dev.beta.1.23). Tipo: externa. Reexecutada no CI: não.
- **Método:** Processos persistentes, aquecimento e medianas (20+41 ou 2+5 execuções), CPU compartilhada.
- **Tolerância:** Não se aplica (desempenho).
- **Escopo:** Node 24.24.0 em Linux; não mede navegador.
- **Resultado registrado:** Inversor+motor 1 ms: FastSim 3,29–3,44 ms contra FMU 1,55–1,63 ms; escalar persistente 3,07–3,52 contra 3,60–3,64 ms; FOC 1 s: 5,555 s (retido) e 5,731 s (predição).
- **Nível e estado:** desempenho; validado no escopo.
- **Lacunas:**
  - "O tempo observado da FMU foi menor neste ensaio, mas não é uma comparação de trabalho idêntico"
  - "Não foi executado no navegador"
- **Ação proposta:** adiar (P3). Desempenho não é exatidão; fora do escopo da validação numérica.
- **Evidência:** [scripts/validation/fastsim-threephase-om/README.md](../../scripts/validation/fastsim-threephase-om/README.md), [scripts/validation/fastsim-induction/README.md](../../scripts/validation/fastsim-induction/README.md), [scripts/validation/fastsim-predictive-merged/README.md](../../scripts/validation/fastsim-predictive-merged/README.md), [scripts/validation/fastsim-speed-prediction/README.md](../../scripts/validation/fastsim-speed-prediction/README.md), [scripts/validation/fastsim-diode-merged/benchmark.md](../../scripts/validation/fastsim-diode-merged/benchmark.md), [scripts/validation/fastsim-diode-recovery/README.md](../../scripts/validation/fastsim-diode-recovery/README.md), [scripts/validation/fastsim-threephase-om](../../scripts/validation/fastsim-threephase-om/README.md), [scripts/validation/fastsim-induction](../../scripts/validation/fastsim-induction/README.md), [scripts/validation/fastsim-predictive-merged](../../scripts/validation/fastsim-predictive-merged/README.md), [scripts/validation/fastsim-speed-prediction](../../scripts/validation/fastsim-speed-prediction/README.md), [scripts/validation/fastsim-diode-merged](../../scripts/validation/fastsim-diode-merged/README.md), [scripts/validation/fastsim-diode-recovery](../../scripts/validation/fastsim-diode-recovery/README.md), [scripts/validation/fastsim-predictive-merged/benchmark-results.json](../../scripts/validation/fastsim-predictive-merged/benchmark-results.json), [scripts/validation/fastsim-speed-prediction/benchmark-results.json](../../scripts/validation/fastsim-speed-prediction/benchmark-results.json), [scripts/validation/fastsim-diode-merged/benchmark.json](../../scripts/validation/fastsim-diode-merged/benchmark.json), [scripts/validation/fastsim-diode-merged/benchmark-initial.json](../../scripts/validation/fastsim-diode-merged/benchmark-initial.json)
- **Implementação exercitada:** `assets/js/fastsim/engine.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `scripts/validation/fastsim-threephase-om/README.md:54`, `scripts/validation/fastsim-threephase-om/README.md:60`, `scripts/validation/fastsim-induction/README.md:184`, `scripts/validation/fastsim-predictive-merged/README.md:39`, `scripts/validation/fastsim-speed-prediction/README.md:50`, `scripts/validation/fastsim-diode-merged/benchmark.md:9`, `scripts/validation/fastsim-diode-recovery/README.md:35`

### FASTSIM-AUDITORIA-SF-F1-INSTANTE-MEDICAO

**Auditoria Spice/FastSim F1: instante das medições elétricas.** Medição no instante registrado (não no ponto médio usado para integrar) em fontes senoidais, inclusive t = 0.

- **Referência:** sin(2π·1000·t) no instante registrado (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Achado (12/12/2026): vsine 1 V, 1 kHz, 1 kΩ, dt 100 µs, medição 0,3090 V em t = 0 e defasagem de 18°. Regressão: mesmo circuito com voltímetro e amperímetro, dt 1e-4 e 5e-5, e caso preditivo a 50 Hz.
- **Tolerância:** 1e-10 em tensão e corrente (×1000) contra o seno analítico.
- **Escopo:** Fontes senoidais nativas; carga resistiva.
- **Resultado registrado:** Tratado na PR #318 (tabela de acompanhamento de 15/12). Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Divergências registradas:** Achado original: medição 0,3090 V em t = 0 (referência 0) e −0,3090 V em 1 ms.
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Verificar também fontes controladas, eventos e realimentação para evitar alterar a causalidade." (aceite proposto)
  - Inferido: o teste da regressão cobre só fontes senoidais nativas com carga resistiva; fontes controladas aparecem em tests/fastsim-source-events.test.mjs (FASTSIM-CTRL-EVENTOS-COMUTACAO).
- **Ação proposta:** reusar (P3). Achado corrigido e guardado por teste analítico no npm test.
- **Evidência:** [docs/validation/auditoria-spice-fastsim.md](../../docs/validation/auditoria-spice-fastsim.md), [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-engine-domains.test.mjs](../../tests/fastsim-engine-domains.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/engine.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/validation/auditoria-spice-fastsim.md:21`, `docs/validation/auditoria-spice-fastsim.md:51`, `docs/validation/auditoria-spice-fastsim.md:53`, `docs/validation/auditoria-spice-fastsim.md:57`, `docs/validation/auditoria-spice-fastsim.md:60`, `docs/validation/auditoria-spice-fastsim.md:62`, `docs/validation/auditoria-spice-fastsim.md:64`, `docs/FAST-SIM.md:595`, `tests/fastsim-engine-domains.test.mjs:89`, `tests/fastsim-engine-domains.test.mjs:157`, `tests/fastsim-engine-domains.test.mjs:167`

### FASTSIM-AUDITORIA-SF-F2-LIMITE-ITERACOES

**Auditoria Spice/FastSim F2: limite de iterações de dispositivos.** Ao esgotar maxSwitchIter com inconsistência, falhar com dispositivo, motivo e instante, também em subpassos de eventos.

- **Referência:** Retificador de meia onda: vo = 9,3·100/100,001 V (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Achado: com maxSwitchIter = 1 a saída foi 0,0001 V sem diagnóstico. Regressão: limites 1, 2 e 8, com e sem evento no passo; segmentos NR; runModel com erro no instante 2 ms e dispositivo D1.
- **Tolerância:** Limite 1: erro FASTSIM_CONVERGENCE com D1 e subpasso; limites 2 e 8: vo dentro de 1e-8 V.
- **Escopo:** Diodos e segmentos NR; rede mínima.
- **Resultado registrado:** Tratado na PR #318. Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Divergências registradas:** Achado original: 0,0001 V sem diagnóstico com maxSwitchIter = 1 (padrão 8 convergiu em duas iterações para 9,2999 V).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "impedir que uma execução inválida entre como sucesso numa otimização" (aceite proposto)
  - Inferido: não foi localizado teste que confirme a exclusão de uma execução com FASTSIM_CONVERGENCE numa varredura ou otimização.
- **Ação proposta:** reusar (P3). Diagnóstico implementado e testado; falta só confirmar a propagação em otimizações.
- **Evidência:** [docs/validation/auditoria-spice-fastsim.md](../../docs/validation/auditoria-spice-fastsim.md), [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-network.test.mjs](../../tests/fastsim-network.test.mjs), [tests/fastsim-engine-domains.test.mjs](../../tests/fastsim-engine-domains.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/network.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `docs/validation/auditoria-spice-fastsim.md:21`, `docs/validation/auditoria-spice-fastsim.md:66`, `docs/validation/auditoria-spice-fastsim.md:68`, `docs/validation/auditoria-spice-fastsim.md:70`, `docs/FAST-SIM.md:47`, `tests/fastsim-network.test.mjs:194`, `tests/fastsim-network.test.mjs:205`, `tests/fastsim-network.test.mjs:206`, `tests/fastsim-network.test.mjs:211`, `tests/fastsim-network.test.mjs:221`, `tests/fastsim-engine-domains.test.mjs:173`, `tests/fastsim-engine-domains.test.mjs:181`

### FASTSIM-AUDITORIA-SF-F3-MEMORIA-DISCRETOS

**Auditoria Spice/FastSim F3: orçamento de memória dos sinais discretos.** Conferir o limite MAX_RECORDED (5e7 números) antes de alocar, contando discretos, complexos e eixos compartilhados.

- **Referência:** Contagem de números gravados feita à mão (72 no total, 36 discretos) (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Achado por inspeção (sem esgotamento provocado). Regressão: recordingLayout abaixo, no limite e acima de um orçamento reduzido; mensagem específica quando só os discretos excedem.
- **Tolerância:** Contagens exatas; erro /excede o limite/ e mensagem que decimation não reduz as amostras discretas.
- **Escopo:** Sinais reais e complexos, discretos com eixo de tempo compartilhado, recordInterval.
- **Resultado registrado:** Tratado na PR #319. Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - Inferido: docs/FAST-SIM.md:1277 ainda descreve só o erro "sugerindo `decimation` maior", sem a mensagem para excesso só de discretos.
- **Ação proposta:** reusar (P3). Verificação de contrato (não numérica) fechada pelos critérios de aceite.
- **Evidência:** [docs/validation/auditoria-spice-fastsim.md](../../docs/validation/auditoria-spice-fastsim.md), [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-record-budget.test.mjs](../../tests/fastsim-record-budget.test.mjs), [tests/fastsim-review.test.mjs](../../tests/fastsim-review.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/engine.js`
- **Fontes:** `docs/validation/auditoria-spice-fastsim.md:22`, `docs/validation/auditoria-spice-fastsim.md:100`, `docs/validation/auditoria-spice-fastsim.md:102`, `docs/validation/auditoria-spice-fastsim.md:104`, `docs/FAST-SIM.md:1277`, `assets/js/fastsim/engine.js:387`, `assets/js/fastsim/engine.js:390`, `tests/fastsim-record-budget.test.mjs:13`, `tests/fastsim-record-budget.test.mjs:21`, `tests/fastsim-record-budget.test.mjs:24`, `tests/fastsim-review.test.mjs:66`

### FASTSIM-AUDITORIA-SF-F4-DURACAO-EFETIVA

**Auditoria Spice/FastSim F4: duração efetiva da simulação.** Mostrar a duração efetiva (passo mais próximo) e a última amostra gravada antes de simular.

- **Referência:** steps = round(tStop/dt) e último ponto da grade de gravação calculados à mão (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Achado: dt 100 µs, durações 1000, 960 e 40 µs resultaram em 1000, 1000 e 0 µs. Regressão: simulationTimes com os mesmos casos, decimação 3 e recordInterval.
- **Tolerância:** Igualdade exata de steps, stop e last.
- **Escopo:** Prévia da interface; o motor continua arredondando para o passo mais próximo.
- **Resultado registrado:** Tratado na PR #319 pela opção "mostrar duração efetiva" do aceite. Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Divergências registradas:** Achado original: 960 µs → 1000 µs e 40 µs → 0 µs sem aviso.
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - Inferido: o motor continua com N = round(tStop/dt) (engine.js:455); a correção escolhida foi exibir a duração efetiva (app.js:928), não recusar valores fora da grade.
- **Ação proposta:** reusar (P3). Contrato de apresentação fechado e coberto por teste.
- **Evidência:** [docs/validation/auditoria-spice-fastsim.md](../../docs/validation/auditoria-spice-fastsim.md), [tests/fastsim-time-preview.test.mjs](../../tests/fastsim-time-preview.test.mjs)
- **Implementação exercitada:** `experiments/fast-sim/model-core.js`, `experiments/fast-sim/app.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `docs/validation/auditoria-spice-fastsim.md:22`, `docs/validation/auditoria-spice-fastsim.md:108`, `docs/validation/auditoria-spice-fastsim.md:110`, `docs/validation/auditoria-spice-fastsim.md:112`, `experiments/fast-sim/model-core.js:10`, `experiments/fast-sim/model-core.js:11`, `experiments/fast-sim/app.js:928`, `assets/js/fastsim/engine.js:455`, `tests/fastsim-time-preview.test.mjs:5`, `tests/fastsim-time-preview.test.mjs:12`

### FASTSIM-MAQ-PMSM

**Máquina síncrona de ímãs permanentes (pmsm): regime dq, saliência, Rc e fem.** Correntes dq e torque em regime a velocidade fixa, polos lisos e salientes, perdas no ferro, fem em vazio λ·ωe e Te = 1,5·p·λ·iq.

- **Referência:** Solução algébrica dq em regime (com Ld, Lq e Rc), λ·ωe e 1,5·p·λ·iq escritas no teste (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Fonte trifásica, J = 1e6 (velocidade fixa), médias nos últimos 20 % de 0,3 s; dt 1e-5, 2e-4 e 5× o limite antigo de estabilidade; modo preditivo.
- **Tolerância:** id, iq e Te a 0,1 % da solução dq algébrica (também com dt grande, ωe·dt = 0,063, e no acoplamento preditivo); erro de Te caindo mais de 3× a cada dt/2; 5× o limite de passo 5 %; Pfe e balanço 2 %; fem e torque 0,5 %.
- **Escopo:** Velocidade constante; Ld < Lq e Ld > Lq; Rc = 60 Ω; linha π nos terminais.
- **Resultado registrado:** Medido em 02/01/2027 (motor sem mudança): até 8,2e-5 no torque com ωe·dt = 0,063, segunda ordem (≈4× a cada dt/2), e ≈2e-5 de corrente vindos do rpar de 1 MΩ da máquina; os limites do teste eram 1 % e 2 % desde a criação (4bcb7072) e passaram a 0,1 %.
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Hipóteses: indutâncias constantes (sem saturação nem saturação cruzada), sem harmônicas de espaço, sem amortecimento."
  - Inferido: sem transitório contra referência independente, sem referência externa (OpenModelica etc.) e sem ensaio da pmsm com inversor/FOC.
- **Ação proposta:** ampliar (P2). Regime verificado analiticamente; falta transitório e acionamento com referência externa (tabela V3).
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-phase2.test.mjs](../../tests/fastsim-phase2.test.mjs), [tests/fastsim-components.test.mjs](../../tests/fastsim-components.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/devices.js`, `assets/js/fastsim/network.js`
- **Fontes:** `docs/FAST-SIM.md:761`, `docs/FAST-SIM.md:776`, `docs/FAST-SIM.md:777`, `tests/fastsim-phase2.test.mjs:1`, `tests/fastsim-phase2.test.mjs:60`, `tests/fastsim-phase2.test.mjs:64`, `tests/fastsim-phase2.test.mjs:65`, `tests/fastsim-phase2.test.mjs:74`, `tests/fastsim-phase2.test.mjs:89`, `tests/fastsim-phase2.test.mjs:177`, `tests/fastsim-components.test.mjs:174`, `tests/fastsim-components.test.mjs:182`, `tests/fastsim-components.test.mjs:198`

### FASTSIM-MAQ-WFSM

**Máquina síncrona de campo externo (wfsm): fem, balanço, equivalência com a pmsm e degrau de campo contra RK4.** fem em vazio Maf·if·ωe, if = Vf/Rf em carga, balanço Te·ωm, equivalência com pmsm de λ = Maf·if e transitório de campo acoplado aos eixos d/q.

- **Referência:** RK4 independente das equações dq com campo (h = 2e-5 s) escrito no teste (versão não registrada); Fasor por fase E/\|Rs + RL + jωe·Ls\| e tensão de linha √3·Maf·if·ωe (versão não registrada). Tipo: interna-independente, analitica. Reexecutada no CI: não.
- **Método:** Gerador a velocidade constante (J = 1e6), campo em degrau de 48 V, carga R em estrela; projeção dq das correntes com θe medido.
- **Tolerância:** fem 1 %; frequência 3 %; if 1 %; corrente e potência 2 %; equivalência com pmsm 2 %; degrau de campo: if < 3 %, id < 5 %.
- **Escopo:** Ld = Lq; κ² ≈ 0,29; RL 4 a 6 Ω; até 4 s.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** referencia-independente; regressão passou.
- **Lacunas:**
  - "Hipóteses: sem enrolamentos amortecedores, sem saturação nem saturação cruzada, `Ld`, `Lq` constantes."
  - Inferido: transitório comparado só com Ld = Lq e a velocidade constante; sem referência externa e sem ensaio com retificador/excitatriz chaveada.
- **Ação proposta:** ampliar (P2). Única máquina síncrona com transitório contra integração independente; falta saliência no transitório e referência externa. As comparações RMS × EMT da wfsm estão em SEP-RMS-EMT-SINCRONA-FALTA e SEP-RMS-EMT-SINCRONA-DEGRAUS.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-wfsm.test.mjs](../../tests/fastsim-wfsm.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/devices.js`, `assets/js/fastsim/network.js`
- **Fontes:** `docs/FAST-SIM.md:778`, `docs/FAST-SIM.md:783`, `docs/FAST-SIM.md:784`, `docs/FAST-SIM.md:785`, `docs/FAST-SIM.md:786`, `tests/fastsim-wfsm.test.mjs:1`, `tests/fastsim-wfsm.test.mjs:47`, `tests/fastsim-wfsm.test.mjs:50`, `tests/fastsim-wfsm.test.mjs:58`, `tests/fastsim-wfsm.test.mjs:62`, `tests/fastsim-wfsm.test.mjs:77`, `tests/fastsim-wfsm.test.mjs:82`, `tests/fastsim-wfsm.test.mjs:113`, `tests/fastsim-wfsm.test.mjs:114`, `tests/fastsim-wfsm.test.mjs:125`

### FASTSIM-MAQ-SINCRONA-GERADORES-PARALELO

**Máquina síncrona em sistema: três geradores wfsm em paralelo com regulação (exemplo).** Regime de 60 Hz e 220 V, sincronismo, corrente da carga desbalanceada, balanço de potência, partida de motor e distúrbio de torque.

- **Referência:** Fasores da carga em Y sem neutro (Vn = ΣYk·Vk/ΣYk) e 20 N·m × 188,5 rad/s (versão não registrada); Mesmo exemplo com dt = 2e-4 s contra 1e-4 s (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Simula o exemplo synchronous-generators.evlm como abre; médias em janelas de 1 s no fim.
- **Tolerância:** Tensão ±0,5 V; frequência ±0,05 rad/s; correntes da carga 5 %; ΔP entre 3,3 e 4,2 kW; convergência 0,3 V e 0,3 rad/s.
- **Escopo:** Um exemplo; máquinas de 15 kVA, AVR, regulador com estatismo, CAG e CCT.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - Inferido: a maior parte das verificações são faixas de plausibilidade do exemplo; o balanço de potência aceita qualquer geração entre a soma das cargas e essa soma mais 50 % da potência mecânica do motor.
  - Inferido: no FastSim a "Máquina síncrona" é um item com duas excitações (pmsm e wfsm); não há modelo síncrono com amortecedores.
- **Ação proposta:** ampliar (P2). Regressão de exemplo com poucas grandezas analíticas; uma comparação externa do sistema (ou RMS × EMT com o mesmo desenho) daria evidência independente.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-synchronous-generators.test.mjs](../../tests/fastsim-synchronous-generators.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/devices.js`, `assets/js/fastsim/runner.js`
- **Fontes:** `docs/FAST-SIM.md:1191`, `tests/fastsim-synchronous-generators.test.mjs:1`, `tests/fastsim-synchronous-generators.test.mjs:36`, `tests/fastsim-synchronous-generators.test.mjs:39`, `tests/fastsim-synchronous-generators.test.mjs:40`, `tests/fastsim-synchronous-generators.test.mjs:52`, `tests/fastsim-synchronous-generators.test.mjs:58`, `tests/fastsim-synchronous-generators.test.mjs:77`, `tests/fastsim-synchronous-generators.test.mjs:78`, `tests/fastsim-synchronous-generators.test.mjs:66`, `tests/fastsim-synchronous-generators.test.mjs:82`, `tests/fastsim-wfsm.test.mjs:125`, `tests/fastsim-wfsm.test.mjs:134`

## Frente: FastSim controle

FastSim: blocos de controle, tempo discreto, eventos e subsistemas condicionados. Fonte: [docs/validation/inventario/controle.json](../../docs/validation/inventario/controle.json). Base consultada: `0157fd9be4c9` (2027-01-02).

Observações gerais:

- Nenhum bloco de controle discreto, evento ou subsistema condicionado do FastSim tem comparação com ferramenta externa; a auditoria lista Scilab/Xcos como referência prevista para "controle contínuo e discreto, diagramas de blocos e sistemas multitaxa" (auditoria-spice-fastsim.md:128), não executada. A única referência externa de controle discreto é o controlador FOC (FASTSIM-FOC-CONTROLE-DISCRETO).
- Nos testes C1–C8 o oráculo é, em geral, uma sequência calculada à mão a partir do contrato documentado; semânticas de ordem (cadeias e anéis de registradores, instantes coincidentes, domínio auto, Ts herdado) são verificadas por autoconsistência: independência da ordem de declaração, igualdade entre métodos de integração ou entre Ts herdado e escrito.
- Lacunas para a V1: cadeias multitaxa longas, eventos coincidentes entre fontes, relógios e triggers, enable/trigger aninhados (só dois níveis de enable testados; trigger não aceita blocos com período próprio) e pulsos menores que dt (só com origem rastreável e switchingEvents).
- Limitação do C8b confirmada em FAST-SIM.md:1237 e :1225-1226: disparo observado só na grade nominal, duas bordas no mesmo dt contam uma vez, recusa de blocos com período próprio ou dependentes do passo; localização do instante da borda e sync=tick ficam para entregas futuras.
- Reexecução na V0 (02/01/2027, Node v22.24.0, clone em a2463044 sobre a base 0157fd9b; não é relatório versionado): os 46 arquivos citados em testes, os 8 de nao_catalogados e tests/fastsim-steady-start.test.mjs (citado na frente SEP) passaram: 600/600 testes em 55 arquivos. tests/core-discretization.test.mjs e tests/core-timeresp.test.mjs, citados só como fonte, não foram reexecutados.
- Os achados F1–F4 da auditoria Spice/FastSim (auditoria-spice-fastsim.md) não são os F1–F4 de fastsim-foc.md usados nos títulos de FASTSIM-INDUCAO-MAQUINA-ISOLADA, FASTSIM-CLARKE-PARK-ANALITICO, FASTSIM-FOC-CONTROLE-DISCRETO e FASTSIM-PWM-GATES; por isso os ids desta parte usam FASTSIM-AUDITORIA-SF-.
- O C1–C8 só aparece numerado em comentários e títulos (timer.js:2, FAST-SIM.md:320, :312, :447, :1207, :1219 e cabeçalhos dos testes); ROADMAP.md não lista as etapas e o plano citado como #1055 não está no clone.

| Caso | Referência | Nível | Estado | Teste no `npm test` | Ação |
|---|---|---|---|---|---|
| [FASTSIM-CTRL-TIMER](#fastsim-ctrl-timer) Timer lógico TON/TOF/TP contínuo e discreto (C1) | Sequências esperadas escritas à mão e área de pulso T/período (versão não registrada); Reimplementação da semântica discreta (última borda e início do pulso) no teste, 500 comandos pseudoaleatórios (versão não registrada) | analitico | regressão passou | sim | ampliar (P2) |
| [FASTSIM-CTRL-SAMPLE-HOLD](#fastsim-ctrl-sample-hold) Triggered Sample and Hold contínuo e discreto, com localização da borda (C2/C2b) | Valores da rampa u = 1000·t nos instantes de borda calculados à mão (versão não registrada) | analitico | regressão passou | sim | ampliar (P2) |
| [FASTSIM-CTRL-FLIPFLOP-LATCH](#fastsim-ctrl-flipflop-latch) Latch SR e flip-flops SR, D e JK, contínuos e discretos (C3/C3b) | Sequências de q calculadas à mão e razão cíclica/área (t − t0)/período (versão não registrada) | analitico | regressão passou | sim | ampliar (P2) |
| [FASTSIM-CTRL-LUT](#fastsim-ctrl-lut) Tabela de consulta 1-D e 2-D, contínua e discreta (C4) | Superfície analítica amostrada na malha (2-D) (versão não registrada); Segmento por busca no teste e extrapolação do primeiro/último segmento (1-D) (versão não registrada) | analitico | regressão passou | sim | reusar (P3) |
| [FASTSIM-CTRL-EDGE-DETECT](#fastsim-ctrl-edge-detect) Detector de bordas e passagem por zero (C5) | Sinal de sin(2πf·k·Ts) calculado nas mesmas amostras e sequências escritas à mão (versão não registrada) | analitico | regressão passou | sim | ampliar (P2) |
| [FASTSIM-CTRL-COUNTER](#fastsim-ctrl-counter) Contador de eventos com passo, limites, volta e reset (C6) | Sequências escritas à mão e floor(1e-3/per) bordas (versão não registrada); Oráculo BigInt para o módulo perto de MAX_SAFE_INTEGER (versão não registrada) | analitico | regressão passou | sim | reusar (P3) |
| [FASTSIM-CTRL-FSM](#fastsim-ctrl-fsm) Sequenciador / máquina de estados de Moore (C7) | Sequências de estados e saídas escritas à mão (versão não registrada) | analitico | regressão passou | sim | ampliar (P2) |
| [FASTSIM-CTRL-ENABLE](#fastsim-ctrl-enable) Subsistema habilitado (enable, C8a) | Integral de 1000·t por passo de 0,1 ms (0,1 por passo) e degraus de 1000 por tick calculados à mão (versão não registrada) | analitico | regressão passou | sim | ampliar (P1) |
| [FASTSIM-CTRL-TRIGGER](#fastsim-ctrl-trigger) Subsistema disparado (trigger, C8b, primeira entrega) | Valores da rampa 1000·t nas bordas do relógio (0,5, 2,5, 4,5 … ms) calculados à mão (versão não registrada) | analitico | regressão passou | sim | ampliar (P1) |
| [FASTSIM-CTRL-TS-HERDADO-AUTO](#fastsim-ctrl-ts-herdado-auto) Ts herdado (Ts = -1), domínio automático e propagação de taxa por blocos algébricos | Mesmo modelo com o Ts escrito à mão (domain=discrete, Ts explícito) (versão não registrada) | regressao | regressão passou | sim | ampliar (P2) |
| [FASTSIM-CTRL-MULTITAXA-AGENDA](#fastsim-ctrl-multitaxa-agenda) Tempo discreto, múltiplas taxas, offset e relógios fora da grade | Simulador passo a passo da mesma semântica escrito no teste (saídas em ordem topológica, depois updates) (versão não registrada); Instantes n·Ts + offset e carga ∑ retenções do ZOH calculados à mão (versão não registrada) | analitico | regressão passou | sim | ampliar (P1) |
| [FASTSIM-CTRL-EVENTOS-COMUTACAO](#fastsim-ctrl-eventos-comutacao) Eventos de fontes, PWM, comparadores e lógica: instantes fora da grade | RL com evento único fora da grade: i = V/(R+Ron)(1 − e^(−(t−t*)/τ)); solução por trechos; área de pulso 5e-6 (versão não registrada) | analitico | regressão passou | sim | ampliar (P2) |
| [FASTSIM-CTRL-NAO-LINEARES-SINAL](#fastsim-ctrl-nao-lineares-sinal) Unwrap/wrap, rate limiter, relé e folga: contínuos e discretos | Sequências fechadas (W·k·Ts, min(5, 0,4·k), 0,8·k − 0,2) escritas no teste (versão não registrada); Equivalência auto = discreto com Ts = -1 e auto = contínuo (versão não registrada) | analitico | regressão passou | sim | reusar (P3) |
| [FASTSIM-CTRL-PID](#fastsim-ctrl-pid) Controlador PI/PID contínuo, discretizado e discreto, com anti-windup | Kp + Ki·t, Kp + Ki·t + (Kd/Tf)e^(−t/Tf), Ki·Ts·(n + 1/2), amplitude 1/ωc, recursão discreta escrita no teste (versão não registrada) | analitico | regressão passou | sim | ampliar (P2) |
| [FASTSIM-CTRL-LINEARES-DISCRETIZACAO](#fastsim-ctrl-lineares-discretizacao) tf, ss, integrador, filtros, atrasos, quantizador: domínios contínuo, discretizado e discreto | c2d, step, lsim e initial do núcleo do EEVL Scripts (core/discretization, core/timeresp), por sua vez conferidos contra Octave 10.2.0/control 4.1.2 e SciPy 1.18.1 em outros testes (versão não registrada); Respostas ao degrau de 1ª e 2ª ordem, rampa integrada e decaimento e^(−t) (versão não registrada) | referencia-independente | regressão passou | sim | reusar (P3) |
| [FASTSIM-CTRL-MEDIDAS-AMOSTRADAS-PLL](#fastsim-ctrl-medidas-amostradas-pll) Medidas amostradas (rms_mean e afins) e PLL SRF/DSOGI | windowMeasures de core/spectrum.js e soma discreta das últimas N amostras calculada no teste (versão não registrada); Ângulo 2πf·t − π/2 da fonte de 62 Hz (versão não registrada) | analitico | regressão passou | sim | reusar (P3) |
| [FASTSIM-CTRL-DSP-SIMULADO](#fastsim-ctrl-dsp-simulado) DSP simulado: quantização ADC/DAC, atraso computacional e disparo do ADC no PWM | Sequências de liberação e razões cíclicas por período calculadas à mão (versão não registrada) | analitico | regressão passou | sim | reusar (P3) |
| [FASTSIM-CTRL-V1-INTEGRACAO-TEMPORAL](#fastsim-ctrl-v1-integracao-temporal) V1: blocos de controle juntos (cadeia multitaxa, relógios coincidentes, Timer → contador → FSM, enable aninhado, trigger) | Sequências calculadas no próprio teste, à mão ou por lista de eventos escrita a partir do contrato de docs/FAST-SIM.md (sem importar o agendamento do motor) (não se aplica) | analitico | regressão passou | sim | ampliar (P2) |

### FASTSIM-CTRL-TIMER

**Timer lógico TON/TOF/TP contínuo e discreto (C1).** Transições do temporizador por modo, quantização da duração no discreto, vencimentos dentro do passo no contínuo e cortes do passo por pulsos menores que dt.

- **Referência:** Sequências esperadas escritas à mão e área de pulso T/período (versão não registrada); Reimplementação da semântica discreta (última borda e início do pulso) no teste, 500 comandos pseudoaleatórios (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** Núcleo timerAdvance com sequências de comando; reimplementação no teste para N = 0, 1, 2, 3, 17, 100 amostras; runModel com switchingEvents, chave física e média por período.
- **Tolerância:** Igualdade exata das sequências; instante de vencimento contínuo < 1e-18 s; média do pulso curto < 1e-6 de T/período; instantes de comutação < 1e-12 s.
- **Escopo:** Entradas escalares; TP de 5 µs em dt = 100 µs; PWM e portadora rastreáveis; comparadores com rampa e senoide.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Sensores, scripts, modulação não rastreável e combinações temporais arbitrárias usam instantes aceitos com aviso; não há localização universal por rollback da rede."
  - Inferido: sem comparação com ferramenta externa (Xcos/Simulink) nem cadeia multitaxa com Timer discreto e contínuo juntos.
- **Ação proposta:** ampliar (P2). Oráculo analítico forte para o bloco isolado; falta exercitar cadeias multitaxa e coincidências com outros eventos (V1).
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-timer.test.mjs](../../tests/fastsim-timer.test.mjs), [tests/fastsim-timer-model.test.mjs](../../tests/fastsim-timer-model.test.mjs), [tests/fastsim-comportamentos-definidos.test.mjs](../../tests/fastsim-comportamentos-definidos.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/timer.js`, `assets/js/fastsim/blocks.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `assets/js/fastsim/timer.js:2`, `docs/FAST-SIM.md:319`, `tests/fastsim-timer.test.mjs:10`, `tests/fastsim-timer.test.mjs:52`, `tests/fastsim-timer.test.mjs:128`, `tests/fastsim-timer-model.test.mjs:105`, `tests/fastsim-timer-model.test.mjs:119`, `tests/fastsim-timer-model.test.mjs:375`, `tests/fastsim-timer-model.test.mjs:17`, `tests/fastsim-timer-model.test.mjs:393`, `tests/fastsim-comportamentos-definidos.test.mjs:1`

### FASTSIM-CTRL-SAMPLE-HOLD

**Triggered Sample and Hold contínuo e discreto, com localização da borda (C2/C2b).** Captura na borda do trigger, retenção, x0, discreto só nos ticks, leitura pré-borda em cadeias e anéis de registradores e captura no instante exato da borda rastreável.

- **Referência:** Valores da rampa u = 1000·t nos instantes de borda calculados à mão (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** runModel com rampa e trigger periódico (dt 100 µs); captura contínua entre passos com switchingEvents (u(t0) = 0,021).
- **Tolerância:** 1e-12 nos valores capturados; igualdade nas sequências discretas.
- **Escopo:** Trigger escalar real/int/bool; dados escalares, vetoriais e complexos; Ts = 2e-4 s; offset e relógio não comensurável.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Discreto: `trigger` e `u` só nos ticks de Ts; pulso inteiramente entre ticks não é visto."
  - "sem origem rastreável ou sem eventos, a borda é vista na grade do motor"
  - Inferido: a ordem em cadeias, anéis e troca mútua é verificada só por independência da ordem de declaração (autoconsistência), sem oráculo externo.
- **Ação proposta:** ampliar (P2). Casos elementares com oráculo analítico; cadeias e coincidências entram na V1.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-sample-hold.test.mjs](../../tests/fastsim-sample-hold.test.mjs), [tests/fastsim-edge-localization.test.mjs](../../tests/fastsim-edge-localization.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`, `assets/js/fastsim/edge-detect.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `docs/FAST-SIM.md:320`, `tests/fastsim-sample-hold.test.mjs:29`, `tests/fastsim-sample-hold.test.mjs:52`, `tests/fastsim-sample-hold.test.mjs:61`, `tests/fastsim-sample-hold.test.mjs:115`, `tests/fastsim-sample-hold.test.mjs:147`, `tests/fastsim-edge-localization.test.mjs:1`, `tests/fastsim-edge-localization.test.mjs:19`, `tests/fastsim-edge-localization.test.mjs:31`

### FASTSIM-CTRL-FLIPFLOP-LATCH

**Latch SR e flip-flops SR, D e JK, contínuos e discretos (C3/C3b).** Tabela-verdade, mudança de q só na borda de clk, leitura pré-borda entre registradores, instante exato com eventos e pulso de reset menor que o passo.

- **Referência:** Sequências de q calculadas à mão e razão cíclica/área (t − t0)/período (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** runModel com relógio de pulsos; registrador de deslocamento nas duas ordens de declaração; Euler, Heun e RK4 com flip-flop na malha; chave física comandada pelo flip-flop.
- **Tolerância:** Igualdade das sequências; razão cíclica do latch < 1e-3; média da chave < 1e-6.
- **Escopo:** Um relógio por circuito; janela de reset de 0,5 % do período com passo de 2,7 %.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Contínuo: bordas vistas na instante exato da borda quando os eventos estão ligados e a origem de `clk` é rastreável (o passo é cortado nela); senão, grade do motor"
  - Inferido: igualdade entre métodos de integração e entre ordens de declaração é autoconsistência.
- **Ação proposta:** ampliar (P2). Contrato elementar coberto; faltam cadeias com relógios de taxas diferentes e eventos coincidentes.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-flipflop.test.mjs](../../tests/fastsim-flipflop.test.mjs), [tests/fastsim-latch.test.mjs](../../tests/fastsim-latch.test.mjs), [tests/fastsim-edge-localization.test.mjs](../../tests/fastsim-edge-localization.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `docs/FAST-SIM.md:324`, `tests/fastsim-flipflop.test.mjs:1`, `tests/fastsim-flipflop.test.mjs:30`, `tests/fastsim-flipflop.test.mjs:46`, `tests/fastsim-flipflop.test.mjs:124`, `tests/fastsim-flipflop.test.mjs:140`, `tests/fastsim-latch.test.mjs:31`, `tests/fastsim-latch.test.mjs:38`, `tests/fastsim-edge-localization.test.mjs:38`, `tests/fastsim-edge-localization.test.mjs:48`

### FASTSIM-CTRL-LUT

**Tabela de consulta 1-D e 2-D, contínua e discreta (C4).** Interpolação linear/nearest/previous e bilinear, extrapolação, avaliação discreta nos ticks sem atraso de uma amostra.

- **Referência:** Superfície analítica amostrada na malha (2-D) (versão não registrada); Segmento por busca no teste e extrapolação do primeiro/último segmento (1-D) (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** runModel com fontes de x e y; comparação ponto a ponto; discreto comparado ao contínuo no mesmo instante.
- **Tolerância:** 2-D: 1e-9 absoluto; 1-D contra a referência: 1e-12 relativo.
- **Escopo:** Malha não quadrada; Ts = 2e-4 s; LUT discreta comandando chave com switchingEvents.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - Inferido: sem cadeia multitaxa com LUT discreta alimentando outros blocos discretos.
  - Inferido: o título do teste 1-D fala em "busca binária", mas o comentário da referência diz "busca linear"; em ambos os casos é uma reimplementação no teste.
- **Ação proposta:** reusar (P3). Bloco algébrico com oráculo fechado; baixo risco numérico.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-lut2d.test.mjs](../../tests/fastsim-lut2d.test.mjs), [tests/fastsim-divide-lut.test.mjs](../../tests/fastsim-divide-lut.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`, `assets/js/core/numeric.js`
- **Fontes:** `docs/FAST-SIM.md:459`, `tests/fastsim-lut2d.test.mjs:1`, `tests/fastsim-lut2d.test.mjs:24`, `tests/fastsim-lut2d.test.mjs:31`, `tests/fastsim-lut2d.test.mjs:60`, `tests/fastsim-lut2d.test.mjs:83`, `tests/fastsim-divide-lut.test.mjs:25`, `tests/fastsim-divide-lut.test.mjs:119`, `tests/fastsim-divide-lut.test.mjs:124`

### FASTSIM-CTRL-EDGE-DETECT

**Detector de bordas e passagem por zero (C5).** Eventos lógicos e de passagem por zero, primeira observação sem evento, duas bordas no mesmo dt, pulso entre ticks no discreto.

- **Referência:** Sinal de sin(2πf·k·Ts) calculado nas mesmas amostras e sequências escritas à mão (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Senoide amostrada a 10 µs por 5 ms; degrau em t0 = 21 µs com e sem switchingEvents; JK e SR como consumidores.
- **Tolerância:** Igualdade exata das sequências de eventos.
- **Escopo:** Entrada escalar real, int ou bool; complexo e vetor recusados.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "rampa/senoide direta no tipo `zero` não é localizada (só na grade, com aviso do compilador)"
  - "com `edge=both`, eventos consecutivos mantêm a saída bool em alto e um consumidor por borda os vê como um só"
- **Ação proposta:** ampliar (P2). Contrato bem definido; a localização subpasso de zero de senoide/rampa não existe e pulsos menores que dt dependem da origem rastreável (V1).
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-edge-detect.test.mjs](../../tests/fastsim-edge-detect.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/edge-detect.js`, `assets/js/fastsim/blocks.js`
- **Fontes:** `docs/FAST-SIM.md:321`, `tests/fastsim-edge-detect.test.mjs:1`, `tests/fastsim-edge-detect.test.mjs:40`, `tests/fastsim-edge-detect.test.mjs:48`, `tests/fastsim-edge-detect.test.mjs:75`, `tests/fastsim-edge-detect.test.mjs:85`, `tests/fastsim-edge-detect.test.mjs:97`

### FASTSIM-CTRL-COUNTER

**Contador de eventos com passo, limites, volta e reset (C6).** Uma contagem por borda, saturação e módulo exatos, reset por nível, eventos simultâneos em updown e bordas subpasso.

- **Referência:** Sequências escritas à mão e floor(1e-3/per) bordas (versão não registrada); Oráculo BigInt para o módulo perto de MAX_SAFE_INTEGER (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** counterApply isolado e runModel com pulsos de 70 µs/35 µs em dt = 100 µs; composição detector → contador.
- **Tolerância:** Igualdade exata.
- **Escopo:** Inteiros até Number.MAX_SAFE_INTEGER; relógio periódico rastreável.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "updown com apenas um pino rastreável: o compilador avisa sobre o outro" (título do teste)
  - Inferido: sem pulsos irregulares nem cadeia de contadores com relógios de taxas diferentes.
- **Ação proposta:** reusar (P3). Aritmética inteira com oráculo BigInt e contagem subpasso verificada.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-counter.test.mjs](../../tests/fastsim-counter.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`
- **Fontes:** `docs/FAST-SIM.md:322`, `tests/fastsim-counter.test.mjs:1`, `tests/fastsim-counter.test.mjs:32`, `tests/fastsim-counter.test.mjs:69`, `tests/fastsim-counter.test.mjs:79`, `tests/fastsim-counter.test.mjs:88`, `tests/fastsim-counter.test.mjs:96`

### FASTSIM-CTRL-FSM

**Sequenciador / máquina de estados de Moore (C7).** Prioridade pela ordem, uma mudança por instante, timeout after, reset e leitura do passo anterior.

- **Referência:** Sequências de estados e saídas escritas à mão (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** runModel com condições por tick (discreto) e exemplo pré-carga → energização → operação → falha → reconexão.
- **Tolerância:** Igualdade exata.
- **Escopo:** Até 8 entradas e 8 saídas; discreto com offset; contínuo só com aviso.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Contínuo: avaliado no passo aceito, o `after` vence no primeiro passo aceito ≥ T (o passo não é cortado no vencimento; aviso do compilador)."
- **Ação proposta:** ampliar (P2). Discreto coberto; o modo contínuo tem tempo de permanência quantizado pelo passo aceito, sem oráculo de instante.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-fsm.test.mjs](../../tests/fastsim-fsm.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`, `assets/js/fastsim/model.js`
- **Fontes:** `docs/FAST-SIM.md:323`, `assets/js/fastsim/model.js:1707`, `tests/fastsim-fsm.test.mjs:1`, `tests/fastsim-fsm.test.mjs:48`, `tests/fastsim-fsm.test.mjs:60`, `tests/fastsim-fsm.test.mjs:68`, `tests/fastsim-fsm.test.mjs:76`, `tests/fastsim-fsm.test.mjs:88`

### FASTSIM-CTRL-ENABLE

**Subsistema habilitado (enable, C8a).** Sem avanço nem integração do período desligado, hold/reset de saídas e estados, aninhamento, blocos amostrados sem recuperar ticks e retenção do passo aceito.

- **Referência:** Integral de 1000·t por passo de 0,1 ms (0,1 por passo) e degraus de 1000 por tick calculados à mão (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Modelos .evlm com integrador e dintegrador dentro do subsistema; enable desliga em 3 ms e religa em 6 ms.
- **Tolerância:** 1e-9 a 1e-6 nos valores; igualdade nas sequências.
- **Escopo:** Blocos de sinais e controle; recusa componente físico, timer, pwm, carrier, código externo, integração de vários estágios e nlss.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "a simulação recusa, com o nome do bloco, componente físico, `timer`, `pwm`, `carrier`, `acgen`, `gatedelay`, `deadtime`, blocos de código externo, integração de vários estágios e `nlss`"
  - Inferido: aninhamento testado só com dois níveis e integrador contínuo; sem enable combinado com relógios de taxas diferentes ou pulsos de enable menores que dt.
- **Ação proposta:** ampliar (P1). Entrega recente; oráculo só em casos simples. Aninhamento, multitaxa e coincidências são o núcleo da V1.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-enable.test.mjs](../../tests/fastsim-enable.test.mjs), [tests/fastsim-comportamentos-definidos.test.mjs](../../tests/fastsim-comportamentos-definidos.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/enable-gate.js`, `assets/js/fastsim/model.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `docs/FAST-SIM.md:1221`, `docs/FAST-SIM.md:1224`, `docs/FAST-SIM.md:1226`, `docs/FAST-SIM.md:1227`, `docs/FAST-SIM.md:1230`, `tests/fastsim-enable.test.mjs:1`, `tests/fastsim-enable.test.mjs:45`, `tests/fastsim-enable.test.mjs:99`, `tests/fastsim-enable.test.mjs:138`, `tests/fastsim-enable.test.mjs:150`, `tests/fastsim-enable.test.mjs:199`, `tests/fastsim-comportamentos-definidos.test.mjs:1`

### FASTSIM-CTRL-TRIGGER

**Subsistema disparado (trigger, C8b, primeira entrega).** Uma execução por borda aceita, retenção entre disparos, runAtStart, combinação com enable e observação só na grade nominal.

- **Referência:** Valores da rampa 1000·t nas bordas do relógio (0,5, 2,5, 4,5 … ms) calculados à mão (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Modelos .evlm com ganho dentro do subsistema; relógio de 500 Hz com 25 % de ciclo; amostrador de 0,35 ms cortando passos.
- **Tolerância:** Valores arredondados a 1e-3 e igualdade das listas; 1e-9 no primeiro disparo.
- **Escopo:** Só blocos de lógica algébrica e de eventos (TRIGGER_TYPES) e os que só registram; dt = 0,1 ms.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Só os passos que **começam na grade nominal** `dt` observam e confirmam o disparo"; "duas bordas dentro do mesmo `dt` contam uma só vez; o compilador avisa a aproximação."
  - "Um bloco que fica com período próprio por herança (`Ts` herdado, `domain=auto`) também é recusado"
  - "o contrato de `Ts` efetivo pela origem do disparo, a localização do instante da borda e a portadora (`sync=tick`) ficam para as próximas entregas do C8."
- **Ação proposta:** ampliar (P1). Limitação confirmada: sem localização subpasso da borda e recusa de blocos com período próprio ou dependência do passo. Pulsos menores que dt e triggers aninhados ficam para a V1.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-trigger.test.mjs](../../tests/fastsim-trigger.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/enable-gate.js`, `assets/js/fastsim/model.js`, `assets/js/fastsim/sub-controls.js`
- **Fontes:** `docs/FAST-SIM.md:1233`, `docs/FAST-SIM.md:1236`, `docs/FAST-SIM.md:1237`, `docs/FAST-SIM.md:1239`, `docs/FAST-SIM.md:1240`, `tests/fastsim-trigger.test.mjs:1`, `tests/fastsim-trigger.test.mjs:43`, `tests/fastsim-trigger.test.mjs:67`, `tests/fastsim-trigger.test.mjs:83`, `tests/fastsim-trigger.test.mjs:92`, `tests/fastsim-trigger.test.mjs:99`, `tests/fastsim-trigger.test.mjs:105`

### FASTSIM-CTRL-TS-HERDADO-AUTO

**Ts herdado (Ts = -1), domínio automático e propagação de taxa por blocos algébricos.** Resolução do período herdado (menor Ts, laços, erros), domínio auto por ponto fixo independente da ordem e taxa passada por Clarke/Park.

- **Referência:** Mesmo modelo com o Ts escrito à mão (domain=discrete, Ts explícito) (versão não registrada). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Equivalência de resultados entre Ts = -1/auto e Ts explícito; resolução nas duas ordens de declaração; estimativa do editor contra o motor.
- **Tolerância:** Igualdade (deepEqual) das séries e das taxas.
- **Escopo:** zoh, delay, delayn, circbuf, dtf, dss, dintegrator, quantizador, script, tf/ss/integrador, medidas; S/H e flip-flops em auto.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - "Com várias entradas discretas de períodos diferentes, vale o **menor** `Ts` (o mais rápido)."
  - Inferido: verificação por autoconsistência (herdado = escrito); não há oráculo independente da regra de herança em cadeias multitaxa longas.
- **Ação proposta:** ampliar (P2). Contrato de compilação especificado e testado por equivalência; entra na V1 como cadeias multitaxa com herança.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-inherit-ts.test.mjs](../../tests/fastsim-inherit-ts.test.mjs), [tests/fastsim-auto-domain.test.mjs](../../tests/fastsim-auto-domain.test.mjs), [tests/fastsim-transform-rate.test.mjs](../../tests/fastsim-transform-rate.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/inherit-ts.js`, `assets/js/fastsim/inherit-ts-estimate.js`, `assets/js/fastsim/model.js`
- **Fontes:** `docs/FAST-SIM.md:1040`, `docs/FAST-SIM.md:1057`, `docs/FAST-SIM.md:1058`, `docs/FAST-SIM.md:1059`, `tests/fastsim-inherit-ts.test.mjs:1`, `tests/fastsim-inherit-ts.test.mjs:79`, `tests/fastsim-inherit-ts.test.mjs:101`, `tests/fastsim-auto-domain.test.mjs:1`, `tests/fastsim-auto-domain.test.mjs:81`, `tests/fastsim-transform-rate.test.mjs:1`, `tests/fastsim-transform-rate.test.mjs:49`

### FASTSIM-CTRL-MULTITAXA-AGENDA

**Tempo discreto, múltiplas taxas, offset e relógios fora da grade.** Agenda offset + n·Ts, registro das amostras discretas, ordem determinística em instantes coincidentes, relógios fora e abaixo de dt com eventos e intervalos variáveis.

- **Referência:** Simulador passo a passo da mesma semântica escrito no teste (saídas em ordem topológica, depois updates) (versão não registrada); Instantes n·Ts + offset e carga ∑ retenções do ZOH calculados à mão (versão não registrada). Tipo: interna-independente, analitica. Reexecutada no CI: não.
- **Método:** Rampa em passos com atrasos a 2·dt e 6·dt (offset 3·dt); samplers de 50 µs, 1 ms e 5 µs (offset 2 µs) com dt = 13 µs; ZOH com offset comandando corrente em capacitor.
- **Tolerância:** Igualdade das sequências; instantes 1e-11; valores 1e-10; carga 1e-16.
- **Escopo:** Taxas 50/30 µs coincidentes; Ts menor que dt; razão inteira exigida sem eventos.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Sem eventos, `Ts` e `offset` devem ser múltiplos inteiros de `dt`."
  - Inferido: a referência da cadeia multitaxa com offset foi escrita a partir do próprio contrato (autoconsistência); a auditoria propõe Scilab/Xcos para "sistemas multitaxa", não executado.
  - Inferido: docs/FASTSIM-RELEASE-READINESS.md cita tests/fastsim-sample-offset.test.mjs para "Ts fora da grade com erro explícito", mas esse teste só confere a visibilidade do campo offset no editor.
- **Ação proposta:** ampliar (P1). Base da V1 (cadeias multitaxa e eventos coincidentes); hoje sem referência externa.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [docs/FASTSIM-RELEASE-READINESS.md](../../docs/FASTSIM-RELEASE-READINESS.md), [tests/fastsim-discrete-rates.test.mjs](../../tests/fastsim-discrete-rates.test.mjs), [tests/fastsim-independent-clocks.test.mjs](../../tests/fastsim-independent-clocks.test.mjs), [tests/fastsim-variable-interval.test.mjs](../../tests/fastsim-variable-interval.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`, `assets/js/fastsim/model.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `docs/FAST-SIM.md:994`, `docs/FAST-SIM.md:1023`, `docs/FAST-SIM.md:1026`, `docs/FAST-SIM.md:1030`, `docs/FAST-SIM.md:1031`, `docs/FAST-SIM.md:1033`, `docs/FAST-SIM.md:1034`, `tests/fastsim-discrete-rates.test.mjs:64`, `tests/fastsim-discrete-rates.test.mjs:78`, `tests/fastsim-independent-clocks.test.mjs:33`, `tests/fastsim-independent-clocks.test.mjs:68`, `tests/fastsim-independent-clocks.test.mjs:91`, `tests/fastsim-variable-interval.test.mjs:9`, `docs/FASTSIM-RELEASE-READINESS.md:79`, `tests/fastsim-sample-offset.test.mjs:1`, `docs/validation/auditoria-spice-fastsim.md:128`

### FASTSIM-CTRL-EVENTOS-COMUTACAO

**Eventos de fontes, PWM, comparadores e lógica: instantes fora da grade.** Corte do passo no instante exato de degraus, início de senoides, cruzamentos de compare/pwm e combinações por logic, com área de pulso preservada.

- **Referência:** RL com evento único fora da grade: i = V/(R+Ron)(1 − e^(−(t−t*)/τ)); solução por trechos; área de pulso 5e-6 (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** runModel com e sem switchingEvents; stepEvents com dois eventos no passo; duas bordas de fonte em três domínios físicos.
- **Tolerância:** RL: erro < 1e-3·V/R e 20× menor que sem eventos; área 1e-12; razão cíclica do logic 1e-3.
- **Escopo:** Fontes rastreáveis (step, sine, ramp) por gain/sum/product/saturation/mux/demux; PWM e compare.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "as de blocos amostrados (scripts, `dtf`, `zoh`), `rate_limiter`/`relay`/`backlash` e sensores são **mantidas constantes**"
  - "Limitações: o erro é `O(ẍ dt²)` para modulantes curvas; o primeiro passo não extrapola"
- **Ação proposta:** ampliar (P2). Instantes simples com oráculo analítico; coincidências entre fontes, relógios e triggers ficam para a V1.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-events.test.mjs](../../tests/fastsim-events.test.mjs), [tests/fastsim-logic-events.test.mjs](../../tests/fastsim-logic-events.test.mjs), [tests/fastsim-source-events.test.mjs](../../tests/fastsim-source-events.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/engine.js`, `assets/js/fastsim/network.js`, `assets/js/fastsim/blocks.js`
- **Fontes:** `docs/FAST-SIM.md:810`, `docs/FAST-SIM.md:821`, `docs/FAST-SIM.md:823`, `docs/FAST-SIM.md:845`, `tests/fastsim-events.test.mjs:46`, `tests/fastsim-events.test.mjs:58`, `tests/fastsim-events.test.mjs:62`, `tests/fastsim-logic-events.test.mjs:1`, `tests/fastsim-logic-events.test.mjs:30`, `tests/fastsim-logic-events.test.mjs:37`, `tests/fastsim-source-events.test.mjs:93`, `tests/fastsim-source-events.test.mjs:146`

### FASTSIM-CTRL-NAO-LINEARES-SINAL

**Unwrap/wrap, rate limiter, relé e folga: contínuos e discretos.** Desenrolar ângulo, limite de variação taxa·Ts, histerese e folga avaliados só nas amostras no discreto; auto = taxa da entrada.

- **Referência:** Sequências fechadas (W·k·Ts, min(5, 0,4·k), 0,8·k − 0,2) escritas no teste (versão não registrada); Equivalência auto = discreto com Ts = -1 e auto = contínuo (versão não registrada). Tipo: analitica, interna-independente. Reexecutada no CI: não.
- **Método:** runModel com rampas amostradas; bloco isolado com intervalos desiguais (rate limiter).
- **Tolerância:** 1e-9 nas sequências; igualdade nas equivalências.
- **Escopo:** Entradas escalares e vetoriais; Ts 8e-4 s e herdado; offset.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - Inferido: sem caso com relé/folga em malha fechada contra referência independente.
- **Ação proposta:** reusar (P3). Contratos simples com oráculo fechado.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-unwrap-ratelim-domain.test.mjs](../../tests/fastsim-unwrap-ratelim-domain.test.mjs), [tests/fastsim-unwrap-wrap.test.mjs](../../tests/fastsim-unwrap-wrap.test.mjs), [tests/fastsim-variable-interval.test.mjs](../../tests/fastsim-variable-interval.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`
- **Fontes:** `docs/FAST-SIM.md:300`, `docs/FAST-SIM.md:302`, `docs/FAST-SIM.md:303`, `docs/FAST-SIM.md:304`, `tests/fastsim-unwrap-ratelim-domain.test.mjs:1`, `tests/fastsim-unwrap-ratelim-domain.test.mjs:44`, `tests/fastsim-unwrap-ratelim-domain.test.mjs:79`, `tests/fastsim-unwrap-ratelim-domain.test.mjs:87`, `tests/fastsim-unwrap-wrap.test.mjs:27`, `tests/fastsim-variable-interval.test.mjs:20`

### FASTSIM-CTRL-PID

**Controlador PI/PID contínuo, discretizado e discreto, com anti-windup.** Resposta ao degrau, Tustin e prewarp, recursão discreta com filtro do derivativo, anti-windup, hold e equivalência num/den.

- **Referência:** Kp + Ki·t, Kp + Ki·t + (Kd/Tf)e^(−t/Tf), Ki·Ts·(n + 1/2), amplitude 1/ωc, recursão discreta escrita no teste (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** runModel com erro constante ou senoidal; anti-windup medido pelo tempo de saída da saturação.
- **Tolerância:** PI contínuo 4e-3; PID contínuo 2e-2; Tustin 1e-9; discreto 1e-12; prewarp 1e-4; sem anti-windup 5e-3 s.
- **Escopo:** Sinal real; PI e PID; três modos de anti-windup.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Limitações: o integrador contínuo é de Euler (não usa `simulation.integration`); sem sinais complexos; `num`/`den` só com derivativo sobre o erro."
  - Inferido: o efeito dos modos de anti-windup é verificado de forma qualitativa (mais cedo que sem anti-windup), sem trajetória de referência.
- **Ação proposta:** ampliar (P2). Formas lineares com oráculo fechado; anti-windup em malha fechada sem referência independente (auditoria-spice-fastsim.md:13 pede avaliação independente de controle e anti-windup).
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-pid.test.mjs](../../tests/fastsim-pid.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`
- **Fontes:** `docs/FAST-SIM.md:978`, `docs/FAST-SIM.md:982`, `docs/FAST-SIM.md:987`, `docs/FAST-SIM.md:992`, `tests/fastsim-pid.test.mjs:19`, `tests/fastsim-pid.test.mjs:56`, `tests/fastsim-pid.test.mjs:61`, `tests/fastsim-pid.test.mjs:74`, `tests/fastsim-pid.test.mjs:88`, `tests/fastsim-pid.test.mjs:246`, `docs/validation/auditoria-spice-fastsim.md:13`

### FASTSIM-CTRL-LINEARES-DISCRETIZACAO

**tf, ss, integrador, filtros, atrasos, quantizador: domínios contínuo, discretizado e discreto.** Discretização por método (tustin, zoh, euler, prewarp, matched), espaço de estados, regras do integrador, filtros LPF/HPF/BPF/BSF, delayn, circbuf, quantizador e atraso de transporte.

- **Referência:** c2d, step, lsim e initial do núcleo do EEVL Scripts (core/discretization, core/timeresp), por sua vez conferidos contra Octave 10.2.0/control 4.1.2 e SciPy 1.18.1 em outros testes (versão não registrada); Respostas ao degrau de 1ª e 2ª ordem, rampa integrada e decaimento e^(−t) (versão não registrada). Tipo: interna-independente, analitica. Reexecutada no CI: não.
- **Método:** runModel comparando ponto a ponto com equações de diferenças montadas a partir do c2d e com soluções fechadas; ordem e estabilidade das regras do integrador.
- **Tolerância:** c2d 1e-9; LPF1 1e-9, LPF2 1e-8; discretizado 2e-4; ganho em frequência 2 %; rampa 1e-12; RK4 < 1e-10.
- **Escopo:** SISO e MIMO 2x2; Ts = dt ou múltiplo; filtros com entrada vetorial por elemento.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** referencia-independente; regressão passou.
- **Lacunas:**
  - "um notch de zero exato discretizado por `euler`/`zoh` deixa de ser exato (use `tustin` ou `discrete`)"
  - Inferido: a referência dos domínios discretizados compartilha o núcleo core/discretization com o motor; a ligação com Octave/SciPy é indireta (testes core-*).
  - Casos tf/dtf elementares contra step/ode45 já estão em FASTSIM-CROSSCHECK-BASICO; métodos do integrador contra OpenModelica em FASTSIM-INTEGRADORES-SINAL.
- **Ação proposta:** reusar (P3). Contrato linear bem coberto por fórmulas fechadas e por núcleo validado externamente.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-linear-systems.test.mjs](../../tests/fastsim-linear-systems.test.mjs), [tests/fastsim-statespace.test.mjs](../../tests/fastsim-statespace.test.mjs), [tests/fastsim-filters.test.mjs](../../tests/fastsim-filters.test.mjs), [tests/fastsim-integrator-method.test.mjs](../../tests/fastsim-integrator-method.test.mjs), [tests/fastsim-integrador-limites-externos.test.mjs](../../tests/fastsim-integrador-limites-externos.test.mjs), [tests/fastsim-delay-n.test.mjs](../../tests/fastsim-delay-n.test.mjs), [tests/fastsim-circbuf.test.mjs](../../tests/fastsim-circbuf.test.mjs), [tests/fastsim-quantizer.test.mjs](../../tests/fastsim-quantizer.test.mjs), [tests/fastsim-transport-delay.test.mjs](../../tests/fastsim-transport-delay.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`, `assets/js/core/discretization.js`, `assets/js/core/timeresp.js`
- **Fontes:** `docs/FAST-SIM.md:909`, `docs/FAST-SIM.md:952`, `docs/FAST-SIM.md:975`, `tests/fastsim-linear-systems.test.mjs:56`, `tests/fastsim-linear-systems.test.mjs:87`, `tests/fastsim-statespace.test.mjs:8`, `tests/fastsim-statespace.test.mjs:32`, `tests/fastsim-filters.test.mjs:63`, `tests/fastsim-filters.test.mjs:72`, `tests/fastsim-filters.test.mjs:88`, `tests/fastsim-integrator-method.test.mjs:44`, `tests/fastsim-integrator-method.test.mjs:53`, `tests/core-discretization.test.mjs:9`, `tests/core-discretization.test.mjs:20`, `tests/core-timeresp.test.mjs:9`

### FASTSIM-CTRL-MEDIDAS-AMOSTRADAS-PLL

**Medidas amostradas (rms_mean e afins) e PLL SRF/DSOGI.** Medidas lidas só em offset + n·Ts com saída discreta; travamento da PLL em frequência e ângulo.

- **Referência:** windowMeasures de core/spectrum.js e soma discreta das últimas N amostras calculada no teste (versão não registrada); Ângulo 2πf·t − π/2 da fonte de 62 Hz (versão não registrada). Tipo: interna-independente, analitica. Reexecutada no CI: não.
- **Método:** runModel com seno + DC; PLL trifásica e monofásica com fonte de 62 Hz (f1 = 60), desequilíbrio e 5ª harmônica.
- **Tolerância:** rms_mean discreto 1e-9 relativo; window 1e-6; fullcycle 1e-3; PLL f 1e-3 Hz e θ < 1e-3 rad.
- **Escopo:** 32 amostras por ciclo; SRF, DSOGI e quadraturas SOGI/atraso.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "halfcycle com DC 2: o eficaz difere do verdadeiro em mais de 1% (limitação documentada do método)" (título do teste)
  - Inferido: sem comparação com ferramenta externa da dinâmica de travamento da PLL.
- **Ação proposta:** reusar (P3). Medidas com oráculo fechado; a dinâmica da PLL em rede já tem comparação RMS × EMT (SEP-RMS-EMT-INVERSOR-PLL).
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-rms-mean.test.mjs](../../tests/fastsim-rms-mean.test.mjs), [tests/fastsim-pll.test.mjs](../../tests/fastsim-pll.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/blocks.js`, `assets/js/core/spectrum.js`
- **Fontes:** `docs/FAST-SIM.md:1075`, `docs/FAST-SIM.md:1080`, `tests/fastsim-rms-mean.test.mjs:1`, `tests/fastsim-rms-mean.test.mjs:72`, `tests/fastsim-rms-mean.test.mjs:119`, `tests/fastsim-pll.test.mjs:41`, `tests/fastsim-pll.test.mjs:53`

### FASTSIM-CTRL-DSP-SIMULADO

**DSP simulado: quantização ADC/DAC, atraso computacional e disparo do ADC no PWM.** Saídas liberadas tConv + tComp após o disparo, sem dependência algébrica; ordem entre disparo do ADC e recarga do PWM.

- **Referência:** Sequências de liberação e razões cíclicas por período calculadas à mão (versão não registrada). Tipo: analitica. Reexecutada no CI: não.
- **Método:** Programa C com contador; Ts = 4 passos, atraso = 2 passos; PWM dente de serra de 1 kHz com disparo no vale ou deslocado.
- **Tolerância:** Igualdade das sequências.
- **Escopo:** Atraso inteiro em dt e menor que Ts; um programa por bloco.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027, Node v22.24.0): teste(s) aprovados; valores medidos não registrados em relatório (só os limites do teste).
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - "Número inteiro de passos `dt` e menor que `Ts` (senão erro com a conta)."
- **Ação proposta:** reusar (P3). Contrato temporal simples e verificado; baixo risco.
- **Evidência:** [docs/C-CONTROLLER-ABI.md](../../docs/C-CONTROLLER-ABI.md), [tests/fastsim-dsp.test.mjs](../../tests/fastsim-dsp.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/dsp-peripherals.js`, `assets/js/fastsim/blocks.js`
- **Fontes:** `docs/C-CONTROLLER-ABI.md:76`, `tests/fastsim-dsp.test.mjs:1`, `tests/fastsim-dsp.test.mjs:47`, `tests/fastsim-dsp.test.mjs:109`, `tests/fastsim-dsp.test.mjs:175`

### FASTSIM-CTRL-V1-INTEGRACAO-TEMPORAL

**V1: blocos de controle juntos (cadeia multitaxa, relógios coincidentes, Timer → contador → FSM, enable aninhado, trigger).** Composições temporais que os testes isolados C1–C8 não cobrem: cadeia delay → dtf → zoh → delayn com offsets e razões fracionárias, relógios coincidentes fora da grade, cadeia Timer → detector → contador → FSM → lógica em 10 000 períodos, enable em três níveis com blocos de taxas diferentes e o contrato atual do trigger (C8b).

- **Referência:** Sequências calculadas no próprio teste, à mão ou por lista de eventos escrita a partir do contrato de docs/FAST-SIM.md (sem importar o agendamento do motor) (não se aplica). Tipo: analitica. Reexecutada no CI: não.
- **Método:** dt = 2^-12 s, para que instantes k·dt, offset + n·Ts e valores de rampa sejam exatos em binário; compara cada amostra, cada instante, as taxas e stats.clockCuts; repete com a ordem de declaração invertida; confere recusas e avisos pelo texto da mensagem.
- **Tolerância:** Igualdade exata (valores, instantes, contagens e estados).
- **Escopo:** 8 casos, até 80 000 passos; só o que o contrato atual suporta. Fora: localização da borda dentro do passo e sync=tick do trigger (não implementados) (os três comportamentos antes não documentados foram definidos em 02/01/2027 e têm teste próprio: tests/fastsim-comportamentos-definidos.test.mjs).
- **Resultado registrado:** 8/8 aprovados na PR da V1 (02/01/2027, Node 22.24.0, ~3,7 s); contagem do Timer → contador 10 000 = ⌊(K−3)/8⌋+1; clockCuts 140 = 100 + 60 − 20; nenhum defeito encontrado.
- **Nível e estado:** analitico; regressão passou.
- **Lacunas:**
  - Inferido: o oráculo vem do contrato escrito, então confirma coerência entre motor e documento, não um simulador externo; Scilab/Xcos para multitaxa continua não executado.
- **Ação proposta:** ampliar (P2). Cobre as composições que faltavam na V0; o que falta depende de contrato ainda não escrito ou de entregas futuras do C8.
- **Evidência:** [docs/FAST-SIM.md](../../docs/FAST-SIM.md), [tests/fastsim-v1-integracao-temporal.test.mjs](../../tests/fastsim-v1-integracao-temporal.test.mjs), [tests/fastsim-comportamentos-definidos.test.mjs](../../tests/fastsim-comportamentos-definidos.test.mjs)
- **Implementação exercitada:** `assets/js/fastsim/runner.js`, `assets/js/fastsim/engine.js`
- **Fontes:** `tests/fastsim-v1-integracao-temporal.test.mjs:90`, `tests/fastsim-v1-integracao-temporal.test.mjs:158`, `tests/fastsim-v1-integracao-temporal.test.mjs:244`, `tests/fastsim-v1-integracao-temporal.test.mjs:381`, `tests/fastsim-v1-integracao-temporal.test.mjs:455`, `tests/fastsim-v1-integracao-temporal.test.mjs:474`, `tests/fastsim-v1-integracao-temporal.test.mjs:488`, `docs/FAST-SIM.md:1240`

#### Arquivos da frente deixados fora do inventário

- [tests/fastsim-transforms.test.mjs](../../tests/fastsim-transforms.test.mjs): Regressão bit a bit dos seis blocos de Clarke/Park contra cópia congelada da implementação anterior; a validação analítica está em FASTSIM-CLARKE-PARK-ANALITICO e a taxa em FASTSIM-CTRL-TS-HERDADO-AUTO.
- [tests/fastsim-lut-table.test.mjs](../../tests/fastsim-lut-table.test.mjs): Importação/exportação CSV e prévia 3-D da tabela do lut (C4b); formato de arquivo, não semântica temporal.
- [tests/fastsim-control-pins.test.mjs](../../tests/fastsim-control-pins.test.mjs): Pinos Enable/Trigger no Canvas e persistência da configuração na porta (C8 visual); interface, a simulação é coberta por fastsim-enable e fastsim-trigger.
- [tests/fastsim-fsm-diagram.test.mjs](../../tests/fastsim-fsm-diagram.test.mjs): Desenho do diagrama de estados do fsm no inspetor; interface.
- [tests/fastsim-sample-offset.test.mjs](../../tests/fastsim-sample-offset.test.mjs): Só confere em quais blocos o campo offset aparece no editor; sem verificação numérica (ver lacuna em FASTSIM-CTRL-MULTITAXA-AGENDA).
- [tests/fastsim-deadtime.test.mjs](../../tests/fastsim-deadtime.test.mjs): Só paleta, padrão compatível e parâmetros inválidos do deadtime; os instantes de tempo morto estão em FASTSIM-PWM-GATES.
- [tests/fastsim-pwm-carrier.test.mjs](../../tests/fastsim-pwm-carrier.test.mjs): Pinos e compatibilidade de arquivo do pwm com portadora interna; sem verificação temporal.
- [tests/fastsim-filter-bode.test.mjs](../../tests/fastsim-filter-bode.test.mjs): Dados da figura Bode do inspetor (resposta em frequência desenhada), não a simulação.

## Frente: FastSim bibliotecas .evlib

FastSim: bibliotecas .evlib (origem, fixação por sha256, atualização e remote sem rede). Fonte: [docs/validation/inventario/evlib.json](../../docs/validation/inventario/evlib.json). Base consultada: `0157fd9be4c9` (2027-01-02).

Observações gerais:

- Reexecução na V0 (02/01/2027, Node v22.24.0, sem rede; não é relatório versionado): os testes citados nas entradas .evlib passaram, 68/68.
- As cinco entradas EVLIB de contrato (todas menos EVLIB-CARGA-DAS-PAGINAS) são testes de contrato, não validação numérica; o aviso na página quando remote(...) ou library(...) por link não baixam sem rede ganhou checador de navegador na PR #1106 (EVLIB-REMOTE-SEM-REDE-AVISO).
- O teste de simulação dos componentes de biblioteca do EEVL (BIBLIOTECAS-COMPONENTES.md:632) já está na parte 1 (FASTSIM-LIB-CC-CC e FASTSIM-LIB-INVERSORES).

| Caso | Referência | Nível | Estado | Teste no `npm test` | Ação |
|---|---|---|---|---|---|
| [EVLIB-ORIGEM-NA-COPIA](#evlib-origem-na-copia) Cópia de componente guarda origin= (linha do library, com #sha256= se fixada) | Contrato documentado em docs/BIBLIOTECAS-COMPONENTES.md (Decisão 24, Questão 24) e docs/evlm/README.md (não se aplica) | regressao | regressão passou | sim | reusar (P3) |
| [EVLIB-FIXACAO-SHA256](#evlib-fixacao-sha256) Fixação por sha256= / #sha256=: outro conteúdo é recusado e não vira cópia nem atualização | Contrato documentado em docs/BIBLIOTECAS-COMPONENTES.md (Decisão 24, Questão 24) e docs/evlm/README.md (não se aplica) | regressao | regressão passou | sim | reusar (P3) |
| [EVLIB-ATUALIZACAO-MESMA-ORIGEM](#evlib-atualizacao-mesma-origem) Aviso de versão nova só a partir da mesma origem | Contrato documentado em docs/BIBLIOTECAS-COMPONENTES.md (Decisão 24, Questão 24) e docs/evlm/README.md (não se aplica) | regressao | regressão passou | sim | reusar (P3) |
| [EVLIB-LINK-SEM-REDE-NUCLEO](#evlib-link-sem-rede-nucleo) Biblioteca ou arquivo por link sem download: fica como referência (E116) ou como link | Contrato documentado em docs/BIBLIOTECAS-COMPONENTES.md (Decisão 24, Questão 24) e docs/evlm/README.md (não se aplica) | regressao | regressão passou | sim | reusar (P3) |
| [EVLIB-REMOTE-SEM-REDE-AVISO](#evlib-remote-sem-rede-aviso) remote(...) e library(...) por link sem rede: aviso claro na página | Contrato documentado em docs/evlm/PLANO.md (etapa 15, coluna de testes: «offline») e docs/evlm/README.md (não se aplica) | regressao | regressão passou | não | reusar (P3) |
| [EVLIB-CARGA-DAS-PAGINAS](#evlib-carga-das-paginas) Carga das páginas do FastSim e do EEVL Spice com e sem bibliotecas .evlib | Medição local em Chrome sem tela (Chrome 159, Node v22.24.0 (VM compartilhada, 2 núcleos)) | desempenho | inconclusivo | não | adiar (P3) |

### EVLIB-ORIGEM-NA-COPIA

**Cópia de componente guarda origin= (linha do library, com #sha256= se fixada).** Cada cópia de componente que o modelo faz a partir de library(...) registra na provenance o arquivo ou link de origem e, se a linha fixa, o #sha256=. Teste de contrato, não validação numérica.

- **Referência:** Contrato documentado em docs/BIBLIOTECAS-COMPONENTES.md (Decisão 24, Questão 24) e docs/evlm/README.md (não se aplica). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** packModel sobre modelos com library(...) e confere o texto da provenance (library, version, component, sha256, origin).
- **Tolerância:** Igualdade exata do texto gerado.
- **Escopo:** Origem em arquivo da pasta; mesma biblioteca fixada numa linha e móvel noutra; cópia feita pela paleta (sem origin=).
- **Resultado registrado:** Reexecutado na V0 (02/01/2027): os 6 arquivos de teste da frente passaram (68 testes).
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - Inferido: a origin= por link (https:// ou github:) não aparece em nenhum assert; os testes citados usam caminhos da pasta.
- **Ação proposta:** reusar (P3). Contrato já coberto por testes de regressão no npm test.
- **Evidência:** [docs/BIBLIOTECAS-COMPONENTES.md](../../docs/BIBLIOTECAS-COMPONENTES.md), [docs/evlm/README.md](../../docs/evlm/README.md), [tests/evlm-library-evlib.test.mjs](../../tests/evlm-library-evlib.test.mjs), [tests/evlm-library-version.test.mjs](../../tests/evlm-library-version.test.mjs), [tests/component-library.test.mjs](../../tests/component-library.test.mjs)
- **Implementação exercitada:** `assets/js/evlm/pack.js`, `assets/js/evlm/library-update.js`
- **Fontes:** `docs/BIBLIOTECAS-COMPONENTES.md:716`, `tests/evlm-library-evlib.test.mjs:134`, `tests/evlm-library-version.test.mjs:135`, `tests/evlm-library-version.test.mjs:169`, `tests/evlm-library-version.test.mjs:187`, `tests/component-library.test.mjs:206`

### EVLIB-FIXACAO-SHA256

**Fixação por sha256= / #sha256=: outro conteúdo é recusado e não vira cópia nem atualização.** Um library(...) ou link de instalação com hash fixado só aceita conteúdo idêntico; outro conteúdo é recusado com motivo, não vai à paleta e não é oferecido como atualização. Teste de contrato, não validação numérica.

- **Referência:** Contrato documentado em docs/BIBLIOTECAS-COMPONENTES.md (Decisão 24, Questão 24) e docs/evlm/README.md (não se aplica). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Compila e empacota modelos com sha256= certo e errado (E119, refused com reason 'hash'); parseLink/fetchLibrary recusam #sha256= malformado ou divergente; remote(...) com sha256= errado fica como link.
- **Tolerância:** Igualdade exata (código de erro, motivo e texto).
- **Escopo:** Biblioteca da pasta e por link simulado; instalação por link na paleta; arquivos de files com remote(...).
- **Resultado registrado:** Reexecutado na V0 (02/01/2027): aprovado (68 testes nos 6 arquivos da frente).
- **Nível e estado:** regressao; regressão passou.
- **Ação proposta:** reusar (P3). Contrato coberto por testes de regressão no npm test.
- **Evidência:** [docs/BIBLIOTECAS-COMPONENTES.md](../../docs/BIBLIOTECAS-COMPONENTES.md), [docs/evlm/README.md](../../docs/evlm/README.md), [tests/evlm-library-evlib.test.mjs](../../tests/evlm-library-evlib.test.mjs), [tests/evlm-library-link.test.mjs](../../tests/evlm-library-link.test.mjs), [tests/evlm-library-version.test.mjs](../../tests/evlm-library-version.test.mjs), [tests/component-library-link.test.mjs](../../tests/component-library-link.test.mjs), [tests/evlm-remote-files.test.mjs](../../tests/evlm-remote-files.test.mjs)
- **Implementação exercitada:** `assets/js/evlm/pack.js`, `assets/js/evlm/compile-fastsim.js`, `assets/js/component-library/link.js`
- **Fontes:** `docs/BIBLIOTECAS-COMPONENTES.md:300`, `docs/BIBLIOTECAS-COMPONENTES.md:625`, `docs/BIBLIOTECAS-COMPONENTES.md:714-715`, `docs/evlm/README.md:442`, `tests/evlm-library-evlib.test.mjs:247`, `tests/evlm-library-link.test.mjs:65`, `tests/evlm-library-version.test.mjs:87`, `tests/evlm-library-version.test.mjs:173`, `tests/component-library-link.test.mjs:25`, `tests/evlm-remote-files.test.mjs:49`

### EVLIB-ATUALIZACAO-MESMA-ORIGEM

**Aviso de versão nova só a partir da mesma origem.** A atualização de uma cópia só vem da origem registrada; origem ausente ou recusada não é substituída por outra de mesmo id; duas origens nunca dividem uma cópia. Teste de contrato, não validação numérica.

- **Referência:** Contrato documentado em docs/BIBLIOTECAS-COMPONENTES.md (Decisão 24, Questão 24) e docs/evlm/README.md (não se aplica). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Reabre modelos empacotados com bibliotecas alteradas e confere a lista changed: novo commit no mesmo link, mesma versão, origens divergentes, origem ausente ou recusada, cópia sem origin= e modelo empacotado antes de origin=.
- **Tolerância:** Igualdade exata da lista de mudanças oferecidas.
- **Escopo:** Bibliotecas na pasta e link móvel simulado.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027): aprovado.
- **Nível e estado:** regressao; regressão passou.
- **Ação proposta:** reusar (P3). Contrato coberto por testes de regressão no npm test.
- **Evidência:** [docs/BIBLIOTECAS-COMPONENTES.md](../../docs/BIBLIOTECAS-COMPONENTES.md), [tests/evlm-library-version.test.mjs](../../tests/evlm-library-version.test.mjs)
- **Implementação exercitada:** `assets/js/evlm/pack.js`, `assets/js/evlm/library-update.js`
- **Fontes:** `docs/BIBLIOTECAS-COMPONENTES.md:716-719`, `tests/evlm-library-version.test.mjs:52`, `tests/evlm-library-version.test.mjs:102`, `tests/evlm-library-version.test.mjs:122`, `tests/evlm-library-version.test.mjs:147`, `tests/evlm-library-version.test.mjs:155`, `tests/evlm-library-version.test.mjs:222`

### EVLIB-LINK-SEM-REDE-NUCLEO

**Biblioteca ou arquivo por link sem download: fica como referência (E116) ou como link.** Sem rede, library(...) por link deixa as instâncias como referência (E116) e remote(...) deixa o arquivo como link, listado em left. Teste de contrato, não validação numérica.

- **Referência:** Contrato documentado em docs/BIBLIOTECAS-COMPONENTES.md (Decisão 24, Questão 24) e docs/evlm/README.md (não se aplica). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Compila sem o arquivo baixado e confere o problema do motor E116 (kind 'library') sem erro de validação; checkRemote sem corpo devolve reason 'missing'; packRemoteFiles deixa o nome em left.
- **Tolerância:** Igualdade exata.
- **Escopo:** Camada pura (compilador e empacotador); não exercita a página.
- **Resultado registrado:** Reexecutado na V0 (02/01/2027): aprovado.
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - Inferido: o teste confere o código E116 e a lista left, não a mensagem mostrada à pessoa (ver EVLIB-REMOTE-SEM-REDE-AVISO).
- **Ação proposta:** reusar (P3). A camada pura do caso sem rede já tem regressão.
- **Evidência:** [docs/evlm/README.md](../../docs/evlm/README.md), [tests/evlm-library-link.test.mjs](../../tests/evlm-library-link.test.mjs), [tests/evlm-remote-files.test.mjs](../../tests/evlm-remote-files.test.mjs)
- **Implementação exercitada:** `assets/js/evlm/pack.js`, `assets/js/evlm/compile-fastsim.js`
- **Fontes:** `docs/evlm/README.md:442-443`, `docs/evlm/README.md:446-447`, `tests/evlm-library-link.test.mjs:71`, `tests/evlm-remote-files.test.mjs:56`, `assets/js/evlm/pack.js:261-262`

### EVLIB-REMOTE-SEM-REDE-AVISO

**remote(...) e library(...) por link sem rede: aviso claro na página.** Ao abrir um modelo sem rede, a página do FastSim deve dizer com clareza quais arquivos ou bibliotecas por link não vieram, sem erro silencioso. Teste de contrato, não validação numérica.

- **Referência:** Contrato documentado em docs/evlm/PLANO.md (etapa 15, coluna de testes: «offline») e docs/evlm/README.md (não se aplica). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Checador de navegador (scripts/check-fastsim-link-browser.mjs, job «FastSim editor and component libraries in Chromium»): modelo aberto por link com library(...) e remote(...) cuja busca falha como fetch sem rede; confere que o modelo abre, que a página tentou os dois endereços, a mensagem files.left com o link da biblioteca e limit.h, e que nenhuma cerca é escrita.
- **Tolerância:** Não se aplica (contrato: mensagem presente, com os nomes dos arquivos).
- **Escopo:** Página do FastSim; downloads simulados, sem rede real.
- **Resultado registrado:** PASS no CI da PR #1106 (02/01/2027): «without network: a library and a file by link that do not come are named, and the model opens».
- **Nível e estado:** regressao; regressão passou.
- **Lacunas:**
  - docs/evlm/PLANO.md:35 pede «Downloads simulados: hash igual e diferente, site novo, offline, link do Drive convertido»; hash e offline estão testados (offline também na página, PR #1106); site novo e link do Drive convertido, não.
  - Inferido: a mensagem files.left é a mesma de arquivos ao lado que faltam; não distingue falta de rede de arquivo inexistente.
- **Ação proposta:** reusar (P3). O aviso pedido passou a ter checador no navegador; resta só a pergunta de produto sobre dizer que a causa foi a rede.
- **Evidência:** [docs/evlm/PLANO.md](../../docs/evlm/PLANO.md), [docs/evlm/README.md](../../docs/evlm/README.md), [scripts/check-fastsim-link-browser.mjs](../../scripts/check-fastsim-link-browser.mjs)
- **Implementação exercitada:** `experiments/fast-sim/app.js`, `assets/js/evlm/pack.js`
- **Fontes:** `docs/evlm/PLANO.md:35`, `docs/evlm/README.md:443`, `docs/evlm/README.md:447`, `experiments/fast-sim/app.js:1711`, `experiments/fast-sim/app.js:1713-1714`, `experiments/fast-sim/app.js:1719`, `experiments/fast-sim/locales.json:595`, `scripts/check-fastsim-link-browser.mjs:135`

### EVLIB-CARGA-DAS-PAGINAS

**Carga das páginas do FastSim e do EEVL Spice com e sem bibliotecas .evlib.** Bibliotecas .evlib não devem pesar na abertura das páginas.

- **Referência:** Medição local em Chrome sem tela (Chrome 159, Node v22.24.0 (VM compartilhada, 2 núcleos)). Tipo: interna-independente. Reexecutada no CI: não.
- **Método:** Séries de 8 a 12 cargas, cache vazio, sem service worker; mediana das medianas.
- **Tolerância:** Não se aplica (desempenho).
- **Escopo:** FastSim sem bibliotecas e com 10 bibliotecas de 20 componentes.
- **Resultado registrado:** Página pronta (commit a229ec6): 1619 ms sem bibliotecas e 1772 ms com 10; módulos das bibliotecas 26 kB com gzip (1,5 % da página).
- **Divergências registradas:** «As séries de uma mesma versão variaram até 20%.» A diferença de 8 % «não prova nem descarta um custo pequeno».
- **Nível e estado:** desempenho; inconclusivo.
- **Lacunas:**
  - «só vale comparar linhas da mesma tabela, medidas de forma intercalada»
  - «os tempos não incluem rede»
- **Ação proposta:** adiar (P3). Desempenho, fora do escopo da validação numérica.
- **Evidência:** [docs/validation/carga-das-paginas.md](../../docs/validation/carga-das-paginas.md), [scripts/bench-page-load.mjs](../../scripts/bench-page-load.mjs)
- **Implementação exercitada:** `assets/js/component-library/catalog.js`
- **Fontes:** `docs/validation/carga-das-paginas.md:9`, `docs/validation/carga-das-paginas.md:13`, `docs/validation/carga-das-paginas.md:15`, `docs/validation/carga-das-paginas.md:39`, `docs/validation/carga-das-paginas.md:41-42`

## Ainda não catalogado

Arquivos de `scripts/validation/` e `docs/validation/` que nenhuma frente deste inventário cobre ainda. Ficam para as próximas partes da V0 (Spice, SISO, Scripts, biblioteca numérica, `.evlib` e demais).

- [scripts/validation/eevl_op.mjs](../../scripts/validation/eevl_op.mjs)
- [scripts/validation/ngspice_compare.py](../../scripts/validation/ngspice_compare.py)
- [scripts/validation/spice-sin](../../scripts/validation/spice-sin/README.md)
- [docs/validation/adaptive-streaming.md](../../docs/validation/adaptive-streaming.md)
- [docs/validation/adc-sampling-quantization.md](../../docs/validation/adc-sampling-quantization.md)
- [docs/validation/digital-modulation.md](../../docs/validation/digital-modulation.md)
- [docs/validation/electrostatics.md](../../docs/validation/electrostatics.md)
- [docs/validation/entropy-coding.md](../../docs/validation/entropy-coding.md)
- [docs/validation/gummel-poon.md](../../docs/validation/gummel-poon.md)
- [docs/validation/image-compression-dct.md](../../docs/validation/image-compression-dct.md)
- [docs/validation/laplace-source.md](../../docs/validation/laplace-source.md)
- [docs/validation/linear-circuits.md](../../docs/validation/linear-circuits.md)
- [docs/validation/ltspice-behavioral.md](../../docs/validation/ltspice-behavioral.md)
- [docs/validation/magnetostatics.md](../../docs/validation/magnetostatics.md)
- [docs/validation/nodal-analysis-ac.md](../../docs/validation/nodal-analysis-ac.md)
- [docs/validation/nodal-analysis.md](../../docs/validation/nodal-analysis.md)
- [docs/validation/script-tables-performance.md](../../docs/validation/script-tables-performance.md)
- [docs/validation/siso-python-control.md](../../docs/validation/siso-python-control.md)
- [docs/validation/spice-cross-check-plan.md](../../docs/validation/spice-cross-check-plan.md)
- [docs/validation/spice-lu-benchmark.md](../../docs/validation/spice-lu-benchmark.md)
- [docs/validation/transmission-line.md](../../docs/validation/transmission-line.md)
- [docs/validation/worker-execution.md](../../docs/validation/worker-execution.md)
- [docs/validation/xyce-extended.md](../../docs/validation/xyce-extended.md)
- [docs/validation/xyce-linear.md](../../docs/validation/xyce-linear.md)
