# Fast Sim: transformador com acoplamento perfeito (k = 1)

Registro de validação conforme [VALIDATION.md](../VALIDATION.md). Origem: tema 1 do plano em
`docs/validation/fastsim-componentes.md` (PR #543, proposta).

- **Revisão antes da correção:** `52728d28` (`origin/main`). **Defeito:** em `level=coupled` com `k = 1`, o elemento `_Lm`
  usava `lmSelf`, calculado a partir do campo `lm` de outro nível, em vez de `L1`. O campo `lm` ausente é preenchido pelo valor padrão
  (0,1 H), que então ditava a magnetização; só `lm = 0` era recusado (`TR_Lm: L deve ser > 0`).
- **Correção:** o nível `coupled` não lê `lm`; os parâmetros do nível são resolvidos (`lm = L1`, `N₂/N₁ = √(L2/L1)`) antes de
  `lmSelf`/`lmMut`, que continuam valendo só para o núcleo trifásico do nível `equivalent`.
- **Circuito:** `vdc` 1 V → amperímetro → transformador `coupled` (`L1 = 10 mH`, `L2 = 40 mH`, `k = 1`, `r1 = r2 = 0`), secundário
  com `100 Ω`, ambos os lados referenciados a `0`. **Condições iniciais:** correntes nulas.
- **Método e passo:** rede linear do Fast Sim (ZOH por topologia), `dt = 1 µs`, `tStop = 1 ms`, `decimation = 1`.
- **Referência analítica:** `i_m(1 ms) = V·t/L1 = 0,1 A`; `V₂ = √(L2/L1)·V = 2 V`; corrente primária `0,1 + (2/100)·2 = 0,14 A`.
- **Tolerância:** erro relativo ≤ 1e-3 na corrente e ≤ 1e-6 V na tensão (teste); medido abaixo.

| `lm` residual | Corrente primária antes (medida em `8c017a4f^`) | Depois | Erro relativo depois | Erro de V₂ depois |
| --- | --- | --- | --- | --- |
| ausente (padrão 0,1 H) | 0,04999999999999976 A | 0,14000000000000185 A | 1,3e-14 | 0 V |
| 0 | recusado: `TR_Lm: L deve ser > 0` | 0,14000000000000185 A | 1,3e-14 | 0 V |
| 0,01 H | 0,14000000000000185 A (coincide com L1) | 0,14000000000000185 A | 1,3e-14 | 0 V |
| 0,1 H | 0,04999999999999976 A | 0,14000000000000185 A | 1,3e-14 | 0 V |
| 5 H | 0,0402 A | 0,14000000000000185 A | 1,3e-14 | 0 V |

Todos os valores "antes" foram medidos no commit imediatamente anterior ao da #551 (`8c017a4f^`) com o mesmo circuito.

**Regressão para k < 1.** `k = 0`, `0,9` e `0,999` foram comparados com dois indutores acoplados (`cinductor`,
`M = k√(L1·L2)`), fonte senoidal 10 V/50 Hz, carga 20 Ω, `dt = 10 µs`, 40 ms: diferença máxima de tensão < 1e-9 V (teste).

## Fechamento da auditoria #543 (item 1)

Teste `tests/fastsim-audit-543-transformer.test.mjs`, tolerância relativa **1e-8**, `dt = 1 µs`, 2 ms (ZOH exato com entrada constante):

- **k = 1, `r1 = r2 = 0`** (`L1 = 10 mH`, `L2 = 40 mH`, 1 V, 100 Ω): corrente primária `t/L1 + N²/RL`, tensão secundária `N = 2 V` e derivada inicial da corrente
  magnetizante `1/L1 = 100 A/s`, com os campos inativos ausentes e com resíduos de outros níveis (`lm` = 0, 0,01, 0,1, 1e9 e −3 H; `n1`, `n2` = −1/0, 7/11; `rpar`, `ll1`, `ll2`, `lm0` negativos
  ou sem sentido): todas as combinações dentro de 1e-8; nenhum campo inativo é lido nem validado.
- **k = 1 com `r1 = 0,5 Ω`, `r2 = 1 Ω`:** forma fechada `L1` em paralelo com a carga refletida `(RL + r2)/N²` atrás de `r1` (`Rth = r1∥Rr`, `τ = L1/Rth`): `Ip` e `V₂` dentro de 1e-8.
- **k < 1** (0, 0,9 e 0,999; sem e com resistências série `0,3/0,7 Ω` ): comparação com dois indutores acoplados `M = k√(L1 L2)` mais resistores explícitos: diferença ≤ 1e-8 do pico.
- **Editor:** a sequência `equivalent → ideal → coupled → equivalent → coupled` mantém `lm`, `n1` e `n2` armazenados (0,7 H, 3, 5) sem alterar a simulação.
- **Exportar e reimportar:** JSON do documento, JSON do modelo, texto do Fast Sim (`printModelText`/`parseModelText`) e `.evlm` (`printEvlmModel`/`compileEvlm`) dão sinais **idênticos bit a bit** e satisfazem as referências.
- **Equivalente trifásico** (núcleo compartilhado `lm0 > 0` e fases independentes `lm0 = 0`): `tests/fastsim-transformer3ph.test.mjs` (corrente de sequência zero `3V/(ω·lm0)`, `lm0 = lm` sem mútua, sequência positiva inalterada) e `tests/fastsim-transformer-levels.test.mjs` passam antes (`8c017a4f^`) e depois da #551: o caminho de código do nível `equivalent` não mudou.

**Limitações.** O nível `ideal` não é coberto por referência de magnetização (não há `Lm`). Os testes de resistência série ≠ 0 usam k = 1 e k < 1 por
forma fechada ou por rede equivalente, não por referência externa (ngspice).
