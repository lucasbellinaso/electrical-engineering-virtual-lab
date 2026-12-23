# Biblioteca compartilhada de componentes — EEVL Spice e FastSim

Documento de arquitetura para implementação futura. Ele define identidade, desenho e
semântica pretendida para componentes reutilizados entre **EEVL Spice** e **FastSim**.
Não declara que os componentes descritos aqui já estejam todos implementados. O estado
real das APIs e dos motores continua documentado em [API.md](API.md),
[VISUAL-EDITOR.md](VISUAL-EDITOR.md) e nos documentos específicos de cada simulador.

## 1. Princípio central

Quando EEVL Spice e FastSim apresentarem o mesmo conceito ao usuário, devem reutilizar,
sempre que possível, **o mesmo componente conceitual, o mesmo nome, o mesmo símbolo e a
mesma interação visual**. O workspace fornece a semântica das portas e o adaptador para
seu motor.

A regra geral é:

```
                componente compartilhado
             símbolo + Inspector + layout
                        |
              +---------+---------+
              |                   |
          EEVL Spice           FastSim
              |                   |
       grandeza elétrica       sinal tipado
        (principalmente V)   real/int/bool/complex
              |                   |
       elemento SPICE /       bloco do motor
       fonte comportamental   causal/multidomínio
```

Compartilhar a identidade **não** significa compartilhar a mesma equação interna nem
forçar os dois motores a terem o mesmo catálogo. O FastSim permanece multidomínio; o
EEVL Spice permanece especializado em circuitos e eletrônica.

## 2. Contrato visual compartilhado

Um componente compartilhado deve poder reutilizar, quando aplicável:

- identificador conceitual e nome;
- símbolo SVG e variantes de representação;
- geometria nominal, rotação e espelhamento;
- convenções de rótulos e unidades;
- estrutura do Inspector para propriedades realmente comuns;
- ícone de paleta;
- regras de apresentação e exportação SVG;
- metadados de acessibilidade;
- descrição e ajuda conceitual.

O adaptador do workspace define:

- tipos e semântica das portas;
- parâmetros específicos do motor;
- regras de conexão;
- compilação/serialização;
- validação;
- modelo matemático e solver;
- recursos indisponíveis naquele workspace.

A mesma aparência nunca deve ocultar uma diferença semântica relevante. Quando um
parâmetro ou porta existir apenas em um motor, isso deve ficar explícito no Inspector
ou no adaptador.

## 3. Famílias com maior potencial de compartilhamento

### 3.1 Componentes elétricos e eletrônicos

Resistor, capacitor, indutor, transformadores/indutores acoplados, diodos,
semicondutores, chaves, fontes, medidores e outros elementos físicos comuns devem
reutilizar identidade e desenho quando representarem o mesmo dispositivo.

O nível de modelo pode mudar. Um MOSFET pode usar um modelo SPICE detalhado no EEVL
Spice e um modelo reduzido/ideal/de perdas no FastSim, preservando a identidade visual
e a proveniência quando houver correspondência.

**Fontes controladas (implementado).** `vcontrolled` e `icontrolled` têm o mesmo tipo e o mesmo desenho nos dois
aplicativos (`controlled-source-symbols.js`, desenhado por `view/meter-render.js`): losango, pinos elétricos `p`/`n` e,
no estilo `pin`, o pino de sinal `u` no topo; no estilo `name` o sinal (`signal`) vai escrito por fora, acima do losango, depois do
ganho quando ele não é 1 (`2.5 i_L2`, separados só por espaço; sem k, m ou M: fora de 0,01 a 1000 o ganho é
escrito `5·10³`, com o expoente sobrescrito; função `gainLead`). Dentro ficam sempre + e − (tensão) ou a seta aberta
(corrente). No FastSim o
sinal é um sinal real (nome de rótulo ou de medidor nomeado); no Spice é uma tensão de nó (medidores e, só no Spice,
`I(X)`/`V(X)` de componentes com a medida ativada), e o controle por corrente sai como `F`/`H` direto sobre o
amperímetro. Detalhes em [VISUAL-EDITOR.md](VISUAL-EDITOR.md) (fontes controladas por sinal) e [FAST-SIM.md](FAST-SIM.md).

### 3.2 Math functions

A categoria da paleta deve se chamar **Math functions**.

Esses componentes usam o mesmo desenho nos dois workspaces, mas a semântica muda:

- **EEVL Spice:** entradas e saída são grandezas elétricas, inicialmente modeladas
  como tensões; o adaptador compila o bloco para fonte dependente/comportamental ou
  outra realização SPICE equivalente;
- **FastSim:** entradas e saída são sinais tipados; o tipo pode ser real, inteiro,
  booleano ou complexo conforme a operação e o contrato do componente.

Componentes iniciais:

| Componente | Portas / configuração | Símbolo sugerido | EEVL Spice |
|---|---|---|---|
| Gain | 1 entrada | `K` | fonte dependente/comportamental |
| Sum | N entradas configuráveis | `Σ` | expressão comportamental |
| Product | N entradas configuráveis | `×` | expressão comportamental |
| Divide | 2 entradas fixas `N` e `D` | `÷` | `Vout = VN / VD` |
| Min | N entradas configuráveis | `min` | função/expressão comportamental |
| Max | N entradas configuráveis | `max` | função/expressão comportamental |
| Math Function | aridade definida pela função; configurável quando a função aceitar N entradas | `f(x)` | função comportamental suportada |
| Limiter | entradas/parâmetros conforme o modo | símbolo compacto | função comportamental |
| Table | entrada + tabela | tabela/curva compacta | `TABLE` ou equivalente |
| Integrator | 1 entrada / 1 saída | `1/s` ou `∫` | fonte dinâmica `LAPLACE` com `H(s)=1/s` ou realização equivalente |
| Derivative | 1 entrada / 1 saída; largura de banda do filtro configurável | `s` ou `d/dt` | derivador filtrado via `LAPLACE` ou realização equivalente |
| Transfer Function | 1 entrada / 1 saída inicialmente | `H(s)` | fonte dependente `LAPLACE` ou realização equivalente |

#### Divide

O bloco **Divide** possui sempre duas entradas, rotuladas no próprio desenho:

- `N`: numerator;
- `D`: denominator.

Não existe configuração de quantidade de entradas para esse bloco. A política para
denominador zero ou próximo de zero deve ser explícita e validada por motor; não deve
ser escondida no símbolo.

#### Min e Max

**Min** e **Max** são componentes únicos. O número de entradas é uma propriedade da
instância no Inspector. Não criar itens separados como `Min2`, `Min3`, `Max4`.

#### Math Function

**Math Function** representa uma família de funções matemáticas suportadas pelo backend.
Funções de aridade fixa determinam automaticamente a quantidade de entradas. Funções que
aceitem N argumentos podem expor quantidade configurável.

