# Fast Sim: condução reversa do IGBT convencional

Registro de validação conforme [VALIDATION.md](../VALIDATION.md). Origem: tema 2 do plano em
`docs/validation/fastsim-componentes.md` (PR #543, proposta).

- **Revisão antes da correção:** `origin/main` em `52728d28`. **Simplificação anterior:** `IGBTD` representava IGBT e MOSFET
  com um canal `Ron` bidirecional com a porta ligada (diodo ignorado) e `igbtConductionLoss` atribuía `i < 0` ao canal.
- **Mudança:** o modelo emite `reverseBlock: true` para o IGBT (não para o MOSFET). A rede acrescenta o elemento interno
  unidirecional `<id>_ch` (diodo ideal de resistência `Ron`, habilitado pela porta do próprio `IGBTD`); o diodo antiparalelo do
  `IGBTD` conduz `i < 0` nos dois estados da porta, e a corrente de `<id>.i` é a soma. `igbtConductionLoss` usa o canal para
  `i < 0` só com `p.mos` (MOSFET); no IGBT, `i < 0` é perda de diodo qualquer que seja a porta. O IGBT sem diodo mantém o diodo de
  bloqueio em série com o coletor. Parâmetros: o canal e o diodo usam `Ron` na rede (como antes); `Vce0`, `rce` e `rf` seguem só nas perdas.
- **Ensaio 1 (rede):** corrente imposta −10 A (emissor → coletor), `Vf = 0,7 V`, `Ron = 10 mΩ`, `Roff = 1e9 Ω`, `dt = 1 µs`, 4 passos.
  Referência: `Vce = −(Vf + Ron·|i|) = −0,8 V`, 8 W no diodo (`igbtConductionLoss`), canal 0 A.

| Porta | Antes (`Vce`; perdas IGBT/diodo) | Depois (`Vce`) | Perdas depois (IGBT, diodo) |
| --- | --- | --- | --- |
| baixa | −0,8 V (diodo); (0, 8) W | −0,8 V (|erro| < 1 mV, teste) | (0, 8) W |
| alta | −0,1 V (canal); (1, 0) W | −0,8 V (|erro| < 1 mV, teste) | (0, 8) W |

  Corrente direta +10 A com porta alta: `Vce = 0,1 V` e corrente do canal 10 A (erro < 1e-4 V / 1e-6 A). MOSFET (sem `reverseBlock`) com
  −10 A e porta alta: `Vce = −0,1 V`, perda `i²·Ron = 1 W`, inalterado.
- **Ensaio 2 (braço de meia ponte com carga indutiva, tempo morto):** `Vdc = 100 V`, `L = 1 mH` até 50 V, `i0 = −5 A`, `dt = 0,1 µs`,
  20 passos, porta do IGBT superior baixa e alta. O diodo do IGBT superior fixa o nó de saída (`Vce = −0,75 V`, erro < 2 mV) e a
  tensão e a corrente da carga coincidem nos dois casos (diferença < 1e-6 V e < 1e-9 A); a corrente é contínua.
- **Exemplo reavaliado:** `inverter-motor.json` (50 ms, últimos 25 %, mesma semente): correntes e tensões mudam < 0,1 %
  (`AM1` 11,992 → 11,993 A); a perda dos IGBTs de roda livre sobe porque o diodo (0,7 V) passa a conduzir no lugar do canal
  (`Q2.Ploss` 4,48 → 9,68 W, `Q3`/`Q5` 2,08 → 4,71 W), `Q1.Ploss` e `Q4`/`Q6` mudam < 0,2 %. A temperatura de junção sobe de 41,27 °C
  para 42,73 °C em `Q2`. Os valores são desta execução; não houve referência externa.
- **Testes:** `tests/fastsim-igbt-reverse.test.mjs` (escrito antes, falhando antes da correção), `tests/fastsim-review.test.mjs` (item 9
  atualizado: o canal só nas perdas do MOSFET), `tests/fastsim-network.test.mjs` inalterado e passando.

**Limitações.** O canal unidirecional é ideal (sem Vce de saturação; `Vce0` entra só nas perdas) e usa a mesma `Ron` do diodo;
a separação de perdas usa o sinal da corrente total, equivalente à soma das correntes do canal (`<id>_ch.i`) e do diodo porque os
dois caminhos são exclusivos no modelo ideal. Sem comparação com ngspice ou folha de dados; não valida comutação com capacitâncias.
Os demais exemplos do Fast Sim com IGBT passam na suíte, sem reavaliação individual de resultados.

## Revisão da #553: dependência da temperatura do canal interno

- **Diagnóstico.** O canal `<id>_ch` nascia com `Ron` próprio e `tvar`, mas `stepper.setDeviceBins(id, rBin, vBin)` (chamado por `engine.js` a cada
  atualização térmica) só atualizava o `Ron`/`Vf` do elemento principal. O `Ron` elétrico do canal ficava no valor nominal enquanto a junção
  esquentava. A queda de tensão direta e o ponto de equilíbrio elétrico-térmico mudavam; o ramo do diodo não era afetado.
- **Reprodução (rede, `reverseBlock`, `tvar`, `Ron = 10 mΩ`, `Roff = 1e9 Ω`, `Vf = 0,7 V`, `binWidth = 1 %`, porta alta, +10 A):**
  `Vce` inicial 0,10 V; após `setDeviceBins('T1', 20, 0)`, **0,10 V (esperado 0,12 V)**. Com −10 A: −0,80 V → −0,82 V (o diodo já seguia).
- **Correção (no núcleo da rede, `setDeviceBins`).** Quando o elemento é um IGBT convencional, o mesmo `rBin` é aplicado ao `Ron` do canal e
  gravado nos bins do próprio canal (que fazem parte da chave de topologia, como os do elemento principal); `vBin` nunca chega ao canal, cujo `Vf`
  é 0. Assim `A → B → A` volta à topologia já em cache e a resposta é idêntica. `engine.js` e `model.js` não mudam: o chamador continua informando só o id do IGBT.
- **Consistência elétrica, perdas e térmica.** O `Ron` elétrico (rede) segue `alphaR` (bins de 1 %); as perdas continuam usando `Vce0`, `rce` e
  `rf` escalados por `thermalParams`. Ensaio integrado (IGBT, `Ron = 50 mΩ ≠ rce = 10 mΩ`, `Vce0 = 1 V`, 20 A, `Rth_jc = 1 K/W`, `Tref = 25 °C`, `alphaR = 0,01`):
  ponto fixo analítico `ΔT = 24 + 0,04 ΔT` ⇒ `Tj = 50 °C`, `Vce = I·Ron(1 + alphaR·ΔT) = 1,25 V`, `P = 25 W`.

| Ensaio integrado (400 ms, `dt = 100 µs`) | Antes da correção | Depois |
| --- | --- | --- |
| +20 A, porta alta: `Tj` / `Vce` / `P` | 50,00 °C / **1,000 V** / 25,0 W | 50,00 °C / **1,250 V** / 25,0 W |
| −20 A, porta alta (diodo): `Tj` / `Vce` / `P` | 40,75 °C / −1,832 V / 15,76 W | idêntico (o diodo já seguia a temperatura) |
| MOSFET, −20 A, porta alta (controle): `Tj` / `Vds` / `P` | 50,00 °C / −1,250 V / 25,0 W | idêntico |

  Para −20 A, `Vce` previsto com `Tj = 40,75 °C` e `kVf = −2 mV/K`: `−(Vf(Tj) + Ron(Tj)·20) = −1,826 V` (medido −1,832 V; tolerância do teste 0,02 V,
  limitada pelo bin de 1 %).
- **Convergência com o modo cuidadoso da #538.** A mesclagem com a `main` manteve `carefulStep`, `configResidual` e a detecção de ciclos; o canal
  é mais um estado do tipo diodo (`diodeStates`), e a rotina que decide se a porta fixa o estado (`gateHolds`) também vale em `configResidual`
  (antes um canal desabilitado pela porta baixa poderia contar como resíduo). Ensaios: meia ponte chaveada a 20 kHz, tempo morto de 1 µs, 200 períodos,
  `dt = 0,1 µs`, em três modos (`locateDiodes` desligado, ligado e preciso): sem exceção de convergência e `iL` mínima/máxima concordando em 2 %;
  varredura de corrente de −3 A a +3 A em passos de 0,05 A com a porta alta e baixa: canal e diodo nunca conduzem em oposição.
- **Testes novos** (`tests/fastsim-igbt-reverse.test.mjs`): Ron térmico com +10 A (quente, frio, retorno e contagem de topologias), −10 A com `rBin` e `vBin`
  nas duas portas (e `vBin` sem efeito no canal), MOSFET como controle (sem canal interno), meia ponte quente, três ensaios integrados e os dois de
  convergência. Antes da correção, os dois que exercitam o canal térmico falhavam (0,10 V e 1,000 V no lugar de 0,12 V e 1,250 V). Nenhuma tolerância
  nem referência existente foi alterada.
- **Exemplos.** `inverter-motor.json` roda sem exceção e os exemplos com inversores e motores permanecem nos testes da suíte (`evlm-fastsim-examples`,
  `fastsim-*`); não foi feita nova reavaliação individual dos resultados além da já registrada acima.
- **Limitações.** Os bins de `Ron` do canal e do diodo são o mesmo (um único `alphaR`); não há `alphaR` separado para canal e diodo. A faixa de
  validade segue a de `thermalParams` (`Ron ≥ 10 %` do nominal). Sem comparação com referência externa.


## Fechamento da auditoria #543 (item 2): matriz e referências independentes

`tests/fastsim-audit-543-igbt.test.mjs` (8 testes) verifica o comportamento real do simulador, sem reutilizar a implementação do IGBT como referência:

- **Caso de referência −10 A, com diodo** (Vf 0,7 V, Ron = rf = rce = 10 mΩ): Vce = −0,8 V (tolerância 1 mV), perda de 8 W no diodo e 0 W no canal (tolerância 0,02 W), com a porta alta e baixa; corrente de canal nula.
- **Rede de referência montada com primitivas** (chave unidirecional SW + diodo ideal em série, mais diodo antiparalelo D): mesma tensão e corrente do elemento IGBT para −10, −1, 0, 1 e 10 A, nos dois estados de porta (a tensão direta é comparada com a soma das quedas da chave e do diodo).
- **Matriz corrente × porta × diodo × MOSFET**: corrente nula (sem corrente nem perda); corrente positiva com porta alta (Vce = I·Ron, perda I²·rce no canal); MOSFET como controle (−10 A: canal com porta alta, −0,1 V/1 W; diodo de corpo com porta baixa, −0,8 V/8 W); IGBT com diodo conduz o diodo nos dois estados de porta.
- **Sem diodo antiparalelo**, com fonte de tensão e resistor limitador (nenhuma corrente incompatível é imposta): −100 V através de 10 Ω não produz corrente reversa com a porta alta ou baixa; direto com porta alta conduz (≈ 10 A, Vce ≈ 0,1 V) e com porta baixa bloqueia.
- **Meia ponte com carga indutiva e tempo morto** (100 V, contra-tensão de 40 V, L = 1 mH, R = 0,5 Ω, 20 kHz, 1 µs de tempo morto, 100 períodos): a corrente de carga é contínua (maior salto por passo < 10 mA) e cruza zero, de modo que ambos os dispositivos conduzem em reverso; canal e diodo nunca conduzem simultaneamente em sentidos opostos; o balanço de energia de Tellegen (fontes + resistência + dispositivos + variação da energia do indutor) fecha com resíduo < 0,1 % da energia circulante — o resíduo é o erro de quadratura de primeira ordem da regra do retângulo nas bordas de chaveamento (medido 6,3·10⁻⁴ J com dt = 100 ns, 3,1·10⁻⁴ J com 50 ns, 1,4·10⁻⁴ J com 20 ns); a energia dissipada integrada por dispositivo é a soma dos caminhos de canal (∫v·i_ch) e de diodo (∫v·(i − i_ch)), sem dupla contagem, e coincide (< 0,2 %) com a integral de `Ron·i_ch²` + `|i|(Vf + Ron|i|)` e com `igbtConductionLoss`.

Limitações: as perdas de comutação (Eon/Eoff/Err) não entram neste balanço; elas são curvas térmicas tabeladas, separadas do modelo elétrico, e não retiram energia do circuito elétrico (este balanço considera apenas o modelo elétrico).

**Condução e comutação separadas, sem dupla contagem.** Num chopper com carga resistiva (100 V, 10 Ω, 10 kHz, D = 0,5, `Eon = Eoff = 1 mJ` em `Vref = 100 V`, `Iref = 10 A`, dt = 100 ns, dez períodos), a perda média de condução vale 7,4406 W contra 7,4503 W analíticos (0,13 %, efeito das bordas do PWM) e o acréscimo causado pelas energias de comutação vale 19,8985 W contra `fsw (Eon + Eoff)(v/Vref)(i/Iref)` = 19,9005 W (0,01 %); a parcela de condução não muda quando as energias são ligadas. Os parâmetros `Vce0` e `rce` só entram nas perdas (e na temperatura); a tensão elétrica do canal usa `Ron`, e o do diodo usa `Vf` e `Ron`, e o teste da meia ponte confirma que mudar `Vce0` de 0 para 0,8 V altera as perdas em exatamente `Vce0 ∫i⁺dt` sem alterar o balanço elétrico. A energia de recuperação reversa (`Err`) não foi exercitada neste fechamento.

## Exemplos de inversores e motores: comparação explícita antes/depois

Comparação executada com a mesma `dt`, a mesma `decimation` e o mesmo script, sobre o **simulador antes** da #553 (commit `a45d8222`) e **depois** (commit `b0d5d775`, que inclui a correção térmica). Estatísticas da última quarta parte de cada execução (regime). Ambiente: Node 26 no Windows; 1,5 s (DAB) e 3,3 s (inversor) por execução.

**`dab-battery.json`** (`tStop = 4 ms`, `dt = 50 ns`, 80 001 amostras, 8 IGBTs): **resultados idênticos** em todos os sinais (corrente das pontes, tensões, `V_C1…V_C9`, corrente da bateria), incluindo máximos e mínimos até o 5º dígito. O exemplo não tem corrente reversa com a porta alta, então a mudança não o altera.

**`inverter-motor.json`** (`tStop = 1 s`, `dt = 1 µs`, `decimation = 49`, 20 409 amostras, motor de indução com térmica):

| Grandeza | Antes | Depois | Variação |
| --- | --- | --- | --- |
| Velocidade `M1.w`, `SPS1` (média) | 104,72 rad/s | 104,72 rad/s | 0,00 % |
| Conjugado `M1.Te` (média; máx.; mín.) | 15,315; 16,238; 14,458 N·m | 15,314; 16,224; 14,389 N·m | 0,00 %; 0,09 %; 0,5 % |
| Corrente de fase `AM1` (máx.; mín.) | 7,955; −7,958 A | 7,941; −7,968 A | 0,18 %; 0,13 % |
| Corrente de fase `AM2` (máx.; mín.) | 7,977; −7,948 A | 8,001; −7,949 A | 0,30 %; 0,00 % |
| Corrente de fase `AM3` (máx.; mín.) | 7,964; −7,965 A | 7,964; −7,992 A | 0,00 %; 0,34 % |
| Corrente do barramento `AM4` (média; máx.) | 3,0085; 7,941 A | 3,0030; 8,001 A | 0,18 %; 0,75 % |
| Tensão `VM1` (máx.; mín.; média) | 602,01; −601,01; 11,995 V | 602,01; −602,01; 11,404 V | 0,00 %; 0,17 %; 0,6 V em 602 V |
| Perda média `Q1…Q6.Ploss` | 5,18 a 5,56 W | 5,90 a 6,24 W | +11,7 % a +13,8 % |
| Perda mínima `Q1…Q6.Ploss` | 0,14 a 0,16 W | 0,22 a 0,24 W | — |
| Perda máxima `Q1…Q6.Ploss` | 15,37 a 15,42 W | 15,37 a 15,45 W | ≤ 0,27 % |
| Temperatura de junção `Q1.Tj`, `Q2.Tj` (média; máx.) | 41,65; 42,35 °C e 41,69; 42,35 °C | 41,87; 42,51 °C e 41,90; 42,52 °C | +0,2 °C; +0,2 °C |
| Temperatura do dissipador `Ths` (média) | 40,046 °C | 40,055 °C | +0,009 °C |

Leitura: o ciclo (velocidade, conjugado, amplitudes de corrente e tensão) não muda além de 1 %; as médias de `AM1` e `VM1` são valores quase nulos
(diferenças absolutas de 1,3 mA e 0,6 V) e a variação percentual delas não é significativa. O efeito esperado e confirmado é a perda: durante a roda livre com a porta
alta, o diodo (`Vf = 0,7 V`) substitui o canal (`Ron`), então a perda média por IGBT sobe cerca de 12 % e a junção esquenta cerca de 0,2 K. Não há referência externa para essas perdas; os números são
comparação de duas versões do mesmo modelo, não validação física.

**Também verificado:** CI da PR (#553), todos os jobs em sucesso no último commit antes do merge; `docs/FAST-SIM.md` já descreve o IGBT convencional, o MOSFET, a dependência da temperatura do canal (`setDeviceBins`) e aponta para este registro; os testes de inversores com motor e FOC (`fastsim-*`, `evlm-fastsim-examples`) continuam passando.

