# Simulador rápido de sistemas chaveados (tipo PSIM/Simulink) — contrato de trabalho

Estado: **experimental, em implementação** (branch `feat/fast-sim`). Este documento é o contrato
entre o motor (`assets/js/fastsim/`), a ponte de scripts (`assets/js/script/exec/function-module.js`),
o domínio do editor (`assets/js/editor/domains/fastsim*.js`) e o aplicativo (`experiments/fast-sim/`).
Não substitui o simulador SPICE (`experiments/circuit-editor/`), que usa MNA completa e modelos de
dispositivos; aqui os modelos são simplificados para velocidade, conforme o item 8 de
[ANALOG-SPICE-PLAN.md](ANALOG-SPICE-PLAN.md) ("não impor MNA a diagramas causais").

## 1. Ideia numérica

- **Rede linear por partes (PWL).** Elementos físicos (elétricos, mecânicos rotacionais e térmicos)
  são lineares; chaves e diodos são resistências `Ron`/`Roff` (mais fonte `Vf` em série quando
  conduzem). Para cada combinação de estados das chaves (topologia) a rede é um sistema LTI
  `dx/dt = A x + B u`, `y = C x + D u`, com `x = [i_L; v_C]` (ou análogos mecânico/térmico).
- **Construção de A,B,C,D por topologia.** Indutores viram fontes de corrente de valor `x_k`,
  capacitores viram fontes de tensão de valor `x_k`; resolve-se a rede resistiva por MNA densa
  (`msolve` de `assets/js/core/matrix.js`) para cada coluna unitária de `[x; u]`, obtendo `v_L`
  (→ `di/dt = L^{-1} v_L`, com matriz de indutâncias acopladas) e `i_C` (→ `dv/dt = C^{-1} i_C`),
  além das saídas medidas (tensões entre nós, correntes de ramos, corrente em cada chave).
- **Discretização exata (ZOH) em cache.** `Ad = e^{A h}`, `Bd = ∫ e^{A τ} dτ B` via `c2d` de
  `assets/js/core/control.js`. O par `(Ad, Bd, C, D)` é guardado em um `Map` com chave igual à
  string de estados das chaves. Em regime, um passo é só `x ← Ad x + Bd u` (explícito, estável
  mesmo com `Roff` grande). Limite de cache configurável (padrão 4096 topologias, LRU).
- **Diodos/comutação natural.** Após escolher a topologia pelos comandos, verifica-se a
  consistência dos diodos **no início e no fim de cada passo** (corrente direta negativa em diodo conduzindo ou tensão direta positiva
  acima de `Vf` em diodo bloqueado). Inconsistência → troca de estado e repetição do passo
  (máx. `maxSwitchIter` = 8 iterações).
- **Separação de dinâmicas (multitaxa).** Cada domínio físico forma uma rede separada (domínios
  não se conectam diretamente no editor). Rede elétrica a cada `dt`; rede mecânica a cada
  `mechDecimation·dt`; rede térmica a cada `thermalDecimation·dt`, com potência injetada média no
  intervalo. Acoplamentos entre domínios (torque do motor, fonte de força contraeletromotriz,
  perdas → fluxo térmico, temperatura → parâmetro) são entradas `u` mantidas constantes no passo
  da rede que as recebe (atraso de um passo do domínio mais lento; documentado como limitação).
- **Blocos de sinal (causais).** Ordenação topológica; blocos com estado (integrador, FT contínua)
  quebram laços algébricos; laço algébrico sem estado → erro explícito. FTs contínuas são
  discretizadas exatamente com `dt` (ZOH na entrada); FTs discretas rodam no seu `Ts`.
- **Comutação PWM.** Instantes de comutação ficam quantizados em `dt` (limitação v1; o passo deve
  ser ≪ período de chaveamento, p. ex. `dt = 1/(100·fsw)` ou menor).

## 2. Unidades e analogias

