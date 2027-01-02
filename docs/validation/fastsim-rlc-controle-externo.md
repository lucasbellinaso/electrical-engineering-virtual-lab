# FastSim: R, L e C com valor por controle externo

Registro de validação conforme [VALIDATION.md](../VALIDATION.md). Contrato em [FAST-SIM.md](../FAST-SIM.md), seção 8, "Valor por controle externo".

- **Revisão de partida:** `origin/main` em `0157fd9b`. Antes desta mudança os valores de `R`, `L` e `C` eram avaliados antes do primeiro passo e ficavam fixos.
- **O que mudou:** opções `extR`, `extL`, `extC` (desligadas por padrão). Ligadas, o valor é o sinal do pino `u`, lido no início de cada passo e constante no passo.
  Numa troca de `L` ou `C` o fluxo `L·i` e a carga `C·v` se conservam. Valor não finito ou ≤ 0 para a simulação com erro que diz o instante.
- **Onde:** rede (`network.js`, `setControlledValue` e chave de topologia), tradutor (`model.js`, `ctlValue`), motor (`engine.js`, `applyCtl`), partida em regime
  (`steady-start.js`, recusa), editor (`domains/fastsim.js`, `domains/fastsim-view.js`), catálogo `.evlm` gerado, rótulos e ajuda em pt-BR, en e es.
- **Método:** rede linear do FastSim (ZOH exato por topologia), Node 22.24, `dt = 1 µs` salvo indicação. As tolerâncias foram fixadas no cabeçalho do teste antes
  de rodar. Referências: soluções fechadas e, para a variação contínua, a integral da equação exata por Simpson composto (20 000 intervalos), calculada à parte.

| Caso | Referência | Tolerância | Medido |
| --- | --- | --- | --- |
| Sinal constante × valor fixo (R, L com `rser`/`rpar`, C com ESR) | mesmo circuito com o campo | idêntico amostra por amostra | idêntico |
| RC, degrau de R (100 → 50 Ω em 0,2 ms) | `v` contínua, τ = RC antes e depois | 1e-12 | 8,9e-16 |
| RL, degrau de L (1 → 2 mH em 1 ms) | `i⁺ = i⁻·L1/L2` (0,632 → 0,316 A), τ = L2/R depois | 1e-12 | 1,3e-14 |
| RC, degrau de C (1 → 2 µF em 0,2 ms), também com eventos e acoplamento preditivo | `v⁺ = v⁻·C1/C2` (0,865 → 0,432 V), τ = R·C2 depois | 1e-12 | 1,1e-15 |
| Troca A → B → A em 40 passos (rede direta) | `L·i` e `C·v` contínuos em cada troca | 1e-12 relativo | atendido; 2 topologias em cache |
| C(t) = C0(1 + 0,5 sen 2π·1 kHz·t) descarregando em 1 kΩ | `q(t) = q0·exp(−∫ds/(R·C(s)))` | 2e-3 relativo em 1 µs; razão de 1,8 a 2,2 ao dividir dt por 2 | 2,37e-4 (1 µs), 1,19e-4 (0,5 µs), 5,9e-5 (0,25 µs): primeira ordem |
| L(t) = L0(1 + 0,5 sen 2π·1 kHz·t) descarregando em 1 kΩ | `λ(t) = λ0·exp(−∫R·ds/L(s))` | idem | mesmos valores |
| Sinal que chega a 0 ou é negativo | erro com componente, valor e instante | — | `R1 … (valor: 0) (t=0.0005 s …)` |
| Revisão da PR #1119: sinal complexo e vetor em `u` (R, L, C) | recusados na compilação, com `<id>.u` | — | recusados |
| Revisão: sinal discreto sem `zoh` em `u` | aviso de ZOH implícito, como nas outras entradas físicas | — | 1 aviso por componente; nenhum com `zoh` |
| Revisão: L e C trocados por 1e6, 1e-6, 1e12, 1e-12 e de volta | `L·i`, `C·v` conservados e estado de volta ao original | 1e-12 relativo | atendido |
| Revisão: troca de C de 1 F para o menor número positivo | recusada (tensão não finita), estado e valor intactos | — | recusada |
| Segunda revisão: C ou L = 1e-200 com estado 1e100, troca para 1e200 e de volta | estado 1e-300 e de volta 1e100, sem subfluxo da razão; produto que estouraria usa a razão; resultado que arredondaria a zero é recusado | 1e-12 relativo | atendido |
| Revisão: `zoh` com período fora da grade (200,04 µs), eventos ligados | troca no instante do relógio | 1e-12 | 8,9e-16 |
| Revisão: degrau com `t0` fora da grade | troca no início do passo seguinte (201 µs), com e sem eventos | 1e-12 | atendido |
| Revisão: amostra no instante da troca | valor à esquerda; o sinal de comando já tem o valor novo | 1e-12 | atendido |

Teste: `tests/fastsim-rlc-external-control.test.mjs` (descritor e pinos, desenho da seta, igualdade com o valor fixo, soluções fechadas, conservação na rede,
variação contínua com estudo de passo, valores inválidos, partida em regime, `.evlm` lido, simulado e reescrito pela impressora).

**Custo.** Cada valor diferente monta e discretiza a rede uma vez. Com um sinal que muda a cada passo, o circuito RC de um estado levou 340 ms em 20 000 passos,
contra 23 ms com o valor fixo (mesma máquina, uma medida, só indicativa). Em redes maiores a diferença cresce com o custo de `c2d`.

**Limitações.** O valor é amostrado no início do passo (ordem 1 em `dt` para um valor que varia o tempo todo); não há interpolação dentro do passo. Indutor
com valor controlado não pode ter acoplamento mútuo. O degrau de C dá o mesmo resultado com eventos ligados e com o acoplamento preditivo. Não foi medido no navegador.
