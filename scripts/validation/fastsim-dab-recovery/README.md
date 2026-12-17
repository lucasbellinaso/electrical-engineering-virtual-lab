# Localização precisa do DAB abaixo da grade PWM

Ensaio de 17/12/2026 em Node 24.24.0, Linux x64. Base `ece12dcf` e [DAB da #432](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/3e28247204877eb3e83984289f07a154ad7f161c/experiments/fast-sim/examples/dab-battery.json). O arquivo original usa o modo rápido. O ensaio seleciona `precise` em memória e mantém a rampa de 0 a 15 A em 2 ms, a resistência magnetizante paralela de 100 kΩ e os parâmetros de comutação.

## Duas falhas distintas

- Em torno de 84,93945 µs, um trecho aceito de 2,689 × 10⁻²² s era positivo localmente e tinha extremos iguais no tempo absoluto em double. A análise por período rejeitava a entrada. O integrador agora recebe início e duração. Se a soma arredonda para o início, acumula diretamente as integrais de primeira e segunda ordem na janela corrente, sem criar um avanço artificial. A API por extremos continua rejeitando intervalos nulos.
- Com a análise desativada, a base falhava em MQ6 em 505,257180533 µs. A [captura elétrica](../../../tests/fixtures/fastsim-dab-extinction.json) preserva a última tentativa com 781,25 ps disponíveis. O extremo positivo tinha resíduo de 1,694 pA a 149,283 ps da origem, menos de um tick de 195,3125 ps.

O novo prefixo fracionário termina uma tolerância temporal antes do extremo de entrada da busca esgotada ou na metade da distância até ele, o que for maior. Isso reduz o comprimento da propagação seguinte sem aceitar o estado rejeitado. Os detectores continuam ativos e podem antecipar o corte. A recuperação exige progresso representável, respeita o limite de oito cortes locais e mantém as tolerâncias de 10⁻¹³ s, 10⁻¹² A e 10⁻⁹ V. Um simples corte pela metade ainda esgotou as oito tentativas em outras comutações do mesmo circuito.

## Resultados

A propagação independente com mpmath a 60 dígitos das matrizes contínuas capturadas, mantendo a topologia inicial, forneceu raízes em 149,283275171 ps para MQ6 e 149,283275213 ps para MQ7. A execução com recuperação comutou ambas em 149,283274786 ps, sem duplicar a transição ou perder duração. A referência avalia a propagação e o cruzamento local. Ela compartilha a montagem da rede com o FastSim.

| Passo | Média de AM3 nos dez últimos períodos | Cortes de recuperação em 4 ms | Períodos completos |
|---|---:|---:|---:|
| 25 ns | 15,003510 A | 58 | 200 |
| 50 ns | 15,003409 A | 62 | 200 |
| 100 ns | 15,003591 A | 52 | 200 |

Em cada passo, as séries comuns com e sem análise periódica coincidiram exatamente. O [teste do exemplo](compare.mjs) verificou as amostras anteriores às 160 ligações finais. Nos passos de 25 e 50 ns o observador de limites laterais da #432, executado em modo preciso, também confirmou corrente reversa e VDS entre −1,065 e −1,055 V imediatamente antes dessas ligações. Essa verificação de ZVS vale para o regime observado.

A 50 ns, repetir com 64 e 1.024 divisões do PWM produziu médias finais de 15,003393 e 15,003515 A. Com 256 divisões, as rampas de 10 A em 1,5 ms e 18 A em 3 ms produziram 10,001135 e 18,007032 A. Não se infere convergência monotônica dessas variações.

A [matriz FOC](../fastsim-diode-recovery/README.md) completou 45/45 com a alteração. Nos 38 casos que já completavam na auditoria original, as estatísticas e métricas coincidiram exceto tempos de execução. As 12 fronteiras de Q1 e Q2 coincidiram byte a byte. Nos sete casos que requeriam recuperação, o número de cortes pode mudar. O modo continua experimental e ainda pode falhar quando o limite de cortes se esgota ou a subdivisão não avança o relógio.

## Reprodução

Execute na raiz com Git, Node e, para a referência local, Python com mpmath 1.3.0. A primeira comparação usa o arquivo exato da #432 para permitir a execução antes de sua integração. O teste de regressão local usa apenas o estado elétrico versionado.

```bash
set -e
git fetch origin refs/pull/432/head
dab=$(mktemp)
git show 3e28247204877eb3e83984289f07a154ad7f161c:experiments/fast-sim/examples/dab-battery.json > "$dab"
node scripts/validation/fastsim-dab-recovery/compare.mjs "$dab"
node --test tests/fastsim-diode-localization.test.mjs tests/fastsim-period-analysis.test.mjs tests/fastsim-recovery.test.mjs
python3 scripts/validation/fastsim-diode-recovery/reference.py
```
