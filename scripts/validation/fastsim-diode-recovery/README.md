# Recuperação de extinções no FOC de 600 V

Base `a46eea4da90d9f2d117fe844798055706db5dcb4`, Linux x64, Node 24.24.0. O [estudo original da PR #316](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/980a37e6d80422c7ef19d82568e6e396a2f4eda8/scripts/validation/fastsim-diode-merged/README.md) registrou sete falhas em 45 execuções. Elas também ocorrem na base desta mudança.

## Método

Nos sete casos o intervalo já era menor que 10⁻¹³ s. Entre duas durações representáveis adjacentes, a corrente calculada saltava de negativa para mais de 1 pA. Insistir na bisseção do mesmo intervalo não produz outra duração. O [modo preciso](../../../docs/FAST-SIM.md) agora restaura a tentativa e tenta um prefixo menor, ainda com detecção de eventos. A busca seguinte usa como origem o estado propagado até a última fronteira aceita. Para entrada constante, a composição das duas propagações ZOH é equivalente à propagação única em aritmética exata. Em ponto flutuante muda a sequência de arredondamentos. Com fonte variável o ponto médio é recalculado em cada trecho.

O método não escolhe o extremo de menor resíduo nem projeta a corrente para zero. Permanecem os critérios originais de tempo e grandeza. A recuperação é limitada e pode falhar em outras redes. O modo continua experimental.

## Regressão local

A [fixture](../../../tests/fixtures/fastsim-diode-foc.json) registra a rede uma vez e, para cada falha, Roff dos seis IGBTs, passo, duração disponível, seis estados, entradas constantes, comandos e diodos no início do trecho rejeitado. A reprodução usa a grade dt/256. As sete execuções originais lançam DIODE_REFINEMENT_FAILED antes de chamar o observador. Com a alteração, cada trecho tem uma recuperação, uma única extinção e cobertura integral do intervalo.

A [referência](reference.py) usa mpmath 1.3.0 com 60 dígitos, exponencial da matriz aumentada e raiz da corrente do ramo com a topologia inicial fixa. Testa a propagação e a busca de forma independente a partir das mesmas matrizes contínuas em double. A montagem da rede e a física do motor não são validadas por essa comparação. Δt é o instante calculado menos a raiz de referência. O resíduo é o valor calculado pelo FastSim no último trecho em condução.

| Passo (µs) | Roff (MΩ) | Diodo | Δt (fs) | Resíduo (pA) | Cortes de recuperação em 1 s |
|---|---:|---|---:|---:|---:|
| 10 | 10 | Q1 | −0,154 | 0,454 | 1 |
| 5 | 10 | Q4 | −0,081 | 0,778 | 1 |
| 5 | 100 | Q3 | +0,027 | 0,822 | 2 |
| 5 | 1000 | Q3 | +0,057 | 0,315 | 3 |
| 2 | 10 | Q1 | +0,053 | 0,428 | 1 |
| 2 | 100 | Q1 | +0,090 | 0,520 | 1 |
| 2 | 1000 | Q6 | +0,029 | 0,195 | 6 |

## Simulação completa e custo

A matriz de 1 s completou 45/45, com passos de 10, 5, 2, 1 e 0,5 µs, três fugas e os modos off, fast e precise. Para os 38 casos antes bem-sucedidos, métricas e estatísticas gravadas foram idênticas, exceto tempos de execução. O arquivo de 12 fronteiras laterais de Q1 e Q2 também coincidiu byte a byte com o histórico usado na comparação OpenModelica. Não houve nova execução do OpenModelica nesta etapa.

Medições em AMD EPYC 9V74 compartilhado, dois aquecimentos e dez repetições por versão em ordem alternada. Mediana e p95 em ms pelo posto mais próximo, com p95 igual ao máximo nesta amostra. A primeira carga usa 200 mil passos de uma rede RL com diodo sem comutação. A segunda executa 0,1 s de FOC com 1 GΩ a 1 µs e 12 mil eventos comandados. Nenhuma delas acionou a recuperação. A dispersão impede atribuir uma diferença pequena ao algoritmo.

| Carga | Base mediana / p95 | Alteração mediana / p95 |
|---|---:|---:|
| RL | 45,36 / 75,85 | 47,86 / 72,20 |
| FOC | 1169,89 / 1292,37 | 1163,23 / 1383,10 |

## Reprodução

Na raiz de um checkout limpo da alteração, em Bash com Git, Node e Python com mpmath. Os comandos de matriz usam uma pasta nova. O verificador compara os valores exatos registrados em Node 24.24.0, que podem variar entre plataformas.

```bash
set -e
v=scripts/validation/fastsim-diode-recovery
git worktree add --detach ../base-fix a46eea4da90d9f2d117fe844798055706db5dcb4
node --test tests/fastsim-diode-localization.test.mjs
python3 "$v/reference.py"
node "$v/compare.mjs" ../base-fix
node "$v/benchmark.mjs" ../base-fix
git fetch origin refs/pull/316/head
study=980a37e6d80422c7ef19d82568e6e396a2f4eda8
d=scripts/validation/fastsim-diode-merged
mkdir "$d"
for f in matrix.mjs boundaries.mjs; do git show "$study:$d/$f" > "$d/$f"; done
node "$d/matrix.mjs" 0
node "$d/matrix.mjs" 1
node "$d/boundaries.mjs"
node "$v/check-study.mjs"
```