| Domínio | "Tensão" (esforço) | "Corrente" (fluxo) | R | C | L |
|---|---|---|---|---|---|
| elétrico | V | A | Ω | F | H |
| mecânico rotacional | velocidade angular ω (rad/s) | torque (N·m) | 1/B (atrito viscoso B em N·m·s/rad) | inércia J (kg·m²) | 1/k (mola) |
| térmico | temperatura (°C) | potência (W) | Rth (K/W) | Cth (J/K) | — |

O nó de referência mecânico é a carcaça parada (ω = 0); o térmico é o nó de 0 °C, e a temperatura
ambiente entra por fonte de "tensão" `Tamb`.

## 3. Formato do modelo (`eevl-fastsim-model`, versão 1)

```js
{
  format: 'eevl-fastsim-model', version: 1,
  name: 'inversor-motor', title: {en, 'pt-BR', es}, description: {...},
  constants:  { fsw: 10000 },                 // de compilação: só números (ou matrizes number[][])
  parameters: { Vdc: { value: 600, unit: 'V', description: '...' } },  // por simulação, editáveis
  states:     { S0: 'zeros(1,8)' },           // valores iniciais de estados de scripts (expressões)
  scripts: {
    init: '...',        // Script Studio: roda antes da simulação; vê constants e parameters
    functions: '...',   // funções chamadas pelos blocos de script durante a simulação
    post: '...'         // roda após; vê workspace do init + sinais registrados (vetores coluna) + t
  },
  simulation: { tStop: 0.5, dt: 1e-6, mechDecimation: 10, thermalDecimation: 1000,
                decimation: 10, maxSwitchIter: 8, cacheLimit: 4096 },
  diagram: <documento eevl-editor-document v4 do editor> ,   // layout interno + componentes + fios (tipos do editor: sum3, mux4...)
  netlist: { components: [ {id, type, params, ports:{porta: 'nome-da-rede'}} ] },  // alternativa a `diagram` (ver abaixo)
  external: { ports: [ {id, kind, domain, side, offset} ], symbol: {...} },  // layout externo
  submodels: { <tipo>: <modelo eevl-fastsim-model> }          // netlist generalizada hierárquica
}
```

- **Parâmetros de componentes** podem ser número ou **expressão** (string) no idioma do Script
  Studio, avaliada no workspace após o `init` (ex.: `'Vdc/2'`, `'Kp_id'`, `'[1 2; 3 4]'`). A ponte
  acrescenta ao final do `init` atribuições geradas `fsp__<k> = <expr>;` e lê os valores do
  workspace; nunca usa `eval`/`Function`.
- **Submodelos:** um componente cujo `type` é chave de `submodels` (ou de uma biblioteca) é
  expandido (achatado) recursivamente; portas externas do submodelo se ligam aos nós internos de
  componentes `port` de mesmo `name`. Parâmetros do componente pai substituem `parameters` do filho.
- **Sinais:** valores `Float64Array` com largura (`width`) ≥ 1; tipo `dtype` ∈
  `real | bool | int | complex` (complexo intercalado re,im). bool/int são números arredondados.

## 4. Biblioteca de componentes (tipos do domínio `fastsim`)

Portas: `e` = elétrica (`kind:'electrical', domain:'electrical'`), `m` = mecânica
(`kind:'electrical', domain:'mechanical'`), `th` = térmica (`kind:'electrical', domain:'thermal'`),
`in`/`out` = sinal (`signal-in`/`signal-out`, `domain:'signal'`).

