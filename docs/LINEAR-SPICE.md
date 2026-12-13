# Fundação linear de netlists — subconjunto MIT

Integração de 04/12/2026, sobre a biblioteca [CSC](SPARSE-LINEAR.md). Não é um
simulador SPICE completo. O módulo compartilhado em `assets/js/circuits/` aceita
netlists numéricas R/C/L/V/I, monta G/C/b e resolve o ponto DC. Não depende de
aplicativo, DOM, editor ou diagramas; o primeiro consumidor é a validação de
integração. [Plano](ANALOG-SPICE-PLAN.md), [arquitetura](../ARCHITECTURE.md),
[critérios de auditoria](REUSE-AUDIT.md).

## Auditoria SPICE-LIN-001 e decisão

Mesmo upstream fixado: `spicets/spice-ts`, revisão
`21159f75ea841530c8cdcaf64e5a98a844d79d47`. Dez fontes adicionais, originais e
imutáveis, com licença MIT, SHA-256, blob Git e imports por arquivo em
[FOUNDATION.json](../assets/vendor/spice-ts/solver/FOUNDATION.json). A evidência
é a licença raiz e manifest do core fixados, ausência de licença alternativa
nos ancestrais relevantes e de aviso distinto nos arquivos selecionados.
Os bytes foram verificados contra os blobs da árvore upstream não truncada.

| Fontes upstream | Uso |
|---|---|
| `mna/assembler.ts` | Assembly esparso e união estrutural de G/C; sem usar seu solver privado |
| `devices/resistor.ts` | Estampa resistiva; parâmetros térmicos/instância não são expostos neste adaptador |
| `devices/capacitor.ts`, `inductor.ts` | Estampas estática/dinâmica de C e L |
| `parser/tokenizer.ts`, `end-of-line-comment.ts` | Tokenização, continuação, comentários e literais numéricos SPICE |
| `parser/controlled-source.ts`, `controlled-table.ts`, `spice2poly.ts` | Fechamento obrigatório do tokenizer; fontes controladas não são habilitadas |
| `parser/micro-sign.ts` | Tradução original de U+00B5 `µ` para `u` |

`devices/device.ts`, já preservado no snapshot anterior, agora também gera JS.
São onze JS adicionais, mantendo os sete JS e o UPSTREAM.json do solver anterior
byte a byte. O novo manifest referencia o hash do anterior. Não se reimplementou
LU/AMD nem se copiou outro solver: a resolução usa `core/sparse.js` já integrado.
O fechamento não usa pacotes npm em runtime, backend ou arquivos do usuário.

Limites legais/técnicos encontrados, registrados também no lock:

- `parser/index.ts` importa `circuit.ts`, que importa BSIM4/ECL. Esses módulos
  completos não foram copiados. O adaptador limitado organiza as cartas
  elegíveis com o tokenizer original; não afirma compatibilidade com o parser
  completo nem implementa `.model`, subcircuitos ou expressões.
- As classes upstream de fontes V/I importam `transient-noise.ts`, cujo próprio
  cabeçalho declara portes de vários arquivos ngspice. A auditoria específica
  desse porte permanece pendente; a licença MIT raiz, sozinha, não foi usada
  para declarar esse fechamento elegível. Nada desse módulo foi incorporado.
- Para fontes DC, as estampas V/I do modelo nodal EEVL foram extraídas para
  `circuits/dc-sources.js`, consumido pelos dois modelos. Isso evita duplicar
  a implementação existente ou importar ruído para resolver uma fonte constante.
- `linear-stamp.ts`/`companion.ts` e os dispositivos não lineares não fazem
  parte deste fechamento; a integração de transientes/AC/NR continua separada.

Equivalentes internos inspecionados: a análise nodal existente resolve R/V/I com
arrays densos e contratos próprios, incluindo G/B separados e termos simbólicos;
os modelos RC/RL/RLC existentes integram plantas predefinidas. Não foram
substituídos por um segundo aplicativo. A nova capacidade é assembly G/C para
netlist textual e uma fundação reutilizável; as fontes DC foram compartilhadas
gradualmente e o solver denso do aplicativo foi preservado. O benchmark abaixo
também mostra por que não se migrou indiscriminadamente o caso pequeno.

## API, gramática e limites

`parseLinearNetlist(text,{firstLineIsTitle=true})` retorna `{nodes,components}`.
Nomes de nós são normalizados para minúsculas; IDs de dispositivos conservam
apresentação e são únicos sem distinguir maiúsculas. Referência é somente `0`;
`gnd` não é alias neste recorte. Identificadores ASCII têm até 64 caracteres.

Primeira linha é título por padrão, como uma netlist SPICE; para texto que começa
com dispositivo passe `firstLineIsTitle:false`. Formas aceitas:

