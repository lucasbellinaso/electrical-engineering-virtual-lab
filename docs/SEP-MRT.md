# Rede monofilar com retorno por terra (MRT) na Região SEP

Estado: implementado para EMT, fluxo de potência e curto-circuito (ABC e 012). Testes: `tests/sep-mrt.test.mjs` e `scripts/check-sep-mrt-browser.mjs`. Exemplo: **Rede monofilar com retorno por terra, MRT**
(`experiments/fast-sim/examples/swer-line.evlm`). A base é a dos ramais monofásicos ([SEP-LATERALS.md](SEP-LATERALS.md)): a MRT não tem componentes próprios.

## 1. Como montar

| Parte | Componente |
| --- | --- |
| Transformador de isolamento | `phase_tap` com as fases AB e, nele, `transformer3ph` com `phases = A`, primário em Δ e secundário em Y. `Vn2` é a tensão de linha: 34,5 kV para ter 19,9 kV à terra |
| MRT sem isolamento | `phase_tap` com uma fase; a corrente de retorno passa pela malha de terra da subestação |
| Aterramentos | neutro do lado da MRT como pino, ligado à terra por um resistor (a resistência do eletrodo) |
| Condutor | `line` com `phases` de uma fase e `input` = geometry (seção 2) |
| Transformador do consumidor | `transformer3ph` com `phases` de uma fase, Y–Y |

O circuito fecha pela terra remota, a referência do cálculo: a corrente sai do condutor, passa pelo transformador e pelo aterramento do consumidor, volta pelo solo e entra pelo aterramento do isolamento.

## 2. Linha a partir do condutor e do solo

`input` = geometry vale para qualquer linha `pi` ou `series`, com uma, duas ou três fases. Módulo: `assets/js/editor/line-geometry.js`.

- Carson com o primeiro termo da série: `De = 658,87·√(ρ/f)` m, `Zii = Rc + π²f·10⁻⁴ + jω·2·10⁻⁴·ln(De/RMG)` e `Zij = π²f·10⁻⁴ + jω·2·10⁻⁴·ln(De/Dij)`, em Ω/km.
- Capacitâncias (só no `pi`): coeficientes de potencial com as imagens no solo, `C = P⁻¹`.
- Num ramal entram só os condutores presentes. O resultado é o da linha trifásica com corrente e carga nulas nos ausentes.
- Num trecho de MRT de dezenas de quilômetros a capacitância conta: no exemplo, 22 km a 19,9 kV geram cerca de 21 kvar, mais que a reativa das cargas.

| Parâmetro | Unidade | Observação |
| --- | --- | --- |
| `Rc`, `gmr`, `diam` | Ω/km, mm, mm | o mesmo condutor em todas as fases; `diam` só no `pi` |
| `xc`, `hc` | m | número ou vetor por fase; `xc` não é lido com uma fase |
| `rho`, `fg` | Ω·m, Hz | solo homogêneo; `fg` é a frequência da rede |

## 3. Neutros e perdas no aterramento

Em ABC e 012, o resultado do fluxo e do curto-circuito traz:

- `neutrals`: um item por neutro que não está ligado direto à terra, com `pins`, `bus`, `V` e `angle` (à terra remota) e `I`, a corrente que os elementos de aterramento ligados a ele levam. No painel é a tabela **Neutros**, sempre em
  volts. Num curto-circuito é a elevação de potencial do aterramento.
- `totals.ground`: a potência nos elementos de aterramento, isto é, `resistor`, `inductor`, `capacitor` e chave de um polo entre um neutro e a terra ou outro neutro, também em série. Antes ela entrava em `load`. Um elemento ligado a
  uma fase continua sendo carga. Vale fonte = carga + perdas + aterramento (+ máquinas e faltas).

## 4. Conferência

| Caso | Referência | Tolerância no teste |
| --- | --- | --- |
| Impedâncias primitivas de quatro condutores | valores publicados por Kersting, *Distribution System Modeling and Analysis* | 5·10⁻⁴ Ω/milha |
| Coeficientes de potencial | os do mesmo livro, com a constante dele | 10⁻⁴ |
| Ramal pelo condutor | a linha trifásica reduzida | 10⁻¹⁰ |
| Fluxo da MRT com isolamento (Newton, varredura, 012) | o laço único escrito à mão | 10⁻⁶ na tensão, 10⁻⁴ na corrente |
| Fase-terra no fim da linha | V/Z escrito à mão | 10⁻⁴ |
| Exemplo | o próprio exemplo no tempo | 0,6 % na tensão do neutro |

## 5. Limites

- Só o primeiro termo de Carson e solo homogêneo; R e L constantes com a frequência. Cabos de aço têm R e indutância interna que dependem da corrente: use os valores da corrente de operação.
- Os aterramentos são resistências independentes: o acoplamento pelo solo entre eletrodos próximos e as tensões de passo e de toque não são calculados.
- A dinâmica RMS é de sequência positiva e não resolve uma MRT.