O catálogo inicial deve ser um subconjunto deliberado e validado entre os backends, por
exemplo `abs`, `sqrt`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`,
`atan2`, `sinh`, `cosh`, `tanh`, `exp`, `ln`, `log10`, `pow`, `min`
e `max`, conforme suporte real. Não expor uma função apenas porque um dialeto externo
a aceita.

#### Integrator e Derivative

**Integrator** e **Derivative** são componentes compartilhados e possuem uma entrada e
uma saída. Devem conservar o mesmo símbolo e a mesma interação visual nos dois
workspaces.

No FastSim, são blocos dinâmicos do motor de sinais. No EEVL Spice, são casos
particulares de uma fonte dependente/comportamental dinâmica:

- Integrator: `H(s)=1/s`, com saída inicial `y0` (V, padrão 0) no instante t = 0 do transitório;
- Derivative: **derivador filtrado**, com largura de banda configurável.

O Derivative não deve usar `H(s)=s` como comportamento prático padrão. Ele inclui
obrigatoriamente um filtro de primeira ordem que limita o ganho em alta frequência.
Uma forma de referência é:

```
H(s) = s / (1 + s/ωf)
ωf = 2π ff
```

onde `ff` é a largura de banda/frequência de corte do filtro derivativo, configurada
no Inspector em hertz. Para frequências muito abaixo de `ff`, o bloco aproxima o
derivador ideal; acima da banda, o ganho deixa de crescer indefinidamente. A interface
pode usar o rótulo **Bandwidth** ou **Derivative filter bandwidth**, mantendo unidade e
conversão explícitas.

A realização SPICE pode usar `LAPLACE` quando o dialeto alvo suportar essa forma ou
uma realização equivalente documentada. FastSim deve reproduzir a mesma função de
transferência quando o componente compartilhado estiver nesse modo, preservando a
mesma configuração de largura de banda entre os workspaces. A implementação deve
declarar condições iniciais e limitações numéricas aplicáveis.

#### Transfer Function

No EEVL Spice, **Transfer Function** é visualmente um bloco, mas eletricamente permanece
uma fonte dependente/comportamental com dinâmica. A representação preferida de netlist é
uma forma `LAPLACE` compatível com o dialeto alvo quando disponível.

O modelo interno deve ser independente da sintaxe textual de um simulador externo, por
exemplo por numerador/denominador ou outra representação estruturada. Exportadores podem:

1. emitir a sintaxe `LAPLACE` suportada pelo dialeto;
2. gerar uma realização equivalente quando houver uma transformação documentada;
3. emitir diagnóstico explícito quando não houver equivalência segura.

O EEVL Spice ainda precisa implementar e validar essa dinâmica antes de considerar o
recurso disponível em DC/AC/transiente.

#### Delay

**Delay** (`math_delay`) aproxima um atraso puro e^{-sT} por uma função racional e,
portanto, é um caso particular do Transfer Function (mesmo cartão `LAPLACE`, mesma
realização, DC = H(0) = 1, AC = H(jω) exato, condição inicial pelo ponto de operação).
Parâmetros: `T` (s, > 0) e `form`:

- `lag1` (padrão): H(s) = 1/(1 + sτ), τ = T/ln 2. `T` é o atraso de propagação tpd
  medido no cruzamento de 50 % da resposta ao degrau; a resposta é monótona, sem
  ultrapassagem nem valores negativos. É a forma indicada como atraso de porta.
- `pade1`: (1 − sT/2)/(1 + sT/2). Atraso de grupo T em baixa frequência, mas zero no
  semiplano direito: ao degrau, y(0+) = −1.
- `pade2`: (1 − sT/2 + s²T²/12)/(1 + sT/2 + s²T²/12). Ao degrau, y(0+) = +1 e mínimo
  de ≈ −0,3987 em t = πT/(6√3).

As formas de Padé produzem pulsos espúrios que cruzam limiares; o Inspector avisa e só
devem ser usadas com sinais suaves/limitados em banda. Nenhuma forma é um atraso de
transporte exato (não há linha de atraso nem fila de eventos). No FastSim, o bloco
equivalente é `tf` com o mesmo numerador/denominador; o bloco `delay` do FastSim é um
atraso discreto de uma amostra e **não** é equivalente.

### 3.3 Logic

**Logic** é uma categoria separada de Math functions.

Componentes iniciais:

- Comparator;
- AND;
- NAND;
- OR;
- NOR;
- XOR;
- XNOR;
- NOT;
- Latch (SR, D) e Flip-flop (D, JK, T), blocos sequenciais (EEVL Spice; ver abaixo).

Não existe componente **Equality** separado.

#### Comparator

O Comparator usa um único símbolo semelhante a um amplificador operacional, com duas
entradas e uma saída. A convenção visual usa `+` e `-`. Inverter as entradas muda o
sentido da comparação; não criar componentes separados `>`, `<`, `>=` ou `<=`
na paleta.

No EEVL Spice, a saída é uma grandeza elétrica definida por níveis/tensão e a
implementação é comportamental. No FastSim, o resultado pode ser booleano ou outro tipo
explicitamente definido pelo contrato do bloco.

#### Portas lógicas

AND, NAND, OR, NOR, XOR e XNOR devem usar os **símbolos lógicos convencionais**. NAND,
NOR e XNOR usam a bolha de inversão; XOR/XNOR mantêm a curva adicional característica
na entrada.

A quantidade de entradas é configurável no Inspector para AND, NAND, OR, NOR, XOR e
XNOR. **NOT** possui sempre uma entrada.

No EEVL Spice, as entradas e a saída são representadas por níveis de tensão. Limiares,
nível baixo, nível alto e eventual suavização de transição pertencem ao modelo/Inspector
do adaptador SPICE. No FastSim, as portas usam sinais booleanos por padrão.

#### Suavização (`vs`)

Portas e Comparator têm o parâmetro `vs` (V, ≥ 0, padrão 0). Com `vs = 0` o cartão é o
degrau ideal de sempre (documentos e netlists antigos ficam idênticos; `vs` não é escrito
em `@block`). Com `vs > 0` cada entrada vira uma probabilidade suave
x = ½(1 + tanh((v − vth)/vs)) (Comparator: v = v(p) − v(n), sem limiar), combinada por
AND = Πx, OR = 1 − Π(1 − x), NOT = 1 − x, XOR pela paridade (½ − ½Π(1 − 2x)), com
NAND/NOR/XNOR invertidas; a saída é a combinação convexa high·g + low·(1 − g). A
derivada no limiar vale (high − low)/(2·vs) por entrada (com as outras entradas
saturadas), de modo que o AC de pequeno sinal deixa de ser recusado. A forma `tanh` foi
escolhida em vez da logística 1/(1 + e^{−u}) porque satura exatamente em ±1 sem
estouro de `exp`; longe do limiar (|v − vth| ≳ 19·vs) a saída é bit a bit igual à da
porta ideal. Limites: 0 ou 10⁻¹² ≤ vs ≤ 10⁹ V. A suavização não transforma o bloco em
lógica digital: valores intermediários existem e se propagam.

#### Latch e Flip-flop (EEVL Spice)

Dois itens na paleta Logic, **Latch** (`logic_latch`) e **Flip-flop** (`logic_flipflop`); o
tipo é escolhido no Inspector (`kind`), como no transformador: um descritor por bloco, portas
calculadas dos parâmetros com ids estáveis. Ao mudar `kind`, `preset`, `clear` ou `qn`, as
portas que mantêm o id mantêm os fios; as que somem perdem os fios; cada mudança é um passo
de desfazer. Implementação em `assets/js/editor/domains/analog-sequential.js`, símbolo em
`block-symbols.js` (`sequentialSymbol`), testes em `tests/logic-latch-flipflop-blocks.test.mjs`.

| Bloco | `kind` | Entradas (ordem das portas) | Saídas |
|---|---|---|---|
| Latch | `sr` (padrão) | `s`, `r` | `q`, `qn` |
| Latch | `d` | `d`, `en` | `q`, `qn` |
| Flip-flop | `d` (padrão) | `d`, `clk` | `q`, `qn` |
| Flip-flop | `jk` | `j`, `clk`, `k` | `q`, `qn` |
| Flip-flop | `t` | `t`, `clk` | `q`, `qn` |

Flip-flop: `edge` = `rising` (padrão) ou `falling` (bolha no CLK); `preset`/`clear`
(padrão falso) acrescentam as entradas assíncronas `pre`/`clr`, ativas em nível baixo (com
bolha), em cima e embaixo do retângulo. Parâmetros comuns: `high` (padrão 1 V), `low`
(0 V), `vth` (opcional; vazio = (high + low)/2, deve ficar entre low e high), `vs` (0 ou
10⁻¹² a 10⁹ V; padrão 0,02 V, 2 % da excursão, a razão dos exemplos validados 0,1 V/5 V),
`tpd` (> 0 s; padrão 1 µs), `q0` (`low`/`high`; estado inicial) e `qn` (mostrar Q̄; padrão
verdadeiro; ocultar remove a porta sem mudar Q). A validação do Inspector recusa `high ≤ low`,
`vth` fora de (low, high), `vs` fora da faixa e `tpd ≤ 0`.

Funções de transição (1 = nível alto, Q⁺ = estado depois da transição):

| Bloco | Função | Casos proibidos ou de corrida |
|---|---|---|
| Latch SR (NOR) | S = 1, R = 0: Q⁺ = 1; S = 0, R = 1: Q⁺ = 0; S = R = 0: retém | S = R = 1 força Q = Q̄ = baixo; liberar S e R ao mesmo tempo é corrida (o estado final depende de diferenças de tempo de ordem tpd) |
| Latch D | EN = 1: Q segue D (transparente); EN = 0: retém | nenhum (S = D·EN, R = D̄·EN nunca são 1 juntos) |
| Flip-flop D | na borda ativa: Q⁺ = D | — |
| Flip-flop JK | na borda ativa: Q⁺ = J·Q̄ + K̄·Q (J = K = 1 alterna) | — |
| Flip-flop T | na borda ativa: Q⁺ = T ⊕ Q | — |
| PRE/CLR (ativos baixos) | PRE = 0: Q = 1; CLR = 0: Q = 0; independem do clock e vencem as entradas síncronas | PRE = CLR = 0 é inválido, sem precedência: Q = Q̄ = alto (convenção 74x74/CD4013; um estágio OR extra de atraso, só quando PRE e CLR existem juntos); liberar os dois juntos é corrida |

Realização (aproximação analógica, não lógica por eventos): cada estágio é uma porta
suavizada de `compileBlock` (`E … VALUE`, a mesma forma `vs`/tanh das portas) seguida de um
Delay `lag1` (`E … LAPLACE`, H(s) = 1/(1 + s·tpd/ln 2): atraso de 50 % igual a tpd).

- Latch SR: Q = NOR(R, Q̄), Q̄ = NOR(S, Q).
- Latch D: D̄ = NOT D; S = AND(D, EN), R = AND(D̄, EN); depois o latch SR.
- Flip-flop D, mestre-escravo: CLK̄ = NOT CLK; na borda de subida, o mestre fica habilitado
  com CLK̄ e o escravo com CLK (na de descida, trocados). Cada metade é um latch D por NOR.
- JK e T são lógica de entrada sobre o flip-flop D, alimentada pelas saídas do escravo:
  D = OR(AND(J, Q̄), NOR(K, Q̄)) = J·Q̄ + K̄·Q, e D = XOR(T, Q). Como o mestre fecha
  cerca de 1·tpd depois da borda (CLK̄ passa por um estágio NOT) e Q só muda cerca de
  2–3·tpd depois dela, a realimentação não atravessa na mesma borda (estimativa analítica a
  partir da contagem de estágios).
- PRE/CLR: NOT pre e NOT clr entram como terceira entrada das NOR dos dois latches (força o
  estado) e as próprias entradas `pre`/`clr` entram nas AND de condução (bloqueiam a
  condução oposta), de modo que Q responde em cerca de 3·tpd com qualquer nível de clock.

Netlist: uma instância `X<nome> <nós> EEVL_<SRLATCH|DLATCH|DFF|JKFF|TFF>_<hash>` e o
`.subckt` gerado, escrito uma vez por conjunto de parâmetros (hash FNV-1a de 32 bits dos
parâmetros canônicos, 8 dígitos hexadecimais). `q0` vira um `.nodeset` dentro do subcircuito
(nos dois nós de cada latch, nas saídas das portas e, com PRE/CLR, `pre`/`clr` = high, isto é,
inativos): um latch realimentado não converge partindo de 0 V. `.nodeset` é só o ponto de
partida do ponto de operação (EEVL: primeiro iterado de Newton; ngspice: nós presos numa
passagem preliminar e depois soltos); entradas que forçam um estado em t = 0 vencem `q0`. O
AC usa o mesmo `.nodeset` no ponto de operação. Ida e volta e diagnósticos em
[VISUAL-EDITOR.md](VISUAL-EDITOR.md#blocos-latch-e-flip-flop).

Limitações: não há eventos, verificação de setup/hold nem metaestabilidade modelada além da
própria dinâmica contínua; os dados devem ficar estáveis por alguns tpd em torno da borda e os
pulsos devem durar alguns tpd. Valores intermediários existem e se propagam. Os nós internos
(`<X>_eevl_*`) ficam ocultos nas listas de resultados (`internal-nodes.js`).

**FastSim (pendente, proposta):** os dois blocos ainda não existem no FastSim
(`tests/fastsim-components.test.mjs` os lista como pendentes). Proposta em
[FAST-SIM.md](FAST-SIM.md#latch-e-flip-flop-proposta): blocos de estado discreto, booleanos,
atualizados por detecção de borda entre passos (sem aproximação analógica), com os mesmos
`kind`, `edge`, `preset`, `clear`, `q0` e `qn` e as mesmas funções de transição.

### 3.4 Instrumentos, medição e visualização

Também há forte potencial de compartilhamento em componentes de observação:

- Voltage probe / voltmeter;
- Current probe / ammeter;
- Scope;
- XY Scope;
- Numeric Display;
- Gauge;
- Indicator / LED;
- Spectrum;
- tabelas e visualizadores equivalentes quando houver consumidor real.

O desenho e a experiência de uso podem ser compartilhados, mas a leitura é adaptada:

- no EEVL Spice, um instrumento observa tensão/corrente ou um resultado de análise;
- no FastSim, o mesmo visualizador recebe sinais ou grandezas expostas pelo modelo.

Instrumentos de observação devem ser não invasivos quando essa for a intenção declarada.
No Spice, um Scope ou display não deve criar carga elétrica apenas por estar conectado
como observador; o adaptador deve usar semântica de probe/medição.

#### Voltímetro compartilhado (implementado)

Um único componente `voltmeter` nos dois simuladores, com o desenho escolhido no Inspetor
pelo parâmetro `symbolStyle` (rótulo "Tipo"). Geometria pura em
`assets/js/editor/meter-symbols.js` (sem DOM, domínio ou motor: `voltmeterSymbol(params)`
→ `{pins, strokes, texts, bbox, body}`), nós SVG em
`assets/js/editor/view/meter-render.js` e texto em pé em `assets/js/editor/upright-text.js`
(`uprightTransform`, `uprightMatrix`, `labelAnchor`; as cópias que havia em `analog-view.js`
e `fastsim-view.js` foram removidas). Testes: `tests/meter-symbols.test.mjs`.

| `symbolStyle` | Desenho | Medida | Portas |
|---|---|---|---|
| `circle` (padrão) | círculo r 15 com V, ponto de polaridade junto ao + | `p`–terra | `p`, `out` se houver saída |
| `differential` | o mesmo círculo com o terminal − | `p`–`n` | `p`, `n`, `out` se houver saída |
| `amplifier` | trapézio estreito (sem texto) e triângulo de saída separado | diferencial, sempre com saída | `p`, `n`, `out` |
| `name` | só um ponto da espessura do fio e o nome do sinal em itálico ao lado | `p`–terra | `p` |
| `signs` | nome ao centro, + acima e − abaixo, pontos de conexão à esquerda | `p`–`n` | `p`, `n` |

- **Ids estáveis:** `p` (+), `n` (−), `out` (sinal). Trocar o tipo mantém os fios das
  portas comuns (`commands.setParam` com portas dinâmicas) num só passo de desfazer; os fios
  das portas que deixam de existir são removidos no mesmo passo.
- **Grade:** todo pino é múltiplo de 10 px em todos os tipos e parâmetros, logo fica na
  grade nas 8 orientações. No `circle` os terminais têm 15 px para que o centro (20, 30) e o
  pino de sinal (60, 30) caiam na grade; o pino de sinal é um quadrado cheio de 6 × 6 px no
  fim de um terminal de 22 px. No `amplifier` a saída fica em (80, 30).
- **Sem caixa "em relação à terra":** a referência é o tipo (`circle` ou `differential`); o ícone do
  diferencial no menu de tipos é o círculo entre dois pontos de conexão, `o--(V)--o`.
- **`signs` (quantização):** `signHeight` (12–40 px, passo 2, padrão 30) e `signGap` (6–30 px,
  passo 2, padrão 20) movem os textos em passos de 2 px; os pontos de conexão ficam em
  (20, 0) e (20, 2P), com P = 10·max(1, round(`signHeight`/10)) — a altura é arredondada para
  a grade só para posicionar os pinos.
- **Nome do sinal** (`name`, tipos `name` e `signs`): obrigatório, identificador (letra, depois
  letras, algarismos ou `_`, até 24), não pode ser nome automático de nó (`N001`) nem `gnd`;
  único entre os medidores que o usam, voltímetros e amperímetros (sem distinguir maiúsculas). `v_C1` é desenhado v com
  índice C1. Erros traduzidos: `inspector.err.meterNameRequired`, `meterNameInvalid`,
  `duplicateSignal`.
- **Textos:** nunca giram nem espelham; o ponto de ancoragem gira com o componente e
  `labelAnchor(component, prefer)` escolhe `text-anchor`/`dominant-baseline` para que o texto
  cresça para o lado preferido na tela (o nome do tipo `name` fica acima e à direita do ponto;
  os textos do `signs` crescem para longe dos pontos), sem passar sobre o fio. O `bbox` contém
  os textos nas 8 orientações. Nenhum medidor usa vermelho.
- **EEVL Spice:** cartão `R<id> p n 1t` (`p 0` se em relação à terra). Com saída
  (`circle`+`output`, `amplifier`) ou nome (`name`, `signs`) sai também
  `E<id>_o <sinal> 0 <p> <n|0> 1` (VCVS ideal de ganho 1); para os tipos com nome, o nó do
  sinal é o próprio nome e o medidor age como um **rótulo de rede automático** (ver
  "Medidores com nome no Spice" na seção do amperímetro). As figuras
  identificam a série de um voltímetro com nome pelo nome. O layout guarda sempre
  `* @kind <id> voltmeter [style=..] [output=1] [name=..] [sh=.. sg=..]`, omitindo
  os padrões (circle, em relação à terra, sem saída). O designador é `RVM…`.
- **FastSim:** o pino de sinal mantém o id `v`. A saída do `circle` e do `differential` é opcional (`output`,
  padrão não, como no Spice); o `amplifier` tem sempre saída. Diferença de semântica: no Spice
  a saída é uma TENSÃO (um nó); no FastSim é um SINAL (porta de saída de sinal). Para o motor,
  o voltímetro do editor vira o sensor canônico `voltmeter`, com `grounded=1` quando em relação
  à terra (sem a porta `n`); a leitura é registrada pelo id (ou pelo nome) mesmo sem saída. Os demais
  parâmetros são só de desenho (o motor os ignora; o modelo em texto os preserva). No texto, o
  `circle` com saída ligada e nada conectado em `v` grava `output=1` (com `v` ligado a ligação
  já diz que há saída, e `output` não é gravado); ao gerar o diagrama a partir do texto, o
  `circle` tem saída se `v` estiver ligado ou se o texto disser `output=1`, de modo que a ida e
  volta preserva o pino.
- **FastSim, voltímetro com nome** (`name`, `signs`): não tem pino de sinal; age como um
  rótulo remoto. O sinal medido é publicado sob o nome e todo rótulo (`label`) com esse nome
  o recebe (`toNetlist` dá à rede desses rótulos o nome do medidor e liga `v` a ela;
  `attachNamedMeters` em `assets/js/fastsim/model.js`). No modelo em texto a rede chama-se o
  próprio nome (`VM1 = voltmeter(p=n2, v=vmid, grounded=1, name='vmid', …)`, `u=vmid` no consumidor; numa
  netlist o `v=` pode ser omitido), e ao gerar o diagrama a partir do texto os consumidores
  recebem rótulos com exatamente esse nome (`autoLayout` com `options.namedNets`). Colisões
  são erro claro, e os nomes são comparados sem distinguir maiúsculas/minúsculas, como no
  Inspetor: dois voltímetros com o mesmo nome (`vmid` e `VMid` colidem); nome igual ao id de
  um componente (`r3` e `R3`); rótulo ou rede cujo nome difere do sinal só em maiúsculas;
  rótulo com o nome numa rede física; rótulo com o nome numa rede que já tem produtor de
  sinal; `v` de um medidor com nome ligado a outra rede.
- **Sem compatibilidade com os medidores antigos** (decisão do autor; tudo é experimental):
  não há mais o tipo/alias `vprobe` no editor (Spice e FastSim), o designador `RVP`, a
  palavra `vprobe` no `* @kind`, as portas `plus`/`minus` do voltímetro, os quadros
  `fs-h`/`fs-probe` nem o `legacyDefault`/`renamedPorts` do contrato. Um parâmetro ausente
  recebe o padrão atual. O motor do FastSim também não tem mais `vprobe`: o texto e as sondas
  de fio usam `voltmeter(…, grounded=1)`.

#### Amperímetro compartilhado (implementado)

Um único componente `ammeter` nos dois editores, com o tipo de desenho no Inspector
(`symbolStyle`) e a geometria em `assets/js/editor/meter-symbols.js` (`ammeterSymbol`,
`ammeterTraits`, `validateAmmeterParams`, `AMMETER_STYLES`, `AMMETER_PARAM_STYLES`). Mede a
corrente que **entra em `p` e sai por `n`**.

| `symbolStyle` | Desenho | Sinal | Portas |
|---|---|---|---|
| `circle` (padrão) | círculo r 10 com A entre terminais de 10 px | `output` opcional (padrão não): pino de sinal abaixo | `p` (0, 10), `n` (40, 10), `out` (20, 30) se houver saída |
| `arrow` | só a seta sobre o fio e o nome em itálico acima | sem pino visível; o nome (obrigatório) é o sinal, como um rótulo automático | `p` (0, 10), `n` (40, 10) |
| `hall` | oval vertical pequeno em volta do fio, seta aberta depois do oval e sobre o fio | pino de sinal abaixo, sempre; `name` opcional | `p` (0, 10), `n` (40, 10), `out` (20, 30) |

- **Regras de desenho:** os três tipos têm 40 px entre os pontos de conexão; sem vermelho; setas
  abertas; no `circle` a polaridade é o ponto ao lado de `p`, e na seta e no Hall a própria seta
  dá o sentido (sem ponto); pinos múltiplos de 10 px (na grade nas 8 orientações) e nas bordas do `body`. Os textos
  (A, nome) seguem as mesmas regras do voltímetro (de pé, `labelAnchor`/`textAnchorAt`, dentro
  do `bbox`, sem passar sobre os fios nem entre si; `tests/ammeter.test.mjs`).
- **Parâmetros por tipo (`when`):** `output` só no `circle`; `name` só em `arrow` e `hall`. O
  nome segue as regras do voltímetro (identificador; `i_L1` é desenhado i com índice L1) e é
  **único entre voltímetros e amperímetros** (um só espaço de nomes de sinal, sem distinguir
  maiúsculas; o Inspetor compara entre os tipos que marcam `name` como `unique`).
- **Ids estáveis:** `p`, `n`, `out`. Trocar o tipo mantém os fios das portas comuns (círculo
  com saída ↔ Hall mantém também o fio do sinal) num só passo de desfazer.
- **Sem compatibilidade com o amperímetro antigo:** as portas `plus`/`minus`, o renderizador
  `meter` e a cor vermelha do terminal + deixaram de existir, sem aliases.
- **EEVL Spice:** o cartão continua `VAM<id> p n DC 0` (a corrente do ramo é a leitura). Com
  saída (`circle`+`output`, `hall`) ou nome (`arrow`, `hall` com nome) sai também
  `H<id>_o <sinal> 0 VAM<id> 1`: CCVS ideal de transresistência 1 Ω, isto é, **o nó do sinal
  vale 1 V por A** da corrente medida. É um nó de SINAL (fonte ideal, não carrega o circuito;
  não o use como alimentação). Com nome, o nó é o próprio nome; no `hall` com nome, a rede do
  pino `out` recebe esse nome. O layout guarda `* @kind <id> ammeter [style=arrow|hall]
  [output=1] [name=..]`, omitindo os padrões; ao ler o texto, o cartão `H<id>_o` volta para
  dentro do medidor **antes** de as fontes F/H absorverem seus ramos de controle. Cartão
  `H<id>_o` ausente ou diferente: aviso `bad-layout` e o medidor vira um círculo sem saída.
- **Medidores com nome no Spice** (voltímetro `name`/`signs`, amperímetro `arrow` e `hall`
  com nome) agem como **rótulos de rede automáticos**, como no FastSim: um rótulo (`netlabel`)
  com o mesmo nome liga outro componente ao nó do sinal, e na netlist o nó é o próprio nome
  (`buildDocumentNetlist` em `assets/js/editor/domains/analog.js`). Como os rótulos do Spice,
  o nome é comparado **sem distinguir maiúsculas** (`VB` liga ao sinal `vb`; o nó leva a grafia
  do medidor). No `hall` com nome, a rede do pino `out` também é o sinal. Ao gerar o diagrama a
  partir do texto (`parseNetlistText` em `analog-sync.js`), cada grupo de pinos de outros
  cartões no nó do nome recebe um rótulo com o nome (o medidor é o próprio rótulo; não se
  desenha fio até ele), e a ida e volta diagrama → texto → diagrama é idempotente e sem avisos
  (`tests/meter-labels.test.mjs`, com OP, AC e transiente de consumidores ligados pelo nome).
  Colisões são erro `duplicate-signal` claro: dois medidores com o mesmo nome; nome igual ao id
  de um componente; rótulo de outro nome na rede do sinal (inclusive a rede do `out` do Hall);
  rede do sinal ligada à terra ou aos terminais de medição do próprio medidor; duas redes de
  sinal de medidores fundidas. O nó do sinal continua sendo uma fonte ideal (não o use como
  alimentação).
- **Saída identificável:** `currentMeterOutputs(netlist)` e `currentMeterOf(nó, netlist)` em
  `assets/js/circuits/meter-signals.js` dizem se um nó é a saída de um amperímetro e qual
  `VAM…` a produz (só a forma exata `H<id>_o <nó> 0 <id> 1` conta). A detecção automática nas
  fontes controladas por corrente fica para a próxima etapa.
- **FastSim:** mesma geometria; o pino de sinal mantém o id `i` (o `out` compartilhado) e é
  um SINAL de verdade (a corrente, em A). Para o motor, o amperímetro do editor vira o sensor
  canônico `ammeter` (portas `p`, `n`, `i` sempre; `i` livre = sem saída), com `symbolStyle`,
  `name` e `output` só como dados de apresentação. No texto, `output=1` só é gravado para o
  círculo com saída ligada e nada em `i`. `arrow` com nome age como rótulo automático (publica
  o sinal sob o nome; rótulos com o nome o recebem); `hall` com nome publica o sinal na rede
  do seu pino, que recebe o nome (e rótulos com o nome ligam-se a ela; um rótulo de outro nome
  nessa rede é erro). Colisões como no voltímetro (sem distinguir maiúsculas), inclusive
  entre voltímetro e amperímetro.

### 3.5 Widgets

Widgets são componentes compartilhados do Canvas, não uma aplicação supervisória
separada.

#### Widgets de comando

Candidatos:

- Knob;
- Slider;
- Numeric input;
- Switch;
- Button;
- Selector;
- XY pad;
- Joystick, quando houver caso de uso.

No **FastSim**, um widget de comando é uma fonte de sinal e pode alimentar diretamente
portas de comando ou sinais do modelo. O tipo de saída segue o contrato do widget e da
porta: real, inteiro, booleano ou outro tipo suportado.

No **EEVL Spice**, o mesmo widget visual não deve criar automaticamente uma porta de
controle de parâmetro em qualquer componente. Esse mecanismo continua específico do
FastSim. Quando um widget de comando for oferecido no Spice, ele deve atuar por um
adaptador elétrico explícito e inspecionável — por exemplo, produzir uma tensão de
comando por uma fonte independente/comportamental — e conectar-se ao circuito como tal.

#### Widgets de visualização

Candidatos:

- Scope;
- XY Scope;
- Numeric Display;
- Gauge;
- Indicator / LED;
- Bar;
- Table/status, quando houver uso concreto.

No FastSim, esses widgets são sinks de sinal. No EEVL Spice, eles observam grandezas
elétricas/resultados através de probes/adaptadores, sem transformar o circuito em uma
rede de sinais abstratos.

### 3.6 Formas de onda e fontes: vocabulário compartilhado

DC/Constant, Step, Ramp, Sine, Pulse e outras formas de onda podem compartilhar
vocabulário, ícones, editores de parâmetros e pré-visualização quando a semântica
coincidir. Isso **não exige** que sejam itens independentes e idênticos nas duas paletas.

Exemplo: uma única Fonte de tensão pode selecionar forma senoidal como configuração do
componente; o FastSim pode reutilizar os mesmos metadados de forma de onda em um
gerador/fonte apropriado. Identidade única e paleta enxuta prevalecem sobre duplicação
de componentes por forma de onda.

### 3.7 Subcircuitos, submodelos e componentes compostos

A experiência visual de um bloco hierárquico também pode ser compartilhada:

- símbolo externo;
- nome e portas públicas;
- abrir/entrar no conteúdo;
- ícone de hierarquia;
- layout e exportação SVG.

A implementação interna continua específica: `.subckt`/netlist no Spice, submodelos
ou subsistemas no FastSim. Compartilhar a interação não implica compartilhar o formato
matemático.

## 4. Semântica das portas por workspace

| Família | EEVL Spice | FastSim |
|---|---|---|
| Componentes elétricos | terminais elétricos | portas físicas elétricas |
| Math functions | tensão de entrada/saída inicialmente | sinal tipado |
| Logic | níveis de tensão | booleano por padrão |
| Instrumentos | probes de V/I ou resultados | sinais/grandezas |
| Widgets de comando | adaptador elétrico explícito quando suportado | fonte de sinal |
| Widgets de visualização | observador/probe | sink de sinal |
| Mecânica/térmica | não pertence ao foco SPICE | portas físicas próprias |

No FastSim, sinais podem ser reais, inteiros, booleanos ou complexos e podem admitir
multiplicidade conforme o contrato. No EEVL Spice, Math functions e Logic não introduzem
uma nova rede de sinais: continuam inseridos no circuito elétrico.

## 5. Compatibilidade SPICE e portabilidade

A interface visual não deve prometer compatibilidade integral com todos os dialetos.
Cada bloco deve declarar sua estratégia de serialização e o conjunto de análises
suportadas.

Direção pretendida:

- Gain linear: fonte dependente tradicional quando possível;
- Sum/Product/Divide/Min/Max/Math Function/Logic: fonte comportamental ou expressão
  equivalente;
- Table: construção `TABLE` ou equivalente;
- Integrator: `LAPLACE` com `1/s` ou realização equivalente;
- Derivative: derivador filtrado, por exemplo `s/(1+s/ωf)`, via `LAPLACE` ou realização equivalente;
- Transfer Function: fonte dependente `LAPLACE` ou realização equivalente;
- Delay: o mesmo `LAPLACE` com a aproximação racional escolhida (`lag1`, `pade1`, `pade2`);
- Comparator: expressão comportamental com níveis elétricos explícitos (com `vs > 0`,
  `tanh` em vez do degrau).

O modelo gráfico EEVL deve armazenar a intenção semântica, não texto específico de um
único simulador. Exportadores para PSpice, LTspice, HSPICE, ngspice, Xyce ou outros
dialetos devem adaptar a sintaxe somente quando houver equivalência documentada.

Quando um dialeto não suportar um recurso, o exportador deve diagnosticar a limitação
ou usar uma realização equivalente validada. Nunca degradar silenciosamente o modelo.

Auditoria por dialeto das construções emitidas pelos blocos (ngspice-41 e sondas selecionadas no XyceNF 7.10.0,
verificados por execução; LTspice e PSpice apenas pela documentação) e o exportador `netlist-dialect.js`:
[SPICE-DIALECTS.md](SPICE-DIALECTS.md). Os resultados limitados do Xyce não retiram o diagnóstico
`dialect-unverified`.

## 6. Regras de paleta e Inspector

- Evitar variantes duplicadas que representam o mesmo conceito.
- Preferir um componente com modos, variantes ou quantidade de portas configuráveis.
- Sum, Product, Min e Max usam N entradas configuráveis.
- Divide usa exatamente `N` e `D`.
- Math Function respeita a aridade da função selecionada.
- Integrator e Derivative possuem uma entrada e uma saída; Integrator expõe a saída inicial `y0` e Derivative a largura de banda do filtro derivativo no Inspector.
- Comparator possui exatamente duas entradas.
- AND/NAND/OR/NOR/XOR/XNOR usam N entradas configuráveis.
- NOT possui exatamente uma entrada.
- Variantes puramente gráficas ficam no estilo/Inspector, não criam novo modelo.
  Implementado no EEVL Spice: `symbolStyle` do Gain (`triangle` | `square`) e do Sum
  (`box` com Σ | `circle`, junção somadora sem Σ, até 3 entradas: `in1` à esquerda, `in2`
  embaixo, `in3` em cima, sinais ao lado das setas), desenhados por `block-symbols.js`. A
  junção circular move pinos, mas mantém ids, ordem, sinais, conectividade e o cartão; por
  isso continua sendo estilo (os fios são re-roteados). Com mais de 3 entradas o círculo é
  recusado no Inspector e o símbolo volta ao bloco com Σ. Detalhes em
  [VISUAL-EDITOR.md](VISUAL-EDITOR.md#blocos-math-functions-e-logic-eevl-spice). Pendente no
  FastSim, que ainda não usa `block-symbols.js` para `gain` e `sum`.
- Sentido do sinal: corpos não direcionais (retângulo, quadrado, círculo do Sum) mostram
  pontas de seta nas entradas e na saída; triângulos e portas lógicas IEEE, já
  direcionais, não (`blockHasArrows` em `block-symbols.js`).
- Quando a alteração muda topologia ou semântica real, ela é configuração semântica,
  não apenas aparência.

## 7. Outras partes compartilhadas que não são componentes

A biblioteca de componentes deve trabalhar sobre a infraestrutura compartilhada do
editor, sem duplicá-la:

- Canvas, seleção, alinhamento, snap, roteamento e undo/redo;
- Inspector declarativo;
- símbolos SVG, estilos e temas;
- Presenter Mode e anotações;
- exportação vetorial;
- i18n;
- acessibilidade;
- preferências de cores/estilos de conexões;
- projetos, arquivos e persistência;
- resultados e figuras.

Esses recursos pertencem à infraestrutura do EEVL e são consumidores/apoio da biblioteca,
não itens adicionais da paleta.

## 8. Direção de implementação

A implementação deve começar por contratos pequenos e verificáveis:

1. extrair metadados e símbolos realmente comuns;
2. criar adaptadores Spice/FastSim sem mover a matemática para o renderer;
3. implementar Math functions simples já representáveis pelo motor;
4. implementar Logic e seus símbolos convencionais;
5. implementar/validar `LAPLACE` antes de habilitar Transfer Function no Spice;
6. compartilhar instrumentos e widgets progressivamente;
7. testar round-trip, conectividade, análise e exportação SVG em cada workspace.

Cada PR deve distinguir claramente o que já funciona do que permanece proposto.

### Estado

- **Implementado (EEVL Spice, itens 1, 3 e 4):** Math functions (Gain, Sum, Product, Divide, Min, Max, Math Function, Limiter, Table) e Logic (Comparator, AND, NAND, OR, NOR, XOR, XNOR, NOT) como componentes do pacote analógico, nas categorias *Math functions* e *Logic* da paleta. Cada bloco é um cartão `E<nome> <saída> 0 VALUE={…}` gerado por `compileBlock` (`assets/js/circuits/block-expressions.js`), simulável em ponto de operação, varredura DC e transitório. Símbolos simples no módulo compartilhado sem DOM `assets/js/editor/block-symbols.js`; descritores, cartão e reconhecimento em `assets/js/editor/domains/analog-blocks.js`.
- **Decisão de ida e volta:** a fonte de verdade é o cartão `E … VALUE` mais o comentário `* @block <id> <tipo> parâmetros`. O bloco só é reconhecido quando o cartão é exatamente a expressão compilada para aqueles parâmetros; um cartão editado à mão ou sem `@block` continua válido e simulável e é importado como escrito, como fonte comportamental genérica (`behavioral_source`), com diagnóstico (`block-mismatch`) quando havia metadados. Nenhuma equivalência é inferida para `VALUE`. Para `LAPLACE` (blocos dinâmicos), o cartão sem `@block` correspondente é importado do próprio H(s) como Transfer Function (ou Integrator/Derivative quando o texto é exatamente o desses blocos), sem mudar o modelo racional. Detalhes em [VISUAL-EDITOR.md](VISUAL-EDITOR.md#blocos-math-functions-e-logic-eevl-spice) e [API.md](API.md).
- **Implementado no FastSim (`divide` e `lut`, tabela 1-D):** Divide com `N` e `D` fixos e política explícita de denominador nulo (`zero`: erro, limitar a ±eps ou zero); Table como tabela 1-D com método e extrapolação. Detalhes e limites em [FAST-SIM.md](FAST-SIM.md), seção 4 ("Divisão e tabela 1-D").
- **Implementado (EEVL Spice, item 5):** fonte dinâmica `E … LAPLACE {v(a[,b])} = {H(s)}` (modelo puro `assets/js/core/rational-tf.js`, realização em `assets/js/circuits/laplace-source.js`; DC = H(0), integrador com diagnóstico `LAPLACE_DC_SINGULAR`, AC = H(jω), transitório com o mesmo integrador do circuito), validada em [validation/laplace-source.md](validation/laplace-source.md), e os blocos Integrator (`math_integrator`, 1/s, saída inicial `y0` em V escrita como `.ic` no nó de estado; exportada como `.ic` + `IC=` para ngspice/Xyce, verificada no ngspice-41 e parcialmente no XyceNF 7.10.0, com a primeira amostra de saída sob UIC zerada; veja [cross-check](validation/benchmarks/spice-expression-cross-check-20261210.md)), Derivative (`math_derivative`, filtrado s/(1+s/ωf), `ff` em Hz) e Transfer Function (`math_transfer_function`, `num`/`den`, SISO) em *Math functions*. Exportação: LTspice/PSpice com `LAPLACE` nativo (não verificado), ngspice/Xyce com a realização linear (ngspice verificado; Xyce parcialmente verificado em casos selecionados); ver [SPICE-DIALECTS.md](SPICE-DIALECTS.md). Equivalentes no FastSim: `integrator` (`y0` ↔ `x0`) e `tf`. Importação de texto: um cartão `E<n> <saída> 0 LAPLACE {v(a)} = {H(s)}` sem `@block` vira Transfer Function com `num`/`den` extraídos de H(s) (Integrator/Derivative só para o texto exato que esses blocos escrevem); entrada diferencial ou saída não referida ao terra continuam recusadas com `unsupported-laplace`. Os nós internos `__eevl_lap_*` ficam ocultos nas listas de resultados do editor (só apresentação; `assets/js/circuits/internal-nodes.js`). O Transfer Function tem nome de apresentação `name` (padrão `G`; símbolo `<name>(s)`), que não altera H(s), o cartão nem a simulação. **Pendência:** o `tf` do FastSim ainda não tem esse nome; a ser decidida, sem mudar o motor.
- **Implementado:** AC de pequeno sinal das fontes comportamentais `VALUE` (blocos Math/Logic e `behavioral_source`), linearizado no ponto de operação, com recusa explícita `AC_BEHAVIORAL_NONDIFFERENTIABLE` em limiares e pontos não diferenciáveis ([NONLINEAR-DC.md](NONLINEAR-DC.md#ac-de-fontes-comportamentais)).
- **Implementado (EEVL Spice):** suavização `vs` das portas e do Comparator (seção 3.3; `smoothLogic` em `block-expressions.js`, testes `tests/logic-smooth.test.mjs`, comparação com o ngspice-41 em ponto de operação e AC) e o bloco Delay (`math_delay`, seção 3.2; testes `tests/editor-delay-block.test.mjs`). Exemplos *SR latch* e *Master-slave D flip-flop* com portas suavizadas e um Delay `lag1` por porta, validados em `tests/logic-latches.test.mjs` ([VISUAL-EDITOR.md](VISUAL-EDITOR.md#latches-e-flip-flops-por-portas-suavizadas)). Isso é aproximação analógica: lógica por eventos continua dependendo do motor híbrido do ROADMAP.
- **Implementado (EEVL Spice):** blocos Latch (SR, D) e Flip-flop (D, JK, T; borda de subida/descida; PRE/CLR assíncronos opcionais) na paleta Logic, como instância `X` e `.subckt` gerado com portas suavizadas e Delay `lag1` (seção 3.3, "Latch e Flip-flop"); validados em `tests/logic-latch-flipflop-blocks.test.mjs` (instantes iguais aos dos exemplos por portas e comparação opcional com o ngspice-41). FastSim: pendente, com proposta.
- **Proposto, não implementado:** itens 2, 6 e 7 para os demais workspaces; suavização equivalente no FastSim (as portas de lá continuam booleanas).

Próximas etapas dos medidores e das fontes controladas: [METERS-CONTROLLED-SOURCES-HANDOFF.md](METERS-CONTROLLED-SOURCES-HANDOFF.md).

### Op-amp: símbolo

O símbolo do Op-amp (EEVL Spice e FastSim) sempre mostra `+` e `−` nas entradas de sinal. A única variação de símbolo é ter ou não as alimentações visíveis (`supply` = `none` | `pins`, nos níveis 1 e 2 do Spice). O parâmetro `symbolStyle` (marcas ligadas/desligadas) ficou oculto e sem efeito; arquivos antigos que o guardam continuam abrindo.

### IGBT (EEVL Spice)

`igbt` (pinos `c`, `g`, `e`; parâmetros `vth`, `kp`, `bf`): instância `XZ1 c g e EEVL_IGBT Vth= Kp= Bf=` do subcircuito de `generic-ic-models.js` (NMOS comandando um PNP, modelo de Hu, mais diodo de corpo), com `* @kind Z1 igbt` para voltar como o mesmo componente na importação.

### Op-amp Spice, nível 3 · Detalhado

`modelLevel` = `detailed-opamp`: além de `gain`, `gbw` e `rout`, tem `vos` (offset), `ib` (polarização, por entrada), `rin` (resistência diferencial), `sr` (slew rate) e `cmrr` (dB). Escreve `X<id> … EEVL_OPAMP3 …` com o subcircuito de `generic-ic-models.js` e `* @kind <id> opamp_no_power level=detailed supply=none|pins`; a importação devolve o mesmo componente. O nível não existe no FastSim (decisão do autor: só níveis 1 e 2).

## Giro de 45° (R, L, C e diodo)

Só resistor, capacitor, indutor e diodo (2 terminais; no FastSim o pino térmico do diodo gira junto) aceitam o campo `tilt: true`: a rotação continua em 0/90/180/270 e `tilt` soma +45° (horário) em torno do pivô. Os pinos reais são arredondados para a grade de 10 px, simétricos em relação ao pivô, e a vista estica ou encurta os terminais do símbolo até eles. Ação "Girar 45°" (Shift+R, menu de contexto, botão da barra e da barra inferior esquerda no celular); com `tilt` ativo, cada nova ação gira +90° e desliga o `tilt`. Espelhar e inverter na vertical mantêm o `tilt`. No Spice o layout fica em `* @pos <id> x y r<rot> [m] [t]`. Implementação: `TILTABLE`, `tiltedPoint`, `placementAfter(..., 'rotate45')` em `document.js`, comando `rotate45` em `commands.js`, `tiltedMatrix` em `view/geometry.js`.

## Texto exibido no símbolo (`display.text`)

Todo componente com rótulos (menos notas, desenhos e rótulos de rede) tem, no fim do painel de propriedades, o campo "Texto no símbolo". Vazio = escrita automática (valor do componente). Preenchido, o texto substitui o texto do valor ao lado do símbolo (nome e parâmetros mostrados continuam). Texto com `$...$` é desenhado como fórmula LaTeX vetorial (mesmo motor das notas do desenho, `renderCanvasNote`; o desenho é refeito quando a fórmula termina de carregar). Guardado em `display.text` (até `DISPLAY_TEXT_MAX` = 200 caracteres; campo ausente quando vazio, então arquivos antigos não mudam) e, no EEVL Spice, em `* @display <id> … text=<texto codificado>`. Comando: `setDisplay(id, {text})`, com `''` para limpar.

## R, L, C: mesmos estilos e rótulos nos dois simuladores

Resistor, capacitor e indutor do FastSim ganharam `symbolStyle` com os mesmos estilos do EEVL Spice (resistor: zigue-zague/retangular; capacitor: placas paralelas/polarizado; indutor: núcleo de ar/magnético), desenhados em `fastsim-view.js` e escolhidos pelos mesmos ícones do inspetor. O parâmetro fica por último em `params` (o primeiro continua sendo o valor posicional do modelo em texto). Os rótulos do painel são os mesmos: "Valor", "Condição inicial" (unidade V ou A no rótulo) etc.; os nomes internos `ic` (Spice) e `v0`/`i0` (FastSim) não mudam, então nenhum arquivo é convertido.

## Ganho e soma: mesmos estilos nos dois simuladores

O ganho do FastSim aceita `symbolStyle` = `triangle` (padrão) | `square` e a soma = `circle` (padrão) | `box` (bloco com Σ), as mesmas variantes de `BLOCK_SYMBOL_STYLES` (`block-symbols.js`, usado pelo EEVL Spice), com os mesmos ícones e nomes no painel. O parâmetro fica por último em `params`. Os identificadores internos (`gain` × `math_gain`, `sum` × `math_sum`) não mudam e nenhum arquivo é convertido; só os rótulos do painel e da paleta são unificados.

### Somador: 4 layouts em ícones (+ 1 só do FastSim)

`symbolStyle` do somador: `circle` (2 entradas: atrás e embaixo), `circle-tb` (2: em cima e embaixo), `circle3` (3: atrás, embaixo e em cima), `box` (4 ou mais, com Σ) e, **somente no FastSim**, `circle-sigma` (1 entrada vetorial, círculo com Σ; equivale a `over=elements`). O layout define o número de entradas: escolher o layout ajusta os sinais e mudar a quantidade/sinais escolhe o layout que cabe. Geometria compartilhada em `block-symbols.js` (`circleStyleFor`). Arquivos antigos: `circle` com 3 entradas vira `circle3`; 4 ou mais, `box`. No FastSim as portas do somador de 2/3 entradas mudaram de lugar: fios de arquivos antigos podem precisar de reroteamento.

### FastSim: pinos de 1 ponto da grade; multiplicador e divisor sem círculo

No FastSim os blocos ganho, somador, multiplicador e divisor têm pinos (hastes) de 10 px, 1 ponto da grade. O ganho tem moldura 60 x 40; o somador circular, 60 x 60 com círculo de diâmetro 30 (3 pontos da grade, raio 15) centrado em (30, 30); o somador em caixa (`box`) usa a moldura de 60 px de largura. (O desenho do EEVL Spice não mudou.)

`symbolStyle` do multiplicador (`product`): `square` (padrão; 2 entradas: esquerda e embaixo), `square3` (3: esquerda, embaixo e em cima) e `rect` (retângulo de cantos arredondados, 2 ou mais entradas, todas no lado esquerdo, saída à direita; 4 pontos da grade de largura, como o divisor `rect`). O layout define o número de entradas `n` (como no somador); `n` >= 4 é sempre `rect`. `symbolStyle` do divisor (`divide`): `square` (padrão; N à esquerda, D embaixo) e `rect` (N e D à esquerda). Ambos sem círculo, com cantos arredondados; os arquivos antigos, sem `symbolStyle`, abrem com o padrão. Os ids dos pinos (`u1..un`, `y`, `n`, `d`) não mudam.

**Ligação direta de sinal:** uma saída de sinal cujo pino cai exatamente no mesmo ponto da grade que uma entrada de sinal de outro componente liga-se a ela sem fio, como nos pinos elétricos (`coincidences` em `assets/js/editor/document.js`; vale após mover, girar, espelhar e carregar). Entrada com entrada, saída com saída e dois drivers na mesma rede continuam recusados.

### 45°: correções (perninha, posicionamento, textos, atalhos)

- O pino na grade nunca cai **dentro** do terminal do símbolo (folga de 1,5 px): quando cairia, vai um passo de 10 px para fora e o terminal é esticado; assim a perninha não passa do nó de conexão.
- **Posicionando** R/L/C/diodo: Shift+R (computador) ou o botão 45° da barra de posicionamento (celular; barra principal no FastSim) inclinam o fantasma; o componente é inserido inclinado (`tilt`).
- **Textos** (nome/valor) de um componente a 45° ficam nas duas diagonais do corpo (`ur`/`ll` para corpo "\\", `ul`/`lr` para corpo "/"), perto do meio do corpo.
- Copiar/colar/recortar/duplicar/desfazer/selecionar tudo também funcionam com o foco na página (não só no canvas). Um item de desenho/texto que está num grupo seleciona o grupo todo (por projeto).
- **F5** simula nos dois simuladores e no Scripts; **Ctrl+R** pergunta antes de recarregar, nos três e no Lecture (`assets/js/ui/reload-guard.js`).

## Miniaturas de estilo = símbolo real; setas; Op-amp; componente sobre fio

- As miniaturas do seletor de estilo (inspetor) são o **próprio símbolo desenhado pelo canvas** (`thumbnail(type, 1, null, params)` do `editor-view.js`, com `descriptor.derive` aplicando o que o layout implica, p. ex. nº de entradas do somador). Os caminhos escritos à mão em `inspector.js` ficam só como reserva.
- Somador em círculo: o terminal de entrada vai até o círculo (sem trecho vazado) e a seta é a mesma `openArrow` de ganho, transferência etc. (Spice e FastSim).
- Op-amp: só existe o símbolo com `+` e `−` (`symbolStyle: opamp-marked`); a opção sem sinais foi removida. O ícone só varia a alimentação.
- Componente solto sobre um fio (`joinPortsToWires`): agora também após setas/nudge e ao colar/duplicar, além de inserir e arrastar.
## Spice nível 3 dos transistores (MOSFET e IGBT)

- MOSFET (`modelLevel: mos-level3`) e IGBT (`modelLevel: detailed`) viram **uma instância `X`** dos subcircuitos `EEVL_NMOS3`/`EEVL_PMOS3`/`EEVL_IGBT3` (`assets/js/circuits/generic-ic-models.js`), marcada por `* @kind <id> <tipo>` para o ida e volta texto ↔ grafo.
- Entram as capacitâncias (Cgs/Cgd/Cds; Cge/Cgc/Cce) e o diodo de corpo com tempo de trânsito `Tt` (recuperação reversa). Capacitâncias nunca são 0 neste nível (são elementos do subcircuito); por isso os parâmetros são `cgs3/cgd3/cds3`, separados de `cgs/cgd` do nível 1.
- Sem indutâncias de terminais e sem Rg (decisão do usuário). Testes: `tests/editor-spice-level3.test.mjs`.

### 45°: arredondamento e fantasma (resistor/indutor um passo para dentro)

- Resistor e indutor (60 px) arredondam o pino **para baixo** (um passo de grade a menos nos dois lados: 20/20 do pivô em vez de 30/30); a vista corta o símbolo com `clipPath` exatamente no pino, sem terminal. Capacitor e diodo mantêm o arredondamento para fora (terminal esticado). `ROUND_DOWN` e `snapSym(v, down)` em `document.js`.
- O **fantasma** de posicionamento usa o mesmo `tiltedParts` do componente colocado, então os terminais finais já aparecem durante o giro (Shift+R / botão 45°).

### Barra de seleção: copiar e lixeira

A barra `#selbar` (`toolbar.js`) ganhou, depois de "inverter na vertical", **Duplicar** (ícone de copiar; `view.duplicate()`, igual a Ctrl+D) e **Excluir** (ícone `trash`, vermelho). Aparece no celular e no computador (canto inferior esquerdo da tela); no celular com o teclado de setas visível a barra sobe acima dele. Chaves i18n `duplicate`/`duplicateTip` nos dois `locales.json`.