```
Rname positive negative value
Cname positive negative value
Lname positive negative value
Vname positive negative [DC] value [AC mag [phaseDeg]]
Iname positive negative [DC] value [AC mag [phaseDeg]]
.ac dec|oct|lin points fstart fstop
.op
.end
```

Literais são os do tokenizer upstream: por exemplo `1k`, `1MEG`, `1m`, `1u`,
`2µ`, `1e-6`; `M` e `m` significam milli, mega é `MEG`. Sufixos de unidades
alfabéticas seguem as regras do tokenizer, não uma interpretação localizada.
Vírgula decimal não é aceita. A letra grega mu U+03BC `μ` é rejeitada neste
adaptador, evitando que seja confundida com o micro sign U+00B5 `µ`.
Comentários e continuação `+` reutilizam o tokenizer. Cartas depois de `.end`
são rejeitadas; comentários continuam permitidos.

R/C/L devem ser positivos finitos (e 1/R finito); fontes podem ter sinal e
devem ser finitas. Não há clipping, normalização automática ou regularização.
`LINEAR_NETLIST_LIMITS`: 65.536 caracteres UTF-16, 2.048 linhas, 2.048 caracteres
por linha, 256 componentes e 128 nós não referência (até 384 incógnitas com
ramos V/L). Não aceita terminais iguais nem IDs duplicados.

`.control`, `.model`, `.ac`, `.tran`, dispositivos
não integrados, formas de onda, parâmetros e expressões são rejeitados. `.include`, `.lib`, `.param`, `.global` e `.subckt` são tratados por um
pré-processador (`netlist-expand.js`) que roda em `runCircuitAnalysis` antes do
parser; o parser linear em si continua sem eles. A
triagem das cartas ocorre **antes** das traduções POLY/TABLE do tokenizer.
Nenhum texto de entrada é executado como JavaScript; não há eval, Function,
shell, fetch de modelos ou acesso ao disco. O formato não implementa a proposta
geral de [LANGUAGE.md](LANGUAGE.md).

`assembleLinearNetlist(text,options)` retorna `{nodes,components,branches,G,C,b}`.
G e C são CSC canônicos e b é Float64Array; todos os buffers retornados são
próprios do resultado. A equação montada é:

$$C\dot{x}+Gx=b,\qquad x=[v_1,\ldots,v_N,i_{V/L,1},\ldots]^T.$$

Incógnitas de ramo seguem a ordem das fontes V e indutores na entrada. SI:
Ω, F, H, V, A e W. O capacitor estampa C nos nós; o indutor estampa −L no
bloco de corrente e sua restrição de tensão em G. A montagem dessa matriz
dinâmica não constitui integração temporal. Não são aceitas condições iniciais.

`solveLinearDC(text,options)` resolve Gx=b via `sparseSolve`: C é aberto e L
é curto no ponto DC. Retorna `nodes:[{name,voltage}]`, componentes com
`voltageDrop/current/power`, `maxKclResidual` em A,
`maxVoltageConstraintResidual` em V, `powerBalanceError` em W e
`system:{G,C,b,solution,branchNames}`. Corrente positiva flui do primeiro
terminal ao segundo; potência positiva é absorvida. O erro de potência é a
soma assinada das potências de todos os componentes. Não é evidência física
experimental nem um critério universal de condicionamento.

Erros: `PARSE_ERROR`, `NETLIST_UNSUPPORTED`, `NETLIST_LIMIT`,
`NONFINITE_SYSTEM`, `NONFINITE_RESULT`; valor inválido de tipo também pode
gerar TypeError. Erros de parse possuem lineNumber quando aplicável. Sistemas
singulares propagam `SINGULAR_MATRIX` e a regra de pivô da API CSC (<1e-18).
O aplicativo nodal anterior preserva seu limiar 1e-12 e `SINGULAR_SYSTEM`.
Antes do solve DC, cada nó deve alcançar `0` através de R/V/L; I e C não
fornecem referência de tensão DC. Laços de fontes ideais/indutores também
geram `SINGULAR_MATRIX`, pois suas correntes não são determinadas unicamente.
Essa checagem é específica de DC; `assembleLinearNetlist` continua aceitando
matrizes que possam ser úteis em análise dinâmica futura.

Na primeira revisão, uma ilha R com valores 1/3/7 Ω podia produzir pivô de
arredondamento acima do piso numérico e ser aceita com tensões zero, apesar de
flutuante. A checagem estrutural passou a rejeitar esse caso antes do solve.
O teste reproduz a ilha, C isolado, caminho somente por I e laços ideais.
As equações G/C, o vendor e o aplicativo anterior não foram alterados por isso.