| Tipo | Portas | Parâmetros |
|---|---|---|
| `ground` | e: `p` | — |
| `resistor` | e: `p`,`n` | `R` |
| `inductor` | e: `p`,`n` | `L`, `i0`, `rpar` (resistência em paralelo; 0 = nenhuma; necessária para indutores em série/corte de indutores) |
| `capacitor` | e: `p`,`n` | `C`, `v0` |
| `vdc` | e: `p`,`n` | `V` |
| `vsine` | e: `p`,`n` | `Vpk`, `f`, `phase` (graus), `offset` |
| `vsine3` | e: `a`,`b`,`c`,`n` | `Vll` (rms linha), `f`, `phase` |
| `idc` | e: `p`,`n` | `I` |
| `vcontrolled` | e: `p`,`n`; in: `u` | `gain` |
| `icontrolled` | e: `p`,`n`; in: `u` | `gain` |
| `switch` | e: `p`,`n`; in: `g` | `Ron`, `Roff` |
| `diode` | e: `a`,`k` | `Ron`, `Roff`, `Vf` |
| `igbt` | e: `c`,`e`; in: `g`; th: `j` (opcional) | `Ron`, `Roff`, `Vce0`, `rce`, `Vf`, `rf`, `Eon`, `Eoff`, `Err`, `Vref`, `Iref`, `Rth_jc`, `Cth_j` (0 = sem capacitância de junção), `Tj0` |
| `voltmeter` | e: `p`,`n`; out: `v` | — |
| `ammeter` | e: `p`,`n`; out: `i` | — |
| `induction_motor` | e: `a`,`b`,`c`; m: `shaft` | `Rs`, `Rr`, `Ls` (dispersão), `Lr` (dispersão), `Lm`, `p` (pares de polos), `J`, `B` |
| `mech_ground` | m: `p` | — |
| `inertia` | m: `p` | `J`, `w0` |
| `friction` | m: `p`,`n` | `B` |
| `torque_source` | m: `p`,`n`; in: `u` | `gain` |
| `speed_sensor` | m: `p`; out: `w` | — |
| `torque_sensor` | m: `p`,`n`; out: `T` | — |
| `thermal_ground` | th: `p` | — |
| `ambient` | th: `p` | `T` (°C) |
| `thermal_resistor` | th: `p`,`n` | `R` |
| `thermal_capacitor` | th: `p` | `C`, `T0` |
| `heatsink` | th: `p` | `Rth`, `Cth`, `Tamb` |
| `temp_sensor` | th: `p`; out: `T` | — |
| `constant` | out: `y` | `value` (escalar/vetor) |
| `step` | out: `y` | `t0`, `before`, `after` |
| `sine` | out: `y` | `amp`, `f`, `phase`, `offset` |
| `ramp` | out: `y` | `slope`, `t0` |
| `carrier` | out: `y` | `f`, `min`, `max`, `phase` (triangular) |
| `gain` | in: `u`; out: `y` | `K` (escalar ou matriz) |
| `sum` | in: `u1..un`; out: `y` | `signs` (ex. `'+-'`) |
| `product` | in: `u1`,`u2`; out: `y` | — |
| `tf` | in: `u`; out: `y` | `num`, `den` |
| `dtf` | in: `u`; out: `y` | `num`, `den`, `Ts` |
| `integrator` | in: `u`; out: `y` | `x0`, `lower`, `upper` |
| `saturation` | in: `u`; out: `y` | `lower`, `upper` |
| `quantizer` | in: `u`; out: `y` | `q` |
| `zoh` | in: `u`; out: `y` | `Ts` |
| `delay` | in: `u`; out: `y` | `Ts`, `x0` (atraso unitário discreto) |
| `compare` | in: `a`,`b`; out: `y` (bool) | `op` (`>`,`<`,`>=`,`<=`) |
| `not` | in: `u`; out: `y` | — |
| `pwm` | in: `m`, `c`; out: `g`, `gn` | `deadTime` (s) — `g = m > c`, `gn` complementar com tempo morto |
| `mux` | in: `u1..un`; out: `y` | `n` |
| `demux` | in: `u`; out: `y1..yn` | `n` |
| `abc2dq` | in: `abc`, `theta`; out: `dq` | — (transformação de Park invariante em amplitude) |
| `dq2abc` | in: `dq`, `theta`; out: `abc` | — |
| `script` | in: `u1..un`; out: `y1..ym` | `fn` (nome), `nin`, `nout`, `Ts` (0 = cada passo), `state` (nome em `states`) |
| `probe` | in: `u` | `name` (registra o sinal para o `post` e gráficos) |
| `net_label`, `th_label`, `goto`, `from` | e / th / in / out (porta `relay`) | `name` — rótulos de rede do editor (`netLabel`): mesmo nome = mesma rede, sem fio; `goto` recebe o sinal do driver e `from` o entrega às entradas. Só nomeiam redes: são removidos do netlist de simulação. Nomes de rótulos elétricos e de sinal devem ser distintos (um só espaço de nomes). |
| `port` | e/m/th/in/out conforme `portKind` | `name`, `portKind` (porta externa de submodelo) |

