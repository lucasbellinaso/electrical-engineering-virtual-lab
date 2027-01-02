# Dinâmica RMS de uma Região SEP desenhada (adaptador e interface)

`assets/js/fastsim/sep-rms.js` (`solveRegionRms(comps, region, options)`) liga o desenho ao motor [RMS](SEP-RMS.md).
A interface está na seção "No editor". O Worker responde à mensagem `rms` (`{model, params, regions, options}` →
`{type:'rmsResult', results}`), como a mensagem `flow` faz com o [fluxo](SEP-FLOW-CANVAS.md). A análise `rms-dynamics`
está em `AVAILABLE_ANALYSES`.

## O que o adaptador faz
1. Monta a rede da região (`regionFlowNetwork`, sequência positiva) e resolve o **fluxo de partida** (`solveRegionFlow`).
2. Cada máquina síncrona de campo externo (`wfsm`) vira uma máquina RMS numa barra PV, com a potência e a tensão do fluxo.
   Em pu do sistema: x = ωL′d/Zb com L′d = Ld − 1,5·Maf²/Lf (a mesma do curto-circuito); H = ½·J·(ω/p)²/Sbase;
   D = B·(ω/p)²/Sbase; T′do = Lf/Rf. Só o J e o B da própria máquina entram; inércia desenhada no eixo ainda não.
   Rs, saliência (Lq ≠ L′d) e saturação não entram no modelo dinâmico.
   **Síncrona de ímãs (`pmsm`)**: o mesmo modelo clássico com fem fixa atrás de x = ωLd/Zb (sem campo, sem T′do; AVR não se aplica; o torque no eixo vale).
   **Indução (`induction_motor`)**, 3ª ordem (transitórios do estator desprezados): fem E′ (complexa) atrás de Rs + jX′, com X = ω(Ls+Lm), X′ = ω(Ls + Lr·Lm/(Lr+Lm)), T′o = (Lr+Lm)/Rr,
   dE′/dt = −jωs·s·E′ − (E′ − j(X−X′)·I)/T′o e 2H·dω/dt = Te − Tl com ω = 1 − s e Te = −Pe (potência de entreferro em pu). O escorregamento inicial sai da equação de regime
   e tem de coincidir com o do fluxo (conferido; núcleo `Rc` > 0 é recusado). A carga mecânica parte do equilíbrio (`Pm` = entreferro) e o evento `mechanicalPower` a muda;
   o atrito B entra como D·(s₀ − s). Controladores (avr, governor, blocos) não se aplicam ao motor de indução.
3. Cargas de potência constante viram uma injeção PQ por barra (a RMS a converte em admitância no ponto de operação).
   **Carga ZIP** (`loadModel = zip`): as cargas da barra viram um ZIP só (frações de P e de Q ponderadas pela potência de cada uma; mesma V0 exigida,
   `rms-load-zip-v0`). A admitância da barra segue a tensão: Y(V) = −conj(S(V))/|V|² com S(V) = S₀(z·u² + i·u + p), u = |V|/V0, resolvida por
   iteração de ponto fixo junto com a rede (tolerância 1e-13). Abaixo de u = `zipVmin` (0,7) todas as partes viram impedância constante, S = S(zipVmin)·(u/zipVmin)²,
   a prática usual de estabilidade (evita o colapso numérico da potência constante). O fluxo inicial não tem piso, então uma partida abaixo de `zipVmin·V0` é recusada (erro `zipVmin`), para não haver transitório artificial sem evento. Saídas `<barra>.Pload` e `.Qload` (W, var).
   Carga com `law` e carga na barra da máquina são recusadas (`rms-load-model`, `rms-load-on-machine-bus`); cargas da mesma barra que se cancelam em V0 (indutiva + capacitiva) com partes que dependem da tensão, ou frações fora de [0, 1], são recusadas (`rms-load-zip-mix`).
   **Ramais de uma e duas fases** (`phase_tap` e componentes com `phases` ≠ ABC) entram como equivalente trifásico equilibrado (aviso `flow-lateral-balanced`): a carga mantém a potência total;
   a linha de n condutores e o transformador de n unidades ficam com a impedância por condutor × 3/n (mesmas perdas e mesma queda de tensão que o ramal real) e a capacitância × n/3.
   O condutor tem a impedância própria (R0 + 2R1)/3 num ramal monofásico e Z1 por condutor num bifásico (a redução da matriz de fases). É aproximação de sequência positiva:
   não há desequilíbrio nem retorno pelo neutro, e a análise de fluxo comum continua recusando ramais (`flow-lateral`); para o desequilíbrio use o EMT.
