# Ponto de operação DC não linear com diodos

Módulo compartilhado de 04/12/2026 em `assets/js/circuits/`, sobre a
[fundação linear](LINEAR-SPICE.md) e a [biblioteca esparsa](SPARSE-LINEAR.md).
Resolve o ponto DC de netlists com componentes lineares, fontes dependentes,
diodos, MOSFET nível 1 e BJT, nos limites descritos abaixo. Não é um
simulador SPICE completo. Implementação nativa a partir de equações de livro-texto
(registro em [REUSE-AUDIT.md](REUSE-AUDIT.md)); nenhum código de terceiros foi
copiado. Plano: [ANALOG-SPICE-PLAN.md](ANALOG-SPICE-PLAN.md). API: [API.md](API.md).

## Cartões suportados

- Elementos lineares R, C, L, V, I como em LINEAR-SPICE.md.
- Fontes dependentes numéricas E/G permanecem no parser linear. Fontes de tensão/corrente
  comportamentais `E/G n+ n- VALUE={expr}` aceitam aritmética, `V(n[,n])`, comparações,
  lógica, `IF`, `LIMIT`, `ABS`, `SGN`, `TABLE`, `MIN`/`MAX` (aridade 2), `ATAN2` (aridade 2),
  as funções de uma variável `SQRT`, `SIN`, `COS`, `TAN`, `ASIN`, `ACOS`, `ATAN`, `SINH`, `COSH`,
  `TANH`, `EXP`, `LN`, `LOG` (natural, como LTspice), `LOG10` e parâmetros numéricos já expandidos. No avaliador de parâmetros `LOG` continua em base 10. Argumentos fora do domínio
  (`SQRT` de negativo, `LN`/`LOG`/`LOG10` de x≤0, `ASIN`/`ACOS` fora de [-1,1], `ATAN2(0,0)`), derivadas
  indefinidas e resultados não finitos geram erro `RangeError`, nunca NaN. `MIN`/`MAX` usam a derivada
  do ramo selecionado; no empate vale o primeiro argumento. `TABLE(x,x1,y1,...,xn,yn)` requer
  de dois a 64 pares com abscissas constantes estritamente crescentes, interpola linearmente
  entre pontos e mantém o valor das extremidades fora do intervalo. As ordenadas podem depender de tensões: entre `xi` e `xi+1`, `t=(x-xi)/(xi+1-xi)` e `y=(1-t)yi+t yi+1`. A Jacobiana DC/transiente inclui as derivadas das ordenadas, enquanto AC mantém seus valores no ponto de operação e zera suas derivadas, como observado no LTspice. A iteração instantânea do EEVL pode diferir da aproximação quase estática do LTspice em realimentação; o diagnóstico `behavioral-table-approximation` registra a limitação. `LIMIT(x,y,z)` seleciona
  o valor intermediário entre os três argumentos, inclusive quando os dois limites vêm
  em ordem decrescente. A AST calcula derivadas analíticas por nó; não executa JavaScript.
  `ABS` e `SGN` têm derivada zero na descontinuidade em zero. `TEMP` é constante a 27 °C.
  `PWR(x,y)=|x|^y` é aceito pelo avaliador de parâmetros e pelas expressões comportamentais.
  `.model D(... KF=... AF=...)` retém os coeficientes de ruído como metadados; análise de ruído
  não está implementada.
- `.model nome RES(TCE=0 T_ABS=...)` aceita `T_ABS` como metadado apenas quando `TCE=0`;
  nenhuma temperatura variável é simulada. `.model ... VSWITCH` aceita `ROFF/RON` até 1e15.
- `Dnome anodo catodo modelo [area]`: área positiva opcional (padrão 1).
- `.model nome D(...)`: parâmetros `LEVEL=1`, `IS`, `N`, `RS`, `ISR`, `NR`, `CJO`, `VJ`, `M`, `FC`, `TT`, `BV`, `IBV`, `NBV`, `IKF`, `XTI`, `EG`, `VP`, `KF` e `AF`;
  padrões `IS=1e-14 A`, `N=1`, `BV=0 V` (sem ruptura), `IBV=1e-3 A`, `NBV=1`.
  `RS` é resistência série real; `ISR/NR` representam recombinação, `FC` define o joelho de carga e `NBV` é a idealidade da exponencial de ruptura reversa. Área multiplica `IS`, `ISR`, `IKF`, `IBV` e `CJO`, e divide `RS`. `IKF` é registrado, mas fica inativo em `LEVEL=1`; níveis 2, 200 e 2002 não são aceitos. `XTI/EG` são retidos, sem escala térmica variável. Parâmetros repetidos ou desconhecidos são rejeitados.
  `VP` é retido no ponto DC; `VP>0` não é suportado em AC ou transiente porque a carga de recuperação reversa suave ainda não está implementada. `TRS1` é retido como metadado, mas não altera a física porque a temperatura é fixa em 27 °C. `VPK`, `IPK`, `IAVE`, `IRMS`, `DISS`, `MFG` e `TYPE` são metadados de classificação/limites e não alteram a física simulada. `KF/AF` são retidos, sem análise de ruído.
  Nomes de modelo não diferenciam maiúsculas de minúsculas.
