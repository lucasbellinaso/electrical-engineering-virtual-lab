# ADC: Amostragem e quantização

Simulador interativo de conversão analógico-digital (`simulators/signal-processing/adc-sampling-quantization/`) em `pt-BR`, `en` e `es`.

## Modelo matemático

- **Sinal contínuo de entrada:** senoide, soma de dois tons, onda triangular ou dente de serra (séries de Fourier truncadas para formas periódicas não senoidais).
- **Filtro anti-aliasing opcional:** passa-baixas Butterworth de 2ª ordem em regime permanente, com resposta em frequência

  $$H_{\text{AAF}}(j\omega) = \frac{1}{1 - (\omega/\omega_c)^2 + j\sqrt{2}\,(\omega/\omega_c)}.$$

- **Amostragem uniforme:** instantes $t_n = n / f_s$, frequência de Nyquist $f_{\text{Nyq}} = f_s / 2$ e frequência aparente

  $$f_{\text{alias}} = \left|f_0 - f_s \operatorname{round}\!\left(\frac{f_0}{f_s}\right)\right| \in \left[0,\,\frac{f_s}{2}\right].$$

- **Quantizador clássico:** passo $\Delta = (V_{\max} - V_{\min})/2^N$ com $L = 2^N$ níveis e códigos $k \in \{0,\dots,2^N-1\}$:
  - **Mid-tread:** $y_k = V_{\min} + k\Delta$, $k = \operatorname{clip}(\lfloor (x - V_{\min})/\Delta + 0{,}5\rfloor,\,0,\,L-1)$.
  - **Mid-rise:** $y_k = V_{\min} + (k + 0{,}5)\Delta$, $k = \operatorname{clip}(\lfloor (x - V_{\min})/\Delta\rfloor,\,0,\,L-1)$.
  - **Truncamento (`floor`):** $y_k = V_{\min} + k\Delta$, $k = \operatorname{clip}(\lfloor (x - V_{\min})/\Delta\rfloor,\,0,\,L-1)$.
- **Reconstrução e espectro:** segurador de ordem zero (ZOH) ou interpolação $\text{sinc}$ finita; espectro via `fft()` de `assets/js/core/signal.js` com janela de Hann em $\text{dBFS}$.

## Limitações conhecidas

- A interpolação $\text{sinc}$ opera sobre a janela finita de amostras visível, podendo apresentar ondulação de borda nas extremidades.
- O filtro anti-aliasing modela apenas o regime permanente senoidal/harmônico (sem transitório inicial de ligação).
- Não modela jitter de amostragem, DNL/INL não lineares nem ruído térmico analógico.

## Verificação

Ver [docs/validation/adc-sampling-quantization.md](validation/adc-sampling-quantization.md) e `tests/adc-sampling-quantization.test.mjs`.