**Bloco de script:** chama a função `fn` do `scripts.functions` como
`[y1, ..., ym, S] = fn(u1, ..., un, t, S)`; `S` é vetor real persistente do bloco, iniciado pela
expressão `states[state]`. Os argumentos são vetores coluna reais (`width` da porta).

## 5. APIs dos módulos

`assets/js/fastsim/network.js`
- `createNetwork({domain, nodes:[name], elements:[...]})` — elemento:
  `{id, kind:'R'|'L'|'C'|'V'|'I'|'SW'|'D', a, b, value, ...}`; `SW`: `{ron, roff}`; `D`: `{ron, roff, vf}`;
  `L`: `{value, i0}` (indutâncias mútuas: `{kind:'M', l1, l2, value}`); `C`: `{value, v0}`;
  `V`/`I`: `{input: k}` (índice em `u`). Medições: `addProbe({id, type:'v', a, b})`,
  `addProbe({id, type:'i', element})`.
- Retorna `{nx, nu, ny, x0(), switchIds, diodeIds, stateNames, inputNames, outputNames,
  stepper(dt, {cacheLimit, maxSwitchIter})}`.
- `stepper.step(x, u, switchStates:Uint8Array, out?:Float64Array)` → atualiza `x` in place,
  ajusta diodos (em `stepper.diodeStates`), escreve `y` (saídas no fim do passo) em `out`; retorna
  `{iterations, topologyKey}`. `stepper.output(x, u, out)`; `stepper.stats()` →
  `{topologies, cacheHits, cacheMisses, buildMs}`.

`assets/js/fastsim/devices.js` — modelos auxiliares sem rede: perdas do IGBT
(`igbtConductionLoss`, `switchingEnergy`), `inductionMotor(params)` → `{electricalElements,
derivatives(state, iabc, w_m) → ..., torque(state, iabc), emf(state, w_m)}` (modelo "tensão atrás
da indutância transitória": por fase `R = Rs + (Lm/Lr_total)²·Rr`, `L = σ·Ls_total`,
fonte `e = (Lm/Lr)(−Rr/Lr + jω)ψr`).

`assets/js/fastsim/blocks.js` — `BLOCKS[type] = {init(params, ctx), output(state, inputs, t, ctx),
update(state, inputs, t, ctx), feedthrough:boolean, sampleTime(params)}`.

`assets/js/fastsim/model.js` — `validateModel`, `flattenModel(model, library)`,
`compileModel(flatModel, paramValues)` → plano executável (redes por domínio, ordem dos blocos,
mapeamentos de sinais).

`assets/js/fastsim/engine.js` — `simulate(plan, {scriptHost, onProgress, signal})` →
`{t:Float64Array, signals:{name: Float64Array|Float64Array[]}, stats}`; `scriptHost.call(fn, args,
nout)` síncrono (devolve arrays de números).

`assets/js/fastsim/sim-worker.js` — Worker de módulo: recebe `{type:'run', model, params}`, roda
`init` (Script Studio, modo fast), compila funções, simula, roda `post`, devolve figuras/sinais.

`assets/js/script/exec/function-module.js` — infraestrutura compartilhada do Script Studio para
compilar uma vez e chamar funções do usuário repetidamente dentro de um Worker (ver seção 6).

## 6. Segurança dos scripts

O código do usuário é traduzido **somente** pelo tradutor do Script Studio (`translate()`), validado
(`validateGenerated`) e carregado por Blob URL dentro do Worker, exatamente como no Studio
(seção 3 de [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md)). O aplicativo não gera nem executa outro
JavaScript. A CSP da página permite `blob:` apenas em `script-src`/`worker-src`.