```js
import {solveLinearDC} from './assets/js/circuits/linear-netlist.js';
const result=solveLinearDC(`Divisor
V1 in 0 DC 10
R1 in out 1k
R2 out 0 1k
.op
.end`); // in=10 V; out=5 V; I(V1)=-5 mA
```

`createLinearCircuitExecution({timeoutMs=30000,maxQueue=2})`, em
`linear-execution.js`, adapta o gerenciador de Workers existente. Use
`lane.submit({netlist,options},{signal})` e `lane.dispose()`. Worker estático
de módulo, somente self; não cria código a partir da netlist. Abort termina
o Worker e não retorna resultado parcial. Filas/prazos/recuperação reutilizam
[WORKER-EXECUTION.md](WORKER-EXECUTION.md), sem outro gerenciador.

## Build, offline e evidências

`node scripts/vendor-spice-foundation.mjs` usa o mesmo TypeScript 5.9.3 fixado,
strict/noEmitOnError, ES2022/NodeNext e as declarações de telemetria já auditadas.
Fontes originais não são adaptadas; `--check` exige igualdade dos JS e dos
manifests e verifica que o solver anterior não mudou. Dependência de build
Apache-2.0, somente no desenvolvimento. O navegador consome JS local estático.

VERSION 1.1.96; o módulo compartilhado de fontes entrou no manifesto do
aplicativo nodal. Os outros módulos em circuits/ são armazenados quando
visitados, sem precache global e sem criar entrada fictícia no catálogo. Um
futuro aplicativo deve declarar/importar sua raiz para o preparo offline; o
gerador já percorre esses ESM vendor. O teste prepara o EEVL Scripts como documento
de suporte e visita o fechamento do núcleo, desliga o servidor e importa em
documento novo, incluindo um Worker novo. Não registra funções na linguagem
do EEVL Scripts nem uma interface de netlist no aplicativo nodal.

Verificações: `tests/linear-netlist.test.mjs` e a regressão nodal existente
cobrem soluções analíticas, todos os presets antigos, RC/RL, sinais de G/C,
KCL/potência, rejeições, singularidades, limites e propriedade dos buffers.
A extração mantém inclusive o sinal de zero no RHS do modelo nodal anterior.
Chromium confirmou CSP/subdiretório, execução em Worker, cancelamento/recuperação,
erro de domínio, benchmark e importação fria offline, quatro checks aprovados.

Medição final em Node 26.13.1 / V8 14.6.202.34-node.40 e Edge 158.0.4370.61,
Windows x64, Core Ultra 7 155H: três circuitos com referências racionais
[já documentadas](validation/nodal-analysis.md). Três relatórios/seis resultados
de candidatos por ambiente; cinco aquecimentos e 30 amostras por candidato.
**360 amostras + 60 aquecimentos, todos válidos.**

Critérios prévios: erro absoluto de incógnitas <=1e-9, backward <=1e-12,
KCL <=1e-10 A, potência <=1e-8 W. Máximos observados nos dois ambientes:
erro absoluto 1,776357e-15, backward 5,687618e-19, KCL 4,440892e-16 A,
potência 3,552714e-15 W. O erro backward é da matriz montada nas unidades/escala
de MNA, sem adimensionalização.

Tempos totais pareados preparação+execução, mediana / p95 em ms:

| Caso / ambiente | Nodal existente | Núcleo de netlist |
|---|---:|---:|
| Duas correntes / Node | 0,027850 / 0,048400 | 0,096700 / 0,638400 |
| Wheatstone / Node | 0,031050 / 0,043300 | 0,095350 / 0,140200 |
| Supernó / Node | 0,033600 / 0,049400 | 0,094850 / 0,159900 |
| Duas correntes / Chromium | 0,082500 / 0,175000 | 0,200000 / 0,320000 |
| Wheatstone / Chromium | 0,070000 / 0,140000 | 0,180000 / 0,290000 |
| Supernó / Chromium | 0,085000 / 0,110000 | 0,192500 / 0,325000 |

São fluxos completos com trabalho diferente: o novo inclui parsing textual;
o antigo recebe circuito estruturado. Não é benchmark isolado do solver ou
escolha universal de implementação. O maior overhead nos circuitos pequenos
reforça preservar o aplicativo denso enquanto se acrescenta a capacidade nova.
Sem limiares de tempo em CI; JIT/GC, relógio e máquina afetam resultados.
Os tempos são das funções numéricas no thread do benchmark; não incluem startup
ou transporte do Worker, verificados separadamente como funcionalidade.

