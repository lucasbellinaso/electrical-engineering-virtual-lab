# Dialetos SPICE das expressões comportamentais

Auditoria das construções que o EEVL Spice emite nos cartões `E<nome> <out> <ref> VALUE={expr}` dos blocos Math
functions e Logic ([block-expressions.js](../assets/js/circuits/block-expressions.js), parser em
[behavioral-expression.js](../assets/js/circuits/behavioral-expression.js)) e do exportador
[netlist-dialect.js](../assets/js/circuits/netlist-dialect.js). Regras de portabilidade:
[SHARED-COMPONENTS.md §5](SHARED-COMPONENTS.md#5-compatibilidade-spice-e-portabilidade). Critérios de evidência:
[VALIDATION.md](VALIDATION.md).

Este documento não declara compatibilidade geral com nenhum simulador. O **ngspice-41** tem a matriz registrada abaixo;
o **XyceNF 7.10.0** foi executado em uma seleção limitada de sondas e casos (10/12/2026). Os valores e limites estão
no [relatório da rodada](validation/benchmarks/spice-expression-cross-check-20261210.md). Na rodada histórica de 10/12,
LTspice e PSpice não foram executados. A [validação posterior com LTspice 26.2.1.3](validation/ltspice-behavioral.md)
cobre um conjunto limitado de fontes B e exportação G; não verifica todas as expressões desta tabela.

## Legenda e ambiente

- **V** — verificado por execução; a versão e o escopo medido estão anotados na célula ou no relatório ligado.
- **D** — consta da documentação do fabricante conforme conhecida pelo autor desta auditoria; **não verificado por execução**.
  Nenhum manual foi baixado nesta etapa (sem acesso aos sites dos fabricantes neste ambiente); confira a versão do alvo.
- **?** — incerto: a documentação conhecida não é conclusiva ou a lembrança do autor não é confiável. Tratar como não suportado.
- **✗** — não suportado (com V: o ngspice recusou ou deu outro resultado; com D: ausente da documentação conhecida).

Ambiente da verificação (10/12/2026): ngspice-41 do pacote conda-forge `ngspice-exe-41-hb224a76_0.conda`
(sha256 `3c2044bb24aa0da66b22d2555945c81458090b5802dcd217d8504200e531c941`; binário `bin/ngspice` sha256
`e2133d4de15ef869bff834740afd4a6167b792441278875048c7258423533759`), Linux x86_64 (Ubuntu 24.04), modo `-b`, sem
`spinit` (portanto sem os code models XSPICE) e sem modo de compatibilidade (`ngbehavior` não definido), exceto onde
indicado. Cada construção foi testada num cartão `B1 o 0 V=<expr>` com `V1 a 0 2`, `V2 b 0 -0.5` e `V3 z 0 0`.
LTspice e PSpice (Windows, proprietários) não foram executados nessa rodada; o HSPICE é comercial. Para as sondas de Xyce, consulte
o relatório da rodada indicado acima.

## Construções

| Construção | EEVL (parser) | ngspice-41 | LTspice | PSpice | Xyce |
|---|---|---|---|---|---|
| Cartão `E n+ n- VALUE={expr}` | sim | V (aceito, inclusive com ternário) | ? | D | D |
| Cartão `B n+ n- V=expr` | não | V | D | ✗ (D: usa E/G VALUE) | D (`V={expr}`) |
| Comentário `*` na 1ª coluna (inclui `* @block`) | sim | V | D | D | D |
| Comentário em linha `;` / `$` | não | V (`;` e `$`) | D (`;`) | D (`;`) | D (`;`) |
| `if(c,a,b)` | sim (c ≠ 0) | ✗ (`no such function 'if'`) | D (verdadeiro se c > 0,5) | D (`IF`, c booleano) | V (`IF(-0.3,1,0)` = 1; sonda constante) |
| Ternário `c ? a : b` | não | V (verdadeiro se c ≠ 0: `-1 ? 3 : 4` = 3, `0.3 ? 3 : 4` = 3) | ? | ✗ | ? |
| `limit(x,lo,hi)` | sim (mediana de três) | ✗ resultado inesperado: `limit(v(a),0,1)` = 0 com v(a) = 2 | D (valor intermediário) | D (`LIMIT`) | V (`LIMIT(-2,-1,1)` = −1; sonda constante) |
| `min(x,y)`, `max(x,y)` | sim | V | D | D | D |
| `TABLE(x,x1,y1,…)` (função) | sim (extremos mantidos) | ✗ (`no such function 'table'`) | D (`table`; extrapolação não documentada) | D (`TABLE`) | V (`TABLE(0.5,-1,0,0,1,1,2)` = 1,5) |
| `pwl(x,x1,y1,…)` (função da fonte B) | não | V, **extrapola linearmente**: `pwl(-3,0,0,1,10)` = −30 | ? | ✗ | ? |
| Cartão `E … TABLE {expr} = (x,y) …` | não | ✗ nesta instalação: exige o code model XSPICE (`xfer`), ausente sem `spinit` | D | D | D |
| Cartão `E … LAPLACE {v(a[,b])} = {H(s)}` | sim ([fonte dinâmica](LINEAR-SPICE.md#fonte-dinâmica-laplace)) | ✗ (`E … LAPLACE {v(a)} = {1/(1+s)}`: erro de expressão, também com os code models carregados); o exportador emite a realização linear (V) | D (`E n+ n- a b Laplace=H(s)`) | D (`E … LAPLACE {V(a)} = {H(s)}`) | ✗ cartão nativo recusado; realização exportada verificada parcialmente (ver relatório) |
| `x^y` | sim (`Math.pow`; base < 0 só com expoente inteiro) | V **= \|x\|^y** sem modo de compatibilidade: `(-2)^3` = 8; `-8` com `ngbehavior=lt` e `hs`; 8 com `ps` | ✗ (`^` é XOR; D) | ? | ? |
| `x**y` | sim (= `^`) | V (`2**3` = 8) | D (parte real) | D | D |
| `pow(x,y)` | não | V **= \|x\|^y** (`pow(-2,3)` = 8, `pow(-4,0.5)` = 2); −8 com `ngbehavior=lt` | D | ? | D |
| `pwr(x,y)` | sim (= \|x\|^y) | V **= sgn(x)·\|x\|^y** em todos os modos medidos (`pwr(-2,2)` = −4) | D (\|x\|^y) | D (\|x\|^y) | V (sonda exportada selecionada; ver relatório) |
| `pwrs(x,y)` | não | ✗ | D | D | D |
| Associatividade de `^` | à direita (`2^3^2` = 512) | V à esquerda (`2^3^2` = 64) | ? | ? | ? |
| `-2^2` | −4 | V −4 | ? | ? | ? |
| `&`, `\|` | sim (lógicos, resultado 1/0) | ✗ (`unknown parameter (&)`) | D (com limiar 0,5) | D (só dentro de `IF`) | D |
| `&&`, `\|\|` | não | V (1/0; `0.3 && 2` = 1) | ? | ✗ | ? |
| `!x` | sim (1 se x = 0) | V (`!0.3` = 0, `!(-1)` = 0) | D (limiar 0,5) | ✗ (`~`) | ? (`~` D) |
| `~x` | não | ✗ | ✗ | D | V (`~0` = 1; `~0.3` = 0) |
| `==`, `!=` | sim (também `=`) | V | ? (não documentados; o exportador reescreve) | D | D |
| `>`, `<`, `>=`, `<=` como número | sim (1/0) | V (`(v(a)>1)+(v(b)<0)` = 2) | D | ✗ (só em `IF`) | ? |
| `ln(x)` | sim | V | D | ✗ (`LOG` é ln) | V (`LN(2)` = ln(2)) |
| `log(x)` | não | V (= ln: `log(2)` = 0,6931) | D (= ln) | D (= ln) | V (= log10; `LOG(2)` = 0,3010299956639812) |
| `log10(x)` | sim | V | D | D | V (`LOG10(100)` = 2) |
| `atan2(y,x)` | sim | ✗ (`no such function`) | D | D | D |
| `sqrt`, `exp`, `sin`, `cos`, `tan`, `atan`, `sinh`, `cosh`, `tanh` | sim | V | D | D | V parcial (`SQRT(-4)` = 0; fora do domínio válido) |
| `asin`, `acos` | sim | V | D | ? | V parcial (`ASIN(1.5)` = π/2; `ACOS(1.5)` = 0) |
| `abs(x)` | sim | V | D | D | D |
| `sgn(x)` | sim (`sgn(0)` = 0) | V (`sgn(0)` = 0) | D | D | V (`SGN(0)` = 0) |
| `sign(x)` | não | ✗ | ? | ? | D (`SIGN(x,y)`, outra aridade) |
| `u(x)` (degrau) | não | V (`u(1)` = 1) | D | ✗ (`STP`) | D (`STP`) |
| `v(a,b)`, nós `n-1`, `n.1`, `x:1`, `a$b`, `n+1`, caixa | sim | V | D | D | D |
| `TEMP` | sim (opção `temperatureC`, padrão 27) | ✗ `temp`; V `temper` = 27 | D (`temp`) | D (`TEMP`) | V (`TEMP` = 27 padrão; 85 com `.OPTIONS DEVICE TEMP=85`; `.TEMP` ignorado) |
| `pi` | não (literal) | V (`pi/2` com precisão total) | ? | ? | D |
| Sufixos SPICE (`1meg`, `2m`) | sim | V | D | D | V (`1meg + 2m + 1u` preserva escalas) |
| Literais com mais de 11 algarismos significativos | exatos | V **arredondados a 11 algarismos** na fonte B (`1.2345678901234567` → `1.2345678901`) | ? | ? | V (literal de 17 algarismos preservado na sonda) |
| Divisão por zero | erro (RangeError) | V devolve 1e32 sem erro | ? | ? | V devolve 1e50, sem erro fatal |
| `sqrt(-4)`, `ln(-1)` | erro | V erro (`out of range`) | ? | ? | V devolve 0, sem erro fatal |

HSPICE e o dialeto SPICE3 não têm exportador. Pelo que o autor conhece (D, não verificado): o SPICE3f5 aceita na fonte
B apenas aritmética, `^` e funções elementares (sem comparações nem condicionais), e o HSPICE usa `E … VOL='expr'` com
ternário, `&&`, `||`, `pow`, `pwr`, `log` natural e `log10`. Uma futura exportação deve partir de execução real.

## O que o exportador emite

No LTspice, o exportador também converte `G<nome> n+ n- VALUE={expr}` para
`B<nome> n+ n- I=expr`, preservando os terminais e a convenção de corrente de
`n+` para `n-`. Em outros dialetos o cartão G continua copiado com aviso. A
conversão é recusada se houver sondas `I(G...)`, `P(G...)` ou `@G...[...]` ao
nome original, pois o cartão passaria a se chamar B; colisões entre nomes gerados
também impedem a exportação. O aviso geral de dialeto não verificado permanece:
testes pontuais de fontes B não validam todas as traduções de expressões.

`translateExpression(expr, dialeto)`, `translateCard(cartão, dialeto)` e `translateNetlist(texto, dialeto)`
([API](API.md#exportação-por-dialeto-spice-netlist-dialectjs)). Toda subexpressão sai entre parênteses (a
associatividade de `^` difere). `eevl` devolve o texto original.

| EEVL | ngspice (V) | LTspice (não verificado) | PSpice (não verificado) | Xyce (não verificado) |
|---|---|---|---|---|
| cartão | `B<nome> n+ n- V=expr` | `B<nome> n+ n- V=expr` | `E<nome> n+ n- VALUE={expr}` | `B<nome> n+ n- V={expr}` |
| `if(c,a,b)` | `(c ? a : b)` | `if(c,a,b)` | `IF(c,a,b)` | `IF(c,a,b)` |
| condição numérica `c` | `c` (mesma regra c ≠ 0) | `((c>0)\|(c<0))` | `(c!=0)` | `(c!=0)` |
| comparação usada como número | nativa | nativa | `IF(b,1,0)` | `IF(b,1,0)` |
| `&` `\|` `!` | `&&` `\|\|` `!` | `&` `\|` `!` | `&` `\|` `~` | `&` `\|` `~` |
| `a==b`, `a!=b` | `==`, `!=` | `((a>=b)&(a<=b))`, `((a>b)\|(a<b))` | `==`, `!=` | `==`, `!=` |
| `pwr(x,y)` | `pow(abs(x),y)` | `pwr(abs(x),y)` | `PWR(ABS(x),y)` | `PWR(ABS(x),y)` |
| `x^n`, n constante par | `pow(abs(x),n)` | `pwr(abs(x),n)` | `PWR(ABS(x),n)` | `PWR(ABS(x),n)` |
| `x^n`, n constante ímpar | `(sgn(x)*pow(abs(x),n))` | idem com `pwr` | idem com `PWR` | idem com `PWR` |
| `x^y`, outros casos | `pow(abs(x),y)` + aviso | idem | idem | idem |
| `limit(x,lo,hi)`, limites constantes | `min(max(x,min(lo,hi)),max(lo,hi))` (valores) | idem | `MIN(MAX(…))` | `MIN(MAX(…))` |
| `limit` com limites variáveis | `max(min(x,lo),min(max(x,lo),hi))` (mediana) | idem | idem | idem |
| `TABLE(x,…)` | `pwl(min(max(x,x1),xn),…)` | `table(min(max(x,x1),xn),…)` | `TABLE(MIN(MAX(…)),…)` | idem |
| `atan2(y,x)` | ternários com `atan(y/x)` e `pi` (info) | `atan2` | `ATAN2` | `ATAN2` |
| `ln` | `ln` | `ln` | `LOG` | `LN` |
| `TEMP` | `temper` | `temp` | `TEMP` | `TEMP` |

Ordenadas de `TABLE` dependentes de tensão são exportadas apenas para LTspice; os demais dialetos geram diagnóstico de erro até haver equivalência verificada.

O valor absoluto torna a potência independente do modo de compatibilidade do ngspice (medido: `pow`, `^` e `pwr`
mudam de sinal conforme `ngbehavior`). O pinçamento `min(max(…))` antes de `pwl`/`table` reproduz a retenção dos
extremos do EEVL (o `pwl` do ngspice extrapola) e não depende do comportamento não documentado dos demais.

### Fonte `LAPLACE`

`translateLaplaceCard(cartão, dialeto, {taken, initialStates})` (chamada por `translateNetlist`). H(s) é reescrita em forma canônica
(denominador mônico, potências como produtos `s*s`, coeficientes negativos entre parênteses), cuja equivalência com a
original o teste confere coeficiente a coeficiente.

| EEVL | ngspice (V) | LTspice (não verificado) | PSpice (não verificado) | Xyce (não verificado) |
| --- | --- | --- | --- | --- |
| `E<n> p q LAPLACE {v(a[,b])} = {H}` | comentário `* EEVL LAPLACE …` com H(s) + realização linear (capacitores, fontes `G` e resistor de soma; nós internos `__eevl_lap_<n>_…`) | `E<n> p q a b Laplace=H` | `E<n> p q LAPLACE {V(a[,b])} = {H}` | realização linear, como no ngspice |

A realização é a mesma que o EEVL simula ([LINEAR-SPICE.md](LINEAR-SPICE.md#fonte-dinâmica-laplace)). Os nomes gerados
não colidem com nenhum token da netlist. Diagnósticos: `info` `laplace-canonical` (LTspice/PSpice) ou
`laplace-realized` (ngspice/Xyce); `warning` `laplace-dc-singular` (polo na origem: no `.op` a matriz é singular, como
no EEVL); `warning` `dialect-unverified` (LTspice/PSpice/Xyce); `error` quando o cartão é inválido (mantido como está).

**Condição inicial de estado** (`.ic V(__eevl_lap_<n>_x<i>)=v`; é o que o bloco Integrator escreve para a saída inicial
`y0`, [LINEAR-SPICE.md](LINEAR-SPICE.md#fonte-dinâmica-laplace)). `translateNetlist` lê esses valores do `.ic` (as
diretivas que só citam nós — `.ic`, `.nodeset`, `.meas`, `.print`, `.save`, `.plot`, `.probe`, `.four` — não contam como
nomes ocupados, para a realização manter o nome citado):

- **ngspice e Xyce:** o `.ic` é copiado e o capacitor de estado recebe `IC=v` (`info` `laplace-initial-state`). Sem UIC,
  o `.ic` prende o nó no ponto de operação; com UIC, valem o `IC=` e o `.ic` (iguais). Medido no ngspice-41 (abaixo).
  No XyceNF 7.10.0, o valor do estado em `t=0` foi confirmado, mas a primeira amostra da saída comportamental foi zero
  sob UIC, assim como numa fonte controlada simples; veja [relatório](validation/benchmarks/spice-expression-cross-check-20261210.md).
- **LTspice e PSpice:** o `LAPLACE` nativo não tem nó de estado e não se sabe se aceita condição inicial; a entrada sai do
  `.ic` (as demais ficam), vira o comentário `* EEVL: V(__eevl_lap_e1_x1)=v (initial state of LAPLACE source E1;
  Integrator: output at t = 0) not translated to …` e gera `warning` `laplace-initial-state`, além do
  `dialect-unverified`. O transiente nesses simuladores parte da condição inicial deles, não de y0 (sem equivalência).

Semântica medida no ngspice-41 (10/12/2026) com a realização exportada do integrador 1/s, y0 = −0,75 V, entrada
`SIN(0 1 1k)` ou `DC 1`, `.options reltol=1e-6`, `tran 1u 3m 0 1u [uic]`, comparada com y0 + ∫u fechado:

| Forma | sem UIC | com UIC |
| --- | --- | --- |
| `.ic V(x1)=y0` (com ou sem `IC=`) | y(0) = y0; erro máx. 1,05e-9 (seno, 3,3e-6 da escala 1/ω) e 9,9e-14 (degrau) | erro máx. 1,03e-9 (seno) e 4,3e-13 (degrau) |
| só `IC=y0` no capacitor | **ignorado** (como no SPICE): ponto de operação singular (avisos de matriz singular, gmin e source stepping falham) e o "transient op" do ngspice devolve um valor arbitrário — y(0) = 0 (seno) e 1,0e-5 V (degrau); erro 0,75 | erro máx. 1,03e-9 (seno) e 4,3e-13 (degrau) |
| `.op` (com `.ic`) | o `.ic` não afeta o `.op`: avisos de matriz singular e o mesmo valor do "transient op" (v(out) = 0 com seno em t = 0, 1,0e-5 V com `DC 1`) | — |

Com UIC o `wrdata` do ngspice começa no primeiro passo (t = 10 ns), sem linha em t = 0. O EEVL não inventa o valor do
`.op` singular: recusa com `LAPLACE_DC_SINGULAR`.

O ngspice tem o code model XSPICE `s_xfer` (`A… %v(a) %v(o) model` com `.model … s_xfer`), usado nos testes como
referência independente. O exportador não o emite: exige os code models carregados (`spinit`), o transiente dele é de
primeira ordem (erro relativo 1,15e-3 com passo de 1 µs, medido) e no `.op` ele devolve a condição inicial do
integrador, não H(0). Detalhes em [validation/laplace-source.md](validation/laplace-source.md).

### Portas suavizadas e bloco Delay

- **Portas e Comparator com `vs > 0`:** a expressão só usa `tanh`, `+`, `-`, `*`, `/` e `v()`, sem `if`, `&` ou `|`; sai
  como `tanh(…)` no ngspice e no LTspice e `TANH(…)` no PSpice e no Xyce, sem diagnóstico além do `dialect-unverified`
  dos não verificados. Verificado só no ngspice-41 (ponto de operação e AC, `tests/logic-smooth.test.mjs`). Com
  `vs = 0` a tradução é a de sempre (`if`/`IF`).
- **Delay (`math_delay`):** é um cartão `LAPLACE` comum e passa por `translateLaplaceCard` (realização linear no
  ngspice/Xyce, `Laplace=`/`LAPLACE` nativo no LTspice/PSpice). As formas `pade1`/`pade2` têm numerador com zeros no
  semiplano direito; a realização é a mesma de qualquer H(s) própria. O `delay` nativo do Xyce/LTspice (atraso de
  transporte) **não** é emitido: não é equivalente às aproximações racionais que o EEVL simula. Verificado no
  ngspice-41 (`tests/editor-delay-block.test.mjs`).

### Blocos Latch e Flip-flop (`.subckt` gerado)

- O bloco sai como uma instância `X<nome> <nós> EEVL_<TIPO>_<hash>` e a definição `.subckt … .ends` gerada (uma por
  conjunto de parâmetros). `translateNetlist` é por linha: os cartões `E … VALUE` e `E … LAPLACE` de dentro do
  subcircuito são traduzidos como os de fora (fonte `B` e realização linear no ngspice/Xyce); `.subckt`, `.ends`, a linha
  `X` e o `.nodeset` interno são copiados (`verbatim-lines`), com as linhas `* @block`.
- **`.nodeset` dentro de `.subckt`:** o ngspice-41 aceita e aplica com os nós do subcircuito (verificado por execução:
  nos sete casos abaixo o estado inicial e as comutações coincidem com os do EEVL; sem o `pre`/`clr` = high no
  `.nodeset`, o flip-flop com PRE/CLR caiu no ponto metaestável Q = Q̄ = 2,5 V nos dois motores). Semântica: nós presos numa passagem preliminar
  do ponto de operação e depois soltos; no EEVL o `.nodeset` é o primeiro iterado do Newton. Em ambos é só ponto de
  partida: entradas que forçam um estado em t = 0 vencem.
- Verificado só no ngspice-41 (`tests/logic-latch-flipflop-blocks.test.mjs`, teste opcional `NGSPICE`: latch SR, latch D,
  flip-flop D de subida e de descida, JK, T, PRE/CLR). Xyce, LTspice e PSpice: `dialect-unverified`; não se sabe se
  aceitam `.nodeset` dentro de `.subckt` (a verificar; casos no roteiro de validação cruzada).

## Diagnósticos

`error` — sem tradução segura (expressão inválida, função sem equivalente, tabela inválida, texto traduzido acima de
32 768 caracteres, colisão do nome `B…` com outro elemento, linha de continuação após o cartão); o cartão original é
mantido e `ok` = false. `warning` — `dialect-unverified` (todo LTspice/PSpice/Xyce), `power-sign` e `power-domain`
(base possivelmente negativa), `literal-precision` (ngspice: mais de 11 algarismos), `function-unconfirmed` (PSpice
`ASIN`/`ACOS`), `not-translated` (cartões comportamentais em formas não traduzidas copiados como estão). `info` — `rewritten-atan2`,
`temperature-variable`, `parameter-folded`, `verbatim-lines` (demais cartões copiados sem verificação contra o dialeto).

## Divergências conhecidas (deliberadas ou inevitáveis)

- **Domínio**: o EEVL lança erro em divisão por zero, raiz/logaritmo fora do domínio e resultado não finito. O
  ngspice-41 devolve 1e32 na divisão por zero e erra em `sqrt`/`ln` negativos (medido). `atan2(0,0)` (erro no EEVL)
  vira 0 na reescrita para o ngspice. `x^y` com base negativa e expoente não inteiro: erro no EEVL, \|x\|^y no alvo
  (aviso `power-domain`).
- **Curto-circuito**: o EEVL não avalia o operando direito de `&`/`|` nem o ramo não escolhido de `if`; o alvo pode
  avaliar e, então, acusar um erro de domínio que o EEVL não acusaria.
- **Igualdade exata**: no ngspice-41, `V1 a 0 0.3` resolve para 0,30000000000000004 (medido); comparações `==`, `!=` e
  condições numéricas exatamente no limiar dependem do último bit da tensão do nó.
- **Precisão de literais**: arredondados a 11 algarismos na fonte B do ngspice-41 (aviso `literal-precision`).
- **Derivadas**: nas fronteiras de `min`/`max`/`if` a derivada usada pelo Newton pode diferir entre os motores; os
  valores coincidem.
- **Nomes de nó** saem em minúsculas (SPICE não diferencia caixa; verificado no ngspice).
- **Importação**: não há caminho ngspice→EEVL; o parser do EEVL não aceita `?:`, `&&` nem `pwl`.

## Validação por execução

`tests/netlist-dialect.test.mjs` (teste opcional, ignorado sem binário; defina `NGSPICE=/caminho/ngspice`) simula
cada bloco (Gain, Sum, Product, Divide e Divide com clamp, Min, Max, as 16 Math Function, Limiter, Table, Comparator,
NOT, AND, NAND, OR, NOR, XOR, XNOR, XOR de 16 entradas) e expressões avulsas (potências par/ímpar, `pwr`, `limit`
variável, condições numéricas, `==`, `v(a,b)`, `TEMP`) em 6 pontos de entrada, no EEVL (`solveNonlinearDC`,
reltol/vntol 1e-12) e no ngspice (netlist produzida por `translateNetlist`, com as linhas `* @block`). Resultado e
tolerâncias em [VALIDATION.md](VALIDATION.md#exportação-para-o-ngspice).

`tests/laplace-dialect.test.mjs` (mesmo binário opcional) exporta integrador, derivador filtrado e uma H(s) de
segunda ordem para o ngspice e compara AC (erro relativo < 1e-9) e transiente com entrada senoidal (≤ 1e-4 da escala)
com o EEVL; resultados em [validation/laplace-source.md](validation/laplace-source.md). O mesmo arquivo exporta o
integrador com saída inicial y0 (`.ic` + `IC=`) e confere no ngspice, contra y0 + ∫u, o `.ic` com e sem UIC e o `IC=` com
UIC (≤ 1e-4 da escala), além de que o `IC=` sem UIC é ignorado.

`tests/behavioral-ac.test.mjs` (mesmo binário opcional, variável `NGSPICE`) exporta para o ngspice, como fontes B, os blocos
Gain, Product (2 e 3 entradas) e Math Function (`sqrt exp sin cos ln log10 tanh atan sinh atan2`) em três pontos de operação,
mais um laço com `tanh` que sensa a própria saída, e compara o AC de pequenos sinais (parte real e imaginária, módulo e
fase) com o EEVL; números em [VALIDATION.md](VALIDATION.md). Nos limiares (`LIMIT`, `MIN`/`MAX`, `ABS`, comparações) o
EEVL recusa o AC (`AC_BEHAVIORAL_NONDIFFERENTIABLE`) e o ngspice devolve a derivada de um dos ramos: divergência
deliberada, ver [NONLINEAR-DC.md](NONLINEAR-DC.md#ac-de-fontes-comportamentais).

`tests/logic-smooth.test.mjs`, `tests/editor-delay-block.test.mjs` e `tests/logic-latches.test.mjs` (mesmo binário
opcional) exportam portas suavizadas (ponto de operação e AC), os três Delay (AC e degrau em transiente) e os exemplos
de latch SR e flip-flop D (instantes de comutação em transiente); números em [VALIDATION.md](VALIDATION.md).

`tests/logic-latch-flipflop-blocks.test.mjs` (mesmo binário opcional) exporta os blocos Latch e Flip-flop (instância `X` e
`.subckt` gerado) e compara os instantes e sentidos de comutação e o estado final com o EEVL; números em
[VALIDATION.md](VALIDATION.md).

## Pendências

- Ampliar a comparação LTspice além dos casos parciais medidos e executar PSpice; ampliar a cobertura Xyce além das sondas selecionadas (até lá, toda exportação para esses
  dialetos mantém o aviso `dialect-unverified`). Resultados parciais de Xyce: [relatório](validation/benchmarks/spice-expression-cross-check-20261210.md).
  Roteiro: [validation/spice-cross-check-plan.md](validation/spice-cross-check-plan.md).
- Opção de exportação por dialeto no editor (cópia/salvamento da netlist): não incluída; a API está pronta.
- Comparação em transiente das expressões comportamentais (o AC de Gain, Product e Math Function já é comparado; a fonte
  `LAPLACE` exportada já é comparada em AC e transiente); AC dos demais blocos; HSPICE/SPICE3; cartões `G … VALUE` nos dialetos além do LTspice.