## 7. Exemplo de referência

Arquivo `experiments/fast-sim/examples/inverter-motor.json`, gerado por `node scripts/build-fastsim-examples.mjs`
(posiciona os componentes numa grade, roteia os fios ortogonalmente e **verifica com `computeNets`** que a conectividade
desenhada é exatamente a pretendida; `tests/fastsim-example.test.mjs` garante que o JSON está em dia com o gerador).
Inversor trifásico de dois níveis (6 IGBTs com diodo antiparalelo, Vdc = 600 V, fonte única com o polo negativo no terra) → filtro L
(1 mH + 10 mΩ por fase) → motor de indução 4 kW / 380 V / 50 Hz / 4 polos (Rs 1,405 Ω, Rr 1,395 Ω, Lls = Llr = 5,839 mH, Lm 172,2 mH,
J 0,0131, B 0,003; valores de catálogo genéricos) → carga por `torque_source` comandada por degrau (15 N·m em 0,6 s). Perdas e
parâmetros térmicos dos IGBTs são **ilustrativos** (Vce0 1 V, rce 10 mΩ, Vf 1 V, rf 8 mΩ, Eon/Eoff/Err 3/2,5/1,5 mJ a 600 V/50 A,
Rth_jc 0,3 K/W, Cth_j 0,05 J/K), os seis `j` ligam-se a um único dissipador (0,1 K/W, 500 J/K, 40 °C; constante de tempo de ~50 s,
logo quase estático em 1 s). Simulação: 1 s, `dt` = 1 µs, `decimation` 49 (≈ 20 mil pontos; **não** múltiplo do semiperíodo da
portadora, senão a amostragem cairia sempre nos instantes de vetor nulo e a corrente CC mediria 0).

**Modulação.** Portadora triangular ±1 de fase 180° (pico em t = 0); `g = m > c`, `gn` complementar com 1 µs de tempo morto. O bloco
`foc` (Ts = 1/fsw) é chamado nos picos da portadora, quando a corrente de fase é igual à sua média de período, e a tensão fica
aplicada no período seguinte (ângulo avançado de ωs·Ts/2).

**Controle (FOC indireto, referencial dq do fluxo rotórico, Park invariante em amplitude).**
`id = 2/3 Σ i_k cos(θ−φ_k)`, `iq = −2/3 Σ i_k sin(θ−φ_k)`; fluxo estimado `dψ/dt = (Lm id − ψ)/τr`; escorregamento
`ωsl = (Lm/τr) iq*/ψ`; `θ̇ = p ω_m + ωsl`. PI de velocidade → `iq*` com limite `√(Imax² − id*²)` e anti-windup por recálculo
(ganho Ki/Kp); `id* = ψ*/Lm + kf(ψ* − ψ)` limitado a [0, 12 A] (forçamento de fluxo na partida). PIs dq com desacoplamento e
compensação da fcem do modelo da seção 8: `vd = PI − ωs Leq iq − kr/τr ψ`, `vq = PI + ωs Leq id + kr p ω_m ψ`. Limite
`|v| ≤ Vdc/√3` (escala do vetor, anti-windup por recálculo), Park inversa, injeção de sequência zero min-max
(`−(max+min)/2`, equivalente ao SVPWM) e normalização `m = v/(Vdc/2)` saturada em ±1.

**Projeto no `init`** (`Req = Rs + kr² Rr + Rf`, `Leq = σ Lss + Lf`, `kr = Lm/Lrr`): banda de corrente `ωci = 2π fsw/20` com cancelamento
polo-zero (`Kp = Leq ωci`, `Ki = Req ωci`); banda de velocidade `ωcw = ωci/10`, `Kp = J ωcw/KT`, `Ki = Kp ωcw/4`, `KT = 1,5 p kr ψ*`,
`ψ* = Lm·id_nom`. Ganhos e parâmetros chegam à função `foc` pelo vetor de estado `S0foc` (a função não vê o workspace do `init`).
O `post` plota velocidade, torque, correntes (e zoom), dq, tensão de linha, temperaturas, perdas e fluxo, e imprime rendimentos.
Limitações: `igbt` sem saturação de corrente nem cauda; sem atraso de cálculo (ZOH ideal); a referência de velocidade é uma rampa
saturada; motor linear e sem perdas no ferro (rendimento do conjunto ≈ 88 % a 1,6 kW é só cobre + atrito + inversor).

