# Validação da dinâmica RMS contra a EMT trifásica do FastSim

Cada caso roda o **mesmo circuito** nos dois modos da Região SEP, **sem ajustar parâmetro para bater**, e compara as curvas. Os scripts estão em `scripts/emt-vs-rms/`;
a metodologia e as comparações anteriores (síncrona de 3ª ordem, inversor com fem constante) estão em [SEP-EMT-VS-RMS.md](SEP-EMT-VS-RMS.md).

| Caso | Referência | Resultado (RMS × EMT) | Script |
|---|---|---|---|
| Síncrona 3 MW, falta de 60 ms: oscilação da 1ª oscilação | EMT | pico de d_delta 41,6° × 44,1° (EMT 5,9% maior); período 0,593 × 0,596 s | `causa-balanco.mjs` |
| O mesmo, com a falta 45° adiante | EMT | 41,6° × 42,7° (2,6%); a diferença depende da fase de aplicação da falta | `causa-balanco.mjs` |
| O mesmo, Rs → 0 ou R da rede → 0 | EMT | a razão não muda (1,059 e 1,058): perdas e decaimento CC da rede não explicam | `causa-balanco.mjs` |
| Inversor com PLL e controle de P e Q, degrau de Q e afundamento a 0,66 pu (mesmos blocos de controle) | EMT | V no afundamento 0,6604 × 0,6623 pu; P 0,1439 × 0,1436 pu; Q 0,0752 × 0,0754 pu; V final 1,0142 × 1,0141; P volta a 2% em 1,218 × 1,223 s | `inversor-pll.mjs` |
| Motor de indução 5 kW, afundamento por falta (4 durações e profundidades) | EMT | mínimo do desvio de velocidade (M.speed = ω/ωs − 1) −3,04% × −3,10%; −6,08% × −6,53%; −13,6% × −14,0%; −22,6% × −23,3%; reaceleração até o desvio voltar a 0,5% em 1,633 × 1,642 s (diferença de 0,5 %) e 2,267 × 2,276 s | `motor-inducao.mjs` |
| Síncrona, degrau de −20% no torque do eixo | EMT | Δω máximo 6,41·10⁻⁴ × 6,67·10⁻⁴ pu (4%); Δδ máximo −0,0517 × −0,0527 rad (2%); instantes dos picos iguais | `maquina-degraus.mjs` |
| Síncrona, degrau de +5% na tensão de campo | EMT | ΔVt final +426,6 × +422,1 V (1%); Δδ −0,01585 × −0,01604 rad | `maquina-degraus.mjs` |
| Alimentador trifásico desequilibrado (fluxo por fase, regulador, neutro), IEEE 13 barras | OpenDSS (EPRI) com os dados do caso IEEE 13; taps dos resultados publicados | 35 tensões de nó: erro máximo 2,8·10⁻⁵ pu no módulo e 0,0009° no ângulo; sem os ZIP e Δ seria 3,4·10⁻³ pu | `scripts/validacao-distribuicao/ieee13.mjs`; teste `tests/sep-ieee13-opendss.test.mjs` (1e-4 pu e 0,006°, convergência padrão do OpenDSS) |
| Alimentador do exemplo (fluxo × EMT) | EMT, já em `tests/fastsim-distribution-feeder.test.mjs` | fluxo igual à EMT a menos de 0,3% da tensão; Newton = varredura = 012 a 10⁻⁷ | (existente) |
| Carga ZIP (cpl_ac3) no afundamento por falta, 3 misturas (Z, mista, P), carga acima de 0,7 pu | EMT | V da carga na falta 0,7529 × 0,7535 pu (0,08%); Z 0,7571 × 0,7574; P 0,7470 × 0,7480; oscilação de δ a 0,5–2,4% | `zip-afundamento.mjs` |
| O mesmo com afundamento a 0,48 pu e a 0,16 pu na carga | EMT | 0,48 pu: V da carga −0,3% a −2%, δ 2%; 0,16 pu: V da carga −5% a −17%, δ 6% (a RMS troca para impedância constante abaixo de `zipVmin` = 0,7; com `zipVmin` = 0,1 a tensão fecha em 0,3% e o δ difere 13%) | `zip-afundamento.mjs` (`ZVMIN`) |
| CER (susceptância com inclinação, limites e atraso) numa barra de Thévenin, degrau reativo de 0,5 s, dentro dos limites e saturado | RK4 independente escrito no teste | B pior diferença 5,3·10⁻⁵ e 5·10⁻⁶ pu (de 0,031 e 0,030); V 1,4·10⁻⁵ e 2,6·10⁻⁵ pu; Vref do fluxo igual a 10⁻⁶ | `tests/sep-rms-svc-independente.test.mjs` |
| OLTC (banda morta, atraso do 1º tap e dos seguintes, passos) para cima e para baixo | sequência prevista no teste com o equilíbrio independente de cada tap | mesmos taps e instantes a 0,11 s; tensão final a 10⁻⁵ pu | `tests/sep-rms-oltc-sequencia.test.mjs` |
| AVR desenhado (proporcional) com degrau de potência mecânica, 3ª ordem com saliência | RK4 independente escrito no teste | δ 1,9·10⁻⁵ rad numa oscilação de 0,26 rad; Pe 7,6·10⁻⁵; Vt 2,4·10⁻⁷; Efd 1,9·10⁻⁶; a Vf0 de regime sai da solução independente e confere com a que a RMS exige a 0,1% | `tests/sep-rms-avr-independente.test.mjs` |

