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