4. Faltas `fault` com `control = time` e tipo `abc`/`abcg` são eventos: admitância 1/(Rf + jωLf) na barra de `t_on` a `t_off`
   (`t_off` ≤ `t_on` = nunca limpa). Outro tipo, controle por sinal/vetor e duas faltas na mesma barra são recusados.
5. Chaves com comando próprio (`switch`/`switch_nc` no estilo `timed`) são eventos de ramo: os contatos começam em `contact0`, mudam em `tFlip`
   e voltam em `tBack` (instante < 0 = nunca); abrir desliga a impedância Ron, fechar a religa (uma chave aberta no início entra desligada).
   Os dois lados do instante aparecem na saída e δ é contínuo (Pe salta). A abertura que ilha o gerador é válida (rejeição de carga).
   Chave de comando constante vale o estado do fluxo a simulação toda; comando por sinal que varia no tempo continua recusado (`flow-switch-command`).
6. Integra com `options.method`: `trapezoidal` (Tustin implícito, passo fixo `step`; **padrão**) ou `ode45` (`maxStep`, `relTol`, `absTol`).

## Saída
`{ok, diagnostics, method, time, sides, signals, stats}`. Em `signals`, alinhados a `time` (instantes de evento aparecem duas vezes,
`sides` = `before`/`after`/`normal`): `<máquina>.delta` (rad), `.speed` (pu), `.f` (Hz), `.Pe` e `.Pm` (W), `.Vt` (V de linha),
`.Efd`; `<barra>.V` (V de linha) e `.angle` (graus). Os ângulos (`delta` e `angle`) são no referencial da ilha: zero na fonte de referência do fluxo de partida, qualquer que seja a fase dela (ver `SEP-RMS-INVERTER.md`, decisão 1). Diagnósticos: `rms-method`, `rms-needs-positive`, `rms-machine-type`,
`rms-parameter`, `rms-no-machine`, `rms-flow-failed`, `rms-failed`, além dos do fluxo.

## Verificação e limites
`node --test tests/sep-rms-region.test.mjs`: sem perturbação a RMS fica no ponto do fluxo; falta por tempo com eventos nos dois
lados e concordância Tustin × ode45 apertado; recusas; `tests/sep-rms-laterals.test.mjs`: ramal de uma e de duas fases contra o equivalente trifásico escrito à mão (mesma dinâmica), aviso e recusa no fluxo comum; `tests/sep-rms-machines.test.mjs`: ímãs e indução (partida = fluxo e escorregamento do fluxo, afundamento, degrau de carga até o novo equilíbrio Pe = Pm, Tustin × ode45, recusas); `tests/sep-rms-zip.test.mjs`: lei P(V), Q(V) em todo o percurso (inclusive abaixo de zipVmin), potência constante contra impedância constante, Tustin × ode45; `tests/sep-rms-switch.test.mjs`: chaves por tempo (abre, fecha, abre de novo, ilhamento, falta seguida de abertura). Controladores desenhados fora da região (AVR e regulador de
velocidade por blocos de sinal) em `docs/SEP-RMS-CONTROL.md`, sem validação contra programa externo.

## No editor (etapa B)
A análise `rms-dynamics` (modo Fasorial RMS) está disponível. Propriedades da região: **Método de integração RMS**
(`rms_method`: `trapezoidal` = Tustin implícito, padrão, ou `ode45`), **Passo** (`rms_step`, só no Tustin, padrão 5 ms) e **Duração**
(`rms_t_stop`, padrão 5 s); entram em `region.rms` só quando diferem do padrão. **Simular** roda a RMS no Worker (mensagem `rms`) quando
o circuito inteiro está em regiões RMS (terra, rótulos de rede e desenhos não contam) e mostra uma figura por grandeza: ângulo do rotor,
frequência, potência (Pe e Pm) e tensão (`assets/js/fastsim/sep-rms-plots.js`). Fora das regiões só podem existir blocos de controle com sensores e atuadores ([SEP-RMS-CONTROL.md](SEP-RMS-CONTROL.md)); o restante é recusado com o motivo.
Os campos de tempo do Transitório não são usados. Verificação no navegador: `scripts/check-sep-rms-browser.mjs`.