[Node final](validation/benchmarks/linear-dc-topology-node.json.gz),
[Chromium/Worker/offline final](validation/benchmarks/linear-dc-topology-browser.json.gz),
[hashes e fontes finais](validation/benchmarks/linear-dc-topology-evidence.json).
O [registro inicial](validation/benchmarks/linear-dc-evidence.json), anterior à
checagem topológica e executado no Edge 158.0.4370.45, continua preservado.
Nos casos regulares, os máximos de erro permaneceram iguais após a correção;
não se atribui a diferença de tempos somente a ela, pois são rodadas/ambientes
distintos. A rejeição dos casos flutuantes é verificada deterministicamente.
Os [snapshots de fontes](validation/benchmarks/source-snapshots.json) preservam
os bytes e hashes de todos os estágios, inclusive o driver anterior; desenvolvimento
do driver não reescreve a evidência histórica. Gzip contém JSON e fontes Base64.

Reprodução sequencial, com o compilador de desenvolvimento instalado conforme
[SPARSE-LINEAR.md](SPARSE-LINEAR.md):

```powershell
node scripts/vendor-spice-foundation.mjs --check
node --test tests/linear-netlist.test.mjs tests/nodal-analysis.test.mjs
node scripts/benchmarks/run-linear-dc.mjs
$env:CHROME='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node scripts/check-worker-browser.mjs --linear-spice
npm.cmd test
```

Verificação local final: `npm.cmd test`, Node 26.13.1 / npm 11.20.0,
**5.435 aprovados, zero falhas, 2 ignorados e 12 TODO existentes** (5.449 no
total). A suíte inclui dez testes da fundação, dez regressões nodais e a
recuperação byte a byte dos snapshots históricos. O build estrito foi
reproduzido, incluindo a igualdade dos sete JS anteriores; o teste `--sparse`
também passou como regressão do driver compartilhado.

CI preparada para recompilação e teste Chromium; execução remota não realizada.
Não foram executados Firefox/Safari, dispositivo físico, ngspice independente,
modelos de fabricantes, AC ou transientes nesta etapa. A evidência é analítica
e de regressão do recorte linear. AI Connection: texto de netlist pode constituir
ferramenta especializada futura; esta etapa compartilha o núcleo e não adiciona
uma ferramenta ao catálogo nem altera a Skill. Próxima frente: fechamento MIT
de modelos não lineares, Newton e análises/companion, mantendo os bloqueios
legais do parser completo e do ruído explícitos.

## Fontes controladas lineares e amp-op ideal

`E` (VCVS) e `H` (CCVS) adicionam uma corrente de ramo ao sistema MNA; `G` (VCCS) e `F`
(CCCS) injetam corrente nas linhas de KCL. Sintaxe: `E n+ n- nc+ nc- ganho`,
`G n+ n- nc+ nc- gm`, `F n+ n- Vcontrole ganho`, `H n+ n- Vcontrole rm`; a corrente
positiva vai de n+ para n- dentro da fonte e o elemento controlador de `F`/`H` deve ser
uma fonte `V`. Valem em op, ac e tran (testes em `tests/dependent-sources.test.mjs`).
O amp-op ideal é um VCVS de ganho alto (`E saida 0 in+ in- 1meg`), netlist SPICE válido.
O editor oferece também símbolos próprios para E/G/F/H e preserva o amp-op de
três terminais (`E out 0 inp inn ganho`). A [validação estendida com Xyce](validation/xyce-extended.md)
verifica os quatro tipos em OP/AC/transiente, incluindo sinais e corrente controladora.

## Fonte dinâmica `LAPLACE`

