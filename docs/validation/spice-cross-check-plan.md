# Roteiro de comparação do EEVL Spice com ngspice e Xyce

Roteiro para quem tem acesso aos simuladores externos (ngspice e Xyce) executar e registrar. Objetivo: transformar as
afirmações "não verificado" de [SPICE-DIALECTS.md](../SPICE-DIALECTS.md) em medições, confirmar os números do
[`LAPLACE`](laplace-source.md), e achar divergências entre o EEVL Spice e os simuladores de referência **antes** de
alegar qualquer compatibilidade. Critérios gerais de evidência: [VALIDATION.md](../VALIDATION.md).

Estado de partida ao criar o roteiro (10/12/2026): só o **ngspice-41** (conda-forge, sem XSPICE `spinit`, sem
`ngbehavior`) tinha sido executado com os blocos Math/Logic em ponto de operação e `LAPLACE` em AC e transiente.
Na rodada de 10/12/2026, XyceNF 7.10.0 foi testado parcialmente; o escopo e os limites estão em
[spice-expression-cross-check-20261210.md](benchmarks/spice-expression-cross-check-20261210.md). LTspice e PSpice
continuam sem execução e suas colunas permanecem "não verificado".

## 0. Regras

1. **Não invente resultado.** Todo número do relatório vem de uma execução registrada (comando, versão, arquivo de saída).
2. **Não corrija o EEVL para fazer o teste passar**, nem altere equações, parâmetros ou tolerâncias para esconder um erro.
   Divergência é achado: classifique (seção 7) e reporte. Correções são decisão do dono.
