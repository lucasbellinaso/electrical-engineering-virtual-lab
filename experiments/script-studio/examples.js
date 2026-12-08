// Exemplos do menu "Exemplos" do EEVL Scripts (sem DOM, sem imports de runtime).
// Cada exemplo tem o MESMO código nos três idiomas; só comentários e textos impressos (fprintf, title, legend...)
// são traduzidos (en e es: tradução automática, não revisada). tests/script-studio-examples.test.mjs executa todas as
// fontes pelo tradutor + runtime reais e confere que o código sem comentários e sem strings é idêntico entre idiomas.

export const EXAMPLES = Object.freeze([
  Object.freeze({ id: "scientific-plot", file: "exemplo_plot_cientifico.evls",
    title: Object.freeze({"pt-BR":"Gráficos científicos — IEEE","en":"Scientific plots — IEEE","es":"Gráficos científicos — IEEE"}),
    summary: Object.freeze({"pt-BR":"Uma e duas colunas, altura em mm, LaTeX e estilos automáticos.","en":"Single and double columns, height in mm, LaTeX and automatic styles.","es":"Una y dos columnas, altura en mm, LaTeX y estilos automáticos."}),
    source: Object.freeze({"pt-BR":"% Resposta RC; o estilo define fonte, largura e aparência das curvas.\nset(groot, 'DefaultFigurePlotStyle', 'ieee-single');\nset(groot, 'MathNotation', 'auto');\nt = linspace(0, 0.05, 501);\nv_C = 5*(1-exp(-t/0.01));\nv_ref = 5+0*t;\nfigure(1, 'Height', 65);\nplot(t*1000, v_C, t*1000, v_ref);\nxlabel('$t\\;(\\mathrm{ms})$', 'Interpreter', 'latex');\nylabel('$v\\;(\\mathrm{V})$', 'Interpreter', 'latex');\nlegend('$v_C$', '$v_{\\mathrm{ref}}$', 'Interpreter', 'latex', 'Location', 'southeast');\ngrid off;\nfigure(2, 'PlotStyle', 'ieee-double', 'Height', 75);\nplot(t*1000, v_C, t*1000, v_ref);\nxlabel('$t\\;(\\mathrm{ms})$', 'Interpreter', 'latex');\nylabel('$v\\;(\\mathrm{V})$', 'Interpreter', 'latex');\nlegend('$v_C$', '$v_{\\mathrm{ref}}$', 'Interpreter', 'latex', 'Location', 'southeast');\ngrid off;\n\n% Para exportar, descomente:\n% exportgraphics(1, 'rc_single.svg');\n% exportgraphics(2, 'rc_double.png', 'Resolution', 600);\n","en":"% RC response; the style sets font, width and series appearance.\nset(groot, 'DefaultFigurePlotStyle', 'ieee-single');\nset(groot, 'MathNotation', 'auto');\nt = linspace(0, 0.05, 501);\nv_C = 5*(1-exp(-t/0.01));\nv_ref = 5+0*t;\nfigure(1, 'Height', 65);\nplot(t*1000, v_C, t*1000, v_ref);\nxlabel('$t\\;(\\mathrm{ms})$', 'Interpreter', 'latex');\nylabel('$v\\;(\\mathrm{V})$', 'Interpreter', 'latex');\nlegend('$v_C$', '$v_{\\mathrm{ref}}$', 'Interpreter', 'latex', 'Location', 'southeast');\ngrid off;\nfigure(2, 'PlotStyle', 'ieee-double', 'Height', 75);\nplot(t*1000, v_C, t*1000, v_ref);\nxlabel('$t\\;(\\mathrm{ms})$', 'Interpreter', 'latex');\nylabel('$v\\;(\\mathrm{V})$', 'Interpreter', 'latex');\nlegend('$v_C$', '$v_{\\mathrm{ref}}$', 'Interpreter', 'latex', 'Location', 'southeast');\ngrid off;\n\n% To export, uncomment:\n% exportgraphics(1, 'rc_single.svg');\n% exportgraphics(2, 'rc_double.png', 'Resolution', 600);\n","es":"% Respuesta RC; el estilo define fuente, ancho y apariencia de las curvas.\nset(groot, 'DefaultFigurePlotStyle', 'ieee-single');\nset(groot, 'MathNotation', 'auto');\nt = linspace(0, 0.05, 501);\nv_C = 5*(1-exp(-t/0.01));\nv_ref = 5+0*t;\nfigure(1, 'Height', 65);\nplot(t*1000, v_C, t*1000, v_ref);\nxlabel('$t\\;(\\mathrm{ms})$', 'Interpreter', 'latex');\nylabel('$v\\;(\\mathrm{V})$', 'Interpreter', 'latex');\nlegend('$v_C$', '$v_{\\mathrm{ref}}$', 'Interpreter', 'latex', 'Location', 'southeast');\ngrid off;\nfigure(2, 'PlotStyle', 'ieee-double', 'Height', 75);\nplot(t*1000, v_C, t*1000, v_ref);\nxlabel('$t\\;(\\mathrm{ms})$', 'Interpreter', 'latex');\nylabel('$v\\;(\\mathrm{V})$', 'Interpreter', 'latex');\nlegend('$v_C$', '$v_{\\mathrm{ref}}$', 'Interpreter', 'latex', 'Location', 'southeast');\ngrid off;\n\n% Para exportar, quite el comentario:\n% exportgraphics(1, 'rc_single.svg');\n% exportgraphics(2, 'rc_double.png', 'Resolution', 600);\n"}) }),
  Object.freeze({ id: "exportgraphics", file: "exemplo_exportgraphics.evls",
    title: Object.freeze({"pt-BR":"Exportação de figuras para artigos","en":"Exporting figures for papers","es":"Exportación de figuras para artículos"}),
    summary: Object.freeze({"pt-BR":"Resposta ao degrau de um circuito RC; exportação SVG e PNG a 300 DPI com formatação científica.","en":"RC circuit step response; SVG and 300 DPI PNG export with scientific formatting.","es":"Respuesta al escalón de un circuito RC; exportación SVG y PNG a 300 DPI con formato científico."}),
    source: Object.freeze({
      "pt-BR": String.raw`%% Resposta ao degrau de um circuito RC
% Escolha a pasta de trabalho; sem pasta, os arquivos serão baixados.
% Tensão no capacitor: vc(t) = V*(1-exp(-t/(R*C))).

R = 1000;
C = 10e-6;
V = 5;
τ = R*C;
t = linspace(0, 5*τ, 501);
vc = V*(1-exp(-t/τ));

figure(1);
clf;
plot(t*1000, vc, 'b-', 'LineWidth', 2);
hold on;
% A linha tracejada representa a tensão final.
plot([0 5*τ*1000], [V V], 'k--', 'LineWidth', 1);
hold off;
title('Resposta ao degrau de um circuito RC');
xlabel('t (ms)');
ylabel('v_C (V)');
legend('Capacitor', 'Valor final', 'Location', 'southeast');
xlim([0 5*τ*1000]);
ylim([0 1.1*V]);
grid on;

% SVG vetorial e PNG a 300 DPI, com fundo branco.
exportgraphics(gcf, 'figures/rc_step.svg');
exportgraphics(gcf, 'figures/rc_step.png', 'Resolution', 300);
`,
      "en": String.raw`%% RC circuit step response
% Choose a working folder; without one, files will be downloaded.
% Capacitor voltage: vc(t) = V*(1-exp(-t/(R*C))).

R = 1000;
C = 10e-6;
V = 5;
τ = R*C;
t = linspace(0, 5*τ, 501);
vc = V*(1-exp(-t/τ));

figure(1);
clf;
plot(t*1000, vc, 'b-', 'LineWidth', 2);
hold on;
% The dashed line represents the final voltage.
plot([0 5*τ*1000], [V V], 'k--', 'LineWidth', 1);
hold off;
title('RC circuit step response');
xlabel('t (ms)');
ylabel('v_C (V)');
legend('Capacitor', 'Final value', 'Location', 'southeast');
xlim([0 5*τ*1000]);
ylim([0 1.1*V]);
grid on;

% Vector SVG and 300 DPI PNG with white background.
exportgraphics(gcf, 'figures/rc_step.svg');
exportgraphics(gcf, 'figures/rc_step.png', 'Resolution', 300);
`,
      "es": String.raw`%% Respuesta al escalón de un circuito RC
% Seleccione la carpeta de trabajo; sin carpeta, los archivos se descargarán.
% Tensión del capacitor: vc(t) = V*(1-exp(-t/(R*C))).

R = 1000;
C = 10e-6;
V = 5;
τ = R*C;
t = linspace(0, 5*τ, 501);
vc = V*(1-exp(-t/τ));

figure(1);
clf;
plot(t*1000, vc, 'b-', 'LineWidth', 2);
hold on;
% La línea discontinua representa la tensión final.
plot([0 5*τ*1000], [V V], 'k--', 'LineWidth', 1);
hold off;
title('Respuesta al escalón de un circuito RC');
xlabel('t (ms)');
ylabel('v_C (V)');
legend('Capacitor', 'Valor final', 'Location', 'southeast');
xlim([0 5*τ*1000]);
ylim([0 1.1*V]);
grid on;

% SVG vectorial y PNG a 300 DPI con fondo blanco.
exportgraphics(gcf, 'figures/rc_step.svg');
exportgraphics(gcf, 'figures/rc_step.png', 'Resolution', 300);
`,
    }) }),
  Object.freeze({ id: "fast-run", file: "exemplo_fast_run.evls",
    title: Object.freeze({"pt-BR": "Fast Run: circuito RLC com 3 milhões de passos", "en": "Fast Run: RLC circuit with 3 million steps", "es": "Fast Run: circuito RLC con 3 millones de pasos"}),
    summary: Object.freeze({"pt-BR": "Laço escalar pesado de engenharia elétrica: compare o tempo do Run com o do Fast Run.", "en": "Heavy scalar loop from electrical engineering: compare the time of Run and Fast Run.", "es": "Lazo escalar pesado de ingeniería eléctrica: compare el tiempo de Run y de Fast Run."}),
    source: Object.freeze({
      "pt-BR": String.raw`%% Fast Run: simulação de um circuito RLC série com 3 milhões de passos
% O que este exemplo mostra: um laço escalar longo (típico de simulação de circuitos) é
% exatamente o caso em que o Fast Run ganha mais do Run.
%
% Como usar:
%   1) Rode com Run e anote o tempo impresso no console.
%   2) Rode de novo com Fast Run e compare. O resultado (energia e gráficos) é o mesmo.
%   (O Run permite pausar, passo a passo e pontos de parada; o Fast Run só executa, mas bem mais rápido.)
%
% Circuito: fonte de onda quadrada Vin (0 ou 12 V, 1 kHz) -> R -> L -> C. Equações de estado:
%   L*diL/dt = u - R*iL - vC      C*dvC/dt = iL
% Integração pelo método de Euler semi-implícito (Euler-Cromer): atualiza iL e depois vC com o iL novo,
% o que mantém a oscilação LC estável com passo pequeno.

R = 0.5;                % resistência (ohm)
L = 100e-6;             % indutância (H)
C = 100e-6;             % capacitância (F)
Vin = 12;               % amplitude da fonte (V)
fq = 1000;              % frequência da onda quadrada (Hz)
dt = 1e-8;              % passo de integração (s)
N = 3000000;            % número de passos (Run: alguns segundos). Marca de teste: N
nplot = 1000;           % pontos guardados para o gráfico (decimação)
K = floor(N/nplot);     % guarda uma amostra a cada K passos

metade = round(1/(2*fq*dt));    % passos em cada meio período da onda quadrada
cont = 0; u = Vin;              % contador e valor atual da fonte
vC = 0; iL = 0;                 % condições iniciais
E = 0;                          % energia dissipada em R (J)
tt = zeros(1, nplot); vv = zeros(1, nplot); ii = zeros(1, nplot);
m = 0;

tic
for k = 1:N
  cont = cont + 1;
  if cont >= metade             % troca o nível da fonte a cada meio período
    cont = 0;
    if u > 0
      u = 0;
    else
      u = Vin;
    end
  end
  iL = iL + dt*(u - R*iL - vC)/L;
  vC = vC + dt*iL/C;
  E = E + R*iL*iL*dt;
  if mod(k, K) == 0             % decimação: só uma amostra a cada K vai para o gráfico
    m = m + 1;
    tt(m) = k*dt; vv(m) = vC; ii(m) = iL;
  end
end
tempo = toc;

fprintf('%d passos em %.2f s (rode com Run e com Fast Run e compare)\n', N, tempo);
fprintf('Energia dissipada em R: %.4g J\n', E);

figure(1)
subplot(2, 1, 1)
plot(tt*1e3, vv)
title('Tensão no capacitor'); ylabel('vC (V)');
subplot(2, 1, 2)
plot(tt*1e3, ii)
title('Corrente no indutor'); xlabel('t (ms)'); ylabel('iL (A)');
`,
      en: String.raw`%% Fast Run: simulation of a series RLC circuit with 3 million steps
% What this example shows: a long scalar loop (typical of circuit simulation) is
% exactly the case where Fast Run gains the most over Run.
%
% How to use:
%   1) Run it with Run and note the time printed in the console.
%   2) Run it again with Fast Run and compare. The result (energy and plots) is the same.
%   (Run allows pausing, stepping and breakpoints; Fast Run just executes, but much faster.)
%
% Circuit: square-wave source Vin (0 or 12 V, 1 kHz) -> R -> L -> C. State equations:
%   L*diL/dt = u - R*iL - vC      C*dvC/dt = iL
% Integration by the semi-implicit Euler method (Euler-Cromer): updates iL and then vC using the new iL,
% which keeps the LC oscillation stable with a small step.

R = 0.5;                % resistance (ohm)
L = 100e-6;             % inductance (H)
C = 100e-6;             % capacitance (F)
Vin = 12;               % source amplitude (V)
fq = 1000;              % square-wave frequency (Hz)
dt = 1e-8;              % integration step (s)
N = 3000000;            % number of steps (Run: a few seconds). Test marker: N
nplot = 1000;           % points kept for the plot (decimation)
K = floor(N/nplot);     % keeps one sample every K steps

metade = round(1/(2*fq*dt));    % steps in each half period of the square wave
cont = 0; u = Vin;              % counter and current source value
vC = 0; iL = 0;                 % initial conditions
E = 0;                          % energy dissipated in R (J)
tt = zeros(1, nplot); vv = zeros(1, nplot); ii = zeros(1, nplot);
m = 0;

tic
for k = 1:N
  cont = cont + 1;
  if cont >= metade             % toggles the source level every half period
    cont = 0;
    if u > 0
      u = 0;
    else
      u = Vin;
    end
  end
  iL = iL + dt*(u - R*iL - vC)/L;
  vC = vC + dt*iL/C;
  E = E + R*iL*iL*dt;
  if mod(k, K) == 0             % decimation: only one sample every K goes to the plot
    m = m + 1;
    tt(m) = k*dt; vv(m) = vC; ii(m) = iL;
  end
end
tempo = toc;

fprintf('%d steps in %.2f s (run with Run and with Fast Run and compare)\n', N, tempo);
fprintf('Energy dissipated in R: %.4g J\n', E);

figure(1)
subplot(2, 1, 1)
plot(tt*1e3, vv)
title('Capacitor voltage'); ylabel('vC (V)');
subplot(2, 1, 2)
plot(tt*1e3, ii)
title('Inductor current'); xlabel('t (ms)'); ylabel('iL (A)');
`,
      es: String.raw`%% Fast Run: simulación de un circuito RLC serie con 3 millones de pasos
% Qué muestra este ejemplo: un lazo escalar largo (típico de la simulación de circuitos) es
% exactamente el caso en que Fast Run gana más que Run.
%
% Cómo usarlo:
%   1) Ejecútelo con Run y anote el tiempo impreso en la consola.
%   2) Ejecútelo de nuevo con Fast Run y compare. El resultado (energía y gráficos) es el mismo.
%   (Run permite pausar, paso a paso y puntos de parada; Fast Run solo ejecuta, pero mucho más rápido.)
%
% Circuito: fuente de onda cuadrada Vin (0 o 12 V, 1 kHz) -> R -> L -> C. Ecuaciones de estado:
%   L*diL/dt = u - R*iL - vC      C*dvC/dt = iL
% Integración por el método de Euler semi-implícito (Euler-Cromer): actualiza iL y luego vC con el iL nuevo,
% lo que mantiene estable la oscilación LC con paso pequeño.

R = 0.5;                % resistencia (ohm)
L = 100e-6;             % inductancia (H)
C = 100e-6;             % capacitancia (F)
Vin = 12;               % amplitud de la fuente (V)
fq = 1000;              % frecuencia de la onda cuadrada (Hz)
dt = 1e-8;              % paso de integración (s)
N = 3000000;            % número de pasos (Run: unos segundos). Marca de prueba: N
nplot = 1000;           % puntos guardados para el gráfico (decimación)
K = floor(N/nplot);     % guarda una muestra cada K pasos

metade = round(1/(2*fq*dt));    % pasos en cada medio período de la onda cuadrada
cont = 0; u = Vin;              % contador y valor actual de la fuente
vC = 0; iL = 0;                 % condiciones iniciales
E = 0;                          % energía disipada en R (J)
tt = zeros(1, nplot); vv = zeros(1, nplot); ii = zeros(1, nplot);
m = 0;

tic
for k = 1:N
  cont = cont + 1;
  if cont >= metade             % cambia el nivel de la fuente cada medio período
    cont = 0;
    if u > 0
      u = 0;
    else
      u = Vin;
    end
  end
  iL = iL + dt*(u - R*iL - vC)/L;
  vC = vC + dt*iL/C;
  E = E + R*iL*iL*dt;
  if mod(k, K) == 0             % decimación: solo una muestra cada K va al gráfico
    m = m + 1;
    tt(m) = k*dt; vv(m) = vC; ii(m) = iL;
  end
end
tempo = toc;

fprintf('%d pasos en %.2f s (ejecute con Run y con Fast Run y compare)\n', N, tempo);
fprintf('Energía disipada en R: %.4g J\n', E);

figure(1)
subplot(2, 1, 1)
plot(tt*1e3, vv)
title('Tensión en el capacitor'); ylabel('vC (V)');
subplot(2, 1, 2)
plot(tt*1e3, ii)
title('Corriente en el inductor'); xlabel('t (ms)'); ylabel('iL (A)');
`,
    }) }),
  Object.freeze({ id: "filter", file: "exemplo_filtro.evls",
    title: Object.freeze({"pt-BR": "Filtro passa-baixas de um sinal ruidoso", "en": "Low-pass filter of a noisy signal", "es": "Filtro pasa-bajas de una señal ruidosa"}),
    summary: Object.freeze({"pt-BR": "Butterworth com butter e filter; sinal e espectro (fft) antes e depois, resposta do filtro (freqz).", "en": "Butterworth with butter and filter; signal and spectrum (fft) before and after, filter response (freqz).", "es": "Butterworth con butter y filter; señal y espectro (fft) antes y después, respuesta del filtro (freqz)."}),
    source: Object.freeze({
      "pt-BR": String.raw`%% Filtragem passa-baixas de um sinal ruidoso: tempo e espectro, antes e depois
% Sinal útil: senoide de 5 Hz. Somam-se uma interferência de 120 Hz e ruído branco gaussiano (randn).
% O filtro é um Butterworth passa-baixas de 4ª ordem com corte em 20 Hz, projetado com butter e
% aplicado com filter. ATENÇÃO: butter ainda NÃO existe no EEVL Scripts; enquanto não existir, este
% exemplo falha na linha do butter. Alternativa sem butter, mais simples (1ª ordem), logo abaixo.

rng(7)                                   % semente fixa: resultado reprodutível
fs = 1000;                               % frequência de amostragem (Hz)
N = 1024;                                % número de amostras (potência de 2: fft rápida)
t = (0:N-1)/fs;                          % vetor de tempo (s)
limpo = sin(2*pi*5*t);                   % sinal útil
x = limpo + 0.4*sin(2*pi*120*t) + 0.5*randn(1, N);   % sinal medido (ruidoso)

% Projeto: Butterworth de ordem 4, corte fc = 20 Hz (frequência normalizada: fc/(fs/2))
fc = 20;
[b, a] = butter(4, fc/(fs/2));
% Alternativa sem butter: filtro de 1ª ordem discretizado, y[n] = α*y[n-1] + (1-α)*x[n],
% com α = exp(-2*π*fc/fs). Função de transferência: H(z) = (1-α)/(1 - α*z^-1).
%   α = exp(-2*pi*fc/fs);  b = 1 - α;  a = [1, -α];

y = filter(b, a, x);                     % saída: y[n] = (b·x)[n] - (a(2:end)·y)[n]
% Obs.: filter introduz atraso de fase; filtfilt (fase zero) não está disponível.

% Espectro de amplitude (unilateral) antes e depois
f = (0:N/2-1)*fs/N;                      % frequências (Hz)
X = abs(fft(x))/N*2;
Y = abs(fft(y))/N*2;

figure(1)
subplot(2, 1, 1)
plot(t, x, t, y)
legend('ruidoso', 'filtrado'); title('Domínio do tempo'); xlabel('t (s)');
subplot(2, 1, 2)
plot(f, X(1:N/2), f, Y(1:N/2))
legend('antes', 'depois'); title('Espectro de amplitude'); xlabel('f (Hz)');

% Resposta em frequência do filtro (freqz devolve w em rad/amostra; converte-se para Hz)
[h, w] = freqz(b, a, 512);
figure(2)
plot(w*fs/(2*pi), 20*log10(abs(h)))
title('Resposta em frequência do filtro'); xlabel('f (Hz)'); ylabel('|H| (dB)');
`,
      en: String.raw`%% Low-pass filtering of a noisy signal: time and spectrum, before and after
% Useful signal: 5 Hz sine. A 120 Hz interference and Gaussian white noise (randn) are added.
% The filter is a 4th-order Butterworth low-pass with a 20 Hz cutoff, designed with butter and
% applied with filter. NOTE: butter does NOT exist yet in the EEVL Scripts; until it does, this
% example fails at the butter line. A simpler alternative without butter (1st order) is just below.

rng(7)                                   % fixed seed: reproducible result
fs = 1000;                               % sampling frequency (Hz)
N = 1024;                                % number of samples (power of 2: fast fft)
t = (0:N-1)/fs;                          % time vector (s)
limpo = sin(2*pi*5*t);                   % useful signal
x = limpo + 0.4*sin(2*pi*120*t) + 0.5*randn(1, N);   % measured (noisy) signal

% Design: 4th-order Butterworth, cutoff fc = 20 Hz (normalized frequency: fc/(fs/2))
fc = 20;
[b, a] = butter(4, fc/(fs/2));
% Alternative without butter: discretized 1st-order filter, y[n] = α*y[n-1] + (1-α)*x[n],
% with α = exp(-2*π*fc/fs). Transfer function: H(z) = (1-α)/(1 - α*z^-1).
%   α = exp(-2*pi*fc/fs);  b = 1 - α;  a = [1, -α];

y = filter(b, a, x);                     % output: y[n] = (b·x)[n] - (a(2:end)·y)[n]
% Note: filter introduces phase delay; filtfilt (zero phase) is not available.

% Amplitude spectrum (single-sided) before and after
f = (0:N/2-1)*fs/N;                      % frequencies (Hz)
X = abs(fft(x))/N*2;
Y = abs(fft(y))/N*2;

figure(1)
subplot(2, 1, 1)
plot(t, x, t, y)
legend('noisy', 'filtered'); title('Time domain'); xlabel('t (s)');
subplot(2, 1, 2)
plot(f, X(1:N/2), f, Y(1:N/2))
legend('before', 'after'); title('Amplitude spectrum'); xlabel('f (Hz)');

% Frequency response of the filter (freqz returns w in rad/sample; converted to Hz)
[h, w] = freqz(b, a, 512);
figure(2)
plot(w*fs/(2*pi), 20*log10(abs(h)))
title('Filter frequency response'); xlabel('f (Hz)'); ylabel('|H| (dB)');
`,
      es: String.raw`%% Filtrado pasa-bajas de una señal ruidosa: tiempo y espectro, antes y después
% Señal útil: senoide de 5 Hz. Se suman una interferencia de 120 Hz y ruido blanco gaussiano (randn).
% El filtro es un Butterworth pasa-bajas de 4º orden con corte en 20 Hz, diseñado con butter y
% aplicado con filter. ATENCIÓN: butter AÚN NO existe en el EEVL Scripts; mientras no exista, este
% ejemplo falla en la línea de butter. Una alternativa más simple sin butter (1er orden) está justo debajo.

rng(7)                                   % semilla fija: resultado reproducible
fs = 1000;                               % frecuencia de muestreo (Hz)
N = 1024;                                % número de muestras (potencia de 2: fft rápida)
t = (0:N-1)/fs;                          % vector de tiempo (s)
limpo = sin(2*pi*5*t);                   % señal útil
x = limpo + 0.4*sin(2*pi*120*t) + 0.5*randn(1, N);   % señal medida (ruidosa)

% Diseño: Butterworth de orden 4, corte fc = 20 Hz (frecuencia normalizada: fc/(fs/2))
fc = 20;
[b, a] = butter(4, fc/(fs/2));
% Alternativa sin butter: filtro de 1er orden discretizado, y[n] = α*y[n-1] + (1-α)*x[n],
% con α = exp(-2*π*fc/fs). Función de transferencia: H(z) = (1-α)/(1 - α*z^-1).
%   α = exp(-2*pi*fc/fs);  b = 1 - α;  a = [1, -α];

y = filter(b, a, x);                     % salida: y[n] = (b·x)[n] - (a(2:end)·y)[n]
% Obs.: filter introduce retardo de fase; filtfilt (fase cero) no está disponible.

% Espectro de amplitud (unilateral) antes y después
f = (0:N/2-1)*fs/N;                      % frecuencias (Hz)
X = abs(fft(x))/N*2;
Y = abs(fft(y))/N*2;

figure(1)
subplot(2, 1, 1)
plot(t, x, t, y)
legend('ruidosa', 'filtrada'); title('Dominio del tiempo'); xlabel('t (s)');
subplot(2, 1, 2)
plot(f, X(1:N/2), f, Y(1:N/2))
legend('antes', 'después'); title('Espectro de amplitud'); xlabel('f (Hz)');

% Respuesta en frecuencia del filtro (freqz devuelve w en rad/muestra; se convierte a Hz)
[h, w] = freqz(b, a, 512);
figure(2)
plot(w*fs/(2*pi), 20*log10(abs(h)))
title('Respuesta en frecuencia del filtro'); xlabel('f (Hz)'); ylabel('|H| (dB)');
`,
    }) }),
  Object.freeze({ id: "plane-fit", file: "exemplo_plano_mmq.evls",
    title: Object.freeze({"pt-BR": "Identificação de plano por mínimos quadrados", "en": "Plane identification by least squares", "es": "Identificación de un plano por mínimos cuadrados"}),
    summary: Object.freeze({"pt-BR": "θ = inv(X'*X)*X'*Y com pontos ruidosos; contorno, medido × estimado, resíduos e 3-D.", "en": "θ = inv(X'*X)*X'*Y with noisy points; contour, measured × estimated, residuals and 3-D.", "es": "θ = inv(X'*X)*X'*Y con puntos ruidosos; contorno, medido × estimado, residuos y 3-D."}),
    source: Object.freeze({
      "pt-BR": String.raw`%% Identificação de um plano por mínimos quadrados (adaptado do exemplo em Python do autor)
% Modelo: Y = θ1*X1 + θ2*X2 + ruído. Gera-se uma nuvem de pontos ruidosos em torno de um plano
% com parâmetros aleatórios e estimam-se θ1 e θ2 pela equação normal: θ = inv(X'*X)*X'*Y.
% Figuras 1 a 3: gráficos 2-D (contorno, medido × estimado, resíduos); figura 4 (no final): visualização 3-D
% com scatter3 e surf, como no original em Python (arraste para girar).

rng(1)                                   % semente fixa: resultado reprodutível
% Criação de pontos com tendência de superfície:
x1 = 10*rand(10,1);
x2 = 10*rand(10,1);
[X1, X2] = meshgrid(x1, x2);             % rede com 100 pontos
θ1_real = 10*rand();                     % escolhendo parâmetro aleatório
θ2_real = 10*rand();                     % escolhendo parâmetro aleatório
Y = θ1_real*X1 + θ2_real*X2 + 20*randn(size(X1));    % ruído normal com desvio 20

% Cálculo dos parâmetros da superfície:
X = [X1(:), X2(:)];                      % uma linha por ponto: [x1 x2]
Y = Y(:);                                % vetor coluna
θ = inv(X'*X)*X'*Y;                      % equação dos parâmetros
% Numericamente é melhor deixar o MATLAB resolver o sistema sobredeterminado (fatoração QR):
% θ = X\Y;

% Resultado dos parâmetros
fprintf('θ real = (%.2f, %.2f)\n', θ1_real, θ2_real);
fprintf('θ estimado = (%.2f, %.2f)\n', θ(1), θ(2));

% Superfície do modelo estimado numa grade regular:
xg = linspace(0, 10, 21);
[G1, G2] = meshgrid(xg, xg);
Zest = θ(1)*G1 + θ(2)*G2;
Yest = X*θ;                              % valor estimado em cada ponto medido
res = Y - Yest;                          % resíduos

% (a) Mapa de contorno do plano estimado com os pontos medidos por cima.
% Visão de cima do plano: scatter com cor por valor (Y) sobre o contorno.
figure(1)
contourf(xg, xg, Zest, 10)
hold('on')
scatter(X(:,1), X(:,2), 50, Y, 'filled')
xlabel('x1'); ylabel('x2'); title('Plano estimado (contorno) e pontos medidos');

% (b) Medido × estimado, com a reta y = x de referência
figure(2)
plot(Yest, Y, 'o')
hold('on')
lim = [min(Y) max(Y)];
plot(lim, lim, 'r-')
legend('Dados', 'y = x'); xlabel('Y estimado'); ylabel('Y medido'); title('Medido × estimado');

% (c) Histograma dos resíduos (deve parecer uma gaussiana de desvio ~20)
figure(3)
hist(res, 15)
title('Resíduos');

% (d) Visualização 3-D, como no original em Python: pontos medidos (scatter3) e plano estimado (surf, semitransparente).
figure(4)
scatter3(X(:,1), X(:,2), Y, 'g')
hold('on')
surf(xg, xg, Zest, 'FaceColor', 'r', 'FaceAlpha', 0.3)
xlabel('x1'); ylabel('x2'); zlabel('Y');
`,
      en: String.raw`%% Plane identification by least squares (adapted from the author's Python example)
% Model: Y = θ1*X1 + θ2*X2 + noise. A cloud of noisy points around a plane is generated
% with random parameters and θ1 and θ2 are estimated by the normal equation: θ = inv(X'*X)*X'*Y.
% Figures 1 to 3: 2-D plots (contour, measured × estimated, residuals); figure 4 (at the end): 3-D view
% with scatter3 and surf, as in the original Python (drag to rotate).

rng(1)                                   % fixed seed: reproducible result
% Creation of points following a surface trend:
x1 = 10*rand(10,1);
x2 = 10*rand(10,1);
[X1, X2] = meshgrid(x1, x2);             % grid with 100 points
θ1_real = 10*rand();                     % choosing a random parameter
θ2_real = 10*rand();                     % choosing a random parameter
Y = θ1_real*X1 + θ2_real*X2 + 20*randn(size(X1));    % normal noise with standard deviation 20

% Computation of the surface parameters:
X = [X1(:), X2(:)];                      % one row per point: [x1 x2]
Y = Y(:);                                % column vector
θ = inv(X'*X)*X'*Y;                      % parameter equation
% Numerically it is better to let MATLAB solve the overdetermined system (QR factorization):
% θ = X\Y;

% Parameter results
fprintf('true θ = (%.2f, %.2f)\n', θ1_real, θ2_real);
fprintf('estimated θ = (%.2f, %.2f)\n', θ(1), θ(2));

% Estimated model surface on a regular grid:
xg = linspace(0, 10, 21);
[G1, G2] = meshgrid(xg, xg);
Zest = θ(1)*G1 + θ(2)*G2;
Yest = X*θ;                              % estimated value at each measured point
res = Y - Yest;                          % residuals

% (a) Contour map of the estimated plane with the measured points on top.
% Top view of the plane: scatter colored by value (Y) over the contour.
figure(1)
contourf(xg, xg, Zest, 10)
hold('on')
scatter(X(:,1), X(:,2), 50, Y, 'filled')
xlabel('x1'); ylabel('x2'); title('Estimated plane (contour) and measured points');

% (b) Measured × estimated, with the y = x reference line
figure(2)
plot(Yest, Y, 'o')
hold('on')
lim = [min(Y) max(Y)];
plot(lim, lim, 'r-')
legend('Data', 'y = x'); xlabel('Estimated Y'); ylabel('Measured Y'); title('Measured × estimated');

% (c) Histogram of the residuals (should look like a Gaussian with deviation ~20)
figure(3)
hist(res, 15)
title('Residuals');

% (d) 3-D visualization, as in the original Python: measured points (scatter3) and estimated plane (surf, semi-transparent).
figure(4)
scatter3(X(:,1), X(:,2), Y, 'g')
hold('on')
surf(xg, xg, Zest, 'FaceColor', 'r', 'FaceAlpha', 0.3)
xlabel('x1'); ylabel('x2'); zlabel('Y');
`,
      es: String.raw`%% Identificación de un plano por mínimos cuadrados (adaptado del ejemplo en Python del autor)
% Modelo: Y = θ1*X1 + θ2*X2 + ruido. Se genera una nube de puntos ruidosos alrededor de un plano
% con parámetros aleatorios y se estiman θ1 y θ2 mediante la ecuación normal: θ = inv(X'*X)*X'*Y.
% Figuras 1 a 3: gráficos 2-D (contorno, medido × estimado, residuos); figura 4 (al final): visualización 3-D
% con scatter3 y surf, como en el original en Python (arrastre para girar).

rng(1)                                   % semilla fija: resultado reproducible
% Creación de puntos con tendencia de superficie:
x1 = 10*rand(10,1);
x2 = 10*rand(10,1);
[X1, X2] = meshgrid(x1, x2);             % red con 100 puntos
θ1_real = 10*rand();                     % eligiendo un parámetro aleatorio
θ2_real = 10*rand();                     % eligiendo un parámetro aleatorio
Y = θ1_real*X1 + θ2_real*X2 + 20*randn(size(X1));    % ruido normal con desviación 20

% Cálculo de los parámetros de la superficie:
X = [X1(:), X2(:)];                      % una fila por punto: [x1 x2]
Y = Y(:);                                % vector columna
θ = inv(X'*X)*X'*Y;                      % ecuación de los parámetros
% Numéricamente es mejor dejar que MATLAB resuelva el sistema sobredeterminado (factorización QR):
% θ = X\Y;

% Resultado de los parámetros
fprintf('θ real = (%.2f, %.2f)\n', θ1_real, θ2_real);
fprintf('θ estimado = (%.2f, %.2f)\n', θ(1), θ(2));

% Superficie del modelo estimado en una grilla regular:
xg = linspace(0, 10, 21);
[G1, G2] = meshgrid(xg, xg);
Zest = θ(1)*G1 + θ(2)*G2;
Yest = X*θ;                              % valor estimado en cada punto medido
res = Y - Yest;                          % residuos

% (a) Mapa de contorno del plano estimado con los puntos medidos encima.
% Vista superior del plano: scatter con color por valor (Y) sobre el contorno.
figure(1)
contourf(xg, xg, Zest, 10)
hold('on')
scatter(X(:,1), X(:,2), 50, Y, 'filled')
xlabel('x1'); ylabel('x2'); title('Plano estimado (contorno) y puntos medidos');

% (b) Medido × estimado, con la recta de referencia y = x
figure(2)
plot(Yest, Y, 'o')
hold('on')
lim = [min(Y) max(Y)];
plot(lim, lim, 'r-')
legend('Datos', 'y = x'); xlabel('Y estimado'); ylabel('Y medido'); title('Medido × estimado');

% (c) Histograma de los residuos (debe parecer una gaussiana de desviación ~20)
figure(3)
hist(res, 15)
title('Residuos');

% (d) Visualización 3-D, como en el original en Python: puntos medidos (scatter3) y plano estimado (surf, semitransparente).
figure(4)
scatter3(X(:,1), X(:,2), Y, 'g')
hold('on')
surf(xg, xg, Zest, 'FaceColor', 'r', 'FaceAlpha', 0.3)
xlabel('x1'); ylabel('x2'); zlabel('Y');
`,
    }) }),
  Object.freeze({ id: "classic-control", file: "exemplo_controle_classico.evls",
    title: Object.freeze({"pt-BR": "Controle clássico: conversor buck com PI, PID e 3ª ordem", "en": "Classical control: buck converter with PI, PID and third order", "es": "Control clásico: convertidor buck con PI, PID y 3er orden"}),
    summary: Object.freeze({"pt-BR": "Planta com atraso de PWM (Padé), bode, polos, controladores, margin e degrau em malha fechada.", "en": "Plant with PWM delay (Padé), bode, poles, controllers, margin and closed-loop step.", "es": "Planta con retardo de PWM (Padé), bode, polos, controladores, margin y escalón en lazo cerrado."}),
    source: Object.freeze({
      "pt-BR": String.raw`%% Controle clássico de um conversor buck: planta, atraso do PWM e controladores PI, PID e de 3ª ordem
% Exemplo do autor, código mantido exatamente como no original; só os comentários foram traduzidos.
% Mostra: duas plantas (Rmin e Rmax), bode, polos, PI, PID, controlador de 3ª ordem, margin e step.
% Figuras: 1 (bode), 2 e 3 (margens), 4 (degrau em malha fechada).

L = 1000e-6;
C = 47e-6;
Rmin = 5;
Rmax = 10000;
Vinmin = 260*0.85;   %aproximadamente
Vinnom = 300;
Vinmax = 311*1.15;   %aproximadamente
fsw = 10000;

GatrasoPWM = tf([-1 2*fsw],[1 2*fsw]);  %aproximação de Padé
%Definição das plantas:
Gnom = tf(Vinnom, [L*C, L/Rmin, 1]);  %d para Vo
GRmax = tf(Vinnom, [L*C, L/Rmax, 1]); %d para Vo

%Análise da planta
bode(GatrasoPWM*Gnom, GatrasoPWM*GRmax)
poles1 = abs(pole(Gnom))
poles2 = abs(pole(GRmax))

%Projeto do controle
%1) Vamos tentar um controlador PI
wz = 0.1*poles1(1)  %Frequência do zero
k = 1    %ganho chutado
Gc = k*tf([1/wz, 1], [1, 0])  %  k*(s/wz+1)/s

%2) Vamos tentar um controlador PID:
wz1 = 0.2*poles1(1)  %Frequência do zero 1
wz2 = 0.7*poles1(1)  %Frequência do zero 2
k = 1   %ganho chutado
Gc = k*tf([1/wz1, 1], [1, 0])*tf([1/wz2, 1], [0, 1])

%2) Vamos tentar um controlador de ordem três:
wz1 = 0.8*poles1(1)  %Frequência do zero 1
wz2 = 0.8*poles1(1)  %Frequência do zero 2
wz3 = 1*poles1(1)  %Frequência do zero 2
wp2 = 5*poles1(1)  %Frequência do polo 2
k = 5   %ganho chutado
Gc = k*tf([1/wz1, 1], [1, 0])*tf([1/wz2, 1], [0, 1])*tf([1/wz3, 1], [1/wp2, 1])

%Verificando as margens da malha aberta (OLTF):
figure(2)
margin(Gc*GatrasoPWM*Gnom);
figure(3)
margin(Gc*GatrasoPWM*GRmax);


% resposta de saída para as duas plantas:
Gcl1 = feedback(Gc*GatrasoPWM*Gnom, 1);
Gcl2 = feedback(Gc*GatrasoPWM*GRmax, 1);
figure(4)
step(Gcl1, Gcl2)
`,
      en: String.raw`%% Classical control of a buck converter: plant, PWM delay and PI, PID and third-order controllers
% Author's example, code kept exactly as in the original; only the comments were translated.
% Shows: two plants (Rmin and Rmax), bode, poles, PI, PID, third-order controller, margin and step.
% Figures: 1 (bode), 2 and 3 (margins), 4 (closed-loop step).

L = 1000e-6;
C = 47e-6;
Rmin = 5;
Rmax = 10000;
Vinmin = 260*0.85;   %aproximately
Vinnom = 300;
Vinmax = 311*1.15;   %aproximately
fsw = 10000;

GatrasoPWM = tf([-1 2*fsw],[1 2*fsw]);  %pade approximation
%Definition of the plants:
Gnom = tf(Vinnom, [L*C, L/Rmin, 1]);  %d to Vo
GRmax = tf(Vinnom, [L*C, L/Rmax, 1]); %d to Vo

%Analysis of the plant
bode(GatrasoPWM*Gnom, GatrasoPWM*GRmax)
poles1 = abs(pole(Gnom))
poles2 = abs(pole(GRmax))

%Control design
%1) Let's try a PI controller
wz = 0.1*poles1(1)  %Frequency of the zero
k = 1    %guessed gain
Gc = k*tf([1/wz, 1], [1, 0])  %  k*(s/wz+1)/s

%2) Let's try a PID controller:
wz1 = 0.2*poles1(1)  %Frequency of the zero 1
wz2 = 0.7*poles1(1)  %Frequency of the zero 2
k = 1   %guessed gain
Gc = k*tf([1/wz1, 1], [1, 0])*tf([1/wz2, 1], [0, 1])

%2) Let's try a order three controller:
wz1 = 0.8*poles1(1)  %Frequency of the zero 1
wz2 = 0.8*poles1(1)  %Frequency of the zero 2
wz3 = 1*poles1(1)  %Frequency of the zero 2
wp2 = 5*poles1(1)  %Frequency of pole 2
k = 5   %guessed gain
Gc = k*tf([1/wz1, 1], [1, 0])*tf([1/wz2, 1], [0, 1])*tf([1/wz3, 1], [1/wp2, 1])

%Checking the margins of the OLTF:
figure(2)
margin(Gc*GatrasoPWM*Gnom);
figure(3)
margin(Gc*GatrasoPWM*GRmax);


% output response for both plants:
Gcl1 = feedback(Gc*GatrasoPWM*Gnom, 1);
Gcl2 = feedback(Gc*GatrasoPWM*GRmax, 1);
figure(4)
step(Gcl1, Gcl2)
`,
      es: String.raw`%% Control clásico de un convertidor buck: planta, retardo del PWM y controladores PI, PID y de 3er orden
% Ejemplo del autor, código mantenido exactamente como el original; solo se tradujeron los comentarios.
% Muestra: dos plantas (Rmin y Rmax), bode, polos, PI, PID, controlador de 3er orden, margin y step.
% Figuras: 1 (bode), 2 y 3 (márgenes), 4 (escalón en lazo cerrado).

L = 1000e-6;
C = 47e-6;
Rmin = 5;
Rmax = 10000;
Vinmin = 260*0.85;   %aproximadamente
Vinnom = 300;
Vinmax = 311*1.15;   %aproximadamente
fsw = 10000;

GatrasoPWM = tf([-1 2*fsw],[1 2*fsw]);  %aproximación de Padé
%Definición de las plantas:
Gnom = tf(Vinnom, [L*C, L/Rmin, 1]);  %d a Vo
GRmax = tf(Vinnom, [L*C, L/Rmax, 1]); %d a Vo

%Análisis de la planta
bode(GatrasoPWM*Gnom, GatrasoPWM*GRmax)
poles1 = abs(pole(Gnom))
poles2 = abs(pole(GRmax))

%Diseño del control
%1) Probemos un controlador PI
wz = 0.1*poles1(1)  %Frecuencia del cero
k = 1    %ganancia estimada
Gc = k*tf([1/wz, 1], [1, 0])  %  k*(s/wz+1)/s

%2) Probemos un controlador PID:
wz1 = 0.2*poles1(1)  %Frecuencia del cero 1
wz2 = 0.7*poles1(1)  %Frecuencia del cero 2
k = 1   %ganancia estimada
Gc = k*tf([1/wz1, 1], [1, 0])*tf([1/wz2, 1], [0, 1])

%2) Probemos un controlador de orden tres:
wz1 = 0.8*poles1(1)  %Frecuencia del cero 1
wz2 = 0.8*poles1(1)  %Frecuencia del cero 2
wz3 = 1*poles1(1)  %Frecuencia del cero 2
wp2 = 5*poles1(1)  %Frecuencia del polo 2
k = 5   %ganancia estimada
Gc = k*tf([1/wz1, 1], [1, 0])*tf([1/wz2, 1], [0, 1])*tf([1/wz3, 1], [1/wp2, 1])

%Verificando los márgenes del lazo abierto (OLTF):
figure(2)
margin(Gc*GatrasoPWM*Gnom);
figure(3)
margin(Gc*GatrasoPWM*GRmax);


% respuesta de salida para las dos plantas:
Gcl1 = feedback(Gc*GatrasoPWM*Gnom, 1);
Gcl2 = feedback(Gc*GatrasoPWM*GRmax, 1);
figure(4)
step(Gcl1, Gcl2)
`,
    }) }),
  Object.freeze({ id: "state-space", file: "exemplo_espaco_estados.evls",
    title: Object.freeze({"pt-BR": "Espaço de estados: servocontrolador de um filtro LCL", "en": "State space: servo controller for an LCL filter", "es": "Espacio de estados: servocontrolador de un filtro LCL"}),
    summary: Object.freeze({"pt-BR": "ss, c2d zoh, acker, dlqr, integrador do erro e degrau em malha fechada discreta.", "en": "ss, c2d zoh, acker, dlqr, error integrator and discrete closed-loop step.", "es": "ss, c2d zoh, acker, dlqr, integrador del error y escalón en lazo cerrado discreto."}),
    source: Object.freeze({
      "pt-BR": String.raw`%% Controle da corrente do indutor L2 (il2) de um filtro LCL
%Entrada: u (tensão de entrada); Variáveis de estado x = [iL1 vC iL2] (correntes através dos indutores e tensão sobre o capacitor)
%https://colab.research.google.com/drive/1M0gTI-YfUmmsHvnHdkk-c351l2APqOk7?usp=sharing
    clc
    format long                                 %formata a saída da command window para long (15 dígitos após vírgula)
%Parâmetros do sistema
    L1 = 1000e-6;
    Cap = 20e-6;
    L2 = 300e-6;
%Definição das Matrizes do sistema
    A = [0 -1/L1 0; 1/Cap 0 -1/Cap; 0 1/L2 0];
    B = [1/L1; 0; 0];
    C = [0 0 1];                                 %y = il2
    D = [0];
%Período de amostragem (seg)
    Ts = 20e-6;
%Definição do sistema no espaço de estados e discretização do mesmo pelo método Zero Order Hold
    sys = ss(A,B,C,D);
    sysdc = c2d(sys, Ts, 'zoh');
    G = sysdc.A;
    H = sysdc.B;
%% Cálculo dos ganhos de retroação de estados através de alocação de polos no tempo discreto
%Definição dos polos em malha fechada (empíricamente)
%Polo dominante e demais polos >=4*polo_dominante
    polo_dominante_mf = 1000;                      %Frequência do polo dominante em Hz
%Sistema de 3a ordem -> 3 polos
%Polos dentro do círculo unitário em z (estabilidade)
    polos_retro = exp(-2*pi*polo_dominante_mf*Ts*[1,4,6])
    Kacker = acker(G,H,polos_retro)
%Para confirmação, autovalores de G-HK = polos em malha fechada definidos
    autovalores_acker = eig(G-H*Kacker).'
%% Implementação de servocontrolador para eliminação de erros de regime permanente
%Inclusão do integrador do erro no sistema
%Gaum = [G H;   Haum = [0;   Im é a matriz identidade de ordem m onde m é o número de entradas do sistema
%        0 0]          Im]
%Gaum é matriz quadrada e Haum deve ter o mesmo número de linhas
    Gaum = [G H; zeros(1,4)];
    Haum = [0; 0; 0; eye(1)];
%Cálculo dos ganhos Khat utilizando as matrizes aumentadas (LQR ou pela fórmula de Ackermann)
%LQR: ordem do sistema foi aumentada portanto a matriz Q é 4x4
    Q1 = diag([1, 1, 1, 1]);
    R1 = diag([1]);
    Khat_lqr = dlqr(Gaum, Haum, Q1, R1);
%Alocação de polos: ordem do sistema foi aumentada portanto 4 polos em MF
    polo_dominante = 1000;
    polos_servo = exp(-2*pi*polo_dominante*Ts*[1,4,5,6]);
    Khat_acker = acker(Gaum,Haum,polos_servo)
%Obtenção dos ganhos K1 (ganho do integrador) e K2 (ganhos de retroação de estados) através da equação matricial
%[K2|K1] = (Khat + [0|Im])*([G-In H; C*G C*H)^-1
%Obs.: utiliza-se a linha referente a variável de controle da matriz C, neste caso a 3a linha [0 0 1] referente a variável iL2
    Kaum = (Khat_acker + [0 0 0 1])*inv([G-eye(3) H; C(1,:)*G C(1,:)*H])
    K1 = Kaum(end)
    K2 = Kaum(1:end-1)
%Sistema em malha fechada com servocontrolador no tempo discreto
    Gmf = [G, H; K2-K2*G-K1*C(1,:)*G, eye(1)-K2*H-K1*C(1,:)*H];
    Hmf = [0; 0; 0; K1];
    Cmf = [C, 0];
    Dmf = [0];
    sysmf_servo = ss(Gmf,Hmf,Cmf,Dmf,Ts);
%Resposta ao degrau em malha fechada
    figure(3)
    step(sysmf_servo)
    title('Resposta ao degrau do sistema em malha fechada')
    ylabel('iL2 (A)')
    sgtitle('Servocontrolador')
% %% Observador de estados de ordem completa
%     pdom_obs = 4*polo_dominante;                %Polo dominante do observador >=4x polo dominante da retroação de estados 
%     Pobs = exp(-2*pi*pdom_obs*Ts*[1,4,5]) 
%     Ke = acker(G', C', Pobs)'                   %Ganhos do observador de Luemberger
`,
      en: String.raw`%% Current control of inductor L2 (il2) of an LCL filter
%Input: u (input voltage); state variables x = [iL1 vC iL2] (currents through the inductors and voltage across the capacitor)
%https://colab.research.google.com/drive/1M0gTI-YfUmmsHvnHdkk-c351l2APqOk7?usp=sharing
    clc
    format long                                 %sets the command window output format to long (15 digits after the decimal point)
%System parameters
    L1 = 1000e-6;
    Cap = 20e-6;
    L2 = 300e-6;
%System matrices definition
    A = [0 -1/L1 0; 1/Cap 0 -1/Cap; 0 1/L2 0];
    B = [1/L1; 0; 0];
    C = [0 0 1];                                 %y = il2
    D = [0];
%Sampling period (s)
    Ts = 20e-6;
%State-space system definition and its discretization by the Zero Order Hold method
    sys = ss(A,B,C,D);
    sysdc = c2d(sys, Ts, 'zoh');
    G = sysdc.A;
    H = sysdc.B;
%% State feedback gains by pole placement in discrete time
%Closed-loop poles definition (empirical)
%Dominant pole and other poles >=4*dominant_pole
    polo_dominante_mf = 1000;                      %Dominant pole frequency in Hz
%3rd order system -> 3 poles
%Poles inside the unit circle in z (stability)
    polos_retro = exp(-2*pi*polo_dominante_mf*Ts*[1,4,6])
    Kacker = acker(G,H,polos_retro)
%To confirm, eigenvalues of G-HK = the closed-loop poles defined above
    autovalores_acker = eig(G-H*Kacker).'
%% Servo controller implementation to eliminate steady-state errors
%Inclusion of the error integrator in the system
%Gaum = [G H;   Haum = [0;   Im is the identity matrix of order m, where m is the number of system inputs
%        0 0]          Im]
%Gaum is a square matrix and Haum must have the same number of rows
    Gaum = [G H; zeros(1,4)];
    Haum = [0; 0; 0; eye(1)];
%Khat gains computed with the augmented matrices (LQR or Ackermann formula)
%LQR: the system order was increased, so matrix Q is 4x4
    Q1 = diag([1, 1, 1, 1]);
    R1 = diag([1]);
    Khat_lqr = dlqr(Gaum, Haum, Q1, R1);
%Pole placement: the system order was increased, so 4 closed-loop poles
    polo_dominante = 1000;
    polos_servo = exp(-2*pi*polo_dominante*Ts*[1,4,5,6]);
    Khat_acker = acker(Gaum,Haum,polos_servo)
%Gains K1 (integrator gain) and K2 (state feedback gains) from the matrix equation
%[K2|K1] = (Khat + [0|Im])*([G-In H; C*G C*H)^-1
%Note: use the row of C for the controlled variable, here the 3rd row [0 0 1], for variable iL2
    Kaum = (Khat_acker + [0 0 0 1])*inv([G-eye(3) H; C(1,:)*G C(1,:)*H])
    K1 = Kaum(end)
    K2 = Kaum(1:end-1)
%Closed-loop system with servo controller in discrete time
    Gmf = [G, H; K2-K2*G-K1*C(1,:)*G, eye(1)-K2*H-K1*C(1,:)*H];
    Hmf = [0; 0; 0; K1];
    Cmf = [C, 0];
    Dmf = [0];
    sysmf_servo = ss(Gmf,Hmf,Cmf,Dmf,Ts);
%Closed-loop step response
    figure(3)
    step(sysmf_servo)
    title('Resposta ao degrau do sistema em malha fechada')
    ylabel('iL2 (A)')
    sgtitle('Servocontrolador')
% %% Full-order state observer
%     pdom_obs = 4*polo_dominante;                %Observer dominant pole >=4x dominant pole of the state feedback 
%     Pobs = exp(-2*pi*pdom_obs*Ts*[1,4,5]) 
%     Ke = acker(G', C', Pobs)'                   %Luenberger observer gains
`,
      es: String.raw`%% Control de la corriente del inductor L2 (il2) de un filtro LCL
%Entrada: u (tensión de entrada); variables de estado x = [iL1 vC iL2] (corrientes por los inductores y tensión en el capacitor)
%https://colab.research.google.com/drive/1M0gTI-YfUmmsHvnHdkk-c351l2APqOk7?usp=sharing
    clc
    format long                                 %formatea la salida de la ventana de comandos a long (15 dígitos después de la coma)
%Parámetros del sistema
    L1 = 1000e-6;
    Cap = 20e-6;
    L2 = 300e-6;
%Definición de las matrices del sistema
    A = [0 -1/L1 0; 1/Cap 0 -1/Cap; 0 1/L2 0];
    B = [1/L1; 0; 0];
    C = [0 0 1];                                 %y = il2
    D = [0];
%Período de muestreo (s)
    Ts = 20e-6;
%Definición del sistema en el espacio de estados y su discretización por el método Zero Order Hold
    sys = ss(A,B,C,D);
    sysdc = c2d(sys, Ts, 'zoh');
    G = sysdc.A;
    H = sysdc.B;
%% Cálculo de las ganancias de realimentación de estados por asignación de polos en tiempo discreto
%Definición de los polos en lazo cerrado (empírica)
%Polo dominante y demás polos >=4*polo_dominante
    polo_dominante_mf = 1000;                      %Frecuencia del polo dominante en Hz
%Sistema de 3er orden -> 3 polos
%Polos dentro del círculo unitario en z (estabilidad)
    polos_retro = exp(-2*pi*polo_dominante_mf*Ts*[1,4,6])
    Kacker = acker(G,H,polos_retro)
%Para confirmar, autovalores de G-HK = polos en lazo cerrado definidos
    autovalores_acker = eig(G-H*Kacker).'
%% Implementación de un servocontrolador para eliminar errores de régimen permanente
%Inclusión del integrador del error en el sistema
%Gaum = [G H;   Haum = [0;   Im es la matriz identidad de orden m, donde m es el número de entradas del sistema
%        0 0]          Im]
%Gaum es una matriz cuadrada y Haum debe tener el mismo número de filas
    Gaum = [G H; zeros(1,4)];
    Haum = [0; 0; 0; eye(1)];
%Cálculo de las ganancias Khat con las matrices aumentadas (LQR o fórmula de Ackermann)
%LQR: el orden del sistema aumentó, por lo tanto la matriz Q es 4x4
    Q1 = diag([1, 1, 1, 1]);
    R1 = diag([1]);
    Khat_lqr = dlqr(Gaum, Haum, Q1, R1);
%Asignación de polos: el orden del sistema aumentó, por lo tanto 4 polos en LC
    polo_dominante = 1000;
    polos_servo = exp(-2*pi*polo_dominante*Ts*[1,4,5,6]);
    Khat_acker = acker(Gaum,Haum,polos_servo)
%Obtención de las ganancias K1 (ganancia del integrador) y K2 (ganancias de realimentación de estados) mediante la ecuación matricial
%[K2|K1] = (Khat + [0|Im])*([G-In H; C*G C*H)^-1
%Obs.: se usa la fila de C de la variable de control, aquí la 3a fila [0 0 1] de la variable iL2
    Kaum = (Khat_acker + [0 0 0 1])*inv([G-eye(3) H; C(1,:)*G C(1,:)*H])
    K1 = Kaum(end)
    K2 = Kaum(1:end-1)
%Sistema en lazo cerrado con servocontrolador en tiempo discreto
    Gmf = [G, H; K2-K2*G-K1*C(1,:)*G, eye(1)-K2*H-K1*C(1,:)*H];
    Hmf = [0; 0; 0; K1];
    Cmf = [C, 0];
    Dmf = [0];
    sysmf_servo = ss(Gmf,Hmf,Cmf,Dmf,Ts);
%Respuesta al escalón en lazo cerrado
    figure(3)
    step(sysmf_servo)
    title('Resposta ao degrau do sistema em malha fechada')
    ylabel('iL2 (A)')
    sgtitle('Servocontrolador')
% %% Observador de estados de orden completo
%     pdom_obs = 4*polo_dominante;                %Polo dominante del observador >=4x el polo dominante de la realimentación de estados 
%     Pobs = exp(-2*pi*pdom_obs*Ts*[1,4,5]) 
%     Ke = acker(G', C', Pobs)'                   %Ganancias del observador de Luenberger
`,
    }) }),
  Object.freeze({ id: "system-identification", file: "exemplo_identificacao_sistemas.evls",
    title: Object.freeze({"pt-BR":"Identificação de sistemas com fminsearch","en":"System identification with fminsearch","es":"Identificación de sistemas con fminsearch"}),
    summary: Object.freeze({"pt-BR":"Dados ruidosos de um sistema de segunda ordem, reamostragem, ajuste por Nelder-Mead e conversão com d2c.","en":"Noisy data from a second-order system, resampling, Nelder-Mead fitting and conversion with d2c.","es":"Datos ruidosos de un sistema de segundo orden, remuestreo, ajuste por Nelder-Mead y conversión con d2c."}),
    source: Object.freeze({
      "pt-BR": String.raw`%% Identificação de sistemas por otimização (Nelder-Mead)
% Baseado no exemplo Python fornecido pelo autor. Os dados experimentais aqui são sintéticos.
% G(s) = (4*s^2 + s + 1)/(s^2 + 3*s + 9): segunda ordem, dois zeros e condições iniciais nulas.
% Tempo em segundos; entrada e saída normalizadas (sem unidade física especificada).
% Semente fixa para repetir o experimento no EEVL Scripts; randn difere de NumPy/MATLAB/Octave.

rng(1)
G = tf([4, 1, 1], [1, 3, 9]);

%% 1. Experimento sintético: degrau com ruído na entrada e na medida
Ts0 = 0.01;                              % período de amostragem dos dados (s)
tempo_total_s = 5;
time_s = (0:Ts0:tempo_total_s-Ts0)';       % vetores coluna para evitar expansão linha x coluna
u_ideal = ones(size(time_s)).*(time_s > 0.49);
u_experimental = u_ideal + 0.02*randn(size(time_s));
y = lsim(G, u_experimental, time_s);
y_experimental = y + 0.02*randn(size(time_s));
y_ideal = lsim(G, u_ideal, time_s);
% O lsim contínuo do EEVL Scripts usa entrada mantida (ZOH); o Python lsim pode usar interpolação linear.
% G tem passagem direta de ganho 4: o ruído da entrada também aparece imediatamente na saída.

figure(1)
plot(time_s, u_experimental, 'r', time_s, y_experimental, 'k', time_s, y_ideal, 'g')
grid on
title('Resposta experimental sintética ao degrau unitário'); xlabel('t (s)'); ylabel('Amplitude');
legend('Entrada experimental', 'Saída experimental', 'Saída ideal');

%% 2. Reamostragem: de 500 para 50 pontos
Ts = 0.1;                                % ajuste este período e observe o efeito na identificação (s)
t2_s = (0:Ts:tempo_total_s-Ts)';
u_ream = interp1(time_s, u_experimental, t2_s);
u_ideal_resamp = interp1(time_s, u_ideal, t2_s);
y_ream = interp1(time_s, y_experimental, t2_s);
% interp1 interpola, não aplica filtro antialias. Ts deve preservar a dinâmica de interesse.

figure(2)
plot(time_s, y_experimental, 'b', t2_s, y_ream, 'k.', t2_s, u_ream, 'r.')
grid on
title('Reamostragem dos dados'); xlabel('t (s)'); ylabel('Amplitude');
legend('Saída original', 'Saída reamostrada', 'Entrada reamostrada');

%% 3. Função objetivo e minimização do erro quadrático
% Gd(z) = (theta(3)*z^2 + theta(4)*z + theta(5))/(z^2 + theta(1)*z + theta(2)).
% filter(b,a,u) equivale ao lfilter do Python: simulação discreta com estado inicial zero.
% J(theta) = soma((y_ream - y_modelo).^2). Nelder-Mead busca o mínimo sem derivadas.
funcao_objetivo = @(theta) sum((y_ream - filter(theta(3:5), [1, theta(1), theta(2)], u_ideal_resamp)).^2);
theta_init = [-1, 1, 1, 1, 1];
J_init = funcao_objetivo(theta_init);
[theta, J, exitflag] = fminsearch(funcao_objetivo, theta_init);
RMSE = sqrt(J/numel(y_ream));
fprintf('J inicial = %.6g; J final = %.6g; RMSE = %.6g\n', J_init, J, RMSE);
fprintf('exitflag = %d (1: convergiu; 0: limite de iterações/avaliações)\n', exitflag);
disp('theta = [a1, a2, b0, b1, b2]'); disp(theta);
% Mínimo local, sem restrição de estabilidade. Outro chute, ruído ou Ts pode impedir a convergência.
% Usamos a entrada IDEAL no ajuste, como no Python do autor; o ruído de entrada fica no erro.

%% 4. Modelos estimados no tempo discreto e contínuo
Gdiscr_estimado = tf(theta(3:5), [1, theta(1), theta(2)], Ts);
G_estimada = d2c(Gdiscr_estimado);
disp('Função de transferência estimada no tempo discreto:'); disp(Gdiscr_estimado);
disp('Função de transferência estimada no tempo contínuo:'); disp(G_estimada);
% d2c usa ZOH. Nem todo modelo discreto admite essa conversão real (por exemplo, polo real negativo).

%% 5. Comparação com os dados usados no ajuste
y_estimado_d = lsim(Gdiscr_estimado, u_ideal_resamp, t2_s);
y_estimado_c = lsim(G_estimada, u_ideal, time_s);
figure(3)
plot(time_s, y_experimental, 'b', t2_s, y_estimado_d, 'k.', time_s, y_estimado_c, 'g')
grid on
title('Dados e modelos estimados'); xlabel('t (s)'); ylabel('Amplitude');
legend('Dados experimentais sintéticos', 'Modelo discreto', 'Modelo contínuo');
% Esta comparação é do ajuste, não validação independente: para validar, use outro experimento.
% Explore: mude Ts, o chute inicial ou o ruído; compare usar u_ream no lugar de u_ideal_resamp.
`,
      "en": String.raw`%% System identification by optimization (Nelder-Mead)
% Based on the Python example provided by the author. The experimental data here are synthetic.
% G(s) = (4*s^2 + s + 1)/(s^2 + 3*s + 9): second order, two zeros and zero initial conditions.
% Time in seconds; normalized input and output (no physical unit specified).
% Fixed seed to repeat the experiment in the EEVL Scripts; randn differs from NumPy/MATLAB/Octave.

rng(1)
G = tf([4, 1, 1], [1, 3, 9]);

%% 1. Synthetic experiment: step with input and measurement noise
Ts0 = 0.01;                              % data sampling period (s)
tempo_total_s = 5;
time_s = (0:Ts0:tempo_total_s-Ts0)';       % column vectors to avoid row x column expansion
u_ideal = ones(size(time_s)).*(time_s > 0.49);
u_experimental = u_ideal + 0.02*randn(size(time_s));
y = lsim(G, u_experimental, time_s);
y_experimental = y + 0.02*randn(size(time_s));
y_ideal = lsim(G, u_ideal, time_s);
% Continuous lsim in the EEVL Scripts holds the input (ZOH); Python lsim may use linear interpolation.
% G has direct feedthrough with gain 4: input noise also appears immediately at the output.

figure(1)
plot(time_s, u_experimental, 'r', time_s, y_experimental, 'k', time_s, y_ideal, 'g')
grid on
title('Synthetic experimental response to a unit step'); xlabel('t (s)'); ylabel('Amplitude');
legend('Experimental input', 'Experimental output', 'Ideal output');

%% 2. Resampling: from 500 to 50 points
Ts = 0.1;                                % adjust this period and observe its effect on identification (s)
t2_s = (0:Ts:tempo_total_s-Ts)';
u_ream = interp1(time_s, u_experimental, t2_s);
u_ideal_resamp = interp1(time_s, u_ideal, t2_s);
y_ream = interp1(time_s, y_experimental, t2_s);
% interp1 interpolates; it does not apply an antialias filter. Ts must preserve the dynamics of interest.

figure(2)
plot(time_s, y_experimental, 'b', t2_s, y_ream, 'k.', t2_s, u_ream, 'r.')
grid on
title('Resampling the data'); xlabel('t (s)'); ylabel('Amplitude');
legend('Original output', 'Resampled output', 'Resampled input');

%% 3. Objective function and squared-error minimization
% Gd(z) = (theta(3)*z^2 + theta(4)*z + theta(5))/(z^2 + theta(1)*z + theta(2)).
% filter(b,a,u) is equivalent to Python lfilter: discrete simulation with zero initial state.
% J(theta) = sum((y_ream - y_model).^2). Nelder-Mead searches for the minimum without derivatives.
funcao_objetivo = @(theta) sum((y_ream - filter(theta(3:5), [1, theta(1), theta(2)], u_ideal_resamp)).^2);
theta_init = [-1, 1, 1, 1, 1];
J_init = funcao_objetivo(theta_init);
[theta, J, exitflag] = fminsearch(funcao_objetivo, theta_init);
RMSE = sqrt(J/numel(y_ream));
fprintf('Initial J = %.6g; final J = %.6g; RMSE = %.6g\n', J_init, J, RMSE);
fprintf('exitflag = %d (1: converged; 0: iteration/evaluation limit)\n', exitflag);
disp('theta = [a1, a2, b0, b1, b2]'); disp(theta);
% Local minimum, without a stability constraint. Other guesses, noise or Ts may prevent convergence.
% The fit uses the IDEAL input, as in the author's Python code; input noise remains in the error.

%% 4. Estimated discrete-time and continuous-time models
Gdiscr_estimado = tf(theta(3:5), [1, theta(1), theta(2)], Ts);
G_estimada = d2c(Gdiscr_estimado);
disp('Estimated discrete-time transfer function:'); disp(Gdiscr_estimado);
disp('Estimated continuous-time transfer function:'); disp(G_estimada);
% d2c uses ZOH. Not every discrete model admits this real conversion (e.g., a negative real pole).

%% 5. Comparison with the data used for fitting
y_estimado_d = lsim(Gdiscr_estimado, u_ideal_resamp, t2_s);
y_estimado_c = lsim(G_estimada, u_ideal, time_s);
figure(3)
plot(time_s, y_experimental, 'b', t2_s, y_estimado_d, 'k.', time_s, y_estimado_c, 'g')
grid on
title('Data and estimated models'); xlabel('t (s)'); ylabel('Amplitude');
legend('Synthetic experimental data', 'Discrete model', 'Continuous model');
% This compares the fit; it is not independent validation. Use another experiment for validation.
% Explore: change Ts, the initial guess or noise; compare using u_ream instead of u_ideal_resamp.
`,
      "es": String.raw`%% Identificación de sistemas por optimización (Nelder-Mead)
% Basado en el ejemplo Python proporcionado por el autor. Los datos experimentales aquí son sintéticos.
% G(s) = (4*s^2 + s + 1)/(s^2 + 3*s + 9): segundo orden, dos ceros y condiciones iniciales nulas.
% Tiempo en segundos; entrada y salida normalizadas (sin unidad física especificada).
% Semilla fija para repetir el experimento en el EEVL Scripts; randn difiere de NumPy/MATLAB/Octave.

rng(1)
G = tf([4, 1, 1], [1, 3, 9]);

%% 1. Experimento sintético: escalón con ruido de entrada y de medida
Ts0 = 0.01;                              % período de muestreo de los datos (s)
tempo_total_s = 5;
time_s = (0:Ts0:tempo_total_s-Ts0)';       % vectores columna para evitar expansión fila x columna
u_ideal = ones(size(time_s)).*(time_s > 0.49);
u_experimental = u_ideal + 0.02*randn(size(time_s));
y = lsim(G, u_experimental, time_s);
y_experimental = y + 0.02*randn(size(time_s));
y_ideal = lsim(G, u_ideal, time_s);
% El lsim continuo del EEVL Scripts mantiene la entrada (ZOH); el lsim de Python puede interpolar linealmente.
% G tiene paso directo con ganancia 4: el ruido de entrada también aparece inmediatamente en la salida.

figure(1)
plot(time_s, u_experimental, 'r', time_s, y_experimental, 'k', time_s, y_ideal, 'g')
grid on
title('Respuesta experimental sintética al escalón unitario'); xlabel('t (s)'); ylabel('Amplitud');
legend('Entrada experimental', 'Salida experimental', 'Salida ideal');

%% 2. Remuestreo: de 500 a 50 puntos
Ts = 0.1;                                % ajuste este período y observe su efecto en la identificación (s)
t2_s = (0:Ts:tempo_total_s-Ts)';
u_ream = interp1(time_s, u_experimental, t2_s);
u_ideal_resamp = interp1(time_s, u_ideal, t2_s);
y_ream = interp1(time_s, y_experimental, t2_s);
% interp1 interpola, no aplica un filtro antialias. Ts debe preservar la dinámica de interés.

figure(2)
plot(time_s, y_experimental, 'b', t2_s, y_ream, 'k.', t2_s, u_ream, 'r.')
grid on
title('Remuestreo de los datos'); xlabel('t (s)'); ylabel('Amplitud');
legend('Salida original', 'Salida remuestreada', 'Entrada remuestreada');

%% 3. Función objetivo y minimización del error cuadrático
% Gd(z) = (theta(3)*z^2 + theta(4)*z + theta(5))/(z^2 + theta(1)*z + theta(2)).
% filter(b,a,u) equivale al lfilter de Python: simulación discreta con estado inicial cero.
% J(theta) = suma((y_ream - y_modelo).^2). Nelder-Mead busca el mínimo sin derivadas.
funcao_objetivo = @(theta) sum((y_ream - filter(theta(3:5), [1, theta(1), theta(2)], u_ideal_resamp)).^2);
theta_init = [-1, 1, 1, 1, 1];
J_init = funcao_objetivo(theta_init);
[theta, J, exitflag] = fminsearch(funcao_objetivo, theta_init);
RMSE = sqrt(J/numel(y_ream));
fprintf('J inicial = %.6g; J final = %.6g; RMSE = %.6g\n', J_init, J, RMSE);
fprintf('exitflag = %d (1: convergió; 0: límite de iteraciones/evaluaciones)\n', exitflag);
disp('theta = [a1, a2, b0, b1, b2]'); disp(theta);
% Mínimo local, sin restricción de estabilidad. Otra estimación inicial, ruido o Ts puede impedir la convergencia.
% El ajuste usa la entrada IDEAL, como en el Python del autor; el ruido de entrada queda en el error.

%% 4. Modelos estimados en tiempo discreto y continuo
Gdiscr_estimado = tf(theta(3:5), [1, theta(1), theta(2)], Ts);
G_estimada = d2c(Gdiscr_estimado);
disp('Función de transferencia estimada en tiempo discreto:'); disp(Gdiscr_estimado);
disp('Función de transferencia estimada en tiempo continuo:'); disp(G_estimada);
% d2c usa ZOH. No todo modelo discreto admite esta conversión real (p. ej., un polo real negativo).

%% 5. Comparación con los datos usados en el ajuste
y_estimado_d = lsim(Gdiscr_estimado, u_ideal_resamp, t2_s);
y_estimado_c = lsim(G_estimada, u_ideal, time_s);
figure(3)
plot(time_s, y_experimental, 'b', t2_s, y_estimado_d, 'k.', time_s, y_estimado_c, 'g')
grid on
title('Datos y modelos estimados'); xlabel('t (s)'); ylabel('Amplitud');
legend('Datos experimentales sintéticos', 'Modelo discreto', 'Modelo continuo');
% Esta comparación es del ajuste, no una validación independiente: para validar, use otro experimento.
% Explore: cambie Ts, la estimación inicial o el ruido; compare usar u_ream en lugar de u_ideal_resamp.
`,
    }) }),
]);

/** Fonte do exemplo `id` no idioma `lang` (cai para pt-BR; '' se o id não existe). */
export function exampleSource(id, lang) {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) return '';
  return ex.source[lang] ?? ex.source['pt-BR'];
}