## 8. Modelos de dispositivos (implementados)

Implementação em `assets/js/fastsim/devices.js` e `assets/js/fastsim/network.js`.

**Rede (`network.js`).** Elementos `R, L, M, C, V, I, SW, D, IGBTD`. Cada topologia gera `dx/dt = A x + B [u;1]`,
`y = C x + D [u;1]`; a coluna extra constante (valor 1) carrega as quedas `Vf` dos diodos (Norton: `1/ron` com fonte
`vf/ron`). Entradas `V`/`I` usam `input` (+ `gain`). `IGBTD` (a = coletor, b = emissor): porta ligada → `Ron`
bidirecional; porta desligada → diodo antiparalelo (e→c) com `ron/roff/vf`. Saídas internas por chave/diodo:
`<id>.i` (a→b; IGBTD: c→e, negativa = diodo) e `<id>.v` (va−vb), seguidas das sondas. Opções de regularização:
`rpar` (L) e `rser` (C). Rede singular → `Error.code = 'FASTSIM_SINGULAR'`. Diodos: após o passo, diodo conduzindo com
`i < 0` desliga; bloqueado com `v > vf` liga; repete até `maxSwitchIter` e mantém o último. Os mesmos elementos servem
aos domínios mecânico e térmico (seção 2).

**Perdas do IGBT.** Condução: `i ≥ 0`: `p = i(Vce0 + rce·i)`; `i < 0`: `p = |i|(Vf + rf|i|)` (diodo).
Comutação: `E = E_{on|off|rr} (|v|/Vref)(|i|/Iref)`.

**Motor de indução (αβ, Clarke invariante em amplitude).** `Lss = Ls+Lm`, `Lrr = Lr+Lm`, `σ = 1 − Lm²/(Lss Lrr)`.
Por fase: `v = R_eq i + L_eq di/dt + e`, `R_eq = Rs + (Lm/Lrr)² Rr`, `L_eq = σ Lss`,
`e = (Lm/Lrr)(−Rr/Lrr + j we) ψr`, `we = p ω_m`; `dψr/dt = −(Rr/Lrr) ψr + j we ψr + (Lm Rr/Lrr) i_s`
(integrado exatamente por passo com `i_s`, `we` constantes); `Te = 1,5 p (Lm/Lrr)(ψα iβ − ψβ iα)`.
Estrela isolada: os indutores levam `rpar` (padrão 1e6 Ω) para fixar a soma das correntes; sequência zero ignorada.
Linear, sem saturação nem perdas no ferro; `e` e `ψr` com atraso de um passo em relação à rede.


## 9. Motor, plano, engine e runner (implementados)

**`netlist` (alternativa a `diagram`).** `{components:[{id:'R1', type:'resistor', params:{R:'1e3'}, ports:{p:'n1', n:'0'}}]}`. Tipos canônicos da
seção 4 (`sum` com `signs`, `mux`/`demux` com `n`, `script` com `nin`/`nout`, `port` com `portKind: 'e'|'m'|'th'|'in'|'out'`); tipos do editor
(`sum3`, `mux4`...) também valem. Portas de mesma rede compartilham o nome; redes `'0'`/`'gnd'` são a referência de qualquer domínio (além de
`ground`/`mech_ground`/`thermal_ground`). Redes de sinal têm exatamente uma saída (porta `out`) e qualquer número de entradas. Parâmetros são
número ou texto (literal/expressão). O `diagram` do editor é enviado **sem normalizar** (o ModelCore normaliza depois de calcular as redes com `computeNets`).
Submodelos: `submodels:{tipo: modelo}`; o pai usa `type: '<tipo>'`, liga as portas pelo `name` dos `port` do filho e sobrescreve `parameters` do filho em `params`.
Filhos viram `pai/filho`; parâmetros, constantes e `states` do filho viram `pai__nome`; scripts `init`/`functions` do filho são concatenados sem renomear.

