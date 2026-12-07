# Validação — ADC: Amostragem e quantização

- **Versão do modelo:** `1.0.0`
- **Ambiente de execução dos testes:** Node.js `v22+` (`node --test tests/adc-sampling-quantization.test.mjs`)
- **Escopo:** verificação analítica e numérica do modelo puro em `simulators/signal-processing/adc-sampling-quantization/model.js`. Não substitui medições em hardware de aquisição de dados.

## Casos verificados

| Caso | Critério / referência | Resultado |
|---|---|---|
| Quantizador `mid-tread` | Nível exato $0\text{ V}$ em faixa simétrica; $|e_q| \le \Delta/2$ sem saturação | Aprovado |
| Quantizador `mid-rise` | Limiar em $0\text{ V}$ ($y = \pm\Delta/2$); $|e_q| \le \Delta/2$ em $[V_{\min}, V_{\max})$ | Aprovado |
| Quantizador `truncate` | $e_q \in [-\Delta, 0]$ sem saturação; erro médio próximo de $-\Delta/2$ | Aprovado |
| Saturação (`clipping`) | Códigos ceifados em $0$ e $2^N - 1$ fora de $[V_{\min}, V_{\max}]$ | Aprovado |
| Aliasing | $f_{\text{alias}} = |f_0 - f_s \operatorname{round}(f_0/f_s)|$ e pico FFT em $150\text{ Hz}$ ($f_0=850, f_s=1000$) | Aprovado |
| SQNR e ruído RMS | Senoide $8\text{ bits}$ incoerente: $\text{SQNR} \approx 6{,}02N + 1{,}76\text{ dB}$ ($\pm 0{,}6\text{ dB}$); $e_{\text{rms}} \approx \Delta/\sqrt{12}$ ($\pm 5\%$) | Aprovado |
| Filtro Butterworth 2ª ordem | Ganho $-3{,}01\text{ dB}$ em $f = f_c$ ($1/\sqrt{2}$); atenuação $>10\text{ dB}$ de tom fora da banda | Aprovado |
| Entradas inválidas | Rejeição explícita de $V_{\max} \le V_{\min}$, $N \notin [1,12]$, $f_s \le 0$, `NaN` e $>4096$ amostras | Aprovado |
