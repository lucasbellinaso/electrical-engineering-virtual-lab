# Fonte dinâmica `LAPLACE` do EEVL Spice

Verificação da fonte `E<nome> n+ n- LAPLACE {V(a[,b])} = {H(s)}` ([laplace-source.js](../../assets/js/circuits/laplace-source.js),
modelo [rational-tf.js](../../assets/js/core/rational-tf.js); equações em [LINEAR-SPICE.md](../LINEAR-SPICE.md#fonte-dinâmica-laplace)).
Critérios: [VALIDATION.md](../VALIDATION.md). Data: 10/12/2026. Node v22.23.5, Linux x86_64.

Escopo: integrador, passa-baixas de 1ª e 2ª ordens, derivador filtrado e uma função de ordem 3 com polo real, par de polos
complexos e zero real, entrada `V(in)` de fonte ideal e carga resistiva. Não cobre ordens 4 a 8 em transiente, polos
muito espalhados, entradas diferenciais em transiente (a entrada `V(a,b)` só é conferida em DC), LTspice, PSpice nem Xyce.

## Casos (f em Hz; W = 2π·1000 rad/s)

| Caso | H(s) |
|---|---|
| integrador | 1/s |
| passa-baixas 1 | 1/(1+s/W) |
| passa-baixas 2 | W²/(s²+0,6·W·s+W²) (ζ = 0,3) |
| derivador filtrado | s/(1+s/W) (ff = 1 kHz) |
| ordem 3 | K(s+z)/((s+p)(s²+2ζωn·s+ωn²)), p = 2π·500, ωn = 2π·2000, ζ = 0,2, z = 2π·3000, K = p·ωn²/z (ganho DC 1) |

## Referências analíticas (`tests/laplace-source.test.mjs`, sempre executado)

- **DC:** H(0)·u com erro ≤ 1e-12 (inclui `V(a,b)` e `.dc`); derivador: 0; integrador em malha aberta: `LAPLACE_DC_SINGULAR`
  em `op`, `.dc` e transiente sem UIC (também com diodo, Newton); integrador 10/s e 10/(s(s+3)) em realimentação unitária:
  saída = referência (erro ≤ 1e-12).
- **AC** (`.ac dec 20 1 1meg`, 121 pontos): fasor da saída contra H(jω) em forma fechada (produto dos fatores, sem
  `evalTF`): erro relativo < 1e-11 e fase < 1e-9° nos cinco casos. Derivador em ff: |H| = ωf/√2, fase 45°.
- **Transiente**, UIC (estados nulos), método padrão (TR adaptativo, reltol 1e-3). Erro máximo / máximo da referência:

| Caso (entrada, `.tran`) | adaptativo (pontos) | reltol 1e-6 | TR passo fixo 10/5/2,5 µs (ordem) | BE passo fixo 10/5/2,5 µs (ordem) |
|---|---|---|---|---|
| integrador, degrau (`DC 1`, 0,1m 10m) | 6,9e-16 (105) | 6,9e-16 | ≤ 4e-16 (exato: rampa) | ≤ 4e-16 |
| integrador, seno 1 kHz (10u 3m) | 3,3e-4 (305) | 3,3e-4 | 3,1e-7 / 7,9e-8 / 2,0e-8 (2,00) | 5,1e-6 / 2,5e-6 / 1,3e-6 (1,00) |
| passa-baixas 1, degrau (10u 3m) | 1,1e-4 (306) | 6,4e-5 | 1,8e-3 / 4,7e-4 / 1,2e-4 (1,96) | 1,1e-2 / 5,7e-3 / 2,9e-3 (0,99) |
| passa-baixas 2, degrau (10u 3m) | 2,9e-4 (306) | 1,4e-4 | 1,8e-3 / 4,8e-4 / 1,2e-4 (1,98) | 3,8e-2 / 2,0e-2 / 9,9e-3 (0,98) |
| derivador filtrado, rampa `PWL(0 0 3m 3m)` (10u 3m) | 1,1e-4 (306) | 5,9e-5 | 1,8e-3 / 4,7e-4 / 1,2e-4 (1,96) | 1,1e-2 / 5,7e-3 / 2,9e-3 (0,99) |
| ordem 3, degrau (10u 4m) | 6,6e-4 (408) | 1,5e-4 | 1,6e-3 / 4,0e-4 / 1,0e-4 (2,00) | 3,3e-2 / 1,7e-2 / 8,9e-3 (0,96) |

Colunas de passo fixo: erro absoluto (escala ≈ 1, exceto o integrador com seno, escala 1/W ≈ 3,2e-4). Referências:
integrador t e (1 − cos ωt)/ω; passa-baixas 1 e derivador com rampa 1 − e^{−Wt}; passa-baixas 2 pela fórmula fechada
da resposta ao degrau subamortecida; ordem 3 por y(t) = C·A⁻¹(e^{At} − I)·B de uma realização **observável** montada no
teste (independente da forma controlável usada pelo motor), com `expm` do núcleo. O teste exige erro ≤ 1e-3 da escala no
modo adaptativo e ordem observada 2 ± 0,25 (TR) e 1 ± 0,25 (BE). Sem UIC, com fonte DC, a saída fica em H(0)·u (erro
≤ 1e-12); `.ic V(__eevl_lap_e1_x1)=0,5` no integrador dá 0,5 + t (≤ 1e-12). Os números da tabela foram impressos por
um script de medição com os mesmos casos do teste (não versionado).

## ngspice-41 (parte opcional do mesmo teste)

Ambiente da execução: o mesmo binário de [SPICE-DIALECTS.md](../SPICE-DIALECTS.md#legenda-e-ambiente) (conda-forge
`ngspice-exe-41-hb224a76_0`); code model XSPICE `analog.cm` do mesmo pacote carregado por `.spiceinit` (`codemodel …`).
Comando: `NGSPICE=…/bin/ngspice NGSPICE_CODEMODELS=…/lib/ngspice/analog.cm node --test tests/laplace-source.test.mjs`
(sem as variáveis, os dois testes são marcados como ignorados). Saída do ngspice por `wrdata` com `numdgt=15`; o
transiente do ngspice é interpolado linearmente nos instantes do EEVL.

1. **`E … LAPLACE` não é aceito pelo ngspice-41** nem com os code models carregados (erro fatal na leitura do cartão;
   verificado por execução). O caminho equivalente do ngspice é o code model `s_xfer`.
2. **Realizações físicas escritas à mão** (sem LAPLACE): RC; RLC série; passa-altas CR seguido de VCVS de ganho ωf;
   VCCS injetando em capacitor de 1 F (com 1e15 Ω ao terra para o ngspice aceitar o nó); RLC + rede de atraso
   R–(R+C). AC (`ac dec 10 10 100k`, 41 pontos): erro relativo máximo 1,4e-15 a 7,9e-15. Transiente (`tran 1u 3m 0 1u uic`,
   reltol 1e-6 nos dois): erro máximo 3,9e-6 (1ª ordem), 4,1e-6 (2ª), 6,3e-5 (derivador), 2,1e-10 (integrador, escala
   3,2e-4), 3,3e-6 (ordem 3). Tolerância do teste: AC 1e-9 relativo, transiente 1e-4 da escala.
3. **XSPICE `s_xfer`** com os mesmos coeficientes (`int_ic` nulos): AC com erro relativo 1,4e-15 a 8,3e-15 (tolerância
   1e-12). No transiente (`tran 0.1u 3m 0 0.1u`), diferença máxima 1,2e-4 (1ª ordem), 2,9e-4 (2ª), 6,3e-4 (derivador),
   5,1e-8 (integrador) e 3,9e-4 (ordem 3), tolerância 1e-3 da escala. A diferença é do `s_xfer`: contra a solução
   analítica do passa-baixas 1, o `s_xfer` erra 1,15e-3 com passo máximo 1 µs e 1,15e-4 com 0,1 µs (primeira ordem),
   enquanto o EEVL erra 3,1e-6 e o RC físico no ngspice 3,2e-6.
4. **Divergência deliberada no DC:** o `s_xfer` no ponto de operação devolve os estados em `int_ic` (medido: `.op` de
   1/(1+s) com entrada 1 V dá 0 V), não H(0)·u. O EEVL usa o equilíbrio (H(0)·u) e recusa o integrador singular.

## Exportação para o ngspice (`tests/laplace-dialect.test.mjs`, parte opcional)

O cartão `E1 out 0 LAPLACE {…} = {H}` é exportado por `translateNetlist(…, 'ngspice')` (realização linear) e simulado no
ngspice-41 (sem code models); a saída é comparada com o EEVL na mesma netlist original. AC `ac dec 10 10 100k`;
transiente `tran 1u 3m 0 1u uic` com entrada `SIN(0 1 1k)`, reltol 1e-6 nos dois. Medido em 10/12/2026:

| Caso | AC (erro relativo máx.) | Transiente (erro máx. / escala) |
| --- | --- | --- |
| passa-baixas de 2ª ordem, ω = 2π·1 kHz, ζ = 0,3 | 5,5e-15 | 4,9e-6 |
| derivador filtrado s/(1+s/ωf), ωf = 2π·1 kHz | 9,1e-15 | 8,8e-5 |
| (2s−1000)/(s²+3000s+2e6), entrada diferencial `v(in,b)` | 2,6e-15 | 1,1e-5 |
| integrador 1/s | 2,5e-15 | 6,7e-7 |

Tolerâncias do teste: AC 1e-9, transiente 1e-4 da escala. O maior erro (derivador) vem da saída formada por diferença
nos dois motores, com passos diferentes.

## Integrador com saída inicial y0 (bloco Integrator, `.ic` no nó de estado)

Para 1/s a realização tem ω0 = 1, A = [0], B = [1], C = [1], D = 0 e capacitor de 1 F: y = x1, logo y(0) = y0 ⇔
`.ic V(__eevl_lap_e1_x1)=y0` (dedução em [LINEAR-SPICE.md](../LINEAR-SPICE.md#fonte-dinâmica-laplace)). Referências:
y0 + t (degrau `DC 1`) e y0 + (1 − cos ωt)/ω (seno 1 kHz), y0 = −0,75 V. Medido em 10/12/2026 (Node v22.23.5) por script
com os mesmos casos de `tests/laplace-source.test.mjs` (teste "integrator with initial output y0"):

| Caso (`.tran`) | sem UIC (`dc-op`) | com UIC |
| --- | --- | --- |
| degrau (`10u 1m`), adaptativo, 105 pontos | 4,6e-15 | 4,6e-15 |
| seno (`10u 3m`), adaptativo, 305 pontos | 1,04e-7 (3,3e-4 da escala 1/ω, como sem y0) | 1,04e-7 |
| seno, TR passo fixo 10/5/2,5 µs | — | 3,1e-7 / 7,9e-8 / 2,0e-8 (ordem 2,00) |
| seno, BE passo fixo 10/5/2,5 µs | — | 5,1e-6 / 2,5e-6 / 1,3e-6 (ordem 1,00) |

y(0) = y0 com erro < 1e-15 nos quatro casos adaptativos. O teste exige degrau ≤ 1e-12, seno ≤ 1e-3/ω e ordens 2 ± 0,25
e 1 ± 0,25. Com UIC, o `.ic` do nó de estado vira `IC=` do capacitor (sem isso, UIC + `.ic` daria `IC_CONFLICT`, que
continua valendo para nós comuns). O `.op` segue `LAPLACE_DC_SINGULAR`. No editor (`tests/editor-laplace-blocks.test.mjs`),
o bloco desenhado com y0 = −0,75 V e entrada DC 2 V dá y = y0 + 2t com erro < 1e-12, com e sem UIC.

**ngspice-41** (`tests/laplace-dialect.test.mjs`, parte opcional): a netlist exportada (`.ic` copiado e `IC=y0` no
capacitor de estado), `.options reltol=1e-6`, `tran 1u 3m 0 1u [uic]`, contra a mesma solução fechada: seno, erro máximo
1,03e-9 com UIC e 1,05e-9 sem UIC (3,3e-6 da escala 1/ω); degrau, 4,3e-13 e 9,9e-14. Só `.ic` ou só `IC=` com UIC dão os
mesmos números; só `IC=` sem UIC é ignorado e o ponto de operação singular termina no "transient op" do ngspice com valor
arbitrário (y(0) = 0 com seno, 1,0e-5 V com degrau). Tabela completa da semântica em
[SPICE-DIALECTS.md](../SPICE-DIALECTS.md#fonte-laplace). Tolerância do teste: 1e-4 da escala. LTspice e PSpice não
foram executados (recebem a condição só como comentário, com aviso). O XyceNF 7.10.0 foi testado em casos selecionados
de realização linear e na primeira amostra da condição inicial; os números e a limitação observada estão no
[cross-check](benchmarks/spice-expression-cross-check-20261210.md).

## Limitações

Polos muito rápidos ou muito espalhados e entradas com descontinuidades sem pontos de quebra não foram medidos. Ordens
4–8 foram comparadas no XyceNF 7.10.0 em casos selecionados, mas sem teste de convergência; veja o relatório ligado
acima. O derivador filtrado forma a saída por diferença (erro absoluto ∝ ωf·|u|·reltol). Nenhum resultado aqui vale
para LTspice ou PSpice.
