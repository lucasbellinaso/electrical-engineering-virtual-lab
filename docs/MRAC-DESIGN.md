# MRAC Design

[Abrir laboratório / Open laboratory / Abrir laboratorio](../simulators/control-systems/mrac-design/index.html) · [Português](#português) · [English](#english) · [Español](#español) · [Equações / Equations / Ecuaciones](#equações--equations--ecuaciones)

## Português

O **MRAC Design**, de **Rodrigo Varella Tambara (UFSM)**, é um laboratório avançado de Sistemas de Controle. Permite comparar o gradiente e os mínimos quadrados (LS) em um controlador adaptativo por modelo de referência, observando o erro de seguimento, o erro aumentado, a ação de controle e a evolução dos ganhos. Para isolar o efeito de uma escolha, mantenha planta, modelo, referência e amostragem fixos enquanto troca a lei adaptativa, a normalização ou a modificação sigma.

- **Planta e modelo.** Informe coeficientes em potências decrescentes de $s$. A planta admite ordem de 1 a 3 e o modelo de referência, de 1 a 2. As funções de transferência são SISO e estritamente próprias. A discretização por retenção de ordem zero (ZOH) supõe entrada constante entre amostras e gera os coeficientes da recorrência em potências de $z^{-1}$.
- **Controlador.** Os filtros internos, a adaptação dos ganhos e a atualização da matriz LS usam Euler explícito. Se $F=q=0$, informe $[\theta_y,\theta_r]$. Nos demais casos, informe $[\theta_1,\theta_2,\theta_y,\theta_r]$. O sinal de $k_p/k_m$ é informado pelo usuário. A normalização ponderada por $\Gamma$ exige gradiente e a ponderada por $P$ exige LS. O padrão é a modificação sigma desativada. O chaveamento original fica em zero até o limiar $M_0$, inclusive, e a transição linear atinge $\sigma_0$ em $2M_0$.
- **Amostragem.** O período $T_s$ e a duração nominal $T$ são em segundos. A simulação calcula $N=\operatorname{round}(T/T_s)$, entre 5 e 500.000. O histórico inicial e a primeira amostra calculada compartilham a marca de tempo zero, inclusive no CSV. A senoide e a onda quadrada usam o relógio de amostragem do algoritmo original, com o deslocamento indicado nas equações abaixo. A frequência é em hertz e a fase é informada em graus. Para um degrau, a referência usa apenas a amplitude.
- **Leitura dos dados.** Os eixos são lineares. As unidades de amplitude e dos demais sinais dependem da planta e da referência configuradas. O CSV usa ponto decimal e nomes de colunas fixos para facilitar a comparação entre idiomas. As colunas dos filtros inativos e as posições da diagonal de $P$ não usadas ficam em zero.
- **Limites.** O estado é experimental. Escolhas de ganho, parâmetros dos filtros, período de amostragem ou polinômios mal condicionados podem produzir resultados inadequados ou divergência numérica. O simulador sinaliza a perda de finitude ou a normalização inválida. A execução bem-sucedida e os testes de regressão cobrem os casos exercitados. A estabilidade e a convergência de ganhos dependem das hipóteses de projeto e da excitação. Consulte os [critérios de validação do EEVL](VALIDATION.md).

## English

**MRAC Design**, by **Rodrigo Varella Tambara (UFSM)**, is an advanced control-systems laboratory. It compares gradient and least-squares (LS) laws in a model reference adaptive controller, with plots for the tracking error, augmented error, control action, and controller gains. To isolate one choice, keep the plant, model, reference, and sampling fixed while changing the adaptive law, normalization, or sigma modification.

- **Plant and model.** Enter coefficients in descending powers of $s$. The plant supports orders 1 to 3 and the reference model supports orders 1 to 2. Both transfer functions are SISO and strictly proper. Zero-order hold (ZOH) discretization assumes constant input between samples and produces recurrence coefficients in powers of $z^{-1}$.
- **Controller.** The internal filters, gain adaptation, and LS matrix use explicit Euler updates. If $F=q=0$, enter $[\theta_y,\theta_r]$. In all other cases, enter $[\theta_1,\theta_2,\theta_y,\theta_r]$. Enter the sign of $k_p/k_m$. The normalization weighted by $\Gamma$ requires gradient adaptation and the one weighted by $P$ requires LS. Sigma modification is off by default. The original switching rule stays at zero through the threshold $M_0$, while the linear transition reaches $\sigma_0$ at $2M_0$.
- **Sampling.** Sampling period $T_s$ and nominal duration $T$ are in seconds. The simulation allocates $N=\operatorname{round}(T/T_s)$, from 5 to 500,000 samples. The initial history and first computed sample share timestamp zero, including in the CSV. The sine and square waves use the sampling clock of the original algorithm with the offset given in the equations below. Frequency is in hertz and phase is entered in degrees. A step reference uses only amplitude.
- **Reading the data.** Plot axes are linear. Amplitude and signal units depend on the plant and the configured reference. CSV exports use a decimal point and fixed column names for comparison across languages. Inactive filter columns and unused diagonal entries of $P$ are zero.
- **Limits.** This is an experimental simulator. Some choices of gains, filter coefficients, sampling period, or ill-conditioned polynomials can yield inaccurate results or numerical divergence. The simulator reports non-finite results or invalid normalization. Successful simulation and regression tests cover the cases exercised. Stability and gain convergence depend on the design assumptions and excitation. See the [EEVL validation criteria](VALIDATION.md).

## Español

**MRAC Design**, de **Rodrigo Varella Tambara (UFSM)**, es un laboratorio avanzado de Sistemas de Control. Permite comparar el gradiente y los mínimos cuadrados (LS) en un controlador adaptativo por modelo de referencia y observar el error de seguimiento, el error aumentado, la acción de control y la evolución de las ganancias. Para aislar el efecto de un cambio, mantén fijas la planta, el modelo, la referencia y el muestreo mientras cambias la ley adaptativa, la normalización o la modificación sigma.

- **Planta y modelo.** Introduce los coeficientes en orden decreciente de potencias de $s$. La planta admite órdenes de 1 a 3 y el modelo de referencia, de 1 a 2. Ambas funciones de transferencia son SISO y estrictamente propias. La discretización mediante un retenedor de orden cero (ZOH) supone una entrada constante entre muestras y genera los coeficientes de la recurrencia en potencias de $z^{-1}$.
- **Controlador.** Los filtros internos, la adaptación de las ganancias y la actualización de la matriz LS usan Euler explícito. Si $F=q=0$, introduce $[\theta_y,\theta_r]$. En los demás casos, introduce $[\theta_1,\theta_2,\theta_y,\theta_r]$. Introduce también el signo de $k_p/k_m$. La normalización ponderada por $\Gamma$ requiere gradiente y la ponderada por $P$ requiere LS. La modificación sigma está desactivada de forma predeterminada. La conmutación original permanece en cero hasta el umbral $M_0$, inclusive, mientras que la transición lineal alcanza $\sigma_0$ en $2M_0$.
- **Muestreo.** El período $T_s$ y la duración nominal $T$ se expresan en segundos. La simulación calcula $N=\operatorname{round}(T/T_s)$, entre 5 y 500.000 muestras. El historial inicial y la primera muestra calculada comparten la marca temporal cero, también en el CSV. Las ondas senoidal y cuadrada usan el reloj de muestreo del algoritmo original con el desplazamiento indicado en las ecuaciones. La frecuencia se expresa en hercios y la fase se introduce en grados. La referencia de escalón solo usa la amplitud.
- **Lectura de los datos.** Los ejes son lineales. Las unidades de amplitud y de las demás señales dependen de la planta y de la referencia configuradas. El CSV usa un punto decimal y nombres de columnas fijos para comparar los datos entre idiomas. Las columnas de los filtros inactivos y las posiciones de la diagonal de $P$ que no se usan quedan en cero.
- **Límites.** El simulador es experimental. Algunas combinaciones de ganancias, coeficientes de filtro, período de muestreo o polinomios mal condicionados pueden producir resultados inexactos o divergencia numérica. El simulador avisa cuando los resultados dejan de ser finitos o la normalización es inválida. La ejecución y las pruebas de regresión cubren los casos ensayados. La estabilidad y la convergencia de las ganancias dependen de los supuestos de diseño y de la excitación. Consulta los [criterios de validación del EEVL](VALIDATION.md).

## Equações / Equations / Ecuaciones

### Discretização / Discretization / Discretización

Realização em espaço de estados / State-space realization / Realización en espacio de estados

$$
\dot x=Ax+Bu,\qquad y=Cx,\qquad
\begin{bmatrix}A_d&B_d\\0&I\end{bmatrix}=
\exp\left(T_s\begin{bmatrix}A&B\\0&0\end{bmatrix}\right).
$$

Coeficientes $a_i$ de $\det(zI-A_d)$ / Coefficients $a_i$ of $\det(zI-A_d)$ / Coeficientes $a_i$ de $\det(zI-A_d)$

$$
a_0=1,\qquad h_0=0,\qquad h_i=CA_d^{i-1}B_d\ (i\ge 1),\qquad
b_i=\sum_{j=0}^{i}a_jh_{i-j}\quad(0\le i\le n).
$$

Recorrência para entrada $x_k$ genérica / Recurrence for a generic input $x_k$ / Recurrencia para una entrada genérica $x_k$

$$
H\{x\}_k=-\sum_{i=1}^{n}a_i H\{x\}_{k-i}+\sum_{i=0}^{n}b_i x_{k-i}.
$$

As duas funções $H_p$ e $H_m$ usam a mesma construção. A integração usa as rotinas compartilhadas `tf2ss`, `c2d` e `charpoly` e recupera o numerador por parâmetros de Markov, como no original. O `c2d` compartilhado balanceia a matriz e usa a exponencial de Padé, enquanto o HTML recebido usava uma expansão de Taylor com escalonamento.

Both $H_p$ and $H_m$ use this construction. The integrated app uses the shared `tf2ss`, `c2d`, and `charpoly` routines and recovers the numerator from Markov parameters, as in the original. The shared `c2d` balances the matrix and uses a Padé exponential. The supplied HTML used a scaled Taylor expansion.

Las dos funciones $H_p$ y $H_m$ usan esta construcción. La integración usa las rutinas compartidas `tf2ss`, `c2d` y `charpoly` y recupera el numerador mediante parámetros de Markov, como en el original. La versión compartida de `c2d` balancea la matriz y usa la exponencial de Padé. El HTML recibido usaba una expansión de Taylor con escalado.

### Ordem de atualização / Update order / Orden de actualización

**1.** Para ordem de planta $n_p$, a primeira amostra calculada é $k_0=n_p+1$ (índices JavaScript base zero). O histórico anterior tem sinais zero, parâmetros iniciais informados e $m=1$. As trajetórias calculadas usam $t_k=(k-k_0)T_s$, até $(N-1-k_0)T_s$. A fase configurada é convertida em radianos e o argumento da senoide é $2\pi f(k+1)T_s+\phi$. A onda quadrada vale $+A$ quando essa senoide é maior ou igual a zero e $-A$ nos demais casos.

For plant order $n_p$, the first computation occurs at $k_0=n_p+1$ (zero-based JavaScript indices). The preceding history has zero signals, the initial gains entered by the user, and $m=1$. Computed trajectories use $t_k=(k-k_0)T_s$ through $(N-1-k_0)T_s$. The configured phase is converted to radians, and the sine argument is $2\pi f(k+1)T_s+\phi$. The square wave is $+A$ when the sine is nonnegative and $-A$ otherwise.

Para una planta de orden $n_p$, el primer cálculo se realiza en $k_0=n_p+1$ (índices JavaScript desde cero). El historial anterior tiene señales nulas, las ganancias iniciales introducidas y $m=1$. Las trayectorias calculadas usan $t_k=(k-k_0)T_s$ hasta $(N-1-k_0)T_s$. La fase se convierte a radianes y el argumento de la senoide es $2\pi f(k+1)T_s+\phi$. La onda cuadrada vale $+A$ cuando la senoide es mayor o igual que cero y $-A$ en los demás casos.

**2.** Saídas e regressores / Outputs and regressors / Salidas y regresores

$$
\begin{aligned}
 y_k&=H_p\{u\}_k, & y_{m,k}&=H_m\{r\}_k,\\
 \omega_{1,k}&=(1+T_sF)\omega_{1,k-1}+T_s q u_{k-1}, &
 \omega_{2,k}&=(1+T_sF)\omega_{2,k-1}+T_s q y_{k-1},\\
 \omega_k&=[\omega_{1,k},\omega_{2,k},y_k,r_k]^T, &
 \zeta_k&=H_m\{\omega\}_k.
\end{aligned}
$$

Com dois ganhos, $\omega_k$ e $\zeta_k$ se reduzem às duas últimas entradas nas operações do controlador. Os dois primeiros sinais de $\omega_k$ já são zero com os filtros desligados. O coeficiente $F$ é dado em $\mathrm{s}^{-1}$. Escolha as unidades de $q$ de modo que $T_sq$ converta a unidade da entrada na unidade do sinal filtrado.

With two gains, the controller uses the last two entries of $\omega_k$ and $\zeta_k$. The first two signals of $\omega_k$ are already zero when the filters are disabled. The coefficient $F$ is in $\mathrm{s}^{-1}$. Choose units for $q$ so that $T_sq$ converts the input unit to the filtered signal unit.

Con dos ganancias, el controlador usa las dos últimas entradas de $\omega_k$ y $\zeta_k$. Las dos primeras señales de $\omega_k$ ya son nulas cuando los filtros están desactivados. El coeficiente $F$ se expresa en $\mathrm{s}^{-1}$. Elige las unidades de $q$ de modo que $T_sq$ convierta la unidad de entrada en la unidad de la señal filtrada.

**3.** Atualização adaptativa / Adaptive update / Actualización adaptativa

$$
\begin{aligned}
G_{k-1}&=\begin{cases}\Gamma=\gamma I&\text{gradiente / gradient}\\P_{k-1}&\text{LS},\end{cases}\\
\theta_k&=\theta_{k-1}-T_s G_{k-1}\left(\sigma_{k-1}\theta_{k-1}+s_g\zeta_{k-1}\frac{\epsilon_{1,k-1}}{m_{k-1}^2}\right),
\qquad s_g=\operatorname{sgn}(k_p/k_m),\\
P_k&=P_{k-1}-T_s\frac{(P_{k-1}\zeta_{k-1})(P_{k-1}\zeta_{k-1})^T}{m_{k-1}^2}\qquad\text{(LS)}.
\end{aligned}
$$

O primeiro passo usa $P_{k_0-1}=P_0I$, $\zeta_{k_0-1}=0$ e $\sigma_{k_0-1}=0$. A diagonal de $P$ é exportada para as amostras calculadas em LS. Colunas inativas e amostras anteriores ficam em zero mesmo com $P_0$ positivo.

The first step uses $P_{k_0-1}=P_0I$, $\zeta_{k_0-1}=0$, and $\sigma_{k_0-1}=0$. The diagonal of $P$ is exported for computed LS samples. Inactive columns and earlier samples are zero even when $P_0$ is positive.

El primer paso usa $P_{k_0-1}=P_0I$, $\zeta_{k_0-1}=0$ y $\sigma_{k_0-1}=0$. La diagonal de $P$ se exporta para las muestras calculadas en LS. Las columnas inactivas y las muestras anteriores quedan en cero aunque $P_0$ sea positivo.

**4.** Ação de controle, erros e normalização / Control action, errors, and normalization / Acción de control, errores y normalización

$$
\begin{aligned}
u_k&=\theta_k^T\omega_k, & e_{1,k}&=y_k-y_{m,k},\\
\epsilon_{1,k}&=e_{1,k}+\theta_k^T\zeta_k-H_m\{u\}_k,&
m_k^2&\in\{1,\,1+\omega_k^T\omega_k,\,1+\zeta_k^T\zeta_k,\,1+\zeta_k^T\Gamma\zeta_k,\,1+\zeta_k^T P_k\zeta_k\}.
\end{aligned}
$$

**5.** Modificação sigma para o passo seguinte / Sigma modification for the next step / Modificación sigma para el paso siguiente

$$
\sigma_k=\begin{cases}
0 & \text{off},\\
\sigma_0\,\mathbf{1}_{\|\theta_k\|_2>M_0} & \text{original},\\
\sigma_0\max(0,\min(1,\|\theta_k\|_2/M_0-1)) & \text{linear}.
\end{cases}
$$

A adaptação divide por $m_k^2$ no passo seguinte e o gráfico mostra $m_k=\sqrt{m_k^2}$. A implementação exige $m_k^2>0$ e finito.

Adaptation divides by $m_k^2$ at the next step, and the plot shows $m_k=\sqrt{m_k^2}$. The implementation requires finite $m_k^2>0$.

La adaptación divide por $m_k^2$ en el paso siguiente y el gráfico muestra $m_k=\sqrt{m_k^2}$. La implementación requiere un valor finito y positivo de $m_k^2$.

## Evidência de regressão / Regression evidence / Evidencia de regresión

Comparação entre o HTML preservado no Edge 158.0.4370.45 e o modelo integrado no Node.js 26.13.1. Os cinco casos totalizaram 3.020 amostras de cada um dos 20 sinais exportados, com marcas de tempo idênticas. A tolerância para $|x- x_{\mathrm{orig}}|/\max(1,|x_{\mathrm{orig}}|)$ foi $10^{-9}$. O maior valor observado foi $6{,}21\times10^{-11}$ no erro de seguimento do caso padrão. A maior diferença absoluta foi $7{,}03\times10^{-9}$ no caso LS. A comparação mede a concordância com a versão HTML. O MATLAB App Designer e dados de bancada ficaram fora do ensaio.

The preserved HTML ran in Edge 158.0.4370.45 and the integrated model ran in Node.js 26.13.1. The five cases covered 3,020 samples of each of the 20 exported signals, with identical timestamps. The tolerance for $|x-x_{\mathrm{orig}}|/\max(1,|x_{\mathrm{orig}}|)$ was $10^{-9}$. The largest value observed was $6.21\times10^{-11}$ in the default tracking error. The largest absolute difference was $7.03\times10^{-9}$ in the LS case. The comparison measures agreement with the HTML version. The MATLAB App Designer and bench data were outside its scope.

El HTML preservado se ejecutó en Edge 158.0.4370.45 y el modelo integrado, en Node.js 26.13.1. Los cinco casos cubrieron 3.020 muestras de cada una de las 20 señales exportadas, con marcas temporales idénticas. La tolerancia para $|x-x_{\mathrm{orig}}|/\max(1,|x_{\mathrm{orig}}|)$ fue $10^{-9}$. El valor máximo observado fue $6{,}21\times10^{-11}$ en el error de seguimiento del caso predeterminado. La mayor diferencia absoluta fue $7{,}03\times10^{-9}$ en el caso LS. La comparación mide la concordancia con la versión HTML. MATLAB App Designer y los datos de laboratorio quedaron fuera del ensayo.

Os parâmetros omitidos usam os [valores padrão do modelo](../simulators/control-systems/mrac-design/model.js). Unlisted parameters use the model defaults. Los parámetros que no se indican usan los valores predeterminados del modelo.

| Caso / Case / Caso | $N$ | Parâmetros alterados / Changed parameters / Parámetros modificados |
| --- | ---: | --- |
| Padrão / Default / Predeterminado | 1.000 | `DEFAULT_PARAMETERS` |
| LS | 1.000 | `law=LS, norm=P, sig=Original, ref=step` |
| Dois ganhos / Two gains / Dos ganancias | 400 | `pn=[2], pd=[1,2], mn=[2], md=[1,2], F=0, q=0, theta=[0.1,0.8], ts=0.001, T=0.4, ref=square, amp=2, freq=3, norm=G, sig=Linear transition, M=0.2` |
| Planta de terceira ordem / Third-order plant / Planta de tercer orden | 420 | `pn=[4], pd=[1,9,26,24], mn=[4], md=[1,7,12], F=-8, q=8, theta=[0,0,0,0.5], ts=0.002, T=0.84, ref=sine, amp=1, freq=1, norm=w` |
| $m=1$ | 200 | `F=-4, q=4, pn=[1], pd=[1,3], mn=[1], md=[1,4], ref=step, amp=1, g=0.5, ts=0.004, T=0.8, norm=1` |

Execute / Run / Ejecuta `node --test tests/mrac-design.test.mjs`.

- **PT-BR.** Os [oito testes do modelo](../tests/mrac-design.test.mjs) conferem respostas analíticas de primeira a terceira ordem, ganho pequeno, leis adaptativas, normalizações, limiar de sigma, fase da referência, entradas inválidas e divergência. As comparações numéricas pontuais usam tolerância absoluta de $10^{-13}$, aplicada à razão no caso de ganho pequeno.
- **EN.** The eight model tests check analytical responses from first to third order, small gain, adaptation laws, normalization, the sigma threshold, reference phase, invalid inputs, and divergence. Numerical comparisons use an absolute tolerance of $10^{-13}$, applied to the ratio in the small-gain case.
- **ES.** Las ocho pruebas del modelo comprueban respuestas analíticas de primer a tercer orden, ganancia pequeña, leyes adaptativas, normalización, umbral de sigma, fase de referencia, entradas inválidas y divergencia. Las comparaciones numéricas usan una tolerancia absoluta de $10^{-13}$, aplicada al cociente en el caso de ganancia pequeña.

## Referência / Reference / Referencia

TAMBARA, Rodrigo Varella. *Controle Adaptativo: teoria e aplicação*. 1. ed. Editora UFSM, 2024. ISBN 9786557161234. Capítulo / Chapter / Capítulo 4, *Controle por modelo de referência*. Apêndice / Appendix / Apéndice D, *Guia do aplicativo MRAC Design*. [Google Books](https://books.google.com.br/books/about/Controle_Adaptativo.html?id=mkcAEQAAQBAJ&redir_esc=y) · [Editora UFSM](https://editoraufsm.com.br/assuntos/ciencias-naturais-e-exatas/controle-adaptativo-ebook.html)

## Licença / License / Licencia

- **PT-BR.** Rodrigo Varella Tambara autorizou a distribuição do HTML original no repositório e da adaptação no EEVL sob a [licença MIT](../LICENSE).
- **EN.** Rodrigo Varella Tambara authorized distribution of the original HTML in the repository and the EEVL adaptation under the [MIT License](../LICENSE).
- **ES.** Rodrigo Varella Tambara autorizó la distribución del HTML original en el repositorio y de la adaptación en el EEVL bajo la [licencia MIT](../LICENSE).

[Proveniência do HTML fornecido / Supplied HTML provenance / Procedencia del HTML recibido](provenance.json)
