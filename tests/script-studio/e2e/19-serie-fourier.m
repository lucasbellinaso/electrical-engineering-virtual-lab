% Coeficientes de Fourier de uma onda quadrada por soma de amostras
N = 400;
t = (0:N - 1) / N;
f = sign(sin(2 * pi * t));
a = zeros(1, 5);
b = zeros(1, 5);
for k = 1:5
  a(k) = 2 / N * sum(f .* cos(2 * pi * k * t));
  b(k) = 2 / N * sum(f .* sin(2 * pi * k * t));
end
