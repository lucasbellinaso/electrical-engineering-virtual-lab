# Fast Sim: resistências parasitas `rser` e `rpar`

Registro de validação conforme [VALIDATION.md](../VALIDATION.md). Origem: tema 3 do plano em
`docs/validation/fastsim-componentes.md` (PR #543, proposta).

- **Revisão antes da correção:** `origin/main` em `52728d28`. **Defeito:** `rser` negativo (capacitor) e `rpar` negativo (indutor)
  eram aceitos e davam polo positivo; `rser` negativo do indutor era ignorado pela condição `rs > 0`; NaN e infinito passavam.
- **Regra nova:** `rser` (capacitor, indutor, `nl_capacitor`) e `rpar` (indutor, `sat_inductor`, `cinductor`, motores) são finitos e
  ≥ 0. Omitido ou 0 continua significando "nenhuma". Não há correção por valor absoluto nem truncamento. A mensagem informa instância,
  parâmetro e valor: `fastsim: L1.rser deve ser finito e ≥ 0 (valor: -2)`.
- **Onde:** núcleo da rede (`network.js`, elementos `L`, `NL`, `C`, `NC`), tradutor do modelo (`model.js`, que serve ao JSON e ao
  texto `.evlm`, inclusive valores vindos de expressões) e `check` do inspetor do editor (literais; expressões ficam para o modelo).
  Textos novos do editor em pt-BR, en e es (`inspector.err.passiveResistance`).
- **Circuito dos ensaios:** elemento com energia inicial e resistor externo de 1 Ω em paralelo, sem fontes. **Método e passo:**
  rede linear do Fast Sim (ZOH por topologia), `dt = 1 µs`, 2000 passos.

| Elemento | Valor | Antes | Depois |
| --- | --- | --- | --- |
| C = 1 mF, `rser` | −2 Ω | aceito; polo +1000 s⁻¹ (segundo o plano, não remedido) | recusado (`C1: rser`) |
| L = 1 mH, `rpar` | −0,5 Ω | aceito; polo +1000 s⁻¹ (idem) | recusado (`L1: rpar`) |
| qualquer | NaN, ±∞ | aceito | recusado |
| C = 1 mF, `rser` | 2 Ω | decaimento analítico | `v(2 ms)` igual a `exp(−t/((R+rser)C))` com erro relativo < 1e-6; tensão não crescente a cada passo |
| qualquer | omitido ou 0 | sem resistência | sem mudança |

Teste: `tests/fastsim-parasitic-resistances.test.mjs` (núcleo, JSON, `.evlm`, descritor do editor). O teste foi escrito primeiro e
falhou nos quatro grupos antes da correção. Valores positivos válidos (0,5 Ω, 1e6 Ω) continuam simulando.

**Limitações.** A verificação do inspetor só julga literais numéricos; expressões e variáveis são recusadas na compilação do modelo.
Modelos ativos intencionais (resistência negativa) não são cobertos por estes campos e devem usar componentes apropriados.
Os parâmetros internos de rede dos motores (`rpar` de regularização, 1e6 Ω) passam pela mesma regra.
