# Dinâmica RMS de uma Região SEP desenhada (primeira etapa: adaptador)

`assets/js/fastsim/sep-rms.js` (`solveRegionRms(comps, region, options)`) liga o desenho ao motor [RMS](SEP-RMS.md).
Ainda **não** há botão nem curvas no editor: o Worker responde à mensagem `rms` (`{model, params, regions, options}` →
`{type:'rmsResult', results}`), como a mensagem `flow` faz com o [fluxo](SEP-FLOW-CANVAS.md). A análise `rms-dynamics`
continua fora de `AVAILABLE_ANALYSES` até a interface (próxima etapa).

## O que o adaptador faz
1. Monta a rede da região (`regionFlowNetwork`, sequência positiva) e resolve o **fluxo de partida** (`solveRegionFlow`).
2. Cada máquina síncrona de campo externo (`wfsm`) vira uma máquina RMS numa barra PV, com a potência e a tensão do fluxo.
   Em pu do sistema: x = ωL′d/Zb com L′d = Ld − 1,5·Maf²/Lf (a mesma do curto-circuito); H = ½·J·(ω/p)²/Sbase;
   D = B·(ω/p)²/Sbase; T′do = Lf/Rf. Só o J e o B da própria máquina entram; inércia desenhada no eixo ainda não.
   Rs, saliência (Lq ≠ L′d) e saturação não entram no modelo dinâmico.
3. Cargas de potência constante viram uma injeção PQ por barra (a RMS as converte em admitância no ponto de operação).
   Carga ZIP, `law` e carga na barra da máquina são recusadas (`rms-load-model`, `rms-load-on-machine-bus`).
4. Faltas `fault` com `control = time` e tipo `abc`/`abcg` são eventos: admitância 1/(Rf + jωLf) na barra de `t_on` a `t_off`
   (`t_off` ≤ `t_on` = nunca limpa). Outro tipo, controle por sinal/vetor e duas faltas na mesma barra são recusados.
5. Integra com `options.method`: `trapezoidal` (Tustin implícito, passo fixo `step`; **padrão**) ou `ode45` (`maxStep`, `relTol`, `absTol`).

## Saída
`{ok, diagnostics, method, time, sides, signals, stats}`. Em `signals`, alinhados a `time` (instantes de evento aparecem duas vezes,
`sides` = `before`/`after`/`normal`): `<máquina>.delta` (rad), `.speed` (pu), `.f` (Hz), `.Pe` e `.Pm` (W), `.Vt` (V de linha),
`.Efd`; `<barra>.V` (V de linha) e `.angle` (graus). Diagnósticos: `rms-method`, `rms-needs-positive`, `rms-machine-type`,
`rms-parameter`, `rms-no-machine`, `rms-flow-failed`, `rms-failed`, além dos do fluxo.

## Verificação e limites
`node --test tests/sep-rms-region.test.mjs`: sem perturbação a RMS fica no ponto do fluxo; falta por tempo com eventos nos dois
lados e concordância Tustin × ode45 apertado; recusas. Sem chaves de tempo (`tFlip`), sem controladores desenhados (AVR e regulador
de velocidade via blocos de sinal: etapa seguinte), sem validação contra programa externo.