**Blocos** (`blocks.js`): `BLOCKS[tipo] = {feedthrough(params), widths(params, inW, ctx), init(params, ctx), output(state, ins, outs, c), update(state, ins, c), sampleTime(params)}`
com `c = {t, k, dt, dry}`. `output` roda uma vez por passo; `update` depois de todas as saídas e antes do passo das redes. Sensores devolvem o valor do
fim do passo anterior da sua rede. Blocos amostrados (`dtf`, `zoh`, `delay`, `script` com `Ts>0`) agem nos passos múltiplos de `round(Ts/dt)` (erro se `Ts` não for múltiplo de `dt`) e seguram a saída. `dq` tem largura 2.
`scriptHost.call(fn, args, nout)`: `args = [u1..un, t, S]` (escalar como número, vetor como `Float64Array`), `nout` = saídas + 1 (o último é o novo `S`);
a largura das saídas é descoberta por uma chamada inicial com entradas nulas.

**Sinais e nomes.** Sensores (`voltmeter`, `ammeter`, `speed_sensor`, `torque_sensor`, `temp_sensor`) são registrados como `<id>` e `<id>.<porta>` (`VM1`, `VM1.v`);
motor: `<id>.w` e `<id>.Te`; IGBT: `<id>.Ploss` (sempre) e `<id>.Tj` (se `j` ligada); blocos `probe`: o `name`. No `post`, pontos e símbolos viram `_`
(`Q1.Tj` -> `Q1_Tj`), vetores de largura w viram matriz n×w, e `t` é o vetor de tempos. `runModel` devolve `figures` como mensagens `{type:'fig', ops, current}` da página.
Convenções: `ammeter` p->n é fonte de tensão nula (corrente positiva de p a n); `torque_source`/`idc` injetam no nó `n`; fontes de tempo são avaliadas em `t+dt/2`.

**IGBT e térmico.** Condução (`igbtConductionLoss`) com a corrente do fim do passo; comutação: `Eon` quando a porta liga e `i>0` (tensão = bloqueada antes), `Eoff` quando desliga com `i>0`
antes (tensão após), `Err` quando o diodo (i<0) deixa de conduzir; escala `E·(|v|/Vref)(|i|/Iref)`. A energia é acumulada e injetada na rede térmica como potência média
sobre `thermalDecimation·dt` (fonte de corrente no nó de junção). A porta `j` é a base/caixa: se ligada, cria-se o nó de junção com `Rth_jc` até `j` (e `Cth_j` opcional, padrão ausente = só resistor; `Tj0` inicial) e o sinal `Tj`;
sem `j`, as perdas são calculadas mas não há `Tj`. Cada domínio precisa de referência (nó `0`); sem ela, `compileModel` falha.

**APIs.** `flattenModel(model, library?)`, `validateModel(model)` -> `{ok, errors, warnings, flat}`, `compileModel(flat, {params:{id:{param:valor}}, states:{nome:valor}}, {scriptHost})` -> plano,
`simulate(plano, {scriptHost, onProgress, signal})` -> `{t, signals, stats:{steps, wallMs, topologies, cacheHits, cacheMisses, scriptCalls}}`,
`runModel(model, params, {loader, onProgress, onLog, signal})` (async; init -> funções -> simulação -> post). Limitações: sem tipo complexo; `functions` não enxerga o workspace do `init`
(passe ganhos pelo vetor de estado `states`); hierarquia por `diagram` do editor ainda não é suportada (o registro do editor não conhece tipos de submodelo; use `netlist` no pai); acoplamento entre domínios com atraso de um passo.