## Achados
1. **Balanço da EMT 7% maior.** A razão de 1,059 muda com a fase em que a falta é aplicada (1,025 a 1,059) e não muda com Rs nem com a R da rede.
   O resto é a componente contínua do fluxo do estator e o torque pulsante que ela cria, que a RMS não representa. Não é erro de cálculo da RMS.
2. **Erro do motor EMT com fonte de corrente ideal num nó só com indutores.** Três fases de indutor de 10 mH em paralelo com R a terra, alimentadas por `icontrolled`
   com 100 A, 60 Hz: esperado 377 V de pico; com dt = 50 µs resulta 344 V (R = 10 Ω), 290 V (100 Ω), 12,8 V (1 kΩ) e 0 V (10 kΩ); com dt = 10 µs e 1 kΩ, 219 V
   (`repro-fonte-corrente-indutor.mjs`). Na barra do inversor, só com linhas `series`, a tensão não responde à injeção de Q (0,9990 → 0,9988 com 0,3 pu); com um capacitor de 0,3 pu no
   mesmo ponto sobe 0,072 (o valor de Thévenin). Contorno usado: capacitor de 20 µF na barra, nos dois modos (CB=0 tira). Com 5 µF a malha da EMT ainda não assenta.
   A PR 829 corrige o caso mínimo (fonte senoidal e comandos por caminho temporal puro viram parábola por passo: 352,8 / 377,0 / 376,7 V contra 352,8 / 377,0 / 377,0 analíticos).
   Repeti `inversor-pll.mjs` com CB=0 sobre a 829 (fonte da `icontrolled` comandada pela malha de P/Q com PLL): a tensão no degrau de Q continua sem responder (+0,0000 na EMT contra +0,0040 na RMS) e a recuperação
   depois da falta segue pior (Q −0,118 pu aos 0,2 s contra +0,051 na RMS). A correção não alcança o comando realimentado; o contorno do capacitor de 20 µF fica.
3. **Partida em regime com atuador comandado por controle.** O `steadyStart` da EMT recusa fonte comandada por sinal que não seja constante nem degrau, então o inversor em malha
   fechada e o AVR em malha fechada partem do repouso com um aquecimento de 4 s (a máquina fica com inércia grande para não oscilar durante ele; a tensão de campo e o ângulo
   inicial do rotor são o único ajuste, de condição inicial). O AVR não foi rodado em malha fechada na EMT: o degrau de campo é a resposta a malha aberta que ele comanda.

