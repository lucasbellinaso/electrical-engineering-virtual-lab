# Comparação de formas de onda e comutações após a predição

Ensaio exploratório com o acionamento FOC de 600 V na revisão `3ad336c7a9e02a8b7b13686554cd45255a535bd3`, incluindo a #423. Motor FastSim blob `bca3bc435133e3fe51aa95782337bdb50bbd9330`; Node 24.24.0, OpenModelica 1.28.0-dev.beta.1.29+g92298d6.cmake e Scilab 2024.1.0.988271013. Não houve limite de aceite de engenharia previamente fixado.

Os três intervalos de 2 ms começam em 0,1 s (aceleração), 0,6 s (degrau de 15 N·m) e 0,9 s (regime carregado). Cada simulação FastSim parte de t=0 em malha fechada, com 1 µs elétrico, 10 µs mecânico, 1 ms térmico, evento dt/256, e gravação de corrente/tensão a cada 1 µs. A variação de passo elétrico para 0,5 µs usa gravação a 1 µs e preserva os outros relógios. Cada configuração produz sua própria trajetória, estado inicial e portas; o replay OpenModelica correspondente usa esse mesmo estado e portas, com a regularização e parâmetros documentados em `../fastsim-predictive-merged`. Não é validação da trajetória inteira com o OpenModelica, nem uma prova de precisão física.

A referência Scilab de 0,25 µs calcula controlador, inversor e máquina independentemente do FastSim, com PWM e tempo morto quantizados e chaves/diodos idealizados. A nova instrumentação não altera 9.021 amostras de controle do Scilab em comparação com `../fastsim-foc/reference.sce`, com tolerância 1e-10; também confere os 20 instantes de controle de cada janela FastSim contra a simulação sem observador. Na tensão, o Scilab registra o valor usado no subintervalo seguinte, escolhido em seu ponto médio; FastSim registra a saída no instante. Os modelos e instantes de comando diferem: valores de tensão não representam limites laterais equivalentes na borda.

| Início | OpenModelica: maior diferença de corrente, 1 / 0,5 µs | OpenModelica: maior diferença de tensão, 1 / 0,5 µs | Scilab: RMS das 3 correntes, 1 µs | Scilab: amostras de tensão >100 V |
|---:|---:|---:|---:|---:|
| 0,1 s | 0,475 / 0,476 µA | 0,000120 / 0,000120 mV | 7,254 mA | 0 / 2.000 |
| 0,6 s | 8,314 / 8,309 µA | 9,811 / 5,079 mV | 6,544 mA | 7 / 2.000 |
| 0,9 s | 0,436 / 0,253 µA | 0,000120 / 0,000120 mV | 5,849 mA | 9 / 2.000 |

Os máximos do OpenModelica usam amostras a 1 µs, excluindo pontos a menos de 0,1 ns de borda comandada; os seis estados de porta são conferidos nos pontos restantes. O limite >100 V é uma classificação descritiva, não critério de aprovação. Diferenças grandes de tensão do Scilab coincidem com modelos e convenções que podem divergir; esta comparação não demonstra uma causa individual. As três correntes foram analisadas, embora o gráfico mostre somente a fase a. A tensão no gráfico é subamostrada a 5 µs para legibilidade: as métricas usam todos os pontos de 1 µs e o gráfico pode omitir diferenças curtas.

Para cada uma das 240 transições de porta por janela, foi também selecionado o ponto de grade anterior e o posterior (desconsiderando pontos a menos de 0,1 ns de qualquer borda). No caso de carga a 1 µs, a diferença máxima de tensão nessas seleções foi 9,811 mV, em 0,601642 s; com passo de 0,5 µs foi 5,079 mV. São pontos de grade próximos, **não limites laterais exatos**; pares selecionados podem coincidir entre transições e não cobrem eventos internos de diodos. Refinar a tolerância OpenModelica de 1e-10 para 1e-11 resultou em 9,813 / 4,908 mV, respectivamente; não basta para estabelecer convergência da tensão em qualquer condição.

`results.json` contém métricas por fase, velocidade, torque, número de pontos e refinamento da tolerância. O SVG está em `docs/validation/fastsim-foc-predictive-waveforms.svg` na PR documental.

## Reprodução

Requer Node, Python, Scilab CLI, OpenModelica, compilador C e Matplotlib para a figura. Os scripts abaixo geram dados temporários; cada log OpenModelica contém o diretório com os dados brutos, usado pelo comparador.

```sh
mkdir -p /tmp/foc-precision
node scripts/validation/fastsim-foc/fastsim.mjs /tmp/foc-precision/fast-controls.csv 1
FOC_STEP=0.00000025 FOC_OUTPUT=/tmp/foc-precision/original-controls.csv scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
FOC_STEP=0.00000025 FOC_OUTPUT=/tmp/foc-precision/controls.csv FOC_WAVE_OUTPUT=/tmp/foc-precision/wave.csv scilab-cli -nb -f scripts/validation/fastsim-foc-precision/reference.sce
for window in 0.1 0.6 0.9; do
  for step in 1 0.5; do
    python3 scripts/validation/fastsim-predictive-merged/compare.py "$step" 1e-10 10 extrapolate "$window" > "/tmp/foc-precision/omc-$window-$step.log"
  done
done
for step in 1 0.5; do
  python3 scripts/validation/fastsim-predictive-merged/compare.py "$step" 1e-11 10 extrapolate 0.6 > "/tmp/foc-precision/tight-$step.log"
done
python3 scripts/validation/fastsim-foc-precision/compare.py /tmp/foc-precision /tmp/foc-precision/wave.csv /tmp/foc-precision/controls.csv /tmp/foc-precision/original-controls.csv /tmp/foc-precision/fast-controls.csv > /tmp/foc-precision/results.json
python3 scripts/validation/fastsim-foc-precision/plot.py /tmp/foc-precision /tmp/foc-precision/wave.csv /tmp/foc-precision/waveforms.svg
```
