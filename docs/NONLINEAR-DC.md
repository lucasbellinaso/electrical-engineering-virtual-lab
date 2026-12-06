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
- `Dnome anodo catodo modelo`: exatamente quatro campos.
- `.model nome D(...)`: parâmetros `IS`, `N`, `CJO`, `VJ`, `M`, `TT`, `BV`, `IBV`;
  padrões `IS=1e-14 A`, `N=1`, `BV=0 V` (sem ruptura), `IBV=1e-3 A`.
  Capacitâncias estão descritas adiante. Parâmetros repetidos ou desconhecidos são rejeitados.
  Nomes de modelo não diferenciam maiúsculas de minúsculas.
- Continuações com `+` valem para D e `.model`. Cartões após `.end` são rejeitados.
- O único nó de terra é `"0"`. `gnd` e `GND` são nós comuns, sem tratamento especial.
- Nomes de elementos iniciados por `R__` (sem distinguir caixa) são reservados
  e rejeitados com `NETLIST_RESERVED_NAME` e `lineNumber`.

## Modelo

Shockley com condutância mínima em paralelo: `i(v) = Is (exp(v/(n Vt)) - 1) + gmin v`,
Vt = 0,025852 V fixo (sem temperatura). Para v/(n Vt) > 80 o exponencial é
substituído pela continuação linear de primeira ordem, mantendo i e g finitos.

## Algoritmo

Newton-Raphson amortecido sobre o sistema MNA. A parte linear é montada uma vez;
cada diodo é linearizado (`g`, `Ieq`) e estampado a cada iteração. O padrão esparso
é fixo: diodos entram na montagem como resistores substitutos `R__nome` de 1 ohm, cuja
contribuição é removida dos valores, e a refatoração numérica reutiliza a análise
simbólica.

- Convergência (a partir da 2ª iteração e sem limitação ativa):
  `|dx| <= tol + reltol |x|`, com tol = vntol para tensões e abstol para correntes
  de ramo. Padrões: reltol 1e-3, vntol 1e-6, abstol 1e-12, gmin 1e-12, maxIter 100.
- Limitador logarítmico de tensão de junção (conceito de Nagel, 1975) com
  `Vcrit = n Vt ln(n Vt / (sqrt(2) Is))`. Iteração limitada nunca conta como convergida.
- `gminStepping` (opcional): derivação nó-terra 1e-2 até 1e-12 e 0, com partida a quente.
- `sourceStepping` (opcional): fontes independentes escaladas de 0 a 1 em passo adaptativo.
  Ambos só atuam se o Newton direto falhar.
- Razões de saída: `converged`, `max-iterations`, `singular`, `non-finite`.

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

`.model <nome> NMOS|PMOS(LEVEL VTO KP LAMBDA)` e cartões `M<nome> d g s b <modelo> [W= L=]`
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

## BJT Ebers–Moll

`.model <nome> NPN|PNP(IS BF BR)` (padrões SPICE 1e-16, 100, 1) e cartões `Q<nome> c b e <modelo>` (sem nó de
substrato nem área; `NF`, `NR`, `RB` etc. são rejeitados explicitamente; as capacitâncias estão na seção seguinte). Implementação nativa a partir das equações de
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

Parâmetros de capacitância aceitos nos `.model` (implementação nativa de livro-texto, `assets/js/circuits/device-charge.js`): diodo `CJO VJ M TT`
(padrões 0, 1, 0,5, 0), MOSFET `CGS CGD` (constantes, padrão 0), BJT `CJE VJE MJE CJC VJC MJC TF TR` (padrões 0, 0,75, 0,33, 0, 0,75, 0,33, 0, 0).
Carga de depleção estilo SPICE (`FC = 0,5`, continuação linear acima de `FC·VJ`) e difusão `q = TT·i`. Valores inválidos (`CJ < 0`, `VJ ≤ 0`,
`M` fora de (0, 1)) são rejeitados.

- **AC** (`nonlinear-ac.js`): resolve o ponto de operação (`solveNonlinearDC`), monta uma netlist **linear** com condutâncias e transcondutâncias
  de pequenos sinais (`G__ss_*`) e capacitâncias (`C__ss_*`) no lugar dos dispositivos e chama `solveLinearAC` sem alteração. O resultado traz
  `operatingPoint` e `smallSignal`. Circuitos lineares seguem o caminho antigo. Erro `AC_OP_NOT_CONVERGED` se a polarização não converge.
- **Transiente** (`nonlinear-transient.js`): forma orientada a carga `f(x,t) + dQ/dt = 0` (Euler implícito ou trapezoidal), Newton por passo com
  limitação de junção, controle de passo por diferenças divididas (compartilhado com o transiente linear), ponto inicial pelo solver DC
  (ou `UIC`). Falha de Newton reduz o passo em 4×. Circuitos lineares seguem `solveLinearTransient`.
- Validação: `tests/nonlinear-ac.test.mjs` (ganho de pequenos sinais, polos CGS/CJE/TT, realimentação de amp-op) e
  `tests/nonlinear-transient.test.mjs` (retificador, RC de porta, inversor CMOS, amplitude do estado estacionário do transiente contra o AC, dentro de 3 %).
  Sem comparação com ngspice.

## Limitações

Sem temperatura variável; sem resistência série interna Rs; sem JFET/IGBT, nem fontes
comportamentais; sem ruído; sem `.step`/`.meas` dentro dos solvers (eles são tratados antes, em
`runCircuitAnalysis`: ver `VISUAL-EDITOR.md`); sem
modelos de fabricantes além do que o `.model` de nível 1 cobre. `.include`, `.lib`, `.param`, `.global` e `.subckt` são expandidos antes da análise (ver `assets/js/circuits/netlist-expand.js` e a seção de subcircuitos em `VISUAL-EDITOR.md`). Não há alegação de
compatibilidade SPICE integral. Os módulos são armazenados quando visitados e ainda
não pertencem ao manifesto offline de nenhum aplicativo.

O expansor preserva e mapeia o quarto nó de cartões BJT quando presente; isso não
implementa a física do substrato nem garante que o parser ou solver aceite o cartão.
Expressões de sondas em `.print` são preservadas na expansão, sem prometer suporte
à análise dessas expressões nos solvers.