## O que ficou sem validar
- **IEEE 34 barras e a tabela publicada do IEEE 13:** os arquivos do IEEE (ewh.ieee.org, cmte.ieee.org) estão bloqueados aqui. O IEEE 13 foi conferido contra o OpenDSS com o
  arquivo `IEEE13Nodeckt.dss` do repositório público dss-extensions/electricdss-tst (OpenDSS, EPRI, licença BSD-3); as tensões do OpenDSS com os taps publicados (1,0625; 1,05; 1,06875)
  batem com os valores publicados de memória a 10⁻³, mas a tabela publicada em si não foi lida. Ficam de fora: o regulador com o controle de tap (aqui os taps são fixos), o transformador da
  subestação, e o caminho pelo editor (Região SEP e arquivo .evlm); o teste usa o motor trifásico puro, com a fase ausente de um ramal como impedância de 10⁷ Ω. O IEEE 34 não foi tentado.
- **Partida do motor de indução do repouso:** a RMS parte do ponto do fluxo (velocidade de regime), então só o afundamento e a reaceleração foram comparados.
- **AVR em malha fechada na EMT:** o `steadyStart` recusa fonte comandada por controlador (`settled` só aceita constantes, degraus e uma senoide), mesmo com um ganho ligado por degrau;
  a alternativa é um aquecimento de segundos com inércia grande, e um estimador de tensão eficaz de 1 ciclo no lugar do voltímetro. O AVR foi conferido contra um integrador independente, não contra a EMT.
- **CER e OLTC na EMT:** não há equivalente no tempo; foram conferidos só contra cálculos independentes (linhas da tabela), não contra a EMT.
- **Carga ZIP abaixo de 0,5 pu:** RMS e EMT tratam a carga de modo diferente (piso `zipVmin` da RMS × regularização do `cpl_ac3`); não confie nesse trecho.
- **Tensão e potência da máquina na EMT** (M.Vt, M.Pe) ainda não são registradas pelos exemplos irmãos (falta um medidor fasorial trifásico).

Figuras: `docs/img/validacao-inversor-pll.png`, `docs/img/validacao-motor-degrau.png`.

## Exemplos do menu
Os dois irmãos "Motor de indução em afundamento de tensão" (`motor-afundamento-emt` e `motor-afundamento-rms`, Simulação > Exemplos) são o caso do motor desta validação: o mesmo circuito nos dois modos
da Região SEP, três cenários (afundamento curto, longo e profundo) e `M.speed` com o mesmo nome e unidade nos dois, então Salvar execução e Comparar mostram as curvas juntas.
Gerados por `node scripts/build-motor-examples.mjs` (`--check` confere); teste em `tests/fastsim-motor-afundamento-examples.test.mjs`.

### Revisão do exemplo do motor: carga e terminologia
- **Carga igual nos dois modos.** A RMS não usa potência mecânica constante: o torque de carga da máquina de indução é `Tl = pm + D·(s0 − s)` em pu, com `pm` a potência na velocidade síncrona, isto é, **torque constante**, e `D = B·ωm²/S` com B = 0 no exemplo. A EMT aplica o torque constante TQ = 26,9566 N·m no eixo. O teste `a carga é a mesma nos dois modos` confere `M.Pm/(ωs/p)` da RMS contra TQ (1e-4), que B, J e p são iguais e que o torque da RMS não varia com a velocidade, nem na falta funda. As diferenças restantes entre os modos (mínimo 2 a 7 %) vêm do fluxo do estator e do torque pulsante, que a RMS não representa, e não da carga.
- **`M.speed` é o desvio relativo de velocidade `ω/ωs − 1`** (negativo num motor, −1,6 % na partida), não o escorregamento convencional `s = 1 − ω/ωs` (+1,6 %). Os textos do exemplo, os testes e esta tabela passaram a dizer desvio de velocidade.
- **Concordância no tempo de reaceleração:** o teste mede a diferença relativa (até 0,5 %); os tempos até o desvio voltar a 110 % do inicial diferem 0,11 % e 0,04 % nos cenários longo e profundo.
- **Ainda não comparado (evolução, não bloqueante):** tensão terminal RMS, corrente, potência ativa e torque elétrico entre EMT e RMS, com janelas e convenções compatíveis. O exemplo EMT só tem a sonda `M.speed`.
- **`reference-examples.mjs`** só aceita a referência RMS de um exemplo de uma única região; com mais de uma, falha com mensagem em vez de validar só a primeira.
