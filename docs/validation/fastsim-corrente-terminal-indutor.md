# Fast Sim: corrente terminal do indutor com `Rpar`

Registro de validação conforme [VALIDATION.md](../VALIDATION.md). Origem: tema 4 do plano em
`docs/validation/fastsim-componentes.md` (PR #543, proposta).

- **Revisão antes da mudança:** `origin/main` em `52728d28`. **Ambiguidade:** a sonda interna `addProbe({type:'i', element})` de um
  indutor lê o estado `iL`; com `Rpar` finita a corrente nos terminais é outra. A medida «i» do componente (amperímetro em série) já
  lia a corrente terminal e não muda.
- **Mudança:** a rede cria, para cada indutor `L`/`NL`, a saída `<id>.iTerminal = iL + vL/Rpar`, positiva de `a` para `b`
  (com `Rpar` desativada, `= iL`). Sondas, estados, gráficos e sinais existentes ficam como estavam. Com DCR em série (`rser`), `vL` é a
  tensão do ramo paralelo (a do próprio elemento `L`), e `iTerminal` é a corrente que atravessa o DCR.
- **Ensaio 1:** 10 V em `L = 1 mH`, `iL(0) = 0`, `rser = 0`, `Rpar = 10 Ω`, `dt = 1 ns`. Sonda interna: 1e-5 A (≈ 0); `iTerminal`:
  1,00001 A (a fonte fornece 1 A mais `iL`); diferença para o amperímetro em série < 1e-9 A.
- **Ensaio 2 (comparação com amperímetro em série):** cinco configurações (`Rpar` = 10 Ω; com DCR 0,5 Ω e `iL(0) = 2 A`; polaridade invertida
  com `Rpar` = 4 Ω, DCR 1 Ω e `iL(0) = −3 A`; `Rpar` desativada com DCR; `iL(0) = 0,5 A` sem resistências), `dt = 20 µs`, 400 passos com
  degrau de 10 V para −4 V no passo 200. Diferença máxima ≤ 1e-9 (1 + |i|) em todos os passos; sem `Rpar`, `iTerminal` é idêntica a `iL`.
- **Ensaio 3 (balanço de energia):** `L = 1 mH`, `Rpar = 10 Ω`, DCR 0,5 Ω, `iL(0) = 1 A`, 10 V, `dt = 1 µs`, 2000 passos: energia de
  entrada `∫ v iT dt` igual à soma da variação de `½ L iL²` com a dissipação em `Rpar` e no DCR, erro relativo < 5e-3 (integração por soma de
  Riemann, limitada pelo passo).
- **Teste:** `tests/fastsim-inductor-terminal-current.test.mjs`. A lei dos nós é verificada indiretamente pela igualdade com o amperímetro.

**Limitações.** Não há nova opção de interface: a corrente terminal já era a medida «i» do componente e a ajuda do indutor a descreve; a
nova saída serve a quem usa a rede ou as sondas internas. Gráficos antigos mantêm a grandeza original (`iL`). Não foi tratada a corrente
terminal dos indutores internos de motores e transformadores.