- Continuações com `+` valem para D e `.model`. Cartões após `.end` são rejeitados.
- O único nó de terra é `"0"`. `gnd` e `GND` são nós comuns, sem tratamento especial.
- Nomes de elementos iniciados por `R__` (sem distinguir caixa) são reservados
  e rejeitados com `NETLIST_RESERVED_NAME` e `lineNumber`.

## Modelo

Corrente de junção com condutância mínima em paralelo: `i(v) = Is (exp(v/(n Vt)) − 1) + ISR (exp(v/(NR Vt)) − 1) + gmin v`,
Vt = 0,025852 V fixo (sem temperatura). Para v/(n Vt) > 80 o exponencial é
substituído pela continuação linear de primeira ordem, mantendo i e g finitos. `RS` é um resistor explícito entre o anodo e o nó intrínseco; as cargas permanecem no nó intrínseco. `diodes[].v` é a tensão da junção.

## Algoritmo

Newton-Raphson amortecido sobre o sistema MNA. A parte linear é montada uma vez;
cada diodo é linearizado (`g`, `Ieq`) e estampado a cada iteração. O padrão esparso
é fixo: diodos entram na montagem como resistores substitutos `R__nome` de 1 ohm, cuja
contribuição é removida dos valores, e a refatoração numérica reutiliza a análise
simbólica.