## "Buscar na pasta" (Spice, fatia 1)

- Botão **Buscar na pasta…** no topo da paleta e no inspetor do diodo abre um diálogo (`experiments/circuit-editor/folder-search.js`) com o catálogo da pasta aberta (`folderCatalog` em `folder-core.js`): `.model` globais (D, NPN, PNP, NMOS, PMOS) e subcircuitos de nível superior, com busca por nome/arquivo/pino e filtro por tipo.
- Da paleta: subcircuito vira instância (`.include` + `X`, como na aba Pasta); modelo vira um dispositivo `D`/`Q`/`M` com `.include`, tudo em UMA entrada de desfazer. Do inspetor do diodo (tipo fixo em diodo): o item escolhido vira o modelo da pasta (`folder-diode`).
- `suggestPinRoles(ports)` sugere papéis dos pinos por nome (`IN+`, `OUT`, `VCC`…) para a tabela editável da próxima fatia. **Ainda não feito**: nível "da pasta" para BJT/MOSFET (mantendo a referência ao arquivo), tabela de pinos editável e o lado FastSim (modelos JSON).

### Spice: modelo da pasta também para BJT e MOSFET

O nível "Modelo SPICE da pasta" do diodo (`folder-diode`) vale agora para o **BJT** (`bjtModel: folder-bjt`) e o **MOSFET** (`modelLevel: folder-mos`). A tabela `FOLDER_MODEL` (`analog.js`, por id de descritor) diz qual parâmetro/valor seleciona o nível, o tipo de `.model` aceito (`D`, `NPN`, `PNP`, `NMOS`, `PMOS`) e quais valores vêm do arquivo. Com o nível da pasta esses campos **não aparecem** no inspetor (`hideWhen` em `isParameterActive`, definido a partir de `FOLDER_MODEL[...].params`); ficam só o estilo, o modelo escolhido, `W`/`L` do MOSFET e as sondas do diodo. Os valores locais continuam no componente. Netlist: cartão com o nome do modelo + `.include "<arquivo>"` + `* @params <id> <nível> libraryFile=… libraryModel=…`; no MOSFET `W=`/`L=` continuam no cartão. Ao reabrir, os valores vêm do arquivo (não há cópia local para "voltar": diferente do diodo, que guarda os valores locais). Se o cartão for editado à mão com outro modelo, a referência velha é descartada (`stale-library-reference`).

