// Language-independent LaTeX derivations, rendered locally via KaTeX.
// Explanations and step headings live in locales.json.
export const steps = [
  [
    String.raw`x[n] = x(nT_s),\quad T_s = \frac{1}{f_s},\quad f_{\text{Nyq}} = \frac{f_s}{2},\quad f_s \ge 2f_{\max}`,
    String.raw`f_{\text{alias}} = \left|\,f_0 - f_s \operatorname{round}\!\left(\frac{f_0}{f_s}\right)\right| \in \left[0,\,\frac{f_s}{2}\right]`
  ],
  [
    String.raw`H_{\text{AAF}}(j\omega) = \frac{1}{1 - (\omega/\omega_c)^2 + j\sqrt{2}\,(\omega/\omega_c)},\quad \omega_c = 2\pi f_c`,
    String.raw`\hat{x}_{\text{sinc}}(t) = \sum_{n=0}^{N_s-1} x_q[n]\,\operatorname{sinc}\!\left(\frac{t - nT_s}{T_s}\right),\quad \operatorname{sinc}(u) = \frac{\sin(\pi u)}{\pi u}`
  ],
  [
    String.raw`L = 2^N,\quad \Delta = \frac{V_{\max} - V_{\min}}{2^N},\quad R_b = N f_s`,
    String.raw`\text{mid-tread: } y_k = V_{\min} + k\Delta,\quad k = \operatorname{clip}\!\left(\left\lfloor \frac{x - V_{\min}}{\Delta} + \frac{1}{2} \right\rfloor,\,0,\,2^N - 1\right)`
  ],
  [
    String.raw`\text{mid-rise: } y_k = V_{\min} + \left(k + \frac{1}{2}\right)\Delta,\quad k = \operatorname{clip}\!\left(\left\lfloor \frac{x - V_{\min}}{\Delta} \right\rfloor,\,0,\,2^N - 1\right)`,
    String.raw`e_q[n] = x_q[n] - x[n],\quad \sigma_q = \frac{\Delta}{\sqrt{12}},\quad \text{SQNR}_{\text{ideal}} = 6.0206\,N + 1.7609\text{ dB},\quad \text{ENOB} = \frac{\text{SQNR} - 1.7609}{6.0206}`
  ]
];
