# SisoApp: comparação com python-control (19/12/2026)

**Escopo.** A cadeia de cálculo do SisoApp (`simulators/control-systems/siso/model.js` e o núcleo
`assets/js/core/`) comparada com uma referência independente em Python, gerada por
`scripts/reference/gen_siso_control.py` (python-control 0.10.2, NumPy 2.5.3, SciPy 1.18.1, Python 3)
em `tests/fixtures/siso-python-control.json` e conferida por `tests/siso-validation.test.mjs`.

**O que se compara, por caso** (planta, sensor, controlador por fatores e ganho K):

| Grandeza | Referência | App | Tolerância |
|---|---|---|---|
| Margens de ganho (dB) e de fase (°) e frequências de cruzamento | `ct.stability_margins`; com atraso contínuo, busca direta de \|T(jω)\| = 1 e Im T(jω) = 0 com e^{−jωτ} (grade de 2·10⁵ pontos + `brentq`) | `makeFR` + `margins` (núcleo), com a faixa de busca de `analyze()` | relativa 1e-5 |
| Polos de malha fechada r → y | `ct.feedback(Gc·Gp, Gf).poles()` (Padé da mesma ordem com atraso contínuo; z^{−d} no discreto) | raízes de Dc·Dp·Df + Nc·Np·Nf | 1e-7 × max(1, \|p\|) |
| Degrau r → y | `ct.step_response` em instantes uniformes (201 pontos contínuo; k·Ts discreto) | `closedLoopSS` + `simulate` | 1e-8 × max(1, \|y\|) |

**Casos (11):** segunda ordem com PI; motor CC com avanço; três polos com PI; fase não mínima; zeros
complexos no semiplano direito (o caso que motivou a correção da fase contínua); planta instável com PI;
planta ressonante com PID e sensor dinâmico; atraso contínuo com Padé de ordem 4 (margens com o atraso
exato); ZOH com atraso de duas amostras; discreto com PI; discreto com zeros complexos, polo e z⁻¹.

**Fatores do controlador** foram reimplementados no gerador a partir da definição documentada (ganho DC
unitário), não importados do app.

**Resultados.** Todos os casos dentro das tolerâncias. A tolerância das margens é 1e-5 (e não 1e-6) porque o
app calcula a fase pela soma dos ângulos das raízes: raízes múltiplas, como em (s + 1)³, são obtidas com erro
da ordem de ε^(1/m), o que desloca a margem de fase em cerca de 2·10⁻⁴° no caso de três polos (a referência
avalia o polinômio diretamente; conferido por cálculo à parte com `brentq`).

**Limites.** Python Control e SciPy compartilham rotinas e não contam como duas referências independentes.
Não se compararam a simulação com distúrbios, o lugar das raízes, a família de plantas nem a interface; a
grade de tempo usada no app para o degrau (escolhida automaticamente) não é a da referência. Sem medições.
A classificação do aplicativo no catálogo não foi alterada por este relatório.

**Reproduzir:** `pip install control`, `python3 -I scripts/reference/gen_siso_control.py tests/fixtures/siso-python-control.json`
e `node --test tests/siso-validation.test.mjs`.
