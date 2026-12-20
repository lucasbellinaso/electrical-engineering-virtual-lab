# Fast Sim: transformador com acoplamento perfeito (k = 1)

Registro de validação conforme [VALIDATION.md](../VALIDATION.md). Origem: tema 1 do plano em
`docs/validation/fastsim-componentes.md` (PR #543, proposta).

- **Revisão antes da correção:** `52728d28` (`origin/main`). **Defeito:** em `level=coupled` com `k = 1`, o elemento `_Lm`
  usava `lmSelf`, calculado a partir do campo `lm` de outro nível, em vez de `L1`. Com `lm` ausente, o modelo era recusado.
- **Correção:** o nível `coupled` não lê `lm`; os parâmetros do nível são resolvidos (`lm = L1`, `N₂/N₁ = √(L2/L1)`) antes de
  `lmSelf`/`lmMut`, que continuam valendo só para o núcleo trifásico do nível `equivalent`.
- **Circuito:** `vdc` 1 V → amperímetro → transformador `coupled` (`L1 = 10 mH`, `L2 = 40 mH`, `k = 1`, `r1 = r2 = 0`), secundário
  com `100 Ω`, ambos os lados referenciados a `0`. **Condições iniciais:** correntes nulas.
- **Método e passo:** rede linear do Fast Sim (ZOH por topologia), `dt = 1 µs`, `tStop = 1 ms`, `decimation = 1`.
- **Referência analítica:** `i_m(1 ms) = V·t/L1 = 0,1 A`; `V₂ = √(L2/L1)·V = 2 V`; corrente primária `0,1 + (2/100)·2 = 0,14 A`.
- **Tolerância:** erro relativo ≤ 1e-3 na corrente e ≤ 1e-6 V na tensão (teste); medido abaixo.

| `lm` residual | Corrente primária antes | Depois | Erro relativo depois | Erro de V₂ depois |
| --- | --- | --- | --- | --- |
| ausente | 0,0500 A (usava `lm` padrão) | 0,14000000000000185 A | 1,3e-14 | 0 V |
| 0 | recusado (indutância nula; segundo o plano, não medido) | 0,14000000000000185 A | 1,3e-14 | 0 V |
| 0,01 H | 0,14 A | 0,14000000000000185 A | 1,3e-14 | 0 V |
| 0,1 H | 0,0500 A | 0,14000000000000185 A | 1,3e-14 | 0 V |

O valor "antes" para `lm` ausente foi medido na revisão `52728d28` (`0,04999999999999976 A`); os demais valores "antes" seguem
da análise do plano (derivada V₁/`lm`) e não foram medidos separadamente.

**Regressão para k < 1.** `k = 0`, `0,9` e `0,999` foram comparados com dois indutores acoplados (`cinductor`,
`M = k√(L1·L2)`), fonte senoidal 10 V/50 Hz, carga 20 Ω, `dt = 10 µs`, 40 ms: diferença máxima de tensão < 1e-9 V (teste).

**Limitações.** Não foi tratado o nível equivalente trifásico além de manter seu caminho de código inalterado (as suítes
existentes de transformador continuam passando). Não foi testada exportação/importação com troca de níveis no editor além
do teste existente de inspetor.