Cartão (forma PSpice; módulo [laplace-source.js](../assets/js/circuits/laplace-source.js), API em
[API.md](API.md#fonte-dinâmica-laplace-assetsjscircuitslaplace-sourcejs)):

```
E<nome> <n+> <n-> LAPLACE {V(<a>[,<b>])} = {<H(s)>}
```

V(n+) − V(n−) = y(t) com Y(s) = H(s)·U(s), u = V(a) − V(b). A entrada só é sensada (sem carga). H(s) é racional em `s`
(rad/s), real, própria (grau(N) ≤ grau(D)) e de ordem ≤ 8 (modelo [rational-tf.js](API.md#função-de-transferência-racional-assetsjscorerational-tfjs));
`s` é reservado dentro do cartão e `.param` são substituídos antes. Só fatores comuns `s^k` exatos são cancelados.

**Realização.** Com p = s/ω0 e estados escalados x̃ = σx, `realizeRationalTF` dá `(1/ω0)·dx̃/dt = A x̃ + B u`,
`y = C x̃ + D u` (forma canônica controlável de H(ω0 p); ω0 = média geométrica dos polos não nulos; σ = max|C|). Cada
estado é um nó interno `__eevl_lap_<nome>_x<i>` com capacitor 1/ω0 F ao terra e VCCS `G 0 x_i x_j 0 A_ij` /
`G 0 x_i a b B_i`; a KCL do nó é exatamente a equação de estado. A saída é o próprio `E<nome>` controlado por um estado
(termo único) ou por um nó de soma `__eevl_lap_<nome>_y` (resistor de 1 Ω que recebe as correntes C_j x_j e D u).
Como são elementos lineares comuns, todas as análises os tratam sem código específico:

- **DC / `.dc`:** os estados ficam no equilíbrio A x + B u = 0 e y = H(0)·u. Polo em s = 0 (integrador): a linha do
  estado não define o nó; o sistema é singular a não ser que uma realimentação externa imponha u = 0 (ex.: integrador em
  malha fechada). O caso singular é reportado como `LAPLACE_DC_SINGULAR` — nenhum valor é inventado (não há gmin nos nós
  de estado; eles são isentos só da verificação topológica por R/V/L).
- **AC:** (jω/ω0·I − A)·x = B·u ⇒ y = H(jω)·u exatamente (a menos de arredondamento); o integrador puro tem AC definido.
- **Transiente:** os estados são tensões de capacitor integradas pelo mesmo método (TR com BE no primeiro passo e após
  pontos de quebra, ou BE), passo e controle de erro local (`vntol`, `reltol` sobre o estado escalado) dos demais
  capacitores, linear ou com Newton. **Condições iniciais:** sem UIC, o ponto de operação (estados em equilíbrio com as
  fontes em t = 0; integrador em malha aberta ⇒ `LAPLACE_DC_SINGULAR` com sugestão); com `.tran … UIC`, estados nulos
  (capacitores internos a 0 V, como o `int_ic=0` do XSPICE `s_xfer`); `.ic V(__eevl_lap_<nome>_x<i>)=…` fixa um estado.
  Semântica do `.ic` num nó de estado (a do SPICE): sem UIC, o nó fica preso no valor durante o ponto de operação de
  t = 0 (fonte ideal só nesse cálculo) e é solto no transiente; com UIC, o valor vira a condição inicial `IC=` do capacitor
  de estado (`applyLaplaceStateIC`, chamada por `runCircuitAnalysis`), pois o nó só tem esse capacitor ao terra. Num nó
  comum, UIC com `.ic` continua recusado com `IC_CONFLICT`. O `.ic` não muda `.op`, `.dc` nem AC.

**Saída inicial do integrador (`y0` do bloco Integrator).** Para H(s) = 1/s a realização é exata e trivial: D(s) = s não
tem polo não nulo, então ω0 é o ganho de alta frequência |b0|^(1/(n−m)) = 1; a forma controlável de 1/p é A = [0], B = [1],
C = [1], D = 0, logo σ = max|C| = 1. O estado obedece (1/ω0)·x1' = u com capacitor de 1/ω0 = 1 F, e o cartão vira
`E<nome> out 0 __eevl_lap_<nome>_x1 0 1`: y = x1. Portanto y(t) = x1(0) + ∫₀ᵗ u dτ e a condição de saída y(0) = y0 é
x1(0) = y0, sem escala nem arredondamento (`firstOrderInitialState(tf, y0)` = y0/C1, para ordem 1 com D = 0). O bloco
escreve `.ic V(__eevl_lap_<nome>_x1)=<y0>` junto do cartão; com y0 = 0 (padrão) nada é escrito. Resultado: transiente com
ou sem UIC parte de y0 (com o integrador em malha aberta, sem UIC, o ponto de operação existe porque o `.ic` fixa o
estado); `.op` continua `LAPLACE_DC_SINGULAR` (y0 é condição inicial do transiente, não valor DC). Num integrador dentro de
uma realimentação, sem UIC, o `.ic` também impõe y0 no ponto de operação de t = 0 (o restante do circuito se ajusta a ele),
como faria o SPICE.

**Limites numéricos.** Forma companheira: bem escalada para polos agrupados (|A| = O(1) nos casos de referência), mal
condicionada para ordem alta com polos muito espalhados (ex.: ordem 8 de 1 a 1e6 rad/s) — daí o limite de ordem 8.
Funções bipróprias (D ≠ 0), como o derivador filtrado s/(1+s/ωf) = ωf − ωf²/(s+ωf), formam a saída por diferença
ωf·(u − x): o erro absoluto da saída escala com ωf·|u|·reltol. Polos rápidos (ω0 alto) exigem passos ~1/ω0 nas
transições (TR é A-estável, mas o erro local controla o passo). Os nós internos ficam no resultado do motor (API, `.meas`,
`.ic`); o editor EEVL Spice os omite das suas listas de resultados (`assets/js/circuits/internal-nodes.js`).
Evidências: [validation/laplace-source.md](validation/laplace-source.md).

## Análise AC

Extensão linear e de pequenos sinais, sem transientes nem modelos não lineares.
Fontes aceitam `AC <mag> [faseGraus]` além do valor DC (`V1 a 0 DC 1 AC 1 0`,
`V1 a 0 1 AC 1`, `V1 a 0 AC 1 90`); o fasor é `mag·e^{jφ}`, o DC omitido vale 0 e
a solução DC ignora o estímulo AC. O cartão `.ac dec|oct|lin n fstart fstop`
(Hz, `0 < fstart ≤ fstop`) define a varredura; erros nomeiam a linha.

Equação: `(G + jωC) x = b_AC`, com `ω = 2πf`, `G`, `C` do mesmo assembly MNA CSC
do DC e `x` = tensões dos nós seguidas das correntes de ramo de `V`/`L`. Convenção
de sinais: capacitores estampam `+C`; o ramo do indutor é `V(+) − V(−) − sL·I = 0`,
portanto `C[ramo,ramo] = −L`, o que dá a impedância `jωL`. Correntes de ramo
fluem do primeiro ao segundo terminal, como no DC. Fonte `I` injeta `mag` no
segundo terminal (`I1 0 n AC 1` injeta em `n`).

Grade: `dec`/`oct` usam `logspace` do core com `round(n·décadas)+1` pontos (como a
grade automática do Bode do EEVL Scripts, 20 pontos/década lá); `lin` usa
`linspace` com `n` pontos totais. Não há faixa automática: sem `.ac`, `sweep` ou
`frequencies` ocorre `AC_NO_SWEEP`. `maxPoints` (10000) limita a varredura
(`AC_LIMIT`). Fase em graus desembrulhada pelo `unwrap` do core; dB por `mag2db`.
Matriz singular em ω informa `SINGULAR_MATRIX` com a frequência. Resíduo
`max|(G+jωC)x−b|` por ponto, com escala `‖A‖₁‖x‖∞+‖b‖∞`.

Solvers: `dense` (`csolve`, referência) e `sparse` (LU complexo esparso MIT do
spice-ts, `scripts/vendor-spice-ac.mjs`, manifesto `AC.json`; padrão analisado
uma vez, refatoração por frequência). Os limites de texto (128 nós, 256
dispositivos) valem no parser; circuitos já analisados (`assembleParsedLinearNetlist`)
não os reaplicam, o que permite o teste com escada RC de 200 nós.

Evidência: `tests/linear-ac.test.mjs` compara com `freqresp` do core sobre funções de
transferência analíticas (RC passa-baixas −3,0103 dB/−45°, passa-altas, RLC série
com ressonância e Q, impedância RLC paralela com fonte de corrente), fase, superposição e
uma recursão de impedância independente para a escada, tolerância relativa 1e-9, e
`dense` × `sparse` ≤ 1e-9. Medição em Node (escada de 200 nós × 100 frequências,
mediana de 20): `docs/validation/benchmarks/linear-ac-evidence.json`; Chromium não
foi medido. Não houve comparação com ngspice nesta etapa.

## Extensão não linear

Diodos, MOSFET, BJT e Newton-Raphson DC, além do AC de pequenos sinais e do transiente não linear desses dispositivos, estão em
[NONLINEAR-DC.md](NONLINEAR-DC.md); a API linear acima permanece inalterada e
continua rejeitando cartões D, M e Q (`solveLinearAC`/`solveLinearTransient`). O AC de pequenos sinais das fontes
comportamentais `E/G VALUE` (`nonlinear-ac.js`) usa a opção aditiva `extraStamps` de `solveLinearAC` para os coeficientes
da linha de ramo das fontes E ([API.md](API.md), [NONLINEAR-DC.md](NONLINEAR-DC.md#ac-de-fontes-comportamentais)); sem
essa opção a montagem é exatamente a mesma.

## Análise transiente

Módulo nativo `assets/js/circuits/linear-transient.js`, escrito a partir de métodos de livro-texto
(Euler implícito, regra trapezoidal, diferenças divididas); nenhum código transiente do upstream é
usado ([REUSE-AUDIT.md](REUSE-AUDIT.md)). Escopo: **somente R, C, L, V e I lineares**. Não há transiente
não linear nem diodo em transiente (cartões D são rejeitados), nem AC, `.ic`/`.nodeset`, fontes dependentes,
acoplamento, expressões ou `.param`.

### Cartões

- `.tran tstep tstop [tstart [tmax]] [UIC]`. A análise sempre parte de t=0; `tstart` só adia a saída
  (o instante `tstart` é pouso exato). `tmax` (0 = padrão) limita o passo. Exigidos: tstep>0, tstop>0,
  0<=tstart<tstop, tmax>=0; um único `.tran`.
- Fontes V/I: `Vnome n+ n- [DC] x`, ou uma forma de onda (com `DC x` opcional, ignorado no transiente):
  - `PULSE(v1 v2 [td tr tf pw per])`: padrões td=0, tr=tf=tstep, pw=per=tstop (um único pulso); tr ou tf
    iguais a 0 viram tstep (regra SPICE). Com `per` explícito exige-se per >= tr+pw+tf.
  - `SIN(vo va [freq td theta phase])`: com u = max(0, t−td),
    v = vo + va e^(−u theta) sin(2π freq u + phase·π/180); freq 0/ausente = 1/tstop; fase em graus; theta >= 0.
  - `PWL(t1 v1 t2 v2 ...)`: tempos estritamente crescentes e >= 0; valor constante antes de t1 e depois do último ponto.
- `IC=valor` em C (tensão n+ para n-) e L (corrente n+ para n-). Cartões aceitam continuação com `+`.
- Todo cartão inválido gera erro com `code` e `lineNumber` do cartão original.

### Fase inicial de SIN: comparação externa

Para `t <= td`, a forma de onda vale `vo + va sin(phase·π/180)`, inclusive em `t=0` e exatamente em `td`. Para `vo=1`, `va=2` e fases 0°, 90° e −90°, os valores são 1 V, 3 V e −1 V. A mesma regra se aplica a fontes V e I e aos transientes lineares e não lineares. Sem UIC, a fonte nesse valor participa do ponto de operação inicial; com UIC, as condições iniciais dos elementos reativos são aplicadas conforme descrito abaixo.

Nos circuitos resistivos de [validação](../scripts/validation/spice-sin/README.md), esses valores coincidiram com as amostras observadas do ngspice 44.2 antes do atraso. Os ensaios não produziram uma amostra exatamente em `td` nem, com UIC, em `t=0`; LTspice não foi executado. A comparação não estabelece equivalência geral entre simuladores.

### Condição inicial

Sem UIC: ponto de operação DC com C aberto e L em curto (reutiliza `solveLinearDC`; as fontes valem w(0);
`IC=` é ignorado, como no SPICE). Falha explícita se um nó não tiver caminho DC. Com UIC: cada C vira fonte de
tensão (IC, padrão 0) e cada L fonte de corrente (IC, padrão 0) para resolver o estado algébrico consistente em t=0
(tensões dos nós, correntes das fontes V); capacitor em laço com fontes V é singular e é reportado.

### Método

O sistema MNA é G x + C x' = b(t) (G, C e b de `assembleLinearNetlist`; linha do indutor: v - L i' = 0).
Com passo h:

- Euler implícito (BE): (G + C/h) x₁ = b₁ + (C/h) x₀.
- Trapezoidal (TR): (G + 2C/h) x₁ = b₁ + b₀ + (2C/h - G) x₀.

Na implementação, resolve-se o incremento $\Delta x=x_1-x_0$: BE usa
$(G+C/h)\Delta x=b_1-Gx_0$; TR usa
$(G+2C/h)\Delta x=b_1+b_0-2Gx_0$, seguido de $x_1=x_0+\Delta x$.
Essa forma algebricamente equivalente evita o histórico grande $C x_0/h$
no lado direito. Corrigiu o colapso de passo observado ao inserir uma sonda
ideal de corrente em um RL sob tolerâncias apertadas, sem relaxá-las.
[Reprodução antes/depois e limites numéricos](validation/xyce-extended.md).

O padrão esparso de G + αC é constante: `createSparseFactorization` é criado uma vez e só há `refactor` quando
α muda (mesmo α, até 1e-10 relativo, reutiliza os fatores; `stats.factorizations`). `method:'trap'` (padrão) usa BE no
primeiro passo e após cada ponto de quebra e TR nos demais; `'be'` usa BE sempre. Não há amortecimento adicional do
"ringing" trapezoidal além desse reinício em BE nas descontinuidades; correntes algébricas (por exemplo corrente de
fonte V ligada só a capacitores) podem oscilar com TR em passos grandes.

### Erro local e controle de passo

As diferenças divididas DD são calculadas nas variáveis de armazenamento:
tensão diferencial de cada capacitor (vntol) e corrente de cada indutor
(abstol), sobre os pontos aceitos desde o último reinício. Não se diferenciam
temporalmente tensões algébricas redundantes acrescentadas por sondas ideais.

- BE: LTE ≈ h² |DD₂| (3 pontos). TR: LTE ≈ (h³/2) |DD₃| (4 pontos), pois a derivada terceira ≈ 6 DD₃ e LTE = h³ x⁽³⁾/12.
- Passo de reinício (1º após t=0 ou ponto de quebra): passo duplo BE (um passo h contra dois h/2);
  LTE ≈ |x_h - x_{h/2}|; em TR adota-se a extrapolação de Richardson 2x_{h/2} - x_h (ordem 2); em BE adota-se x_{h/2}.
  O 2º passo após o reinício (TR) não tem estimativa e apenas dobra o passo.
- Para DD2/DD3, as estampas C/L formam o erro de armazenamento $C\delta$;
  resolve-se $(G+\alpha C)e=\alpha C\delta$ com os fatores já disponíveis
  ($\alpha=1/h$ para BE ou $2/h$ para TR). A norma inclui a estimativa bruta
  dos estados e o erro projetado de todas as tensões nodais e estados físicos,
  preservando o controle de saídas algébricas de alto ganho. Capacitores com
  tensão prescrita por fonte ideal continuam controlados pela estimativa bruta.
  A diferença de soluções do reinício é avaliada diretamente, sem nova projeção.
  Sem C/L não há LTE dinâmica; continuam valendo grade, hmax, hSin e breakpoints.
- Aceita se max_j |LTE_j| / (trtol (reltol max(|x_j|,|x_j,anterior|) + tol_j)) <= 1; novo passo
  h·min(2, 0,9 err^(-1/(p+1))) (p=ordem do método), rejeitado h·max(0,1; 0,9 err^(-1/(p+1))). Histerese: o passo é
  mantido se o fator estiver em [0,85; 1,3) para reduzir refatorações.
- Limites: hmax (padrão min(tmax,(tstop-tstart)/50)), passo ≤ 1/(20 freq) para fontes SIN, hmin
  (padrão 1e-12 tstop; passo menor ⇒ `timestep-too-small`), `maxSteps` (tentativas, inclui rejeições ⇒ `max-steps`).
- `fixedStep:true` desliga o controle de erro: cada passo vai ao próximo ponto de pouso (≤ tstep).

### Pontos de quebra e saída

Quinas de PULSE (td+k per + {0, tr, tr+pw, tr+pw+tf}), pontos de PWL e td de SIN são pousos exatos (o tempo
é atribuído, não acumulado) e disparam reinício em BE; ficam em `result.breakpoints`. Além disso, a saída é
a grade `k·tstep` e `tstart` com pouso exato, sem interpolação: `time[]` contém todos os pontos aceitos com t >= tstart,
que incluem a grade, os pontos de quebra e os pontos intermediários do controle de passo. Excesso de pontos de quebra
devolve `max-steps` antes de integrar. Os dois motores transitórios compartilham um limite de
`min(maxSteps, 1000000)` pontos somados entre as fontes antes de eliminar duplicatas.

**Passo de salvamento.** `.options tsave=<s>` (campo "Passo de salvamento (µs)" do editor; `options.tsave` no solver, em segundos)
reduz só o que é gravado: a integração, o controle de passo e os passos aceitos não mudam. Em branco ou 0, todos os pontos aceitos
com t >= tstart são gravados. Com valor positivo, gravam-se o primeiro ponto e, na grade `k·tstep`, um a cada
`max(1, ceil(tsave/tstep))` pontos, contados do primeiro ponto da grade a partir de tstart (mesma regra do FastSim,
`assets/js/core/recording.js`). Figuras, `.meas`, Workspace e script final usam os pontos gravados, portanto picos entre eles podem
ser omitidos. Como as amostras ficam na grade, os passos de um `.step` passam a ter o mesmo eixo de tempo. O ngspice ignora a opção.

Em varreduras `.step`, a exportação para o script final rejeita colisões entre identificadores normalizados,
eixos e o parâmetro de varredura. O Workspace do ponto de operação exibe Vd e Id por diodo em cada coluna.

### Validação e limitações

`tests/linear-transient.test.mjs` compara com RC/RL/RLC analíticos (erro máximo ≈ 1,2e-7 no RC com reltol 1e-9),
ordem de precisão (BE razão 2, TR razão 4 ao dividir h por 2), conservação de energia do LC com TR, RC com SIN
(regime + transiente), PULSE/PWL, UIC contra DC e `ode45` do núcleo na forma de estado de um RLC. Evidência de tempo em
[validation/benchmarks/linear-transient-evidence.json](validation/benchmarks/linear-transient-evidence.json)
(`scripts/benchmarks/run-linear-transient.mjs`, Node, sequencial, mediana de 20). Limitações: sem Worker nem
interface; sem ngspice como referência externa; sem transiente de diodos; sem passos de ordem variável (Gear);
amostras da saída não são uniformes; grades muito finas (tstep pequeno) forçam muitos pontos.