Fontes comportamentais E/G contribuem sua corrente ou restrição de tensão e as
derivadas da AST em cada iteração de Newton. A estrutura CSC reserva posições zero
para as derivadas antes da fatoração. O transiente inclui G na corrente estática e E
na linha de restrição, com histórico trapezoidal consistente. Para ponto DC inicial
de macro-modelos com múltiplos ramos, o transiente tenta source/gmin stepping após
falha do Newton direto. O AC de pequenos sinais das fontes comportamentais está em
[AC de fontes comportamentais](#ac-de-fontes-comportamentais).

- Convergência (a partir da 2ª iteração e sem limitação ativa):
  `|dx| <= tol + reltol |x|`, com tol = vntol para tensões e abstol para correntes
  de ramo. Padrões: reltol 1e-3, vntol 1e-6, abstol 1e-12, gmin 1e-12, maxIter 100.
- Limitador logarítmico de tensão de junção (conceito de Nagel, 1975) com
  `Vcrit = n Vt ln(n Vt / (sqrt(2) Is))`. Iteração limitada nunca conta como convergida.
- `gminStepping` (opcional): derivação nó-terra 1e-2 até 1e-12 e 0, com partida a quente.
- `sourceStepping` (opcional): fontes independentes escaladas de 0 a 1 em passo adaptativo.
  Ambos só atuam se o Newton direto falhar.
- Razões de saída: `converged`, `max-iterations`, `singular`, `non-finite`.

### Partida com expressões fora do domínio em 0 V

O Newton parte de todos os nós em 0 V (ou do `.nodeset`). Uma expressão comportamental pode não
estar definida nesse ponto mesmo quando o circuito tem solução trivial: `SQRT(V(x))` (derivada
indefinida em 0), `V(n)/V(d)` com `V(d)=0`, `LN(V(x))`, `ATAN2(V(a),V(b))` com ambos nulos. Isso é
limitação da partida, não do circuito. Estratégia (`nonlinear-dc.js`), conservadora:

1. O `RangeError` da AST (domínio, derivada indefinida, divisão por zero, resultado não finito)
   interrompe aquela execução do Newton com a razão interna `behavioral-domain`, registrando fonte,
   linha, mensagem da função e as tensões dos nós que a expressão leu. `SyntaxError` e outros erros
   continuam propagando como antes.
2. Só depois dessa falha, monta-se uma **semente em estágios**: resolve-se o circuito completo
   (diodos, MOSFET, BJT, chaves) com todas as fontes comportamentais no substituto de valor zero
   (E impõe 0 V, G conduz 0 A), partindo do `.nodeset` do usuário ou de zero; ativam-se as fontes
   cuja expressão (valor e derivadas) está definida nessa solução e resolve-se de novo, até ativar
   todas ou não haver progresso (no máximo uma rodada por fonte). Cadeias como
   `SQRT(V(y))` com `y=SQRT(V(x))` são ativadas em ordem. Em seguida, o Newton completo parte da
   semente. A semente é só ponto inicial: a solução satisfaz as equações completas com as
   tolerâncias usuais; nenhuma equação, derivada ou função é regularizada.
3. Se o Newton a partir da semente não convergir, seguem gmin/source stepping como antes (eles
   partem de zero e podem encontrar o mesmo erro de domínio).
4. Se nada convergir, lança `RangeError` com `code: 'BEHAVIORAL_DOMAIN'`, `source`, `lineNumber`,
   `expression`, `detail` (mensagem da função), `voltages` (nós lidos) e `diagnostics` (todas as
   tentativas). A mensagem traz o diagnóstico na semente (ex.: `sqrt argument must be >= 0 (V(x)=-1)`)
   e o da partida original (ex.: `sqrt derivative is undefined at 0 (V(x)=0)`). O erro nunca é
   engolido: quando há recuperação, o resultado convergido traz `behavioralDomainErrors` e o
   `history` marca as fases `behavioral-seed`.

Circuitos que já convergiam não passam por esse caminho (antes, qualquer erro de domínio era
lançado); a regressão comparou bit a bit os resultados dos exemplos do editor, das fixtures de
diodo e de circuitos comportamentais antes/depois. O `.nodeset` do usuário mantém precedência: é a
primeira partida e também o ponto de onde a semente começa; `.ic` do transiente continua imposto
por fonte no ponto de t = 0. A varredura DC e o ponto de operação inicial do transiente (DC e
`UIC`) usam `solveNonlinearDC` e herdam a estratégia. O ponto de operação do AC (`runCircuitAnalysis`, análise `ac`) também recebe o
`.nodeset` da netlist (antes o ignorava; necessário para linearizar um latch no estado escolhido, ver os blocos Latch e
Flip-flop em [VISUAL-EDITOR.md](VISUAL-EDITOR.md#blocos-latch-e-flip-flop)). Limitações: um ponto em que a expressão é
de fato indefinida na solução (ex.: `SQRT` de tensão negativa permanente, `1/V(x)` com `V(x)=0`)
continua falhando, e numa varredura DC esse ponto interrompe a varredura com o mesmo erro; não há
busca em linha que recue o passo de Newton quando uma iteração sai do domínio depois da semente;
durante os passos de tempo do transiente um erro de domínio continua propagando.
Testes: `tests/nonlinear-behavioral-start.test.mjs`.

## Validação estrutural

Antes do Newton, `solveLinearDC` do texto com substitutos verifica ilhas
flutuantes e laços ideais de V/L; diodos contam como arestas condutivas. Erros
carregam `code` e, quando aplicável, `lineNumber`.

## Verificação

Referência independente de Lambert W (erro relativo <= 1e-9) para diodo+resistor,
KCL, balanço de potência e comparação com o resolvedor linear. A comparação
externa com ngspice (`scripts/validation/ngspice_compare.py`) está pendente: ngspice
não estava disponível. ngspice serve apenas como referência externa, nunca é
incorporado. Evidência: `docs/validation/benchmarks/nonlinear-dc-evidence.json`.

## Ruptura reversa e referência externa

Com `BV>0`, o modelo de diodo acrescenta o termo suave
$-IBV\exp[-(v+BV)/(nV_t)]$ à corrente Shockley; sua derivada é incluída no
Newton e no AC. `BV` deve ser finito e não negativo, e `IBV` finito e positivo.
As exponenciais mantêm a continuação linear acima do argumento 80. O limitador
também trata a junção reversa. Não há dependência de temperatura no EEVL:
$V_t=0,025852\ \mathrm{V}$ permanece fixo.

A [validação estendida com Xyce](validation/xyce-extended.md) compara curvas,
joelhos e derivada AC em parâmetros explícitos, com referência independente
por bissecção. O Xyce usa um modelo por regiões para a fuga reversa; há uma
diferença legítima mensurada em −0,1 V, documentada no relatório. Isso não
constitui equivalência integral dos modelos, nem autoriza ajustar equações
para esconder divergências. O Xyce permanece ferramenta externa de teste.

## MOSFET nível 1 e `.model` genérico

`.model <nome> NMOS|PMOS(LEVEL VTO KP LAMBDA CGS CGD CGSO CGDO)` e cartões `M<nome> d g s b <modelo> [W= L=]`
(`assets/js/circuits/mosfet-model.js`, `nonlinear-netlist.js`, `nonlinear-dc.js`).
Equações de livro-texto de Shichman–Hodges (nenhum código ou tabela do ngspice foi
portado): β = KP·W/L; corte, triodo e saturação com (1 + λ·vds) mantido também no
triodo; modo reverso simétrico (dreno e fonte trocam de papel); PMOS por espelhamento
(VTO do PMOS é negativo). Sem efeito de corpo (o terminal b é aceito e ignorado na
solução, `GAMMA` é rejeitado) e sem capacitâncias; gmin padrão 1e-12 desloca as
comparações analíticas em ~1e-8. Estampa de Newton: gm e gds com corrente equivalente
`ieq = id − gm·vgs − gds·vds`; o padrão de esparsidade é fixo graças a cartões
substitutos (`R__<nome> d s 1` no lugar do M e `G__<nome> d s g s 1` anexado), de modo
que a verificação estrutural e a fatoração simbólica reaproveitada continuam valendo;
os prefixos `R__` e `G__` são reservados. Validação analítica em
`tests/mosfet-level1.test.mjs`: fonte comum (triodo, 5v²−41v+5=0), PMOS no lado alto,
diodo-MOS (Vgs = VTO + √(2I/β)), inversor CMOS e dispositivo invertido.

`CGS/CGD` são capacitâncias constantes em farads. `CGSO/CGDO` são densidades em F/m
e contribuem `CGSO·W` à porta-fonte e `CGDO·W` à porta-dreno, usando `W` da instância.
Elas entram no AC e no transiente; continuam ausentes da equação DC.


`RS/RD` opcionais no modelo MOS são resistores explícitos entre os terminais externos e o canal intrínseco. `IS>0` habilita diodos de junção entre bulk e dreno/fonte, com polaridade NMOS/PMOS e fator `N` (padrão 1). `KF/AF` são reconhecidos como metadados de ruído; não há análise de ruído. `.model ... VSWITCH(RON ROFF VON VOFF)` é suportado em chaves `S`, usando a interpolação cúbica de resistência do Xyce. Modelos `RES` aceitam `R` ou `RMULT`, `TC1`, `TC2` e `TNOM`; cartões R podem informar `TC1/TC2/TNOM/TEMP`. A temperatura é fixa em 27 °C, então coeficientes térmicos só alteram o valor efetivo quando a temperatura da instância é especificada. Isso não implementa MOSFET LEVEL=3 nem fontes comportamentais PSpice.

## BJT Ebers–Moll

`.model <nome> NPN|PNP(IS BF BR)` (padrões SPICE 1e-16, 100, 1) e cartões `Q<nome> c b e [substrato] <modelo> [area]`. A área opcional, padrão 1, multiplica correntes e capacitâncias intrínsecas e divide `RB/RBM/RC/RE` por área, sem alterar o `.model` compartilhado. Implementação nativa a partir das equações de
livro-texto, forma de transporte (`assets/js/circuits/bjt-model.js`): `If = Is(exp(vbe/Vt) − 1)`, `Ir = Is(exp(vbc/Vt) − 1)`,
`ic = If − Ir(1 + 1/BR)`, `ib = If/BF + Ir/BR`, `ie = −(ic + ib)`; PNP é o dispositivo espelhado (tensões e correntes com sinal trocado,
mesmos parâmetros); gmin em cada junção; a exponencial continua linearmente além de `DIODE_MAX_EXPONENT` (regra do diodo). Newton com
estampa 3×3 a partir da jacobiana de (ic, ib) em (vbe, vbc) e limitação logarítmica de cada junção (`limitJunction`, na tensão equivalente
NPN). Cartões substitutos: `R__<nome>_be b e 1` no lugar do Q e, antes de `.end`, `R__<nome>_bc b c 1` e `R__<nome>_ce c e 1` (omitidos
entre nós iguais, p.ex. BJT com base ligada ao coletor), de modo que as nove posições da estampa existam no padrão de esparsidade fixo.
A região (corte, ativo direto, ativo reverso, saturação) é só informativa (limiar de 0,5 V por junção). Resultado: `bjts:[{name,vbe,vbc,vce,ic,ib,ie,gm,region}]`.
Validação analítica em `tests/bjt-ebers-moll.test.mjs` (resolução com `reltol` apertado, pois a tolerância padrão de 1e-3 interrompe o Newton cedo,
como no SPICE): polarização fixa (Ic = BF·Ib, vbe por bisecção independente), saturação (equações de Ebers–Moll invertidas), PNP espelhado,
espelho de corrente (Iout = Iref/(1 + 2/BF)) e seguidor de emissor.

## Gummel–Poon nível 1 (DC e transiente)

O modelo GP nativo acrescenta efeito Early (`VAF`, `VAR`), alta injeção
(`IKF`, `IKR`), fatores de emissão e recombinação (`NF`, `NR`, `ISE`, `NE`,
`ISC`, `NC`), cargas transitórias, substrato e resistências internas suportadas.
`.model ... NPN|PNP(LEVEL=1 ...)` seleciona GP explicitamente; sem `LEVEL`, um
parâmetro GP ativo também o seleciona. Sem nível nem parâmetros ativos,
preserva-se Ebers–Moll. Níveis diferentes de 1 são rejeitados. Valores são
validados no parser e comportamentos não implementados são rejeitados.

Para convenções, equações de carga `qb`, correntes terminais, Jacobiana,
continuação `qb=q1` para `q2 < 0`, seleção no editor e limitações, consulte
[GUMMEL-POON.md](GUMMEL-POON.md). O Newton limita passos para reter o domínio
GP; uma fronteira inválida retorna `BJT_GP_DOMAIN`. O transiente integra `CJE`,
`CJC`, `CJS`, `TF` e `TR`; a resistência dinâmica de base `IRB=0` e as
resistências constantes `RC`/`RE` também participam do MNA. AC continua
rejeitado com `BJT_GP_ANALYSIS_UNSUPPORTED`.

Registro de reuso/proveniência em [REUSE-AUDIT.md](REUSE-AUDIT.md); comparação
analítica e externa com Xyce em
[validation/benchmarks/xyce-gummel-poon/results.md](validation/benchmarks/xyce-gummel-poon/results.md).
Os nove casos DC executados em Node/Xyce e em Chromium atendem às tolerâncias do
relatório. A comparação do subcircuito OPAMPAL original de Xyce, incluindo
transiente e `.print`, está registrada em
[validation/benchmarks/xyce-opampal-transient/results.md](validation/benchmarks/xyce-opampal-transient/results.md);
ela documenta sem ocultar as diferenças restantes. Nenhuma comparação demonstra
compatibilidade integral com SPICE.

## Capacitâncias, AC de pequenos sinais e transiente não linear

Parâmetros de capacitância aceitos nos `.model` (implementação nativa de livro-texto, `assets/js/circuits/device-charge.js`): diodo `CJO VJ M FC TT`
(padrões 0, 1, 0,5, 0), MOSFET `CGS CGD` (constantes, padrão 0), BJT `CJE VJE MJE CJC VJC MJC TF TR` (padrões 0, 0,75, 0,33, 0, 0,75, 0,33, 0, 0).
Carga de depleção estilo SPICE (continuação linear acima de `FC·VJ`, padrão `FC=0,5`) e difusão `q = TT·i`, incluindo a corrente de recombinação. Valores inválidos (`CJ < 0`, `VJ ≤ 0`,
`M` fora de (0, 1)) são rejeitados.

- **AC** (`nonlinear-ac.js`): resolve o ponto de operação (`solveNonlinearDC`), monta uma netlist **linear** com condutâncias e transcondutâncias
  de pequenos sinais (`G__ss_*`) e capacitâncias (`C__ss_*`) no lugar dos dispositivos e chama `solveLinearAC` sem alteração. O resultado traz
  `operatingPoint` e `smallSignal`. Circuitos lineares seguem o caminho antigo. Erro `AC_OP_NOT_CONVERGED` se a polarização não converge.
- **AC de fontes comportamentais**: ver a seção [AC de fontes comportamentais](#ac-de-fontes-comportamentais).
- **Transiente** (`nonlinear-transient.js`): forma orientada a carga `f(x,t) + dQ/dt = 0` (Euler implícito ou trapezoidal), Newton por passo com
  limitação de junção, controle de passo por diferenças divididas (compartilhado com o transiente linear), ponto inicial pelo solver DC
  (ou `UIC`). Falha de Newton reduz o passo em 4×. Circuitos lineares seguem `solveLinearTransient`. O erro de truncamento
  não é medido no nó intrínseco de um diodo com `RS` (`__eevl_<D>_junction`): com `RS` de dezenas de mΩ e `CJO` de dezenas de pF a
  constante `RS·CJ` é de picossegundos, e o controle de passo sobre esse nó levava o passo a ~10 ns numa ponte retificadora de 600 Hz
  (o anodo externo, a corrente e as cargas continuam controlados). No `LT8312_boost.asc` da ADI (teste local, arquivo não incluído no
  repositório) os 500 ms caíram de ~90 s para ~13 s; em 30 ms a diferença máxima para o controle antigo foi 11 mV em 422 V na saída e
  51 mA (0,8 % do pico de 6,3 A) na corrente da rede.
- **Fonte flutuante atrás de diodos** (ponte retificadora com `V1` entre dois nós sem caminho ao terra): com os diodos desligados a tensão de modo comum só era fixada pelo `gmin` das junções (1e-12 S), o Newton oscilava entre soluções e o controle de passo reduzia o passo a nada (`timestep-too-small`). `solveNonlinearTransient` acha os nós sem caminho condutivo ao terra (R, L, V…, não diodos/transistores/capacitores) e põe um shunt de 1 GΩ (`options.gshunt`, 0 desliga) só neles; esses nós, se não guardam carga, também saem do controle de erro do passo (os demais circuitos não mudam). Testes: `tests/nonlinear-transient-floating-source.test.mjs`.
- Validação: `tests/nonlinear-ac.test.mjs` (ganho de pequenos sinais, polos CGS/CJE/TT, realimentação de amp-op) e
  `tests/nonlinear-transient.test.mjs` (retificador, RC de porta, inversor CMOS, amplitude do estado estacionário do transiente contra o AC, dentro de 3 %).
  Sem comparação com ngspice.

## AC de fontes comportamentais

`nonlinear-ac.js` (`behavioralSmallSignal`) lineariza cada fonte `E/G n+ n- VALUE={f}` no ponto de operação convergido,
com o mesmo AST e as mesmas derivadas analíticas do Newton (`evaluateSmallSignal` de `behavioral-expression.js`, avaliado
nas tensões nodais do ponto de operação; a semente de partida e as homotopias do DC valem igualmente). Com
`g_k = ∂f/∂V(k)` (nós sensados `k`; `V(a,b)` contribui `+1` em `a` e `−1` em `b`):

- **G** (corrente `f` de `n+` para `n-` através da fonte): `i = Σ g_k v_k`, cartões lineares `G__ss_<nome>_b<i> n+ n- k 0 g_k`.
- **E** (linha de ramo `V(n+) − V(n−) = f`): `v(n+) − v(n−) − Σ g_k v_k = 0`. O parser já deixa o cartão `E<nome> n+ n- 0 0 0`
  (mesmo nome e corrente de ramo); os coeficientes `−g_k` entram na linha do ramo, colunas `k`, pela opção `extraStamps` de
  `solveLinearAC` (posições reservadas na estrutura CSC). A fonte E pode sensar a própria saída (realimentação).

`TEMP` e parâmetros são constantes (derivada nula); não há `TIME` (recusado no parser) nem especificação AC própria num
cartão comportamental (`VALUE={...} AC 1` é erro de parser com mensagem explícita): o estímulo AC vem das fontes
independentes `V`/`I`, como em todo pequeno sinal. Sem fonte AC, `AC_NO_SOURCE`; ponto de operação inalcançável, os erros
do DC (`BEHAVIORAL_DOMAIN`, `AC_OP_NOT_CONVERGED`).

**Derivada de tensão com coeficiente constante.** Uma fonte de corrente B
ou G com `i(p,n)=C dV(a,b)/dt` e `C` constante, finito e positivo usa um
capacitor entre `p` e `n` quando `(a,b)=(p,n)`. A corrente positiva entra em
`p`. Para controle diferente, uma fonte de tensão controlada copia `V(a,b)`
sem carregar a entrada; um capacitor `C` e uma fonte de 0 V medem a corrente,
e uma fonte controlada por corrente de ganho 1 a injeta de `p` para `n`. Assim,
`i=C d(Va-Vb)/dt`; em OP é zero e em AC é `jωC(Va-Vb)`. Em transiente são
usados o histórico e o método do capacitor linear já existente.

A forma deve ser escrita diretamente na fonte e o coeficiente pode ser um número
ou um parâmetro, inclusive variado por `.step`; `DDT` dentro de `.func` ainda
não é convertido. Na realização controlada,
transiente com UIC é recusado com `DDT_CONTROLLED_UIC_UNSUPPORTED`: a
inicialização atual do capacitor auxiliar forma um laço de fontes ideais.
O caso entre os mesmos terminais aceita UIC. O nome e a corrente originais da
fonte não são preservados. Coeficiente dependente de tensão e outras
expressões envolvendo `DDT` continuam sem suporte. Os nós auxiliares ficam
na API e são ocultos na apresentação; padrões reservados podem ocultar também
um nó escolhido pelo usuário com o mesmo nome. Comparações em OP, AC e
transiente: [ltspice-behavioral.md](validation/ltspice-behavioral.md).

**Limites suaves LTspice.** Para `z > 0`, `UPLIM(x,y,z)` vale `x` se
`y - x >= z`; caso contrário vale `y - z exp((y - x)/z - 1)`.
`DNLIM(x,y,z)` vale `x` se `x - y >= z`; caso contrário vale
`y + z exp((x - y)/z - 1)`. As três entradas podem depender de tensões. No trecho exponencial, com
`q = (y - x)/z - 1` para UPLIM ou `q = (x - y)/z - 1` para DNLIM,
as derivadas parciais em relação a `(x,y,z)` são, respectivamente,
`(exp(q), 1-exp(q), exp(q) q)` e `(exp(q), 1-exp(q), -exp(q) q)`.
No trecho linear são `(1,0,0)`; a Jacobiana é contínua na junção. Para `z = 0`, UPLIM equivale a `MIN(x,y)` e DNLIM a `MAX(x,y)`. No empate, o EEVL recusa AC quando as derivadas dos ramos divergem, enquanto o LTspice 26.2.1.3 forneceu ganho zero nos casos testados. Largura negativa é recusada; largura zero dependente de tensão também é recusada porque seu domínio não contém uma vizinhança aberta do ponto. As expressões foram confrontadas com LTspice 26.2.1.3,
conforme [evidências](validation/ltspice-behavioral.md); a referência de
funções consta no [manual do LTspice](https://ltspicehelpmanual.azurewebsites.net/barbitrarybehavioralvoltageorcur.htm).

**Pontos não diferenciáveis (decisão do dono).** Comparações (`>`,`<`,`>=`,`<=`,`=`,`==`,`!=`), lógica (`&`,`|`,`!`), `IF` com
condição dependente de tensão, e as fronteiras de `LIMIT`, `MIN`/`MAX`, `ABS`, `SGN`, `PWR(x,1)`, `TABLE` (breakpoints) e o
corte de `ATAN2` (`y = 0`, `x < 0`) não têm AC quando o ponto de operação cai **exatamente** no limiar: lança-se `Error` com
`code: 'AC_BEHAVIORAL_NONDIFFERENTIABLE'`, `source`, `lineNumber`, `expression`, `value` (saída no ponto), `voltages` (nós
sensados), `boundaries` (`origin`, valor testado, limiar, nós) e `details` (clonável). Nunca se devolve um número nesse caso.
Fora do limiar, o ganho é a derivada do ramo selecionado (zero para degraus constantes: Comparator e portas dão ganho 0).

Critério de "no limiar" (`evaluateSmallSignal`):

1. Uma decisão está numa fronteira quando a grandeza testada depende estruturalmente de alguma tensão (comparações de
   constantes ou de booleanos nunca estão) e `|distância| <= abstol + reltol·escala`, com `distância` = diferença entre os
   valores comparados (ou o próprio operando, nos testes contra 0: verdade de `IF`/`&`/`|`/`!`, `ABS`, `SGN`, `PWR`), e
   `escala` = maior módulo dos dois valores comparados (0 nos testes contra 0). Padrão `reltol = 1e-9`, `abstol = 1e-12`
   (`BEHAVIORAL_AC_DEFAULTS`; opção `behavioral:{reltol,abstol}` de `solveSmallSignalAC`). A faixa absorve arredondamentos
   da solução linear (um divisor que deveria dar 0,5 e dá 0,49999999999999994), **não** o erro do Newton (`vntol` 1e-6 por
   padrão): um ponto a 1e-7 V do limiar fica fora da faixa e recebe o ramo selecionado. O resultado informa
   `smallSignal[].nearestDecision` (decisão mais próxima do limiar e a distância) para o usuário avaliar esse caso.
2. A regra de seleção no ponto continua a do parser (empate de `MIN`/`MAX` = primeiro argumento; `LIMIT` = intermediário
   pela ordenação estável; `TABLE` num breakpoint usa o segmento que termina nele (o patamar constante no primeiro ponto); `ABS`/`SGN` com sinal de 0 = 0). Para cada fronteira, a expressão é
   reavaliada com os desfechos alternativos (os dois lados de uma comparação; os argumentos empatados de `LIMIT`; os
   segmentos que terminam e começam no breakpoint; sinais ±1), em todas as combinações, inclusive fronteiras que só
   aparecem sob outro desfecho (curto-circuito de `&`/`|`, ramos de `IF`), até 1024 avaliações.
3. Há diagnóstico se alguma combinação der valor **ou** derivada diferente da regra (mesmas tolerâncias), se um lado for
   indefinido (`RangeError`) ou se o limite de avaliações for excedido. Assim um degrau no limiar (Comparator, portas) e
   um bico (`LIMIT`, `MIN`/`MAX`, `ABS`, breakpoint de `TABLE` com mudança de inclinação) são recusados; uma fronteira
   **mascarada** — que não altera a saída, como a entrada de um AND no limiar com outra entrada baixa, ou um breakpoint de
   `TABLE` entre segmentos colineares — não impede o AC e fica registrada em `smallSignal[].maskedBoundaries`.
   Combinações impossíveis simultaneamente também são exploradas, então o teste só pode errar para "não diferenciável".

Divergência deliberada: o ngspice-41 devolve um número nesses pontos (medido: `min(max(v(a),-0.5),0.5)` em `v(a)=0.5`
dá ganho 0 e `abs(v(a)-0.5)` em `v(a)=0.5` dá ganho 1, enquanto a regra do parser daria 1 e 0), o que mostra que o valor
é uma convenção de implementação, não uma propriedade do circuito.

Regressão: AC de diodo, MOSFET, BJT, chaves e circuitos lineares não muda (nenhum cartão ou opção é acrescentado sem fonte
comportamental; comparado número a número antes/depois); DC e transiente usam `evaluate`, cujo código não muda (as
decisões só são consultadas quando há contexto de pequenos sinais). Testes: `tests/behavioral-ac.test.mjs` (blocos contra
derivadas analíticas em vários pontos de operação, realimentação não linear, G comportamental, limiares, editor ponta a
ponta, regressão e comparação opcional com o ngspice, ver [VALIDATION.md](VALIDATION.md)).

Limitações: o critério de limiar é numérico com tolerância fixa (configurável), não simbólico; uma condição que só
inverte por efeito de segunda ordem é tratada pelo teste dos dois lados, não por derivadas superiores.

### Portas e Comparator suavizados (`vs > 0`)

Com o parâmetro `vs > 0` ([SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#suavização-vs)) as portas e o Comparator não têm
`if`: o cartão é uma composição de `tanh`, diferenciável em todo ponto, e o AC usa a derivada analítica do parser também
no limiar. Para uma entrada no limiar e as demais saturadas, ∂v_out/∂v_in = ±(high − low)/(2·vs) (ex.: NOT com níveis
0/1 e `vs = 0.05`: −10, medido exatamente). Medido em `tests/logic-smooth.test.mjs`: o ganho AC concorda com a diferença
finita central em ≤ 1e-5 relativo (NOT, NAND, XOR de 3 entradas, NOR, Comparator, em pontos dentro da faixa de
transição); com `vs = 0` o mesmo ponto continua recusado com `AC_BEHAVIORAL_NONDIFFERENTIABLE`; ponto de operação e AC
concordam com o ngspice-41 (`B … V=` com `tanh`) em 1e-9 (op) e 1e-8 (AC) relativos, 20 comparações. `tanh` satura em
±1 exatos para |u| ≳ 19,1, sem estouro; longe do limiar a saída é a da porta ideal e o ganho é ≈ 0 (no NOT com `vs = 0.05`
e entrada a 0,5 V do limiar, ≈ 8e-9).

Newton (medido): o inversor realimentado em si mesmo (v = NOT(v)) não tem solução com `vs = 0` (sem convergência,
correto); com `vs = 0.05` a partir de 0 V também não converge (inclinação saturada ≈ 8e-9 leva ao limite de iterações),
mas converge com `.nodeset` 0,45 V; com `vs = 0.2` ou `0.5` converge para 0,5 V a partir de 0 V. O latch SR (duas NOR
cruzadas) converge em ≤ 5 iterações com `.nodeset` para `vs = 0` e `0.05`; sem `.nodeset` o `.op` termina com
`converged: false` (sem exceção) e o transitório lança `TRAN_OP_NOT_CONVERGED`; com `vs = 0.2` a partir de 0 V vai ao
ponto metaestável (0,499/0,499 V). Não há continuação automática em `vs`: escolher o estado de um circuito biestável é
decisão do usuário (`.nodeset`/`.ic`).

## Limitações

Sem temperatura variável, ruído, diodo LEVEL=2/200/2002, JFET/IGBT, nem fontes
comportamentais no estilo PSpice além de `E/G VALUE`; sem ruído; sem `.step`/`.meas` dentro dos solvers (eles são tratados antes, em
`runCircuitAnalysis`: ver `VISUAL-EDITOR.md`); sem
modelos de fabricantes além do que o `.model` de nível 1 cobre. `.include`, `.lib`, `.param`, `.global` e `.subckt` são expandidos antes da análise (ver `assets/js/circuits/netlist-expand.js` e a seção de subcircuitos em `VISUAL-EDITOR.md`). Não há alegação de
compatibilidade SPICE integral. Os módulos são armazenados quando visitados e ainda
não pertencem ao manifesto offline de nenhum aplicativo.

O expansor preserva e mapeia o quarto nó de cartões BJT quando presente; isso não
implementa a física do substrato nem garante que o parser ou solver aceite o cartão.
Expressões de sondas em `.print` são preservadas na expansão, sem prometer suporte
à análise dessas expressões nos solvers.