3. **Não faça merge e não altere `assets/js/`.** Entregue o relatório e os arquivos novos em PR própria (rascunho), a partir da branch
   que contém os blocos (PR [#219](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/219) ou a `main` depois do merge); o dono decide.
4. Registre o ambiente de cada rodada (seção 1). Sem isso o número não vale como evidência.
5. Os mesmos netlists têm de ir ao EEVL e ao simulador: gere os arquivos uma vez, guarde com SHA-256 e use-os nos dois lados.
6. Separe correção determinística (compare números) de desempenho (variável; não faz parte deste roteiro).
7. Texto e acentos em UTF-8. Resultados novos de `docs/` vão para `docs/validation/` (veja seção 8).

## 1. Ambiente a registrar em toda rodada

- `ngspice --version` e o SHA-256 do binário; se usar `ngbehavior`, o valor. Xyce: `Xyce -v`, SHA-256 do executável
  (o relatório já usado cita XyceNF 7.10.0, ver [xyce-linear.md](xyce-linear.md)).
- SO, CPU, data (UTC), `node --version`, `git rev-parse HEAD` e `git status --porcelain` do EEVL (use um commit que contenha os blocos; a árvore deve estar
  limpa, senão registre a saída de `git diff --stat`).
- Opções de simulação usadas em cada lado (`.options`, método de integração, `reltol`, `abstol`, passo máximo).

## 2. Como obter os números do EEVL e os netlists exportados

Sem navegador, em Node (a partir da raiz do repositório):

```js
import {runCircuitAnalysis} from './assets/js/circuits/analysis-core.js';
import {translateNetlist, translateExpression} from './assets/js/circuits/netlist-dialect.js';
import {compileBlock, BLOCK_KINDS} from './assets/js/circuits/block-expressions.js';

// kind: 'op' | 'ac' | 'tran' (o .ac / .tran vão no próprio texto do netlist)
const r = runCircuitAnalysis({kind: 'op', netlist: texto});
// netlist para cada simulador (diagnósticos em out.diagnostics):
const ng = translateNetlist(texto, 'ngspice');   // B<n> out 0 V=expr
const xy = translateNetlist(texto, 'xyce');      // B<n> out 0 V={expr}  (NÃO VERIFICADO)
```

- Blocos: `compileBlock(kind, {inputs:[nós], params})` devolve a expressão; `BLOCK_KINDS` lista tipos e parâmetros.
  Padrão de teste já escrito: `tests/block-expressions.test.mjs`, `tests/netlist-dialect.test.mjs`,
  `tests/laplace-source.test.mjs`, `tests/laplace-dialect.test.mjs`.
- Harnesses existentes para reaproveitar (ler antes de escrever novos): `scripts/validation/eevl_op.mjs` e
  `scripts/validation/ngspice_compare.py` (OP no ngspice), `tests/netlist-dialect.test.mjs` (variável `NGSPICE`),
  `tests/laplace-source.test.mjs` e `tests/laplace-dialect.test.mjs` (`NGSPICE`, `NGSPICE_CODEMODELS`), e
  `scripts/benchmarks/run-xyce-linear.mjs` com `XYCE=<exe>` (opções `--extended`, `--gummel-poon`, `--main-components`;
  parse do CSV do Xyce já implementado em `scripts/benchmarks/xyce-suite.mjs`).
- Saída do Xyce: `.PRINT DC|AC|TRAN FORMAT=CSV ...` (ou `-delim comma`); confira a opção na versão instalada.

## 3. Matriz de testes

Cada linha = um caso. Prioridade: **P1** fazer primeiro, **P2** em seguida, **P3** se sobrar tempo.
Tolerância padrão de ponto de operação: `|Δ| ≤ 1e-12 + 1e-9·|v|` (a do teste existente do ngspice). Se um simulador
for menos exato por construção (por exemplo ngspice arredonda literais de fonte B a 11 algarismos), documente o motivo e
use a tolerância mínima que o explique, nunca uma folga genérica.

### 3.1 Blocos Math e Logic em ponto de operação (P1) — ngspice e Xyce

**Executado parcialmente no XyceNF 7.10.0 em 10/12/2026:** 43 expressões, seis pontos de entrada, 247 comparações
dentro do domínio do EEVL; todas dentro da tolerância, diferença absoluta máxima de 1,14e-13 V. Onze avaliações fora
do domínio foram excluídas da comparação e registradas como divergências semânticas do Xyce. Não cobre todos os
limiares, números de entradas e pontos exigidos abaixo; veja o relatório da rodada.

Para cada tipo de `BLOCK_KINDS` (gain, sum com sinais mistos, product, divide, min, max, mathFunction com as 16
funções, limiter, table, comparator, not, and, nand, or, nor, xor, xnor, e a fonte comportamental genérica):

- ≥ 6 pontos de entrada por bloco, incluindo: valores positivos e negativos, **exatamente no limiar/limite/ponto de
  quebra**, fora da faixa, perto do domínio de `sqrt`, `ln`, `asin`/`acos` (±1), `atan2` em todos os quadrantes e eixos.
- 2, 3 e 16 entradas nos blocos de N entradas; tabela-verdade completa das portas para 2 e 3 entradas (limiar `vth`
  padrão e um `vth` diferente; `high`/`low` diferentes de 1/0).
- Comparar tensão de saída EEVL × ngspice × Xyce. O ngspice já passou 247 valores em 6 pontos; a repetição serve de
  controle e de linha de base para o Xyce.
- **Entregar** a lista de construções que o Xyce **recusa** ou calcula diferente (não só as tolerâncias): `IF`, `LN`/`LOG`,
  `PWR`, `~`, `==`/`!=`, `TABLE`, `LIMIT`, `ATAN2`, `SGN`, `ASIN`/`ACOS`, `MIN`/`MAX`, `TEMP`.

### 3.2 Microtestes de construção (P1) — preencher as colunas "?" e "D" da tabela de SPICE-DIALECTS.md

**Sondas selecionadas executadas** no XyceNF 7.10.0; valores medidos e escopo estão no relatório da rodada. A lista
completa de construções e condições abaixo permanece parcialmente pendente. Não converter a coluna Xyce para uma
alegação geral de compatibilidade.

Um netlist mínimo por construção (`V1 a 0 2`, `V2 b 0 -0.5`, `B1 o 0 V={expr}`), em ngspice e Xyce, e registrar
valor ou erro. Itens que a tabela marca como incertos e interessam mais:

- Xyce: `LN` vs `LOG`, `PWR(x,y)` com base negativa (deve ser sgn·|x|^y? ou |x|^y?), `~x`, `!x`, `==`/`!=`, `&`/`|` como número,
  `IF(c,a,b)` com c numérico não booleano (limiar), `TABLE` e `LIMIT` (extrapolação, ordem de argumentos), `SGN(0)`,
  associatividade de `^`, `-2^2`, `**`, `TEMP`, divisão por zero, `sqrt(-4)`, `ln(-1)`.
- ngspice repetido com `ngbehavior=hs`, `ps`, `lt` para quantificar a dependência do modo (potência, `limit`,
  ternário, `&`).
- Sufixos SPICE (`1meg`, `2m`, `1u` vs `1mil`) e literais longos (> 11 algarismos).

### 3.3 Domínio, 0 V e convergência (P2)

- `V1 x 0 4 ; E1 y 0 VALUE={sqrt(v(x))}` e variantes (`N/D` com D de fonte, `ln`, `atan2(0,0)`, `1/v(d)`): o EEVL agora
  usa uma semente em estágios quando a partida em 0 V cai fora do domínio. Registrar se ngspice/Xyce **convergem de
  primeira**, precisam de `.nodeset`/gmin/source stepping ou falham, e com qual mensagem.
- Casos que devem falhar nos três (sqrt de tensão negativa permanente, `1/V(x)` com V(x)=0): comparar o comportamento.
- Divisão por zero: ngspice dá 1e32 (medido); medir o Xyce.

### 3.4 Varredura DC (P2)

`.dc` de uma fonte sobre Gain, Product, Divide, Limiter, Table, Math Function; comparar curvas ponto a ponto, com
atenção aos pontos de quebra (Limiter, Table) e ao Comparator/portas (degraus: a posição do salto e o valor exato no limiar).

### 3.5 AC pequeno-sinal de fontes comportamentais (P2)

Implementado no EEVL (10/12/2026): linearização AC das fontes `E`/`G` `VALUE={}` no ponto de operação, com recusa
(`AC_BEHAVIORAL_NONDIFFERENTIABLE`) quando o ponto cai exatamente num limiar ou ponto não diferenciável. O ngspice-41 já foi
comparado em Gain, Product e Math Function (ver [VALIDATION.md](../VALIDATION.md)); falta Logic, Limiter, Table, Min/Max e
Divide, e todo o Xyce. Repetir:

- Gain, Product (duas entradas variáveis), Divide, Math Function (`sqrt`, `exp`, `sin`), com ponto de operação não trivial
  (fonte DC + AC mag 1); comparar magnitude e fase de `.ac dec/lin` em ngspice e Xyce (Xyce: confirme como ele
  trata `B` não linear em `.AC`).
- **Pontos de não diferenciabilidade**: o EEVL deve **recusar** o AC (diagnóstico) quando o ponto de operação cai exatamente
  em limiar/quebra de Comparator, portas, `if`, Limiter, Min/Max, `abs`, `sgn`, Table. Registre o que ngspice e Xyce
  devolvem nesses pontos (número arbitrário? erro?) — é informação, não falha do EEVL.
- Fora do limiar: ganho pequeno-sinal = derivada do ramo selecionado (zero para degraus constantes); comparar.

### 3.6 `LAPLACE` — Integrator, Derivative filtrado, Transfer Function (P1)

Referências analíticas já estão em [laplace-source.md](laplace-source.md). Repetir em **ngspice (já feito: confirmar)** e
**XyceNF 7.10.0:** a forma nativa `E … LAPLACE` também foi recusada no microteste; a validação abaixo usa a
**realização linear** que `translateNetlist(..., 'ngspice'|'xyce')` emite. Foram medidos integrador, funções de
transferência de ordem 1, 3, 4 e 8, entrada diferencial e um caso combinado; ver o relatório da rodada. Casos de
derivador filtrado, polos complexos e convergência seguem pendentes.

Casos: integrador (degrau e seno), passa-baixas de 1ª e 2ª ordem, derivador filtrado com `ff = 100 kHz` (padrão atual) e
outro valor, Transfer Function de ordem 3 com polos reais e complexos, ordem 4–8 com polos espalhados, entrada diferencial
`v(a,b)`. AC (`.ac dec 20 1 1meg`) e transiente (`.tran` com passo máximo explícito, método trapezoidal nos dois lados;
repita com passo dividido por 2 e por 4 e estime a ordem de convergência). Compare com a **solução analítica**, não só
entre simuladores. Registrar para cada simulador o erro máximo absoluto e relativo (escala explícita).

### 3.7 Condições iniciais do integrador (P2)

Implementado no EEVL (10/12/2026): o Integrator tem a condição inicial de saída `y0` (V), exportada como
`.ic V(__eevl_lap_<n>_x1)=y0` e `IC=y0` no capacitor de estado (ngspice e Xyce). O **ngspice-41 já foi medido** (integrador,
`y0 = -0,75`, `.tran 1u 3m`): `.ic` com ou sem `IC=` é respeitado com ou sem `UIC` (erro do seno ~1e-9, do degrau
~1e-13); `IC=` sozinho é **ignorado** sem `UIC`; `.op` não é afetado por `.ic`; com `UIC` o `wrdata` começa em t = 10 ns,
sem linha em t = 0 (detalhes em [SPICE-DIALECTS.md](../SPICE-DIALECTS.md)).

**XyceNF 7.10.0 parcialmente medido:** estado inicial `-0,75 V` aparece no nó interno em `t=0`, mas a saída do cartão
comportamental é registrada como zero nessa primeira amostra sob `UIC`. Uma fonte controlada simples exibiu o mesmo
comportamento; sem `UIC`, a fonte controlada simples começa com a entrada em `1 V` e a saída em `2 V`. Isso é
consistente com o início sem ponto DC e as variáveis não especificadas zeradas descritos no [Users' Guide do Xyce,
§12.3](https://xyce.sandia.gov/files/xyce/Xyce_Users_Guide_7.6.pdf#page=194), não com perda da condição inicial no
estado exportado. A partida sem `UIC` do integrador aberto não convergiu ao ponto de operação, que não existe para
entrada DC não nula. O teste de seno e uma tabela completa de sintaxes continuam pendentes.

Medir:

- Realização do integrador (use `translateNetlist(..., 'xyce')` com `y0 != 0`): `.IC V(nó)=...` e `IC=` no capacitor, com
  e sem `UIC` (ou a opção equivalente do Xyce; registrar qual), em `.TRAN`.
- O valor inicial é respeitado em `t = 0`? o ponto de operação inicial ignora ou usa o `.IC`? o que muda entre
  `.IC` com e sem `UIC`? o integrador em malha aberta tem ponto de operação? o CSV do Xyce traz a linha de `t = 0`?
- Comparar `y(t)` com `y0 + ∫u` (degrau e seno) e com o EEVL (erro ~4,6e-15 no degrau, 1e-7 no seno, ordem 2,00
  no trapezoidal e 1,00 no Euler implícito, medidos).
- Entregar uma tabela "sintaxe → comportamento medido" para o Xyce, no mesmo formato da do ngspice.
- LTspice e PSpice: o exportador **não** traduz o `y0` (remove a entrada do `.ic` e deixa um comentário, com o aviso
  `laplace-initial-state`), porque não se sabe se o `LAPLACE` nativo aceita condição inicial; manter assim.

### 3.8 Transiente de blocos não dinâmicos (P3)

Fonte senoidal e rampa através de Gain, Product, Math Function, Limiter (saturando), Table, Comparator (com histerese
inexistente: observar chaveamento perto do limiar e o passo adaptativo). Comparar formas de onda com passo máximo igual;
medir diferenças de tempo de cruzamento do limiar entre simuladores.

### 3.9 Temperatura (P3)

**Sonda XyceNF 7.10.0 executada:** `TEMP` na fonte comportamental retorna 27 com o padrão e 85 com
`.OPTIONS DEVICE TEMP=85`. `.TEMP 85` foi ignorado com aviso e manteve 27. Para a comparação completa, usar `.temp` no
ngspice e `.OPTIONS DEVICE TEMP=...` no Xyce, confirmar a convenção em °C nos dois e comparar com `TEMP` no EEVL.
Esse teste cruzado ainda está pendente.

### 3.10 Regressão dos benchmarks existentes (P2)

Com a árvore atual, reexecutar com `XYCE=<exe>`: `node scripts/benchmarks/run-xyce-linear.mjs` e as variantes
`--extended`, `--gummel-poon`, `--main-components`, e `scripts/validation/ngspice_compare.py`. Comparar com os relatórios
atuais ([xyce-linear.md](xyce-linear.md), [xyce-extended.md](xyce-extended.md), [gummel-poon.md](gummel-poon.md)) e
reportar qualquer mudança de erro (a árvore recebeu alterações no Newton e no parser).

### 3.11 Exportação ponta a ponta (P1)

**Caso representativo executado no XyceNF 7.10.0:** ganho comportamental seguido de `LAPLACE 1/(1+s)`, com AC e
transiente comparados à referência analítica. Resultados e limites no relatório da rodada; a matriz completa continua
pendente.

Para um conjunto de circuitos montados com os blocos (os do teste do editor servem), exportar com
`translateNetlist` para ngspice e Xyce, rodar, e comparar com o EEVL (OP e uma varredura/transiente). Registrar todo
diagnóstico emitido (`dialect-unverified`, `power-sign`, `power-domain`, `literal-precision`, `rewritten-atan2`,
`laplace-realized`) e se ele **corresponde** ao que de fato aconteceu na execução (aviso espúrio ou ausente é achado).

### 3.12 Portas e Comparator suavizados, `vs > 0` (P2)

Implementado no EEVL (10/12/2026): com `vs > 0` as portas e o Comparator viram composições de `tanh` (contrato em
[SHARED-COMPONENTS.md](../SHARED-COMPONENTS.md#suavização-vs)); o exportador emite `TANH(…)` no Xyce. O **ngspice-41 já
foi medido** (`tests/logic-smooth.test.mjs`): OP e AC de NOT, NAND, XOR de 3 entradas, NOR e Comparator concordam em
1e-9 (OP) e 1e-8 (AC) relativos, inclusive no limiar, onde o ganho é ±(high − low)/(2·vs). **Falta o Xyce.** Medir:

- OP e AC (`.ac lin` em uma frequência basta: a fonte é estática) nos mesmos pontos do teste (entrada no limiar, a
  ±vs e a ±20·vs; outras entradas saturadas), com `vs = 0.02`, `0.1` e `1e-3`; comparar com o EEVL **e** com a
  derivada analítica (high − low)/(2·vs). O Xyce aceita `TANH` em `B … V={…}` sem aviso? satura sem `NaN` para
  argumentos grandes (|u| > 710, onde `exp` estouraria)?
- Com `vs = 0` (`IF`), registrar o que o Xyce devolve no limiar em AC (o EEVL recusa com
  `AC_BEHAVIORAL_NONDIFFERENTIABLE`; o ngspice devolve a derivada de um ramo).
- Classificar diferenças acima de 1e-9 pela seção 7; não ajustar o exportador sem revisão.

### 3.13 Bloco Delay — `lag1`, `pade1`, `pade2` (P2)

O Delay é um `LAPLACE` comum (`translateLaplaceCard`), então este caso repete o 3.6 com H(s) específicas e referências
fechadas. ngspice-41 **já medido** (`tests/editor-delay-block.test.mjs`, T = 1 ms, degrau `PULSE` com borda de 1 ns,
`reltol = 1e-6`): AC = H(jω) em 1e-9; erro máximo do degrau contra a solução fechada 3,5e-7 (`lag1`), 6,0e-6 (`pade1`) e
5,7e-5 (`pade2`). **Falta o Xyce.** Medir com a realização exportada:

- AC (`.ac dec 20 1 100k`) contra H(jω): módulo 1 nas formas de Padé (passa-tudo), fase −ωT só em baixa frequência.
- Degrau: `lag1` cruza 0,5 em t = T (EEVL: 0,99999657 ms) e é monótono; `pade1` vai a ≈ −1 logo após a borda;
  `pade2` começa em ≈ +1, tem mínimo −0,398715 (analítico) em t = πT/(6√3) e cruza 0,5 três vezes. Registrar o
  primeiro ponto depois da borda (o Xyce grava `t = 0`?), o mínimo e os cruzamentos.
- Seno de 200 Hz com passo máximo 20/10/5 µs, trapezoidal e Euler implícito: estimar a ordem (EEVL: 1,85–1,99 no
  trapezoidal e 0,97–1,00 no Euler implícito, medidos).
- Não usar o `DELAY`/linha de transmissão nativa do Xyce como referência do bloco: é atraso de transporte, outro modelo.

### 3.14 Latch SR e flip-flop D por portas suavizadas (P3)

Os exemplos `logic-sr-latch` e `logic-d-flipflop` (`experiments/circuit-editor/examples.js`; testes em
`tests/logic-latches.test.mjs`) combinam 3.12 e 3.13 com realimentação positiva. **ngspice-41 já medido:** instantes de
cruzamento de 2,5 V iguais aos do EEVL em ≤ 0,0021 tpd no SR (fora da liberação S = R = 1, −0,0168 tpd) e ≤ 0,011 tpd no
flip-flop, com tpd = 1 µs. **Falta o Xyce.** Medir com o netlist exportado (`.nodeset` incluído):

- O Xyce aceita o `.nodeset` e chega ao mesmo estado inicial (Q = 0, Q̄ = 5 V)? Sem `.nodeset`, onde ele para
  (ponto metaestável, um dos estados, falha)? Registrar sem tratar como erro: o circuito tem três pontos de operação.
- Instantes de cruzamento de 2,5 V de `q`, `qb` (SR) e `qm`, `q` (flip-flop) com passo máximo 0,1 µs; diferença em
  fração de tpd. A liberação S = R = 1 (70 µs) é uma corrida decidida por resíduos: registrar qual saída vence e não
  exigir concordância nela além de 3 % de tpd.
- Repetir o SR com `reltol = 1e-2`: o EEVL falha (passo pequeno demais em ~71,8 µs); registrar o comportamento do Xyce.
- Não apresentar o resultado como validação de lógica digital: são aproximações analógicas (sem eventos, sem setup/hold).

### 3.15 Blocos Latch e Flip-flop: instância `X` e `.subckt` gerado (P3)

Os blocos `logic_latch` e `logic_flipflop` (`assets/js/editor/domains/analog-sequential.js`; testes em
`tests/logic-latch-flipflop-blocks.test.mjs`; exemplos `logic-latch-block` e `logic-flipflop-block`) saem como uma linha
`X` e um `.subckt` com as portas de 3.12, os Delay `lag1` de 3.13 e um `.nodeset` **dentro** do subcircuito.
**ngspice-41 já medido** (sete casos: latch SR, latch D, flip-flop D de subida e de descida, JK, T com `q0 = high`,
PRE/CLR): mesmos sentidos de cruzamento e estados finais; instantes a ≤ 0,0102 tpd do EEVL, exceto a corrida após
S = R = 1 (−0,0168 tpd). **Falta o Xyce.** Gerar os netlists com o teste opcional (ou exportar os exemplos) e medir:

- O Xyce aceita `.subckt` com `B … V={…}` e a realização linear do `LAPLACE` dentro, e um `.nodeset` com nós locais
  dentro do `.subckt`? Se não aceitar, registrar a mensagem e repetir com o `.nodeset` levado ao nível superior
  (`V(x1:q)` etc., na sintaxe hierárquica do Xyce); não alterar o exportador antes de documentar.
- Estado inicial com `q0 = low` e `q0 = high` (SR e flip-flop D): Q e Q̄ no ponto de operação.
- Os mesmos sete transientes do teste, passo máximo 0,1 µs: instantes de 50 % de `q` e `qn` em fração de tpd; a
  liberação S = R = 1 é corrida (registrar o vencedor, não exigir concordância além de 3 % de tpd).
- PRE = CLR = 0: o bloco deve dar Q = Q̄ = alto (convenção 74x74; um estágio OR extra, PRE em 4·tpd e CLR em 3·tpd quando os dois
  existem). Medido no ngspice-41 com PRE ativo de 120 a 133 µs e CLR de 125 a 131 µs: sentidos e estados iguais, instantes a
  ≤ 0,0105 tpd. Janelas curtas (2 µs) deixam Q̄ no limite de 50 % e os simuladores podem discordar na contagem de cruzamentos:
  use janelas ≥ 5 tpd. Registrar o que o Xyce faz.
- PRE/CLR: com `pre`/`clr` = high no `.nodeset`, o EEVL e o ngspice chegam ao estado de `q0`; sem eles, os dois caíram
  no ponto metaestável Q = Q̄ = 2,5 V (medido). Registrar o que o Xyce faz nos dois casos.
- LTspice e PSpice continuam `dialect-unverified`: se forem executados, verificar primeiro se aceitam `.nodeset` dentro
  de `.subckt`.

## 4. Critérios de aprovação

- **OP e DC:** `|Δ| ≤ 1e-12 + 1e-9·|v|`; abra exceção documentada só com causa conhecida.
- **AC:** magnitude relativa ≤ 1e-9 e fase ≤ 1e-6° em casos analíticos; contra o simulador, explique diferenças acima disso.
- **Transiente:** erro contra o analítico dentro do esperado para a ordem do método, mostrando a convergência
  (ordem ≈ 2 no trapezoidal, ≈ 1 no Euler implícito); entre simuladores, compare com o mesmo passo máximo.
- Divergência de **domínio** (erro × 1e32 × NaN) não é "falha numérica": registre como divergência documentada.

## 5. Formato do relatório

Um diretório por rodada (por exemplo `artifacts/spice-cross-check-<data>/`, **não** commitar sem o dono), contendo:

- `environment.json` (seção 1) e os SHA-256 dos netlists.
- `cases/<id>/eevl.cir`, `ngspice.cir`, `xyce.cir`, as saídas brutas e `stdout.log`/`stderr.log`.
- `results.json` (por caso: valores EEVL, ngspice, Xyce, erros absoluto/relativo, tolerância usada, veredito).
- `results.md` (tabelas resumo por seção 3.x; achados no topo).
- `findings.md`: lista numerada de divergências, cada uma com: caso, valores, simulador(es), **classificação** (seção 7),
  hipótese de causa e o que seria preciso decidir.

## 6. O que NÃO fazer

- Não declarar "compatível com Xyce" ou "validado no Xyce" com base em poucos casos: diga **quais construções e
  quais pontos** foram medidos.
- Não usar o LTspice/PSpice como se tivessem sido testados; os avisos `dialect-unverified` dessas colunas ficam.
- Não alterar `assets/js/` para acomodar um simulador; propor a mudança no `findings.md`.
- Não usar valores de benchmark de outras máquinas como evidência numérica de erro (tempo não vale; só correção).

## 7. Classificação de divergências

1. **Bug do EEVL** (motor, parser, bloco): o EEVL contradiz a referência analítica.
2. **Bug do exportador** (`netlist-dialect.js`): o texto traduzido não reproduz o valor do EEVL na construção em que
   deveria (inclui aviso ausente ou espúrio).
3. **Divergência deliberada ou documentada**: já descrita em SPICE-DIALECTS.md (domínio, associatividade de `^`,
   `pwl` que extrapola, 1e32 na divisão por zero, arredondamento de literais).
4. **Característica do simulador**: comportamento do ngspice/Xyce que não depende de nós (convergência, passo,
   `UIC`, extrapolação de tabela).
5. **Inconclusivo**: sem referência analítica nem documentação; descreva o experimento que decidiria.

## 8. Onde registrar o resultado

- Medidas verificadas → nova seção em [VALIDATION.md](../VALIDATION.md) ("Xyce: expressões comportamentais") com
  ambiente, tolerâncias e **somente números medidos**.
- Colunas da tabela de [SPICE-DIALECTS.md](../SPICE-DIALECTS.md): proponha alterações ("D"/"?" → "V" com valor
  medido, versão do simulador), sem aplicar sem revisão do dono.
- O exportador `xyce` mantém o aviso `dialect-unverified` até que os casos 3.1, 3.2, 3.6 e 3.11 passem.

## 9. Ordem sugerida de execução

1. 3.2 (microtestes) e 3.1 (blocos em OP) no Xyce: define o que o exportador acerta e erra.
2. 3.6 (`LAPLACE` realizado) e 3.11 (exportação ponta a ponta).
3. 3.7 (condições iniciais) — alimenta o desenho do `y0`.
4. 3.3, 3.4 e 3.10 (convergência, DC e regressão dos benchmarks).
5. 3.5 (AC; o EEVL já linearizou as fontes comportamentais no ponto de operação); 3.12 e 3.13 junto com 3.5 e 3.6; 3.8, 3.9, 3.14 e
   3.15 por último.