`folder-core.js`: `assignModelText` / `validateModelSelection` (generalizam as versões do diodo, que continuam existindo; checam que o tipo do modelo combina com o componente, p. ex. um PNP não serve num NPN) e `folderReference`. O botão "Buscar na pasta" (paleta) agora insere D/Q/M **já como modelo da pasta**, e o inspetor mostra o seletor "Modelo da pasta" também em BJT e MOSFET (opção `folderModelOf` do inspetor).

### Buscar na pasta: aplicação imediata, ícones e rótulos
- Escolher um modelo em "Buscar na pasta…" no inspetor (diodo, BJT, MOSFET) **aplica no componente na hora** (mesmo caminho do OK); se faltar algo, o diálogo informa o erro.
- `sameSymbol` (param do esquema): grupos de opções que desenham o mesmo símbolo; a fileira de ícones mostra um só por grupo (diodo: `automatic-diode`/`standard-diode`). O `<select>` continua listando todas.
- Inserir subcircuito/modelo da pasta usa nós livres (`freeNodes`, `N001…`), sem criar rótulos de pino automáticos.

## Painel de pastas e ações de arquivo

- `assets/js/ui/folder-panel.js` é o painel de Pasta (sessão no navegador + pasta do computador) do FastSim. `experiments/circuit-editor/folder-panel.js` (EEVL Spice) e `experiments/scripts/app.js` (EEVL Scripts) ainda têm implementações próprias da árvore, por causa de recursos específicos (bibliotecas `.include`/`.lib` no Spice; vínculo com as abas no Scripts). A unificação é gradual.
- O mesmo painel serve ao EEVL Lecture no modo de oferta: com `onChoose` no lugar de `onOpen` e `getSave`, ele não mostra os botões de salvar, e cada arquivo é entregue como `{name, path, from, root, read}`, por clique, pelo menu da linha (`entryItems`) ou arrastado (`dragType`, `onDrag`). `sessionDb` mostra os arquivos que outro aplicativo guarda no navegador, `find({from, path, root})` reencontra um arquivo e `onRefresh` avisa que a lista foi relida. Sem `onChoose`, nada muda.
- `assets/js/ui/folder-actions.js` é a parte já comum: **Renomear, Duplicar e Excluir** itens da árvore (ícones ao passar o mouse, menu de contexto com botão direito, tecla de menu ou pressão longa no toque). Textos em pt-BR, en e es no próprio módulo, para os aplicativos dizerem o mesmo. Usado no FastSim e no Spice; o Scripts migra na etapa seguinte (hoje tem a mesma funcionalidade com textos próprios). Testes: `tests/folder-actions.test.mjs`.
